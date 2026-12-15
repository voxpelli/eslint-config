# Upstream log

Bugs and behaviours in other projects, found while building ConfigSrc. This file is the single
record of them: their status, how to reproduce them, and whether they affect this repository.

**Nothing in this log is reported upstream, and nothing will be filed from this work.** Entries are
logged here only, so the maintainer can decide whether and where to report them.

| # | Project | Summary | Affects this repo? | Latest release | Reported |
|---|---|---|---|---|---|
| [U1](#u1-unicornno-useless-undefined-autofix-emits-invalid-syntax) | eslint-plugin-unicorn | `no-useless-undefined` autofix turns a JSDoc-cast `undefined` into a syntax error | On `main` only (`^64.0.0`); this branch has 80.0.0 via voxpelli/eslint-config#510, which reports but emits no broken fix | **Does not reproduce** in 80.0.0 or 81.0.2 | No; probably not needed |
| [U2](#u2-stylisticarray-bracket-spacing-autofix-deletes-a-jsdoc-type-cast) | @stylistic/eslint-plugin | `array-bracket-spacing` autofix deletes a JSDoc type-cast comment | Yes (5.10.0, via neostandard's style config; unchanged by #510) | **Reproduces** in 6.1.0 (rule deprecated) | No; no existing report found; sibling of #1230 |
| [U3](#u3-eslint-9-new-cap-treats-objectprototype-names-as-exceptions) | eslint | `new-cap` never reports `new x.constructor()`, `new toString()` or any other `Object.prototype` name | On `main` only (ESLint 9.39.5); not on this branch, which merges voxpelli/eslint-config#510 (ESLint 10.16.0) | **Fixed** in 10.x | No; already fixed upstream |

Last verified: 2026-12-15, Node 22.23.5. Versions: `main` uses ESLint 9.39.5; this branch merges
voxpelli/eslint-config#510 and uses ESLint 10.16.0, neostandard 0.14.1, eslint-plugin-unicorn 80.0.0
and @stylistic/eslint-plugin 5.10.0. Latest-release
check: ESLint 10.17.0, eslint-plugin-unicorn 81.0.2 (requires `eslint >=10.4`), and
@stylistic/eslint-plugin 6.1.0, installed in an isolated scratch directory.

---

## U1: `unicorn/no-useless-undefined` autofix emits invalid syntax

- **Found:** while dogfooding `@voxpelli/eslint-config` 25.1.0 on `configsrc/`
- **Affected:** eslint-plugin-unicorn **64.0.0**, the version this repository installs
- **Not reproducible:** 80.0.0 (with ESLint 10.16.0, this branch after merging
  voxpelli/eslint-config#510): the rule still reports, but the CLI applies no fix. 81.0.2 (with
  ESLint 10.17.0) no longer reports this input at all. The fixing release was not bisected.
- **Reaches users through:** `base-configs/additional-rules.js` → `unicornPlugin.configs.recommended`

### Reproduction

```js
// repro.js
let a = /** @type {number|undefined} */ (undefined);
export { a };
```

```js
// repro.config.mjs
import unicorn from 'eslint-plugin-unicorn';
export default [{ plugins: { unicorn }, rules: { 'unicorn/no-useless-undefined': 'error' } }];
```

```bash
npx eslint -c repro.config.mjs --fix-dry-run --format json repro.js
```

**Expected:** `let a;` or no fix.
**Actual output:** `let a);`, a syntax error. The fixer removes `= /** … */ (undefined` but leaves
the closing parenthesis of the type cast.

### Impact and workaround

`eslint --fix` breaks the file, and the next lint run reports a parse error. Workaround used in
`configsrc/test/helpers/conformance.js`: declare the type on the binding instead,
`/** @type {T|undefined} */ let a;`.

### Recommendation

Do **not** file upstream: the latest release does not reproduce it. It goes away here when the
`eslint-plugin-unicorn` dependency moves past 64.x. That upgrade needs ESLint ≥ 10.4, so it is a
major change for this package, and tracked here only as context.

---

## U2: `@stylistic/array-bracket-spacing` autofix deletes a JSDoc type cast

- **Found:** while writing `configsrc/test/lsp/eslint-lsp.test.js`
- **Affected:** @stylistic/eslint-plugin **5.10.0** (pinned by neostandard 0.14.0-next.1) and
  **6.1.0** (latest). In 6.x the rule is deprecated in favour of `@stylistic/list-style`.
- **Reaches users through:** neostandard `lib/configs/style.js` →
  `'@stylistic/array-bracket-spacing': ['error', 'never']`

### Reproduction

```js
// repro.js
const b = 1;
export const a = [/** @type {number} */ (b), 'x'];
```

```js
// repro.config.mjs
import stylistic from '@stylistic/eslint-plugin';
export default [{
  plugins: { '@stylistic': stylistic },
  rules: { '@stylistic/array-bracket-spacing': ['error', 'never'] },
}];
```

```bash
npx eslint -c repro.config.mjs --fix-dry-run --format json repro.js
```

**Expected:** no change. There is no whitespace between `[` and the comment, and a comment should
never be removed by a spacing fix.
**Actual output:** `export const a = [(b), 'x'];`. The type cast is silently dropped. The result
is valid syntax with lost type information, which surfaces later as a TypeScript error far from
the lint run. The same happens with a space before the comment (`[ /** … */ (b), 2]`).

Not reproduced with the replacement rule: `@stylistic/list-style` at its default options reports
nothing for this input in 6.1.0. Whether its defaults check bracket spacing at all was not
investigated.

### Impact and workaround

Silent loss of type information on `eslint --fix` for any `voxpelli()` user who writes JSDoc casts
inside array literals. Workaround used here: avoid casts as array elements; narrow before
building the array (`if (!serverBin) throw …` in `test/lsp/eslint-lsp.test.js`).

### Recommendation

**Policy for this repository: log only. Never file issues or PRs in other repositories from this
work.** This entry exists so a maintainer can decide for themselves.

### Existing upstream reports (searched 2026-12-15, read-only)

GitHub issue search in `eslint-stylistic/eslint-stylistic` for `array-bracket-spacing`,
`array-bracket-spacing comment`, `type cast comment fix`, `removes comment autofix` and
`comment removed fix bracket`. **No existing report of U2 was found.** Closest related items:

| Item | State | Relevance |
|---|---|---|
| [#1230](https://github.com/eslint-stylistic/eslint-stylistic/issues/1230) `rest-spread-spacing`: Autofix removes type-cast comment | Closed 2026-06-25 | **Same bug class in another rule.** Reported on 5.10.0 with a JSDoc cast after `...`; no other rules are mentioned. |
| [#1231](https://github.com/eslint-stylistic/eslint-stylistic/pull/1231) fix(rest-spread-spacing): preserve comments in autofix | Merged 2026-06-25 | Fix pattern: measure spacing with `getTokenAfter(…, { includeComments: true })`. Sibling PRs fixed `keyword-spacing` (#1232) and `generator-star-spacing` (#1233). **`array-bracket-spacing` was not included.** |
| [#1342](https://github.com/eslint-stylistic/eslint-stylistic/issues/1342) `list-style` can't express what deprecated `array-bracket-spacing` and `object-curly-spacing` could | Open (enhancement, has workaround) | Shows the deprecated rule is still in real use on 6.x, so the bug still matters. No maintainer statement on fixing deprecated rules. |

So U2 looks like a missed sibling of the #1230 fix (the same comment-blind token lookup), still
present in 6.1.0. `object-curly-spacing` may have the same pattern; that was not tested.

---

## U3: ESLint 9 `new-cap` treats `Object.prototype` names as exceptions

Found while porting `new-cap` to ast-grep (the differential test flagged 5 extra ast-grep
findings, all `new this.constructor(...)` or `new x.constructor(...)`).

### Reproduction

```js
// new-cap: ['error', { newIsCap: true, capIsNew: false, properties: true }]  (neostandard's options)
new a.constructor(); new a.toString(); new a.valueOf(); new a.foo(); new constructor(); new hasOwnProperty()
```

| ESLint | Reported columns |
|---|---|
| 9.39.5 (`main`) | `63` only (`new a.foo()`) |
| 10.16.0 (this branch, via #510) and 10.17.0 (latest) | `7, 28, 46, 63, 74, 93` (all six) |

In 9.39.5, `lib/rules/new-cap.js` builds the exception map with `newIsCapExceptions.reduce(invert, {})`
and checks `allowedMap[calleeName]`. On a plain object, `allowedMap['constructor']` finds
`Object.prototype.constructor`, so every `Object.prototype` member name counts as an exception.
10.17.0 uses `new Set(config.newIsCapExceptions)`, which does not have the problem.

### Impact and workaround

- Under ESLint 9, `new x.constructor()` (a common pattern) is never reported, nor is any
  other `Object.prototype` name.
- The ast-grep port of `new-cap` follows ESLint 10, which neostandard 0.14 targets. The
  differential test runs on ESLint 10.16.0, after this branch merged voxpelli/eslint-config#510,
  and there the port agrees exactly (81/81 on the real corpus).

### Recommendation

Already fixed upstream; nothing to report.

---

## Observations (not bugs)

Native behaviours that ConfigSrc must design around. They are recorded in
[STATUS.md](STATUS.md#findings-from-real-engine-testing), and nothing about them needs reporting.

- **neostandard `resolveIgnoresFromGitignore`** locates `.gitignore` from `process.cwd()`, not
  from the config file. Loading a dependency's config directly therefore differs from loading it
  through a root config file.
- **vscode-langservers-extracted 4.10.0** (the latest release, May 2024) bundles a vscode-eslint
  server that, with `eslint.experimental.useFlatConfig` on, loads `FlatESLint` from
  `eslint/use-at-your-own-risk`. ESLint 10 removed that export, and the server then turns
  validation off with only a log message: the editor shows no diagnostics. With the setting off,
  the server loads plain `eslint` and detects flat config from `ESLint.configType`; the LSP
  smoke test now does this.
- **ESLint** ignores `node_modules/` by default but not other in-project dependency directories
  such as `policy-deps/`.
- **TOML parsers** smol-toml 1.9.1, go-toml v2.4.3 and toml 0.9.12 all accept TOML 1.1 syntax.
  This is expected of them; it is an open question for the ConfigSrc spec
  ([ADR 0004](docs/adr/0004-determinism-and-toml.md)).
