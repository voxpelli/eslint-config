# ADR 0011: Adapters for dprint, ast-grep and tsconfig

**Status:** Accepted (experiment) · **Date:** 2026-12-15

## Context

The post-ESLint distributions (ADR 0010) ship a dprint config, an ast-grep project config
and, for type-checking layers, a tsconfig. The ponyfill materializes one generated file per
claimed filename (ADR 0003). Each engine composes configs differently, verified against the
pinned versions:

- **dprint 0.67.1** supports `extends`. Plugin paths in the extended file resolve relative to
  that file and its `excludes` are inherited. An `includes` in an extended file is an error
  (`Unexpected non-string, boolean, or int property (includes)`), and dprint formats only
  files below the directory of the config it was given.
- **TypeScript** supports `extends`, but `include`, `files` and path options in an extended
  config resolve relative to that config unless they use `${configDir}` (TypeScript 5.5+).
- **ast-grep 0.51.4** has no `extends` for `sgconfig.yml`.

## Decision

1. The dprint and tsconfig adapters render an `extends` stub, like the ESLint adapter. Which
   files to format or check stays the project's choice: a dprint policy must not set
   `includes`, and a tsconfig policy that checks project files uses `${configDir}`.
2. The ast-grep adapter is the first adapter that **reads the artifact**. It copies
   `ruleDirs` and `utilDirs`, rebased to the policy's directories, drops `testConfigs` and
   fails closed (`UNSUPPORTED_COMPOSITION`) on any other key, duplicate keys and aliases.
   The output then depends on the artifact's content; because the plan re-renders on every
   run and compares hashes, a policy update shows as drift, as for every other adapter.
3. Rendering may read the artifact but must be deterministic and must never execute it.
   `render` may return a promise for that reason.
4. Layers stay deferred vocabulary (ADR 0002): all three adapters reject them.

## Consequences

- `test/unit/adapters.test.js` checks each stub against the real engine: dprint formats with
  the policy's settings, ast-grep runs the policy's rules, `tsc --showConfig` shows the
  policy's options. These run only when the engines are installed (`native/`).
- An ast-grep policy cannot use project-level `languageGlobs`, `customLanguages` or
  `languageInjections` until an adapter version supports them.
