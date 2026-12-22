# Experiment: reachability of our own (D3, control flow)

**Status:** spike, measured 2026-12-22; since moved into the scope owner as candidates, off by
default ([ADR 0026](../../../docs/adr/0026-owner-candidates-off-by-default.md)): the pass is now
`neostandard/scope/flow.js`, with ESLint's messages, and `reach.mjs` imports it. Whether they are
owned is open decision 4 in [STATUS.md](../../../STATUS.md).

## Question

Four of neostandard's residual rules use ESLint's code-path analysis: `no-unreachable`,
`no-fallthrough`, `array-callback-return` and `constructor-super`. "tsc first" says to try
TypeScript before anything of our own. Can either report them as ESLint does?

## tsc first

`experiments/tsc/filtered.mjs` maps TS7027 (`allowUnreachableCode: false`), TS7029
(`noFallthroughCasesInSwitch`) and TS2377, TS2335 and TS17005 to these rules. On the fixtures,
the real corpus, ESLint's tests and their variants, counted as ESLint's findings / missed / extra:

| Rule | Fixtures | Real | ESLint's tests | Parens | Comments |
| --- | --- | --- | --- | --- | --- |
| `no-unreachable` | 26/13/5 | 0/0/0 | 52/16/4 | 409/68/28 | 2,059/603/193 |
| `no-fallthrough` | 24/17/22 | 39/33/30 | 35/15/26 | 384/160/330 | 1,265/633/1,131 |
| `constructor-super` | 2/0/1 | 2/2/0 | 74/46/0 | 600/412/0 | 3,195/2,046/0 |

(ESLint's tests here are those of every rule `filtered.mjs` measures, so the counts differ from
the table below, which uses the two rules' own tests and the extra fixtures.)

The differences are in meaning, not only in where the finding is placed:

- TypeScript narrows `if (true)`, so `while (true) { if (true) break; var x = 1 }` has unreachable
  code for it, and not for ESLint, which only reads literal loop tests.
- ESLint takes a `catch` as unreachable when nothing in its `try` can throw (`try { return }`);
  TypeScript takes every `catch` as reachable.
- In ESLint, `break` and `continue` jump past a `finally`, which is then unreachable if nothing else
  enters it (`try { break } finally {}`).
- ESLint groups consecutive unreachable statements into one finding, and leaves out function
  declarations and `var` without an initializer. TypeScript's ranges differ.
- `no-fallthrough`: TypeScript reports the case that falls, ESLint the next case, and ESLint
  accepts a `falls through` comment. With both of those mapped (`filtered.mjs` places TS7029 at
  the next case and skips it after such a comment), what is left, on the rule's own tests and the other corpora, is 266 misses and 1 extra: ESLint
  also reports an empty case followed by a blank line, for which TypeScript has no diagnostic, and
  ESLint reads `do … while (1)` as an infinite loop, where TypeScript only reads `true` so.
- `constructor-super`: ESLint also checks what a class extends (`extends null`, `extends 100`) and
  `super()` on some paths only.

So tsc does not own any of them. `no-fallthrough` is the closest, and still differs in meaning on
literal loop tests. These differences are the specification for a model of our own.

`n/process-exit-as-throw`, which used to patch ESLint's code-path analysis so that code after
`process.exit()` is unreachable, does nothing under ESLint 10: with all of neostandard on, a file
with a statement after `process.exit()` and one after `return` gets `no-unreachable` for the second
only, with or without that rule. So the referee does not need it, and neither does the model.

## A model of our own

`reach.mjs` walks TypeScript's syntax tree (the parser only: no program, no checker) with one
boolean, "is this point reachable", and a stack of jump targets and `try` contexts. That path model
is our own: its rules were read from ESLint's code-path analysis and checked one at a time against
ESLint (`cases.mjs`, 24 programs). The rules' own parts are ported from ESLint (MIT,
[NOTICE.md](NOTICE.md)): `no-unreachable`'s grouping of consecutive statements, `no-fallthrough`'s
comment lookup and patterns, and the analyzer's test for an identifier reference. ESLint is not
imported.

Measured by `tools/owner-evidence.js` like the shipped owners, with one addition: the test cases
of ESLint's other code-path rules (`array-callback-return`, `consistent-return`,
`constructor-super`, `getter-return`, `no-this-before-super`, `no-unreachable-loop`,
`no-useless-return`, `require-atomic-updates`), 586 snippets that ESLint parses, join as extra
fixtures, with their variants. `array-callback-return` was one of them before it was measured as a
rule, so its own tests are counted twice: as extra fixtures and as ESLint's tests (110 findings in
each).

| Rule | Fixtures | Extra fixtures | Real | ESLint's tests | Parens | Comments |
| --- | --- | --- | --- | --- | --- | --- |
| `no-unreachable` | 26/0/0 | 16/0/0 | 0/0/0 | 48/0/0 | 477/0/0 | 2,422/0/0 |
| `no-fallthrough` | 24/0/0 | 6/0/0 | 39/0/0 | 36/0/0 | 486/0/0 | 1,635/0/0 |
| `array-callback-return` | 0/0/0 | 110/0/0 | 7/0/0 | 110/0/0 | 2,218/0/0 | 5,766/0/0 |

Exact on every corpus: 38 fixture files, 586 extra fixtures, 5,110 real files, 347 test cases
(the three rules' own), 9,701 parenthesis and 32,149 comment variants (`results.json`).
`array-callback-return` is measured with neostandard's options (`allowImplicit` and
`checkForEach` off), as the referee takes them from the effective config.

The measurement compares lines. `columns.mjs` compares line and column over every file it used:
the snippets, the 38 fixtures and all 5,195 real files (48,016 files, 13,437 findings), with no
difference. The measurement leaves out 85 of the real files, which neostandard's `ecmaVersion:
2022` cannot parse (75 use the `v` regular-expression flag, 9 import attributes; UPSTREAM U21);
`columns.mjs` parses them with the latest version.

```sh
node native/experiments/flow/reach.mjs --out native/experiments/flow/results.json
node native/experiments/flow/columns.mjs
node native/experiments/flow/cases.mjs
```

## What is not covered

- **Real code has no unreachable code.** The real corpus shows only that the model does not
  over-report there; its findings come from tests and fixtures.
- **Not measured:** generators' `yield` beyond ESLint's tests, `using` declarations, and labelled
  `continue` across nested `finally` blocks.
- **Size and depth** (shapes like `tools/stress.js`'s, timed by hand, not by that tool): 10,000
  statements, switch cases, labelled loops or array callbacks take 40–180 ms each, and 500 nested
  `try`/`finally` or 900 nested `if` blocks a few milliseconds. Nesting overflows the stack, where
  ESLint lints the file: this pass at 900 nested function declarations (TypeScript's parser at
  1,200), and TypeScript's parser first at 700 nested arrow functions and 2,000 nested `if` blocks
  (UPSTREAM U19). A shipped owner would need the unchecked-file guard that `scope.js` and `tsc.js`
  have.
- **`array-callback-return`** needed nothing new from the path model: whether the end of a
  callback is reachable, and which returns carry a value. What makes a function a callback
  (`map`, `filter`, `Array.from`'s second argument, through `||`, `? :` and an IIFE's `return`) is
  read from the tree, ported from the rule.
- **`constructor-super`** is not modelled, and is not worth modelling against the pinned ESLint.
  Counted first: 2 findings in 5,110 real files, 41 in its own tests. Both real ones are
  `return super(INTERNAL).then(…)` in source-map, reported as a duplicate `super()`: a false
  positive, reported upstream and fixed in ESLint 10.17.0 ([UPSTREAM.md](../../../UPSTREAM.md)
  U20). Matching 10.16.0 would mean reproducing that bug. A model would also need more than this
  pass has: per-path facts (`super()` on some and on every path, joined at every fork, including
  `&&`, `??`, `?.`, `? :`, logical assignment and default parameters) and ESLint's single
  re-propagation along each loop's back edge, which reports `for (;; super()) {}` and
  `do { super() } while (a)` as duplicates. The rule stays in ESLint; what it guards in real code,
  a derived constructor without `super()`, is also TypeScript's TS2377.

## What it would mean

A model this small (about 750 lines; the path model our own, the rules' details ported) matches
ESLint's code paths on these three rules. That is evidence for decision 4: the scope model is not the only part of ESLint's analysis
that can be rebuilt over TypeScript's parser. It ships inside the scope owner, not as a third
owner, with the same gaps (ADR 0024): `eslint-disable` comments do not reach it. Measured there
through the shipped path (`tools/scope-evidence.js`), it is exact on every corpus, and the scope
owner's column pass agrees at line, column and message.
