import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { astGrepAdapter } from '../../src/ponyfill/adapters/ast-grep.js';
import { dprintAdapter } from '../../src/ponyfill/adapters/dprint.js';
import { tsconfigAdapter } from '../../src/ponyfill/adapters/tsconfig.js';

const execFileAsync = promisify(execFile);
const NATIVE_BIN = fileURLToPath(new URL('../../native/node_modules/.bin/', import.meta.url));
const DPRINT = path.join(NATIVE_BIN, 'dprint');
const AST_GREP = path.join(NATIVE_BIN, 'ast-grep');
const TSC = fileURLToPath(new URL('../../node_modules/.bin/tsc', import.meta.url));

/**
 * @param {string} file
 * @returns {Promise<boolean>}
 */
async function missing (file) {
  try {
    await access(file);
    return false;
  } catch {
    return true;
  }
}
const [noDprint, noAstGrep, noTsc] = await Promise.all([DPRINT, AST_GREP, TSC].map(file => missing(file)));

/** @type {string[]} */
const created = [];
after(async () => { await Promise.all(created.map(dir => rm(dir, { force: true, recursive: true }))); });

/**
 * A project directory and a policy directory beside it, as a distribution would install.
 *
 * @param {Record<string, string>} policyFiles
 */
async function layout (policyFiles) {
  const root = await mkdtemp(path.join(tmpdir(), 'configsrc-adapters-'));
  created.push(root);
  const project = path.join(root, 'project');
  const policy = path.join(root, 'node_modules', 'policy');
  await mkdir(project, { recursive: true });
  for (const [name, content] of Object.entries(policyFiles)) {
    const file = path.join(policy, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  return { policy, project };
}

/**
 * @param {string} filename
 * @param {string} artifact
 * @returns {any}
 */
const planFor = (filename, artifact) => ({ filename, layers: [], source: { artifact } });

describe('dprint adapter', () => {
  it('renders an extends stub and rejects layers and other extensions', async () => {
    const { policy, project } = await layout({ 'dprint.json': '{}' });
    const content = await dprintAdapter.render({ filePlan: planFor('dprint.json', path.join(policy, 'dprint.json')), outputDirectory: project });
    assert.match(content, /"extends": "\.\.\/node_modules\/policy\/dprint\.json"/u);
    assert.throws(() => dprintAdapter.render({ filePlan: { ...planFor('dprint.json', path.join(policy, 'dprint.json')), layers: [{}] }, outputDirectory: project }), { code: 'UNSUPPORTED_COMPOSITION' });
    assert.throws(() => dprintAdapter.render({ filePlan: planFor('dprint.json', path.join(policy, 'dprint.toml')), outputDirectory: project }), { code: 'UNSUPPORTED_COMPOSITION' });
  });

  it('formats with the policy settings through real dprint', { skip: noDprint && 'native/ dependencies not installed' }, async () => {
    const plugin = fileURLToPath(new URL('../../native/node_modules/@dprint/typescript/plugin.wasm', import.meta.url));
    const { policy, project } = await layout({
      'dprint.json': JSON.stringify({ plugins: [plugin], typescript: { quoteStyle: 'alwaysSingle', semicolons: 'asi' } }),
    });
    const stub = await dprintAdapter.render({ filePlan: planFor('dprint.json', path.join(policy, 'dprint.json')), outputDirectory: project });
    // The stub is JSONC (it starts with a comment): add "includes" right after its opening brace.
    const open = stub.indexOf('{') + 1;
    await writeFile(path.join(project, 'dprint.json'), `${stub.slice(0, open)}\n  "includes": ["**/*.js"],${stub.slice(open)}`);
    await writeFile(path.join(project, 'a.js'), 'const a = "x";\n');
    await execFileAsync(DPRINT, ['fmt'], { cwd: project });
    const formatted = await readFile(path.join(project, 'a.js'), 'utf8');
    assert.equal(formatted, "const a = 'x'\n");
  });
});

describe('ast-grep adapter', () => {
  const rule = 'id: no-debugger\nlanguage: JavaScript\nseverity: error\nrule:\n  kind: debugger_statement\n';

  it('rebases ruleDirs, drops testConfigs and fails closed on other keys', async () => {
    const { policy, project } = await layout({ 'rules/no-debugger.yml': rule, 'sgconfig.yml': 'ruleDirs: [rules]\ntestConfigs: [{testDir: tests}]\n' });
    const content = await astGrepAdapter.render({ filePlan: planFor('sgconfig.yml', path.join(policy, 'sgconfig.yml')), outputDirectory: project });
    assert.match(content, /ruleDirs:\n {2}- "\.\.\/node_modules\/policy\/rules"\n$/u);
    assert.doesNotMatch(content, /testConfigs/u);

    await writeFile(path.join(policy, 'sgconfig.yml'), 'ruleDirs: [rules]\nlanguageGlobs: {}\n');
    await assert.rejects(async () => astGrepAdapter.render({ filePlan: planFor('sgconfig.yml', path.join(policy, 'sgconfig.yml')), outputDirectory: project }), { code: 'UNSUPPORTED_COMPOSITION' });
    await writeFile(path.join(policy, 'sgconfig.yml'), 'utilDirs: [utils]\n');
    await assert.rejects(async () => astGrepAdapter.render({ filePlan: planFor('sgconfig.yml', path.join(policy, 'sgconfig.yml')), outputDirectory: project }), { code: 'UNSUPPORTED_COMPOSITION' });
    await writeFile(path.join(policy, 'sgconfig.yml'), 'ruleDirs: [rules]\nruleDirs: [other]\n');
    await assert.rejects(async () => astGrepAdapter.render({ filePlan: planFor('sgconfig.yml', path.join(policy, 'sgconfig.yml')), outputDirectory: project }), { code: 'UNSUPPORTED_COMPOSITION' });
  });

  it('runs the policy rules through real ast-grep', { skip: noAstGrep && 'native/ dependencies not installed' }, async () => {
    const { policy, project } = await layout({ 'rules/no-debugger.yml': rule, 'sgconfig.yml': 'ruleDirs: [rules]\n' });
    await writeFile(path.join(project, 'sgconfig.yml'), await astGrepAdapter.render({ filePlan: planFor('sgconfig.yml', path.join(policy, 'sgconfig.yml')), outputDirectory: project }));
    await writeFile(path.join(project, 'a.js'), 'debugger\n');
    const { stdout } = await execFileAsync(AST_GREP, ['scan', '--json=compact', 'a.js'], { cwd: project }).catch(err => err);
    assert.deepEqual(JSON.parse(stdout).map((/** @type {{ ruleId: string }} */ match) => match.ruleId), ['no-debugger']);
  });
});

describe('tsconfig adapter', () => {
  it('extends the policy tsconfig through real tsc', { skip: noTsc && 'typescript not installed' }, async () => {
    const { policy, project } = await layout({ 'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true } }) });
    const stub = await tsconfigAdapter.render({ filePlan: planFor('tsconfig.json', path.join(policy, 'tsconfig.json')), outputDirectory: project });
    await writeFile(path.join(project, 'tsconfig.json'), stub);
    await writeFile(path.join(project, 'a.ts'), 'export {}\n');
    const { stdout } = await execFileAsync(TSC, ['--showConfig'], { cwd: project });
    assert.equal(JSON.parse(stdout).compilerOptions.strict, true);
  });
});
