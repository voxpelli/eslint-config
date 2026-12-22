# ADR 0016: Hand off only measured file kinds; lockfiles as evidence; a no-style sibling layer

**Status:** Accepted (experiment) · **Date:** 2026-12-15

## Context

ADR 0014 left three gaps open:

- **neostandard-native handed `.jsx` to ast-grep and dprint without evidence.** Its generator
  (`ledger.js`) wrote an unscoped off-block. ast-grep's JavaScript language and dprint's
  TypeScript plugin read `.jsx`, but the corpora contain no `.jsx`. voxpelli-native's off-block
  was scoped, but to every kind ast-grep reads. The ports themselves still ran on `.jsx`, and
  dprint still formatted it.
- **ESLint plugin versions were not checked.** Evidence recorded the versions of the main tools
  only. A lockfile update to an ESLint plugin, or to the real corpus, went undetected.
- **The root generator had none of the layer generator's guards.** It read one sample path, and
  it checked no staleness.

It was also still unknown whether a second layer would fit the generator. The obvious candidate
is the upstream's own `noStyle` option: `@voxpelli/eslint-config` with `{ noStyle: true }`.

## Decision

1. **Every engine reads exactly the measured file kinds: `.js`, `.cjs` and `.mjs`.**
   - The off-block of both generators is scoped to these kinds (`COVERED_EXTENSIONS`).
   - Every shipped ast-grep port, and every candidate port, sets
     `files: ['**/*.js', '**/*.cjs', '**/*.mjs']`, or a subset of it.
   - neostandard-native's `dprint.json` excludes the TypeScript plugin's other default kinds
     with negated `associations` (`!**/*.jsx`, `!**/*.ts`, `!**/*.tsx`, `!**/*.mts`,
     `!**/*.cts`). A layer that extends it inherits the exclusions.
   - Both generators assert the invariant (`assertHandOff` in `tools/evidence.js`). A port
     without `files`, a glob that selects another kind, or a dprint config that formats another
     kind fails generation. A layer's own `typescript.associations` replaces the base's in
     dprint (measured on 0.67.1), so the check reads the nearest list along the chain.

   `.jsx`, `.ts` and every other kind keep every rule in ESLint and get no ast-grep findings and
   no formatting. To hand off `.jsx`, add `.jsx` fixtures and measure them; no rule is moved
   there before that.
2. **The lockfiles are inputs of every measurement.** `package-lock.json` at the repository root
   pins ESLint, neostandard, their plugins and the packages the real corpus is read from. A
   `node_modules` that drifts from an unchanged lockfile is still not detected. `native/package-lock.json` pins
   ast-grep, dprint and its plugins. Both are digested into every evidence file's `inputs`. Any
   dependency change makes all evidence stale, including changes that do not matter; re-measuring
   is the price of knowing.
3. **The root generator shares the layer generator's guards** (`tools/evidence.js`). These are
   staleness, the hand-off invariant, the setting read per path pattern, and `--check`.
   `ledger.js` keeps its own decisions, which `planLayer` does not make:
   - tsc never owns a rule in the root;
   - a port's status must match its directory (exact in `rules/`, others in `candidates/`);
   - known gaps come from each port's note;
   - candidates are listed.

   A shipped port whose rule neostandard sets differently somewhere fails generation. A
   dprint-compliant rule set differently somewhere stays in ESLint, with the reason. The shape of
   `ledger.json` is unchanged, plus `offFiles`, so the layers keep reading it.
4. **voxpelli-nostyle-native: a sibling layer over neostandard-native, from the same
   generator.** Its upstream is `voxpelli({ noStyle: true })`. `Layer.upstream.options` carries
   the call's arguments into the generated `eslint.config.js`. It ships no `dprint.json`: a
   no-style policy must not format. Without a dprint config, no evidence exists for the base's
   "formatted" ports (measured on dprint output), so the planner inherits none of them. It ships
   voxpelli-native's `tsconfig.json`, so tsc owns the same rules as there. It has no ports of its
   own. *Since [ADR 0018](0018-layer-over-a-layer.md) it owns the two `object-shorthand` ports,
   and voxpelli-native is a layer over it that inherits them and its `tsconfig.json`.*
5. **Its manifest does not extend neostandard-native's.** Extending it would inherit
   `dprint.json`, and a manifest cannot drop an inherited output: `remove` is deferred to C2,
   and a manifest using it is rejected. So `voxpelli-nostyle/.config-src` lists its own three
   outputs. Its generated `sgconfig.yml` runs the base's ast-grep ports by relative path, which
   needs no manifest inheritance.

   Today's grammar has an alternative: split the base into a core manifest without
   `dprint.json`, and a full manifest that extends the core and adds `dprint.json`. A no-style
   sibling then extends the core. Verified with `configsrc resolve` on a scratch project: the
   sibling resolves to the core's outputs only, and the full manifest to all three. It is not
   applied here, because this layer replaces both of the core's outputs anyway, so extending the
   core would add only provenance.

## Consequences

- **Re-measured with the lockfiles as inputs:**
  - Every port is still exact on `.js`, `.cjs` and `.mjs`, so no ownership changed.
  - neostandard-native: 85 ast-grep, 31 dprint, 38 ESLint, of 154.
  - voxpelli-native: 81 ast-grep, 31 dprint, 7 tsc, 496 ESLint, of 615.
  - voxpelli-nostyle-native: 70 ast-grep, 0 dprint, 7 tsc, 486 ESLint, of 563. It inherits 71
    base port directories and none of the formatted ones.
- What changed is where the moved rules apply. neostandard-native's `.jsx` files are now
  exactly neostandard's, as voxpelli-native's `.ts` files already were.
- `native/tools/distribution-check.js` adds five no-style assertions (24 in all):
  - no `dprint.json` is materialized;
  - ast-grep reports `yoda`;
  - neither engine reports `@stylistic/quotes`;
  - ESLint reports `yoda` in `.ts` only;
  - tsc reports the `const` assignment.
- **Evidence for C2 (`remove`), weak.** A layer that turns a policy dimension off cannot inherit
  the whole base. It has three options: list its own outputs, as here; extend a core manifest
  that the base is split into; or use `remove`, which C2 would add. The first two work today. So
  this is demand for `remove` only where the base's author will not split it.
- **Evidence for C2 (`layers`/`sets`).** The generator needed no change in kind for a second
  layer, only the upstream's arguments, so a format-level `layers` key is still not needed. The
  no-style variant also needed no **selection** (`sets`, `defaults`): it is a separate
  distribution, chosen by which manifest a project extends.
  Sharing ports between sibling layers is not supported. voxpelli-native's two `object-shorthand`
  ports would have to be copied to voxpelli-nostyle-native. The layer ships without them, and
  ESLint keeps `object-shorthand`. *Resolved by restacking in
  [ADR 0018](0018-layer-over-a-layer.md): the ports live in the no-style layer, and voxpelli-native
  inherits them.*
- The real corpus has no `.jsx`, so `.jsx` users get exactly ESLint until someone measures it.
- `native/` has npm scripts for generation and checks (`npm run check` in `native/`). They need
  `native/node_modules` and the measured evidence, which CI does not install. They are not
  enforced in CI.

**Note (2026-12-16):** [ADR 0021](0021-post-eslint-direction.md) extends the first native
neostandard release to TypeScript. The principle of §1 stands: a kind is handed off only once it
is measured. TypeScript needs neostandard's `ts: true` effective config and its own ledger.
