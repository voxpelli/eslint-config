# ADR 0018: voxpelli-native layers over voxpelli-nostyle-native; the nearest enabling ancestor governs a rule

**Status:** Accepted (experiment) · **Date:** 2026-12-15

## Context

ROADMAP left two layering questions open, and both pointed at the same pair of distributions:

- **A layer over a layer.** The generator refused one (ADR 0014): it would have to inherit the
  base layer's rebinds and inherited directories, and nothing needed it.
- **Sharing ports between sibling layers.** voxpelli-native and voxpelli-nostyle-native were
  both layers over neostandard-native. voxpelli-native's two `object-shorthand` ports could not
  reach the no-style layer without a copy, so ESLint kept `object-shorthand` there (ADR 0016).

A measurement settled which way the two are related. In every one of the 27 `.js`, `.cjs` and
`.mjs` paths sampled from either config's `files` and `ignores` patterns, `voxpelli()` enables
every rule that `voxpelli({ noStyle: true })` enables, each set the same way. On `probe.js` that
is all 563, plus 52 more (48 `@stylistic` rules and 4 `perfectionist` sorting rules). Nothing is turned off and nothing is
set differently. So voxpelli is no-style plus style: a real layer over a layer, not a synthetic
one.

## Decision

1. **voxpelli-native is a layer over voxpelli-nostyle-native.**
   - The two `object-shorthand` ports move to `voxpelli-nostyle/rules/`. Measured under the
     no-style options (`differential.js --layer voxpelli-nostyle`), they agree exactly: 9/9
     fixture findings and 1,051/1,051 real-corpus findings.
   - voxpelli-native has no ports of its own any more: it inherits them.
2. **Each rule is governed by the nearest ancestor that enables it.** The ports that ancestor
   runs for the rule (read from its generated `sgconfig.yml`) are the ones a layer can inherit,
   wherever they live. Ports are named by their home distribution (`home/dir`). So voxpelli
   inherits `object-shorthand` from the no-style layer, and the ten style ports from
   neostandard-native, which the no-style layer does not enable at all.
3. **Evidence holds where it was measured.**
   - A source port transfers only when the layer sets the rule as the port's **home** does, not
     as the root or the parent does.
   - A port that checks dprint output still needs a measurement on the layer's own formatting.
   - tsc ownership still compares with the root's setting, where `tsc-coverage.json` was
     measured.
4. **An inherited port that rebinds brings its utility.** The no-style layer's `object-shorthand`
   port rebinds neostandard-native's (ADR 0013). voxpelli inherits the rebinding port, and its
   `utilDirs` list the rebound port, resolved in the rebinding port's own ancestry.
5. **New guards in the planner (`layer-plan.js`), each with a unit test and a mutation check:**
   - two inheritable ports with one id are refused (ast-grep would load both);
   - an own port that shares an id with an inherited port is refused;
   - a port that rebinds a port which itself rebinds is refused;
   - an inherited rebinding port whose rebound ports were not resolved is refused;
   - a rule the governing ancestor keeps in ESLint, though an ancestor further up moved it,
     records why (`movedBy`), so no ownership disappears from the ledger without a reason.

   **Guards in the generator (`layer.js`), not unit-tested:** a cycle in the bases, a
   distribution outside `native/<name>`, and formatted ports or own-port rebinds outside the
   root (`differential.js` measures only those). The ancestor walk itself (which ports each
   ancestor runs, which ancestor governs each rule) is also in the generator. It is verified by
   the three real distributions only: voxpelli's owners came out identical, and the generated
   files are `--check`ed.
6. **The manifest extends the no-style layer's.** `voxpelli/.config-src` extends
   `../voxpelli-nostyle/.config-src`, delivers its own `dprint.json`, `eslint.config.js` and
   `sgconfig.yml`, and **inherits** `tsconfig.json`. The two files differed only in a comment, so
   `voxpelli/tsconfig.json` is deleted. The generator asks ConfigSrc itself (`expandManifest`)
   which file a layer delivers for `dprint.json` and `tsconfig.json`.

## What did not layer

voxpelli-native ends with two parents, and that is the finding:

- **ConfigSrc and tsc** compose through the no-style layer.
- **dprint** composes through neostandard-native. The no-style layer ships no `dprint.json`, so
  voxpelli's extends neostandard's directly.
- **ESLint** composes through neither: the generated config calls `voxpelli()`, not
  `voxpelli({ noStyle: true })` plus style.
- **ast-grep** takes ports from both, by path.

neostandard-native is no longer in voxpelli-native's manifest chain. `configsrc explain
dprint.json` in a project that extends voxpelli-native shows one operation, from voxpelli-native.
neostandard's settings still arrive, through dprint's own `extends`, which ConfigSrc does not
trace. A single chain was not needed: ConfigSrc composes per output, and each engine composes
with its own mechanism.

## Consequences

- **voxpelli-native is unchanged in effect.**
  - Every rule has the owner it had before.
  - The generated `eslint.config.js` is byte-identical.
  - The counts are unchanged: 81 ast-grep, 31 dprint, 7 tsc, 496 ESLint, of 615 (before ADR 0019
    moved `curly` to dprint).
  - Its `sgconfig.yml` loads the same 85 rule directories and the same utility, two of them
    from a new path.
- **voxpelli-nostyle-native moves `object-shorthand` to ast-grep:** 71 ast-grep, 0 dprint, 7 tsc,
  485 ESLint, of 563. One copy of the ports now serves both layers.
- `native/tools/distribution-check.js` has 27 checks (was 24):
  - the no-style project reports `object-shorthand` from its own ports, and ESLint has turned
    it off;
  - `explain tsconfig.json` traces three manifests to the no-style layer;
  - `explain dprint.json` traces to voxpelli-native alone.
- Evidence: `evidence/voxpelli-nostyle/differential.json` is new, and
  `evidence/voxpelli/differential.json` is removed (voxpelli has no own ports). The inherited
  formatted evidence and the dprint compliance did not change.
- `npm run generate` and `npm run check:generated` in `native/` now generate the no-style layer
  before voxpelli, because voxpelli reads the no-style layer's generated `sgconfig.yml` and ledger.
- **For C2.** A layer over a layer needed a producer-side generator, each engine's own
  composition and manifest `extends`, and no new grammar. Sharing ports between related layers
  was answered by restacking them, not by a sharing mechanism. Neither result asks for a
  `layers` key, so C2 still has no entry evidence. The weak demand for `remove` (ADR 0016) is
  unchanged: the no-style layer still cannot extend neostandard-native's manifest.
- **Limits.**
  - Three levels have been exercised.
  - The nearest ancestor that enables a rule governs it even when it keeps the rule in ESLint.
    A layer that set such a rule as the root does would not fall through to the root's port; it
    keeps the rule in ESLint and the ledger says why. No rule is in that position today.
  - Chained rebinds are refused.
  - Formatted ports and own-port rebinds come only from the root.
  - Each is a refusal, not a guess.
