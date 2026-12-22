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
| [U4](#u4-ast-grep-sgconfigyml-has-no-extends) | ast-grep | `sgconfig.yml` cannot extend another project config | Yes: layers enumerate the base's rule directories ([ADR 0013](docs/adr/0013-altering-inherited-ast-grep-rules.md)) | Missing in 0.51.4 (latest) | No; feature request, no existing issue found |
| [U5](#u5-ast-grep-per-rule-severity-only-on-the-command-line) | ast-grep | Per-rule severity overrides (`--off`, `--error`) exist only on the command line | Yes: the language server cannot see a layer's overrides | Missing in 0.51.4 (latest) | No; feature request, no existing issue found |
| [U6](#u6-ast-grep-a-rule-file-is-accepted-as-a-utility-undocumented) | ast-grep | A rule file listed in `utilDirs` is accepted as a utility, but this is not documented | Yes: rebinding depends on it | Behaves so in 0.51.4 (latest) | No; documentation request |
| [U7](#u7-ast-grep-unknown-sgconfigyml-keys-are-ignored-silently) | ast-grep | Unknown `sgconfig.yml` keys are ignored silently, while rule files reject them | Indirectly: a misspelt key fails open | Behaves so in 0.51.4 (latest) | No; no existing issue found |
| [U8](#u8-dprint-has-no-option-for-generator-and-yield-star-spacing) | @dprint/typescript | No option for the spacing around `*` in `function *` and `yield *`; it always writes `function*` and `yield*` | Yes: neostandard-native's residual ESLint reports `generator-star-spacing` and `yield-star-spacing` on dprint's own output | 0.104.2 | No; an open feature request exists: dprint/dprint-plugin-typescript#572, "star spacing" |
| [U9](#u9-n-process-exit-as-throw-is-inert-on-eslint-10) | eslint-plugin-n | `n/process-exit-as-throw` is `meta.supported: false` with an empty visitor on ESLint 10, so it never reports | Yes: neostandard enables it; it counts in the residual ESLint rules but enforces nothing | As installed via neostandard 0.14.1 | No; no existing issue found by title search |
| [U10](#u10-ast-grep-inside-with-field-and-nthchild-cost-time-per-sibling) | ast-grep | `inside` with `field` and `nthChild` each cost time in proportion to the node's siblings, so a rule can turn quadratic on a long array, argument list, file or `switch` | Yes: six shipped ports were (13 to 27 s on one stress file); rewritten, now under 0.2 s | Behaves so in 0.51.4 (latest) | No; performance report or documentation request |
| [U11](#u11-ast-grep-the-default-report-reprints-the-source-line-per-finding) | ast-grep | The default (rich) report reprints the source line for every finding, so many findings on one long line (minified code) are slow to print | Only through the default reporter; a runner can choose another ([STATUS proposals](STATUS.md#proposals-not-applied)) | Behaves so in 0.51.4 (latest) | No; related open request: ast-grep/ast-grep#2800 (per-rule timing) |
| [U12](#u12-ast-grep-global-utilities-cannot-see-the-callers-metavariables) | ast-grep | A global utility cannot see the calling rule's metavariables; parameterized utilities (0.42) are the designed answer but are marked experimental | Yes: the shadow guard is copied into each port by `native/tools/shadow-guard.js` | Behaves so in 0.51.4 (latest) | No; by design (ast-grep/ast-grep#1994) |
| [U13](#u13-typescript-checkjs-ts2300-duplicate-identifier-on-const-x--require-in-sibling-blocks) | TypeScript | TS2300 "duplicate identifier" for `const x = require()` in sibling blocks of a JavaScript file | Yes: TS2300 owns no rule here | Behaves so in 6.0.3 | Possibly microsoft/TypeScript#45223 (not confirmed) |
| [U14](#u14-typescript-checkjs-selfx--declares-an-otherwise-undeclared-self) | TypeScript | In JavaScript, `self.x = …` makes an undeclared `self` resolve, so no "cannot find name" | Yes: the no-undef checker reports expando-only names | Behaves so in 6.0.3 | None found |
| [U15](#u15-neostandard-parses-cjs-files-as-modules) | neostandard | `neostandard/base` sets `sourceType: 'module'` with no `files`, so `.cjs` files, which Node.js runs as sloppy scripts, are linted in strict mode; a sloppy-only `.cjs` file does not parse | Yes: `no-lone-blocks--script` follows runtime, not ESLint, on `.cjs` files that parse as modules | Behaves so in 0.14.1 | None found; neostandard#130 is related |
| [U16](#u16-tree-sitter-javascript-a-parenthesized-element-of-an-array-destructuring-target-does-not-parse) | tree-sitter-javascript (via ast-grep) | A parenthesized element of a destructuring target (`[(a)] = [1]`, `[...(a)] = [...a]`, `({ x: (e) } = obj)`), valid JavaScript, parses with an ERROR node | Yes: no port can see such a write; recorded as `engine defect` in `rule-divergences.yml` | Behaves so in ast-grep 0.51.4 | None found |
| [U17](#u17-tree-sitter-javascript-a-postfix-update-then-a-parenthesis-on-the-next-line-parses-as-a-call) | tree-sitter-javascript (via ast-grep) | `a++` followed by a line starting with `(` parses as a call of `a++`, where JavaScript inserts a semicolon | Small: one snippet of ESLint's tests gets its `no-unneeded-ternary` report on the line before ESLint's | Behaves so in ast-grep 0.51.4 | None found |
| [U18](#u18-tree-sitter-javascript-a-line-break-after-let-static-get-set-or-await-ends-the-statement-or-member) | tree-sitter-javascript (via ast-grep) | A line break after `let`, `static`, `get`, `set` or `await` ends the statement or class member there, where JavaScript continues it | Small but over-reporting: shows only with a line break after one of these words, which needs a line comment there in formatted code; 17 comment-sweep variants make ports report what ESLint does not, recorded as `engine defect` | Behaves so in ast-grep 0.51.4 | None found (a related one, closed) |
| [U19](#u19-typescript-the-parser-and-checker-overflow-the-stack-on-deeply-nested-functions) | TypeScript | The parser and checker overflow the stack on deeply nested functions, where ESLint lints the file | Yes: both owners that are not ports exit 2 on such a file and leave it unchecked | 6.0.3 | No; related reports exist (read-only): TypeScript#64955, TypeScript#64370 |
| [U20](#u20-eslint-constructor-super-reports-a-duplicate-super-inside-return) | eslint | `constructor-super` reports `return super(…)` and `return new Proxy(super(), …)` as a duplicate `super()` | Yes: the referee's 10.16.0 has it; both of the rule's real-corpus findings are this false positive | **Fixed** in 10.17.0 (run) | No; already reported and fixed: eslint#21620, fix eslint#21644 |
| [U21](#u21-neostandard-sets-ecmaversion-2022) | neostandard | `ecmaVersion: 2022`, so ES2024 and ES2025 syntax (the `v` regular-expression flag, import attributes) fails to parse | Yes: every measurement leaves out 85 of the 5,195 real files | 0.14.1 | No; an open report exists: neostandard#307 |
| [U22](#u22-typescript-a-line-break-after-a-dot-loses-the-member-name) | TypeScript | `o.⏎f in x` loses the member name: the parser's recovery reads `o.<missing>; f in x`, valid JavaScript ESLint reads as `o.f in x` | Yes: both owners that are not ports misjudged such a file (`no-undef` reported `f`); they now exit 2 and leave it unchecked. 10 of 69,150 measured files, all in the comment sweep | 6.0.3 | No; searched, none found |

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

## U4: ast-grep `sgconfig.yml` has no `extends`

- **Found:** while building voxpelli-native as a layer over neostandard-native
  ([ADR 0012](docs/adr/0012-layered-native-distributions.md), [ADR 0013](docs/adr/0013-altering-inherited-ast-grep-rules.md)).
- **Kind:** feature request, not a bug.

A project config cannot build on another one. A layer therefore lists every inherited rule
directory itself (72 for voxpelli-native), and a generator has to rewrite that list whenever the
base gains or loses a port. dprint (`extends`) and TypeScript (`extends`) solve this natively.

**Request:** `extends: <path>` in `sgconfig.yml`, which inherits `ruleDirs`, `utilDirs` and the
other keys, resolves paths relative to the extended file, and lets the extending file add more.
Combined with U5, a layer would then need no generator at all.

## U5: ast-grep per-rule severity only on the command line

- **Kind:** feature request, not a bug.

`ast-grep scan --off=ID` (and `--error`, `--warning`, `--info`, `--hint`) changes one rule's
severity. Nothing in `sgconfig.yml` can do the same, so the language server, which reads only
the config, never sees such overrides. The [severity guide](https://ast-grep.github.io/guide/project/severity)
also notes that the two differ for unused-suppression reporting.

**Request:** a per-rule override map in `sgconfig.yml` (for example
`rules: { no-var: off, eqeqeq: warning }`) that `scan` and `lsp` both apply.

## U6: ast-grep: a rule file is accepted as a utility (undocumented)

- **Kind:** documentation request.

A rule file listed under `utilDirs` is read as a global utility. Its id is kept, and the fields
only rules have are ignored. A rule elsewhere can then `matches` it, even under the same id.
[ADR 0013](docs/adr/0013-altering-inherited-ast-grep-rules.md) builds layer rebinding on this.
The [utility rule guide](https://ast-grep.github.io/guide/rule-config/utility-rule.html) does
not say whether it is intended.

**Request:** document it as supported, or offer a first-class equivalent, such as a rule file
`extends: <rule-id>` that may override `severity`, `message`, `files` and add conditions.
**Our guard:** the pinned ast-grep version, and `native/tools/distribution-check.js`, which
fails if this stops working.

## U7: ast-grep: unknown `sgconfig.yml` keys are ignored silently

- **Kind:** behaviour report, not a crash.

```sh
printf 'ruleDirs: [rules]\nextends: ../base/sgconfig.yml\n' > sgconfig.yml
ast-grep scan    # runs with ./rules only; "extends" is ignored with no warning
```

Rule files reject unknown keys with `Fail to parse yaml as RuleConfig`. Project configs accept
them silently, in both `scan` and `lsp`, so a misspelt key such as `utilsDirs` makes the tool
quietly run with fewer rules. This is also why ConfigSrc does not add keys of its own to
ast-grep files (ADR 0013, decision 4).

**Request:** warn on, or reject, unknown top-level keys in `sgconfig.yml`.

### Existing upstream reports (searched 2026-12-15, read-only)

A web search of github.com and ast-grep.github.io and a DeepWiki query on ast-grep/ast-grep found
no issue for U4–U7. Related:
[ast-grep/ast-grep#2840](https://github.com/ast-grep/ast-grep/issues/2840) asks for config
discovery under `.config/`, and the maintainer prefers one config location;
[ast-grep/ast-grep#2989](https://github.com/ast-grep/ast-grep/pull/2989) adds hidden
`.sgconfig.yml` names. Per-rule metavariables from utilities (ADR 0013, finding 5) are by design:
parameterized utilities (`arguments`, since 0.42) are the supported way to share captures, so
that is not logged as a request.

## U8: dprint has no option for generator and yield star spacing

neostandard sets `@stylistic/generator-star-spacing` and `@stylistic/yield-star-spacing` to
spaces on both sides (`function * gen`, `yield * x`). `@dprint/typescript` 0.104.2 has no
configuration for either and always writes `function*` and `yield*`.

Reproduce, from `configsrc/native/` with its install:

```bash
mkdir -p .work/gen && printf 'export function * gen () {\n  yield * [1]\n}\n' > .work/gen/gen.js && printf '{ "extends": "../../neostandard/dprint.json", "includes": ["**/*.js"] }\n' > .work/gen/dprint.json && (cd .work/gen && ../../node_modules/.bin/dprint fmt && cat gen.js)
```

dprint prints `export function* gen ()` and `yield* [1]`. ESLint with `neostandard()` then reports
`@stylistic/generator-star-spacing` on line 1 and `@stylistic/yield-star-spacing` on line 2.
Measured over the real corpus (research, scratch harness): 92 → 441 and 73 → 125 findings
after formatting. So no file with a generator satisfies both engines in neostandard-native.
Which side should win is a policy decision for the maintainer.

dprint/dprint-plugin-typescript#572 ("star spacing", open) asks for this option. Read through a
public page fetch: it asks for the configurability ESLint's two rules have, and notes that dprint
itself is not consistent (`function*` and `yield*`, but `private *whatever()` in classes). The
decision stays open here (STATUS proposals).

## U9: `n/process-exit-as-throw` is inert on ESLint 10

On this branch (ESLint 10.16.0, eslint-plugin-n via neostandard 0.14.1), the rule's
`meta.supported` is `false` and `create()` returns an empty visitor: it cannot report anything.
The research traced this to the rule's import of ESLint's code-path analyzer, which ESLint 10's
exports map blocks; that cause was not re-verified here. Verified here:

```bash
node --input-type=module -e 'const n = (await import("eslint-plugin-n")).default; const r = n.rules["process-exit-as-throw"]; console.log(r.meta.supported, Object.keys(r.create({ options: [], sourceCode: {} })))'
```

prints `false []`. neostandard still enables it, so it counts among neostandard-native's residual
ESLint rules without enforcing anything. It is not reclassified: the ledger reports what
neostandard enables.

---

## U10: ast-grep `inside` with `field`, and `nthChild`, cost time per sibling

Read in the source (ast-grep main, 0.51.3; behaviour measured on 0.51.4):

- `inside` with `field` (`crates/config/src/rule/relational_rule.rs`, `Inside::match_node_with_env`)
  asks each candidate parent for its field child with tree-sitter's `child_by_field_id`, *before*
  matching the parent rule. That lookup walks the parent's children (`lib/src/node.c`), so every
  element of an 8,000-element array pays for 8,000 siblings.
- `nthChild` (`crates/config/src/rule/nth_child.rs`, `find_index`) collects the parent's children
  into a vector on every evaluation.
- `constraints` are checked only after the whole rule has matched (`crates/config/src/rule_core.rs`),
  so a constraint never prunes expensive sub-rules.
- Within one rule object the order is fixed whatever the YAML order: `pattern`, `kind`, `regex`,
  `nthChild`, `range`, then `all`, `any`, `not`, `matches`, then `inside`, `has`, `precedes`,
  `follows` (`crates/config/src/rule/mod.rs`, "relational_rule should always come at last").
  `all` runs its items in order.

The workaround, applied to every port that showed it: an `inside` with only `kind` placed before
an `inside` with `field`, inside an ordered `all`; `nthChild` last in an `all`; and the name a
`constraint` tests repeated as a `regex` early in the rule. Measured on stress files of 5,000 to
10,000 siblings (`@stylistic/block-spacing`, `@stylistic/multiline-ternary`,
`@stylistic/no-mixed-operators`, `no-ex-assign`, `no-global-assign`, `promise/param-names`):
13 to 27 s before, under 0.2 s after, with the differential unchanged.
`no-duplicate-case` stays at about 6 s on a 5,000-case `switch`: it compares each case with every
earlier one, which `follows` cannot avoid.

A fix upstream could match the parent rule's `kind` before the field lookup, or compare the
field through a tree cursor.

## U11: ast-grep: the default report reprints the source line per finding

`ast-grep scan` with the default rich report prints the source line of every finding. On a file of
5,000 expressions on one 200 KB line, a rule that matches each of them (15,000 findings) takes
37 s with the rich report, 3.3 s with `--json` (which also carries each line), 0.4 s with
`--report-style=short`, and 68 ms when the same expressions are one per line. The matching is
fast; the printing is not. This mostly matters for minified files, which are usually ignored.

## U12: ast-grep: global utilities cannot see the caller's metavariables

A utility in `utilDirs` is matched in its own metavariable scope: checked on 0.51.4, a global
utility testing `pattern: $G` binds a fresh `$G` instead of the caller's. The maintainer describes
this as intended (ast-grep/ast-grep#1994). Parameterized utilities (ast-grep 0.42) take rules as
arguments (`matches: { shadowed-name: { name-rule: { regex: ^String$ } } }`), and that call worked
on 0.51.4, but the release notes mark them experimental ("may change, break, or even be removed
entirely") and a parameter disables kind-based pruning. This repository therefore copies its
shadow guard into each port that needs it, from one source, with `native/tools/shadow-guard.js`
and a `--check` in `npm run check:generated`.


## U13: TypeScript (checkJs): TS2300 "duplicate identifier" on `const x = require()` in sibling blocks

**Found:** 2026-12-16, measuring tsc against `no-redeclare` (TypeScript 6.0.3, `checkJs`).
**Status:** logged here only. Nothing filed.

Two `const binding = require('…')` declarations in separate `try { … }` blocks of one function
are reported as TS2300 "Duplicate identifier 'binding'". They are block-scoped and do not
collide in JavaScript. Seen in the generated NAPI-RS loaders of `oxc-parser` and
`oxc-resolver` (104 lines, once their `@ts-nocheck` is stripped). TypeScript appears to bind a
`require` call assigned to a `const` as an import alias at module level.

**Existing upstream reports (searched 2026-12-16, read-only):** microsoft/TypeScript#45223,
"Bogus 'duplicate identifier' when checking JS code", open under the `checkJs` label. Whether it
is this case was not confirmed.

**Effect here:** TS2300 is not mapped to `no-redeclare` as an owner; it stays a measured
candidate only.

## U14: TypeScript (checkJs): `self.x = …` declares an otherwise undeclared `self`

**Found:** 2026-12-16, building neostandard-native's `no-undef` checker (ADR 0022).
**Status:** logged here only. Nothing filed.

In a JavaScript file, with no TypeScript lib loaded and nothing declaring `self`, an assignment
such as `self.Flatted = …` makes the checker resolve `self` to a symbol whose only declaration is
that identifier, so `Cannot find name 'self'` is never reported. At runtime it throws a
ReferenceError where `self` is undefined. It also holds with `moduleDetection: force`. Seen in
`flatted` and `fast-levenshtein` (6 lines).

**Existing upstream reports (searched 2026-12-16, read-only):** none found. microsoft/TypeScript#32437
("Not reporting errors of undeclared variables in js file") was a missing `checkJs`, not this.

**Effect here:** `native/neostandard/tsc.js` (was `no-undef.js`) reports names whose only declarations are bare
identifiers (and that the globals file does not declare); fixture `edge-no-undef.js` covers it.

## U15: neostandard parses `.cjs` files as modules

**Found:** 2026-12-16, writing ast-grep rule tests checked against ESLint.
**Status:** logged here only. Nothing filed.

`neostandard/base` sets `languageOptions.sourceType: 'module'` in a config object with no
`files`, which overrides ESLint's own default of `commonjs` for `**/*.cjs`. ESLint therefore
lints a `.cjs` file in strict mode, while Node.js runs it as a sloppy CommonJS script. Two
effects: a `.cjs` file using sloppy-only syntax (`with`, `017`) fails to parse, and rules whose
result depends on strictness follow module semantics. `no-lone-blocks` is one: in strict code a
function declaration is block-scoped and protects its block, so ESLint passes
`{ function f () {} f() }` in a `.cjs` file, where at runtime the block is redundant.

**Existing upstream reports (searched 2026-12-16, read-only):** none found. neostandard#130 (use
Node.js's ESM globals for ES modules) is related: both are about telling module and script files
apart.

**Effect here:** the differential lints every file as a module and retries a file that fails to
parse as a CommonJS script, so it measures `.cjs` files only where they need script semantics.
`no-lone-blocks--script` treats every `.cjs` file as a script, which matches Node.js but not
ESLint on `.cjs` files that also parse as modules. Its rule test uses sloppy-only syntax. The maintainer chose
Node.js's semantics for `.cjs` files (2026-12-16, ADR 0022 point 4), so the difference is kept as
an accepted improvement in `native/neostandard/rule-divergences.yml`.

---

## U16: tree-sitter-javascript: a parenthesized element of an array destructuring target does not parse

**Found:** 2026-12-16, by the parenthesis sweep (`native/tools/rule-tests.js --parens`).
**Status:** logged here only. Nothing filed.

`[(Math)] = [1]` is valid JavaScript (a parenthesized simple assignment target inside an array
assignment pattern), and ESTree reads it as `[Math] = [1]`. tree-sitter-javascript, as bundled in
ast-grep 0.51.4, parses it as `subscript_expression` (the array literal indexed by `[1]`) with an
ERROR node for the `=`. The same happens to `[(a), , b] = [1, 2, 3]` (so a port also sees an array literal with holes
there), to a parenthesized rest element (`[...(a)] = [...a]`) and to a parenthesized value in an
object assignment pattern (`({ x: (e) } = obj)`, which becomes an ERROR around the object).

**Existing upstream reports (searched 2026-12-16, read-only):** none found.

**Effect here:** no ast-grep port can see such a write. 22 sweep variants (`no-self-assign` 16,
`no-ex-assign` 4, `no-global-assign` 2), each checked to contain an ERROR node, are recorded in
`native/neostandard/rule-divergences.yml` with the verdict `engine defect`, which the sweep
skips. `no-sparse-arrays` skips an array inside a subscript with an ERROR child, so it no longer
reports holes in such misparsed code. No such shape occurs in the fixtures or the real corpus.


## U17: tree-sitter-javascript: a postfix update, then a parenthesis on the next line, parses as a call

**Found:** 2026-12-22, by ESLint's own rule tests (`native/tools/upstream-tests.js`, `no-unneeded-ternary`).
**Status:** logged here only. Nothing filed.

```js
a++
(/x/.test(y) === b) ? false : true;
```

A call cannot follow `a++` (an update expression is not a left-hand-side expression), so
JavaScript inserts a semicolon after `a++`, and ESTree has two statements. tree-sitter-javascript,
as bundled in ast-grep 0.51.4, parses one statement: a `ternary_expression` whose condition is a
`call_expression` with `a++` as its function, and no ERROR node.

**Existing upstream reports (searched 2026-12-22, read-only):** none found for update
expressions, postfix increments or ASI in tree-sitter/tree-sitter-javascript issues.

**Effect here:** the ternary starts on the line of `a++`, so `no-unneeded-ternary` reports one
line earlier than ESLint. Counted as `line` in `neostandard/upstream-gaps.yml`. neostandard's own
style (no semicolons, and no line that starts with `(`) keeps this shape out of formatted code.

## U18: tree-sitter-javascript: a line break after `let`, `static`, `get`, `set` or `await` ends the statement or member

**Found:** 2026-12-22, by the comment sweep (`native/tools/rule-tests.js --comments`), with a line
comment after one of these words.
**Status:** logged here only. Nothing filed.

```js
{ let // c
  e = 0 }
class A { static // c
  get a () { return 1 } }
await // c
  foo()
```

JavaScript reads each as if the line break were a space: a `let` declaration, a static getter, an
`await` expression (espree, and so ESLint, agrees; the sweep checks that the ESTree is the one
without the comment). tree-sitter-javascript, as bundled in ast-grep 0.51.4, ends the statement or
member at the line break: `let` becomes an identifier statement and `e = 0` an assignment;
`static` becomes a class field named `static` and `get a () {}` a getter of an instance; `get`
alone likewise becomes a field and the getter a method; `await` becomes an identifier. No ERROR
node.

**Existing upstream reports (searched 2026-12-22, read-only):** none for these words. A related
issue about a newline inside a class body (tree-sitter-javascript#262) is closed.

**Effect here:** a port then sees no declaration (so shadow guards do not see the shadowing
`let`), no static member, or a getter where there is none, and reports what ESLint does not, an
over-report no port can avoid (U16 and U17 cost misses or a moved line). 17 comment-sweep variants
in 9 ports, recorded as `engine defect` in `neostandard/rule-divergences.yml`. dprint keeps these
words on the line of what follows them unless a line comment sits between, so real code meets this
only with such a comment.

---

## U19: TypeScript: the parser and checker overflow the stack on deeply nested functions

**Found:** 2026-12-22, by `native/tools/stress.js` on its `deep-nesting.js` shape (1,000 nested
functions). **Status:** logged here only. Nothing filed.

```js
function f () {
  function f () {
    // … 1,000 levels …
  }
}
```

TypeScript 6.0.3's parser (inside `createProgram` or `createSourceFile`) and checker recurse once
per level, and throw `RangeError: Maximum call stack size exceeded` with Node's default stack:
the parser at about 1,000 nested functions, arrays, calls or objects, the checker at 1,000 nested
`if` blocks, a 2,000-long member chain or 4,000 nested ternaries. ESLint with all of neostandard lints the same 1,000-level file
(2,999 findings), and gives up with a parse error at 5,000. With `no-undef` on, ESLint also reports
the undefined `a` in a 3,000-long member chain.

**Existing upstream reports (searched 2026-12-22, read-only):** TypeScript#64955 says the
JavaScript parser throws this at roughly 800 levels, while reporting a quadratic check in the Go
port. A maintainer answered there that performant checking of adversarial inputs is not a design
goal. TypeScript#64370 covers the Go port aborting on deep nesting. Neither asks for the
JavaScript compiler to change, so a report would likely be declined.

**Effect here:** `neostandard/tsc.js` and `neostandard/scope.js` catch the overflow, report the
file as unchecked on stderr and exit 2. Their other files are still checked. The stress run allows
this for `deep-nesting.js` only.

**Related cost, not a bug:** TypeScript's control-flow analysis takes about 5 s on a file with
10,000 bindings in one scope (`isMatchingReference`, `isReachableFlowNodeWorker`), where ESLint
takes 1–2 s. `tools/stress.js` records two budget exceptions for `tsc.js`.

## U20: eslint: `constructor-super` reports a duplicate `super()` inside `return`

**Found:** 2026-12-22, measuring the control-flow spike against `constructor-super`.
**Status:** logged here only. Nothing filed.

```js
class BasicSourceMapConsumer extends SourceMapConsumer {
  constructor (aSourceMap) {
    return super(INTERNAL).then(that => that)
  }
}
```

ESLint 10.16.0 reports `Unexpected duplicate 'super()'` at `super`. The rule treats a `return`
with an argument as if `super()` had been called, and does so when it enters the `return`,
before the argument's own `super()` is visited. Plain `return super()` is reported the same way;
ESLint's tests for the rule have no such case.

**Existing upstream reports (searched 2026-12-22, read-only):** eslint#21620, accepted as a false
positive and fixed by eslint#21644, released in ESLint 10.17.0 (2026-12-11): a `return` with an
argument now sets separate `satisfied…` flags. Run, not only read: ESLint 10.17.0, installed
outside the repository, reports neither `return super()` nor `return super(1).then()`, and nothing
for `constructor-super` in `source-map-consumer.js`. It still reports `for (;; super()) {}`,
`do { super() } while (a)` and `try { super() } catch { super() }` as duplicates, as intended.

**Effect here:** the referee pins ESLint 10.16.0, where the only two real-corpus findings of
`constructor-super` (`source-map/lib/source-map-consumer.js:175` and `:732`) are this false
positive. The control-flow spike does not model the rule against 10.16.0, since that would
reproduce a fixed bug ([flow experiment](native/experiments/flow/README.md)).

---

## U21: neostandard sets `ecmaVersion: 2022`

**Found:** 2026-12-22, comparing the control-flow spike's column check with the measurement.
**Status:** logged here only. Nothing filed.

`neostandard/base` sets `languageOptions.ecmaVersion: 2022`. ESLint then fails to parse later
syntax: a regular expression with the `v` flag (ES2024), and import attributes (`import data from
'./data.json' with { type: 'json' }`, ES2025), which Node.js supports.

**Existing upstream reports (searched 2026-12-22, read-only):** neostandard#307 (open), "import
assertions result in: Parsing error: Unexpected token with", where defaulting to `'latest'` with an
option to lower it has been suggested.

**Effect here:** the referee lints with neostandard's language options, so it leaves out 85 of the
5,195 real files: 75 for the `v` flag, 9 for import attributes and 1 more; all 85 parse with
`ecmaVersion: 'latest'`. Every evidence file counts them under `excludedUnparsable`. The owners
that are not ports, and the control-flow spike, parse them, so their findings on those files are
not compared with ESLint's, except by `native/experiments/flow/columns.mjs`, which lints them with
the latest version.

## U22: TypeScript: a line break after a dot loses the member name

**Found:** 2026-12-22, measuring `no-import-assign` on the scope model: 4 comment-sweep misses.
**Status:** logged here only. Nothing filed.

`parseRightSideOfDot` in TypeScript 6.0.3 (`lib/typescript.js`, line 34809) gives up on the name
after a dot when a line break follows the dot and the next line starts with two identifiers or
keywords on one line. It is a deliberate recovery heuristic for half-typed code (`name.` followed by
a new statement), and it records "Identifier expected." (1003). ESLint reads the same text as valid
JavaScript:

```js
const o = {}
console.log(o.
f in o)
```

TypeScript reads `o.<missing>`, then `f in o` as a separate statement, with an unresolved `f`.
`o.⏎then(x)` is not affected: only one identifier follows.

**Existing upstream reports (searched 2026-12-22, read-only):** none found for the heuristic.

**Effect here:** every rule of both owners that are not ports saw the wrong tree. On valid code the
TypeScript owner's `no-undef` reported `f` and the scope owner's `no-use-before-define` reported a
later declaration; candidates missed (`no-import-assign` on `for (ns.⏎f in x)`). Both owners now
report such a file as unchecked, exit 2 (`neostandard/misread.js`: a property access whose name the
parser left empty, after diagnostic 1003), as for U19. Other parse diagnostics do not count: the
only other one on the measured corpora, sloppy-mode octal literals (140 files), leaves the tree as
ESLint has it. Measured: 10 of 69,150 files, all comment-sweep variants; the evidence counts them
under `excludedUnchecked`. The owners' evidence now fails on any other parse diagnostic where ESLint
parses the file (the sloppy-mode octal literals and escapes and leading-zero decimals are allowed:
`neostandard/misread.js` HARMLESS), and on a file left unchecked for another reason. The owners
print the dot's position and the fix: put the name on the dot's line.

---

## Observations (not bugs)

Native behaviours that ConfigSrc must design around. They are recorded in
[STATUS.md](STATUS.md#findings-from-real-engine-testing), and nothing about them needs reporting.

- **ast-grep 0.51.4 `test -U`** with a rule id containing a slash (`n/no-path-concat`) writes the
  snapshot to `__snapshots__/n/no-path-concat-snapshot.yml` and fails with "No such file or
  directory" when that subdirectory does not exist: it prints `[Updated]` lines, exits 1, and
  writes a different subset of the other snapshots on each run. Creating the subdirectories first
  avoids it. The native rule tests no longer use snapshots, so nothing here depends on it. Not
  searched beyond ast-grep#2994 (unrelated), nothing filed.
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
