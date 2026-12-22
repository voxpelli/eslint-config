import { createHash } from 'node:crypto';
import { open, stat } from 'node:fs/promises';
import path from 'node:path';

import { ConfigSrcError, ioError, isConfigSrcError } from './errors.js';
import { decodeManifest, parseManifest, sortedKeys } from './parse.js';
import { canonicalize, resolveAccessPolicy, resolveReference } from './paths.js';

/**
 * @import { AccessPolicy, ResolvedAccessPolicy } from './paths.js'
 * @import { Manifest } from './parse.js'
 */

/**
 * Implementation settings, not specification semantics (handover §4).
 *
 * @typedef Limits
 * @property {number} maxDepth Maximum active import depth, root manifest included
 * @property {number} maxContributions Maximum expanded operations
 * @property {number} maxManifestBytes Maximum size of a single manifest
 * @property {number} maxTotalBytes Maximum bytes read across all manifests of one expansion
 */

/** @type {Readonly<Limits>} */
export const DEFAULT_LIMITS = Object.freeze({
  maxContributions: 10_000,
  maxDepth: 64,
  maxManifestBytes: 1024 * 1024,
  maxTotalBytes: 16 * 1024 * 1024,
});

/**
 * @typedef Operation
 * @property {'REPLACE'} op
 * @property {string} filename
 * @property {string} artifact Absolute logical path of the native artifact
 * @property {string} canonicalArtifact Canonical path, for audit and trust only
 * @property {string} declaredIn Absolute logical path of the declaring manifest
 * @property {string|null} set Named set that contributed the operation (always null before C2)
 * @property {string[]} importChain Logical manifest paths, root first, declaring manifest last
 */

/**
 * @typedef FilePlan
 * @property {string} filename
 * @property {Operation|null} source The operation currently providing the primary source
 * @property {Operation[]} layers Always empty before C2
 * @property {Operation[]} operations Every operation for this filename in order, replaced ones included
 */

/**
 * @typedef InputRecord
 * @property {'manifest'|'artifact'} kind
 * @property {string} path Absolute logical path
 * @property {string} canonicalPath
 * @property {string} [sha256] Present for manifests (their bytes are read anyway)
 */

/**
 * @typedef ExpandedPlan
 * @property {string} manifestPath Absolute logical path of the root manifest
 * @property {boolean} root The root manifest's `root` flag
 * @property {Operation[]} operations The complete ordered operation stream
 * @property {Record<string, FilePlan>} files Folded per-filename plans
 * @property {InputRecord[]} inputs Every manifest and artifact consulted, in first-use order
 */

/**
 * @typedef ExpandOptions
 * @property {string} manifestPath Absolute path of the manifest to expand
 * @property {AccessPolicy} accessPolicy
 * @property {Partial<Limits>} [limits]
 */

/**
 * @typedef ExpansionState
 * @property {ResolvedAccessPolicy} policy
 * @property {Limits} limits
 * @property {string[]} activeStack Canonical identities of manifests being expanded
 * @property {Operation[]} operations
 * @property {Map<string, InputRecord>} inputs
 * @property {number} bytesRead
 * @property {boolean} rootFlag The root manifest's `root` value
 */

/**
 * @param {string} logicalPath
 * @param {string} canonicalPath
 * @param {ExpansionState} state
 * @param {string[]} chain
 * @returns {Promise<{ manifest: Manifest, sha256: string }>}
 */
async function readManifest (logicalPath, canonicalPath, state, chain) {
  let handle;
  try {
    const info = await stat(canonicalPath);
    if (!info.isFile()) {
      throw new ConfigSrcError('MISSING_REFERENCE', 'Referenced manifest is not a regular file', { chain, path: logicalPath });
    }
    if (info.size > state.limits.maxManifestBytes) {
      throw new ConfigSrcError('LIMIT_EXCEEDED', `Manifest exceeds ${state.limits.maxManifestBytes} bytes`, { chain, path: logicalPath });
    }
    if (state.bytesRead + info.size > state.limits.maxTotalBytes) {
      throw new ConfigSrcError('LIMIT_EXCEEDED', `Total manifest bytes exceed ${state.limits.maxTotalBytes}`, { chain, path: logicalPath });
    }
    // Read at most one byte more than allowed so a file that grows after stat() is still bounded.
    handle = await open(canonicalPath, 'r');
    const buffer = Buffer.alloc(state.limits.maxManifestBytes + 1);
    let length = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
      if (length > state.limits.maxManifestBytes) {
        throw new ConfigSrcError('LIMIT_EXCEEDED', `Manifest exceeds ${state.limits.maxManifestBytes} bytes`, { chain, path: logicalPath });
      }
    }
    state.bytesRead += length;
    const bytes = buffer.subarray(0, length);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    return { manifest: parseManifest(decodeManifest(bytes)), sha256 };
  } catch (err) {
    if (isConfigSrcError(err)) {
      err.path ??= logicalPath;
      if (!err.chain.length) err.chain = chain;
      throw err;
    }
    throw ioError(err, logicalPath, 'read manifest');
  } finally {
    await handle?.close();
  }
}

/**
 * @param {string} logicalPath
 * @param {string[]} chain
 * @param {ExpansionState} state
 * @returns {Promise<void>}
 */
async function expand (logicalPath, chain, state) {
  if (chain.length > state.limits.maxDepth) {
    throw new ConfigSrcError('LIMIT_EXCEEDED', `Import depth exceeds ${state.limits.maxDepth}`, { chain, path: logicalPath });
  }

  const canonicalPath = await canonicalize(logicalPath, state.policy, { chain: chain.slice(0, -1), what: 'manifest' });

  if (state.activeStack.includes(canonicalPath)) {
    throw new ConfigSrcError('CYCLE', 'Import cycle detected', { chain, path: logicalPath });
  }

  const { manifest, sha256 } = await readManifest(logicalPath, canonicalPath, state, chain);
  if (!state.inputs.has(logicalPath)) {
    state.inputs.set(logicalPath, { canonicalPath, kind: 'manifest', path: logicalPath, sha256 });
  }

  if (chain.length === 1) state.rootFlag = manifest.root;

  state.activeStack.push(canonicalPath);
  try {
    // emitBlock(manifest, set = null). Named sets are C2.
    for (const edge of manifest.extends) {
      const target = resolveReference(logicalPath, edge.source);
      await expand(target, [...chain, target], state);
    }
    for (const filename of sortedKeys(Object.keys(manifest.sources))) {
      const reference = /** @type {string} */ (manifest.sources[filename]);
      if (state.operations.length >= state.limits.maxContributions) {
        throw new ConfigSrcError('LIMIT_EXCEEDED', `Expanded contributions exceed ${state.limits.maxContributions}`, { chain, path: logicalPath });
      }
      const artifact = resolveReference(logicalPath, reference);
      const canonicalArtifact = await canonicalize(artifact, state.policy, { chain, what: `artifact for "${filename}"` });
      let info;
      try {
        info = await stat(canonicalArtifact);
      } catch (err) {
        throw ioError(err, artifact, 'stat artifact');
      }
      if (!info.isFile()) {
        throw new ConfigSrcError('MISSING_REFERENCE', `Artifact for "${filename}" is not a regular file`, { chain, path: artifact });
      }
      if (!state.inputs.has(artifact)) {
        state.inputs.set(artifact, { canonicalPath: canonicalArtifact, kind: 'artifact', path: artifact });
      }
      state.operations.push({
        artifact,
        canonicalArtifact,
        declaredIn: logicalPath,
        filename,
        importChain: chain,
        op: 'REPLACE',
        set: null,
      });
    }
  } finally {
    state.activeStack.pop();
  }
}

/**
 * Folds the ordered operation stream into per-filename plans. A REPLACE resets
 * both the source and accumulated layers; replaced operations stay in the trace.
 *
 * @param {Operation[]} operations
 * @returns {Record<string, FilePlan>}
 */
export function fold (operations) {
  /** @type {Record<string, FilePlan>} */
  const files = Object.create(null);
  for (const operation of operations) {
    const plan = files[operation.filename] ??= { filename: operation.filename, layers: [], operations: [], source: null };
    plan.operations.push(operation);
    plan.source = operation;
    plan.layers = [];
  }
  return files;
}

/**
 * Expands a manifest into an ordered, inspectable plan. Read-only: performs no
 * writes, no network access and never executes referenced artifacts.
 *
 * @param {ExpandOptions} options
 * @returns {Promise<ExpandedPlan>}
 */
export async function expandManifest ({ accessPolicy, limits, manifestPath }) {
  if (!path.isAbsolute(manifestPath)) {
    throw new ConfigSrcError('INVALID_PATH', 'manifestPath must be absolute', { path: manifestPath });
  }
  /** @type {ExpansionState} */
  const state = {
    activeStack: [],
    bytesRead: 0,
    inputs: new Map(),
    limits: { ...DEFAULT_LIMITS, ...limits },
    operations: [],
    policy: await resolveAccessPolicy(accessPolicy),
    rootFlag: false,
  };

  const logicalPath = path.resolve(manifestPath);
  await expand(logicalPath, [logicalPath], state);

  return {
    files: fold(state.operations),
    inputs: state.inputs.values().toArray(),
    manifestPath: logicalPath,
    operations: state.operations,
    root: state.rootFlag,
  };
}
