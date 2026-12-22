# Experiment: tsc on neostandard's scope and control-flow rules

**Status:** 🧪 measured 2026-12-16, for [ADR 0021](../../../docs/adr/0021-post-eslint-direction.md) point 2.
The measurement changed no ledger, evidence file or distribution. Its challenge led to one
later change: a filtered checker owns `no-undef` in neostandard-native ([ADR 0022](../../../docs/adr/0022-tsc-owns-no-undef.md)).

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
node native/experiments/tsc/residual.mjs --out native/experiments/tsc/residual.json
node native/experiments/tsc/filtered.mjs --owner --rules no-unused-vars,no-dupe-args --out native/experiments/tsc/filtered-owner.json
```

## Results

Summed over the fixture corpus and the real corpus. **ESLint** and **tsc agrees** count findings;
**tsc misses** and **tsc extra** count lines.

| Rule | Status | ESLint | tsc agrees | tsc misses | tsc extra |
|---|---|---:|---:|---:|---:|
| `no-const-assign` | exact | 20 | 20 | 0 | 0 |
| `no-obj-calls` | exact | 4 | 4 | 0 | 0 |
| `no-this-before-super` | exact here; "covers" once the owners' fixtures joined (below) | 1 | 1 | 0 | 0 |
| `no-unused-vars` | close; see [below](#unused-variables-matched-by-name) | 367 | 327 | 34 | 61 |
| `no-class-assign` | mapping too broad | 1 | 1 | 0 | 4 |
| `no-import-assign` | mapping too broad | 2 | 2 | 0 | 17 |
| `no-func-assign` | partial | 48 | 31 | 17 | 0 |
| `constructor-super` | partial | 4 | 2 | 2 | 1 |
| `no-undef` | close in code; see [the challenge](#challenge) | 965 | 945 | 19 | 1,842 |
| `no-unreachable` | partial | 26 | 13 | 13 | 7 |
| `no-fallthrough` | partial | 63 | 13 | 50 | 54 |
| `no-redeclare` | partial | 145 | 4 | 139 | 243 |
| `no-use-before-define` | partial | 41 | 1 | 33 | 0 |
| `array-callback-return` | none | 7 | 0 | 7 | 308 |
| `prefer-const` | no diagnostic | 2,480 | | | |
| `no-unmodified-loop-condition` | no diagnostic | 52 | | | |
| `n/process-exit-as-throw` | no diagnostic | 0 | | | |

Five residual rules were not in this run. Measured since (2026-12-22, `residual.mjs`) on their own
ESLint tests, by snippet, with TypeScript's regular-expression diagnostics (TS1499 to TS1538) and
TS80008, a suggestion diagnostic for numbers too large to be exact, through a language service;
and counted on the 5,110 real files. Four controls (a missing group, a duplicate flag, a missing
named group, 2^53 + 1) show those diagnostics fire in this setup:

| Rule | ESLint's tests: snippets ESLint reports | tsc reports too | tsc only | Real findings |
|---|---:|---:|---:|---:|
| `no-invalid-regexp` | 40 of 99 | 0 | 0 | 0 |
| `no-misleading-character-class` | 59 of 98 | 0 | 0 | 1,605 |
| `no-loss-of-precision` | 52 of 141 | 26 | 5 | 0 |
| `no-useless-backreference` | 0 of 1 (the tests build their cases in code; not extracted) | 0 | 0 | 0 |
| `n/no-deprecated-api` | not measured: needs Node.js's API list, not a diagnostic | | | 9 |

TypeScript checks regular-expression literals for syntax and for groups that do not exist. ESLint
checks other things: `no-invalid-regexp` the strings passed to `RegExp`, `no-misleading-character-class`
surrogate pairs and combining marks inside a character class, `no-useless-backreference`
backreferences that can never match. So tsc owns none of the three, and `no-loss-of-precision`
only partly, with extras. The 1,605 real findings of `no-misleading-character-class` are emoji
tables in generated code (`emoji-regex`).

- **Exact:** three rules, each firing only on the fixtures (1 to 20 findings), never on the real
  corpus.
- **Mapping too broad:** the extras for `no-import-assign` and `no-class-assign` are not those
  rules.
  - TS2540 reports any write to a read-only property: `exports.x = void 0`,
    `Array.prototype = {}`, `children.pos += …`.
  - TS2629 treats a constructor function as a class (graceful-fs's `ReadStream = …`).

  Both agree on their few fixture findings only.
- **Why the partial rules differ.** The first version of this list was wrong on `no-undef`;
  [the challenge](#challenge) has the corrected reasons, classified by script.
  - `no-redeclare`: TypeScript allows `var` redeclaration (`for (var j …)` twice in one function).
  - `no-use-before-define`: TypeScript checks block-scoped bindings only
    (`var $$outStack = $$outStack || []`).
  - `no-fallthrough`: TypeScript reports the clause that falls through, where ESLint reports the
    clause fallen into. It also differs on comments and empty clauses.
  - `no-unreachable`: different on all 18 lines; see the challenge.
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
| Of which have a mapped code | 754 (57%) | 3,446 (5%) |

The whole run took 48 s. Peak memory was 1.7 GB in one run and 2.7 GB in another.

## What it means

- **For ADR 0010 §5 (may tsc own rules in neostandard?):** three rules are exact, and
  `no-unused-vars` and `no-undef` (in code) are close, against seven that are partial and three
  that have no counterpart. Unfiltered, 95% of tsc's output on the real corpus maps to none of these rules. Working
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

## Challenge

Run on 2026-12-16 to test whether the first measurement was set up against tsc.
`challenge.mjs` re-runs six rules (`no-undef`, `no-redeclare`, `no-use-before-define`,
`no-unreachable`, `no-fallthrough` and `no-unused-vars`) in four ways:

- **Two setups.** "Original" is the measurement above. "Aligned" changes one thing: `lib.dom`
  gives way to a declaration file holding exactly neostandard's 143 globals. Node's types stay.
- **Two subsets.** All files, and the 4,519 real files with no `no-var` finding (neostandard
  forbids `var`).
- **Four corpora.** The differential's fixtures, the scope spike's 3 fixtures, this repository's
  116 own lint-clean source files, and the real corpus.
- **Labels by script.** `no-undef` lines are labelled JSDoc or code by whether the line holds a
  JSDoc tag (a line-regex heuristic). `no-fallthrough` lines are labelled by the clause before
  them.

```bash
node native/experiments/tsc/challenge.mjs --out native/experiments/tsc/challenge.json
```

### What it found

- **The `no-undef` gap was a harness bug.** The mapping lacked TS2581, TS2592 and TS2593: tsc's
  "install type definitions" variants for `$`/jQuery and test-runner names like `test` and
  `describe`. 440 of the 459 real lines first reported as missed were these.
  With the codes added, on the real corpus:

  | Subset | ESLint | tsc agrees | tsc misses | tsc extra in code | tsc extra in JSDoc |
  |---|---:|---:|---:|---:|---:|
  | All files | 587 | 568 | 19 | 38 | 1,881 |
  | No `var` | 498 | 497 | 1 | 17 | 1,784 |

  - The extras are almost all names in JSDoc types, which ESLint's `no-undef` never reads.
    They share TS2304 with real findings, so owning the rule needs a position filter.
  - The 17 extras in code, all read (the same 17 in both setups):
    - 12 are css-tree lines calling a bare `hasOwnProperty.call(…)`. ESLint lists
      `hasOwnProperty`, `isPrototypeOf` and `propertyIsEnumerable` among its ES5 builtin globals
      (`conf/globals.js`), so its `no-undef` accepts them, and they resolve at runtime. tsc
      reports them.
    - 4 are `typeof` operands in ESLint's RuleTester (`it`, `describe`), which neostandard
      exempts with `typeof: false`.
    - 1 is webpack's `__webpack_require__`, the operand of a `typeof`.
- **`lib.dom` was a small part of the reason.** 10 of the 19 remaining real misses in the
  original setup are `self`, which `lib.dom` declares and neostandard does not. Swapping
  `lib.dom` for neostandard's own globals moved misses from 19 to 13, and not at all on
  `var`-free files. The 13 left: 6 `self` lines that tsc does not report even with no DOM types
  loaded (cause not established), 6 in tslib's helpers, 1 other.
  - The swap is not complete: one of the 13 batches of 400 files still loads `lib.dom`, through
    the `/// <reference lib="dom" />` in highlight.js's type declarations.
- **`no-redeclare` on `var`-free files:** 1 ESLint finding, which tsc agrees on. tsc adds 110:
  - 104 are `const x = require(…)` in sibling blocks, reported as TS2300 "duplicate identifier".
    They come from generated NAPI-RS loaders (oxc-parser, oxc-resolver) whose `@ts-nocheck` the
    harness strips. TS2300 is too broad for this rule.
  - 5 are repeated `exports.x =` style assignments; 1 is a duplicate parameter `_`.
- **`no-fallthrough`, matched by the clause fallen into,** agrees on 15 of 39 real lines
  (20 of 24 on fixtures). The rest, labelled by script:
  - ESLint only (24 real): 22 empty clauses followed by a blank line, which ESLint reports
    (`allowEmptyCase` is off) and tsc does not; 2 empty clauses not explained.
  - tsc only (23 real): 21 intended fallthroughs marked with a comment, which tsc ignores;
    2 other.
- **`no-unreachable`:** the real corpus has no ESLint findings. All 18 differing fixture lines
  were read:
  - ESLint only (13): 11 are `catch` blocks whose `try` cannot throw (`try {}`,
    `try { return 1 }`). ESLint's code-path analysis treats those as unreachable; tsc does not.
    2 are not classified.
  - tsc only (5): 2 are calls behind a constant `false` (`if (x && false) a()`); 3 are not
    classified.
- **The spike's fixtures, three ways.** On its 3 fixture files the scope spike matches ESLint
  exactly (`no-redeclare` 5 of 5, `no-use-before-define` 10 of 10). tsc matches 1 of 5 and 8 of
  10.
- **Little left to test on clean code.** On `var`-free files, `no-redeclare` has 1 ESLint
  finding and `no-use-before-define` and `no-unreachable` have none. This repository's own 116
  files have no findings from either tool for `no-undef`, `no-redeclare`, `no-unreachable` or
  `no-fallthrough`; it type-checks clean under its own `tsconfig.json`, so this corpus has
  nothing for either to find. So for these rules, "close on clean code" is not established; there is
  little for them to find there.

### Intent verdicts

Where tsc and ESLint differ, the question is what the rule is for, not only who matches. Each
class of difference gets one verdict: **match ESLint** (tsc must be filtered or fixed),
**policy** (a deliberate choice either way; the maintainer decides), **improvement** (tsc
catches what the rule exists to catch, and ESLint misses it), **engine defect** (tsc is wrong),
or **moot** (code neostandard already forbids). Checked against each rule's purpose and options.
An accepted improvement is a difference an engine may keep when it takes the rule over; it is
counted apart, not as a miss or an extra. None of these three rules has moved: they stay in ESLint
until an engine is exact on everything else.

| Rule | Class | Intent of the rule | Verdict |
|---|---|---|---|
| `no-undef` | bare `hasOwnProperty` (12 real) | catch names that throw a ReferenceError; ESLint lists `hasOwnProperty`, `isPrototypeOf` and `propertyIsEnumerable` as ES5 globals on purpose, and they resolve | match ESLint: declared (ADR 0022) |
| `no-undef` | `typeof x` operands (5 real: `it`, `describe` and webpack's `__webpack_require__`) | neostandard sets `typeof: false`: probing a global is not using it | match ESLint: filtered (ADR 0022) |
| `no-undef` | names in JSDoc types (1,784 on `var`-free files) | outside the rule; voxpelli turns `jsdoc/no-undefined-types` off | policy: filtered in neostandard-native (ADR 0022) |
| `no-undef` | `self` not reported (6 real) | neostandard does not declare `self`; in JavaScript, tsc takes `self.x = …` as declaring it | engine defect, worked around (ADR 0022) |
| `no-redeclare` | `const x = require()` in sibling blocks, TS2300 (104) | not a redeclaration in JavaScript | engine defect |
| `no-redeclare`, `no-use-before-define` | `var` cases | | moot under `no-var` |
| `no-use-before-define` | `(async () => u6)(); const u6 = 1` (spike fixture) | catch reads in the temporal dead zone; this one throws, but `variables: false` lets ESLint pass it | improvement: **accepted** by the maintainer, 2026-12-16 |
| `no-use-before-define` | parameter default reading a later parameter (spike fixture) | the same; tsc reports it as TS2373 (checked), which the mapping lacks | match ESLint: add the code |
| `no-fallthrough` | "falls through" comments (21 real) | the author's explicit opt-out | policy: a suppression to migrate, not a mismatch |
| `no-fallthrough` | empty clause after a blank line (22 real) | catch a forgotten `break`; an empty clause has none to forget, so ESLint's report is noise | improvement: **accepted** by the maintainer, 2026-12-16 |
| `no-unreachable` | `catch` after a `try` that cannot throw (11 fixture lines, 0 real) | dead code | match ESLint: a documented miss |
| `no-unreachable` | `if (x && false) a()` (2 fixture lines) | dead code; neostandard's `no-constant-condition` already reports the condition | moot: double reporting |
| `constructor-super` | `this` before `super()` (1 fixture line) | `no-this-before-super` already reports it | moot: double reporting |
| `no-func-assign` | Babel helpers that replace themselves (17 real) | catch accidental overwrites; these are deliberate | match ESLint: low value |
| `no-unused-vars` | `_`-prefixed destructured names (3 real, tsc misses) | neostandard sets no ignore pattern, so they count | match ESLint: a documented miss |
| `no-unused-vars` | unused private members, unused JSDoc imports | dead code; neostandard does not enable `no-unused-private-class-members` | improvement: **accepted** by the maintainer, 2026-12-16 |

Not yet read: the 5 unclassified `no-unreachable` fixture lines and the 2 `constructor-super`
misses in source-map.

### Outcome

The maintainer decided that tsc owns `no-undef` in neostandard-native. The owner is a checker
filtered by these verdicts, `native/neostandard/no-undef.js` (now `tsc.js`), and it is exact on both corpora
([ADR 0022](../../../docs/adr/0022-tsc-owns-no-undef.md)).

### The corrected sentence

The first summary said TypeScript "allows var redeclaration, ignores // falls through comments,
and knows browser globals neostandard doesn't declare". Corrected:

- `var` redeclaration: true, but it differs only on code neostandard already forbids.
- falls-through comments: true, and tsc also accepts empty clauses ESLint reports.
- browser globals: true but small. `self` explains about half of the 19 misses left once the
  mapping was fixed. The missing mapping codes explained 440 of the 459 first reported.

neostandard's globals are themselves a historical choice: `globals.es2022` and `globals.node`,
plus `document`, `navigator` and `window`, inherited from `standard`. Two open neostandard issues
propose changing that: #131 (an opt-out for the Node.js globals, and removing the three browser
ones) and #130 (`globals.nodeBuiltin` for ES modules). The aligned setup copies today's list,
for parity. ROADMAP tracks the choice.

## Filtered tsc, scored like a shipped owner (2026-12-22, D3)

`filtered.mjs` asks the question the maintainer's order puts first, "tsc first", for every residual
rule with a tsc candidate in the ledger, and for the three that the scope owner took
([ADR 0024](../../../docs/adr/0024-scope-owner.md)). Each rule is a set of diagnostic codes plus,
where a code is shared, a test on the node. It loads TypeScript's ES lib (no DOM), so `Math` and
the rest have their real types, and it is scored by `tools/owner-evidence.js` on the fixtures, the
real corpus (5,110 files), ESLint's own tests and their parenthesis and comment variants. Counts
are ESLint's findings / missed / extra:

| Rule | Fixtures | Real | ESLint's tests | Parens | Comments | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| `no-this-before-super` (TS17009, TS17011) | 1/0/0 | 0/0/0 | 23/0/0 | 272/0/0 | 1,126/0/0 | **Exact** on these corpora. A tsc owner candidate. The own fixtures added later (`fixtures/tsc/`) show plain tsc also reports `this` in a class that extends `undefined`, which ESLint does not take as derived; the shipped `tsc.js` skips such classes, plain tsc in the layers does not ("covers") |
| `no-const-assign` (TS2588) | 20/0/0 | 0/0/0 | 13/0/0 | 138/0/0 | 342/0/0 | **Exact**, as the scope owner is |
| `no-class-assign` (TS2629) | 1/0/0 | 0/0/**4** | 9/0/0 | 68/0/0 | 194/0/0 | Over-reports: tsc takes a constructor function with `this.x = …` as a class (graceful-fs) |
| `no-func-assign` (TS2630) | 2/0/0 | 46/**17**/0 | 10/0/0 | 70/0/0 | 258/0/0 | Misses 17 real findings: a function that also takes properties (Babel's helpers, assigned to `module.exports`, which then takes `__esModule`) is merged into a namespace, and a write to it is type-checked instead of refused |
| `no-dupe-args` (TS2300 on a parameter) | 1/0/1 → 1/0/0 | 1/0/1 → 1/0/0 | 10/0/12 → 10/0/0 | 10/0/12 → 190/0/0 | 236/18/298 → 1,538/0/0 | **Exact after placement** (2026-12-22): TS2300 fires at every declaration of the name, and also on a parameter that a function declaration in the body redeclares; ESLint reports once per name, at the opening parenthesis of the parameters. `filtered.mjs` now reports it there, once per function and name, and only when two parameters share the name. Its own fixture (`fixtures/dupe-args.cjs`, 6 findings, both redeclaration cases) is exact too; the later counts include that fixture's variants. Few real findings: 1, in `comment-parser`'s tests. Duplicate parameters are a syntax error in modules, strict code, arrows and non-simple lists, so ESLint reports the rule only where a file parses as a sloppy script (the referee retries a file that fails as a module as a script). A candidate, not shipped: it would be a second rule under decision 5 |
| `no-dupe-class-members` (TS2300, TS2393) | 1/0/1 | 0/0/0 | 40/4/34 | 60/42/8 | 1,220/136/1,076 | Far off |
| `no-import-assign` (TS2632, TS2540) | 2/1/2 | 0/0/172 | 59/25/0 | 434/230/0 | 1,504/765/48 | Far off: TS2540 is any read-only property |
| `no-obj-calls` (TS2349, TS2351) | 4/0/14 | 0/0/11 | 76/20/6 | 484/168/48 | 1,032/424/222 | Far off: TS2349 is any call of a non-callable type |
| `no-unreachable` (TS7027) | 26/13/5 | 0/0/0 | 52/16/4 | 409/68/28 | 2,059/603/193 | Far off, in meaning: see [the flow experiment](../flow/README.md), whose own model is exact |
| `no-fallthrough` (TS7029) | 24/17/22 | 39/33/30 | 35/15/26 | 384/160/330 | 1,265/633/1,131 | Far off as is. Placed at the next case and skipped after a fall-through comment (measured with `--rules no-fallthrough`, so on its own tests only): ESLint's tests 34/6/0, parens 374/56/0, comments 1,207/174/0, real 39/26/0, fixtures 24/4/1. What is left: empty cases followed by a blank line (no TypeScript diagnostic) and `do … while (1)` (TypeScript only reads `true` as infinite). The flow model is exact |
| `constructor-super` (TS2377, TS2335, TS17005) | 2/0/1 | 2/2/0 | 74/46/0 | 600/412/0 | 3,195/2,046/0 | Far off: ESLint also checks what a class extends |
| `no-unused-vars` (TS6133, TS6196, TS6192, TS6198, TS6199; `noUnusedLocals`) | 246/1/1 | 121/0/0 | 718/50/0 | 6,085/776/0 | 27,716/2,013/0 | **Close** (2026-12-22), after eight fix iterations; see [below](#no-unused-vars-through-filtered-tsc). A candidate for decision 5, not shipped |

`filtered.json` now also holds an own-fixture corpus (`fixtures/dupe-args.cjs`, `fixtures/unused-vars.js` and their variants), and neutralizes TypeScript's comments, so its counts for the rows measured earlier differ slightly from this table's (`no-fallthrough` on real code, for one: 15 agreed rather than 13).

So, for neostandard-native:

- **`no-this-before-super`** can leave ESLint through a filtered tsc check. It now does: the shipped
  owner (`neostandard/tsc.js`, was `no-undef.js`) reports it from the same `noLib` program as
  `no-undef`, and its own evidence is exact on every corpus ([ADR 0025](../../../docs/adr/0025-tsc-owner-this-before-super.md)).
- **`no-const-assign`** is exact through either owner. **`no-class-assign`** and **`no-func-assign`**
  are exact only through the scope owner: tsc's JavaScript inference treats some functions as
  classes (`this.x = …`) or namespaces (properties assigned to them). This answers part of open decision 4 with data: for those two, tsc is not the better
  owner.
- The other four need more than code filters, so they stay in ESLint (or for a later spike).

### `no-unused-vars` through filtered tsc

The residual rule with the most real findings that is not style (121, after the 1,605 emoji-table
findings of `no-misleading-character-class` and 224 of `no-useless-escape`, whose ast-grep
candidate misses regular expressions with more than one useless escape). Measured with
neostandard's options: `args: 'none'`, `caughtErrors: 'none'`, `ignoreRestSiblings: true`,
`vars: 'all'`. TypeScript reports neither parameters (`noUnusedParameters` stays off) nor catch
bindings, so the options need no filter for what TypeScript reports.

What `filtered.mjs` does with TypeScript's diagnostics:
- **Names.** TS6133 spans a whole import declaration or binding pattern when it holds one name,
  so the name is taken from the message. TS6192, TS6198 and TS6199 cover a whole list; each name
  in it is reported, as ESLint does. Not reported: a JSDoc `@import` (ESLint does not read JSDoc;
  the maintainer accepted reporting it as an improvement on 2026-12-16, so it could be turned on),
  class members (`no-unused-vars` never covers them; TypeScript reports a member tagged `@private`
  in JSDoc even where another file calls it, as `Traverser.getKeys` in ESLint is), and `this.x = 1`,
  which TypeScript takes as declaring a property in a JS file.
- **Placement**, ported from the rule: ESLint reports a variable at its last write in the
  variable's own function scope (the initializer counts), else at its declaration. The binding's
  references are found through the type checker, `export { a }` included.
- **Ported from the rule:** a for-in or for-of target whose loop body starts with `return` counts
  as used (`isForInOfRef`); a property with a rest sibling in its object pattern is not reported,
  the rest element itself is (`hasRestSibling`).
- **Not anchored on a diagnostic:** a destructured name starting with `_`, which TypeScript exempts
  and neostandard does not, is checked from its references, with ESLint's exemptions (parameters,
  catch bindings, exported declarations).
- **A local `require`** from `createRequire` stays used when it is called (TypeScript reads such
  calls as module loads).
- **TypeScript's own comments** (`@ts-nocheck`, `@ts-ignore`, `@ts-expect-error`) are neutralized,
  as the owner's evidence does: a referee condition, since ESLint runs with inline config off. The
  shipped owner honours them as its disables (ADR 0022; STATUS decision 7, decided: keep them).

Counts are line grain (file and line), as every owner's evidence is; the placement above is what
makes the lines agree. Eight fix iterations after the baseline, each measured with
`--rules no-unused-vars` (fixtures / real / ESLint's tests for this rule, as findings / missed /
extra):

| Step | Fixtures | Real | ESLint's tests |
| --- | --- | --- | --- |
| Diagnostics as reported, placed | 246/10/4 | 121/11/9 | 252/77/18 |
| 1. Names from the message | 246/1/4 | 121/4/9 | 252/42/18 |
| 2. The ports, the `_` check, JSDoc `@import` lists | 246/1/2 | 121/1/58 | 252/42/0 |
| 3. `export { a }` counts as a read | 246/1/2 | 121/1/3 | 252/42/0 |
| 4. Parenthesized for-in targets, `require` | 246/1/2 | 121/1/1 | 252/42/0 |
| 5. `this.x = 1` is not a variable | 246/1/1 | 121/1/1 | 252/42/0 |
| 6. The rest element itself is reported (a port bug in step 2); `_` exemptions; no fallback into JSDoc | 246/1/1 | 121/1/1 | 252/36/0 |
| 7. Class members not reported | 246/1/1 | 121/1/0 | 252/36/0 |
| 8. TypeScript's comments neutralized | 246/1/1 | 121/0/0 | 252/36/0 |

Its own fixture (`fixtures/unused-vars.js`, refereed by ESLint first: 9 findings) covers the cases
above and gives 9/2/0: the two misses are the self-update and self-call below.

With every rule on, the spike's full run (`filtered.json`) gives fixtures 246/1/1, real 121/0/0,
ESLint's tests 718/50/0, parens 6,085/776/0, comments 27,716/2,013/0. Run with `--owner` (the
shipped owner's `noLib` program and globals file, where it would ship), `no-unused-vars` and
`no-dupe-args` give the same: real 121/0/0 and 1/0/0, `no-dupe-args` exact everywhere.

What is left, labelled by the intent question (match ESLint, or a silent improvement):
- **Fixtures (1 and 1):** `catch (e) { var e = 1 }` and `catch (e) { for (var e of arr); }` on
  consecutive lines, where a `var` redeclares the catch binding. TypeScript reports both; ESLint
  reports the first and the last-write placement picks the second. An edge case, unclassified.
- **ESLint's tests (36 of 252 for this rule, none on real code):** ESLint's own rules for what is
  not a use. 30 are a variable only updated from itself (`a = a + 1`, `a++`, `a += 1`,
  `x = x.concat(x)`), 4 a function that only calls itself, 1 a rest element in an assignment
  pattern (`({ type, ...coords } = data)`), 1 a `var` in a static block. TypeScript counts the
  first two as uses. ESLint's reading is deliberate and catches dead code, so these are documented
  misses ("close enough, documented"), not improvements. Covering them needs reads and writes per
  reference, which is the scope model's work, not a filter's.

So `no-unused-vars` is close: exact on real code (121 of 121) and on the fixtures but for one
edge case, with its gaps on ESLint's tests named. **Superseded as the route:** the scope model
is exact for the same rule on every corpus, these 36 included
([scope experiment](../scope/README.md#no-unused-vars-on-the-same-model-2026-12-22)), and is the
built candidate (ADR 0026). It is measured with both of the maintainer's
accepted improvements off: unused JSDoc imports and unused `#private` members (dropped with the
other class members) are not reported. A candidate for decision 5, not shipped: wiring it into
`neostandard/tsc.js` is not built, and the counts stay at 129.

The spike's every-rule-on-every-file design applies, so these are also the false positives each
code would add on files about other rules. `filtered.json` holds the full output.

## Files

- `measure.mjs`: the measurement.
- `results.json`: the full output, with the first 25 disagreeing lines per rule and corpus.
- `challenge.mjs` and `challenge.json`: the challenge, with every disagreeing line.
- `unused-vars.mjs` and `unused-vars.json`: the name-level comparison for `no-unused-vars`.
- `filtered.mjs` and `filtered.json`: the filtered tsc check, scored by `tools/owner-evidence.js`.
- `filtered-owner.json`: `no-unused-vars` and `no-dupe-args` in the shipped owner's program (`--owner`).
  Every rule was run so too (2026-12-22): all hold as in the spike's program but `no-obj-calls`
  (it needs the lib's types for `Math`, `JSON` and the like, which the owner's globals file
  declares as values; real code 0 found, 5 extra), `no-const-assign` (one more fixture extra)
  and `no-import-assign` (two fewer fixture extras). `no-dupe-args` is now built in
  `neostandard/tsc.js` as a candidate, off by default, and measured by `tsc-owner-evidence.js`:
  exact on every corpus (ADR 0026).
- `residual.mjs` and `residual.json`: tsc on the five residual rules the first run left out, with controls.
- `fixtures/unused-vars.js`: the `no-unused-vars` cases, refereed by ESLint.
