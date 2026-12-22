# ADR 0026: Owners carry candidates, built and measured, off by default

**Status:** Proposed; in effect, maintainer confirmation open · **Date:** 2026-12-22

## Context

ADR 0024 and ADR 0025 moved rules out of ESLint before the maintainer said yes, and both are open
decisions (STATUS 4 and 5). Two more rules had a route by the end of 2026-12-22:

- `no-unused-vars`. Ported onto the scope model, it is exact on every corpus. Through filtered tsc
  it is only close, with 36 misses on ESLint's tests.
- `no-dupe-args`. TS2300, reported where ESLint reports it, is exact on every corpus.
- `no-unreachable`, `no-fallthrough` and `array-callback-return`. The flow spike's reachability
  pass is exact on every corpus. STATUS had them as a possible third owner that is not a port.

Moving a third and fourth rule without a yes would widen the open decisions. Leaving them in the
experiments would mean they were measured in a spike's program, not through the owner that would
ship them. For `no-unused-vars` the spike's tsc program was not the owner's.

## Decision

1. An owner that is not a port (`neostandard/scope.js`, `neostandard/tsc.js`) exports
   `CANDIDATES`: rules it implements that it does not own. `OWNED` is its other rules.
2. A candidate runs only when `--rules` names it. Without `--rules`, an owner runs `OWNED`.
3. The owner's evidence tool measures candidates in the same run, through the same code path,
   and writes them apart (`candidates` in `evidence/scope.json` and `evidence/tsc-owner.json`).
   The ledger reads `OWNED` and `rules` only, so a candidate stays with ESLint.
4. The distribution check pins both halves for each candidate: silent by default, reported with
   `--rules`. The stress run includes candidates.
5. Turning a candidate on means removing it from `CANDIDATES`, re-measuring that owner's
   evidence and running `npm run generate`. A TypeScript owner's rule also needs an entry in
   the ledger's `DECIDED`, which records the authority for each rule tsc owns. The ledger then
   owns the rule only if every corpus agrees exactly, as for any owned rule. The distribution
   check's row that pins "off by default" becomes a row that pins it on. This was tried with
   all seven candidates on (2026-12-22) and reverted. 136 rules left ESLint (tsc 3, scope 12,
   ESLint 18), both layers kept all seven in ESLint, and every distribution check passed but the
   five "off by default" rows. Tried again with all fourteen on, the six syntax rules and
   `no-obj-calls` included, and reverted: 143 left ESLint (tsc 3, scope 19, ESLint 11), the layers
   unchanged, every check passed but the seven "off by default" rows. The comment-globals
   evidence reads both owners, so it is re-measured too.
6. The ledger lists a built candidate in its candidates column ("built, off by default").

The first candidates are seven in the scope owner and one in the TypeScript owner:
- `no-unused-vars`, `no-unmodified-loop-condition`, `no-import-assign` and `no-obj-calls` in the
  scope owner, on
  its model (the second with neostandard's configured globals, which ESLint resolves references
  to);
- `no-unreachable`, `no-fallthrough` and `array-callback-return` in the scope owner, through
  the flow spike's pass, moved to `neostandard/scope/flow.js`. The same command runs it, but
  only when one of these rules is asked for. This is not a third owner;
- `no-dupe-args` in the TypeScript owner.

Each is also compared at line, column and message with ESLint, not only at line
(`experiments/scope/columns.mjs` for the scope owner).

Added later (2026-12-22): six syntax and text rules in the scope owner, `no-dupe-keys`,
`no-dupe-class-members`, `no-loss-of-precision`, `no-unexpected-multiline`,
`no-irregular-whitespace` and `unicode-bom`, in `neostandard/scope/syntax.js` (STATUS decision 13).
They were measured first in `experiments/syntax`. They read the tree and TypeScript's scanner, not
the scope model, so they widen what the scope owner is, which is decision 4's question; they add
no dependency. A third owner was considered and not made: it would read and parse every file a
second time for no other gain. The four regular-expression rules (decision 12) stay in an
experiment, because a yes for them also needs a dependency on regexpp.

## Consequences

- A yes to decision 4 or 5 is a small, already measured change. A no costs nothing shipped.
- The counts stay at 129 until a candidate is turned on. STATUS's decisions table gives the count
  for each answer.
- A candidate in the scope owner has the owner's limits: no autofix and no suppression comment.
  A candidate in the TypeScript owner is silenced by TypeScript's comments (STATUS decision 7).
- The candidates' code ships in the distribution, unused by default. That is the price of
  measuring through the shipped path.
