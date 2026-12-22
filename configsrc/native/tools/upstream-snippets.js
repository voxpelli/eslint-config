// The code snippets of upstream rule tests: ESLint's own (tests/lib/rules/<rule>.js in eslint/eslint,
// MIT) at the tag of the ESLint version installed, and those of eslint-plugin-n, eslint-plugin-promise
// and ESLint Stylistic at the versions neostandard installs (MIT, ISC and MIT). A test file is
// fetched once into .work/upstream-tests/<name@tag>/ (a cache; nothing is vendored) and parsed,
// never run: every `code` string, and every plain string in a valid/invalid array, is a snippet.
// Stylistic's tests are TypeScript, parsed with the TypeScript parser neostandard installs, and
// mostly write code in `$` templates, which are unindented as their test runner does.
//
// Used by tools/upstream-tests.js (the ports) and experiments/scope/compare.mjs (the scope model).

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { Linter } from 'eslint';

import { NATIVE_DIR } from './differential.js';

const version = /** @type {{ version: string }} */ (createRequire(import.meta.url)('eslint/package.json')).version;
export const tag = `v${version}`;
const cacheDir = path.join(NATIVE_DIR, '.work/upstream-tests', tag);
const neostandardRequire = createRequire(createRequire(import.meta.url).resolve('neostandard'));

/**
 * The installed version of a package neostandard depends on, read from the package.json above
 * its entry point (some packages do not export their package.json).
 *
 * @param {string} name
 * @returns {Promise<string>}
 */
async function versionOf (name) {
  let dir = path.dirname(neostandardRequire.resolve(name));
  for (;;) {
    const manifest = await readFile(path.join(dir, 'package.json'), 'utf8').then(text => /** @type {{ name?: string, version?: string }} */ (JSON.parse(text))).catch(() => {});
    if (manifest?.name === name && manifest.version) return manifest.version;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`no package.json found for ${name}`);
    dir = parent;
  }
}

/**
 * Where each rule's tests live, by rule-name prefix: '' is ESLint's core rules. `files` are tried in
 * order.
 *
 * @type {Array<{ prefix: string, name: string, repo: string, tag: string, cache: string, files: (rule: string) => string[], ts?: boolean }>}
 */
export const SOURCES = [
  { cache: cacheDir, files: rule => [`tests/lib/rules/${rule}.js`], name: 'eslint', prefix: '', repo: 'eslint/eslint', tag },
];
for (const source of [
  { files: (/** @type {string} */ rule) => [`tests/lib/rules/${rule}.js`], name: 'eslint-plugin-n', prefix: 'n/', repo: 'eslint-community/eslint-plugin-n' },
  { files: (/** @type {string} */ rule) => [`__tests__/${rule}.js`], name: 'eslint-plugin-promise', prefix: 'promise/', repo: 'eslint-community/eslint-plugin-promise' },
  { files: (/** @type {string} */ rule) => [`packages/eslint-plugin/rules/${rule}/${rule}._js_.test.ts`, `packages/eslint-plugin/rules/${rule}/${rule}.test.ts`], name: '@stylistic/eslint-plugin', prefix: '@stylistic/', repo: 'eslint-stylistic/eslint-stylistic', ts: true },
]) {
  const pluginTag = `v${await versionOf(source.name)}`;
  SOURCES.push({ ...source, cache: path.join(NATIVE_DIR, '.work/upstream-tests', `${source.name.replaceAll('/', '__')}@${pluginTag}`), tag: pluginTag });
}
const tsParser = await import(pathToFileURL(neostandardRequire.resolve('@typescript-eslint/parser')).href);

/**
 * @param {string} rule
 */
export const sourceOf = rule => SOURCES.find(source => source.prefix === '' ? !rule.includes('/') : rule.startsWith(source.prefix));
const linter = new Linter();

/**
 * A string literal's value, or a template's when it has no substitutions.
 *
 * @param {any} node
 * @returns {string|undefined}
 */
const textOf = node => {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
  if (node?.type === 'TaggedTemplateExpression' && ['$', 'unindent'].includes(node.tag?.name) && node.quasi.expressions.length === 0) {
    return unindent(node.quasi.quasis[0].value.cooked);
  }
};

/**
 * eslint-vitest-rule-tester's unindent, which ESLint Stylistic's tests use as `$`: drops leading and
 * trailing blank lines and the indentation common to the other lines.
 *
 * @param {string} text
 * @returns {string}
 */
function unindent (text) {
  const lines = text.split('\n');
  const blank = lines.map(line => /^\s*$/.test(line));
  const indent = Math.min(...lines.filter((_, index) => !blank[index]).map(line => (/^\s*/.exec(line)?.[0].length ?? 0)));
  let head = 0;
  while (head < lines.length && blank[head]) head++;
  let tail = 0;
  while (tail < lines.length - head && blank[lines.length - tail - 1]) tail++;
  return lines.slice(head, lines.length - tail).map(line => line.slice(indent)).join('\n');
}

/**
 * Every `code` string (and every plain string in a valid/invalid array) in a test file, found by
 * walking its syntax tree.
 *
 * @param {string} source
 * @param {boolean} [ts] parse as TypeScript
 * @returns {string[]}
 */
export function codesOf (source, ts = false) {
  /** @type {unknown} */
  let ast;
  linter.verify(source, {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', ...(ts && { parser: tsParser }) },
    plugins: { upstream: { rules: { ast: { create: (context) => { ast = context.sourceCode.ast; return {}; } } } } },
    rules: { 'upstream/ast': 'error' },
  });
  /** @type {Set<string>} */
  const codes = new Set();
  /**
   * @param {any} node
   * @param {any} [parent]
   */
  const visit = (node, parent) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child, parent);
      return;
    }
    if (node.type === 'Property' && !node.computed && (node.key.name ?? node.key.value) === 'code') {
      const code = textOf(node.value);
      if (code !== undefined) codes.add(code);
    }
    if (node.type === 'ArrayExpression' && parent?.type === 'Property' && ['invalid', 'valid'].includes(parent.key?.name)) {
      for (const element of node.elements) {
        const code = textOf(element);
        if (code !== undefined) codes.add(code);
      }
    }
    for (const [key, child] of Object.entries(node)) {
      if (!['comments', 'loc', 'parent', 'range', 'tokens'].includes(key)) visit(child, node);
    }
  };
  visit(ast);
  return [...codes];
}

/**
 * @param {string} rule a rule name, core or from a covered plugin
 * @returns {Promise<string>}
 */
export async function testFileOf (rule) {
  const source = sourceOf(rule);
  if (!source) throw new Error(`no upstream tests known for ${rule}`);
  const name = rule.slice(source.prefix.length);
  const file = path.join(source.cache, `${name}.${source.ts ? 'ts' : 'js'}`);
  try {
    return await readFile(file, 'utf8');
  } catch {}
  let response;
  for (const candidate of source.files(name)) {
    response = await fetch(`https://raw.githubusercontent.com/${source.repo}/${source.tag}/${candidate}`);
    if (response.ok) break;
  }
  if (!response?.ok) throw new Error(`fetching ${source.name}'s tests for ${rule} at ${source.tag}: HTTP ${response?.status}`);
  const text = await response.text();
  await mkdir(source.cache, { recursive: true });
  await writeFile(file, text);
  return text;
}
