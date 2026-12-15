# Migration guide

This guide covers breaking changes when upgrading `@voxpelli/eslint-config`.

## Upcoming

### Requires a newer Node.js version

#### What broke

Node.js 20 is no longer supported, and neither are Node.js 25 or early releases of Node.js 22, 24 and 26. This package now requires Node.js `^22.23.0 || ^24.18.0 || >=26.4.0`, the range required by its newest bundled plugins.

#### How to migrate

Upgrade the runtimes you lint on (local development and CI) to Node.js 22.23.0 or later in the 22.x line, 24.18.0 or later in the 24.x line, or 26.4.0 or later. Since this is a development dependency, your own package's `engines` only needs to change if you lint on every supported runtime.

### Changed JavaScript and TypeScript defaults

#### What broke

JSX files are no longer included by default: `noJsx` now defaults to `true`. Semicolons and TypeScript remain enabled by default through `semi: true` and `ts: true`.

#### How to migrate

If your project lints JSX, pass `noJsx: false` to `voxpelli()`. Set `semi` or `ts` explicitly only when overriding their enabled defaults, for example `semi: false` or `ts: false`.

### Removed CommonJS option

#### What broke

The `cjs` option has been removed. ESM is now the expected standard mode for all users. Mocha linting remains bundled and enabled by default; use `noMocha: true` to disable it. The standalone `browserFiles()` and `cliFiles()` factories now also require an `ignores` argument.

#### How to migrate

1. Remove `cjs` from `voxpelli()` options. `.cjs` files receive the script Node.js configuration automatically.
2. When using standalone profile factories, pass your base configuration's ignore patterns: `browserFiles(globs, ignores)` and `cliFiles(globs, ignores)`.

### Requires ESLint 10

#### What broke

The `eslint` peer dependency is now `^10.6.0`; ESLint 9 is no longer supported. ESLint 10 also changes a default this config inherits: [`no-shadow-restricted-names`](https://eslint.org/docs/latest/rules/no-shadow-restricted-names) now reports shadowing of `globalThis`.

#### How to migrate

1. Upgrade with `npm install --save-dev eslint@^10.6.0` (or `install-peerdeps --dev @voxpelli/eslint-config`).
2. Follow the [ESLint 10 migration guide](https://eslint.org/docs/latest/use/migrate-to-10.0.0) for anything outside this config, such as custom rules, `/* eslint-env */` comments and removed CLI flags.
3. Rename any local variable or parameter called `globalThis`.

### Updated bundled ESLint plugins

#### What broke

The bundled plugins moved to new major versions: `eslint-plugin-unicorn` 80, `eslint-plugin-mocha` 12, `eslint-plugin-jsdoc` 65, `eslint-plugin-package-json` 1, `eslint-plugin-es-x` 10 and `jsonc-eslint-parser` 3. As a result:

* **New `unicorn` rules are enabled**, mostly auto-fixable (eg. `prefer-array-from-async`, `no-useless-else`, `require-spread-parentheses`, `prefer-split-limit`, `consistent-conditional-object-spread`, `prefer-unicode-code-point-escapes`). Opinionated readability rules are enabled as warnings (eg. `no-unreadable-for-of-expression`, `prefer-early-return`, `require-array-sort-compare`). New rules that conflict with this config's conventions are deactivated, see the README.
* **`unicorn/prefer-array-from-async` rewrites accumulation loops to `Array.fromAsync()`**, which requires Node.js 22. In projects that still support older Node.js versions or don't include `ESNext.Array` in their TypeScript `lib`, the autofix causes type errors and runtime failures on those versions.
* **`unicorn/prevent-abbreviations` was replaced by `unicorn/name-replacements`**, which stays deactivated. `unicorn/no-array-for-each` was renamed to `unicorn/no-for-each` and is still enforced; disable comments that name the old rule now fail with "Definition for rule … was not found". Other deprecated rules were replaced: `no-hex-escape` (by `prefer-literal-ascii` and `prefer-unicode-code-point-escapes`), `no-instanceof-array` (by `no-instanceof-builtins`), `no-length-as-slice-end` (by `no-unnecessary-slice-end`), `no-array-push-push` (by `prefer-single-call`), `prefer-json-parse-buffer` (by `consistent-json-file-read`) and `prefer-dom-node-dataset` (by `dom-node-dataset`).
* **Some `eslint-disable` comments become unused**, for example ones for `unicorn/no-hex-escape`, or ones for `unicorn/prefer-ternary` and `unicorn/import-style` whose behavior narrowed. `--report-unused-disable-directives` reports them.
* **`eslint-plugin-mocha` removed rules**: `no-global-tests`, `no-hooks-for-single-case`, `no-return-and-callback`, `no-setup-in-describe`, `no-sibling-hooks` and `no-top-level-hooks`. Disable comments that name them now fail with "Definition for rule … was not found". New recommended rules such as `consistent-structure`, `no-async-and-done` and `no-top-level-tests` are enabled.
* **`jsdoc/ts-ban-ts-comment`** warns on `// @ts-ignore`, `// @ts-expect-error` and `// @ts-nocheck` that don't say why they're needed.
* **`security/detect-invisible-characters`** warns on invisible Unicode characters in source code.
* **`eslint-plugin-package-json`** adds `valid-*` rules for `browser`, `gypfile`, `libc` and `peerDependenciesMeta`.
* **The `jsoncParser` export is now the ES module namespace** of `jsonc-eslint-parser` 3, which no longer has a default export. It has the same members (plus `tokenize`) and still works as `languageOptions.parser`.

#### How to migrate

1. If your project supports Node.js versions older than 22, raise its `engines.node` to Node.js 22 or later. Also make sure TypeScript includes `ESNext.Array` in its `lib`, eg. by extending `@voxpelli/tsconfig/node22.json`, even if you already require Node.js 22. Do both before running the autofix, so `Array.fromAsync()` is both available and type-checked. Code that runs in browsers also needs browsers that support it (eg. Safari 16.4 or later). If you can't do this yet, turn the rule off until you can:

   ```js
   export default [
     ...voxpelli(),
     { rules: { 'unicorn/prefer-array-from-async': 'off' } },
   ];
   ```

2. Run `npx eslint --fix .` to apply the auto-fixable changes, then review the diff. Some fixes produce code that other rules then report, eg. `!!` coercions reported by `unicorn/no-useless-coercion`, so lint and type check again after fixing. If a fix breaks TypeScript narrowing, as `Boolean(…) && …` from `unicorn/prefer-logical-operator-over-ternary` can, write the condition out instead of reverting the fix.
3. Remove the `eslint-disable` comments that are reported as unused, or that name the removed `mocha` rules. Rename the ones that name `unicorn/no-array-for-each` to `unicorn/no-for-each` instead of removing them, as the rule is still enforced. Rename it in your own config too, as an override that enables the old name stops ESLint with "Could not find".
4. Add a description to each `// @ts-ignore`, `// @ts-expect-error` and `// @ts-nocheck` that lacks one, eg. `// @ts-expect-error -- the types lack the overload`.
5. Rename any `unicorn/prevent-abbreviations` entries in your own config to `unicorn/name-replacements`.

### Updated neostandard and `@stylistic`

#### What broke

`neostandard` moved from 0.13 to 0.14, which brings `@stylistic/eslint-plugin` from 2.11 to 5.10. Several of its formatting rules report more than before, eg. `@stylistic/indent` and `@stylistic/operator-linebreak`.

`neostandard` 0.14 also limits its configs to JavaScript and TypeScript files. This config registers every bundled plugin for all files, so rule overrides without `files`, eg. `{ rules: { '@stylistic/indent': ['error', 2] } }`, keep working.

With the default `noJsx: true`, that scope leaves out `.jsx` and `.tsx` files, so ESLint now skips them without a warning. Before, `.tsx` files were linted with the TypeScript parser. To keep linting `.tsx` files, pass `filesTs: ['**/*.tsx']`. For `.jsx` files, or to also get the JSX rules, pass `noJsx: false`.

`neostandard` 0.14 also brings `eslint-plugin-n` 18, which no longer enables `n/no-unpublished-bin`. Disable comments for it are reported as unused.

#### How to migrate

If your project has `.tsx` or `.jsx` files, add the option above. Then run `npx eslint --fix .` and review the diff. The `@stylistic` rules are auto-fixable.

`@stylistic/func-call-spacing` was renamed to `@stylistic/function-call-spacing`. Disable comments that name the old rule now fail with "Definition for rule … was not found", and overrides that enable it stop ESLint with "Could not find", so rename both.

### Stay on TypeScript 6.0.x

#### What broke

Nothing in this config changed, but TypeScript 7 is now the `latest` release on npm, and the `typescript-eslint` bundled through `neostandard` only supports `typescript <6.1.0`. npm does not warn about the mismatch, and with TypeScript 7 installed, linting crashes – even for plain JavaScript files, as TypeScript support is enabled by default (`ts: true`).

#### How to migrate

Keep `typescript` at `~6.0.3` until `typescript-eslint` supports TypeScript 7.
