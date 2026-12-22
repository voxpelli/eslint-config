# ADR 0014: A generic layer generator, scoped hand-offs and evidence that can go stale

**Status:** Accepted (experiment), the open `.jsx` and lockfile gaps closed by [ADR 0016](0016-measured-file-kinds.md) · **Date:** 2026-12-15

## Context

voxpelli-native was built by a script written for it (`voxpelli-layer.js`). ROADMAP proposed
replacing it with a generator for any layer over a root distribution, as evidence for the C2
`layers` gate. Writing that generator meant restating each of the script's assumptions, and three
did not hold:

1. **The hand-off covered files the other engines never read.** The generated ESLint config
   turned the moved rules off for every file. `@voxpelli/eslint-config` also lints `.ts`, and
   ast-grep's JavaScript language reads `.js`, `.cjs`, `.mjs` and `.jsx` (measured: a `.jsx` file
   matches a JavaScript rule and a `.ts` file does not). In TypeScript files, the 82 ast-grep rules
   were enforced by nothing. The dprint and tsc evidence was measured on JavaScript only.
2. **Ownership was decided from one file.** Each rule's setting was read for `probe.js` only.
   voxpelli configures `no-unused-expressions` differently under `test/` (mocha). The inherited
   port would have reported findings there that ESLint does not.
3. **Evidence did not say what it was measured on.** `tsc-coverage.json` was measured on the 7
   fixtures that existed then. Re-measured on today's 15, `no-dupe-keys` and `no-unreachable`
   are `partial`: tsc misses findings that ESLint reports. voxpelli-native had given both to tsc.
   A tsconfig.json was also trusted to match the measured compiler options; nothing checked it.

The pushed voxpelli-native (commit `a85b106`) has all three problems. Its numbers (122 rules
moved) overstated what was verified.

## Decision

1. **One generator, `native/tools/layer.js --layer <name>`.** A layer is described in
   `native/tools/layers.js`: its base, its upstream ESLint config and how the generated config
   imports it, its ledger and its evidence directory. The decisions are a pure function
   (`layer-plan.js`), unit-tested with synthetic layers. The generator writes `sgconfig.yml`,
   `eslint.config.js`, `ledger.json`, `LEDGER.md` and `eslint.config.d.ts`; `--check` fails
   when they are out of date. A layer's `dprint.json` and `tsconfig.json` stay hand-written: they
   are its policy, and the evidence is measured against them.
2. **A layer over a layer is refused.** It would inherit the base layer's rebinds and inherited
   directories. Nothing needs it yet, so the generator throws instead of guessing.
   *Superseded by [ADR 0018](0018-layer-over-a-layer.md): voxpelli-native now layers over
   voxpelli-nostyle-native, and the nearest ancestor that enables a rule governs its ports.*
3. **Rules leave ESLint only where the other engines run.** The off-block has `files` set to the
   file kinds that ast-grep reads and that the upstream config lints; for voxpelli-native that is
   `**/*.js`, `**/*.cjs`, `**/*.mjs`. Other files keep every rule in ESLint. Adding `.jsx` there
   would make ESLint lint `.jsx` files it did not lint before, so only extensions the upstream
   already lints are used.
4. **A rule moves only if it is set the same way everywhere the off-block applies.** The generator
   reads the rule's setting for one sample path per `files` and `ignores` pattern in the upstream
   config, negated ignores included. Any difference keeps the rule in ESLint, and the ledger
   names the path.
5. **Evidence records its inputs, and stale evidence is refused.** Each evidence file records
   sha256 digests of the files it was measured on: the fixtures, every measured port directory,
   rebound base ports and the dprint config chain. dprint compliance also records the ESLint
   setting it measured. The generator recomputes the digests and compares the recorded tool
   versions with the installed ones. On any difference it refuses to write and prints the command
   that re-measures. tsc ownership also requires the layer's `tsconfig.json` to set the measured
   compiler options (`allowJs`, `checkJs`, and per rule, such as `allowUnreachableCode: false`).

## Consequences

- voxpelli-native moves 119 rules, not 122: 81 to ast-grep, 31 to dprint and 7 to tsc. The
  three that went back to ESLint are `no-unused-expressions` (set differently in tests),
  `no-dupe-keys` and `no-unreachable` (tsc misses findings in today's fixtures).
- In TypeScript files voxpelli-native is exactly `@voxpelli/eslint-config` again. A TypeScript
  port of the ast-grep rules would need its own evidence.
- neostandard-native has a smaller gap of the same kind, still open. neostandard lints `.js`,
  `.cjs`, `.mjs` and `.jsx`, and ast-grep reads all four. None of the rules it moves is set
  differently between them; only JSX rules, which stay in ESLint, are added for `.jsx`. But the
  corpora select `.js`, `.cjs` and `.mjs` files only, and contain no `.jsx`. Its generator
  (`ledger.js`) keeps an unscoped off-block, so it hands `.jsx` to ast-grep and dprint without
  evidence. Either scope that off-block too or measure `.jsx`. Folding `ledger.js` into the same
  planner would do the first.
- `native/tools/distribution-check.js` asserts the hand-off: ESLint still reports `yoda` in a
  `.ts` file, and ast-grep does not report `no-unused-expressions` in a test file. Both assertions
  fail on `a85b106`.
- The staleness guard checks the recorded versions of ast-grep, dprint, its TypeScript plugin,
  ESLint, TypeScript and neostandard, and the root package's own version. It does **not** check
  ESLint plugin versions or the real corpus: a lockfile update to `@stylistic/eslint-plugin` or
  `eslint-plugin-unicorn` goes undetected, and so does a changed `node_modules`, even though each
  evidence file records the corpus digest. Recording a lockfile digest as an input would close
  that; it is not done yet.
- The evidence for whether the format needs a `layers` key is unchanged. Layering works without
  one, through `extends` plus a producer-side generator. That points away from the key, but no
  second, independent layer has been built yet.

## Alternatives considered

- **Keep the voxpelli script and patch it.** That would have fixed the bugs. It would also have
  kept a generator that only one layer could use. The pure planner is what made the bugs visible.
- **Scope ownership per file kind** (inherit a rule for `.js` but not `test/**`). ast-grep rule
  files can take `files` and `ignores`, but a layer cannot change an inherited rule's scope
  without rebinding it (ADR 0013). Moving a rule only where it is uniform is simpler, and costs
  one rule today.
- **Warn on stale evidence instead of refusing.** A warning can be ignored, and the result
  silently changes who enforces a rule. Refusing is cheap: re-measuring takes minutes.
