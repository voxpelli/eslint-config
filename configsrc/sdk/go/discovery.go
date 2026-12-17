package configsrc

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"syscall"
)

// ManifestFilename is the only filename that participates in automatic discovery.
const ManifestFilename = ".config-src"

// LookupStep records one directory visited during discovery.
type LookupStep struct {
	Directory string   `json:"directory"`
	Physical  []string `json:"physical"`
	ConfigSrc string   `json:"configSrc"` // not-consulted | absent | no-mapping | mapped
	Root      bool     `json:"root"`
}

// LookupResult is absent, native or resolved. Errors are returned separately.
type LookupResult struct {
	Status         string // absent | native | resolved
	Path           string // native: the physical config
	Directory      string
	Filename       string // resolved: the mapped key
	DeclaredIn     string
	Plan           *FilePlan
	Expanded       *ExpandedPlan
	ManagedOutputs []string
	Trace          []LookupStep
}

// LookupOptions configures ResolveConfigSource. Candidates default to [Filename].
// IsManagedOutput identifies verified managed stubs (supplied by a ponyfill).
type LookupOptions struct {
	Directory       string
	Boundary        string
	Filename        string
	Candidates      []string
	AccessPolicy    AccessPolicy
	IsManagedOutput func(absolutePath string) bool
	Limits          *Limits
}

// ResolveConfigSource walks from Directory up to Boundary (inclusive), consulting the
// native physical candidates and .config-src at each level; the nearest wins.
// This is the primitive a native tool or language server calls inside its own
// discovery loop. Read-only.
func ResolveConfigSource(options LookupOptions) (*LookupResult, error) {
	candidates := options.Candidates
	if len(candidates) == 0 {
		candidates = []string{options.Filename}
	}
	if err := ValidateFilenameKey(options.Filename); err != nil {
		return nil, err
	}
	for _, candidate := range candidates {
		if err := ValidateFilenameKey(candidate); err != nil {
			return nil, err
		}
	}
	if !slices.Contains(candidates, options.Filename) {
		return nil, newError(InvalidPath, "requested filename is not one of the native candidates")
	}
	if !filepath.IsAbs(options.Directory) || !filepath.IsAbs(options.Boundary) {
		return nil, newError(InvalidPath, "directory and boundary must be absolute")
	}
	start, stop := filepath.Clean(options.Directory), filepath.Clean(options.Boundary)
	if !isWithin(stop, start) {
		return nil, &Error{Code: InvalidPath, Message: "the lookup directory must be inside the boundary", Path: start}
	}

	trace := []LookupStep{}
	consult := true
	for current := start; ; current = filepath.Dir(current) {
		physical := []string{}
		for _, candidate := range candidates {
			ok, err := lexists(filepath.Join(current, candidate))
			if err != nil {
				return nil, err
			}
			if ok {
				physical = append(physical, candidate)
			}
		}
		trace = append(trace, LookupStep{Directory: current, Physical: physical, ConfigSrc: "not-consulted"})
		step := &trace[len(trace)-1]

		if consult {
			manifestPath := filepath.Join(current, ManifestFilename)
			info, err := os.Stat(manifestPath)
			exists := err == nil && info.Mode().IsRegular()
			if err != nil && !errors.Is(err, fs.ErrNotExist) && !errors.Is(err, syscall.ENOTDIR) {
				return nil, &Error{Code: IOError, Message: "failed to inspect manifest", Path: manifestPath, Cause: err}
			}
			if exists {
				expanded, err := ExpandManifest(ExpandOptions{ManifestPath: manifestPath, AccessPolicy: options.AccessPolicy, Limits: options.Limits})
				if err != nil {
					return nil, err // a broken encountered manifest never falls back
				}
				step.Root = expanded.Root
				delegated := []string{}
				for _, candidate := range candidates {
					if _, ok := expanded.Files[candidate]; ok {
						delegated = append(delegated, candidate)
					}
				}
				if len(delegated) > 1 {
					return nil, &Error{Code: ConfigConflict, Message: ".config-src maps several aliases of the same native family", Path: manifestPath}
				}
				if len(delegated) == 1 {
					step.ConfigSrc = "mapped"
					managed, unmanaged := []string{}, []string{}
					for _, name := range physical {
						absolute := filepath.Join(current, name)
						if options.IsManagedOutput != nil && options.IsManagedOutput(absolute) {
							managed = append(managed, absolute)
						} else {
							unmanaged = append(unmanaged, name)
						}
					}
					if len(unmanaged) > 0 {
						return nil, &Error{Code: ConfigConflict, Message: "a physical config and a .config-src mapping are in the same directory", Path: filepath.Join(current, unmanaged[0])}
					}
					return &LookupResult{Status: "resolved", Directory: current, Filename: delegated[0], DeclaredIn: manifestPath,
						Plan: expanded.Files[delegated[0]], Expanded: expanded, ManagedOutputs: managed, Trace: trace}, nil
				}
				step.ConfigSrc = "no-mapping"
				if expanded.Root {
					consult = false
				}
			} else {
				step.ConfigSrc = "absent"
			}
		}
		if len(physical) > 0 {
			return &LookupResult{Status: "native", Directory: current, Path: filepath.Join(current, physical[0]), Trace: trace}, nil
		}
		if current == stop || filepath.Dir(current) == current {
			break
		}
	}
	return &LookupResult{Status: "absent", Trace: trace}, nil
}
