# ADR 0017: A versioned `check --json` contract

**Status:** Accepted (experiment) · **Date:** 2026-12-15

## Context

ROADMAP's C1.5 asks for a `configsrc check --json` contract that CI can build annotations on.
The output existed but was not a contract:

- `status` could disagree with the exit code. A finding with `UNSUPPORTED_COMPOSITION` exited 2
  but printed `status: "drift"`.
- A finding had only `code`, `output` and `reason`. Its action (create, update, conflict) was
  embedded in `reason`, which is human text.
- The order of findings followed the plan's internal order, which was deterministic but not
  stated anywhere.
- The error envelope gave absolute paths. Findings gave paths relative to the root.
- Nothing said what stdout holds on a usage error.

## Decision

- **A version field.** `check --json` prints `contract: "configsrc-check/1"` in every result and
  error envelope.
- **`status` follows the exit code:** `ok` 0, `drift` 1, `error` 2. A result with an
  `UNSUPPORTED_COMPOSITION` finding has status `error`.
- **Findings carry `action`** as a field: what `sync` would do, `conflict`, or `recover`.
  `reason` stays but is declared unstable.
- **Findings are sorted** by output, then code, in UTF-8 byte order, the order manifest keys use.
- **The error envelope of `check`** gives `path` and `chain` relative to the project root. Other
  commands keep their envelope (`{ error, status }`) unchanged.
- **Usage errors and unexpected failures exit 2 with empty stdout.** They happen before or
  outside a check, so there is no result to print. This keeps stdout either a document or
  nothing.
- **The schema is the contract.** `schema/check-result-1.json` is closed, with a closed code
  enum. A test fails if the enum and the implementation's error codes diverge. Every scenario
  is validated against the schema, including every finding code the ponyfill produces,
  `notMaterialized`, the error envelope and empty stdout. Mutation checks confirm the tests
  catch a wrong status and a wrong order. ajv is pinned as a devDependency for this.
- **No annotation formatter.** `docs/check-json.md` shows a `jq` line for GitHub Actions; the
  JSON is the interface.

## Consequences

- C1.5 item 3 is done for Linux. The other C1.5 items (macOS and Windows CI, an editor GUI) are
  unchanged.
- This contract belongs to the reference ponyfill, not to the format (SPEC §8). A native
  implementation of ConfigSrc owes it nothing.
- Within version 1, new codes, actions and optional fields may appear. Consumers must not treat
  unknown values as success.
