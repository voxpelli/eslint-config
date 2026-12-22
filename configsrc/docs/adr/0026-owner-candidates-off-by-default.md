# ADR 0026: Owners carry candidates, built and measured, off by default

**Status:** Proposed; in effect, maintainer confirmation open · **Date:** 2026-12-22

## Context

ADR 0024 and ADR 0025 moved rules out of ESLint before the maintainer said yes, and both are open
decisions (STATUS 4 and 5). Two more rules had a route by the end of 2026-12-22:

- `no-unused-vars`. Ported onto the scope model, it is exact on every corpus. Through filtered tsc
  it is only close, with 36 misses on ESLint's tests.
- `no-dupe-args`. TS2300, reported where ESLint reports it, is exact on every corpus.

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
5. Turning a candidate on takes three steps: remove it from `CANDIDATES`, re-measure that owner's
   evidence, and run `npm run generate`. The ledger then owns it only if every corpus agrees
   exactly, as for any owned rule.

The first candidates are `no-unused-vars` in the scope owner and `no-dupe-args` in the TypeScript
owner.

## Consequences

- A yes to decision 4 or 5 is a one-line change, already measured. A no costs nothing shipped.
- The counts stay at 129 until a candidate is turned on. STATUS's decisions table gives the count
  for each answer.
- A candidate in the scope owner has the owner's limits: no autofix and no suppression comment.
  A candidate in the TypeScript owner is silenced by TypeScript's comments (STATUS decision 7).
- The candidates' code ships in the distribution, unused by default. That is the price of
  measuring through the shipped path.
