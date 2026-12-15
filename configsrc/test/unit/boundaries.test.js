import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';

import { relativeSpecifier } from '../../src/ponyfill/adapters/eslint.js';
import { PACKAGE_ROOT } from '../helpers/project.js';

/**
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
async function sourceFiles (dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter(entry => entry.isFile() && entry.name.endsWith('.js')).map(entry => path.join(entry.parentPath, entry.name));
}

const FORBIDDEN = ['node:child_process', 'node:cluster', 'node:dgram', 'node:dns', 'node:http', 'node:http2', 'node:https', 'node:net', 'node:tls', 'node:vm', 'node:worker_threads'];

describe('architecture boundaries', () => {
  it('core and ponyfill import no network, subprocess, worker or code-evaluation modules', async () => {
    for (const file of await sourceFiles(path.join(PACKAGE_ROOT, 'src'))) {
      const text = await readFile(file, 'utf8');
      for (const specifier of FORBIDDEN) {
        assert.ok(!text.includes(`'${specifier}'`), `${path.relative(PACKAGE_ROOT, file)} imports ${specifier}`);
      }
      assert.doesNotMatch(text, /\beval\(|new Function\(|import\(\s*[^'"\s]/, `${file} must not evaluate or dynamically import`);
    }
  });

  it('the portable core performs no writes', async () => {
    for (const file of await sourceFiles(path.join(PACKAGE_ROOT, 'src/core'))) {
      const text = await readFile(file, 'utf8');
      assert.doesNotMatch(text, /\b(writeFile|appendFile|rename|unlink|rm|rmdir|mkdir|symlink|link|copyFile|truncate)\s*\(/, path.relative(PACKAGE_ROOT, file));
    }
  });
});

describe('ESLint adapter import specifiers', () => {
  const cases = [
    ['policy-deps/eslint-config/index.js', './policy-deps/eslint-config/index.js'],
    ['a b/c.js', './a%20b/c.js'],
    ['x#y/z.js', './x%23y/z.js'],
    ["it's/c.js", './it%27s/c.js'],
    ['ö/c.js', './%C3%B6/c.js'],
    ['../shared/c.js', '../shared/c.js'],
  ];
  for (const [relative, expected] of cases) {
    it(`${relative} -> ${expected}`, () => {
      const root = path.resolve('/project');
      assert.equal(relativeSpecifier(root, path.join(root, ...(relative ?? '').split('/'))), expected);
    });
  }
});
