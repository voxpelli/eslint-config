# ADR 0006: Never-stolen lock, roll-forward journal, compare-before-mutate

**Status:** Accepted (prototype) · **Date:** 2026-12-15

## Context

`sync` writes several files plus ownership state. A crash, a parallel `sync` or a concurrent editor
must never cause a user-authored file to be overwritten or deleted, or leave state that claims a
file it does not own.

## Decision

- **Lock:** `mkdir .config-src.lock/` (atomic, exclusive) with an `owner.json` for diagnostics. A
  held lock fails with `IO_ERROR` and remediation text. The lock is **never stolen**, not even when
  it looks stale. Stale-lock detection by PID or timestamp is unreliable across containers and
  network filesystems; a human removes it.
- **Transaction:** stage every new output in `.config-src.txn/` → write `journal.json`
  (preconditions and postconditions as sha256 digests per output) → apply → write
  `.config-src.state.json` atomically → remove the transaction directory.
- **Apply step:** before each operation, compare the destination with the journal's precondition.
  A create uses `link()` (fails if the path exists), falling back to `copyFile` with `COPYFILE_EXCL`.
  A replace uses `rename()`. Each operation re-checks immediately before it mutates.
- **Recovery:** roll forward only. On the next `sync`, under the lock, each journal entry is
  completed if the destination still equals the precondition, or skipped if it already equals the
  postcondition. Any **third value** stops with `RECOVERY_REQUIRED` and touches nothing.
- `plan`, `check`, `resolve` and `explain` take no lock and write nothing. This is enforced in tests
  by running them under `node --permission` with no write grant.

## Alternatives considered

- *Rollback journal:* restoring the previous bytes means owning copies of user files. Roll-forward
  keeps the ponyfill's writes limited to files it already owns or is creating.
- *Steal locks older than N minutes:* rejected, as above.

## Consequences

Crash tests inject failures after staging, after journaling, after each operation and after the
state write, and check convergence. A residual race remains: a third party can write between the
re-check and the `rename()`. No portable compare-and-swap exists for that; it is documented in
STATUS.md.
