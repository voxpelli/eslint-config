import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import {
  access, mkdir, readFile, symlink,
} from 'node:fs/promises';
import {
  after, before, describe, it,
} from 'node:test';

import { LspClient } from './helpers/lsp-client.js';
import {
  makeProject, PACKAGE_ROOT, removeProject, runCli,
} from '../helpers/project.js';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

const ESLINT_CONFIG_DIR = path.resolve(process.env['CONFIGSRC_ESLINT_CONFIG_DIR'] ?? path.join(PACKAGE_ROOT, '..'));
const PROPOSED_MANIFEST = path.join(PACKAGE_ROOT, 'docs/proposals/eslint-config/.config-src');

/** @type {string|undefined} */
let serverBin;
try {
  serverBin = path.join(path.dirname(require.resolve('vscode-langservers-extracted/package.json')), 'bin/vscode-eslint-language-server');
  await access(path.join(ESLINT_CONFIG_DIR, 'node_modules/eslint/package.json'));
} catch {
  serverBin = undefined;
}
const skip = serverBin ? false : 'vscode-langservers-extracted or the eslint-config dependencies are not installed';

const SOURCE = "import fs from 'node:fs'\nvar unused = 1;\nexport function read (path) { return fs.readFileSync(path,'utf8') }\n";
const FILES = {
  '.gitignore': 'policy-deps/\n',
  'package.json': `${JSON.stringify({ name: 'lsp-fixture', 'private': true, type: 'module', version: '1.0.0' }, undefined, 2)}\n`,
  'src/index.js': SOURCE,
};

/**
 * Settings the vscode-eslint server requests via workspace/configuration. The
 * server binary is the one shipped by vscode-langservers-extracted; ESLint is the
 * library installed with @voxpelli/eslint-config (nodePath), as an editor would find it.
 *
 * @param {string} root
 */
const settingsFor = (root) => ({
  codeAction: { disableRuleComment: { enable: true, location: 'separateLine' }, showDocumentation: { enable: false } },
  codeActionOnSave: { enable: false, mode: 'all' },
  // Not the experimental FlatESLint path: ESLint 10 no longer exports FlatESLint from
  // eslint/use-at-your-own-risk, and this (2024) server then silently disables validation.
  // Loaded as plain 'eslint', the server detects flat config from ESLint.configType.
  experimental: { useFlatConfig: false },
  format: false,
  nodePath: path.join(ESLINT_CONFIG_DIR, 'node_modules'),
  onIgnoredFiles: 'off',
  options: {},
  problems: { shortenToSingleLine: false },
  quiet: false,
  rulesCustomizations: [],
  run: 'onType',
  useESLintClass: false,
  useFlatConfig: true,
  validate: 'on',
  workingDirectory: { mode: 'location' },
  workspaceFolder: { name: path.basename(root), uri: pathToFileURL(root).href },
});

/**
 * Launches the real server in an isolated root, opens src/index.js and returns the
 * first diagnostics publication for that exact document version.
 *
 * @param {string} root
 * @param {string} [text]
 * @returns {Promise<{ diagnostics: string[], log: Record<string, unknown> }>}
 */
async function lspDiagnostics (root, text = SOURCE) {
  if (!serverBin) throw new Error('server binary not installed');
  const client = new LspClient(process.execPath, [serverBin, '--stdio'], {
    cwd: root,
    onRequest: (method, params) => method === 'workspace/configuration' ? params.items.map(() => settingsFor(root)) : null,
  });
  try {
    const init = await client.request('initialize', {
      capabilities: { general: { positionEncodings: ['utf-16'] }, textDocument: { diagnostic: { dynamicRegistration: false }, publishDiagnostics: {} }, workspace: { configuration: true } },
      processId: process.pid,
      rootUri: pathToFileURL(root).href,
      workspaceFolders: [{ name: 'fixture', uri: pathToFileURL(root).href }],
    });
    client.notify('initialized', {});
    const uri = pathToFileURL(path.join(root, 'src/index.js')).href;
    client.notify('textDocument/didOpen', { textDocument: { languageId: 'javascript', text, uri, version: 1 } });
    // Negotiated mode: pull (textDocument/diagnostic) when the server advertises a
    // diagnosticProvider, otherwise wait for a push publication for this document.
    const pull = Boolean(init.capabilities?.diagnosticProvider);
    /** @type {any[]} */
    const items = pull
      ? (await client.request('textDocument/diagnostic', { textDocument: { uri } })).items
      : (await client.waitFor(item => item.method === 'textDocument/publishDiagnostics' && item.params.uri === uri, 60_000)).params.diagnostics;
    return {
      diagnostics: items
        .map((/** @type {any} */ item) => `${item.range.start.line + 1}:${item.range.start.character + 1} ${item.severity} ${item.code} ${item.message}`)
        .sort(),
      log: { diagnosticMode: pull ? 'pull' : 'push', capabilities: Object.keys(init.capabilities ?? {}).sort(), positionEncoding: init.capabilities?.positionEncoding ?? 'utf-16 (default)', root, serverInfo: init.serverInfo ?? null },
    };
  } finally {
    await client.shutdown();
  }
}

/**
 * Same document via the ESLint CLI (saved bytes), for comparison.
 *
 * @param {string} root
 * @returns {Promise<string[]>}
 */
async function cliDiagnostics (root) {
  const bin = path.join(ESLINT_CONFIG_DIR, 'node_modules/eslint/bin/eslint.js');
  let stdout;
  try {
    ({ stdout } = await execFileAsync(process.execPath, [bin, '--format', 'json', 'src/index.js'], { cwd: root }));
  } catch (err) {
    stdout = /** @type {{ stdout: string }} */ (err).stdout;
  }
  const severity = { '1': 2, '2': 1 }; // ESLint warn/error -> LSP Warning(2)/Error(1)
  return JSON.parse(stdout)[0].messages
    .map((/** @type {any} */ item) => `${item.line}:${item.column} ${severity[/** @type {1|2} */ (item.severity)]} ${item.ruleId} ${item.message}`)
    .sort();
}

describe('ordinary editor integration: vscode-eslint language server finds the materialized config', { skip }, () => {
  /** @type {string} */
  let baseline;
  /** @type {string} */
  let materialized;

  before(async () => {
    baseline = await makeProject({ ...FILES, 'eslint.config.mjs': "export { default } from '@voxpelli/eslint-config';\n" });
    await mkdir(path.join(baseline, 'node_modules/@voxpelli'), { recursive: true });
    await symlink(ESLINT_CONFIG_DIR, path.join(baseline, 'node_modules/@voxpelli/eslint-config'));

    materialized = await makeProject({
      ...FILES,
      '.config-src': 'version = 1\nroot = true\nextends = "./policy-deps/eslint-config/.config-src"\n',
      'policy-deps/eslint-config/.config-src': await readFile(PROPOSED_MANIFEST, 'utf8'),
    });
    await symlink(path.join(ESLINT_CONFIG_DIR, 'index.js'), path.join(materialized, 'policy-deps/eslint-config/index.js'));
    const result = await runCli(['sync', '--root', materialized, '--allow-read', ESLINT_CONFIG_DIR]);
    assert.equal(result.code, 0, result.stderr);
  });

  after(async () => {
    await removeProject(baseline);
    await removeProject(materialized);
  });

  it('publishes the same diagnostics for the same saved bytes as the baseline and as the CLI', async (t) => {
    const [lspBaseline, lspMaterialized, cli] = await Promise.all([lspDiagnostics(baseline), lspDiagnostics(materialized), cliDiagnostics(materialized)]);
    t.diagnostic(`server: ${JSON.stringify(lspMaterialized.log)}`);
    assert.ok(lspMaterialized.diagnostics.length >= 3, `expected findings, got ${JSON.stringify(lspMaterialized.diagnostics)}`);
    assert.deepEqual(lspMaterialized.diagnostics, lspBaseline.diagnostics);
    assert.deepEqual(lspMaterialized.diagnostics, cli);
  });

  it('unsaved buffer content is linted with the same materialized policy', async () => {
    const edited = "export const ok = 'yes';\nvar bad = 2;\n";
    const [a, b] = await Promise.all([lspDiagnostics(baseline, edited), lspDiagnostics(materialized, edited)]);
    assert.ok(b.diagnostics.some(item => item.includes('no-var')));
    assert.deepEqual(b.diagnostics, a.diagnostics);
  });
});
