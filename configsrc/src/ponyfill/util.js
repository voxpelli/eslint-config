import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  lstat, open, readFile, rename, unlink,
} from 'node:fs/promises';

import { ConfigSrcError, ioError } from '../core/errors.js';

/**
 * @param {Uint8Array|string} data
 * @returns {string}
 */
export function sha256 (data) {
  return `sha256:${createHash('sha256').update(data).digest('hex')}`;
}

/**
 * Deterministic JSON: sorted object keys, two-space indentation, trailing LF.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalJson (value) {
  /** @param {unknown} item @returns {unknown} */
  const sort = (item) => {
    if (Array.isArray(item)) return item.map(element => sort(element));
    if (item && typeof item === 'object') {
      /** @type {Record<string, unknown>} */
      const sorted = {};
      for (const key of Object.keys(item).sort()) sorted[key] = sort(/** @type {Record<string, unknown>} */ (item)[key]);
      return sorted;
    }
    return item;
  };
  return `${JSON.stringify(sort(value), undefined, 2)}\n`;
}

/**
 * @param {unknown} err
 * @returns {string|undefined}
 */
export function errnoCode (err) {
  return err && typeof err === 'object' && 'code' in err ? String(err.code) : undefined;
}

/**
 * @typedef {{ kind: 'absent' }
 *  | { kind: 'file', hash: string, bytes: Buffer, mtimeMs: number }
 *  | { kind: 'other', description: string }
 * } FileObservation
 */

/**
 * Observes a path without following a final symlink. Anything that is not a
 * regular file (symlink, directory, socket...) is reported as "other".
 *
 * @param {string} file
 * @returns {Promise<FileObservation>}
 */
export async function observe (file) {
  let info;
  try {
    info = await lstat(file);
  } catch (err) {
    if (errnoCode(err) === 'ENOENT') return { kind: 'absent' };
    throw ioError(err, file, 'inspect file');
  }
  if (info.isSymbolicLink()) return { description: 'symbolic link', kind: 'other' };
  if (!info.isFile()) return { description: 'not a regular file', kind: 'other' };
  let bytes;
  try {
    bytes = await readFile(file);
  } catch (err) {
    throw ioError(err, file, 'read file');
  }
  return { bytes, hash: sha256(bytes), kind: 'file', mtimeMs: info.mtimeMs };
}

/**
 * @param {FileObservation} observation
 * @returns {string|null}
 */
export const hashOf = (observation) => (observation.kind === 'file' ? observation.hash : null);

/**
 * Writes a file atomically within its own directory: exclusive temp file, fsync, rename.
 * The destination must be absent or a regular file (never a symlink).
 *
 * @param {string} file
 * @param {string|Uint8Array} content
 * @returns {Promise<void>}
 */
export async function writeFileAtomic (file, content) {
  const current = await observe(file);
  if (current.kind === 'other') {
    throw new ConfigSrcError('INVALID_STATE', `Refusing to replace ${current.description}`, { path: file });
  }
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  const handle = await open(temporary, 'wx');
  try {
    await handle.writeFile(content);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await rename(temporary, file);
  } catch (err) {
    await unlink(temporary).catch(() => {});
    throw ioError(err, file, 'replace file');
  }
  await syncDirectory(path.dirname(file));
}

/**
 * Best-effort directory fsync so renames are durable (not supported everywhere).
 *
 * @param {string} dir
 * @returns {Promise<void>}
 */
export async function syncDirectory (dir) {
  let handle;
  try {
    handle = await open(dir, 'r');
    await handle.sync();
  } catch {
    // Not supported on every platform/filesystem; durability is then best effort (documented).
  } finally {
    await handle?.close();
  }
}
