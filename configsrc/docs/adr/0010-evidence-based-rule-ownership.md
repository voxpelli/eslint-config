# ADR 0010: Rule ownership in post-ESLint distributions is assigned only from measured evidence

**Status:** Accepted (experiment) · **Date:** 2026-12-15

## Context

The neostandard-native experiment rebuilds neostandard's policy from several engines:
ast-grep rules, dprint, the TypeScript checker and a residual ESLint config. Moving a rule
from ESLint to another engine is only a port if the policy stays the same. "This ast-grep
rule looks equivalent" or "TypeScript has a diagnostic for that" are claims, and the first
real-corpus runs disproved several of them:

- Ports that were exact on hand-written fixtures disagreed on real code, for example
  `one-var` (1,021 of 1,479), `no-return-assign` (18 of 126) and `no-sequences`.
- TypeScript mappings that were exact on fixtures were partial on 5,110 real files:
  `no-undef` matched 129 of 587 ESLint findings and reported 1,839 others, and
  `no-use-before-define` matched 0 of 40.
- ESLint itself had version-specific behaviour: ESLint 9's `new-cap` treats
  `Object.prototype` names as exceptions (UPSTREAM.md U3).

## Decision

1. **Measure each rule against the ESLint rule it replaces.** Both engines run over the same
   files: hand-written fixtures and the repository's lockfile-pinned `node_modules`, linted
   with ESLint's inline configuration off. Findings are compared per rule as multisets of
   (file, line).
2. **Ownership needs exactness.** An engine owns a rule in the ledger only when it agrees on
   every finding in every corpus, and the rule fires at least once. Approximate, partial or
   stricter replacements are recorded as candidates, and **ESLint keeps those rules**. A
   distribution may enforce less only by an explicit policy decision, never through a port.
3. **The ledger and the residual config are generated** from neostandard's real effective
   config and the evidence files (`native/tools/ledger.js`). They are never hand-edited.
4. **dprint owns a formatting rule** only when dprint's output over the corpus has zero
   findings for that rule, and formatting is idempotent. *[ADR 0019](0019-dprint-owns-core-layout-rules.md)
   extends this to named core layout rules that ESLint itself autofixes (`curly`).*
5. **The TypeScript checker owns no rule in neostandard-native,** even where it agrees exactly.
   neostandard does not type-check. Owning a rule through `tsc` would make every user run
   `checkJs` and receive all of its other diagnostics, which changes the policy. The exact
   results are kept as candidates for layers that already type-check, such as the voxpelli
   layer, which extends `@voxpelli/tsconfig`.
6. **The target is ESLint 10**, the line neostandard 0.14 targets, by merging
   voxpelli/eslint-config#510 into this branch. Ports follow ESLint 10, not 9.x quirks.

## Consequences

- The ledger says less than a hopeful mapping would: today 49 of 154 rules move to ast-grep,
  and none to tsc.
- Every claim on the landing page and in STATUS.md traces back to an evidence file with tool
  versions and a corpus digest.
- Evidence goes stale when the lockfile changes. The corpus grew from 4,154 to 5,110 files
  after #510, and one rule (`no-return-assign`) needed a fix. Re-running the tools is part of
  any dependency update.
- Line-grain comparison can hide a same-line difference in column or count, which the
  fixtures guard against by keeping one construct per line.

**Note (2026-12-16, later):** [ADR 0022](0022-tsc-owns-no-undef.md) supersedes §5 for
`no-undef`: by maintainer decision, a TypeScript checker filtered to that rule owns it, and it is
exact on both corpora. Plain tsc still owns no rule in neostandard-native.

**Note (2026-12-16):** [ADR 0021](0021-post-eslint-direction.md) supersedes §2: a rule may leave
ESLint with documented differences, once the ledger has an `approximate` owner status. Until that
is built, exactness is still enforced. It also reopens §5: tsc is measured first for the rules
needing scope or control flow, and whether it may own any in neostandard-native is undecided.

**Note (2026-12-15):** "exact" means exact on the measured fixtures and corpus. Edge-case fixtures later
showed five ports counted as exact had gaps; see ADR 0020.

**Note (2026-12-17):** the maintainer confirmed where the evidence is checked: when a distribution
is built, by its maintainers (the differential, rule tests, the parenthesis sweep and ESLint's own
tests, tied to lockfile digests), and not when a project uses it. A consuming project's
`configsrc check` verifies outputs and ownership only, and needs no ESLint to referee. Per-project
verification on the consumer's own code is not planned.
