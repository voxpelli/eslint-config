import { eslintAdapter } from './eslint.js';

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
 * @property {(input: { filePlan: import('../../core/index.js').FilePlan, outputDirectory: string }) => string} render
 */

/** @type {readonly Adapter[]} */
export const ADAPTERS = Object.freeze([eslintAdapter]);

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
