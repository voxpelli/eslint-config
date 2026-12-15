package configsrc

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
)

var (
	uriScheme   = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9+.-]*:`)
	drivePrefix = regexp.MustCompile(`^[A-Za-z]:`)
)

func hasControl(s string) bool {
	for _, r := range s {
		if r <= 0x1F || r == 0x7F {
			return true
		}
	}
	return false
}

// ValidateReference checks a portable reference string (an extends or sources value).
func ValidateReference(value, where string) (string, error) {
	fail := func(reason string) error {
		return newError(InvalidPath, "invalid path in %s: %s", where, reason)
	}
	switch {
	case value == "":
		return "", fail("empty path")
	case hasControl(value):
		return "", fail("control characters are not allowed")
	case strings.Contains(value, `\`):
		return "", fail(`backslashes are not allowed; use "/"`)
	case strings.HasPrefix(value, "//"):
		return "", fail("UNC paths are not allowed")
	case strings.HasPrefix(value, "/"):
		return "", fail("absolute paths are not allowed")
	case drivePrefix.MatchString(value):
		return "", fail("drive-prefixed paths are not allowed")
	case uriScheme.MatchString(value):
		return "", fail("URIs are not allowed")
	}
	segments := strings.Split(value, "/")
	if segments[0] != "." && segments[0] != ".." {
		return "", fail(`must start with "./" or "../"`)
	}
	for i, segment := range segments {
		if segment == "" {
			return "", fail("empty path segments are not allowed")
		}
		if segment == "." && i != 0 {
			return "", fail(`"." segments are only allowed first`)
		}
	}
	last := segments[len(segments)-1]
	if len(segments) < 2 || last == "." || last == ".." {
		return "", fail("the path must name a file")
	}
	return value, nil
}

// ValidateFilenameKey checks a sources key: an exact, case-sensitive basename.
func ValidateFilenameKey(key string) error {
	fail := func(reason string) error {
		return newError(InvalidPath, "invalid filename key %q: %s", key, reason)
	}
	switch {
	case key == "":
		return fail("empty name")
	case hasControl(key):
		return fail("control characters are not allowed")
	case strings.ContainsAny(key, `/\`):
		return fail("must be a basename")
	case key == "." || key == "..":
		return fail(`"." and ".." are not filenames`)
	case uriScheme.MatchString(key):
		return fail("URIs are not allowed")
	}
	return nil
}

// ResolveReference resolves a validated reference against the declaring manifest's
// logical (not canonicalized) path. Normalization is lexical.
func ResolveReference(manifestLogicalPath, reference string) string {
	parts := append([]string{filepath.Dir(manifestLogicalPath)}, strings.Split(reference, "/")...)
	return filepath.Clean(filepath.Join(parts...))
}

// AccessPolicy lists absolute directories; canonical targets must lie within one.
type AccessPolicy struct {
	ReadRoots []string
}

type resolvedPolicy struct{ roots []string }

func resolvePolicy(policy AccessPolicy) (resolvedPolicy, error) {
	if len(policy.ReadRoots) == 0 {
		return resolvedPolicy{}, newError(AccessDenied, "an access policy with at least one read root is required")
	}
	roots := make([]string, 0, len(policy.ReadRoots))
	for _, root := range policy.ReadRoots {
		if !filepath.IsAbs(root) {
			return resolvedPolicy{}, &Error{Code: AccessDenied, Message: "read roots must be absolute", Path: root}
		}
		canonical, err := filepath.EvalSymlinks(root)
		if err != nil {
			return resolvedPolicy{}, &Error{Code: IOError, Message: "failed to resolve read root", Path: root, Cause: err}
		}
		roots = append(roots, canonical)
	}
	return resolvedPolicy{roots: roots}, nil
}

func isWithin(parent, child string) bool {
	rel, err := filepath.Rel(parent, child)
	if err != nil {
		return false
	}
	return rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) && !filepath.IsAbs(rel))
}

func canonicalize(logical string, policy resolvedPolicy, chain []string, what string) (string, error) {
	canonical, err := filepath.EvalSymlinks(logical)
	if err != nil {
		switch {
		case errors.Is(err, fs.ErrNotExist), errors.Is(err, syscall.ENOTDIR):
			return "", &Error{Code: MissingReference, Message: "referenced " + what + " does not exist", Path: logical, Chain: chain, Cause: err}
		case errors.Is(err, syscall.ELOOP), strings.Contains(err.Error(), "too many links"):
			return "", &Error{Code: Cycle, Message: "symlink loop while resolving " + what, Path: logical, Chain: chain, Cause: err}
		}
		return "", &Error{Code: IOError, Message: "failed to resolve " + what, Path: logical, Chain: chain, Cause: err}
	}
	for _, root := range policy.roots {
		if isWithin(root, canonical) {
			return canonical, nil
		}
	}
	return "", &Error{Code: AccessDenied, Message: "referenced " + what + " resolves outside the approved read roots", Path: logical, Chain: chain}
}

func lexists(path string) (bool, error) {
	_, err := os.Lstat(path)
	if err == nil {
		return true, nil
	}
	if errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ENOTDIR) {
		return false, nil
	}
	return false, &Error{Code: IOError, Message: "failed to inspect candidate", Path: path, Cause: err}
}
