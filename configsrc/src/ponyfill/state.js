import path from 'node:path';

import { ConfigSrcError } from '../core/errors.js';
import { adapterById } from './adapters/index.js';
import { canonicalJson, observe } from './util.js';

export const STATE_FILENAME = '.config-src.state.json';
export const STATE_VERSION = 1;

const HASH = /^sha256:[\da-f]{64}$/;

/**
 * @typedef StateInput
 * @property {string} path Project-relative, `/`-separated logical path
 * @property {string} sha256
 */

/**
 * @typedef StateOutput
 * @property {string} family
 * @property {string} adapter
 * @property {string} adapterVersion
 * @property {'materialized'} mode
 * @property {string} filename The `.config-src` key the output materializes
 * @property {string} source Project-relative logical path of the primary source
 * @property {string} planHash
 * @property {string} bytesHash
 * @property {StateInput[]} inputs
 */

/**
 * @typedef State
 * @property {1} version
 * @property {Record<string, StateOutput>} outputs Keyed by output basename
 */

/** @returns {State} */
export const emptyState = () => ({ outputs: {}, version: STATE_VERSION });

/**
 * @param {string} message
 * @param {string} file
 * @returns {ConfigSrcError}
 */
const invalid = (message, file) => new ConfigSrcError('INVALID_STATE', `Invalid ${STATE_FILENAME}: ${message}`, {
  path: file,
  remediation: 'Inspect the file; restore it from version control or remove it and re-adopt outputs explicitly.',
});

/**
 * Validates state. A state record is never proof of authority: every output key must be
 * the exact, allowlisted output basename of a known adapter, so a hostile record cannot
 * direct writes or deletions anywhere else.
 *
 * @param {unknown} data
 * @param {string} file
 * @returns {State}
 */
export function validateState (data, file) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid('expected an object', file);
  const record = /** @type {Record<string, unknown>} */ (data);
  if (record['version'] !== STATE_VERSION) throw invalid(`unsupported state version ${JSON.stringify(record['version'])}`, file);
  for (const key of Object.keys(record)) {
    if (key !== 'version' && key !== 'outputs') throw invalid(`unknown field "${key}"`, file);
  }
  const outputs = record['outputs'];
  if (!outputs || typeof outputs !== 'object' || Array.isArray(outputs)) throw invalid('"outputs" must be an object', file);

  /** @type {Record<string, StateOutput>} */
  const result = {};
  for (const [name, value] of Object.entries(outputs)) {
    if (!value || typeof value !== 'object') throw invalid(`output "${name}" must be an object`, file);
    const output = /** @type {Record<string, unknown>} */ (value);
    const adapter = typeof output['adapter'] === 'string' ? adapterById(output['adapter']) : undefined;
    if (!adapter) throw invalid(`output "${name}" names an unknown adapter`, file);
    if (adapter.output !== name) throw invalid(`output "${name}" is not a destination of adapter "${adapter.id}"`, file);
    if (output['family'] !== adapter.family) throw invalid(`output "${name}" has a mismatched family`, file);
    if (output['mode'] !== 'materialized') throw invalid(`output "${name}" has an unsupported mode`, file);
    for (const field of ['adapterVersion', 'filename', 'source']) {
      if (typeof output[field] !== 'string') throw invalid(`output "${name}" field "${field}" must be a string`, file);
    }
    for (const field of ['planHash', 'bytesHash']) {
      if (typeof output[field] !== 'string' || !HASH.test(output[field])) throw invalid(`output "${name}" field "${field}" must be a sha256 digest`, file);
    }
    const inputs = output['inputs'];
    if (!Array.isArray(inputs)) throw invalid(`output "${name}" field "inputs" must be an array`, file);
    for (const input of inputs) {
      if (!input || typeof input.path !== 'string' || typeof input.sha256 !== 'string' || !HASH.test(input.sha256)) {
        throw invalid(`output "${name}" has a malformed input record`, file);
      }
    }
    result[name] = /** @type {StateOutput} */ (/** @type {unknown} */ (output));
  }
  return { outputs: result, version: STATE_VERSION };
}

/**
 * @param {string} projectRoot Canonical project root
 * @returns {Promise<{ state: State, exists: boolean, bytes: Buffer|undefined }>}
 */
export async function readState (projectRoot) {
  const file = path.join(projectRoot, STATE_FILENAME);
  const observation = await observe(file);
  if (observation.kind === 'absent') return { bytes: undefined, exists: false, state: emptyState() };
  if (observation.kind === 'other') throw invalid(`expected a regular file, found ${observation.description}`, file);
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(observation.bytes.toString('utf8'));
  } catch (err) {
    throw new ConfigSrcError('INVALID_STATE', `Invalid ${STATE_FILENAME}: not valid JSON`, { cause: err, path: file });
  }
  return { bytes: observation.bytes, exists: true, state: validateState(data, file) };
}

/**
 * @param {State} state
 * @returns {string}
 */
export const serializeState = (state) => canonicalJson(state);
