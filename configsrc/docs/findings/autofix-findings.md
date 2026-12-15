# Finding: `unicorn/no-useless-undefined` autofix emits invalid syntax

**Observed:** 2026-12-15 while dogfooding `@voxpelli/eslint-config` 25.1.0 on this package.
**Plugin:** eslint-plugin-unicorn 64.0.0 (as installed by `npm ci` in this repository), ESLint 9.39.5.
**Status:** reproduced locally; **not reported upstream** (requires approval).

Input:

```js
let a = /** @type {number|undefined} */ (undefined);
export { a };
```

`eslint --fix` with only `unicorn/no-useless-undefined: error` produces:

```js
let a);
export { a };
```

which is a syntax error. The fixer removes `= /** … */ (undefined` but not the closing
parenthesis of the JSDoc type-cast. Reproduce:

```sh
eslint -c repro.config.mjs --fix-dry-run --format json repro.js
```

Workaround used here: declare with a JSDoc type instead (`/** @type {T|undefined} */ let a;`).

## Second finding: `@stylistic/array-bracket-spacing` deletes a JSDoc type-cast comment

**Plugin:** @stylistic/eslint-plugin 5.10.0, via neostandard.
**Status:** reproduced locally; **not reported upstream**.

```js
export const a = [/** @type {string} */ (b), 'x'];
```

reports "There should be no space after '['" with a fix whose range covers the comment,
so `--fix` produces `[(b), 'x']`: the cast is silently dropped (valid syntax, lost type
information, so it surfaces later as a TypeScript error rather than a lint error).
