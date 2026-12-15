// Content digests of the files a measurement depends on. Evidence records them as "inputs"; the
// layer generator refuses evidence whose inputs have changed since (tools/layer.js).

import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const NATIVE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The lockfiles every measurement depends on: the repository's (ESLint, neostandard and their
 * plugins, and the real corpus) and native/'s (ast-grep, dprint and its plugins).
 *
 * @returns {string[]}
 */
export const lockfiles = () => [path.resolve(NATIVE_DIR, '../../package-lock.json'), path.join(NATIVE_DIR, 'package-lock.json')];

/**
 * @param {string[]} files absolute paths
 * @returns {Promise<Record<string, string>>} path relative to native/ -> "sha256:…"
 */
export async function digestFiles (files) {
  const entries = await Promise.all([...new Set(files)].toSorted().map(async (file) => [
    path.relative(NATIVE_DIR, file).split(path.sep).join('/'),
    `sha256:${createHash('sha256').update(await readFile(file)).digest('hex')}`,
  ]));
  return Object.fromEntries(entries);
}

/**
 * A dprint config and the local configs it extends, in order.
 *
 * @param {string} file absolute path to a dprint.json (JSONC)
 * @returns {Promise<string[]>}
 */
export async function dprintChain (file) {
  /** @type {string[]} */
  const chain = [];
  /** @type {string|undefined} */
  let current = file;
  while (current && !chain.includes(current)) {
    chain.push(current);
    const { config, error } = ts.parseConfigFileTextToJson(current, await readFile(current, 'utf8'));
    if (error) throw new Error(`${current}: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`);
    const parent = [config?.extends].flat().find(entry => typeof entry === 'string' && entry.startsWith('.'));
    current = parent ? path.resolve(path.dirname(current), parent) : undefined;
  }
  return chain;
}

/**
 * Every file under a directory, recursively: a port's rule file and its local utilities.
 *
 * @param {string} dir absolute path
 * @returns {Promise<string[]>}
 */
export async function filesUnder (dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter(entry => entry.isFile()).map(entry => path.join(entry.parentPath, entry.name)).toSorted();
}
