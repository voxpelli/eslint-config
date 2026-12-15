package configsrc

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"
)

// Limits are implementation settings, not specification semantics.
type Limits struct {
	MaxDepth         int
	MaxContributions int
	MaxManifestBytes int64
	MaxTotalBytes    int64
}

// DefaultLimits mirrors the reference implementation.
func DefaultLimits() Limits {
	return Limits{MaxDepth: 64, MaxContributions: 10_000, MaxManifestBytes: 1 << 20, MaxTotalBytes: 16 << 20}
}

// Operation is one entry of the ordered operation stream.
type Operation struct {
	Op                string   `json:"op"` // REPLACE (APPEND arrives with layers in C2)
	Filename          string   `json:"filename"`
	Artifact          string   `json:"artifact"`
	CanonicalArtifact string   `json:"canonicalArtifact"`
	DeclaredIn        string   `json:"declaredIn"`
	Set               *string  `json:"set"`
	ImportChain       []string `json:"importChain"`
}

// FilePlan is the folded plan for one filename; replaced operations stay in Operations.
type FilePlan struct {
	Filename   string       `json:"filename"`
	Source     *Operation   `json:"source"`
	Layers     []*Operation `json:"layers"`
	Operations []*Operation `json:"operations"`
}

// InputRecord is a manifest or artifact consulted during expansion.
type InputRecord struct {
	Kind          string `json:"kind"`
	Path          string `json:"path"`
	CanonicalPath string `json:"canonicalPath"`
	SHA256        string `json:"sha256,omitempty"`
}

// ExpandedPlan is the result of expanding a manifest.
type ExpandedPlan struct {
	ManifestPath string               `json:"manifestPath"`
	Root         bool                 `json:"root"`
	Operations   []*Operation         `json:"operations"`
	Files        map[string]*FilePlan `json:"files"`
	Inputs       []InputRecord        `json:"inputs"`
}

// ExpandOptions configures ExpandManifest.
type ExpandOptions struct {
	ManifestPath string
	AccessPolicy AccessPolicy
	Limits       *Limits
}

type expansion struct {
	policy     resolvedPolicy
	limits     Limits
	active     []string
	operations []*Operation
	inputs     []InputRecord
	seen       map[string]bool
	bytesRead  int64
	rootFlag   bool
}

func withContext(err error, path string, chain []string) error {
	var typed *Error
	if errors.As(err, &typed) {
		if typed.Path == "" {
			typed.Path = path
		}
		if len(typed.Chain) == 0 {
			typed.Chain = chain
		}
		return typed
	}
	return &Error{Code: IOError, Message: "failed to read manifest", Path: path, Chain: chain, Cause: err}
}

func (e *expansion) readManifest(logical, canonical string, chain []string) (*Manifest, string, error) {
	info, err := os.Stat(canonical)
	if err != nil {
		return nil, "", withContext(err, logical, chain)
	}
	if !info.Mode().IsRegular() {
		return nil, "", &Error{Code: MissingReference, Message: "referenced manifest is not a regular file", Path: logical, Chain: chain}
	}
	if info.Size() > e.limits.MaxManifestBytes || e.bytesRead+info.Size() > e.limits.MaxTotalBytes {
		return nil, "", &Error{Code: LimitExceeded, Message: "manifest size limit exceeded", Path: logical, Chain: chain}
	}
	file, err := os.Open(canonical)
	if err != nil {
		return nil, "", withContext(err, logical, chain)
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, e.limits.MaxManifestBytes+1))
	if err != nil {
		return nil, "", withContext(err, logical, chain)
	}
	if int64(len(data)) > e.limits.MaxManifestBytes {
		return nil, "", &Error{Code: LimitExceeded, Message: "manifest size limit exceeded", Path: logical, Chain: chain}
	}
	e.bytesRead += int64(len(data))
	sum := sha256.Sum256(data)
	text, err := DecodeManifest(data)
	if err != nil {
		return nil, "", withContext(err, logical, chain)
	}
	manifest, err := ParseManifest(text)
	if err != nil {
		return nil, "", withContext(err, logical, chain)
	}
	return manifest, hex.EncodeToString(sum[:]), nil
}

func (e *expansion) record(input InputRecord) {
	if !e.seen[input.Path] {
		e.seen[input.Path] = true
		e.inputs = append(e.inputs, input)
	}
}

func (e *expansion) expand(logical string, chain []string) error {
	if len(chain) > e.limits.MaxDepth {
		return &Error{Code: LimitExceeded, Message: "import depth limit exceeded", Path: logical, Chain: chain}
	}
	canonical, err := canonicalize(logical, e.policy, chain[:len(chain)-1], "manifest")
	if err != nil {
		return err
	}
	for _, active := range e.active {
		if active == canonical {
			return &Error{Code: Cycle, Message: "import cycle detected", Path: logical, Chain: chain}
		}
	}
	manifest, digest, err := e.readManifest(logical, canonical, chain)
	if err != nil {
		return err
	}
	e.record(InputRecord{Kind: "manifest", Path: logical, CanonicalPath: canonical, SHA256: digest})
	if len(chain) == 1 {
		e.rootFlag = manifest.Root
	}

	e.active = append(e.active, canonical)
	defer func() { e.active = e.active[:len(e.active)-1] }()

	for _, edge := range manifest.Extends {
		target := ResolveReference(logical, edge.Source)
		next := append(append([]string{}, chain...), target)
		if err := e.expand(target, next); err != nil {
			return err
		}
	}
	for _, filename := range SortedKeys(manifest.Sources) {
		if len(e.operations) >= e.limits.MaxContributions {
			return &Error{Code: LimitExceeded, Message: "expanded contributions limit exceeded", Path: logical, Chain: chain}
		}
		artifact := ResolveReference(logical, manifest.Sources[filename])
		canonicalArtifact, err := canonicalize(artifact, e.policy, chain, "artifact for "+filename)
		if err != nil {
			return err
		}
		info, err := os.Stat(canonicalArtifact)
		if err != nil {
			return withContext(err, artifact, chain)
		}
		if !info.Mode().IsRegular() {
			return &Error{Code: MissingReference, Message: "artifact is not a regular file", Path: artifact, Chain: chain}
		}
		e.record(InputRecord{Kind: "artifact", Path: artifact, CanonicalPath: canonicalArtifact})
		e.operations = append(e.operations, &Operation{
			Op: "REPLACE", Filename: filename, Artifact: artifact, CanonicalArtifact: canonicalArtifact,
			DeclaredIn: logical, ImportChain: append([]string{}, chain...),
		})
	}
	return nil
}

// Fold folds the operation stream into per-filename plans.
func Fold(operations []*Operation) map[string]*FilePlan {
	files := map[string]*FilePlan{}
	for _, op := range operations {
		plan, ok := files[op.Filename]
		if !ok {
			plan = &FilePlan{Filename: op.Filename, Layers: []*Operation{}, Operations: []*Operation{}}
			files[op.Filename] = plan
		}
		plan.Operations = append(plan.Operations, op)
		plan.Source = op
		plan.Layers = []*Operation{}
	}
	return files
}

// ExpandManifest expands a manifest into an ordered, inspectable plan. Read-only.
func ExpandManifest(options ExpandOptions) (*ExpandedPlan, error) {
	if !filepath.IsAbs(options.ManifestPath) {
		return nil, &Error{Code: InvalidPath, Message: "manifest path must be absolute", Path: options.ManifestPath}
	}
	policy, err := resolvePolicy(options.AccessPolicy)
	if err != nil {
		return nil, err
	}
	limits := DefaultLimits()
	if options.Limits != nil {
		limits = *options.Limits
	}
	state := &expansion{policy: policy, limits: limits, seen: map[string]bool{}}
	logical := filepath.Clean(options.ManifestPath)
	if err := state.expand(logical, []string{logical}); err != nil {
		return nil, err
	}
	return &ExpandedPlan{
		ManifestPath: logical,
		Root:         state.rootFlag,
		Operations:   state.operations,
		Files:        Fold(state.operations),
		Inputs:       state.inputs,
	}, nil
}
