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
node native/experiments/tsc/unused-vars.mjs --out native/experiments/tsc/unused-vars.json
```

## Results

Summed over the fixture corpus and the real corpus. **ESLint** and **tsc agrees** count findings;
**tsc misses** and **tsc extra** count lines.

| Rule | Status | ESLint | tsc agrees | tsc misses | tsc extra |
|---|---|---:|---:|---:|---:|
| `no-const-assign` | exact | 20 | 20 | 0 | 0 |
| `no-obj-calls` | exact | 4 | 4 | 0 | 0 |
| `no-this-before-super` | exact | 1 | 1 | 0 | 0 |
| `no-unused-vars` | close; see [below](#unused-variables-matched-by-name) | 367 | 327 | 34 | 61 |
| `no-class-assign` | mapping too broad | 1 | 1 | 0 | 4 |
| `no-import-assign` | mapping too broad | 2 | 2 | 0 | 17 |
| `no-func-assign` | partial | 48 | 31 | 17 | 0 |
| `constructor-super` | partial | 4 | 2 | 2 | 1 |
| `no-undef` | partial | 965 | 506 | 458 | 1,842 |
| `no-unreachable` | partial | 26 | 13 | 13 | 7 |
| `no-fallthrough` | partial | 63 | 13 | 50 | 54 |
| `no-redeclare` | partial | 145 | 4 | 139 | 243 |
| `no-use-before-define` | partial | 41 | 1 | 33 | 0 |
| `array-callback-return` | none | 7 | 0 | 7 | 308 |
| `prefer-const` | no diagnostic | 2,480 | | | |
| `no-unmodified-loop-condition` | no diagnostic | 52 | | | |
| `n/process-exit-as-throw` | no diagnostic | 0 | | | |

- **Exact:** three rules, each firing only on the fixtures (1 to 20 findings), never on the real
  corpus.
- **Mapping too broad:** the extras for `no-import-assign` and `no-class-assign` are not those
  rules.
  - TS2540 reports any write to a read-only property: `exports.x = void 0`,
    `Array.prototype = {}`, `children.pos += …`.
  - TS2629 treats a constructor function as a class (graceful-fs's `ReadStream = …`).

  Both agree on their few fixture findings only.
- **Why the partial rules differ** (checked on sample lines in `results.json`):
  - `no-redeclare`: TypeScript allows `var` redeclaration (`for (var j …)` twice in one function).
  - `no-use-before-define`: TypeScript checks block-scoped bindings only
    (`var $$outStack = $$outStack || []`).
  - `no-undef`: TypeScript knows DOM globals that neostandard does not declare (`self`).
  - `no-fallthrough`: TypeScript ignores `// falls through` comments, so it reports every
    intended fallthrough. It also reports the clause that falls through, where ESLint reports the
    clause fallen into.
  - `no-unreachable`: both report in the same files but on different lines. Not classified
    further.
- **The rule that fires most has no TypeScript diagnostic.** `prefer-const` has 2,480 findings,
  more than all the other rules together. `no-unmodified-loop-condition` has none either.
- **`array-callback-return` maps to nothing.** TS7030 reports functions where only some paths
  return a value; ESLint reports array callbacks that return nothing at all. The fixtures have no
  ESLint finding for it, so "none" rests on 7 real lines.

### Unused variables, matched by name

Matching by line undercounts `no-unused-vars`:
- For a variable that is only ever assigned, ESLint reports its last write and tsc its
  declaration.
- tsc reports a list where every entry is unused (`import { a, b }`) as one diagnostic.

`unused-vars.mjs` matches by (file, variable name) instead, and counts a whole-list diagnostic for
every ESLint finding on its line.

| | Fixtures (37 files) | Real (5,110 files) |
|---|---:|---:|
| ESLint findings | 246 | 121 |
| matched on the same line | 204 | 92 |
| matched on another line | 17 | 26 |
| matched by a whole-list diagnostic | 25 | 0 |
| **missed by tsc** | **0** | **3** |
| different-line matches whose name occurs more than once in the file | 6 of 17 | 0 of 26 |
| extra in tsc: JSDoc `@import` and type comments | 0 | 16 |
| extra in tsc: private class members | 3 | 1 |
| extra in tsc: other | 7 | 4 |

- **Missed:** all three are destructured names starting with `_` (`const [_, schema] = entry`).
  TypeScript exempts those; neostandard does not.
- **The other extras:**
  - `var` redeclarations, which tsc reports once per declaration (3);
  - a local `const require = createRequire(…)`, whose calls tsc reads as imports, not as uses
    of the binding (3);
  - `this.x = 1` in a function (1), and four lines not classified.

So tsc finds 118 of the 121 unused variables on the real corpus, where every different-line match pairs the only binding of that name in its file. On the fixtures, 6 matches pair a name that occurs more than once in the file and may be two different bindings, so tsc finds between 240 and 246 of 246. Its extras fall into a few named classes, the
largest of which (unused JSDoc imports) are arguably findings neostandard would want. This is
the one residual rule where tsc meets ADR 0021's documented-approximation bar. It is measured
against neostandard's options only, not voxpelli's.

## Cost

These are harness figures, not a like-for-like comparison:
- ESLint ran 17 rules.
- tsc ran a full `checkJs` in 13 programs of 400 files each, with nothing reused between
  programs.
- The real corpus is library code checked without its own `tsconfig.json` or types, which
  inflates the noise.

| | Fixtures (37 files) | Real (5,110 files) |
|---|---:|---:|
| ESLint, these 17 rules | 0.3 s | 12.1 s |
| tsc, `checkJs` | 0.9 s | 32.9 s |
| All tsc diagnostics in the corpus files | 1,331 | 70,599 |
| Of which have a mapped code | 754 (57%) | 3,006 (4%) |

The whole run took 48 s, with peak memory of 1.7 GB.

## What it means

- **For ADR 0010 §5 (may tsc own rules in neostandard?):** three rules are exact and
  `no-unused-vars` is close, against eight that are partial and three that have no counterpart.
  Unfiltered, 96% of tsc's output on the real corpus maps to none of these rules. Working
  default (ADR 0021 note): tsc owns rules only in layers that already type-check, where its other
  diagnostics are already wanted. There, `no-unused-vars` is the first candidate for the
  `approximate` status.
- **For the spike:** what tsc cannot do sets its scope. Most of it is one scope model:
  - declarations and references, with read and write marked: `prefer-const`, `no-redeclare`,
    `no-use-before-define`, `no-undef`, `no-unmodified-loop-condition`;
  - neostandard's globals, not the DOM's;
  - `var` hoisting and Annex B.

  The control-flow part is reachability, plus fallthrough comments: `no-unreachable`,
  `no-fallthrough`, `array-callback-return`, `constructor-super`.

## Files

- `measure.mjs`: the measurement.
- `results.json`: the full output, with the first 25 disagreeing lines per rule and corpus.
- `unused-vars.mjs` and `unused-vars.json`: the name-level comparison for `no-unused-vars`.
