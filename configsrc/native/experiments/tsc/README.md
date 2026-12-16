# Experiment: tsc on neostandard's scope and control-flow rules

**Status:** 🧪 measured 2026-12-16, for [ADR 0021](../../../docs/adr/0021-post-eslint-direction.md) point 2.
No ledger, evidence file or distribution changes.

## Question

Of neostandard's 16 remaining rules that need scope or control-flow analysis, which can the
TypeScript checker express, how closely does it agree with ESLint, and what does it cost? The
results also tell the planned spike what it has to provide. `no-fallthrough` is included too:
it is one of the close-but-not-exact ast-grep candidates.

## Method

`measure.mjs` reuses the differential's corpora and `tools/tsc-coverage.js`:

- **Corpora:** 37 fixture files, and 5,110 real files from the lockfile-pinned `node_modules`
  (85 ESLint cannot parse are left out).
- **ESLint:** runs neostandard's effective config, with only these 17 rules on and inline config
  off.
- **tsc:** TypeScript 6.0.3 checks the same files with `checkJs`. Each rule maps to the
  diagnostic codes that express it.
- **Comparison:** findings are compared per rule as multisets of (file, line).
- **Mappings:** the 12 existing ones, plus two new ones:
  - `array-callback-return` to TS7030 (`noImplicitReturns`);
  - `no-fallthrough` to TS7029 (`noFallthroughCasesInSwitch`).

```bash
node native/experiments/tsc/measure.mjs --out native/experiments/tsc/results.json
```

## Results

Summed over the fixture corpus and the real corpus. **ESLint** and **tsc agrees** count findings;
**tsc misses** and **tsc extra** count lines.

| Rule | Status | ESLint | tsc agrees | tsc misses | tsc extra |
|---|---|---:|---:|---:|---:|
| `no-const-assign` | exact | 20 | 20 | 0 | 0 |
| `no-obj-calls` | exact | 4 | 4 | 0 | 0 |
| `no-this-before-super` | exact | 1 | 1 | 0 | 0 |
| `no-class-assign` | covers (stricter) | 1 | 1 | 0 | 4 |
| `no-import-assign` | covers (stricter) | 2 | 2 | 0 | 17 |
| `no-func-assign` | partial | 48 | 31 | 17 | 0 |
| `constructor-super` | partial | 4 | 2 | 2 | 1 |
| `no-unused-vars` | partial | 367 | 327 | 34 | 61 |
| `no-undef` | partial | 965 | 506 | 458 | 1,842 |
| `no-unreachable` | partial | 26 | 13 | 13 | 7 |
| `no-fallthrough` | partial | 63 | 13 | 50 | 54 |
| `no-redeclare` | partial | 145 | 4 | 139 | 243 |
| `no-use-before-define` | partial | 41 | 1 | 33 | 0 |
| `array-callback-return` | none | 7 | 0 | 7 | 308 |
| `prefer-const` | no diagnostic | 2,480 | | | |
| `no-unmodified-loop-condition` | no diagnostic | 52 | | | |
| `n/process-exit-as-throw` | no diagnostic | 0 | | | |

- **Exact or stricter:** five rules, all of them "assigning to or calling the wrong kind of
  binding". polint was also exact on rules of this kind. All five fire only on the fixtures: the real corpus
  has no ESLint findings for them, so their agreement rests on 1 to 20 findings each.
- **The rules that fire most are the ones tsc does not have.** `prefer-const` (2,480 findings,
  more than all the other rules together) and `no-unmodified-loop-condition` have no TypeScript
  diagnostic. `no-undef`, `no-redeclare`, `no-use-before-define` and `no-fallthrough` follow
  different semantics:
  - TypeScript allows `var` redeclaration;
  - it sees DOM and lib globals that neostandard does not declare;
  - it checks use-before-define only for block-scoped bindings.
- **`array-callback-return` maps to nothing.** TS7030 reports functions where only some paths
  return a value. ESLint reports array callbacks that return nothing at all.

## Cost

Measured in one process on this container. The real corpus is library code from `node_modules`,
checked without its own `tsconfig.json` or types, so the noise figures are high compared with a
consumer project.

| | Fixtures (37 files) | Real (5,110 files) |
|---|---:|---:|
| ESLint, these 17 rules | 0.3 s | 12.1 s |
| tsc, `checkJs` | 0.9 s | 32.9 s |
| All tsc diagnostics in the corpus files | 1,331 | 70,599 |
| Of which have a mapped code | 754 (57%) | 3,006 (4%) |

The whole run took 48 s, with peak memory of 1.7 GB.

## What it means

- **For ADR 0010 §5 (may tsc own rules in neostandard?):** at most five rules agree, and they fire
  rarely. tsc took 2.7 times as long as ESLint for these rules. Unfiltered, 96% of its output on
  the real corpus is unrelated to any of them. If tsc were ever used in neostandard, the
  distribution's command would have to filter by code, as ADR 0021 point 2 says.
- **For the spike:** what tsc cannot do sets its scope. Most of it is one scope model:
  - declarations and references, with read and write marked: `prefer-const`, `no-redeclare`,
    `no-use-before-define`, `no-unused-vars`, `no-undef`, `no-unmodified-loop-condition`;
  - neostandard's globals, not the DOM's;
  - `var` hoisting and Annex B.

  The control-flow part is reachability (`no-unreachable`, `no-fallthrough`,
  `array-callback-return`, `constructor-super`).

## Files

- `measure.mjs`: the measurement.
- `results.json`: the full output, with the first 25 disagreeing lines per rule and corpus.
