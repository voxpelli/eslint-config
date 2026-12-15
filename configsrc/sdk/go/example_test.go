package configsrc_test

import (
	"fmt"
	"os"
	"path/filepath"

	configsrc "github.com/voxpelli/eslint-config/configsrc/sdk/go"
)

// A native tool or language server calls ResolveConfigSource inside its own discovery
// loop, passing its own candidate filenames in native order. The returned Expanded.Inputs
// list is the set of files to watch (e.g. via workspace/didChangeWatchedFiles) so the
// server can reload when the policy declaration or any import changes.
func ExampleResolveConfigSource() {
	project, _ := os.MkdirTemp("", "configsrc-example-")
	defer os.RemoveAll(project)
	project, _ = filepath.EvalSymlinks(project)
	_ = os.MkdirAll(filepath.Join(project, "policy", "python"), 0o755)
	_ = os.MkdirAll(filepath.Join(project, "src"), 0o755)
	_ = os.WriteFile(filepath.Join(project, "policy", "python", "ruff.toml"), []byte("line-length = 100\n"), 0o644)
	_ = os.WriteFile(filepath.Join(project, ".config-src"), []byte("version = 1\nroot = true\n\n[sources]\n\"ruff.toml\" = \"./policy/python/ruff.toml\"\n"), 0o644)

	result, err := configsrc.ResolveConfigSource(configsrc.LookupOptions{
		Directory:    filepath.Join(project, "src"),
		Boundary:     project,
		Filename:     "ruff.toml",
		Candidates:   []string{"pyproject.toml", "ruff.toml", ".ruff.toml"},
		AccessPolicy: configsrc.AccessPolicy{ReadRoots: []string{project}},
	})
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	rel, _ := filepath.Rel(project, result.Plan.Source.Artifact)
	fmt.Println(result.Status, filepath.ToSlash(rel))
	for _, input := range result.Expanded.Inputs {
		watched, _ := filepath.Rel(project, input.Path)
		fmt.Println("watch:", filepath.ToSlash(watched))
	}
	// Output:
	// resolved policy/python/ruff.toml
	// watch: .config-src
	// watch: policy/python/ruff.toml
}
