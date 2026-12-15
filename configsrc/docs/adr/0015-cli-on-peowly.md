# ADR 0015: The command line on peowly and peowly-commands

**Status:** Accepted (experiment) · **Date:** 2026-12-15

## Context

`configsrc` parsed its whole command line in one `node:util` `parseArgs` call: one flat set of
flags shared by every command, a hand-written usage text, and a `switch` over the command name.
Every command accepted every flag, so `configsrc resolve --dry-run` was accepted and ignored. The
maintainer's own CLIs use [peowly](https://github.com/voxpelli/peowly) (flags, help and version on
top of `parseArgs`) and [peowly-commands](https://github.com/voxpelli/peowly-commands) (subcommand
dispatch), laid out as in
[node-cli-template](https://github.com/voxpelli/node-cli-template).

## Decision

- `bin/configsrc.js` holds only the top-level error handling, as in the template's `cli.js`.
  - An omitted or unknown command prints the help.
  - An unknown flag (`ERR_PARSE_ARGS_*`) or an `InputError` prints "Invalid input".
  - A `ConfigSrcError` prints its code, path, chain and hint, as before.
  - Anything else prints "Unexpected error" with the stack.
- Every error exits **2**, the documented error code (ADR 0007). The template uses 1 for some of
  these. We keep 2, because 1 already means drift.
- `src/cli/commands.js` defines one peowly-commands entry per command. Each entry parses only
  its own flags with peowly. The flags come from shared groups (`Project`, `Ownership`,
  `Output`), so `--help` lists them by group. Each entry calls the same functions in
  `src/ponyfill/commands.js` as before and sets `process.exitCode` from their outcome.
- The human-readable output moves, unchanged, to `src/cli/format.js`.
- The two packages are pinned exactly (`peowly` 2.0.1, `peowly-commands` 2.0.0). peowly-commands
  requires Node `^22.22.2 || ^24.15.0 || >=26.0.0`, so `engines` moves to that range, the
  template's.

## Consequences

- A flag a command does not take is now an error (exit 2) instead of being silently ignored.
  (`clean` takes `--root` but not `--allow-read`, which it never used.)
- Flags go after the command. `configsrc --json check` used to work and now exits 2 with the
  help. No documentation, script or workflow used that form.
- `--version` works. `<command> --help` lists that command's flags.
- peowly calls `process.exit` for help and version, so `main` can no longer be called in-process.
  Nothing did: the tests and the demo already ran the binary as a subprocess.
  `test/filesystem/cli.test.js` adds help, version and exit-code cases.
- The help for a missing command goes to stdout, where peowly prints it. Our own error messages
  go to stderr.
- The template's other checks (knip, installed-check, type-coverage) are not adopted here. They
  belong to the repository-wide toolchain decision, not to this experiment.
