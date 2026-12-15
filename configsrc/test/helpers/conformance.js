import os from 'node:os';
import path from 'node:path';
import {
  cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, writeFile,
} from 'node:fs/promises';

import {
  expandManifest, isConfigSrcError, parseManifest, resolveConfigSource,
} from '../../src/core/index.js';

/**
 * Language-neutral conformance fixture runner. See conformance/README.md for the format.
 *
 * @import { ExpandedPlan, LookupResult, Manifest, Operation } from '../../src/core/index.js'
 */

export const CONFORMANCE_DIR = new URL('../../conformance/', import.meta.url);

/**
 * @typedef FixtureCase
 * @property {string} [name]
 * @property {Record<string, any>} request
 * @property {Record<string, any>} expected
 */

/**
 * @typedef Fixture
 * @property {number} fixtureVersion
 * @property {string} id Fixture directory, relative to conformance/
 * @property {string} dir Absolute fixture directory
 * @property {string} description
 * @property {string[]} [requires]
 * @property {{ path: string, target: string }[]} [symlinks]
 * @property {{ path: string, base64?: string, text?: string }[]} [writeFiles]
 * @property {string[]} [assertAbsent]
 * @property {FixtureCase[]} cases
 */

/**
 * @returns {Promise<Fixture[]>}
 */
export async function loadFixtures () {
  const root = new URL('.', CONFORMANCE_DIR).pathname;
  /** @type {Fixture[]} */
  const fixtures = [];
  /** @param {string} dir */
  const walk = async (dir) => {
    const entries = await readdir(dir, { withFileTypes: true });
    if (entries.some(entry => entry.isFile() && entry.name === 'fixture.json')) {
      const raw = JSON.parse(await readFile(path.join(dir, 'fixture.json'), 'utf8'));
      if (raw.fixtureVersion !== 1) throw new Error(`Unsupported fixtureVersion in ${dir}`);
      const cases = raw.cases ?? [{ expected: raw.expected, request: raw.request }];
      fixtures.push({ ...raw, cases, dir, id: path.relative(root, dir).split(path.sep).join('/') });
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) await walk(path.join(dir, entry.name));
    }
  };
  await walk(root);
  return fixtures.sort((a, b) => a.id.localeCompare(b.id));
}

/** @returns {Promise<boolean>} */
async function probeSymlinks () {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'configsrc-symlink-'));
  try {
    await writeFile(path.join(dir, 'a'), '');
    await symlink('a', path.join(dir, 'b'));
    return true;
  } catch {
    return false;
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}

/** @type {Map<'symlinks', Promise<boolean>>} Probed once per process, on first use. */
const probes = new Map();

/** @returns {Promise<boolean>} */
export function supportsSymlinks () {
  let probe = probes.get('symlinks');
  if (!probe) {
    probe = probeSymlinks();
    probes.set('symlinks', probe);
  }
  return probe;
}

/**
 * Materializes a fixture's `fs/` tree plus metadata-declared symlinks and binary files
 * into a fresh temporary directory.
 *
 * @param {Fixture} fixture
 * @returns {Promise<string>} The canonical temporary root
 */
export async function materializeFixture (fixture) {
  const tmp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'configsrc-fixture-')));
  const fsDir = path.join(fixture.dir, 'fs');
  try {
    if ((await stat(fsDir)).isDirectory()) await cp(fsDir, tmp, { recursive: true });
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code !== 'ENOENT') throw err;
  }
  for (const file of fixture.writeFiles ?? []) {
    const target = path.join(tmp, ...file.path.split('/'));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, file.base64 === undefined ? (file.text ?? '') : Buffer.from(file.base64, 'base64'));
  }
  for (const link of fixture.symlinks ?? []) {
    const target = path.join(tmp, ...link.path.split('/'));
    await mkdir(path.dirname(target), { recursive: true });
    await symlink(link.target.split('/').join(path.sep), target);
  }
  return tmp;
}

/**
 * @param {string} root
 * @param {string} token
 * @returns {string}
 */
const fromToken = (root, token) => path.join(root, ...token.split('/'));

/**
 * @param {string} root
 * @param {string} absolute
 * @returns {string}
 */
const toToken = (root, absolute) => {
  const relative = path.relative(root, absolute);
  return relative.startsWith('..') || path.isAbsolute(relative) ? `<outside>/${path.basename(absolute)}` : relative.split(path.sep).join('/');
};

/**
 * @param {string} root
 * @param {Operation} operation
 */
const normalizeOperation = (root, operation) => ({
  artifact: toToken(root, operation.artifact),
  declaredIn: toToken(root, operation.declaredIn),
  importChain: operation.importChain.map(item => toToken(root, item)),
  op: operation.op,
  set: operation.set,
});

/**
 * @param {string} root
 * @param {ExpandedPlan} plan
 */
export function normalizeExpanded (root, plan) {
  /** @type {Record<string, unknown>} */
  const files = {};
  for (const name of Object.keys(plan.files).sort()) {
    const file = plan.files[name];
    if (!file) continue;
    files[name] = {
      layers: file.layers.map(layer => toToken(root, layer.artifact)),
      operations: file.operations.map(operation => normalizeOperation(root, operation)),
      source: file.source ? toToken(root, file.source.artifact) : null,
    };
  }
  return {
    files,
    inputs: plan.inputs.map(input => ({ kind: input.kind, path: toToken(root, input.path) })),
    root: plan.root,
    status: 'resolved',
  };
}

/**
 * @param {string} root
 * @param {LookupResult} result
 */
function normalizeLookup (root, result) {
  const trace = result.trace.map(step => ({
    configSrc: step.configSrc,
    directory: toToken(root, step.directory),
    physical: step.physical,
    root: step.root,
  }));
  if (result.status === 'absent') return { status: 'absent', trace };
  if (result.status === 'native') {
    return { directory: toToken(root, result.directory), path: toToken(root, result.path), status: 'native', trace };
  }
  return {
    declaredIn: toToken(root, result.declaredIn),
    directory: toToken(root, result.directory),
    filename: result.filename,
    layers: result.plan.layers.map(layer => toToken(root, layer.artifact)),
    managedOutputs: result.managedOutputs.map(item => toToken(root, item)),
    operations: result.plan.operations.map(operation => normalizeOperation(root, operation)),
    source: result.plan.source ? toToken(root, result.plan.source.artifact) : null,
    status: 'resolved',
    trace,
  };
}

/**
 * @param {Manifest} manifest
 */
const normalizeManifest = (manifest) => ({
  'extends': manifest.extends,
  root: manifest.root,
  sources: { ...manifest.sources },
  version: manifest.version,
});

/**
 * Runs a single fixture case and returns the normalized actual result.
 *
 * @param {string} root Materialized fixture root
 * @param {Record<string, any>} request
 * @returns {Promise<Record<string, unknown>>}
 */
export async function runCase (root, request) {
  const readRoots = (request['readRoots'] ?? ['.']).map((/** @type {string} */ token) => fromToken(root, token));
  try {
    switch (request['kind']) {
      case 'parse':
        return { manifest: normalizeManifest(parseManifest(request['text'])), status: 'parsed' };
      case 'expand':
        return normalizeExpanded(root, await expandManifest({
          accessPolicy: { readRoots },
          limits: request['limits'],
          manifestPath: fromToken(root, request['manifest']),
        }));
      case 'lookup': {
        const managed = new Set((request['managedOutputs'] ?? []).map((/** @type {string} */ token) => fromToken(root, token)));
        return normalizeLookup(root, await resolveConfigSource({
          accessPolicy: { readRoots },
          boundary: fromToken(root, request['boundary']),
          candidates: request['candidates'],
          directory: fromToken(root, request['directory']),
          filename: request['filename'],
          isManagedOutput: (file) => managed.has(file),
          limits: request['limits'],
        }));
      }
      default:
        throw new Error(`Unknown request kind ${request['kind']}`);
    }
  } catch (err) {
    if (!isConfigSrcError(err)) throw err;
    return {
      error: {
        chain: err.chain.map(item => toToken(root, item)),
        code: err.code,
        ...(err.path !== undefined && { path: toToken(root, err.path) }),
      },
    };
  }
}

/**
 * Projects `actual` onto the keys present in `expected`, so fixtures can omit
 * non-normative detail (e.g. traces, chains) while still being exact where specified.
 *
 * @param {unknown} actual
 * @param {unknown} expected
 * @returns {unknown}
 */
export function project (actual, expected) {
  if (Array.isArray(expected) || expected === null || typeof expected !== 'object' || actual === null || typeof actual !== 'object' || Array.isArray(actual)) return actual;
  /** @type {Record<string, unknown>} */
  const result = {};
  for (const [key, value] of Object.entries(expected)) {
    result[key] = project(/** @type {Record<string, unknown>} */ (actual)[key], /** @type {Record<string, unknown>} */ value);
  }
  return result;
}
