# Proposal: ship a `.config-src` with `@voxpelli/eslint-config`

**Status:** 📝 proposal, **not applied**. It changes a published package, so it needs maintainer
approval.

## Change

1. Add the file [`.config-src`](./.config-src) at the package root:

   ```toml
   version = 1

   [sources]
   "eslint.config.js" = "./index.js"
   ```

2. Add `".config-src"` to `files` in `package.json` so it is published.

Nothing else changes: no exports, no dependencies, no behaviour for existing users. `root` is
deliberately absent, because a distribution must not decide where a consumer's discovery stops.

## Consumer usage (with the experimental ponyfill)

```toml
# <project>/.config-src
version = 1
root = true
extends = "./node_modules/@voxpelli/eslint-config/.config-src"
```

```bash
configsrc sync     # writes eslint.config.mjs → export { default } from './node_modules/@voxpelli/eslint-config/index.js'
configsrc check    # in CI
```

## Evidence

The integration suite (`test/integration/eslint-parity.test.js`) uses this exact manifest against
the unmodified `index.js` at commit `c3dd1a6` (25.1.0). It shows identical config file selection,
ignores, per-file effective configuration, findings and fixes in the Node API, the CLI and the
vscode-eslint language server. See [STATUS.md](../../../STATUS.md).

## Caveat for the README

`voxpelli()` takes options (e.g. `noStyle`, `ts`, `cliFiles`). The default export is the zero-option config.
A consumer that needs options keeps a handwritten `eslint.config.js` until C2 provides selections.

## Rollback

Remove the file and the `files` entry. Consumers that extend it fail closed with
`MISSING_REFERENCE`, which names the import chain.
