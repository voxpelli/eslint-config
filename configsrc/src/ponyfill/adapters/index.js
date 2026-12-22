import { astGrepAdapter } from './ast-grep.js';
import { dprintAdapter } from './dprint.js';
import { eslintAdapter } from './eslint.js';
import { tsconfigAdapter } from './tsconfig.js';

/**
 * Internal adapter interface. Adapters consume resolved filenames and operations,
 * never policy or set names. Statically registered; no third-party loading (ADR-0001).
 *
 * @typedef Adapter
 * @property {string} id
 * @property {string} version
 * @property {string} family Native configuration family
 * @property {readonly string[]} claims Mapping keys this adapter materializes
 * @property {readonly string[]} aliases Native candidates that collide with its output
 * @property {string} output The single file it writes, relative to the project root
 * @property {(input: { filePlan: import('../../core/index.js').FilePlan, outputDirectory: string }) => string|Promise<string>} render
 *   Must be deterministic. It may read the source artifact (ast-grep does, ADR-0011), never execute it.
 */

/** @type {readonly Adapter[]} */
export const ADAPTERS = Object.freeze([eslintAdapter, dprintAdapter, astGrepAdapter, tsconfigAdapter]);

/**
 * @param {string} filename
 * @returns {Adapter|undefined}
 */
export function adapterForFilename (filename) {
  return ADAPTERS.find(adapter => adapter.claims.includes(filename));
}

/**
 * @param {string} id
 * @returns {Adapter|undefined}
 */
export function adapterById (id) {
  return ADAPTERS.find(adapter => adapter.id === id);
}
