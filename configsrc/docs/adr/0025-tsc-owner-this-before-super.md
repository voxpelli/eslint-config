# ADR 0025: The TypeScript owner also takes `no-this-before-super` in neostandard-native

**Status:** Proposed; in effect in the ledger, maintainer confirmation open · **Date:** 2026-12-22

## Context

The maintainer's order for the rules ESLint still enforces is "tsc first, our own PoC spike for
what remains". ADR 0024 put tsc second for three rules. The open decision it raised asked for tsc's
candidates to be measured first.

`native/experiments/tsc/filtered.mjs` measured every residual rule with a tsc candidate the way the
shipped owners are measured: on the fixtures, 5,110 real files, ESLint's own tests for the rule,
and their parenthesis and comment variants. `no-this-before-super` was exact on all of them
(TS17009 for `this`, TS17011 for `super.x`). The candidates that use other codes were not:
TS2300 fires for both duplicates, TS2540 for any read-only property, and TS2349 for any call of a
non-callable type.

The same measurement, with the layers' compiler options, moved four rules the layers had given to
tsc back to ESLint (STATUS, correction of 2026-12-22).

## Decision

1. **One TypeScript owner, `native/neostandard/tsc.js`, for both rules.** It was `no-undef.js`
   (ADR 0022). One program per batch of files serves both rules, so the second rule costs no
   second check. It prints `file:line:column  message  rule` with ESLint's messages, as
   `scope.js` does, and `--rules` leaves a rule out.
2. **`no-this-before-super` is TS17009 and TS17011**, except in a class that extends `null`,
   `undefined` or a `void` expression. ESLint does not treat those classes as derived (its
   `isNullOrUndefined`), and tsc does for `undefined`. The checker loads no lib, as for
   `no-undef`; these diagnostics need none.
3. **Its own fixtures come first**, refereed by ESLint: `native/fixtures/tsc/this-before-super.js`
   covers `extends null` and `extends undefined`, `this` in a parameter default, `super(this.x)`,
   `super()` in a branch, a loop, `try`/`finally`, `catch` and `switch`, `this` in arrows and in
   nested functions, methods and classes, and `super.x` before `super()`.
4. **Evidence:** `native/tools/tsc-owner-evidence.js` writes `evidence/tsc-owner.json` for both
   rules on every corpus, and the ledger gives a rule to the owner only when every corpus is exact.
   The ledger also fails when `tsc.js` reports a rule it has not taken from ESLint, or reads other
   file kinds than the measured ones.
5. **Authority:** this rule leaves ESLint on the maintainer's standing order "tsc first", not on a
   yes for this rule. It is on the list of open decisions in STATUS.md. Reverting it is one entry
   in the ledger's `DECIDED`.

## Consequences

- neostandard-native moves 129 of 154 rules out of ESLint.
- The layers do not run `tsc.js`. They keep `no-this-before-super` with tsc through their own
  `tsconfig.json`, as "covers" under their options (`tools/tsc-coverage.js`): no misses, but plain
  tsc also reports `this` in a class that extends `undefined` (the own fixture and its variants).
  A layer that type-checks shows that diagnostic anyway, which is why layers accept "covers".
- `no-undef`'s gaps apply here too: `eslint-disable` comments do not reach the checker, and
  `@ts-ignore`, `@ts-expect-error` and `@ts-nocheck` silence it.
- **Limits found by the stress run:** TypeScript overflows the stack on about 1,000 nested
  functions, where ESLint does not (UPSTREAM U19). `tsc.js`, and `scope.js` too, now report such
  a file as unchecked and exit 2, instead of crashing. TypeScript's flow analysis takes about 5 s
  on two 10,000-binding shapes, where ESLint takes 1–2 s; `tools/stress.js` records both as
  exceptions. The same run found a quadratic lookup in `tsc.js` itself (11.6 s on 20,000
  undefined names), which is fixed.
- **Found later (2026-12-22, UPSTREAM U22):** TypeScript's parser misreads `o.⏎f in x`, a member
  name after a line break, and both owners then reported valid code (`no-undef` on `f`). They now
  leave such a file unchecked too (`neostandard/misread.js`); 10 of 69,150 measured files.
- The real corpus has no finding for this rule. Its evidence is ESLint's tests, their variants and
  the own fixtures.
