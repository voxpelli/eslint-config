import { realpath } from 'node:fs/promises';
import path from 'node:path';

import { ConfigSrcError, ioError } from './errors.js';

// Control characters, including NUL. See ADR-0003 for why all C0 controls are rejected.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u{0000}-\u{001F}\u{007F}]/u;
const URI_SCHEME = /^[A-Z][\d+.A-Z-]*:/i;
const DRIVE_PREFIX = /^[A-Z]:/i;

/**
 * Validates a portable reference string (an `extends`, `sources` or `layers` value).
 *
 * Accepted: `./x`, `../x`, `./a/b/c.json`, `./a/../b.json`.
 * Rejected: absolute, drive, UNC, URI schemes, backslashes, control characters,
 * empty segments, bare specifiers (`index.js`, `pkg/x`) and paths that end in a
 * directory component (`./`, `./a/..`). See ADR-0003.
 *
 * @param {unknown} value
 * @param {string} where Human-readable location for the message
 * @returns {string}
 */
export function validateReference (value, where) {
  /** @param {string} reason */
  const fail = (reason) => new ConfigSrcError('INVALID_PATH', `Invalid path in ${where}: ${reason}`);

  if (typeof value !== 'string') throw fail('expected a string');
  if (value === '') throw fail('empty path');
  if (CONTROL_CHARS.test(value)) throw fail('control characters are not allowed');
  if (value.includes('\\')) throw fail('backslashes are not allowed; use "/" as separator');
  if (value.startsWith('//')) throw fail('UNC paths are not allowed');
  if (value.startsWith('/')) throw fail('absolute paths are not allowed');
  if (DRIVE_PREFIX.test(value)) throw fail('drive-prefixed paths are not allowed');
  if (URI_SCHEME.test(value)) throw fail('URIs are not allowed');

  const segments = value.split('/');
  const [first] = segments;
  if (first !== '.' && first !== '..') {
    throw fail(`"${value}" must start with "./" or "../" (bare and package specifiers are not part of the core grammar)`);
  }
  for (const [index, segment] of segments.entries()) {
    if (segment === '') throw fail('empty path segments are not allowed');
    if (segment === '.' && index !== 0) throw fail('"." segments are only allowed as the first segment');
  }
  const last = segments.at(-1);
  if (segments.length < 2 || last === '.' || last === '..') throw fail('the path must name a file');

  return value;
}

/**
 * Validates a `sources`/`layers` key: an exact, case-sensitive basename.
 *
 * @param {string} key
 * @returns {string}
 */
export function validateFilenameKey (key) {
  /** @param {string} reason */
  const fail = (reason) => new ConfigSrcError('INVALID_PATH', `Invalid filename key ${JSON.stringify(key)}: ${reason}`);

  if (key === '') throw fail('empty name');
  if (CONTROL_CHARS.test(key)) throw fail('control characters are not allowed');
  if (key.includes('/') || key.includes('\\')) throw fail('must be a basename without separators');
  if (key === '.' || key === '..') throw fail('"." and ".." are not filenames');
  if (URI_SCHEME.test(key)) throw fail('URIs are not allowed');
  return key;
}

/**
 * Resolves a validated portable reference against the logical path of the declaring manifest.
 *
 * @param {string} manifestLogicalPath Absolute logical path of the declaring manifest
 * @param {string} reference A string that passed validateReference()
 * @returns {string} Absolute logical (not canonicalized) path
 */
export function resolveReference (manifestLogicalPath, reference) {
  return path.resolve(path.dirname(manifestLogicalPath), ...reference.split('/'));
}

/**
 * @typedef AccessPolicy
 * @property {string[]} readRoots Absolute directories; canonical targets must lie within one of them
 */

/**
 * @typedef ResolvedAccessPolicy
 * @property {string[]} canonicalRoots
 */

/**
 * @param {AccessPolicy} policy
 * @returns {Promise<ResolvedAccessPolicy>}
 */
export async function resolveAccessPolicy (policy) {
  if (!policy || !Array.isArray(policy.readRoots) || policy.readRoots.length === 0) {
    throw new ConfigSrcError('ACCESS_DENIED', 'An access policy with at least one read root is required');
  }
  /** @type {string[]} */
  const canonicalRoots = [];
  for (const root of policy.readRoots) {
    if (!path.isAbsolute(root)) {
      throw new ConfigSrcError('ACCESS_DENIED', 'Read roots must be absolute paths', { path: root });
    }
    try {
      canonicalRoots.push(await realpath(root));
    } catch (err) {
      throw ioError(err, root, 'resolve read root');
    }
  }
  return { canonicalRoots };
}

/**
 * @param {string} parent
 * @param {string} child
 * @returns {boolean}
 */
export function isWithin (parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * Canonicalizes a logical path (following every symlink) and enforces the read policy
 * on the canonical target.
 *
 * @param {string} logicalPath
 * @param {ResolvedAccessPolicy} policy
 * @param {{ chain?: string[], what: string }} context
 * @returns {Promise<string>}
 */
export async function canonicalize (logicalPath, policy, { chain = [], what }) {
  let canonical;
  try {
    canonical = await realpath(logicalPath);
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? err.code : undefined;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw new ConfigSrcError('MISSING_REFERENCE', `Referenced ${what} does not exist`, { chain, cause: err, path: logicalPath });
    }
    if (code === 'ELOOP') {
      throw new ConfigSrcError('CYCLE', `Symlink loop while resolving ${what}`, { chain, cause: err, path: logicalPath });
    }
    throw ioError(err, logicalPath, `resolve ${what}`);
  }
  if (policy.canonicalRoots.every(root => !isWithin(root, canonical))) {
    throw new ConfigSrcError('ACCESS_DENIED', `Referenced ${what} resolves outside the approved read roots`, {
      chain,
      path: logicalPath,
      remediation: 'Add the trusted installation directory as an explicit read root (e.g. --allow-read) if this binding is intended.',
    });
  }
  return canonical;
}

/**
 * Converts an absolute path to a portable, `/`-separated path relative to `base`.
 *
 * @param {string} base
 * @param {string} absolutePath
 * @returns {string}
 */
export function toPortable (base, absolutePath) {
  const relative = path.relative(base, absolutePath);
  return relative.split(path.sep).join('/') || '.';
}
