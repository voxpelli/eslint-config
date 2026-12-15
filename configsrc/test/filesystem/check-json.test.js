import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { after, describe, it } from 'node:test';

import { Ajv2020 } from 'ajv/dist/2020.js';

import { ERROR_CODES } from '../../src/core/errors.js';
import {
  basicProject, makeProject, PACKAGE_ROOT, removeProject, runCli,
} from '../helpers/project.js';

// The `check --json` contract, configsrc-check/1 (ADR 0017, docs/check-json.md): every real
// output is validated against schema/check-result-1.json, and the schema must reject outputs
// that break the contract, so it cannot silently accept anything.

const execFileAsync = promisify(execFile);
const schema = JSON.parse(await readFile(path.join(PACKAGE_ROOT, 'schema/check-result-1.json'), 'utf8'));
const validate = new Ajv2020({ allErrors: true, strict: true }).compile(schema);

/** @type {string[]} */
const created = [];
/** @param {Record<string, string>} files */
const project = async (files) => {
  const dir = await makeProject(files);
  created.push(dir);
  return dir;
};
after(async () => { await Promise.all(created.map(dir => removeProject(dir))); });

/** @param {string} dir */
const sync = (dir) => runCli(['sync', '--root', dir]);

/**
 * Run `check --json`, validate stdout against the schema, and return it with the exit code.
 *
 * @param {string} dir
 * @returns {Promise<{ code: number, result: any }>}
 */
async function check (dir) {
  const { code, stdout } = await runCli(['check', '--root', dir, '--json']);
  /** @type {any} */
  const result = JSON.parse(stdout);
  // validate() is a type guard that would narrow result to unknown: test a copy of the reference.
  const document = /** @type {unknown} */ (result);
  assert.ok(validate(document), `schema: ${JSON.stringify(validate.errors)}\n${stdout}`);
  assert.equal(result.contract, 'configsrc-check/1');
  assert.equal(code, { drift: 1, error: 2, ok: 0 }[/** @type {'ok'|'drift'|'error'} */ (result.status)], 'status and exit code agree');
  return { code, result };
}

/**
 * @param {any} result
 * @returns {Array<[string, string, string]>} [action, code, output] per finding
 */
const summary = (result) => result.findings.map((/** @type {any} */ finding) => [finding.action, finding.code, finding.output]);

describe('check --json contract (configsrc-check/1)', () => {
  it('ok: converged, exit 0, no findings', async () => {
    const dir = await project(basicProject());
    await sync(dir);
    const { result } = await check(dir);
    assert.equal(result.status, 'ok');
    assert.deepEqual(result.findings, []);
  });

  it('drift: an output to create is STALE_PLAN with action create', async () => {
    const { result } = await check(await project(basicProject()));
    assert.equal(result.status, 'drift');
    assert.deepEqual(summary(result), [['create', 'STALE_PLAN', 'eslint.config.mjs']]);
  });

  it('drift: a changed plan is an update; a dropped mapping is retire-pending', async () => {
    const dir = await project({ ...basicProject(), 'policy/other.js': 'export default [];\n' });
    await sync(dir);
    await writeFile(path.join(dir, '.config-src'), 'version = 1\n\n[sources]\n"eslint.config.js" = "./policy/other.js"\n');
    assert.deepEqual(summary((await check(dir)).result), [['update', 'STALE_PLAN', 'eslint.config.mjs']]);
    await writeFile(path.join(dir, '.config-src'), 'version = 1\n');
    assert.deepEqual(summary((await check(dir)).result), [['retire-pending', 'STALE_PLAN', 'eslint.config.mjs']]);
  });

  it('drift: an edited owned output is a DIRTY_OUTPUT conflict, a foreign file UNMANAGED_OUTPUT', async () => {
    const dirty = await project(basicProject());
    await sync(dirty);
    await writeFile(path.join(dirty, 'eslint.config.mjs'), '// edited\n');
    assert.deepEqual(summary((await check(dirty)).result), [['conflict', 'DIRTY_OUTPUT', 'eslint.config.mjs']]);

    const foreign = await project({ ...basicProject(), 'eslint.config.mjs': 'export default [];\n' });
    assert.deepEqual(summary((await check(foreign)).result), [['conflict', 'UNMANAGED_OUTPUT', 'eslint.config.mjs']]);
  });

  it('drift: an interrupted sync is RECOVERY_REQUIRED with action recover', async () => {
    const dir = await project(basicProject());
    await assert.rejects(execFileAsync(process.execPath, [path.join(PACKAGE_ROOT, 'test/helpers/crash-sync.js'), dir, 'afterJournal', 'sync']));
    await rm(path.join(dir, '.config-src.lock'), { force: true, recursive: true });
    const { result } = await check(dir);
    assert.deepEqual(summary(result)[0], ['recover', 'RECOVERY_REQUIRED', '.config-src.txn']);
  });

  it('error: an unsupported composition is status error, exit 2, still with findings', async () => {
    const { result } = await check(await project({ '.config-src': 'version = 1\n[sources]\n"eslint.config.ts" = "./c.ts"\n', 'c.ts': 'export default [];\n' }));
    assert.equal(result.status, 'error');
    assert.deepEqual(summary(result), [['conflict', 'UNSUPPORTED_COMPOSITION', 'eslint.config.mjs']]);
  });

  it('lists filenames it does not materialize', async () => {
    const dir = await project({ ...basicProject(), '.config-src': 'version = 1\n\n[sources]\n"eslint.config.js" = "./policy/eslint.js"\n".prettierrc" = "./policy/prettier.json"\n', 'policy/prettier.json': '{}\n' });
    await sync(dir);
    const { result } = await check(dir);
    assert.equal(result.status, 'ok');
    assert.deepEqual(result.notMaterialized, [{ filename: '.prettierrc', reason: 'no-adapter' }]);
  });

  it('error envelope: a ConfigSrc error is on stdout, with paths relative to the root', async () => {
    const dir = await project({ '.config-src': 'version = 1\nextends = "./base/.config-src"\n', 'base/.config-src': 'version = 1\nnope = true\n' });
    const { result } = await check(dir);
    assert.equal(result.status, 'error');
    assert.equal(result.error.code, 'PARSE_ERROR');
    assert.equal(result.error.path, 'base/.config-src');
    assert.deepEqual(result.error.chain, ['.config-src', 'base/.config-src']);
  });

  it('usage errors exit 2 with nothing on stdout', async () => {
    const { code, stdout } = await runCli(['check', '--json', '--bogus']);
    assert.equal(code, 2);
    assert.equal(stdout, '');
  });
});

describe('check --json schema', () => {
  it('names exactly the error codes the implementation defines', () => {
    assert.deepEqual(schema.$defs.code.enum, [...ERROR_CODES]);
  });

  const valid = { contract: 'configsrc-check/1', findings: [{ action: 'create', code: 'STALE_PLAN', output: 'eslint.config.mjs', reason: 'new output' }], notMaterialized: [], status: 'drift' };
  /** @type {Array<[string, unknown]>} */
  const broken = [
    ['another contract', { ...valid, contract: 'configsrc-check/2' }],
    ['an unknown field', { ...valid, extra: true }],
    ['an unknown code', { ...valid, findings: [{ ...valid.findings[0], code: 'NOPE' }] }],
    ['an unknown action', { ...valid, findings: [{ ...valid.findings[0], action: 'delete' }] }],
    ['ok with findings', { ...valid, status: 'ok' }],
    ['drift without findings', { ...valid, findings: [] }],
    ['error without an unsupported finding', { ...valid, status: 'error' }],
    ['an error without a code', { contract: 'configsrc-check/1', error: { message: 'x' }, status: 'error' }],
  ];
  it('accepts a valid result', () => {
    assert.ok(validate(valid), JSON.stringify(validate.errors));
  });
  for (const [label, document] of broken) {
    it(`rejects ${label}`, () => {
      assert.equal(validate(document), false);
    });
  }
});

describe('check without --json', () => {
  it('names the action of each finding', async () => {
    const dir = await project(basicProject());
    const { code, stdout } = await runCli(['check', '--root', dir]);
    assert.equal(code, 1);
    assert.match(stdout, /^STALE_PLAN\s+eslint\.config\.mjs: create \(new output\)$/m);
    assert.match(stdout, /^status: drift$/m);
  });
});
