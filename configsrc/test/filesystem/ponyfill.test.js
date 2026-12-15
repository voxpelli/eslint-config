import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import {
  mkdir, readFile, rm, symlink, unlink, writeFile,
} from 'node:fs/promises';

import { syncCommand } from '../../src/ponyfill/commands.js';
import {
  basicProject, makeProject, PACKAGE_ROOT, removeProject, runCli, snapshot,
} from '../helpers/project.js';

const execFileAsync = promisify(execFile);

/** @type {string[]} */
const created = [];
/** @param {Record<string, string>} files */
const project = async (files) => {
  const dir = await makeProject(files);
  created.push(dir);
  return dir;
};
after(async () => { await Promise.all(created.map(dir => removeProject(dir))); });

/**
 * @param {string} dir
 * @param {...any} flags
 */
const sync = (dir, ...flags) => runCli(['sync', '--root', dir, ...flags]);
/** @param {string} dir */
const check = (dir) => runCli(['check', '--root', dir, '--json']);

/**
 * Runs a sync in a child process that exits abruptly (no finally blocks) at `stage`.
 *
 * @param {string} dir
 * @param {string} stage
 * @param {string} [command]
 */
async function crash (dir, stage, command = 'sync') {
  try {
    await execFileAsync(process.execPath, [path.join(PACKAGE_ROOT, 'test/helpers/crash-sync.js'), dir, stage, command]);
    assert.fail('expected simulated crash');
  } catch (err) {
    assert.equal(/** @type {{ code: number }} */ (err).code, 99);
  }
}

describe('sync: creation and idempotence', () => {
  it('creates the stub and state, then a second sync changes nothing (bytes, inode, mtime)', async () => {
    const dir = await project(basicProject());
    assert.equal((await sync(dir)).code, 0);
    const stub = await readFile(path.join(dir, 'eslint.config.mjs'), 'utf8');
    assert.match(stub, /export \{ default \} from '\.\/policy\/eslint\.js';/);
    const first = await snapshot(dir);
    const second = await sync(dir);
    assert.equal(second.code, 0);
    assert.deepEqual(await snapshot(dir), first);
    assert.equal((await check(dir)).code, 0);
  });

  it('the generated stub is a working native config (imported by Node, not by configsrc)', async () => {
    const dir = await project(basicProject());
    await sync(dir);
    const mod = await import(pathToFileURL(path.join(dir, 'eslint.config.mjs')).href);
    assert.deepEqual(mod.default, [{ rules: {} }]);
  });

  it('never executes the referenced artifact during plan/sync/check', async () => {
    const dir = await project({
      '.config-src': 'version = 1\n[sources]\n"eslint.config.js" = "./evil.js"\n',
      'evil.js': "import { writeFileSync } from 'node:fs';\nwriteFileSync(new URL('./SENTINEL', import.meta.url), 'x');\nexport default [];\n",
    });
    for (const command of ['resolve', 'plan', 'sync', 'check']) await runCli([command, '--root', dir]);
    assert.ok(!(Object.keys(await snapshot(dir)).includes('SENTINEL')));
  });

  it('escapes import specifiers: spaces, "#", "%", quotes and Unicode load correctly', async () => {
    const weird = 'pol icy #1 %25 "q" ö';
    const dir = await project({
      '.config-src': `version = 1\n[sources]\n"eslint.config.js" = ${JSON.stringify(`./${weird}/config.js`)}\n`,
      [`${weird}/config.js`]: 'export default ["weird-ok"];\n',
    });
    assert.equal((await sync(dir)).code, 0);
    const stub = await readFile(path.join(dir, 'eslint.config.mjs'), 'utf8');
    assert.equal(stub.split('\n', 3)[2], "export { default } from './pol%20icy%20%231%20%2525%20%22q%22%20%C3%B6/config.js';");
    const mod = await import(pathToFileURL(path.join(dir, 'eslint.config.mjs')).href);
    assert.deepEqual(mod.default, ['weird-ok']);
  });
});

describe('sync: ownership and conflicts never destroy bytes', () => {
  it('updates a clean owned output when the plan changes; check reports it first', async () => {
    const dir = await project({ ...basicProject(), 'policy/other.js': 'export default ["other"];\n' });
    await sync(dir);
    await writeFile(path.join(dir, '.config-src'), 'version = 1\n[sources]\n"eslint.config.js" = "./policy/other.js"\n');
    const drift = await check(dir);
    assert.equal(drift.code, 1);
    assert.equal(JSON.parse(drift.stdout).findings[0].code, 'STALE_PLAN');
    assert.equal((await sync(dir)).code, 0);
    assert.match(await readFile(path.join(dir, 'eslint.config.mjs'), 'utf8'), /other\.js/);
    assert.equal((await check(dir)).code, 0);
  });

  it('detects changed inputs (artifact content) without rewriting output bytes', async () => {
    const dir = await project(basicProject());
    await sync(dir);
    const before = await snapshot(dir);
    await writeFile(path.join(dir, 'policy/eslint.js'), 'export default [{ rules: { semi: 2 } }];\n');
    const drift = await check(dir);
    assert.equal(drift.code, 1);
    assert.match(JSON.parse(drift.stdout).findings[0].reason, /refresh/);
    assert.equal((await sync(dir)).code, 0);
    const after = await snapshot(dir);
    assert.equal(after['eslint.config.mjs'], before['eslint.config.mjs'], 'stub bytes, inode and mtime unchanged');
    assert.notEqual(after['.config-src.state.json'], before['.config-src.state.json']);
  });

  it('refuses to overwrite an unmanaged file, even if byte-identical, unless --adopt', async () => {
    const reference = await project(basicProject());
    await sync(reference);
    const expected = await readFile(path.join(reference, 'eslint.config.mjs'), 'utf8');

    const dir = await project({ ...basicProject(), 'eslint.config.mjs': expected });
    const before = await snapshot(dir);
    const result = await sync(dir);
    assert.equal(result.code, 1);
    assert.match(result.stdout, /--adopt/);
    assert.deepEqual(await snapshot(dir), before);

    assert.equal((await sync(dir, '--adopt')).code, 0);
    const adopted = await snapshot(dir);
    assert.equal(adopted['eslint.config.mjs'], before['eslint.config.mjs'], 'adoption does not rewrite the file');
    assert.equal((await check(dir)).code, 0);
  });

  it('refuses to overwrite a handwritten config (different bytes) even with --adopt', async () => {
    const dir = await project({ ...basicProject(), 'eslint.config.mjs': 'export default [];\n' });
    const before = await snapshot(dir);
    assert.equal((await sync(dir, '--adopt')).code, 1);
    assert.deepEqual(await snapshot(dir), before);
  });

  it('refuses a manually edited owned output and reports DIRTY_OUTPUT', async () => {
    const dir = await project(basicProject());
    await sync(dir);
    await writeFile(path.join(dir, 'eslint.config.mjs'), '// my edit\nexport default [];\n');
    await writeFile(path.join(dir, '.config-src'), 'version = 1\n');
    const before = await snapshot(dir);
    const result = await sync(dir, '--prune');
    assert.equal(result.code, 1);
    assert.deepEqual(await snapshot(dir), before);
    assert.equal(JSON.parse((await check(dir)).stdout).findings[0].code, 'DIRTY_OUTPUT');
  });

  it('refuses alias collisions with any other ESLint flat config candidate', async () => {
    for (const alias of ['eslint.config.js', 'eslint.config.cjs', 'eslint.config.ts']) {
      const dir = await project({ ...basicProject(), [alias]: 'module.exports = [];\n' });
      const before = await snapshot(dir);
      const result = await runCli(['sync', '--root', dir, '--json']);
      assert.equal(result.code, 1, alias);
      assert.equal(JSON.parse(result.stdout).outputs[0].code, 'CONFIG_CONFLICT');
      assert.deepEqual(await snapshot(dir), before);
    }
  });

  it('never writes through a symlinked destination', async () => {
    const outside = await project({ 'target.mjs': 'export default ["outside"];\n' });
    const dir = await project(basicProject());
    await symlink(path.join(outside, 'target.mjs'), path.join(dir, 'eslint.config.mjs'));
    const beforeOutside = await snapshot(outside);
    const before = await snapshot(dir);
    assert.equal((await sync(dir, '--adopt')).code, 1);
    assert.deepEqual(await snapshot(dir), before);
    assert.deepEqual(await snapshot(outside), beforeOutside);
  });

  it('rejects unsupported plans with exit 2 and no writes', async () => {
    const dir = await project({ '.config-src': 'version = 1\n[sources]\n"eslint.config.ts" = "./c.ts"\n', 'c.ts': 'export default [];\n' });
    const before = await snapshot(dir);
    const result = await runCli(['sync', '--root', dir, '--json']);
    assert.equal(result.code, 2);
    assert.equal(JSON.parse(result.stdout).outputs[0].code, 'UNSUPPORTED_COMPOSITION');
    assert.deepEqual(await snapshot(dir), before);
  });

  it('a malformed manifest fails with exit 2 and writes nothing', async () => {
    const dir = await project({ '.config-src': 'version = 1\nunknown = true\n' });
    const before = await snapshot(dir);
    const result = await sync(dir);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /PARSE_ERROR/);
    assert.deepEqual(await snapshot(dir), before);
  });
});

describe('state safety', () => {
  it('invalid JSON state: exit 2, nothing written', async () => {
    const dir = await project({ ...basicProject(), '.config-src.state.json': '{ nope' });
    const before = await snapshot(dir);
    const result = await sync(dir);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /INVALID_STATE/);
    assert.deepEqual(await snapshot(dir), before);
  });

  it('a hostile state record cannot authorize deletion outside allowlisted outputs', async () => {
    const victim = await project({ 'precious.txt': 'keep me' });
    const hostile = {
      outputs: {
        [`../${path.basename(victim)}/precious.txt`]: {
          adapter: 'eslint',
          adapterVersion: '0.1.0',
          bytesHash: `sha256:${'0'.repeat(64)}`,
          family: 'eslint-flat',
          filename: 'eslint.config.js',
          inputs: [],
          mode: 'materialized',
          planHash: `sha256:${'0'.repeat(64)}`,
          source: 'x',
        },
      },
      version: 1,
    };
    const dir = await project({ '.config-src': 'version = 1\n', '.config-src.state.json': JSON.stringify(hostile) });
    for (const args of [['sync', '--prune'], ['clean', '--all']]) {
      const result = await runCli([...args, '--root', dir]);
      assert.equal(result.code, 2, args.join(' '));
      assert.match(result.stderr, /INVALID_STATE/);
    }
    assert.equal(await readFile(path.join(victim, 'precious.txt'), 'utf8'), 'keep me');
  });

  it('missing state with an existing output is a conflict, not silent adoption', async () => {
    const dir = await project(basicProject());
    await sync(dir);
    await unlink(path.join(dir, '.config-src.state.json'));
    assert.equal((await sync(dir)).code, 1);
  });
});

describe('retirement and clean', () => {
  it('retires an unchanged owned output only with --prune', async () => {
    const dir = await project(basicProject());
    await sync(dir);
    await writeFile(path.join(dir, '.config-src'), 'version = 1\n');
    assert.equal((await check(dir)).code, 1);
    const plan = JSON.parse((await runCli(['plan', '--root', dir, '--json'])).stdout);
    assert.equal(plan.outputs[0].action, 'retire-pending');
    assert.equal((await sync(dir)).code, 0);
    assert.ok(Object.keys(await snapshot(dir)).includes('eslint.config.mjs'), 'kept without --prune');
    assert.equal((await sync(dir, '--prune')).code, 0);
    const files = Object.keys(await snapshot(dir));
    assert.ok(!files.includes('eslint.config.mjs'));
    assert.ok(!files.includes('.config-src.state.json'), 'empty state is removed');
    assert.equal((await check(dir)).code, 0);
  });

  it('clean removes unchanged owned outputs and keeps edited ones', async () => {
    const dir = await project(basicProject());
    assert.equal((await runCli(['clean', '--root', dir])).code, 2, 'requires explicit selection');
    await sync(dir);
    await writeFile(path.join(dir, 'eslint.config.mjs'), '// edited\n');
    const kept = await runCli(['clean', 'eslint.config.mjs', '--root', dir]);
    assert.equal(kept.code, 1);
    assert.equal(await readFile(path.join(dir, 'eslint.config.mjs'), 'utf8'), '// edited\n');

    const clean = await project(basicProject());
    await sync(clean);
    assert.equal((await runCli(['clean', '--all', '--root', clean])).code, 0);
    assert.deepEqual(Object.keys(await snapshot(clean)).sort(), ['.config-src', 'policy/', 'policy/eslint.js']);
  });
});

describe('read-only commands', () => {
  it('resolve, explain, plan and check succeed with filesystem writes denied by the Node permission model', async () => {
    const dir = await project(basicProject());
    await sync(dir);
    await writeFile(path.join(dir, '.config-src'), 'version = 1\n[sources]\n"eslint.config.js" = "./policy/eslint.js"\n"x.json" = "./policy/eslint.js"\n');
    const before = await snapshot(dir);
    const nodeArgs = ['--permission', `--allow-fs-read=${dir}`, `--allow-fs-read=${PACKAGE_ROOT}`];
    for (const args of [['resolve'], ['explain', 'eslint.config.js'], ['plan'], ['check']]) {
      const result = await runCli([...args, '--root', dir, '--json'], { nodeArgs });
      assert.ok(result.code === 0 || result.code === 1, `${args[0]}: ${result.stderr}`);
      assert.doesNotMatch(result.stderr, /ERR_ACCESS_DENIED/);
    }
    assert.deepEqual(await snapshot(dir), before);
  });

  it('sync under the same permission model is refused by Node (proves the probe is meaningful)', async () => {
    const dir = await project(basicProject());
    const result = await runCli(['sync', '--root', dir], { nodeArgs: ['--permission', `--allow-fs-read=${dir}`, `--allow-fs-read=${PACKAGE_ROOT}`] });
    assert.notEqual(result.code, 0);
  });
});

describe('locking and crash recovery', () => {
  it('refuses to run while another process holds the lock, and never steals it', async () => {
    const dir = await project(basicProject());
    await mkdir(path.join(dir, '.config-src.lock'));
    const before = await snapshot(dir);
    const result = await sync(dir);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /holds the project lock/);
    assert.deepEqual(await snapshot(dir), before);
  });

  it('parallel syncs serialize: every run succeeds or reports the lock; the result converges', async () => {
    const dir = await project(basicProject());
    const results = await Promise.all(Array.from({ length: 6 }, () => sync(dir)));
    for (const result of results) {
      assert.ok(result.code === 0 || /holds the project lock/.test(result.stderr), result.stderr);
    }
    assert.equal((await check(dir)).code, 0);
  });

  for (const stage of ['afterStage', 'afterJournal', 'afterOperation', 'afterState']) {
    it(`recovers after a crash ${stage} (create)`, async () => {
      const reference = await project(basicProject());
      await syncCommand({ root: reference });
      const expected = await readFile(path.join(reference, 'eslint.config.mjs'), 'utf8');

      const dir = await project(basicProject());
      await crash(dir, stage);
      const files = Object.keys(await snapshot(dir));
      assert.ok(files.includes('.config-src.lock/'), 'a crashed process leaves its lock');

      const blocked = await sync(dir);
      assert.equal(blocked.code, 2, 'the lock is not stolen automatically');

      if (stage !== 'afterStage') {
        const status = JSON.parse((await check(dir)).stdout);
        assert.equal(status.findings[0].code, 'RECOVERY_REQUIRED');
      }

      await rm(path.join(dir, '.config-src.lock'), { recursive: true }); // operator confirms no process runs
      const recovered = await sync(dir);
      assert.equal(recovered.code, 0, recovered.stderr);
      assert.equal(await readFile(path.join(dir, 'eslint.config.mjs'), 'utf8'), expected);
      assert.equal((await check(dir)).code, 0);
      assert.ok(Object.keys(await snapshot(dir)).every(file => !file.startsWith('.config-src.txn')));
    });
  }

  it('recovers an interrupted retirement (delete) after the operation', async () => {
    const dir = await project(basicProject());
    await sync(dir);
    await writeFile(path.join(dir, '.config-src'), 'version = 1\n');
    await crash(dir, 'afterOperation');
    await rm(path.join(dir, '.config-src.lock'), { recursive: true });
    assert.equal((await sync(dir)).code, 0);
    assert.equal((await check(dir)).code, 0);
    assert.ok(!Object.keys(await snapshot(dir)).includes('eslint.config.mjs'));
  });

  it('stops with RECOVERY_REQUIRED when a third party changed a journaled destination', async () => {
    const dir = await project(basicProject());
    await crash(dir, 'afterJournal');
    await writeFile(path.join(dir, 'eslint.config.mjs'), '// written by someone else\n');
    await rm(path.join(dir, '.config-src.lock'), { recursive: true });
    const result = await sync(dir);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /RECOVERY_REQUIRED/);
    assert.equal(await readFile(path.join(dir, 'eslint.config.mjs'), 'utf8'), '// written by someone else\n');
    assert.ok(Object.keys(await snapshot(dir)).includes('.config-src.txn/journal.json'), 'journal kept as evidence');
  });
});
