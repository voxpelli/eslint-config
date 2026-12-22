# Experiment: reachability of our own (D3, control flow)

**Status:** spike, measured 2026-12-22. Not shipped: whether neostandard-native grows owners of its
own beyond the scope model is open decision 4 in [STATUS.md](../../../STATUS.md).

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
of ESLint's eight other code-path rules (`array-callback-return`, `consistent-return`,
`constructor-super`, `getter-return`, `no-this-before-super`, `no-unreachable-loop`,
`no-useless-return`, `require-atomic-updates`), 586 snippets that ESLint parses, join as extra
fixtures, with their variants.

| Rule | Fixtures | Extra fixtures | Real | ESLint's tests | Parens | Comments |
| --- | --- | --- | --- | --- | --- | --- |
| `no-unreachable` | 26/0/0 | 16/0/0 | 0/0/0 | 48/0/0 | 477/0/0 | 2,422/0/0 |
| `no-fallthrough` | 24/0/0 | 6/0/0 | 39/0/0 | 34/0/0 | 452/0/0 | 1,530/0/0 |

Exact on every corpus: 38 fixture files, 586 extra fixtures, 5,110 real files, 155 test cases,
7,561 parenthesis and 26,880 comment variants (`results.json`).

The measurement compares lines. `columns.mjs` compares line and column over every snippet it used
(35,182 files, 4,985 findings): no difference.

```sh
node native/experiments/flow/reach.mjs --out native/experiments/flow/results.json
node native/experiments/flow/columns.mjs
node native/experiments/flow/cases.mjs
```

## What is not covered

- **Real code has no unreachable code.** The real corpus shows only that the model does not
  over-report there; its findings come from tests and fixtures.
- **Not measured:** generators' `yield` beyond ESLint's tests, `using` declarations, labelled
  `continue` across nested `finally` blocks, and deep nesting (not run through `tools/stress.js`).
- **`array-callback-return` and `constructor-super`** are not modelled yet. The first needs "can
  the end of this function be reached" and which returns carry a value, both of which this pass
  has; the second needs per-path facts (`super()` on every path, at most once), which a boolean
  does not carry.

## What it would mean

A model this small (about 620 lines; the path model our own, the rules' details ported) matches ESLint's code paths on these two
rules. That is evidence for decision 4: the scope model is not the only part of ESLint's analysis
that can be rebuilt over TypeScript's parser. Shipping it would add a third owner that is not a
port, under the same gaps as the scope owner (ADR 0024): `eslint-disable` comments do not reach it.
