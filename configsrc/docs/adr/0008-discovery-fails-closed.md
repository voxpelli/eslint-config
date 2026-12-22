# ADR 0008: Discovery expands the whole encountered manifest

**Status:** Accepted (prototype) · **Date:** 2026-12-15

## Context

When `resolveConfigSource` meets a `.config-src` while looking up `eslint.config.js`, it could
expand only what is needed for that filename. The RFC says "a malformed encountered manifest fails
rather than falling back to a potentially different policy".

## Decision

An encountered manifest is **fully expanded** before deciding whether it maps the requested
filename. Any error anywhere in its import graph fails the lookup, even if the broken part concerns
a different filename. Fixture `discovery/broken-nearer-mapping` and
`discovery/malformed-encountered-manifest` pin this.

## Alternatives considered

*Lazy, per-filename expansion:* cheaper, but then the answer for `dprint.json` depends on whether
`eslint.config.js` was looked up first. It also hides broken policy until some other tool trips over
it.

## Consequences

Lookup cost is the cost of the whole policy graph (bounded by the limits in SPEC.md §6). Tools
should cache by the returned `inputs` digests. A future "resolve one filename" API, which this
prototype does not have, must keep the same failure semantics. Today `explain` performs a full
lookup.
