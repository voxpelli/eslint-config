// The distributions this experiment builds, and how to read their effective ESLint
// configuration. neostandard-native is the root; voxpelli-nostyle-native is a layer over it,
// and voxpelli-native a layer over voxpelli-nostyle-native: style on top of no style (ADR 0018).

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import neostandard from 'neostandard';
// The repository root is @voxpelli/eslint-config itself: import it by path, so this works
// without native/'s own install (which links the package) and in CI.
import { voxpelli } from '../../../index.js';

// Paths are computed here, not imported from differential.js, which imports this module.
const NATIVE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(NATIVE_DIR, '../..');

/**
 * @typedef Layer
 * @property {string} name
 * @property {string} dir the distribution directory (holds .config-src)
 * @property {() => import('eslint').Linter.Config[]} config the upstream ESLint config the layer starts from
 * @property {string} evidence the directory of its evidence, relative to native/
 * @property {string} ledger its ledger.json
 * @property {string} [base] the distribution this layer extends; a root distribution has none
 * @property {{ specifier: string, name: string, options?: Record<string, unknown> }} [upstream] how
 *   the generated eslint.config.js imports the upstream config: `import { name } from 'specifier'`,
 *   then `...name(options)`
 */

/** @type {Record<string, Layer>} */
export const LAYERS = {
  neostandard: {
    config: () => neostandard(),
    dir: path.join(NATIVE_DIR, 'neostandard'),
    evidence: 'evidence',
    ledger: path.join(NATIVE_DIR, 'ledger.json'),
    name: 'neostandard',
  },
  // voxpelli() enables every rule voxpelli({ noStyle: true }) does, set the same way, plus the
  // style rules: it layers over the no-style distribution, not beside it (ADR 0018).
  voxpelli: {
    base: 'voxpelli-nostyle',
    config: () => voxpelli(),
    dir: path.join(NATIVE_DIR, 'voxpelli'),
    evidence: 'evidence/voxpelli',
    ledger: path.join(NATIVE_DIR, 'voxpelli/ledger.json'),
    name: 'voxpelli',
    upstream: { name: 'voxpelli', specifier: '@voxpelli/eslint-config' },
  },
  // The upstream's own noStyle option (ADR 0016), over the root.
  'voxpelli-nostyle': {
    base: 'neostandard',
    config: () => voxpelli({ noStyle: true }),
    dir: path.join(NATIVE_DIR, 'voxpelli-nostyle'),
    evidence: 'evidence/voxpelli-nostyle',
    ledger: path.join(NATIVE_DIR, 'voxpelli-nostyle/ledger.json'),
    name: 'voxpelli-nostyle',
    upstream: { name: 'voxpelli', options: { noStyle: true }, specifier: '@voxpelli/eslint-config' },
  },
};

/**
 * @param {string|undefined} name
 * @returns {Layer}
 */
export function layerNamed (name = 'neostandard') {
  const layer = Object.hasOwn(LAYERS, name) ? LAYERS[name] : undefined;
  if (!layer) throw new Error(`unknown layer "${name}" (expected one of ${Object.keys(LAYERS).join(', ')})`);
  return layer;
}

/**
 * The layer's effective rules for a file, by default a `.js` file at the root.
 *
 * @param {Layer} layer
 * @param {string} [file] relative to the repository root
 * @returns {Promise<Record<string, unknown>>}
 */
export async function effectiveRules (layer, file = 'probe.js') {
  const rules = await effectiveRulesIfLinted(layer, file);
  if (!rules) throw new Error(`${layer.name} produced no effective config for ${file}`);
  return rules;
}

/**
 * The layer's effective rules for a file, or undefined when the layer does not lint it.
 *
 * @param {Layer} layer
 * @param {string} file relative to the repository root
 * @returns {Promise<Record<string, unknown>|undefined>}
 */
export async function effectiveRulesIfLinted (layer, file) {
  const probe = new ESLint({ cwd: REPO_ROOT, overrideConfig: layer.config(), overrideConfigFile: true });
  return (await probe.calculateConfigForFile(path.join(REPO_ROOT, file)))?.rules;
}

/**
 * Sample paths that hit each `files` and `ignores` pattern of a flat config: a rule whose
 * setting differs between them is configured per file, not once.
 *
 * @param {import('eslint').Linter.Config[]} config
 * @param {string[]} extensions sample every extension in this list
 * @returns {string[]}
 */
export function probePaths (config, extensions) {
  /** @type {Set<string>} */
  const paths = new Set(extensions.map(extension => `probe.${extension}`));
  /**
   * @param {string} glob
   * @returns {string[]} the glob with its brace alternatives expanded
   */
  const expand = (glob) => {
    const brace = /\{([^{}]*)\}/.exec(glob);
    return brace?.[1] === undefined
      ? [glob]
      : brace[1].split(',').flatMap(alternative => expand(glob.slice(0, brace.index) + alternative + glob.slice(brace.index + brace[0].length)));
  };
  for (const object of config) {
    // `files` may nest one level (an AND of patterns), so flatten two.
    const patterns = [object.files, object.ignores].flat().flat().filter(pattern => typeof pattern === 'string');
    for (const pattern of patterns) {
      // A negated ignore ("!test/**/*") un-ignores those files: sample them as well.
      if (/[[\]]/.test(pattern)) continue;
      for (const glob of expand(pattern.replace(/^!/, ''))) {
        const sample = glob.replace(/^\*\*\//, '').replaceAll('/**/', '/').replace(/\/\*\*$/, '/*').replaceAll('*', 'probe').replaceAll('?', 'x');
        // A bare "*" stands for any file name: try it with each extension.
        if (sample.endsWith('probe')) for (const extension of extensions) paths.add(`${sample}.${extension}`);
        else paths.add(sample);
      }
    }
  }
  return [...paths].toSorted();
}

export { severityOf } from './layer-plan.js';
