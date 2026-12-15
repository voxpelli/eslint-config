# ADR 0001: Isolated `configsrc/` prototype package

**Status:** Accepted (prototype) · **Date:** 2026-12-15

## Context

The handover asks for working software, but forbids publishing packages, creating repositories or
changing downstream packages without approval. The only repository available is
`voxpelli/eslint-config`, which is also reference case A. Its public API (`index.js`, the
`voxpelli()` factory) must not change.

## Decision

- Build ConfigSrc as a private package (`"private": true`, version `0.0.0-experimental`) in
  `configsrc/`, with its own `package.json`, lockfile, tests and docs.
- Change the parent package only where it would otherwise lint or analyse the prototype:
  `eslint.config.js` and `.knip.jsonc` ignore `configsrc/**`. No published file, export or
  dependency of `@voxpelli/eslint-config` changes, and it does not gain a `.config-src`.
- The real ESLint proof consumes the parent's `index.js` **unmodified**, through an explicit local
  binding (a symlink to the checkout), as a downstream project would.
- Adapters are a static, built-in table (`src/ponyfill/adapters/index.js`). There is no plugin
  loading, which matches the RFC's "no executable providers".

## Consequences

- The prototype can be moved to its own repository by copying the directory; nothing in it
  imports the parent except tests and the demo, which do so explicitly.
- The proposal to add `.config-src` to `@voxpelli/eslint-config` is kept as an unapplied document
  (`docs/proposals/eslint-config/`).
- One `node_modules` tree per package: CI must install both.
