import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ESLint } from 'eslint';

import { voxpelli } from '../index.js';

/**
 * @import { Linter } from 'eslint'
 */

const PACKAGE_JSON = '{\n      "name": "fixture",\n  "version": "1.0.0"\n}\n';
const JS = 'export function f () {\n      return 1;\n}\n';

/**
 * @param {Linter.Config[]} overrides
 * @param {string} code
 * @param {string} filePath
 * @returns {Promise<Linter.LintMessage[]>}
 */
async function lint (overrides, code, filePath) {
  const eslint = new ESLint({
    overrideConfig: [...voxpelli(), ...overrides],
    overrideConfigFile: true,
  });
  const [result] = await eslint.lintText(code, { filePath });
  assert.ok(result);
  assert.strictEqual(result.fatalErrorCount, 0, JSON.stringify(result.messages));
  return result.messages;
}

/** @returns {Map<string, string>} One rule from every plugin the config registers */
function oneRulePerPlugin () {
  /** @type {Map<string, string>} */
  const rules = new Map();
  for (const config of voxpelli()) {
    const plugins = Object.entries(config.plugins || {});
    for (const [name, plugin] of plugins) {
      const rule = Object.entries(plugin.rules || {}).find(([, value]) => !value.meta?.deprecated);
      if (rule && !rules.has(name)) rules.set(name, `${name}/${rule[0]}`);
    }
  }
  return rules;
}

describe('rule overrides without files', () => {
  const rules = oneRulePerPlugin();

  it('covers every bundled plugin', () => {
    for (const name of ['@stylistic', '@typescript-eslint', 'jsdoc', 'mocha', 'n', 'package-json', 'unicorn']) {
      assert.ok(rules.has(name), `no rule found for "${name}"`);
    }
  });

  for (const ruleId of rules.values()) {
    it(`can turn on ${ruleId} for all files`, async () => {
      /** @type {Linter.Config[]} */
      const overrides = [{ rules: { [ruleId]: 'warn' } }];
      await lint(overrides, PACKAGE_JSON, 'package.json');
      await lint(overrides, JS, 'index.js');
    });
  }

  it('applies the override to JavaScript but not to package.json', async () => {
    /** @type {Linter.Config[]} */
    const overrides = [{ rules: { '@stylistic/indent': ['error', 2] } }];
    const js = await lint(overrides, JS, 'index.js');
    assert.ok(js.some(message => message.ruleId === '@stylistic/indent'));
    const json = await lint(overrides, PACKAGE_JSON, 'package.json');
    assert.deepEqual(json.filter(message => message.ruleId?.startsWith('@stylistic/')), []);
  });
});
