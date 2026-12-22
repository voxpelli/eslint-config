# Experiment: six syntax and text rules over TypeScript's parser (not shipped)

Six of neostandard's 25 residual rules read syntax or text only, with no scope model:
`no-dupe-keys`, `no-dupe-class-members`, `no-loss-of-precision`, `no-unexpected-multiline`,
`no-irregular-whitespace` and `unicode-bom`. None became an exact ast-grep port: three have
approximate candidates (`native/neostandard/candidates/`), whose remaining misses need sets of
keys, tokens or source lines that a pattern match does not see. This experiment ports all six to
TypeScript's parser and scanner, as the scope owner reads a file. Nothing here ships; no
dependency is added.

## The port

`syntax.mjs` (about 300 lines) ports each rule from ESLint 10.16.0, with neostandard's options:

- `no-dupe-keys` and `no-dupe-class-members`: `getStaticPropertyName` over TypeScript's property
  names, with ESTree's values for numeric, bigint, regex, `null` and boolean keys; the `__proto__`
  exception; getter and setter pairs; static and instance members apart. TypeScript parses
  `static constructor () {}` and `static 'constructor' () {}` as constructors, where ESTree has
  static methods: the first run missed those (2 of ESLint's test findings and their variants).
- `no-loss-of-precision`: ESLint's helpers as they are, on the literal's text.
- `no-unexpected-multiline`: the four checks, with TypeScript's scanner for the tokens ESLint
  reads (`(` and `[` after any `)`, and the flags after a second `/`). The flags are ESLint's
  Identifier token, where TypeScript's scanner gives a keyword its own kind: `a⏎/foo/is` was
  missed until a review probe found it, and no corpus had it.
- `no-irregular-whitespace`: ESLint's line and line-terminator scans, with strings skipped
  (neostandard's options).
- `unicode-bom` (`never`): the text, as read before the BOM is stripped. Like ESLint's
  `SourceCode`, the parser is given the text without it, so every position matches. The scope
  model's `parse` did not strip it: on line 1 of a file with a BOM, the scope owner reported one
  column to the right of ESLint (found by probing this; fixed, with `fixtures/scope/bom.js`).

## Measured

`measure.mjs` (`tools/owner-evidence.js`'s corpora; `result.json`), at file and line; every row
has 0 missed and 0 extra:

| Corpus | `no-dupe-keys` | `no-dupe-class-members` | `no-loss-of-precision` | `no-unexpected-multiline` | `no-irregular-whitespace` | `unicode-bom` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| fixtures (38 files) | 35 | 1 | 0 | 11 | 34 | 1 |
| own fixtures (`fixtures/`, 3 files) | 13 | 4 | 5 | 6 | 9 | 1 |
| real (5,110 files) | 0 | 0 | 0 | 2 | 0 | 0 |
| ESLint's tests (522 files) | 22 | 40 | 52 | 18 | 171 | 2 |
| parenthesis variants (1,732 files) | 2,404 | 756 | 988 | 1,224 | 430 | 0 |
| comment variants (7,023 files) | 9,347 | 3,904 | 3,689 | 4,396 | 1,276 | 12 |

`columns.mjs` compares all six at line, column and message: 0 differences over 14,497 files and
28,771 findings (107 files left out that ESLint cannot parse or TypeScript misreads, UPSTREAM.md
U22).

These rules rarely fire on real code: 2 real findings in all (`no-unexpected-multiline`). Their
value is coverage, not volume: with the four regex rules (`../regex`), ten of the 25 residual
rules have an exact port over the parser the scope owner already uses.

TypeScript's parser is more lenient than ESLint's in places the corpora cannot reach: it accepts
a duplicate `__proto__`, a duplicate private name, `00` in a module, and a class field followed by
a computed method name without a semicolon. ESLint refuses to parse each, so there is nothing to
compare; the file is not valid JavaScript.

## What a yes would need

No dependency. A home: the scope owner (wider than scope, STATUS decision 4's question) or a
third owner, the same choice as the regex rules (decision 12). The three ast-grep candidates
would be dropped.

## Running it

```bash
node native/experiments/syntax/measure.mjs --out native/experiments/syntax/result.json
```

```bash
node native/experiments/syntax/columns.mjs
```
