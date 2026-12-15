# ADR 0019: dprint may own a core layout rule; `curly` moves to dprint

**Status:** Accepted (experiment) · **Date:** 2026-12-15

## Context

`dprint-compliance.js` measured only `@stylistic/*` rules (ADR 0010). One of the two background
researchers commissioned for the stalled neostandard port pointed out that `curly`, a core
rule, is also a pure layout choice:
- neostandard sets it to `"multi-line"`;
- neither distribution's `dprint.json` sets `useBraces`, so `@dprint/typescript`'s default
  applies. Its documentation gives that default as `"whenNotSingleLine"`: braces exactly when a
  body is not on the header's line. We did not confirm the default from the installed plugin
  (a wasm build); the ownership below rests on the measurement, not on it.

The researcher's scratch measurement showed 2,045 findings going to 0 after formatting. It also
pointed at `unicode-bom` (dprint strips a byte order mark), and noted that the real corpus
contains no file with a BOM.

## Decision

1. **dprint may own a core rule** when ESLint itself autofixes the rule (`meta.fixable`) and
   the formatted corpus has 0 findings for it under the distribution's setting. The rules are
   listed by name in `FORMATTER_CORE_RULES` in `dprint-compliance.js`, which refuses a listed
   rule that is not autofixable; nothing is inferred.

   The autofix condition keeps out rules whose findings are probable bugs. The counter-example
   is `no-unexpected-multiline` (report-only): the research saw dprint take it from 7 findings
   to 0 by joining `a\n(b)` into `a(b)`. That hides the bug the rule exists to show, so 0 after
   formatting is not evidence for it. `curly` and `unicode-bom` are autofixable (`code` and
   `whitespace`).
2. **`curly` is listed.** Measured in our harness on the 5,110-file real corpus:
   - neostandard-native: 2,038 findings before formatting, 0 after;
   - voxpelli-native, with its own dprint config: 2,038 before, 0 after.

   Both set `["error", "multi-line"]`. So dprint owns `curly` in both distributions.
3. **`unicode-bom` is not listed.** With no BOM in the corpus, 0 findings after formatting would
   prove nothing. It waits for a corpus that has one.

## Consequences

- **neostandard-native:** 85 ast-grep, 32 dprint, 0 tsc, 37 ESLint, of 154.
- **voxpelli-native:** 81 ast-grep, 32 dprint, 7 tsc, 495 ESLint, of 615.
- **voxpelli-nostyle-native** has no formatter, so `curly` stays in ESLint there, with the reason
  recorded. Its counts are unchanged.
- The approximate ast-grep candidate for `curly` stays in `neostandard/candidates/`. dprint owns
  the rule now; the candidate is kept as a measurement, not shipped.
- `native/tools/distribution-check.js` adds three `curly` checks (30 in all):
  - in the base and layer projects, ESLint has turned `curly` off and dprint braces a
    multi-line `if`;
  - in the no-style project, ESLint still reports it.
- Like every dprint-owned rule, `curly` is enforced by formatting: `dprint check` fails on
  unformatted code instead of reporting the rule by name.
