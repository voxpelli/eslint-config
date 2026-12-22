# Experiment: six syntax and text rules over TypeScript's parser

**Status:** measured 2026-12-22; since moved into the scope owner as candidates, off by default
([ADR 0026](../../../docs/adr/0026-owner-candidates-off-by-default.md)): the rules are now
`neostandard/scope/syntax.js`, `syntax.mjs` runs that module alone, and the fixtures are the scope
owner's (`fixtures/scope/syntax.js`, `whitespace.js`, `bom-only.js`). The owner's evidence
(`evidence/scope.json`) and column pass (`experiments/scope/columns.mjs`) measure them with its
other rules. Whether they are owned is open decision 13 in [STATUS.md](../../../STATUS.md).

Six of neostandard's 25 residual rules read syntax or text only, with no scope model:
`no-dupe-keys`, `no-dupe-class-members`, `no-loss-of-precision`, `no-unexpected-multiline`,
`no-irregular-whitespace` and `unicode-bom`. None became an exact ast-grep port: three have
approximate candidates (`native/neostandard/candidates/`), whose remaining misses need sets of
keys, tokens or source lines that a pattern match does not see. This experiment ports all six to
TypeScript's parser and scanner, as the scope owner reads a file. No dependency is added.

## The port

`neostandard/scope/syntax.js` (about 280 lines; first written as this experiment's `syntax.mjs`) ports
each rule from ESLint 10.16.0, with neostandard's options:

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

Measuring the six through the owner's evidence found one more: a comment variant of ESLint's
`no-use-before-define` tests, `await // c⏎ (async () => {…})()`. ESLint reads a top-level `await`
as the operator in every kind (in `.cjs` too: `var await` is a parse error there), and TypeScript
reparses it so only in a file it takes for a module, one with an import or export. In others the
model saw a call of a name `await`, and `no-unexpected-multiline` reported it. The model's `parse`
now marks every file a module (`fixtures/scope/syntax.js`, `fixtures/scope/await.cjs`).

## Measured

`measure.mjs` (`tools/owner-evidence.js`'s corpora; `result.json`), at file and line; every row
has 0 missed and 0 extra:

| Corpus | `no-dupe-keys` | `no-dupe-class-members` | `no-loss-of-precision` | `no-unexpected-multiline` | `no-irregular-whitespace` | `unicode-bom` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| fixtures (38 files) | 35 | 1 | 0 | 11 | 34 | 1 |
| own fixtures (now `fixtures/scope/`, 3 files) | 13 | 4 | 5 | 6 | 9 | 1 |
| real (5,110 files) | 0 | 0 | 0 | 2 | 0 | 0 |
| ESLint's tests (522 files) | 22 | 40 | 52 | 18 | 171 | 2 |
| parenthesis variants (1,736 files) | 2,456 | 772 | 1,008 | 1,248 | 430 | 0 |
| comment variants (7,043 files) | 9,607 | 3,984 | 3,789 | 4,516 | 1,276 | 12 |

`columns.mjs` compares all six at line, column and message: 0 differences over 14,521 files and
29,443 findings (107 files left out that ESLint cannot parse or TypeScript misreads, UPSTREAM.md
U22).

These rules rarely fire on real code: 2 real findings in all (`no-unexpected-multiline`). Their
value is coverage, not volume: with the four regex rules (`../regex`), ten of the 25 residual
rules have an exact port over the parser the scope owner already uses.

TypeScript's parser is more lenient than ESLint's in places the corpora cannot reach: it accepts
a duplicate `__proto__`, a duplicate private name, `00` in a module, and a class field followed by
a computed method name without a semicolon. ESLint refuses to parse each, so there is nothing to
compare; the file is not valid JavaScript.

## What a yes would need

Removing the six from the scope owner's `CANDIDATES`, re-measuring and regenerating, as for any
candidate (ADR 0026). They widen what the scope owner is, STATUS decision 4's question; a third
owner was not made, as it would parse every file a second time. The three ast-grep candidates
would be dropped.

## Running it

```bash
node native/experiments/syntax/measure.mjs --out native/experiments/syntax/result.json
```

```bash
node native/experiments/syntax/columns.mjs
```
