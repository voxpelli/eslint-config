import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  lstat, mkdir, mkdtemp, readdir, readFile, readlink, realpath, rm, writeFile,
} from 'node:fs/promises';

const execFileAsync = promisify(execFile);

export const PACKAGE_ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const CLI = path.join(PACKAGE_ROOT, 'bin', 'configsrc.js');

/**
 * @param {Record<string, string>} files Relative path -> content
 * @returns {Promise<string>} Canonical temporary directory
 */
export async function makeProject (files) {
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'configsrc-project-')));
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(dir, ...file.split('/'));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return dir;
}

/** @param {string} dir */
export const removeProject = (dir) => rm(dir, { force: true, recursive: true });

/**
 * Snapshot of an entire tree: content, inode and mtime per path; symlink targets.
 * Used to prove that negative and read-only cases performed no writes at all.
 *
 * @param {string} dir
 * @returns {Promise<Record<string, string>>}
 */
export async function snapshot (dir) {
  /** @type {Record<string, string>} */
  const result = {};
  /** @param {string} current */
  const walk = async (current) => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      const relative = path.relative(dir, full);
      const info = await lstat(full);
      if (info.isSymbolicLink()) {
        result[relative] = `link:${await readlink(full)}`;
      } else if (info.isDirectory()) {
        result[`${relative}/`] = 'dir';
        await walk(full);
      } else {
        result[relative] = `${info.ino}:${info.mtimeMs}:${(await readFile(full)).toString('base64')}`;
      }
    }
  };
  await walk(dir);
  return result;
}

/**
 * @param {string[]} args
 * @param {{ cwd?: string, nodeArgs?: string[] }} [options]
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
export async function runCli (args, { cwd = PACKAGE_ROOT, nodeArgs = [] } = {}) {
  try {
    const { stderr, stdout } = await execFileAsync(process.execPath, [...nodeArgs, CLI, ...args], { cwd });
    return { code: 0, stderr, stdout };
  } catch (err) {
    const failure = /** @type {{ code: number, stdout: string, stderr: string }} */ (err);
    return { code: failure.code, stderr: failure.stderr, stdout: failure.stdout };
  }
}

export const MANIFEST = 'version = 1\n\n[sources]\n"eslint.config.js" = "./policy/eslint.js"\n';

/** @returns {Record<string, string>} */
export const basicProject = () => ({
  '.config-src': MANIFEST,
  'policy/eslint.js': 'export default [{ rules: {} }];\n',
});
