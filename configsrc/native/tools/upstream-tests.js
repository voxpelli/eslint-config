// ESLint's own rule tests as an independent corpus for the ports.
//
// The rule tests in <distribution>/rule-tests/ were written next to the ports, so they test what
// their authors thought of. ESLint's own tests (tests/lib/rules/<rule>.js in eslint/eslint, MIT)
// were not. This fetches them for every core rule a distribution ports, at the tag of the ESLint
// version installed, into .work/upstream-tests/<tag>/ (a cache; nothing is vendored), extracts
// every `code` string statically (the files are parsed, never run), and lints each snippet with
// ESLint under the distribution's own config and with the distribution's ports for that rule.
// ESLint stays the referee: the tests' own expectations and options are ignored, only their code
// is used. Lines and counts are compared, as in rule-tests.js.
//
// <distribution>/upstream-gaps.yml holds, per ESLint rule, on how many snippets its ports report
// more than ESLint on some line (over) and fewer on some line (miss); a snippet can be both. It is
// a ratchet: the run fails when a count rises, and when one falls, so the file is kept current
// with --write. Differing snippets with an inline /* global */ or /* eslint */ comment, or that
// tree-sitter parses with an ERROR node, are also counted, as a likely cause, not an exemption.
// The plugin rules of eslint-plugin-n, eslint-plugin-promise and ESLint Stylistic are read the same
// way, from their own repositories at the version neostandard installs (MIT, ISC and MIT).
// Stylistic's tests are TypeScript, parsed with the TypeScript parser neostandard installs, and
// mostly write code in `$` templates, which are unindented as their test runner does. It needs the
// network on first run per tag and is not part of `npm run check`.
//
// Usage: node tools/upstream-tests.js [--layer neostandard] [--write] [--show <rule>]

import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { parseArgs } from 'node:util';
import {
  mkdir, mkdtemp, readFile, rm, writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

import { Linter } from 'eslint';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

import { layerNamed } from './layers.js';
import {
  loadPortedRules, NATIVE_DIR, runAstGrep, runEslint,
} from './differential.js';

const run = promisify(execFile);
const { values } = parseArgs({ options: { layer: { type: 'string' }, show: { type: 'string' }, write: { type: 'boolean' } } });
const layer = layerNamed(values.layer ?? 'neostandard');
const REPO_ROOT = path.resolve(NATIVE_DIR, '../..');
const AST_GREP = path.join(NATIVE_DIR, 'node_modules/.bin/ast-grep');
const DPRINT = path.join(NATIVE_DIR, 'node_modules/.bin/dprint');
const version = /** @type {{ version: string }} */ (createRequire(import.meta.url)('eslint/package.json')).version;
const tag = `v${version}`;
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
    const manifest = await readFile(path.join(dir, 'package.json'), 'utf8').then(text => /** @type {{ name?: string, version?: string }} */ (JSON.parse(text))).catch(() => undefined);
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
const SOURCES = [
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
const sourceOf = rule => SOURCES.find(source => source.prefix === '' ? !rule.includes('/') : rule.startsWith(source.prefix));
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
  return undefined;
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
function codesOf (source, ts = false) {
  /** @type {unknown} */
  let ast;
  linter.verify(source, {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', ...(ts ? { parser: tsParser } : {}) },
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
async function testFileOf (rule) {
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

/** @param {string} code */
async function parsesWithError (code) {
  const { stderr, stdout } = await run(AST_GREP, ['run', '-p', code, '-l', 'js', '--debug-query=cst'], { maxBuffer: 64 * 1024 * 1024 }).catch((/** @type {{ stdout?: string, stderr?: string }} */ err) => ({ stderr: err.stderr ?? '', stdout: err.stdout ?? '' }));
  return /\bERROR\b/.test(stdout + stderr);
}

const ports = (await loadPortedRules(undefined, layer.dir)).filter(port => port.file.startsWith('rules/'));
const rules = [...new Set(ports.map(port => port.eslint))].filter(rule => sourceOf(rule)).toSorted();

await mkdir(path.join(NATIVE_DIR, '.work/upstream-tests'), { recursive: true });
const workDir = await mkdtemp(path.join(NATIVE_DIR, '.work/upstream-tests', 'run-'));
/** @type {Map<string, { rule: string, code: string }>} */
const written = new Map();
for (const rule of rules) {
  for (const [index, code] of codesOf(await testFileOf(rule), sourceOf(rule)?.ts).entries()) {
    const file = path.join(workDir, rule.replaceAll('/', '__'), `${index}.js`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, code.endsWith('\n') ? code : `${code}\n`);
    written.set(file, { code, rule });
  }
}
// Ports that check dprint's output (metadata.corpus "formatted") are compared on the snippets as
// the distribution's dprint formats them, as the differential does; a snippet dprint cannot format
// is skipped.
const formattedRules = rules.filter(rule => ports.filter(port => port.eslint === rule).every(port => port.corpus === 'formatted'));
let unformattable = 0;
if (formattedRules.length) {
  await writeFile(path.join(workDir, 'dprint.json'), `${JSON.stringify({ 'extends': path.relative(workDir, path.join(layer.dir, 'dprint.json')).split(path.sep).join('/'), includes: formattedRules.map(rule => `${rule.replaceAll('/', '__')}/**/*.js`) })}\n`);
  const { stderr } = await run(DPRINT, ['fmt'], { cwd: workDir, maxBuffer: 64 * 1024 * 1024 }).catch((/** @type {{ stderr?: string }} */ err) => ({ stderr: err.stderr ?? '' }));
  for (const failed of stderr.matchAll(/^Error formatting (\S+)\./gm)) {
    const file = path.resolve(workDir, failed[1] ?? '');
    if (written.delete(file)) unformattable++;
  }
  for (const [file, entry] of written) {
    if (formattedRules.includes(entry.rule)) entry.code = await readFile(file, 'utf8');
  }
}
const files = written.keys().toArray();
const eslint = await runEslint(files, rules, layer.config);
const astGrep = await runAstGrep(files, new Map(ports.filter(port => rules.includes(port.eslint)).map(port => [port.id, port])), layer.dir);

/** @param {Map<string, Map<string, number>>} findings @param {string} rule @param {string} relative */
const linesOf = (findings, rule, relative) => (findings.get(rule) ?? new Map()).entries().filter(([key]) => key.startsWith(`${relative}:`)).map(([key, count]) => `${key.slice(relative.length + 1)}×${count}`).toArray().toSorted().join(' ');
/**
 * @param {Map<string, number>} map
 * @returns {number} the reports on all lines
 */
const totalOf = map => map.values().reduce((acc, count) => acc + count, 0);

/**
 * @param {string} lines as linesOf gives them
 * @returns {Map<string, number>} line to count
 */
const countsOf = lines => new Map(lines.split(' ').filter(Boolean).map(word => {
  const [line = '', count = '0'] = word.split('×', 2);
  return /** @type {[string, number]} */ ([line, Number(count)]);
}));

// A snippet counts as an over-report when the ports report more than ESLint on any line, and as a
// miss when they report less on any line, so one snippet can be both. Except "line": the same number
// of reports, one each, on another line (ast-grep reports a node from its first line, and cannot anchor on an
// operator token as ESLint does); counted on its own, never as over or miss. "directive" (an inline
// /* global */ or /* eslint */ comment the ports cannot read) and "parser" (tree-sitter parses
// the snippet with an ERROR node) mark why a differing snippet may differ; they do not exempt it.
/** @type {Record<string, { over: number, miss: number, line: number, directive: number, parser: number }>} */
const counts = {};
let checked = 0;
let formattedChecked = 0;
let formattedReported = 0;
for (const [file, { code, rule }] of written) {
  const relative = path.relative(REPO_ROOT, file);
  if (eslint.unparsable.includes(file) || eslint.unparsable.includes(relative)) continue;
  checked++;
  const fromEslint = linesOf(eslint.findings, rule, relative);
  const fromPorts = linesOf(astGrep, rule, relative);
  if (formattedRules.includes(rule)) {
    formattedChecked++;
    if (fromEslint) formattedReported++;
  }
  if (fromEslint === fromPorts) continue;
  const eslintCounts = countsOf(fromEslint);
  const portCounts = countsOf(fromPorts);
  const lines = new Set([...eslintCounts.keys(), ...portCounts.keys()]);
  // One report each, so a false report and a missed one cannot cancel out as a "line".
  const moved = totalOf(eslintCounts) === 1 && totalOf(portCounts) === 1;
  const over = !moved && [...lines].some(line => (portCounts.get(line) ?? 0) > (eslintCounts.get(line) ?? 0));
  const miss = !moved && [...lines].some(line => (portCounts.get(line) ?? 0) < (eslintCounts.get(line) ?? 0));
  const directive = /\/\*\s*(?:global|globals|eslint)\b/.test(code);
  const parser = await parsesWithError(code);
  const entry = (counts[rule] ??= { directive: 0, line: 0, miss: 0, over: 0, parser: 0 });
  if (over) entry.over++;
  if (miss) entry.miss++;
  if (moved) entry.line++;
  if (directive) entry.directive++;
  if (parser) entry.parser++;
  if (values.show === rule) console.log(`${[over && 'over', miss && 'miss', moved && 'line', directive && 'directive', parser && 'parser'].filter(Boolean).join(', ')}: ESLint [${fromEslint}], ports [${fromPorts}]\n    ${code.trim().replaceAll('\n', '\n    ')}`);
}
await rm(workDir, { force: true, recursive: true });

const sum = (/** @type {'over'|'miss'|'line'|'directive'|'parser'} */ kind) => Object.values(counts).reduce((acc, entry) => acc + entry[kind], 0);
const overRules = Object.values(counts).filter(entry => entry.over > 0).length;
const pluginTags = Object.fromEntries(SOURCES.filter(source => source.prefix).map(source => [source.name, source.tag]));
console.log(`ESLint ${tag} and ${Object.entries(pluginTags).map(([name, pluginTag]) => `${name} ${pluginTag}`).join(', ')} rule tests, ${rules.length} rules, ${checked} snippets: the ports over-report on ${sum('over')} snippets (in ${overRules} rules) and miss on ${sum('miss')}; ${sum('line')} more have as many reports as ESLint on other lines; the ${formattedRules.length} rules whose ports check dprint output were compared on ${formattedChecked} formatted snippets, ${formattedReported} of which ESLint still reports (${unformattable} skipped: dprint cannot format them); of the snippets that differ, ${sum('directive')} carry inline directives and ${sum('parser')} do not parse in tree-sitter`);

const gapsFile = path.join(layer.dir, 'upstream-gaps.yml');
const header = `# Per ESLint rule, how many snippets from its own rule tests (ESLint ${tag}'s, or the plugin's at the tag below) the ports over-report on\n# (more reports than ESLint on some line) and miss on (fewer on some line); a snippet can be both.\n# line counts snippets with as many reports as ESLint, on other lines.\n# directive and parser count differing snippets with an inline /* global */ or /* eslint */ comment,\n# or a tree-sitter parse error. tools/upstream-tests.js; a ratchet: a run fails on any change.\n`;
const sorted = Object.fromEntries(Object.entries(counts).toSorted(([a], [b]) => a.localeCompare(b)).map(([rule, entry]) => [rule, Object.fromEntries(Object.entries(entry).filter(([, count]) => count > 0))]));
if (values.write) {
  await writeFile(gapsFile, `${header}${stringifyYaml({ plugins: pluginTags, rules: sorted, tag })}`);
  console.log(`wrote ${path.relative(NATIVE_DIR, gapsFile)}`);
} else {
  const recorded = parseYaml(await readFile(gapsFile, 'utf8').catch(() => 'rules: {}'));
  const before = JSON.stringify(recorded?.rules ?? {});
  const now = JSON.stringify(sorted);
  if (recorded?.tag !== tag || JSON.stringify(recorded?.plugins ?? {}) !== JSON.stringify(pluginTags) || before !== now) {
    for (const rule of new Set([...Object.keys(recorded?.rules ?? {}), ...Object.keys(sorted)])) {
      const was = JSON.stringify(recorded?.rules?.[rule] ?? {});
      const is = JSON.stringify(sorted[rule] ?? {});
      if (was !== is) console.error(`${rule}: recorded ${was}, now ${is}`);
    }
    console.error(`upstream-gaps.yml is not current (recorded for ${recorded?.tag}); fix the ports or rerun with --write`);
    process.exitCode = 1;
  }
}
