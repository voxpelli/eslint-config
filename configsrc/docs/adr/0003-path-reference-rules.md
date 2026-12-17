# ADR 0003: Reference paths must start with `./` or `../`

**Status:** Accepted (prototype) · **Date:** 2026-12-15

## Context

RFC-C requires local relative paths with `/` separators, and rejects absolute paths and URI schemes.
It does not say whether `policy/x.json` (no leading `./`) is valid. Bare names are ambiguous: in
the npm ecosystem they read as package specifiers, and the RFC explicitly keeps package resolution
out of the core grammar.

## Decision

A reference is valid only if **all** of these hold:

- It starts with `./` or `../`.
- It contains no `\`, no control characters (U+0000–U+001F, U+007F), no URI scheme, no drive letter
  and no UNC prefix.
- It has no empty segment, and no `.` segment after the leading one.
- It does not end in `/`, `.` or `..` (a reference names a file).

`..` segments are allowed. Containment is enforced afterwards by the access policy on the
**canonical** path, never by lexical rules. Filename keys must be exact basenames: non-empty, no `/`,
`\` or control characters, not `.` or `..`, and not a URI.

## Alternatives considered

- *Allow bare relative paths:* rejected for now. Loosening later is compatible; tightening is not.
- *Lexical containment (`..` must not escape the manifest directory):* rejected. RFC-C allows
  traversal, and symlinks make lexical checks unsound anyway.

## Consequences

`paths/*` and `syntax/invalid-reference-paths` fixtures pin the rules in all three cores. Error code:
`INVALID_PATH`. This is a candidate for review with other implementers (C6).
