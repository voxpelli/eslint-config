# ADR 0013: Altering inherited ast-grep rules in a layer

**Status:** Accepted (experiment) · **Date:** 2026-12-15

## Context

[ADR 0012](0012-layered-native-distributions.md) lets a layer inherit a base port (list its
directory) or drop it (leave the directory out). Intermediates in the style of
`@voxpelli/eslint-config` also *alter* inherited rules: they change a rule's severity, its
options or the files it applies to. ESLint has a cascade for this, and dprint and tsconfig have
`extends`, but ast-grep has neither. Until now voxpelli-native sent every altered rule back to
ESLint; `object-shorthand` was one of them.

Measured with ast-grep 0.51.4 (`ast-grep scan` and `ast-grep lsp`), each with a throwaway project:

1. **A rule file listed under `utilDirs` is read as a global utility.** It keeps its id, and the
   fields that only rules have (`severity`, `message`, `note`, `url`, `metadata`, `files`) are
   ignored. A rule in another directory can `matches` it, and that rule may reuse the same id:
   rule ids and utility ids are separate namespaces. This works with a shipped port left
   unmodified, and the language server publishes the resulting diagnostics.
2. A rule can compose a utility with `all`, `any` and `not`.
3. `severity: off` disables a rule.
4. A rule id that appears in two `ruleDirs`, or a utility id in two `utilDirs`, is an error.
5. **Captures stay inside a utility.** A metavariable captured inside a utility is visible to
   the rule that references it in none of these places: `message` (it renders empty),
   `constraints` (it fails to parse as undefined), `fix`, or the JSON output's `metaVariables`.
   The one exception is a parameterized global utility (`arguments`, ast-grep 0.42 and later):
   what the caller's argument rule captures is visible to the caller.
6. **Unknown keys:** `sgconfig.yml` ignores them silently (`extends`, `x-configsrc`), in the CLI
   and the language server alike. Rule files reject them; only `metadata` is free-form. Utility
   files tolerate them.
7. `--off`, `--error` and `--warning` exist only on the command line. The language server never
   sees them.

## Decision

1. **Inherit through `ruleDirs`, alter through `utilDirs`.** To alter a base port, a layer lists
   the base port's directory under `utilDirs` and ships a rule of its own with the same id,
   whose rule `matches` that id and may compose it. The base is not copied or changed. A
   generated `sgconfig.yml` never lists one directory under both keys; the generator throws if
   it would.
2. **Ownership still follows evidence ([ADR 0010](0010-evidence-based-rule-ownership.md)).**
   - *Severity, message or `files` only:* the matcher and the options are the base's, so the
     base measurement transfers. voxpelli-native has no such rule today, so the generator has
     no code for it yet.
   - *Options:* the layer rule is a new matcher. It is measured against ESLint configured with
     the layer's own options (`differential.js --layer voxpelli`, written to
     `evidence/voxpelli/differential.json`). It takes the rule only when the result is exact
     and the evidence was recorded for the options the layer sets today; otherwise ESLint keeps
     the rule.
   - *An option that adds behaviour* gets a port of its own, with no base port to rebind.
3. **The composition is built with the layer, from its ESLint config.** The output is plain
   ast-grep configuration. ConfigSrc and its spec do not change, because the ast-grep adapter
   already rebases `utilDirs` ([ADR 0011](0011-adapters-for-non-eslint-engines.md)).
4. **No keys of our own in ast-grep's files.** ast-grep would silently ignore an `extends` or
   `x-configsrc` key in `sgconfig.yml`. Anything that read such a file without our processing
   would then run a partial rule set and report nothing, so the file fails open. A future
   upstream `extends` could also mean something different. Data we need for a single rule goes
   in `metadata`, ast-grep's documented free-form field. The ConfigSrc adapter keeps rejecting
   unknown `sgconfig.yml` keys, so it fails closed.
5. **Parameterized base matchers are the next step, when evidence asks for one.** If an option
   axis is needed by more than one layer, the base exposes the part of the matcher that depends
   on the option as an `arguments` parameter of a global utility. That is ast-grep's sanctioned
   way to share a matcher together with its captures. It is not adopted yet: there is one layer
   and one altered rule, and composition covers it.
6. The upstream additions that would make this machinery unnecessary are logged in
   [UPSTREAM.md](../../UPSTREAM.md) (U4–U7) and are not filed.

## Consequences

- In voxpelli-native, `object-shorthand` moves from ESLint to ast-grep, leaving 72 ast-grep and
  503 ESLint rules of 615. It uses two ports:
  - `rules/object-shorthand` rebinds neostandard-native's port and drops string keys, which
    `avoidQuotes` leaves in long form.
  - `rules/object-shorthand--literal-method` covers what `avoidQuotes` adds: string-keyed object
    methods must use long form.

  Together they agree exactly with ESLint on all 9 fixture findings and all 1,051 real-corpus
  findings. The new `fixtures/layer-voxpelli.js` covers getters, setters, `super`, and computed,
  template and class keys. `distribution-check.js` shows the rebinding working end to end
  through the CLI, two `extends` levels deep.
- **Rebinding loses the base port's captures** (finding 5). Five shipped ports place their
  findings with `metadata.reportAt`, which reads `metaVariables`. Such a port can be rebound
  only if the layer rule captures again, or after the base turns its matcher into a
  parameterized utility. No shipped port uses `fix` or a metavariable in `message`.
- **This relies on lenient parsing that ast-grep does not document** (finding 1). The ast-grep
  version is pinned, and `distribution-check.js` fails if that behaviour changes. Logged as U6.
- **A base release that changes a rebound port also changes the layer's variant**, so the layer
  must be measured again when its base changes. This is the same duty as regenerating its
  inherited directories (ADR 0012).
- References are paths (`../neostandard/rules/…`), so they assume the installed layout.
  Resolving packages remains a ConfigSrc open issue.

## Alternatives rejected

- **CLI flags (`--off`, `--error`):** the language server never sees them.
- **Copying the base file and patching it:** duplicates the measured matcher, which then drifts.
- **An ast-grep `extends` shim in the ConfigSrc adapter:** ConfigSrc would interpret a tool's
  configuration, against configuration by reference, and would read files the plan does not
  name.
- **One ConfigSrc filename key per rule file**, so that REPLACE acts as the cascade: this needs
  nested filename keys, a spec change that belongs with C2 layers.
- **Splitting every base port into a matcher utility and a thin rule:** finding 1 makes it
  unnecessary, and finding 5 rules it out for ports that need their captures.
