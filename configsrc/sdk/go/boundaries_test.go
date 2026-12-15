package configsrc

// The read-only core neither uses the network nor writes to the filesystem (SPEC §9). Checked
// statically: the imports and calls of the package's own files, and its transitive imports.

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// syscall and unsafe are not listed: os depends on both, and the core uses syscall only for
// error constants (checked below).
var forbiddenImports = map[string]bool{
	"net": true, "net/http": true, "net/rpc": true, "net/smtp": true, "os/exec": true, "plugin": true,
}

var forbiddenOsCalls = map[string]bool{
	"Chmod": true, "Chown": true, "Chtimes": true, "Create": true, "CreateTemp": true, "Link": true, "Mkdir": true,
	"MkdirAll": true, "MkdirTemp": true, "OpenFile": true, "Remove": true, "RemoveAll": true, "Rename": true,
	"Symlink": true, "Truncate": true, "WriteFile": true,
}

func TestBoundariesSourceFiles(t *testing.T) {
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	fset := token.NewFileSet()
	for _, file := range files {
		if strings.HasSuffix(file, "_test.go") {
			continue
		}
		parsed, err := parser.ParseFile(fset, file, nil, 0)
		if err != nil {
			t.Fatal(err)
		}
		for _, spec := range parsed.Imports {
			path := strings.Trim(spec.Path.Value, `"`)
			if forbiddenImports[path] {
				t.Errorf("%s imports %s", file, path)
			}
		}
		ast.Inspect(parsed, func(node ast.Node) bool {
			selector, ok := node.(*ast.SelectorExpr)
			if !ok {
				return true
			}
			ident, ok := selector.X.(*ast.Ident)
			if !ok {
				return true
			}
			if ident.Name == "os" && forbiddenOsCalls[selector.Sel.Name] {
				t.Errorf("%s: os.%s writes to the filesystem", fset.Position(selector.Pos()), selector.Sel.Name)
			}
			if ident.Name == "syscall" && !strings.HasPrefix(selector.Sel.Name, "E") {
				t.Errorf("%s: syscall.%s (only error constants are allowed)", fset.Position(selector.Pos()), selector.Sel.Name)
			}
			return true
		})
	}
}

func TestBoundariesTransitiveImports(t *testing.T) {
	if _, err := exec.LookPath("go"); err != nil {
		t.Skip("go not on PATH")
	}
	out, err := exec.Command("go", "list", "-deps", "-f", "{{.ImportPath}}", ".").Output()
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range strings.Fields(string(out)) {
		if forbiddenImports[path] {
			t.Errorf("the core depends on %s", path)
		}
	}
}
