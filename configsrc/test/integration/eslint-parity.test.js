import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  access, mkdir, readFile, symlink,
} from 'node:fs/promises';
import {
  after, before, describe, it,
} from 'node:test';

import {
  makeProject, PACKAGE_ROOT, removeProject, runCli, snapshot,
} from '../helpers/project.js';

const execFileAsync = promisify(execFile);

/**
 * The real, unmodified @voxpelli/eslint-config is the checkout this package lives in
 * (override with CONFIGSRC_ESLINT_CONFIG_DIR). Its dependencies, including ESLint
 * itself, must be installed there (`npm ci` in the repository root).
 */
const ESLINT_CONFIG_DIR = path.resolve(process.env['CONFIGSRC_ESLINT_CONFIG_DIR'] ?? path.join(PACKAGE_ROOT, '..'));
const PROBE = path.join(PACKAGE_ROOT, 'test/integration/helpers/eslint-probe.js');
const PROPOSED_MANIFEST = path.join(PACKAGE_ROOT, 'docs/proposals/eslint-config/.config-src');

let installed = true;
try {
  await access(path.join(ESLINT_CONFIG_DIR, 'node_modules/eslint/package.json'));
  await access(path.join(ESLINT_CONFIG_DIR, 'node_modules/neostandard/package.json'));
} catch {
  installed = false;
}
const skip = installed ? false : `dependencies of ${ESLINT_CONFIG_DIR} are not installed (run npm ci there)`;

const FILES = {
  // Installer-created bindings are local artifacts; without this ignore ESLint lints
  // policy-deps/ (unlike node_modules/, which ESLint ignores by default). See STATUS.md.
  '.gitignore': 'generated/\npolicy-deps/\n',
  'coverage/report.js': 'var covered = 1\n',
  'generated/out.js': 'var generated = 1\n',
  'lib/legacy.cjs': "'use strict';\nconst fs = require('fs')\nmodule.exports = fs\n",
  'package.json': `${JSON.stringify({ name: 'parity-fixture', 'private': true, type: 'module', version: '1.0.0' }, undefined, 2)}\n`,
  'packages/sub/index.js': "export const sub = 'x'\n",
  'src/component.jsx': 'export const C = () => <div className="x">hi</div>\n',
  'src/index.js': "import fs from 'node:fs'\nvar unused = 1;\nexport function read (path) { return fs.readFileSync(path,'utf8') }\n",
  'src/types.ts': 'export const answer: number = 42;\nexport type Answer = typeof answer\n',
  'test/index.spec.js': "import { read } from '../src/index.js'\n\ndescribe('x', function () {\n  it('reads', function () { read('x') })\n})\n",
};
const PROBED = Object.keys(FILES).filter(file => file !== '.gitignore');

/**
 * @param {string} root
 * @param {string} cwd
 * @param {string} [overrideConfigFile]
 * @returns {Promise<any>}
 */
async function probe (root, cwd, overrideConfigFile) {
  const { stdout } = await execFileAsync(process.execPath, [PROBE, ESLINT_CONFIG_DIR, root, JSON.stringify(PROBED), ...(overrideConfigFile ? [overrideConfigFile] : [])], { cwd, maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(stdout);
}

/**
 * Runs the real ESLint CLI binary with JSON output.
 *
 * @param {string} root
 * @returns {Promise<{ code: number, results: unknown }>}
 */
async function eslintCli (root) {
  const bin = path.join(ESLINT_CONFIG_DIR, 'node_modules/eslint/bin/eslint.js');
  let code = 0;
  let stdout;
  try {
    ({ stdout } = await execFileAsync(process.execPath, [bin, '--format', 'json', '.'], { cwd: root, maxBuffer: 64 * 1024 * 1024 }));
  } catch (err) {
    const failure = /** @type {{ code: number, stdout: string }} */ (err);
    code = failure.code;
    stdout = failure.stdout;
  }
  const results = JSON.parse(stdout)
    .map((/** @type {any} */ result) => ({
      file: path.relative(root, result.filePath),
      messages: result.messages.map((/** @type {any} */ message) => `${message.line}:${message.column} ${message.severity} ${message.ruleId} ${message.message}`),
    }))
    .sort((/** @type {any} */ a, /** @type {any} */ b) => a.file.localeCompare(b.file));
  return { code, results };
}

describe('real ESLint parity: @voxpelli/eslint-config via ConfigSrc ponyfill', { skip }, () => {
  /** @type {string} */
  let baseline;
  /** @type {string} */
  let materialized;
  /** @type {Record<string, string>} */
  let syncedSnapshot;

  before(async () => {
    // Baseline: today's documented native setup.
    baseline = await makeProject({ ...FILES, 'eslint.config.mjs': "export { default } from '@voxpelli/eslint-config';\n" });
    await mkdir(path.join(baseline, 'node_modules/@voxpelli'), { recursive: true });
    await symlink(ESLINT_CONFIG_DIR, path.join(baseline, 'node_modules/@voxpelli/eslint-config'));

    // ConfigSrc: an explicit local binding (no npm resolution) holding the proposed
    // package manifest next to the package's real, unmodified index.js.
    materialized = await makeProject({
      ...FILES,
      '.config-src': 'version = 1\nroot = true\nextends = "./policy-deps/eslint-config/.config-src"\n',
      'policy-deps/eslint-config/.config-src': await readFile(PROPOSED_MANIFEST, 'utf8'),
    });
    await symlink(path.join(ESLINT_CONFIG_DIR, 'index.js'), path.join(materialized, 'policy-deps/eslint-config/index.js'));

    const result = await runCli(['sync', '--root', materialized, '--allow-read', ESLINT_CONFIG_DIR]);
    assert.equal(result.code, 0, result.stderr);
    syncedSnapshot = await snapshot(materialized);
  });

  after(async () => {
    await removeProject(baseline);
    await removeProject(materialized);
  });

  it('the bound artifact outside the project is refused without explicit --allow-read', async () => {
    const result = await runCli(['plan', '--root', materialized]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /ACCESS_DENIED/);
  });

  it('generates a reference stub, not a copy of the policy', async () => {
    const stub = await readFile(path.join(materialized, 'eslint.config.mjs'), 'utf8');
    assert.match(stub, /^export \{ default \} from '\.\/policy-deps\/eslint-config\/index\.js';$/m);
    assert.ok(stub.length < 300);
  });

  it('ESLint Node API: identical config file choice, ignores, effective configs, findings and fixes (cwd = project root)', async () => {
    const [expected, actual] = await Promise.all([probe(baseline, baseline), probe(materialized, materialized)]);
    assert.equal(actual.configFile, '<root>/eslint.config.mjs');
    assert.equal(actual.ignored['generated/out.js'], true, 'gitignore-derived ignore applies');
    assert.equal(actual.ignored['coverage/report.js'], true);
    assert.ok(Object.keys(actual.configs['src/types.ts'].rules).length > 50, 'TS files get the full policy');
    assert.ok(actual.results.some((/** @type {any} */ result) => result.messages.length), 'fixture has findings');
    assert.ok(actual.results.some((/** @type {any} */ result) => result.output !== null), 'fixture has fixes');
    assert.deepEqual(actual, expected);
  });

  it('ESLint Node API: identical results when the process cwd is a nested directory', async () => {
    const [expected, actual] = await Promise.all([
      probe(baseline, path.join(baseline, 'packages/sub')),
      probe(materialized, path.join(materialized, 'packages/sub')),
    ]);
    assert.equal(actual.ignored['generated/out.js'], true);
    assert.deepEqual(actual, expected);
  });

  it('real ESLint CLI binary: identical exit code and diagnostics', async () => {
    const [expected, actual] = await Promise.all([eslintCli(baseline), eslintCli(materialized)]);
    assert.equal(actual.code, 1, 'fixture violates the policy');
    assert.deepEqual(actual, expected);
  });

  it('finding: loading the dependency path directly (no root config file) is NOT equivalent', async () => {
    // Documents why a materialized root stub is needed today: the default export derives
    // gitignore ignores by searching upward from process.cwd() for a physical
    // eslint.config.* file (neostandard resolveIgnoresFromGitignore).
    const bare = await makeProject({ ...FILES, 'policy-deps/eslint-config/.config-src': await readFile(PROPOSED_MANIFEST, 'utf8') });
    try {
      await symlink(path.join(ESLINT_CONFIG_DIR, 'index.js'), path.join(bare, 'policy-deps/eslint-config/index.js'));
      const direct = await probe(bare, bare, path.join(bare, 'policy-deps/eslint-config/index.js'));
      assert.equal(direct.ignored['coverage/report.js'], true, 'static ignores still apply');
      assert.equal(direct.ignored['generated/out.js'], false, 'gitignore-derived ignores are lost');
    } finally {
      await removeProject(bare);
    }
  });

  it('finding: an un-ignored in-project binding directory is linted (node_modules is not)', async () => {
    const exposed = await makeProject({
      ...FILES,
      '.config-src': 'version = 1\nextends = "./policy-deps/eslint-config/.config-src"\n',
      '.gitignore': 'generated/\n',
      'policy-deps/eslint-config/.config-src': await readFile(PROPOSED_MANIFEST, 'utf8'),
    });
    try {
      await symlink(path.join(ESLINT_CONFIG_DIR, 'index.js'), path.join(exposed, 'policy-deps/eslint-config/index.js'));
      assert.equal((await runCli(['sync', '--root', exposed, '--allow-read', ESLINT_CONFIG_DIR])).code, 0);
      const report = await probe(exposed, exposed);
      assert.equal(report.ignored['policy-deps/eslint-config/index.js'] ?? false, false);
      assert.ok(report.results.some((/** @type {any} */ result) => result.file === '<root>/policy-deps/eslint-config/index.js'));
    } finally {
      await removeProject(exposed);
    }
  });

  it('an `eslint --fix` rewrite of the stub by a differing style policy is detected as DIRTY_OUTPUT, not lost', async () => {
    const dir = await makeProject({ ...FILES, '.config-src': 'version = 1\nextends = "./policy-deps/eslint-config/.config-src"\n', 'policy-deps/eslint-config/.config-src': await readFile(PROPOSED_MANIFEST, 'utf8') });
    try {
      await symlink(path.join(ESLINT_CONFIG_DIR, 'index.js'), path.join(dir, 'policy-deps/eslint-config/index.js'));
      assert.equal((await runCli(['sync', '--root', dir, '--allow-read', ESLINT_CONFIG_DIR])).code, 0);
      // Simulate a consumer whose formatter prefers double quotes and no semicolons.
      const stubPath = path.join(dir, 'eslint.config.mjs');
      const { writeFile } = await import('node:fs/promises');
      await writeFile(stubPath, (await readFile(stubPath, 'utf8')).replaceAll("'", '"').replace(/;\n$/, '\n'));
      const check = await runCli(['check', '--root', dir, '--allow-read', ESLINT_CONFIG_DIR, '--json']);
      assert.equal(check.code, 1);
      assert.equal(JSON.parse(check.stdout).findings[0].code, 'DIRTY_OUTPUT');
      assert.equal((await runCli(['sync', '--root', dir, '--allow-read', ESLINT_CONFIG_DIR])).code, 1, 'sync refuses to overwrite the edit');
    } finally {
      await removeProject(dir);
    }
  });

  it('linting with real ESLint did not modify the materialized project; check stays clean', async () => {
    assert.deepEqual(await snapshot(materialized), syncedSnapshot);
    const result = await runCli(['check', '--root', materialized, '--allow-read', ESLINT_CONFIG_DIR]);
    assert.equal(result.code, 0, result.stdout + result.stderr);
  });
});
