# ConfigSrc vision

> One policy declaration, independent native tools, the same effective policy for CLI, API and
> editor.

Teams already have shared configuration: an ESLint config package, a `tsconfig` base, a formatter
preset. What they lack is a **portable way to say where it is**. Today every project carries a
stub per tool (`eslint.config.js` that re-exports a package, `tsconfig.json` with `extends`,
`dprint.json` with a URL), each with its own resolution rules. Drift between them is invisible.

ConfigSrc answers one question a tool already asks: *where is the configuration file I am looking
for?* A small TOML file, `.config-src`, redirects conventional filenames to files that are already
installed:

```toml
version = 1
root = true
extends = "./policy-deps/eslint-config/.config-src"
```

The same format works for projects and for distributions, so policy can be layered across an
organization without a registry, a runtime or a new tool.

## Principles

1. **Native engines stay in charge.** ConfigSrc never parses, merges or executes ESLint, dprint or
   TypeScript configuration. It returns a path and an inspectable plan.
2. **Explicit beats clever.** References are local relative paths. There are no package lookups, no
   downloads, no conditionals and no implicit activation.
3. **Fail closed, stay inspectable.** A broken declaration is an error with a chain and a
   remediation, never a silent fallback. `explain` shows every replaced contribution.
4. **Useful before adoption.** A ponyfill materializes native stub files today, owns only what it
   wrote, and can be removed per tool when native discovery arrives, or never.
5. **Small enough to implement twice.** The grammar must stay small enough that independent
   implementations in other languages agree on every fixture. Three do today.

## What success looks like

- **Near term:** a team replaces hand-maintained stubs with one `.config-src` and a CI `check`,
  with byte-identical lint results in CLI and editor.
- **Medium term:** derived distributions (e.g. "no style") are selections, not forks. A non-JS tool
  resolves the same declaration through the Go or Rust SDK.
- **Long term, only if earned:** tools whose maintainers find it useful consult `.config-src` in
  their own discovery loop, and the ponyfill retires itself one family at a time.

If native adoption never happens, generated stubs with drift checking are still a valid outcome.
