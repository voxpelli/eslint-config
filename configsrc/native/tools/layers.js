// The two distributions this experiment builds, and how to read their effective ESLint
// configuration. neostandard-native is the base; voxpelli-native is a thin layer whose
// .config-src extends it.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The repository root is @voxpelli/eslint-config itself: import it by path, so this works
// without native/'s own install (which links the package) and in CI.
import { voxpelli } from '../../../index.js';
import { ESLint } from 'eslint';
import neostandard from 'neostandard';

// Paths are computed here, not imported from differential.js, which imports this module.
const NATIVE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(NATIVE_DIR, '../..');

/**
 * @typedef Layer
 * @property {'neostandard'|'voxpelli'} name
 * @property {string} dir the distribution directory (holds .config-src)
 * @property {() => import('eslint').Linter.Config[]} config the upstream ESLint config the layer starts from
 */

/** @type {Record<Layer['name'], Layer>} */
export const LAYERS = {
  neostandard: { config: () => neostandard(), dir: path.join(NATIVE_DIR, 'neostandard'), name: 'neostandard' },
  voxpelli: { config: () => voxpelli(), dir: path.join(NATIVE_DIR, 'voxpelli'), name: 'voxpelli' },
};

/**
 * @param {string|undefined} name
 * @returns {Layer}
 */
export function layerNamed (name = 'neostandard') {
  if (!Object.hasOwn(LAYERS, name)) throw new Error(`unknown layer "${name}" (expected ${Object.keys(LAYERS).join(' or ')})`);
  return LAYERS[/** @type {Layer['name']} */ (name)];
}

/**
 * The layer's effective rules for a `.js` file.
 *
 * @param {Layer} layer
 * @returns {Promise<Record<string, unknown>>}
 */
export async function effectiveRules (layer) {
  const probe = new ESLint({ cwd: REPO_ROOT, overrideConfig: layer.config(), overrideConfigFile: true });
  const effective = await probe.calculateConfigForFile(path.join(REPO_ROOT, 'probe.js'));
  if (!effective?.rules) throw new Error(`${layer.name} produced no effective config for probe.js`);
  return effective.rules;
}

/**
 * @param {unknown} value an ESLint rule entry
 * @returns {0|1|2}
 */
export function severityOf (value) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === 'error' || raw === 2) return 2;
  if (raw === 'warn' || raw === 1) return 1;
  return 0;
}

/**
 * @param {unknown} value an ESLint rule entry
 * @returns {unknown[]}
 */
export const optionsOf = (value) => (Array.isArray(value) ? value.slice(1) : []);
