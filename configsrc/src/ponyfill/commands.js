import { realpath } from 'node:fs/promises';
import path from 'node:path';

import { MANIFEST_FILENAME, resolveConfigSource } from '../core/discovery.js';
import { ConfigSrcError, ioError } from '../core/errors.js';
/** @import { ConfigSrcErrorCode } from '../core/errors.js' */
import { expandManifest } from '../core/expand.js';
import { toPortable } from '../core/paths.js';
import { adapterForFilename, ADAPTERS } from './adapters/index.js';
import { computeProjectPlan, nextStateFor } from './plan.js';
import { readState, serializeState, validateState } from './state.js';
import { observe } from './util.js';
import {
  acquireLock, readJournal, recover, runTransaction,
} from './transaction.js';

/**
 * @import { ExpandedPlan, Operation } from '../core/index.js'
 * @import { PlanOptions, ProjectPlan, OutputEntry } from './plan.js'
 * @import { State } from './state.js'
 * @import { TransactionHooks } from './transaction.js'
 */

/** Exit codes (handover §6, finalized by CLI tests; see ADR-0007). */
export const EXIT = Object.freeze({ DRIFT: 1, ERROR: 2, OK: 0 });

const ALLOWED_OUTPUTS = new Set(ADAPTERS.map(adapter => adapter.output));

/**
 * Conflicts are exit 1 (nothing destructive happened); an unsupported required plan is exit 2.
 *
 * @param {ProjectPlan} plan
 * @returns {number}
 */
function exitForPlan (plan) {
  const conflicts = plan.entries.filter(entry => entry.action === 'conflict');
  if (conflicts.some(entry => entry.code === 'UNSUPPORTED_COMPOSITION')) return EXIT.ERROR;
  return conflicts.length ? EXIT.DRIFT : EXIT.OK;
}

/**
 * @param {string} root
 * @returns {Promise<string>}
 */
async function canonicalRoot (root) {
  try {
    return await realpath(path.resolve(root));
  } catch (err) {
    throw ioError(err, root, 'resolve project root');
  }
}

/**
 * @param {string} projectRoot
 * @param {Operation} operation
 */
const portableOperation = (projectRoot, operation) => ({
  artifact: toPortable(projectRoot, operation.artifact),
  declaredIn: toPortable(projectRoot, operation.declaredIn),
  importChain: operation.importChain.map(item => toPortable(projectRoot, item)),
  op: operation.op,
  set: operation.set,
});

/**
 * Portable (project-relative) serialization of an expanded plan.
 *
 * @param {string} projectRoot
 * @param {ExpandedPlan} expanded
 */
export function serializeExpanded (projectRoot, expanded) {
  /** @type {Record<string, unknown>} */
  const files = {};
  for (const name of Object.keys(expanded.files).sort()) {
    const file = expanded.files[name];
    if (!file) continue;
    files[name] = {
      layers: file.layers.map(layer => toPortable(projectRoot, layer.artifact)),
      operations: file.operations.map(operation => portableOperation(projectRoot, operation)),
      source: file.source ? toPortable(projectRoot, file.source.artifact) : null,
    };
  }
  return {
    files,
    inputs: expanded.inputs.map(input => ({ kind: input.kind, path: toPortable(projectRoot, input.path) })),
    manifest: toPortable(projectRoot, expanded.manifestPath),
    root: expanded.root,
  };
}

/**
 * @param {OutputEntry} entry
 */
export const serializeEntry = (entry) => ({
  action: entry.action,
  adapter: entry.adapter.id,
  family: entry.adapter.family,
  output: entry.output,
  ...(entry.filename && { filename: entry.filename }),
  ...(entry.record && { source: entry.record.source }),
  ...(entry.code && { code: entry.code }),
  ...(entry.reason && { reason: entry.reason }),
});

/**
 * @param {ProjectPlan} plan
 */
export const serializePlan = (plan) => ({
  journalPending: plan.journalPending,
  notMaterialized: plan.notMaterialized,
  outputs: plan.entries.map(entry => serializeEntry(entry)),
});

/**
 * `configsrc resolve`: read-only expansion of the project's root manifest.
 *
 * @param {{ root: string, allowRead?: string[] }} options
 */
export async function resolveCommand ({ allowRead = [], root }) {
  const projectRoot = await canonicalRoot(root);
  const manifestPath = path.join(projectRoot, MANIFEST_FILENAME);
  if ((await observe(manifestPath)).kind === 'absent') {
    return { exitCode: EXIT.OK, result: { files: {}, manifest: null, status: 'absent' } };
  }
  const expanded = await expandManifest({ accessPolicy: { readRoots: [projectRoot, ...allowRead.map(dir => path.resolve(dir))] }, manifestPath });
  return { exitCode: EXIT.OK, result: { status: 'resolved', ...serializeExpanded(projectRoot, expanded) } };
}

/**
 * Whether `file` is a verified managed stub: recorded in state with matching bytes.
 *
 * @param {string} projectRoot
 * @param {State} state
 * @returns {(file: string) => Promise<boolean>}
 */
const managedOutputPredicate = (projectRoot, state) => async (file) => {
  if (path.dirname(file) !== projectRoot) return false;
  const record = state.outputs[path.basename(file)];
  if (!record) return false;
  const observation = await observe(file);
  return observation.kind === 'file' && observation.hash === record.bytesHash;
};

/**
 * `configsrc explain <filename>`: discovery from `from` (default: the root), the
 * operation trace including replaced contributions, and the materialization status.
 *
 * @param {{ root: string, filename: string, from?: string, allowRead?: string[] }} options
 */
export async function explainCommand ({ allowRead = [], filename, from, root }) {
  const projectRoot = await canonicalRoot(root);
  const { state } = await readState(projectRoot);
  const adapter = adapterForFilename(filename);
  const directory = from ? await canonicalRoot(from) : projectRoot;
  const lookup = await resolveConfigSource({
    accessPolicy: { readRoots: [projectRoot, ...allowRead.map(dir => path.resolve(dir))] },
    boundary: projectRoot,
    candidates: adapter ? [...adapter.aliases] : [filename],
    directory,
    filename,
    isManagedOutput: managedOutputPredicate(projectRoot, state),
  });

  /** @type {Record<string, unknown>} */
  const result = {
    filename,
    lookup: lookup.trace.map(step => ({ ...step, directory: toPortable(projectRoot, step.directory) })),
    status: lookup.status,
  };
  if (lookup.status === 'native') {
    result['native'] = toPortable(projectRoot, lookup.path);
  } else if (lookup.status === 'resolved') {
    Object.assign(result, {
      declaredIn: toPortable(projectRoot, lookup.declaredIn),
      managedOutputs: lookup.managedOutputs.map(item => toPortable(projectRoot, item)),
      mappedAs: lookup.filename,
      operations: lookup.plan.operations.map(operation => ({
        ...portableOperation(projectRoot, operation),
        active: operation === lookup.plan.source,
      })),
      source: lookup.plan.source ? toPortable(projectRoot, lookup.plan.source.artifact) : null,
    });
  }
  if (adapter) {
    const plan = await computeProjectPlan({ allowRead, root: projectRoot });
    const entry = plan.entries.find(item => item.adapter === adapter);
    result['materialization'] = {
      adapter: `${adapter.id}@${adapter.version}`,
      family: adapter.family,
      mode: 'materialized',
      output: adapter.output,
      ...(entry ? { action: entry.action, ...(entry.reason && { reason: entry.reason }), ...(entry.code && { code: entry.code }) } : { action: 'none' }),
    };
  } else {
    result['materialization'] = { reason: 'no built-in adapter for this filename; it is not materialized', status: 'unsupported' };
  }
  return { exitCode: EXIT.OK, result };
}

/**
 * `configsrc plan`: read-only preview of the complete change set.
 *
 * @param {PlanOptions} options
 */
export async function planCommand (options) {
  const plan = await computeProjectPlan(options);
  return { exitCode: exitForPlan(plan), plan, result: serializePlan(plan) };
}

/**
 * `configsrc check`: read-only verification. Nonzero for anything but a converged project.
 *
 * @param {PlanOptions} options
 */
export async function checkCommand (options) {
  const plan = await computeProjectPlan({ ...options, adopt: false, prune: false });
  /** @type {CheckFinding[]} */
  const findings = [];
  if (plan.journalPending) {
    findings.push({ action: 'recover', code: 'RECOVERY_REQUIRED', output: '.config-src.txn', reason: 'an interrupted sync must be recovered (run configsrc sync)' });
  }
  for (const entry of plan.entries) {
    if (entry.action === 'unchanged') continue;
    const code = entry.action === 'conflict' ? /** @type {ConfigSrcErrorCode} */ (entry.code ?? 'CONFIG_CONFLICT') : 'STALE_PLAN';
    findings.push({ action: entry.action, code, output: entry.output, reason: entry.reason ?? '' });
  }
  // Ordered by output, then code, in UTF-8 byte order (the order manifest keys use).
  findings.sort((a, b) => byteOrder(a.output, b.output) || byteOrder(a.code, b.code));
  const unsupported = findings.some(finding => finding.code === 'UNSUPPORTED_COMPOSITION');
  const status = unsupported ? 'error' : (findings.length ? 'drift' : 'ok');
  return {
    exitCode: EXIT_FOR_STATUS[status],
    result: { contract: CHECK_CONTRACT, findings, notMaterialized: plan.notMaterialized, status },
  };
}

/**
 * The `check --json` contract (ADR 0017, docs/check-json.md). Bump the number on any change
 * that removes or retypes a field; adding an optional field keeps it.
 */
export const CHECK_CONTRACT = 'configsrc-check/1';

/**
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
const byteOrder = (a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));

const EXIT_FOR_STATUS = /** @type {const} */ ({ drift: EXIT.DRIFT, error: EXIT.ERROR, ok: EXIT.OK });

/**
 * @typedef CheckFinding
 * @property {string} action what sync would do (create, update, refresh, forget, retire-pending,
 *   conflict) or `recover`
 * @property {ConfigSrcErrorCode} code
 * @property {string} output the output path, relative to the project root
 * @property {string} reason human-readable; not part of the stable contract
 */

/**
 * The `check --json` envelope for an error that stopped the check: paths relative to the root.
 *
 * @param {string} root the project root as given
 * @param {import('../core/errors.js').ConfigSrcError} err
 * @returns {Promise<Record<string, unknown>>}
 */
export async function checkErrorResult (root, err) {
  let base = path.resolve(root);
  try {
    base = await canonicalRoot(root);
  } catch {}
  const { chain, path: errorPath, ...rest } = err.toJSON();
  return {
    contract: CHECK_CONTRACT,
    error: {
      ...rest,
      ...(errorPath !== undefined && { path: toPortable(base, errorPath) }),
      ...(chain && { chain: chain.map(item => toPortable(base, item)) }),
    },
    status: 'error',
  };
}

/**
 * @param {string} projectRoot
 */
async function recoverJournal (projectRoot) {
  const journal = await readJournal(projectRoot);
  if (journal?.nextState) validateState(journal.nextState, '.config-src.txn/journal.json');
  return recover(projectRoot, ALLOWED_OUTPUTS);
}

/**
 * `configsrc sync`: preflight everything, refuse on any conflict, then commit
 * through the journaled transaction. Unchanged files keep their bytes and mtime.
 *
 * @param {PlanOptions & { dryRun?: boolean, hooks?: TransactionHooks }} options
 */
export async function syncCommand (options) {
  if (options.dryRun) return planCommand(options);
  const projectRoot = await canonicalRoot(options.root);
  const release = await acquireLock(projectRoot);
  try {
    const recovered = await recoverJournal(projectRoot);
    const plan = await computeProjectPlan({ ...options, root: projectRoot });
    const conflicts = plan.entries.filter(entry => entry.action === 'conflict');
    if (conflicts.length) {
      return { exitCode: exitForPlan(plan), plan, result: { ...serializePlan(plan), recovered, status: 'conflict', written: [] } };
    }

    /** @type {{ kind: 'write'|'delete', name: string, before: string|null, content?: string }[]} */
    const operations = [];
    for (const entry of plan.entries) {
      const before = entry.observation.kind === 'file' ? entry.observation.hash : null;
      if ((entry.action === 'create' || entry.action === 'update') && entry.content !== undefined) {
        operations.push({ before, content: entry.content, kind: 'write', name: entry.output });
      } else if (entry.action === 'retire') {
        operations.push({ before, kind: 'delete', name: entry.output });
      }
    }

    const next = nextStateFor(plan);
    const hasOutputs = Object.keys(next.outputs).length > 0;
    const { bytes: currentStateBytes } = await readState(projectRoot);
    const stateChanged = hasOutputs
      ? currentStateBytes?.toString('utf8') !== serializeState(next)
      : plan.stateExists;

    if (operations.length || stateChanged) {
      await runTransaction({ hooks: options.hooks ?? {}, nextState: hasOutputs ? next : null, operations, projectRoot });
    }
    return {
      exitCode: EXIT.OK,
      plan,
      result: { ...serializePlan(plan), recovered, stateWritten: stateChanged, status: 'synced', written: operations.map(operation => `${operation.kind} ${operation.name}`) },
    };
  } finally {
    await release();
  }
}

/**
 * `configsrc clean`: delete explicitly selected, unchanged, owned outputs only.
 *
 * @param {{ root: string, outputs?: string[], all?: boolean, hooks?: TransactionHooks }} options
 */
export async function cleanCommand ({ all = false, hooks = {}, outputs = [], root }) {
  if (!all && outputs.length === 0) {
    throw new ConfigSrcError('INVALID_SELECTION', 'clean requires explicit output names or --all');
  }
  const projectRoot = await canonicalRoot(root);
  const release = await acquireLock(projectRoot);
  try {
    const recovered = await recoverJournal(projectRoot);
    const { exists, state } = await readState(projectRoot);
    const selected = all ? Object.keys(state.outputs) : outputs;
    /** @type {{ output: string, action: string, reason?: string }[]} */
    const report = [];
    /** @type {{ kind: 'delete', name: string, before: string }[]} */
    const operations = [];
    /** @type {State} */
    const next = { outputs: { ...state.outputs }, version: 1 };
    for (const name of selected) {
      const record = state.outputs[name];
      if (!record) {
        report.push({ action: 'kept', output: name, reason: 'not owned by configsrc' });
        continue;
      }
      const observation = await observe(path.join(projectRoot, name));
      if (observation.kind === 'absent') {
        delete next.outputs[name];
        report.push({ action: 'forgotten', output: name, reason: 'already absent' });
      } else if (observation.kind !== 'file' || observation.hash !== record.bytesHash) {
        report.push({ action: 'kept', output: name, reason: 'edited since generation (DIRTY_OUTPUT)' });
      } else {
        delete next.outputs[name];
        operations.push({ before: observation.hash, kind: 'delete', name });
        report.push({ action: 'removed', output: name });
      }
    }
    const hasOutputs = Object.keys(next.outputs).length > 0;
    if (operations.length || (exists && Object.keys(next.outputs).length !== Object.keys(state.outputs).length)) {
      await runTransaction({ hooks, nextState: hasOutputs ? next : null, operations, projectRoot });
    }
    const kept = report.some(item => item.action === 'kept');
    return { exitCode: kept ? EXIT.DRIFT : EXIT.OK, result: { outputs: report, recovered, status: kept ? 'partial' : 'cleaned' } };
  } finally {
    await release();
  }
}
