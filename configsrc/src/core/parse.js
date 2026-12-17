import { parse as parseToml } from 'smol-toml';

import { ConfigSrcError } from './errors.js';
import { validateFilenameKey, validateReference } from './paths.js';

/**
 * @typedef ImportEdge
 * @property {string} source Validated portable reference
 */

/**
 * Internal, normalized manifest model. Only the C0/C1 feature level is implemented;
 * see ADR-0002 for the feature-level gate.
 *
 * @typedef Manifest
 * @property {1} version
 * @property {boolean} root
 * @property {ImportEdge[]} extends
 * @property {Record<string, string>} sources
 */

/** Fields defined by version 1 of the draft. */
const V1_TOP_LEVEL_FIELDS = new Set(['version', 'root', 'extends', 'sources', 'layers', 'defaults', 'sets']);
/** Fields of version 1 that this feature level does not implement yet (C2). */
const DEFERRED_TOP_LEVEL_FIELDS = new Set(['layers', 'defaults', 'sets']);

const V1_EDGE_FIELDS = new Set(['source', 'include', 'add', 'remove']);
const DEFERRED_EDGE_FIELDS = new Set(['include', 'add', 'remove']);

/**
 * Deterministic key order shared by every implementation: Unicode code point order
 * (equivalently, UTF-8 byte order). Map keys carry no cross-filename meaning, so this
 * only fixes iteration, error precedence and serialization order (ADR-0004).
 *
 * @param {Iterable<string>} keys
 * @returns {string[]}
 */
export function sortedKeys (keys) {
  return [...keys].sort((a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')));
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainTable (value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * @param {string} message
 * @returns {ConfigSrcError}
 */
function schemaError (message) {
  return new ConfigSrcError('PARSE_ERROR', message);
}

/**
 * Decodes manifest bytes as strict UTF-8 (a leading BOM is ignored).
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function decodeManifest (bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (err) {
    throw new ConfigSrcError('PARSE_ERROR', 'Manifest is not valid UTF-8', { cause: err });
  }
}

/**
 * @param {unknown} raw
 * @returns {ImportEdge[]}
 */
function normalizeExtends (raw) {
  if (raw === undefined) return [];
  if (typeof raw === 'string') return [{ source: validateReference(raw, 'extends') }];
  if (!Array.isArray(raw)) throw schemaError('"extends" must be a string, an array of strings or an array of tables');

  const allStrings = raw.every(item => typeof item === 'string');
  const allTables = raw.every(item => isPlainTable(item));
  if (raw.length && !allStrings && !allTables) {
    throw schemaError('"extends" must not mix strings and tables');
  }

  return raw.map((item, index) => {
    if (typeof item === 'string') return { source: validateReference(item, `extends[${index}]`) };
    const table = /** @type {Record<string, unknown>} */ (item);
    for (const key of sortedKeys(Object.keys(table))) {
      if (!V1_EDGE_FIELDS.has(key)) throw schemaError(`Unknown field "${key}" in extends[${index}]`);
      if (DEFERRED_EDGE_FIELDS.has(key)) {
        throw new ConfigSrcError('UNSUPPORTED_FEATURE', `Selection field "${key}" in extends[${index}] is not supported by this implementation yet (planned for C2)`);
      }
    }
    if (!('source' in table)) throw schemaError(`extends[${index}] is missing "source"`);
    return { source: validateReference(table['source'], `extends[${index}].source`) };
  });
}

/**
 * @param {unknown} raw
 * @returns {Record<string, string>}
 */
function normalizeSources (raw) {
  if (raw === undefined) return {};
  if (!isPlainTable(raw)) throw schemaError('"sources" must be a table');
  /** @type {Record<string, string>} */
  const result = Object.create(null);
  for (const key of sortedKeys(Object.keys(raw))) {
    const value = raw[key];
    validateFilenameKey(key);
    if (typeof value !== 'string') {
      throw schemaError(`sources.${JSON.stringify(key)} must be a string path (quote filenames containing dots)`);
    }
    result[key] = validateReference(value, `sources.${JSON.stringify(key)}`);
  }
  return result;
}

/**
 * Parses and structurally validates a manifest. Performs no filesystem access.
 *
 * @param {string} text
 * @returns {Manifest}
 */
export function parseManifest (text) {
  /** @type {unknown} */
  let data;
  try {
    // Integers as BigInt so `version = 1.0` (a float) is distinguishable from `version = 1`.
    // A leading BOM is ignored explicitly rather than left to the TOML library.
    data = parseToml(text.replace(/^\u{FEFF}/u, ''), { integersAsBigInt: true });
  } catch (err) {
    const firstLine = err instanceof Error ? err.message.split('\n', 1)[0] : String(err);
    throw new ConfigSrcError('PARSE_ERROR', `Invalid TOML: ${firstLine}`, { cause: err });
  }
  if (!isPlainTable(data)) throw schemaError('Manifest must be a TOML table');

  if (!('version' in data)) throw new ConfigSrcError('UNSUPPORTED_VERSION', 'Manifest is missing the required "version = 1"');
  if (data['version'] !== 1n) {
    throw new ConfigSrcError('UNSUPPORTED_VERSION', `Unsupported manifest version ${JSON.stringify(String(data['version']))}; only version = 1 is supported`);
  }

  for (const key of sortedKeys(Object.keys(data))) {
    if (!V1_TOP_LEVEL_FIELDS.has(key)) throw schemaError(`Unknown field "${key}"`);
  }
  for (const key of sortedKeys(Object.keys(data))) {
    if (DEFERRED_TOP_LEVEL_FIELDS.has(key)) {
      throw new ConfigSrcError('UNSUPPORTED_FEATURE', `Field "${key}" is part of the version 1 draft but not supported by this implementation yet (planned for C2)`);
    }
  }

  const root = data['root'] ?? false;
  if (typeof root !== 'boolean') throw schemaError('"root" must be a boolean');

  return {
    version: 1,
    root,
    'extends': normalizeExtends(data['extends']),
    sources: normalizeSources(data['sources']),
  };
}
