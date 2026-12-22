# ADR 0024: Our own scope model owns `prefer-const`, `no-redeclare` and `no-use-before-define` in neostandard-native

**Status:** Proposed; in effect in the ledger, maintainer confirmation open · **Date:** 2026-12-22

## Context

ADR 0021 point 2 asked what scope analysis the rules tsc cannot own need. The
[scope experiment](../../native/experiments/scope/README.md) answered with a model of about 440
lines over TypeScript's parser and the three rules ported from ESLint. It was exact on the
fixtures and on 5,110 real files. ROADMAP milestone D3 then said the spike should own the rules it
is exact on, once it is "exact on every corpus, inside the stress budget". `prefer-const` is the
rule of neostandard's residual ESLint config that fires most (2,437 real findings).

D1 and D2 taught that fixtures and real code are not enough: ESLint's own tests and the
parenthesis and comment sweeps found over-reports in ports that were exact on both.

The maintainer chose tsc for `no-undef` explicitly (ADR 0022). The maintainer has not been asked
about these three rules. The direction they set was "tsc first, our own PoC spike for what remains
(partly to figure out what is truly needed)" and "full parity eventually".

## Decision

1. **The owner is `native/neostandard/scope.js`.** It runs on the files it is given, as
   `no-undef.js` (now `tsc.js`) does, and prints `file:line:column  message  rule`, with ESLint's messages.
   - The model is `neostandard/scope/model.js`, which uses TypeScript's `createSourceFile` only:
     no program, no type checker and no lib.
   - The rules are `neostandard/scope/rules.js`, with neostandard's options.
   - Both port code from ESLint 10.16.0 (MIT) and from eslint-scope 9.1.2 (BSD-2-Clause, one
     resolution rule). Their licences ship next to them in `neostandard/scope/NOTICE.md`.
   - Neither package is imported.
2. **The evidence covers every corpus a port faces.**
   - `native/tools/scope-evidence.js` writes `evidence/scope.json` through
     `tools/owner-evidence.js`, the runner it shares with the `no-undef` owner.
   - The corpora are the differential's fixtures, the owner's own fixtures (`fixtures/scope/`,
     all of which ESLint must parse), the real corpus, and ESLint's own tests for the three
     rules. The parenthesis and comment variants of those tests and of the own fixtures are
     corpora too.
   - Every rule runs on every file of every corpus. The ledger gives a rule to the owner only
     when every corpus agrees exactly, and only where neostandard sets the rule the same in
     every measured file kind and path.
3. **The owner applies only to neostandard-native, and only to the measured file kinds** (`.js`,
   `.cjs` and `.mjs`, ADR 0016). neostandard parses no JSX in these kinds.
   - voxpelli-nostyle and voxpelli set the three rules the same way (checked 2026-12-22).
   - They still keep the rules in ESLint, as they do `no-undef`, until they run the owner
     themselves.
4. **Known gaps are recorded in the ledger, not hidden.**
   - **No autofix.** ESLint fixes `prefer-const` (`let` to `const`); the owner only reports it.
   - **No suppression.** `eslint-disable` comments do not reach it, and it has no disable
     comment of its own yet. The maintainer has said a user moves to the applicable new disable.
     For this owner there is none. A project that needs one keeps the rule in ESLint (its own
     config turns it back on) and leaves it out of the owner with `--rules`.
   - **It reads what ESLint cannot.** TypeScript's parser recovers where ESLint stops: JSX in a
     `.js` file, sloppy-mode code, syntax errors. ESLint reports a parse error for such a file
     and nothing else; the owner may report findings on it. No corpus measures such files,
     since ESLint cannot referee them.
   - **Every file is analysed as a module.** This held for these rules on every corpus,
     CommonJS files included.
   - **Only the measured file kinds.** Files of other kinds given to it are skipped
     (`KINDS`), as are `tsc.js`'s (then `no-undef.js`), since ESLint keeps every rule for them (ADR 0016).
     `tools/ledger.js` fails when the list differs from the measured kinds, or when a rule
     either command reports has not left ESLint, which would report every finding twice.
5. **Authority.** The ledger's `SCOPE_OWNED` cites this ADR and D3, not a maintainer decision.
   Making it a maintainer decision, or reverting it, is one line there. It is on the list of
   open decisions.
6. **Not a general engine.** VISION's general engines are tools whose own model expresses a
   policy, such as ast-grep, dprint and tsc. This owner is ESLint rules, ported (three at first, six now), over a
   model we keep. Whether it stays as an owner, or only shows what a general engine must
   provide, is part of the open decision.

## Measurements (2026-12-22)

- **Exact on every corpus**, after three defects found on the way were fixed:
  - **ESLint's tests:** a method's computed key was visited twice.
  - **The parenthesis sweep:** an array pattern's names were read without removing parentheses.
  - **The stress shapes:** a destructuring pattern of n names cost n² (4.9 s for 5,000 names,
    now about 0.1 s).

  The figures are in `evidence/scope.json` and the experiment's README.
- **Stress:** the 12 shapes of `tools/stress.js` and 7 scope-heavy shapes (5,000 `let`s, nested
  functions, wide destructuring, uses before definitions) each take under 0.2 s. `stress.js` now
  times the owner too.

## Consequences

- **Ownership:** 3 more of neostandard's rules leave ESLint, the one that fires most among them.
  The residual ESLint config turns them off for `.js`, `.cjs` and `.mjs` only.
- **A second engine kind of our own.** Unlike an ast-grep port, it sees scope. The shadow guards
  of 21 ports could later ask it instead of searching with ast-grep (ROADMAP D3). That change
  needs its own gates and is not part of this decision.
- **Dependency:** the owner needs `typescript`, as `tsc.js` does.

**Note (2026-12-22, second step):** `no-const-assign`, `no-class-assign` and `no-func-assign` were
added. They need only what the model already records: which variables are `const`, classes or
functions, and their writes that do not initialize (ESLint's `getModifyingReferences`). They are
exact on every corpus: 20, 1 and 2 fixture findings, 46 real `no-func-assign` findings, and ESLint's
own tests and their variants. The model now takes `using` and `await using` as constant,
block-scoped bindings, as ESLint does. neostandard's parser cannot read them yet, so no corpus
measures this. 128 of 154 rules now leave ESLint. The ADR's title names the first three rules;
`scope.js`'s `RULES` is the list.

This step put tsc second, against the maintainer's order "tsc first, our own PoC spike for what
remains". The ledger lists tsc candidates for two of the rules: `no-const-assign` (exact) and
`no-class-assign` (covers). The scope owner took them because it was already measured on every
corpus, and tsc's checks are not yet filtered to ESLint's reports for these rules. In the layers
both stay with tsc (ADR 0018). Which owner keeps them in neostandard-native is part of the open
decision. Until it is made, no rule is added to `RULES`, and the residual rules with tsc
candidates are measured through a filtered tsc check first, as `no-undef` was (ADR 0022).

Measured the same day (`native/experiments/tsc/filtered.mjs`): tsc is exact for
`no-const-assign`, over-reports `no-class-assign` on real code (4, graceful-fs) and misses 17 real
`no-func-assign` findings. Both come from tsc's JavaScript inference: a function that assigns
`this.x` is taken as a class (graceful-fs), and one that takes properties as a namespace (Babel's
helpers). So for `no-class-assign` the scope owner is the better owner, on the data, and
`no-const-assign` could go either way.

**Note (2026-12-22, parser limit):** TypeScript's parser misreads a member name after a line break
(`o.⏎f in x`, UPSTREAM.md U22), and the owned `no-use-before-define` then reported valid code. The
owner now leaves such a file unchecked and exits 2, naming the dot and the fix, as it does for deep
nesting (U19); `neostandard/misread.js` is shared with `tsc.js`. This changes what an owned rule
does on a valid file without a separate yes, so it is listed with the open decisions (STATUS decision 11).
