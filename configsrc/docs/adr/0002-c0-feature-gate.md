# ADR 0002: C0 rejects deferred vocabulary with `UNSUPPORTED_FEATURE`

**Status:** Accepted (prototype) · **Date:** 2026-12-15

## Context

RFC-C defines `layers`, `defaults`, `sets` and edge selection (`include`, `add`, `remove`). The
roadmap places them in C2. The RFC also says unknown structural fields are errors in version 1. A
C0 resolver that ignored `layers` would return a *different* policy than a complete resolver, which
is the silent divergence the RFC tries to rule out.

## Decision

- The parser recognises the full version 1 vocabulary but rejects any manifest that uses a deferred
  field, wherever it appears (top level or in an `[[extends]]` table), with
  `UNSUPPORTED_FEATURE`. The message names the field and the milestone.
- Truly unknown fields are `PARSE_ERROR`, as the RFC requires.
- The checks run in a fixed order: version, then unknown fields, then deferred fields, then each
  supported field's type. An unsupported `version` is therefore reported first, even when other
  fields are also invalid.
- `[[extends]]` tables with only `source` are accepted, so the table form is
  forward-compatible.

## Alternatives considered

- *Ignore deferred fields:* rejected. It resolves a different policy without warning.
- *Treat them as unknown (`PARSE_ERROR`):* rejected. It suggests the manifest is invalid when it is
  valid but not implemented yet.

## Consequences

The `syntax/deferred-features` fixtures pin this. When C2 lands, those cases move to
resolution fixtures. The error code stays available for future optional features.
