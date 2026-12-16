# ADR 0021: Direction of the post-ESLint distributions: no all-in-one linter, documented approximation, a command per distribution, JavaScript and TypeScript

**Status:** Accepted (experiment) · **Date:** 2026-12-16

## Context

The post-ESLint gap analysis ([proposal](../proposals/post-eslint/README.md)) found that
neostandard-native has 33 rules left in ESLint, 16 of them needing scope or control-flow
analysis, and that voxpelli-native has 491, 325 of them from eslint-plugin-unicorn. It proposed
measuring oxlint next, because oxlint has most of these rules by name.

The maintainer does not want that. In their words, oxlint, Biome and ESLint are three ways of
doing the same thing: each bundles a parser, a scope analysis, a rule catalogue and a runner into
one product. Replacing ESLint with another such product changes the engine, not the shape. The
native distributions compose general engines (ast-grep, dprint, tsc) instead, with ConfigSrc
composing their configuration.

The maintainer then answered six questions about direction. This ADR records the answers, how
they change earlier ADRs, and what is still open.

## Decision

1. **No all-in-one linter as an engine.** oxlint and Biome are not candidates to own rules. The
   rule counts read from oxlint's rule list stay in the proposal as data only. ESLint stays the
   maintainers' reference: every port is still measured against it.

2. **Scope and control flow: tsc first, then our own proof-of-concept.**
   - First, measure what tsc's JavaScript checking covers of the rules that need scope or
     control flow (for example `noUnusedLocals`, `noFallthroughCasesInSwitch`,
     `allowUnreachableCode: false`, and the errors for assigning to a constant or an import).
   - Then build a small scope and control-flow analysis of our own, as a spike, for what tsc
     does not cover. Part of its purpose is to find out what is actually needed.
   - ADR 0010's earlier tsc evidence sets expectations: `no-undef` matched 129 of 587 ESLint
     findings and reported 1,839 others, and `no-use-before-define` matched 0 of 40.
   - **Open:** ADR 0010 §5 still says tsc owns no rule in neostandard-native, because owning a
     rule would make every user run `checkJs` and get all its other diagnostics. Measuring tsc
     does not change that. Two ways forward, not decided:
     1. The distribution's command filters tsc's output to the diagnostic codes mapped to rules.
        That removes the unrelated diagnostics, but not the cost of type-checking.
     2. tsc owns rules only in layers that already type-check, such as voxpelli; neostandard's
        share goes to the spike.

   - **Note (2026-12-16):** measured ([experiment](../../native/experiments/tsc/README.md)). tsc
     is exact on three rarely firing rules and close on `no-unused-vars` (118 of 121 real
     findings matched by name, extras in named classes). It is partial on eight rules, and has no diagnostic for
     `prefer-const`, the rule that fires most. Work proceeds on the second way forward: tsc owns
     rules only in layers that already type-check, and neostandard's share goes to the spike.
     The maintainer can still reverse this.
   - **Note (2026-12-16):** spike measured ([experiment](../../native/experiments/scope/README.md)).
     A scope model of about 440 lines over TypeScript's parser, with three rules ported from
     ESLint's source, agrees exactly with ESLint:
     - `prefer-const`: 2,437 real findings;
     - `no-redeclare`: 133;
     - `no-use-before-define`: 40.

     None of the three needed types or control flow. The model already records the read and
     write references `no-unused-vars` needs, so neostandard need not depend on tsc for that
     rule either.
   - **Note (2026-12-16):** tsc challenged ([experiment](../../native/experiments/tsc/README.md#challenge)).
     The `no-undef` mapping lacked three codes. With them, tsc agrees on 497 of 498 findings in
     `var`-free real files. Its extras are names in JSDoc types, which ESLint's rule does not read.
     The earlier figure above (129 of 587) came from the incomplete mapping. `lib.dom` was a small
     part: it declares `self`, about half of the 19 misses left. neostandard's own `window`,
     `document` and `navigator` are kept from `standard` (neostandard#131). The working default stands until the maintainer decides; type-checking
     cost and a JSDoc position filter remain the arguments against.
   - **Note (2026-12-16):** decided. The maintainer chose tsc for `no-undef`. A checker filtered
     to that rule is exact on both corpora ([ADR 0022](0022-tsc-owns-no-undef.md)), which also
     adds the intent-verdict procedure to point 3.

3. **"Close enough, documented" replaces exact agreement as the bar** (supersedes ADR 0010 §2).
   - A rule may leave ESLint with known differences, as long as those differences are
     documented.
   - Proposed checkable form, to confirm before it is built:
     - every difference found on the fixtures and the real corpus belongs to a named class
       written in the port's note;
     - each class has a fixture that pins the port's behaviour;
     - the ledger gives the rule an `approximate` owner status with measured matches, misses
       and extras per corpus.

     Without such a form, `no-undef` on tsc (1,839 extras) would count as "documented".
   - Each approximate promotion is a decision per rule, shown with its differences, never a
     batch.
   - **Not implemented:** until the ledger generator has the `approximate` status,
     `ledger.js --check` and the layer generators still enforce exactness. The six approximate
     candidates (`curly`, `no-dupe-keys`, `no-fallthrough`, `no-irregular-whitespace`,
     `no-unexpected-multiline` and `no-useless-escape`) stay in ESLint until then.

4. **voxpelli aims for full parity eventually.** Every rule of `@voxpelli/eslint-config` should
   in time have an owner other than ESLint. This is a goal and starts no porting now: neostandard
   comes first. Hand-written ports cannot reach 325 unicorn rules at the current pace, so the
   spike in point 2 should also say whether it could host rules of that kind.

5. **Each distribution ships its own command,** like neostandard's own command, built on a shared
   library and on peowly (ADR 0015). It runs dprint, ast-grep, tsc and the residual ESLint and
   prints one report with one exit code. ConfigSrc's core still has no task runner (RFC-C §01).
   Not built.

6. **The first native neostandard release covers JavaScript and TypeScript** (extends ADR 0016
   §1). ADR 0016's principle stands: only measured file kinds are handed to other engines. This
   is what is known today:
   - neostandard-native builds on `neostandard()` without the `ts` option, so its effective
     config, and so its ledger, covers no TypeScript at all.
   - With `ts: true`, neostandard swaps each core rule that typescript-eslint extends for its
     `@typescript-eslint/` variant and turns off rules that TypeScript makes redundant
     (`neostandard/lib/ts.js`). TypeScript is a different rule set that needs its own ledger.
   - The real corpus has 357 TypeScript sources that are not declaration files: 353 `.ts` and
     4 `.mts` or `.cts`, 286 of them from `zod`. It has no `.tsx`.
   - Every port declares `language: JavaScript`. Whether a port can serve TypeScript files, or
     each needs a TypeScript variant, is not measured.
   - JSX and TSX stay in ESLint.

7. **The work is built here and split out later.** ConfigSrc and the distributions stay on this
   branch for now, structured so they can move into separate repositories, which the maintainer
   creates. Nothing is published, and no repository is created, because of this decision.

## Consequences

- ADR 0010 §2 (exactness) is superseded by point 3, and §5 (tsc in neostandard) is reopened by
  point 2. Both carry dated notes. ADR 0016 §1 carries a note for point 6.
- The post-ESLint proposal no longer recommends measuring oxlint. Its next steps are the tsc
  measurement, the spike, the `approximate` status, and the TypeScript ledger.
- The ROADMAP question about who runs the engines is closed by point 5. Its oxlint question is
  withdrawn. Two new questions are open: tsc in neostandard (point 2), and how ports serve
  TypeScript (point 6).
- Until point 3 is built, the landing page, STATUS and the ledgers keep reporting exact owners
  only.
