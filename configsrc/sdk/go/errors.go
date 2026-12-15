// Package configsrc is an experimental, read-only Go implementation of the ConfigSrc
// core (RFC-C Alternative 2, Revision 3; feature level C0): manifest parsing, path
// rules, expansion and discovery. It writes nothing, performs no network access and
// never executes referenced artifacts. It is validated against the shared,
// language-neutral conformance corpus in ../../conformance.
package configsrc

import "fmt"

// Code is a stable, machine-readable error code shared by all implementations.
type Code string

// Error codes (provisional; see the conformance corpus).
const (
	ParseError             Code = "PARSE_ERROR"
	UnsupportedVersion     Code = "UNSUPPORTED_VERSION"
	UnsupportedFeature     Code = "UNSUPPORTED_FEATURE"
	InvalidPath            Code = "INVALID_PATH"
	AccessDenied           Code = "ACCESS_DENIED"
	MissingReference       Code = "MISSING_REFERENCE"
	Cycle                  Code = "CYCLE"
	LimitExceeded          Code = "LIMIT_EXCEEDED"
	ConfigConflict         Code = "CONFIG_CONFLICT"
	UnsupportedComposition Code = "UNSUPPORTED_COMPOSITION"
	IOError                Code = "IO_ERROR"
)

// Error is the typed error returned by every operation in this package.
type Error struct {
	Code        Code
	Message     string
	Path        string   // absolute logical path, when known
	Chain       []string // logical manifest paths, outermost first
	Remediation string
	Cause       error
}

func (e *Error) Error() string {
	if e.Path != "" {
		return fmt.Sprintf("%s: %s (%s)", e.Code, e.Message, e.Path)
	}
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

func (e *Error) Unwrap() error { return e.Cause }

func newError(code Code, format string, args ...any) *Error {
	return &Error{Code: code, Message: fmt.Sprintf(format, args...)}
}
