# ADR 0012: Layering post-ESLint distributions

**Status:** Accepted (experiment) · **Date:** 2026-12-15

## Context

voxpelli-native is a thin layer over neostandard-native (ADR 0010). Its `.config-src`
extends neostandard-native's, so ConfigSrc's REPLACE semantics give the layer the last word
per file. Inside each file, though, every engine composes differently, and
`@voxpelli/eslint-config` configures 615 rules where neostandard configures 154: 93 of the
rules neostandard-native moved away from ESLint are configured identically, 5 are not.

Measured facts:

- ast-grep 0.51.4: `sgconfig.yml` has no `extends`; duplicate rule ids across `ruleDirs` are
  an error; `--off <id>` exists only on the command line; `ruleDirs` are scanned
  recursively.
- dprint 0.67.1: `extends` merges plugin settings, so a layer can change only what differs
  (`semicolons`, `trailingCommas`, `quoteProps`).
- TypeScript: a project that imports the distribution's `eslint.config.js` from
  `node_modules` gets TS7016 unless the distribution ships a declaration file.

## Decision

1. **Ownership transfers only with identical configuration.** A layer inherits an ast-grep
   owner only when it sets the rule exactly as the base does (severity and options); the
   base's measurement then applies unchanged. Anything else goes back to ESLint, or is
   measured again for the layer (dprint: `dprint-compliance.js --layer voxpelli`).
2. **One directory per shipped ast-grep port.** neostandard-native's `sgconfig.yml` lists
   `rules`; a layer's generated `sgconfig.yml` lists the port directories it inherits. This
   is the only way to narrow an inherited rule set without copying rule files.
3. **tsc can own rules in a layer that type-checks.** voxpelli-native ships `tsconfig.json`
   with the options `tsc-coverage.js` measured. A rule moves to tsc when every ESLint finding
   is a checker diagnostic: "exact", and also "covers", whose extra diagnostics fail the
   type check anyway, so the layer neither loses nor adds a failure. "Partial" never moves.
4. **Distributions ship `eslint.config.d.ts`** next to `eslint.config.js`.

## Consequences

- `native/tools/distribution-check.js` syncs three projects with the real CLI (base, layer,
  and a project two `extends` levels deep that replaces only `eslint.config.js`) and checks
  every engine's findings. It passes.
- A layer's ast-grep set is regenerated whenever the base gains or loses a port.
- Binding a distribution outside `node_modules` makes the layer's tsconfig check the
  distribution's own files; the check binds under `node_modules`, as an install would.
