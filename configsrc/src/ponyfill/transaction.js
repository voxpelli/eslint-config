import os from 'node:os';
import path from 'node:path';
import {
  constants, copyFile, link, lstat, mkdir, open, readFile, rename, rm, rmdir, unlink, writeFile,
} from 'node:fs/promises';

import { ConfigSrcError, ioError } from '../core/errors.js';
import { serializeState, STATE_FILENAME } from './state.js';
import {
  canonicalJson, errnoCode, hashOf, observe, sha256, syncDirectory, writeFileAtomic,
} from './util.js';

/**
 * @import { State } from './state.js'
 */

export const LOCK_DIRNAME = '.config-src.lock';
export const TXN_DIRNAME = '.config-src.txn';
const JOURNAL = 'journal.json';
const JOURNAL_VERSION = 1;

/**
 * @typedef FileOperation
 * @property {'write'|'delete'} kind
 * @property {string} name Output basename within the project root
 * @property {string|null} before Expected hash before mutation (null = absent)
 * @property {string|null} after Hash after mutation (null = absent)
 * @property {string|null} staged Staged file name inside the transaction directory
 */

/**
 * @typedef Journal
 * @property {1} version
 * @property {FileOperation[]} operations
 * @property {State|null} nextState null removes the state file
 */

/**
 * Test seam: lets tests simulate a crash (process.exit) after each state transition.
 *
 * @typedef TransactionHooks
 * @property {() => void} [afterStage]
 * @property {() => void} [afterJournal]
 * @property {(index: number) => void} [afterOperation]
 * @property {() => void} [afterState]
 */

/**
 * @param {string} dir
 * @param {string} what
 * @returns {Promise<boolean>} whether it exists as a real directory
 */
async function realDirectory (dir, what) {
  try {
    const info = await lstat(dir);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new ConfigSrcError('INVALID_STATE', `${what} exists but is not a real directory`, { path: dir });
    }
    return true;
  } catch (err) {
    if (errnoCode(err) === 'ENOENT') return false;
    throw ioError(err, dir, `inspect ${what}`);
  }
}

/**
 * Acquires the project-scoped lock. Never steals an existing lock (ADR-0006): a stale
 * lock must be removed by a person after confirming no sync is running.
 *
 * @param {string} projectRoot
 * @returns {Promise<() => Promise<void>>} release function
 */
export async function acquireLock (projectRoot) {
  const lockDir = path.join(projectRoot, LOCK_DIRNAME);
  try {
    await mkdir(lockDir);
  } catch (err) {
    if (errnoCode(err) !== 'EEXIST') throw ioError(err, lockDir, 'create lock');
    let owner = 'unknown owner';
    try {
      owner = (await readFile(path.join(lockDir, 'owner.json'), 'utf8')).trim();
    } catch {}
    throw new ConfigSrcError('IO_ERROR', `Another configsrc process holds the project lock (${owner})`, {
      path: lockDir,
      remediation: `If no configsrc process is running, remove ${LOCK_DIRNAME} and retry; an interrupted sync is then recovered from its journal.`,
    });
  }
  await writeFile(path.join(lockDir, 'owner.json'), JSON.stringify({ hostname: os.hostname(), pid: process.pid }), { flag: 'wx' });
  return async () => {
    await unlink(path.join(lockDir, 'owner.json')).catch(() => {});
    await rmdir(lockDir).catch(() => {});
  };
}

/**
 * @param {string} projectRoot
 * @returns {Promise<Journal|undefined>}
 */
export async function readJournal (projectRoot) {
  const txnDir = path.join(projectRoot, TXN_DIRNAME);
  if (!await realDirectory(txnDir, 'transaction directory')) return;
  const observation = await observe(path.join(txnDir, JOURNAL));
  if (observation.kind === 'absent') return;
  if (observation.kind === 'other') {
    throw new ConfigSrcError('RECOVERY_REQUIRED', 'Journal is not a regular file', { path: path.join(txnDir, JOURNAL) });
  }
  try {
    const journal = JSON.parse(observation.bytes.toString('utf8'));
    if (journal.version !== JOURNAL_VERSION || !Array.isArray(journal.operations)) throw new Error('bad journal');
    return journal;
  } catch (err) {
    throw new ConfigSrcError('RECOVERY_REQUIRED', 'Journal is unreadable', { cause: err, path: path.join(txnDir, JOURNAL) });
  }
}

/**
 * Validates operation names so a tampered journal cannot direct writes elsewhere.
 *
 * @param {Journal} journal
 * @param {ReadonlySet<string>} allowedNames
 */
function assertJournalNames (journal, allowedNames) {
  for (const operation of journal.operations) {
    if (!allowedNames.has(operation.name) || (operation.staged !== null && !/^\d+\.staged$/.test(operation.staged))) {
      throw new ConfigSrcError('RECOVERY_REQUIRED', `Journal references a non-allowlisted destination "${operation.name}"`);
    }
  }
}

/**
 * Applies journaled operations with compare-before-mutate. Idempotent: an operation
 * whose destination already has its "after" hash is skipped. A third, unexpected value
 * stops with RECOVERY_REQUIRED and leaves the journal as evidence.
 *
 * @param {string} projectRoot
 * @param {Journal} journal
 * @param {TransactionHooks} hooks
 */
async function applyOperations (projectRoot, journal, hooks) {
  const txnDir = path.join(projectRoot, TXN_DIRNAME);
  for (const [index, operation] of journal.operations.entries()) {
    const destination = path.join(projectRoot, operation.name);
    const current = await observe(destination);
    if (current.kind === 'other') {
      throw new ConfigSrcError('RECOVERY_REQUIRED', `Destination became a ${current.description}`, { path: destination });
    }
    const observed = hashOf(current);
    if (observed === operation.after) continue;
    if (observed !== operation.before) {
      throw new ConfigSrcError('RECOVERY_REQUIRED', 'Destination changed concurrently (neither its expected old nor new content)', {
        path: destination,
        remediation: `Inspect ${operation.name}, resolve it manually, then remove ${TXN_DIRNAME}.`,
      });
    }

    if (operation.kind === 'delete') {
      await unlink(destination);
    } else {
      const staged = path.join(txnDir, operation.staged ?? '');
      const stagedObservation = await observe(staged);
      if (hashOf(stagedObservation) !== operation.after) {
        throw new ConfigSrcError('RECOVERY_REQUIRED', 'Staged content is missing or corrupt', { path: staged });
      }
      if (operation.before === null) {
        // Exclusive create: never clobbers a file that appeared concurrently.
        try {
          await link(staged, destination);
        } catch (err) {
          const code = errnoCode(err);
          if (code === 'EEXIST') {
            throw new ConfigSrcError('RECOVERY_REQUIRED', 'Destination appeared concurrently', { path: destination });
          }
          if (code !== 'EPERM' && code !== 'ENOTSUP' && code !== 'EXDEV' && code !== 'ENOSYS') throw ioError(err, destination, 'create file');
          await copyFile(staged, destination, constants.COPYFILE_EXCL);
        }
      } else {
        await rename(staged, destination);
      }
    }
    await syncDirectory(projectRoot);
    hooks.afterOperation?.(index);
  }
}

/**
 * @param {string} projectRoot
 * @param {Journal} journal
 * @param {TransactionHooks} hooks
 */
async function finish (projectRoot, journal, hooks) {
  await applyOperations(projectRoot, journal, hooks);
  const stateFile = path.join(projectRoot, STATE_FILENAME);
  if (journal.nextState) {
    await writeFileAtomic(stateFile, serializeState(journal.nextState));
  } else {
    const current = await observe(stateFile);
    if (current.kind === 'file') await unlink(stateFile);
  }
  hooks.afterState?.();
  await rm(path.join(projectRoot, TXN_DIRNAME), { force: true, recursive: true });
  await syncDirectory(projectRoot);
}

/**
 * Executes file operations with staging, a durable journal, per-file atomic
 * replacement and a final atomic state write. Multi-file updates are NOT atomic
 * as a whole; the journal makes interruption recoverable (roll-forward).
 *
 * @param {object} options
 * @param {string} options.projectRoot Canonical project root (caller holds the lock)
 * @param {{ kind: 'write'|'delete', name: string, before: string|null, content?: string }[]} options.operations
 * @param {State|null} options.nextState
 * @param {TransactionHooks} [options.hooks]
 * @returns {Promise<void>}
 */
export async function runTransaction ({ hooks = {}, nextState, operations, projectRoot }) {
  const txnDir = path.join(projectRoot, TXN_DIRNAME);
  if (await realDirectory(txnDir, 'transaction directory')) {
    if (await readJournal(projectRoot)) {
      throw new ConfigSrcError('RECOVERY_REQUIRED', 'An interrupted transaction must be recovered first', { path: txnDir });
    }
    // Leftover from a crash before the journal was committed: nothing was mutated.
    await rm(txnDir, { force: true, recursive: true });
  }
  await mkdir(txnDir);

  /** @type {FileOperation[]} */
  const journaled = [];
  for (const [index, operation] of operations.entries()) {
    if (operation.kind === 'write') {
      const content = operation.content ?? '';
      const staged = `${index}.staged`;
      const handle = await open(path.join(txnDir, staged), 'wx');
      try {
        await handle.writeFile(content);
        await handle.sync();
      } finally {
        await handle.close();
      }
      journaled.push({ after: sha256(content), before: operation.before, kind: 'write', name: operation.name, staged });
    } else {
      journaled.push({ after: null, before: operation.before, kind: 'delete', name: operation.name, staged: null });
    }
  }
  hooks.afterStage?.();

  /** @type {Journal} */
  const journal = { nextState, operations: journaled, version: JOURNAL_VERSION };
  await writeFileAtomic(path.join(txnDir, JOURNAL), canonicalJson(journal));
  hooks.afterJournal?.();

  await finish(projectRoot, journal, hooks);
}

/**
 * Recovers an interrupted transaction by rolling forward when every destination
 * still holds either its expected old or new content.
 *
 * @param {string} projectRoot Canonical project root (caller holds the lock)
 * @param {ReadonlySet<string>} allowedNames
 * @returns {Promise<boolean>} whether a journal was recovered
 */
export async function recover (projectRoot, allowedNames) {
  const journal = await readJournal(projectRoot);
  if (!journal) return false;
  assertJournalNames(journal, allowedNames);
  await finish(projectRoot, journal, {});
  return true;
}
