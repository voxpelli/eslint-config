import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';

import { MANIFEST_FILENAME } from '../core/discovery.js';
import { ConfigSrcError, ioError, isConfigSrcError } from '../core/errors.js';
import { expandManifest } from '../core/expand.js';
import { toPortable } from '../core/paths.js';
import { adapterById, adapterForFilename, ADAPTERS } from './adapters/index.js';
import { readState } from './state.js';
import { readJournal } from './transaction.js';
import { canonicalJson, observe, sha256 } from './util.js';

/**
 * @import { ExpandedPlan, FilePlan } from '../core/index.js'
 * @import { Adapter } from './adapters/index.js'
 * @import { State, StateOutput } from './state.js'
 * @import { FileObservation } from './util.js'
 */

/**
 * @typedef {'create'|'update'|'unchanged'|'adopt'|'refresh'|'retire'|'retire-pending'|'forget'|'conflict'} Action
 */

/**
 * @typedef OutputEntry
 * @property {string} output Output basename in the project root
 * @property {Action} action
 * @property {string} [reason]
 * @property {string} [code] Error code for conflicts
 * @property {Adapter} adapter
 * @property {string} [filename] Mapped `.config-src` key
 * @property {FilePlan} [filePlan]
 * @property {string} [content] Expected bytes
 * @property {StateOutput} [record] Next state record (desired outputs only)
 * @property {FileObservation} observation Current destination
 */

/**
 * @typedef NotMaterialized
 * @property {string} filename
 * @property {'no-adapter'|'family-not-selected'} reason
 */

/**
 * @typedef ProjectPlan
 * @property {string} projectRoot Canonical project root
 * @property {ExpandedPlan|null} expanded null when there is no .config-src
 * @property {OutputEntry[]} entries
 * @property {NotMaterialized[]} notMaterialized
 * @property {State} state Current state
 * @property {boolean} stateExists
 * @property {boolean} journalPending
 */

/**
 * @typedef PlanOptions
 * @property {string} root Project root directory
 * @property {string[]} [allowRead] Extra trusted read roots (installed bindings)
 * @property {string[]} [families] Families to manage; default: every family with a built-in adapter
 * @property {boolean} [adopt] Plan explicit adoption of byte-identical unowned outputs
 * @property {boolean} [prune] Plan retirement of unchanged owned outputs no longer required
 */

/**
 * @param {string} projectRoot
 * @param {ExpandedPlan} expanded
 * @param {FilePlan} filePlan
 * @returns {Promise<{ path: string, sha256: string }[]>}
 */
async function inputDigests (projectRoot, expanded, filePlan) {
  /** @type {{ path: string, sha256: string }[]} */
  const inputs = [];
  for (const input of expanded.inputs) {
    if (input.kind !== 'manifest') continue;
    inputs.push({ path: toPortable(projectRoot, input.path), sha256: `sha256:${input.sha256}` });
  }
  if (filePlan.source) {
    let bytes;
    try {
      bytes = await readFile(filePlan.source.canonicalArtifact);
    } catch (err) {
      throw ioError(err, filePlan.source.artifact, 'hash artifact');
    }
    inputs.push({ path: toPortable(projectRoot, filePlan.source.artifact), sha256: sha256(bytes) });
  }
  return inputs;
}

/**
 * @param {StateOutput} a
 * @param {StateOutput} b
 * @returns {boolean}
 */
const sameRecord = (a, b) => canonicalJson(a) === canonicalJson(b);

/**
 * Computes the complete desired change set. Read-only: never writes.
 *
 * @param {PlanOptions} options
 * @returns {Promise<ProjectPlan>}
 */
export async function computeProjectPlan (options) {
  let projectRoot;
  try {
    projectRoot = await realpath(path.resolve(options.root));
  } catch (err) {
    throw ioError(err, options.root, 'resolve project root');
  }
  const families = options.families ?? ADAPTERS.map(adapter => adapter.family);
  for (const family of families) {
    if (!ADAPTERS.some(adapter => adapter.family === family)) {
      throw new ConfigSrcError('UNSUPPORTED_COMPOSITION', `No adapter for requested family "${family}"`);
    }
  }

  const journalPending = Boolean(await readJournal(projectRoot));
  const { exists: stateExists, state } = await readState(projectRoot);

  const manifestPath = path.join(projectRoot, MANIFEST_FILENAME);
  /** @type {ExpandedPlan|null} */
  let expanded = null;
  const manifestObservation = await observe(manifestPath);
  if (manifestObservation.kind === 'other') {
    throw new ConfigSrcError('INVALID_PATH', `${MANIFEST_FILENAME} is not a regular file`, { path: manifestPath });
  }
  if (manifestObservation.kind === 'file') {
    expanded = await expandManifest({
      accessPolicy: { readRoots: [projectRoot, ...(options.allowRead ?? []).map(dir => path.resolve(dir))] },
      manifestPath,
    });
  }

  /** @type {NotMaterialized[]} */
  const notMaterialized = [];
  /** @type {Map<Adapter, FilePlan[]>} */
  const claimed = new Map();
  for (const filePlan of Object.values(expanded?.files ?? {})) {
    const adapter = adapterForFilename(filePlan.filename);
    if (!adapter) {
      notMaterialized.push({ filename: filePlan.filename, reason: 'no-adapter' });
    } else if (!families.includes(adapter.family)) {
      notMaterialized.push({ filename: filePlan.filename, reason: 'family-not-selected' });
    } else {
      claimed.set(adapter, [...claimed.get(adapter) ?? [], filePlan]);
    }
  }

  /** @type {OutputEntry[]} */
  const entries = [];
  for (const [adapter, plans] of claimed) {
    const [filePlan, ...others] = plans;
    if (!filePlan) continue;
    if (others.length) {
      throw new ConfigSrcError('CONFIG_CONFLICT', `Several ${adapter.family} aliases are mapped: ${plans.map(plan => plan.filename).join(', ')}`, { path: manifestPath });
    }
    const destination = path.join(projectRoot, adapter.output);
    const observation = await observe(destination);
    const owned = state.outputs[adapter.output];

    /** @type {OutputEntry} */
    const entry = { action: 'unchanged', adapter, filename: filePlan.filename, filePlan, observation, output: adapter.output };
    entries.push(entry);

    // Unmanaged physical aliases of the same family would shadow or be shadowed: refuse.
    const collisions = [];
    for (const alias of adapter.aliases) {
      if (alias === adapter.output) continue;
      const aliasObservation = await observe(path.join(projectRoot, alias));
      if (aliasObservation.kind !== 'absent') collisions.push(alias);
    }
    if (collisions.length) {
      Object.assign(entry, { action: 'conflict', code: 'CONFIG_CONFLICT', reason: `existing ${collisions.join(', ')} would compete with the generated ${adapter.output}` });
      continue;
    }

    let content;
    try {
      content = adapter.render({ filePlan, outputDirectory: projectRoot });
    } catch (err) {
      if (!isConfigSrcError(err)) throw err;
      Object.assign(entry, { action: 'conflict', code: err.code, reason: err.message });
      continue;
    }
    const source = filePlan.source ? toPortable(projectRoot, filePlan.source.artifact) : '';
    /** @type {StateOutput} */
    const record = {
      adapter: adapter.id,
      adapterVersion: adapter.version,
      bytesHash: sha256(content),
      family: adapter.family,
      filename: filePlan.filename,
      inputs: await inputDigests(projectRoot, /** @type {ExpandedPlan} */ (expanded), filePlan),
      mode: 'materialized',
      planHash: sha256(canonicalJson({ adapter: adapter.id, adapterVersion: adapter.version, filename: filePlan.filename, layers: [], source })),
      source,
    };
    Object.assign(entry, { content, record });

    if (observation.kind === 'other') {
      Object.assign(entry, { action: 'conflict', code: 'UNMANAGED_OUTPUT', reason: `destination is a ${observation.description}` });
    } else if (observation.kind === 'absent') {
      Object.assign(entry, { action: 'create', reason: owned ? 'owned output is missing' : 'new output' });
    } else if (!owned) {
      if (observation.hash === record.bytesHash && options.adopt) {
        Object.assign(entry, { action: 'adopt', reason: 'byte-identical to the expected output; explicit adoption requested' });
      } else {
        Object.assign(entry, {
          action: 'conflict',
          code: 'UNMANAGED_OUTPUT',
          reason: observation.hash === record.bytesHash
            ? 'file exists without ownership record (byte-identical: use --adopt to take ownership explicitly)'
            : 'file exists without ownership record; it is never overwritten',
        });
      }
    } else if (observation.hash !== owned.bytesHash) {
      if (observation.hash === record.bytesHash) {
        Object.assign(entry, { action: 'refresh', reason: 'owned output already has the expected bytes; state is refreshed' });
      } else {
        Object.assign(entry, { action: 'conflict', code: 'DIRTY_OUTPUT', reason: 'owned output was edited since it was generated' });
      }
    } else if (observation.hash !== record.bytesHash) {
      Object.assign(entry, { action: 'update', reason: 'plan changed' });
    } else if (!sameRecord(owned, record)) {
      Object.assign(entry, { action: 'refresh', reason: 'inputs or provenance changed; output bytes are unchanged' });
    }
  }

  // Owned outputs that are no longer desired.
  for (const [name, owned] of Object.entries(state.outputs)) {
    if (entries.some(entry => entry.output === name)) continue;
    const adapter = adapterById(owned.adapter);
    if (!adapter) continue;
    const observation = await observe(path.join(projectRoot, name));
    /** @type {OutputEntry} */
    const entry = { action: 'retire-pending', adapter, observation, output: name, reason: 'no longer required by the plan' };
    if (observation.kind === 'absent') {
      Object.assign(entry, { action: 'forget', reason: 'owned output no longer required and already absent' });
    } else if (observation.kind !== 'file' || observation.hash !== owned.bytesHash) {
      Object.assign(entry, { action: 'conflict', code: 'DIRTY_OUTPUT', reason: 'no longer required, but edited since generation; it is kept' });
    } else if (options.prune) {
      Object.assign(entry, { action: 'retire', reason: 'unchanged owned output no longer required' });
    }
    entries.push(entry);
  }

  return { entries, expanded, journalPending, notMaterialized, projectRoot, state, stateExists };
}

/**
 * @param {ProjectPlan} plan
 * @returns {State}
 */
export function nextStateFor (plan) {
  /** @type {State} */
  const next = { outputs: {}, version: 1 };
  for (const entry of plan.entries) {
    const previous = plan.state.outputs[entry.output];
    switch (entry.action) {
      case 'create':
      case 'update':
      case 'adopt':
      case 'refresh':
      case 'unchanged':
        if (entry.record) next.outputs[entry.output] = entry.record;
        break;
      case 'retire-pending':
      case 'conflict':
        if (previous) next.outputs[entry.output] = previous;
        break;
      default:
        // retire, forget: dropped
    }
  }
  return next;
}
