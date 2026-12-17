package configsrc

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"
)

// The shared, language-neutral corpus (see ../../conformance/README.md).
const corpus = "../../conformance"

type fixture struct {
	FixtureVersion int                             `json:"fixtureVersion"`
	Description    string                          `json:"description"`
	Requires       []string                        `json:"requires"`
	Symlinks       []struct{ Path, Target string } `json:"symlinks"`
	WriteFiles     []struct {
		Path   string  `json:"path"`
		Base64 *string `json:"base64"`
		Text   *string `json:"text"`
	} `json:"writeFiles"`
	AssertAbsent []string       `json:"assertAbsent"`
	Request      map[string]any `json:"request"`
	Expected     any            `json:"expected"`
	Cases        []struct {
		Name     string         `json:"name"`
		Request  map[string]any `json:"request"`
		Expected any            `json:"expected"`
	} `json:"cases"`
}

func fromToken(root, token string) string { return filepath.Join(root, filepath.FromSlash(token)) }

func toToken(root, absolute string) string {
	rel, err := filepath.Rel(root, absolute)
	if err != nil || strings.HasPrefix(rel, "..") {
		return "<outside>/" + filepath.Base(absolute)
	}
	return filepath.ToSlash(rel)
}

func copyTree(src, dst string) error {
	return filepath.Walk(src, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(src, path)
		target := filepath.Join(dst, rel)
		if info.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		return os.WriteFile(target, data, 0o644)
	})
}

func stringsOf(raw any) []string {
	items, _ := raw.([]any)
	out := make([]string, 0, len(items))
	for _, item := range items {
		out = append(out, item.(string))
	}
	return out
}

func normalizeOp(root string, op *Operation) map[string]any {
	chain := make([]any, 0, len(op.ImportChain))
	for _, item := range op.ImportChain {
		chain = append(chain, toToken(root, item))
	}
	return map[string]any{"op": op.Op, "artifact": toToken(root, op.Artifact), "declaredIn": toToken(root, op.DeclaredIn), "set": nil, "importChain": chain}
}

func normalizePlan(root string, plan *FilePlan) map[string]any {
	ops, layers := []any{}, []any{}
	for _, op := range plan.Operations {
		ops = append(ops, normalizeOp(root, op))
	}
	for _, layer := range plan.Layers {
		layers = append(layers, toToken(root, layer.Artifact))
	}
	var source any
	if plan.Source != nil {
		source = toToken(root, plan.Source.Artifact)
	}
	return map[string]any{"source": source, "layers": layers, "operations": ops}
}

func limitsFrom(raw any) *Limits {
	m, ok := raw.(map[string]any)
	if !ok {
		return nil
	}
	limits := DefaultLimits()
	if v, ok := m["maxDepth"].(float64); ok {
		limits.MaxDepth = int(v)
	}
	if v, ok := m["maxContributions"].(float64); ok {
		limits.MaxContributions = int(v)
	}
	if v, ok := m["maxManifestBytes"].(float64); ok {
		limits.MaxManifestBytes = int64(v)
	}
	if v, ok := m["maxTotalBytes"].(float64); ok {
		limits.MaxTotalBytes = int64(v)
	}
	return &limits
}

func run(root string, request map[string]any) any {
	readRoots := []string{root}
	if raw, ok := request["readRoots"]; ok {
		readRoots = nil
		for _, token := range stringsOf(raw) {
			readRoots = append(readRoots, fromToken(root, token))
		}
	}
	policy := AccessPolicy{ReadRoots: readRoots}
	var result any
	var err error
	switch request["kind"] {
	case "parse":
		var manifest *Manifest
		manifest, err = ParseManifest(request["text"].(string))
		if err == nil {
			extends := []any{}
			for _, edge := range manifest.Extends {
				extends = append(extends, map[string]any{"source": edge.Source})
			}
			sources := map[string]any{}
			for key, value := range manifest.Sources {
				sources[key] = value
			}
			result = map[string]any{"status": "parsed", "manifest": map[string]any{"version": float64(1), "root": manifest.Root, "extends": extends, "sources": sources}}
		}
	case "expand":
		var plan *ExpandedPlan
		plan, err = ExpandManifest(ExpandOptions{ManifestPath: fromToken(root, request["manifest"].(string)), AccessPolicy: policy, Limits: limitsFrom(request["limits"])})
		if err == nil {
			files := map[string]any{}
			for name, file := range plan.Files {
				files[name] = normalizePlan(root, file)
			}
			inputs := []any{}
			for _, input := range plan.Inputs {
				inputs = append(inputs, map[string]any{"kind": input.Kind, "path": toToken(root, input.Path)})
			}
			result = map[string]any{"status": "resolved", "root": plan.Root, "files": files, "inputs": inputs}
		}
	case "lookup":
		managed := map[string]bool{}
		for _, token := range stringsOf(request["managedOutputs"]) {
			managed[fromToken(root, token)] = true
		}
		var lookup *LookupResult
		lookup, err = ResolveConfigSource(LookupOptions{
			Directory: fromToken(root, request["directory"].(string)), Boundary: fromToken(root, request["boundary"].(string)),
			Filename: request["filename"].(string), Candidates: stringsOf(request["candidates"]), AccessPolicy: policy,
			IsManagedOutput: func(p string) bool { return managed[p] }, Limits: limitsFrom(request["limits"]),
		})
		if err == nil {
			trace := []any{}
			for _, step := range lookup.Trace {
				physical := []any{}
				for _, name := range step.Physical {
					physical = append(physical, name)
				}
				trace = append(trace, map[string]any{"directory": toToken(root, step.Directory), "physical": physical, "configSrc": step.ConfigSrc, "root": step.Root})
			}
			switch lookup.Status {
			case "absent":
				result = map[string]any{"status": "absent", "trace": trace}
			case "native":
				result = map[string]any{"status": "native", "path": toToken(root, lookup.Path), "directory": toToken(root, lookup.Directory), "trace": trace}
			default:
				managedOut := []any{}
				for _, item := range lookup.ManagedOutputs {
					managedOut = append(managedOut, toToken(root, item))
				}
				plan := normalizePlan(root, lookup.Plan)
				plan["status"] = "resolved"
				plan["filename"] = lookup.Filename
				plan["directory"] = toToken(root, lookup.Directory)
				plan["declaredIn"] = toToken(root, lookup.DeclaredIn)
				plan["managedOutputs"] = managedOut
				plan["trace"] = trace
				result = plan
			}
		}
	}
	if err != nil {
		var typed *Error
		if !errors.As(err, &typed) {
			return map[string]any{"error": map[string]any{"code": "UNTYPED", "message": err.Error()}}
		}
		chain := []any{}
		for _, item := range typed.Chain {
			chain = append(chain, toToken(root, item))
		}
		e := map[string]any{"code": string(typed.Code), "chain": chain}
		if typed.Path != "" {
			e["path"] = toToken(root, typed.Path)
		}
		return map[string]any{"error": e}
	}
	// Round-trip through JSON so types match the decoded expectations.
	data, _ := json.Marshal(result)
	var normalized any
	_ = json.Unmarshal(data, &normalized)
	return normalized
}

// project keeps only the keys present in expected objects; arrays compare exactly.
func project(actual, expected any) any {
	exp, ok := expected.(map[string]any)
	if !ok {
		return actual
	}
	act, ok := actual.(map[string]any)
	if !ok {
		return actual
	}
	out := map[string]any{}
	for key := range exp {
		out[key] = project(act[key], exp[key])
	}
	return out
}

func TestConformance(t *testing.T) {
	var dirs []string
	_ = filepath.Walk(corpus, func(path string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() && info.Name() == "fixture.json" {
			dirs = append(dirs, filepath.Dir(path))
		}
		return nil
	})
	sort.Strings(dirs)
	if len(dirs) == 0 {
		t.Fatal("no fixtures found")
	}
	for _, dir := range dirs {
		id, _ := filepath.Rel(corpus, dir)
		t.Run(filepath.ToSlash(id), func(t *testing.T) {
			raw, err := os.ReadFile(filepath.Join(dir, "fixture.json"))
			if err != nil {
				t.Fatal(err)
			}
			var fx fixture
			if err := json.Unmarshal(raw, &fx); err != nil {
				t.Fatal(err)
			}
			if fx.FixtureVersion != 1 {
				t.Fatalf("unsupported fixtureVersion %d", fx.FixtureVersion)
			}
			tmp, _ := filepath.EvalSymlinks(t.TempDir())
			if _, err := os.Stat(filepath.Join(dir, "fs")); err == nil {
				if err := copyTree(filepath.Join(dir, "fs"), tmp); err != nil {
					t.Fatal(err)
				}
			}
			for _, file := range fx.WriteFiles {
				target := fromToken(tmp, file.Path)
				_ = os.MkdirAll(filepath.Dir(target), 0o755)
				content := []byte{}
				if file.Base64 != nil {
					content, _ = base64.StdEncoding.DecodeString(*file.Base64)
				} else if file.Text != nil {
					content = []byte(*file.Text)
				}
				_ = os.WriteFile(target, content, 0o644)
			}
			for _, link := range fx.Symlinks {
				target := fromToken(tmp, link.Path)
				_ = os.MkdirAll(filepath.Dir(target), 0o755)
				if err := os.Symlink(filepath.FromSlash(link.Target), target); err != nil {
					t.Skipf("symlinks unsupported: %v", err)
				}
			}
			type kase struct {
				name     string
				request  map[string]any
				expected any
			}
			cases := []kase{}
			if len(fx.Cases) > 0 {
				for _, c := range fx.Cases {
					cases = append(cases, kase{c.Name, c.Request, c.Expected})
				}
			} else {
				cases = append(cases, kase{"", fx.Request, fx.Expected})
			}
			for i, c := range cases {
				actual := project(run(tmp, c.request), c.expected)
				if !reflect.DeepEqual(actual, c.expected) {
					a, _ := json.MarshalIndent(actual, "", "  ")
					e, _ := json.MarshalIndent(c.expected, "", "  ")
					t.Errorf("case %d %q\nactual:   %s\nexpected: %s", i, c.name, a, e)
				}
			}
			for _, token := range fx.AssertAbsent {
				if _, err := os.Lstat(fromToken(tmp, token)); err == nil {
					t.Errorf("%s must not exist", token)
				}
			}
		})
	}
}
