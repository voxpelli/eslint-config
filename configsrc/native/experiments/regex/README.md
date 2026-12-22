# Experiment: regular-expression rules over TypeScript's parser (not shipped)

Four of neostandard's 25 residual rules read regular expressions: `no-misleading-character-class`,
`no-useless-escape`, `no-invalid-regexp` and `no-useless-backreference`. All four parse patterns
with regexpp (`@eslint-community/regexpp`), so none fits an ast-grep port or the scope model alone.
TypeScript does not take them either: its checker reports one backreference case and none of the
rest ([tsc experiment](../tsc/README.md)). This experiment asks what an owner for them would need.
Nothing here ships; no dependency is added.

## What ESLint's rules do (read 2026-12-22, ESLint 10.16.0)

| Rule | Patterns it reads | `RegExp` calls | Static values |
| --- | --- | --- | --- |
| `no-misleading-character-class` | regex literals; `RegExp(…)` and `new RegExp(…)` | eslint-utils' `ReferenceTracker` (aliases, `globalThis.RegExp`, destructuring) | `getStaticValue` (pattern), `getStringIfConstant` (flags) |
| `no-useless-backreference` | regex literals; `RegExp` calls | `ReferenceTracker` | `getStringIfConstant` |
| `no-invalid-regexp` | `RegExp` calls only (an invalid literal does not parse) | a callee named `RegExp` that is the global one | string literals only |
| `no-useless-escape` | regex literals, and string and template literals (not their patterns) | none | none |

## All four, exact

`misleading.mjs`, `backreference.mjs`, `invalid.mjs` and `escape.mjs` port
`no-misleading-character-class` (with its character-sequence finders and `utils/unicode`),
`no-useless-backreference`, `no-invalid-regexp` and `no-useless-escape`. They use ESLint's own copy of regexpp, resolved from ESLint's location, so
its messages and version are ESLint's (4.12.2). `misleading.mjs` also ports `utils/char-source.js`
for positions inside string and template literals. Calls of the global `RegExp` are followed with
the scope owner's port of `ReferenceTracker`, now shared as `trackGlobalCalls` in
`neostandard/scope/rules.js` (`no-obj-calls` uses it too). `no-invalid-regexp` reads only a callee
that is the global `RegExp` itself (`SourceCode#isGlobalReference`): the module's configured
`RegExp` variable's references.

Patterns passed to `RegExp(…)` are evaluated as eslint-utils' `getStaticValue` does, with the same
JavaScript semantics (a regex literal is compiled, never run, so `String()`, `+`, `.source` and
`.flags` behave as they would): string, number and regex literals; template literals and
`String.raw` templates with static substitutions; the binary operators it supports; a regex's
`source`, `flags` and the other getters it allows; array literals and their `join`; and an
identifier whose only declaration has a static initializer and is a `const`, or a `let` or `var`
written once and only read after (its `isEffectivelyConst`), an array or regex only while nothing
mutates it. Not ported: unary and logical operators, conditionals, spreads, other calls, object
literals, other member accesses, and the values of built-in globals.

`static-values.mjs` counts what that leaves out, with eslint-utils' own `ReferenceTracker` and
`getStaticValue` in a throwaway ESLint rule: of the `RegExp` calls whose pattern `getStaticValue`
resolves, the evaluator follows 40 of 40 in the real corpus and 35,516 of 35,516 in the snippets
(185 and 2,857 calls have no static pattern). Before the last forms were added, it followed 18 of
the 40. The 22 misses were `+`, mostly over a regex's `.source` (12, in camelcase, cliui and
shell-quote); `[…].join('|')` (6, in six installed copies of ansi-regex, and one more inside a
template in eslint-plugin-security); `String.raw` (2, eslint-plugin-unicorn); and `.source` alone
(1, ESLint's own `ast-utils`). None had a finding, so the corpus comparison alone could not show
them.

Measured with `measure.mjs` (`tools/owner-evidence.js`'s corpora; `result.json`). Agree, missed and
extra are counted at file and line; every row has 0 missed and 0 extra:

| Corpus | `no-misleading-character-class` | `no-useless-backreference` | `no-invalid-regexp` | `no-useless-escape` |
| --- | ---: | ---: | ---: | ---: |
| fixtures (38 files) | 0 | 0 | 0 | 47 |
| own fixtures (`fixtures/`, 4 files) | 26 | 19 | 8 | 27 |
| real (5,110 files) | 1,605 | 0 | 0 | 224 |
| ESLint's tests (293 files) | 68 | 0 | 43 | 49 |
| parenthesis variants (1,890 files) | 7,656 | 2,014 | 1,118 | 1,594 |
| comment variants (4,303 files) | 21,920 | 6,080 | 2,772 | 4,580 |

ESLint's tests for `no-useless-backreference` build their cases in code, which the static
extractor does not follow, so that rule rests on its own fixture and its variants. No real file has
a finding for it or for `no-invalid-regexp`.

`columns.mjs` compares all four at line, column and message: 0 differences over 11,758 files and
49,803 findings (the real corpus, every snippet and the fixtures; 158 files left out that ESLint
cannot parse or TypeScript misreads, UPSTREAM.md U22). The variants of the experiment's own
fixtures found one bug on the way: a parenthesized `String.raw` tag or `join` callee was not
followed, as ESTree has no parenthesis nodes.

`no-useless-escape` reports each useless escape at its backslash, so it closes the one gap of the
ast-grep candidate (STATUS decision 8), which reports a line once: 224 of 224 real findings, where
the candidate counts 142 on the same 137 lines. It also lands the template literals with bare
carriage-return line breaks on ESLint's line, which the candidate puts a line apart, since
TypeScript counts line breaks as ESLint does. One difference from ESLint that the corpora cannot
show: TypeScript's parser accepts some invalid regex literals ESLint refuses to parse, such as
`/\a/u`; there is no ESLint finding to compare, and the file is not valid JavaScript.

Ported but not measured: the `v` flag's branches (`unicodeSets` in all four rules, the class-set
escapes of `no-useless-escape`) and duplicate named groups (`no-useless-backreference` with more
than one group per name). neostandard's parser options reject both, so no corpus here can reach
them.

How it got there: the first run of `no-misleading-character-class` read regex literals only and
missed every `RegExp(…)` call (14 of ESLint's 68 test findings); with the tracker and string
positions, one remained, a template literal with a substitution, which `getStaticValue` evaluates.
The other three were exact on their first run. Probes then showed the evaluator needed
`isEffectivelyConst` and regex aliases (`const r = /\1(a)/; RegExp(r)`), which the corpora did not
exercise; both are in the fixtures now.

What the 1,605 real findings are: 1,478 come from 39 files of one library, emoji-regex, installed
seven times (versions 8.0.0, 9.2.2 and 10.6.0); 86 from esutils and 37 from regjsparser. Every one is
inside a regex literal; no real finding comes through a call.

## What a yes would need

- A dependency on regexpp (MIT), pinned to ESLint's version so the messages match; ESLint ships it,
  but an owner that does not load ESLint must depend on it itself.
- The evaluator: the forms above, about 200 lines. What `getStaticValue` follows beyond them is
  not ported; `static-values.mjs` finds none of it in these corpora, but a project that builds
  patterns with, say, a conditional would be under-reported.
- A home. The scope owner reads one file with TypeScript's parser and has the tracker; adding the
  rule there makes it a regex owner too (STATUS decision 4's question of how wide that owner
  should be). A third owner would duplicate the scope analysis for calls.

`no-useless-escape` needs neither the tracker nor the evaluator: it reads string, template and regex
literals only. It could replace the ast-grep candidate in whichever owner takes the other three.

## Running it

```bash
node native/experiments/regex/measure.mjs --out native/experiments/regex/result.json
```

```bash
node native/experiments/regex/columns.mjs
```

```bash
node native/experiments/regex/static-values.mjs
```

The last two read the snippets the first writes under `native/.work/regex-experiment`.
