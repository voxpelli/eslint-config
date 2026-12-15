// What the generators (ledger.js for a root distribution, layer.js for a layer) share: reading
// evidence, refusing it when its inputs or tool versions have changed, reading a
// distribution's shipped ports, and checking that the file kinds ESLint hands off are exactly
// the file kinds the other engines read (ADR 0014, ADR 0016).

import { execFile } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { ESLint } from 'eslint';
import ts from 'typescript';
import { parse as parseYaml } from 'yaml';

import { loadPortedRules, NATIVE_DIR, REPO_ROOT } from './differential.js';
import { digestFiles } from './digests.js';

export { lockfiles } from './digests.js';
import { handOffProblems, staleInputs } from './layer-plan.js';

/** @param {string} file */
export const exists = (file) => access(file).then(() => true, () => false);

/**
 * @param {string} file relative to native/
 * @param {unknown} [fallback] when the file does not exist
 * @returns {Promise<any>}
 */
export async function readJson (file, fallback) {
  const absolute = path.join(NATIVE_DIR, file);
  return fallback !== undefined && !await exists(absolute) ? fallback : JSON.parse(await readFile(absolute, 'utf8'));
}

/**
 * A distribution's shipped ports, with the scope of each rule file.
 *
 * @param {string} dir
 * @returns {Promise<Array<import('./layer-plan.js').Port & { file: string }>>}
 */
export async function portsOf (dir) {
  const ported = (await loadPortedRules(undefined, dir)).filter(port => port.file.startsWith('rules/'));
  return Promise.all(ported.map(async (port) => {
    const rule = parseYaml(await readFile(path.join(dir, port.file), 'utf8'));
    return {
      corpus: port.corpus,
      dir: path.posix.dirname(port.file),
      eslint: port.eslint,
      file: port.file,
      id: port.id,
      rebinds: port.rebinds,
      scope: { files: rule.files, ignores: rule.ignores },
    };
  }));
}

const run = promisify(execFile);
/** @param {string} file relative to the repository root */
const packageVersion = async (file) => JSON.parse(await readFile(path.join(REPO_ROOT, file), 'utf8')).version;

/** The tool versions evidence records, as installed now. */
export const installed = {
  astGrep: (await run(path.join(NATIVE_DIR, 'node_modules/.bin/ast-grep'), ['--version'])).stdout.trim(),
  dprint: (await run(path.join(NATIVE_DIR, 'node_modules/.bin/dprint'), ['--version'])).stdout.trim(),
  dprintTypescript: await packageVersion('configsrc/native/node_modules/@dprint/typescript/package.json'),
  eslint: ESLint.version,
  neostandard: await packageVersion('node_modules/neostandard/package.json'),
  typescript: ts.version,
  voxpelliEslintConfig: await packageVersion('package.json'),
};

/**
 * The recorded versions that differ from what is installed.
 *
 * @param {Record<string, string>|undefined} recorded
 * @returns {string[]}
 */
export const versionDrift = (recorded) => Object.entries(recorded ?? {})
  .filter(([tool, version]) => tool in installed && installed[/** @type {keyof typeof installed} */ (tool)] !== version)
  .map(([tool, version]) => `${tool} ${version} (installed ${installed[/** @type {keyof typeof installed} */ (tool)]})`);

/**
 * @typedef Source
 * @property {string} file the evidence file, relative to native/
 * @property {string} command how to re-measure it, from native/
 * @property {string[]} inputs the files it must have been measured on (absolute)
 * @property {boolean} needed
 */

/**
 * Read each needed evidence file and throw, listing every stale one, if any was measured on
 * other inputs or tool versions than today's. A missing digest is a changed input.
 *
 * @template {string} K
 * @param {Record<K, Source>} sources
 * @returns {Promise<Record<K, any>>} the evidence, or `{ rules: {} }` where not needed
 */
export async function freshEvidence (sources) {
  /** @type {string[]} */
  const stale = [];
  const evidence = /** @type {Record<K, any>} */ ({});
  for (const [key, source] of /** @type {Array<[K, Source]>} */ (Object.entries(sources))) {
    evidence[key] = { rules: {} };
    if (!source.needed) continue;
    const recorded = await readJson(source.file, null);
    const changed = recorded
      ? [...staleInputs(recorded.inputs ?? {}, await digestFiles(source.inputs)), ...versionDrift(recorded.versions)]
      : ['(missing)'];
    if (changed.length) stale.push(`${source.file}: ${changed.join(', ')}\n  re-measure: (cd native && node tools/${source.command})`);
    evidence[key] = recorded ?? evidence[key];
  }
  if (stale.length) throw new Error(`stale evidence, measured on other inputs than today's:\n${stale.join('\n')}`);
  return evidence;
}

/**
 * The hand-off invariant: ESLint turns rules off only in the measured file kinds, so every
 * shipped port and the dprint config must read only those kinds. Otherwise a .jsx or .ts file
 * would get unmeasured ast-grep findings or formatting on top of ESLint's.
 *
 * @param {string} distribution its name, for messages
 * @param {Array<import('./layer-plan.js').Port & { file: string }>} ports the ports it runs
 * @param {string[]} dprintFiles its dprint config chain, if it ships one
 * @returns {Promise<void>}
 */
export async function assertHandOff (distribution, ports, dprintFiles) {
  // dprint replaces an inherited typescript.associations rather than merging it (measured on
  // 0.67.1), so the list in effect is the nearest one along the chain, the distribution's own first.
  /** @type {unknown[]|undefined} */
  let associations;
  if (dprintFiles.length) {
    associations = [];
    for (const file of dprintFiles) {
      const { config } = ts.parseConfigFileTextToJson(file, await readFile(file, 'utf8'));
      if (Array.isArray(config?.typescript?.associations)) {
        associations = config.typescript.associations;
        break;
      }
    }
  }
  const problems = handOffProblems(ports, associations);
  if (problems.length) throw new Error(`${distribution} hands off more file kinds than were measured:\n  ${problems.join('\n  ')}`);
}
