// End-to-end demonstration with the real, unmodified @voxpelli/eslint-config from this
// checkout. Everything happens in a temporary directory, which is removed afterwards.
//
//   npm run demo            (requires `npm ci` in the repository root)
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile,
} from 'node:fs/promises';

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(here, '../..');
const eslintConfigDir = path.resolve(packageRoot, '..');
const cli = path.join(packageRoot, 'bin/configsrc.js');
const eslintBin = path.join(eslintConfigDir, 'node_modules/eslint/bin/eslint.js');

/**
 * @param {string} title
 * @param {string[]} args
 * @param {string} cwd
 */
async function step (title, args, cwd) {
  process.stdout.write(`\n$ ${title}\n`);
  try {
    const { stdout } = await run(process.execPath, args, { cwd });
    process.stdout.write(stdout);
    return 0;
  } catch (err) {
    const failure = /** @type {{ code: number, stdout: string, stderr: string }} */ (err);
    process.stdout.write(failure.stdout + failure.stderr);
    process.stdout.write(`(exit ${failure.code})\n`);
    return failure.code;
  }
}

const project = await realpath(await mkdtemp(path.join(os.tmpdir(), 'configsrc-demo-')));
try {
  await mkdir(path.join(project, 'src'), { recursive: true });
  await mkdir(path.join(project, 'policy-deps/eslint-config'), { recursive: true });
  await writeFile(path.join(project, 'package.json'), '{ "name": "demo", "private": true, "type": "module", "version": "1.0.0" }\n');
  await writeFile(path.join(project, '.gitignore'), 'policy-deps/\n');
  await writeFile(path.join(project, 'src/index.js'), 'var greeting = "hello"\nexport { greeting }\n');
  await writeFile(path.join(project, '.config-src'), 'version = 1\nroot = true\nextends = "./policy-deps/eslint-config/.config-src"\n');
  // An explicit local binding: the proposed package manifest next to the real index.js.
  await writeFile(path.join(project, 'policy-deps/eslint-config/.config-src'), await readFile(path.join(packageRoot, 'docs/proposals/eslint-config/.config-src')));
  await symlink(path.join(eslintConfigDir, 'index.js'), path.join(project, 'policy-deps/eslint-config/index.js'));

  process.stdout.write(`Demo project: ${project}\n\n.config-src:\n${await readFile(path.join(project, '.config-src'), 'utf8')}`);
  const trust = ['--allow-read', eslintConfigDir];
  await step('configsrc plan', [cli, 'plan', ...trust], project);
  await step('configsrc sync', [cli, 'sync', ...trust], project);
  process.stdout.write(`\neslint.config.mjs:\n${await readFile(path.join(project, 'eslint.config.mjs'), 'utf8')}`);
  await step('configsrc sync   # again: no-op', [cli, 'sync', ...trust], project);
  await step('configsrc check', [cli, 'check', ...trust], project);
  await step('configsrc explain eslint.config.js', [cli, 'explain', 'eslint.config.js', ...trust], project);
  await step('eslint src   # the unmodified ESLint CLI finds the generated config', [eslintBin, 'src'], project);
  await writeFile(path.join(project, 'eslint.config.mjs'), '// hand edit\nexport default [];\n');
  await step('configsrc check   # after a manual edit', [cli, 'check', ...trust], project);
  await step('configsrc sync    # refuses to overwrite the edit', [cli, 'sync', ...trust], project);
} finally {
  await rm(project, { force: true, recursive: true });
}
