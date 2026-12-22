// The ports' own rule tests: <distribution>/rule-tests/<id>-test.yml, run by `ast-grep test`.
//
// `ast-grep test` checks a port against its test cases only, so this script checks the cases
// against ESLint, which keeps the tests an ESLint oracle after ESLint is gone:
// - every `invalid` case is reported by the ESLint rule the port names (metadata.eslint), on
//   the same lines as the distribution's ast-grep ports for that rule report it;
// - every `valid` case is reported by neither;
// - every case parses;
// - every port the distribution ships from its own rules/ has a test file with at least one
//   valid and one invalid case, and every test file names such a port. A file is named after the
//   port's directory under rules/ (`n/no-path-concat` is n__no-path-concat-test.yml), with the id
//   inside, and
//   nested directories are an error, so no test can go unread.
// A case is linted as a file whose extension comes from the port's `files` globs (.js when it
// runs on .js files, else the first glob's), under the distribution's own ESLint config.
// Split ports (`x` and `x--suffix`, one ESLint rule) are compared together: a case valid for one
// must be clean for its siblings too.
//
// Known differences go in <distribution>/rule-divergences.yml instead, one entry per snippet, with
// the number of findings each tool gives it and a verdict. They are checked the same way: an entry
// fails once either count changes, so a fixed port moves its snippet into the port's test file.
// A case that parses only as a CommonJS script (the differential's retry) is counted and reported:
// neostandard parses every file as a module, so its users get a parse error there instead.
// `ast-grep test` runs without snapshots: they would pin the port's own columns and labels, which
// nothing compares with ESLint.
//
// --parens is the parenthesis sweep: instead of the cases themselves it checks variants of every
// case with one expression wrapped in one or two pairs of parentheses, keeping only variants whose
// syntax tree is the original's (so no directive, optional chain or `new` callee changes meaning).
// ESTree has no node for parentheses, so ESLint's rules mostly look through them, and the ports
// must too: every variant must get the same lines from ESLint and the ports, reported or not.
// Variants recorded in rule-divergences.yml are skipped. Ports not yet clean are listed in
// <distribution>/paren-gaps.yml, a ratchet: the sweep fails when an unlisted port disagrees or a
// listed one has become clean (--show-gaps prints the listed ports' disagreements instead). It is
// the acceptance check for a port fix.
//
// Usage: node tools/rule-tests.js [--layer neostandard|voxpelli-nostyle] [--only id,id] [--parens [--show-gaps]]

import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  mkdir, mkdtemp, readdir, readFile, rm, writeFile,
} from 'node:fs/promises';

import { Linter } from 'eslint';
import { parse as parseYaml } from 'yaml';

import { layerNamed } from './layers.js';
import {
  loadPortedRules, NATIVE_DIR, runAstGrep, runEslint,
} from './differential.js';

const { values } = parseArgs({ options: { layer: { type: 'string' }, only: { type: 'string' }, parens: { type: 'boolean' }, 'show-gaps': { type: 'boolean' } } });
const names = values.layer ? [values.layer] : ['neostandard', 'voxpelli-nostyle'];
const only = values.only ? new Set(values.only.split(',')) : undefined;

/** @type {string[]} */
const failures = [];
let cases = 0;
let divergences = 0;
/** @type {string[]} */
const scriptOnly = [];
const VERDICTS = new Set(['port misses', 'port over-reports', 'pending maintainer', 'accepted improvement', 'engine defect']);
/** @type {string[]} */
const runDirs = [];
let variantsChecked = 0;
// ESLint's own parser (espree), reached through its Linter, which reads the code as ESLint will.
const linter = new Linter();
let knownGapVariants = 0;

/**
 * @param {string} code
 * @param {'module'|'script'} [sourceType] the original's, for a variant
 * @returns {{ ast: unknown, sourceType: 'module'|'script' }|undefined}
 */
const parseJs = (code, sourceType) => {
  for (const type of sourceType ? [sourceType] : /** @type {const} */ (['module', 'script'])) {
    /** @type {unknown} */
    let ast;
    const messages = linter.verify(code, {
      languageOptions: { ecmaVersion: 'latest', sourceType: type },
      plugins: { sweep: { rules: { ast: { create: (context) => { ast = context.sourceCode.ast; return {}; } } } } },
      rules: { 'sweep/ast': 'error' },
    });
    if (ast && messages.every(message => !message.fatal)) return { ast, sourceType: type };
  }
};
/** @param {unknown} ast */
const shapeOf = ast => JSON.stringify(ast, (key, value) => (['comments', 'end', 'loc', 'parent', 'range', 'start', 'tokens'].includes(key) ? undefined : (typeof value === 'bigint' ? `${value}n` : value)));

/**
 * Every variant of the code with one expression in one or two pairs of parentheses whose
 * syntax tree is the original's.
 *
 * @param {string} code
 * @returns {string[]}
 */
const parenVariants = (code) => {
  const parsed = parseJs(code);
  if (!parsed) return [];
  const shape = shapeOf(parsed.ast);
  /** @type {Set<string>} */
  const variants = new Set();
  /** @param {unknown} node */
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    const { range, type } = /** @type {{ range?: [number, number], type?: string }} */ (node);
    if (range && type && (type.endsWith('Expression') || ['Identifier', 'Literal', 'TemplateLiteral'].includes(type))) {
      for (const depth of [1, 2]) {
        const variant = `${code.slice(0, range[0])}${'('.repeat(depth)}${code.slice(...range)}${')'.repeat(depth)}${code.slice(range[1])}`;
        const reparsed = parseJs(variant, parsed.sourceType);
        if (reparsed && shapeOf(reparsed.ast) === shape) variants.add(variant);
      }
    }
    for (const [key, child] of Object.entries(node)) if (!['comments', 'loc', 'parent', 'range', 'tokens'].includes(key)) visit(child);
  };
  visit(parsed.ast);
  return [...variants];
};

for (const name of names) {
  const layer = layerNamed(name);
  const testDir = path.join(layer.dir, 'rule-tests');
  const ports = (await loadPortedRules(undefined, layer.dir)).filter(port => port.file.startsWith('rules/'));
  const byId = new Map(ports.map(port => [port.id, port]));
  /** @param {string} id */
  const fileOf = (id) => {
    const port = byId.get(id);
    return `${port ? path.basename(path.dirname(port.file)) : id.replaceAll('/', '__')}-test.yml`;
  };

  /** @type {Map<string, { valid: string[], invalid: string[] }>} */
  const tests = new Map();
  const entries = await readdir(testDir, { withFileTypes: true }).catch(() => []);
  const nested = entries.filter(entry => entry.isDirectory() && entry.name !== '__snapshots__');
  for (const entry of nested) failures.push(`${name}/rule-tests/${entry.name}/: test files go directly in rule-tests/, named after the port's directory`);
  const testFiles = entries.filter(entry => entry.isFile() && entry.name.endsWith('-test.yml')).map(entry => entry.name).toSorted();
  for (const entry of testFiles) {
    const test = parseYaml(await readFile(path.join(testDir, entry), 'utf8'));
    if (byId.has(test.id) && fileOf(test.id) !== entry) failures.push(`${name}/rule-tests/${entry}: a test for ${test.id} goes in rule-tests/${fileOf(test.id)}`);
    if (!byId.has(test.id)) failures.push(`${name}/rule-tests/${entry}: no port ${test.id} in ${name}/rules`);
    tests.set(test.id, { invalid: test.invalid ?? [], valid: test.valid ?? [] });
  }
  for (const port of ports) {
    const test = tests.get(port.id);
    if (!test?.valid.length || !test.invalid.length) failures.push(`${name}: port ${port.id} needs rule-tests/${fileOf(port.id)} with at least one valid and one invalid case`);
  }

  /** @type {Array<{ id: string, code: string, eslint: number, port: number, verdict: string }>} */
  const registry = parseYaml(await readFile(path.join(layer.dir, 'rule-divergences.yml'), 'utf8').catch(() => '[]')) ?? [];
  for (const [index, entry] of registry.entries()) {
    if (!byId.has(entry.id)) failures.push(`${name}/rule-divergences.yml [${index}]: no port ${entry.id} in ${name}/rules`);
    if (!VERDICTS.has(entry.verdict)) failures.push(`${name}/rule-divergences.yml [${index}]: verdict must be one of ${[...VERDICTS].join(', ')}`);
    if (entry.eslint === entry.port) failures.push(`${name}/rule-divergences.yml [${index}]: the counts agree, so it is no divergence`);
  }
  /** @type {Map<string, number>} paren-gap port id → disagreeing variants this run */
  const parenGaps = new Map();
  if (values.parens) {
    /** @type {string[]} */
    const listed = parseYaml(await readFile(path.join(layer.dir, 'paren-gaps.yml'), 'utf8').catch(() => '[]')) ?? [];
    for (const id of listed) {
      if (byId.has(id)) parenGaps.set(id, 0);
      else failures.push(`${name}/paren-gaps.yml: no port ${id} in ${name}/rules`);
    }
  }
  if (ports.length === 0) failures.push(`${name}: no ports of its own in ${name}/rules, so there is nothing to test`);

  // A directory per run, so concurrent runs cannot clobber each other's cases.
  await mkdir(path.join(NATIVE_DIR, '.work/rule-tests'), { recursive: true });
  const workDir = await mkdtemp(path.join(NATIVE_DIR, '.work/rule-tests', `${name}-`));
  runDirs.push(workDir);
  /** @type {Map<string, { id: string, kind: 'valid'|'invalid'|'divergence'|'variant', index: number, code: string, expected?: { eslint: number, port: number } }>} */
  const written = new Map();
  for (const [id, test] of tests) {
    const port = byId.get(id);
    if (!port || (only && !only.has(id))) continue;
    const rule = parseYaml(await readFile(path.join(layer.dir, port.file), 'utf8'));
    /** @type {string[]} */
    const globs = rule.files ?? ['**/*.js'];
    const extension = globs.includes('**/*.js') ? '.js' : path.extname(globs[0] ?? '.js');
    for (const kind of /** @type {const} */ (['valid', 'invalid'])) {
      for (const [index, code] of test[kind].entries()) {
        if (values.parens) {
          const recorded = new Set(registry.filter(entry => entry.id === id).map(entry => entry.code.trim()));
          for (const [number, variant] of parenVariants(code).entries()) {
            if (recorded.has(variant.trim())) continue;
            const file = path.join(workDir, id.replaceAll('/', '__'), `${kind}-${index + 1}-${number + 1}${extension}`);
            await mkdir(path.dirname(file), { recursive: true });
            await writeFile(file, variant.endsWith('\n') ? variant : `${variant}\n`);
            written.set(file, { code: variant, id, index, kind: 'variant' });
          }
          continue;
        }
        const file = path.join(workDir, id.replaceAll('/', '__'), `${kind}-${index + 1}${extension}`);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, code.endsWith('\n') ? code : `${code}\n`);
        written.set(file, { code, id, index, kind });
      }
    }
  }
  for (const [index, entry] of registry.entries()) {
    const port = byId.get(entry.id);
    if (!port || values.parens || (only && !only.has(entry.id))) continue;
    const rule = parseYaml(await readFile(path.join(layer.dir, port.file), 'utf8'));
    /** @type {string[]} */
    const globs = rule.files ?? ['**/*.js'];
    const extension = globs.includes('**/*.js') ? '.js' : path.extname(globs[0] ?? '.js');
    const file = path.join(workDir, 'divergences', `${index + 1}${extension}`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, entry.code.endsWith('\n') ? entry.code : `${entry.code}\n`);
    written.set(file, { code: entry.code, expected: { eslint: entry.eslint, port: entry.port }, id: entry.id, index, kind: 'divergence' });
  }
  if (written.size === 0) continue;
  cases += written.size;

  const files = written.keys().toArray();
  const rules = [...new Set(written.values().map(({ id }) => byId.get(id)?.eslint ?? id))];
  const eslint = await runEslint(files, rules, layer.config);
  const astGrep = await runAstGrep(files, new Map(ports.filter(port => rules.includes(port.eslint)).map(port => [port.id, port])), layer.dir);

  for (const [file, { code, expected, id, index, kind }] of written) {
    const where = kind === 'divergence' ? `${name}/rule-divergences.yml [${index}] (${id})` : `${name}/rule-tests/${fileOf(id)} ${kind === 'variant' ? `a variant of a case (${index})` : `${kind}[${index}]`}`;
    const rule = byId.get(id)?.eslint ?? id;
    const relative = path.relative(path.resolve(NATIVE_DIR, '../..'), file);
    if (kind === 'variant') {
      variantsChecked++;
      const fromEslint = linesOf(eslint.findings, rule, relative);
      const fromAstGrep = linesOf(astGrep, rule, relative);
      if (!eslint.unparsable.includes(file) && !eslint.unparsable.includes(relative) && fromEslint !== fromAstGrep) {
        // A variant of a listed port's test case counts towards that port's gap.
        if (parenGaps.has(id) && !values['show-gaps']) {
          knownGapVariants++;
          parenGaps.set(id, (parenGaps.get(id) ?? 0) + 1);
          continue;
        }
        failures.push(`${where}: ESLint ${rule} reports [${fromEslint}], ast-grep [${fromAstGrep}]\n    ${code.trim().replaceAll('\n', '\n    ')}`);
      }
      continue;
    }
    if (eslint.unparsable.includes(file) || eslint.unparsable.includes(relative)) {
      failures.push(`${where}: does not parse\n    ${code.trim().replaceAll('\n', '\n    ')}`);
      continue;
    }
    const fromEslint = linesOf(eslint.findings, rule, relative);
    const fromAstGrep = linesOf(astGrep, rule, relative);
    if (eslint.commonjs.includes(file) || eslint.commonjs.includes(relative)) scriptOnly.push(where);
    if (kind === 'divergence') {
      divergences++;
      /** @param {Map<string, Map<string, number>>} findings */
      const total = (findings) => [...(findings.get(rule) ?? new Map())].filter(([key]) => key.startsWith(`${relative}:`)).reduce((sum, [, count]) => sum + count, 0);
      const now = { eslint: total(eslint.findings), port: total(astGrep) };
      if (now.eslint !== expected?.eslint || now.port !== expected.port) {
        failures.push(`${where}: recorded ESLint ${expected?.eslint} and port ${expected?.port}, now ESLint ${now.eslint} and port ${now.port}${now.eslint === now.port ? ': they agree, so move the snippet into the test file' : ''}\n    ${code.trim().replaceAll('\n', '\n    ')}`);
      }
      continue;
    }
    const ok = kind === 'valid' ? !fromEslint && !fromAstGrep : Boolean(fromEslint) && fromEslint === fromAstGrep;
    if (!ok) failures.push(`${where}: ESLint ${rule} reports [${fromEslint}], ast-grep [${fromAstGrep}]\n    ${code.trim().replaceAll('\n', '\n    ')}`);
  }
  for (const [id, count] of parenGaps) {
    if (count === 0 && !values['show-gaps'] && (!only || only.has(id))) failures.push(`${name}/paren-gaps.yml: ${id} now agrees with ESLint on every variant, so remove it from the list`);
  }
}

for (const dir of runDirs) await rm(dir, { force: true, recursive: true });

/**
 * One rule's findings in one file, as `line×count` words.
 *
 * @param {Map<string, Map<string, number>>} findings
 * @param {string} rule
 * @param {string} relative
 */
function linesOf (findings, rule, relative) {
  return [...(findings.get(rule) ?? new Map())].filter(([key]) => key.startsWith(`${relative}:`)).map(([key, count]) => `${key.slice(relative.length + 1)}×${count}`).toSorted().join(' ');
}

if (failures.length) {
  console.error(failures.join('\n'));
  console.error(`\n${failures.length} problem(s) in the rule tests (${cases} ${values.parens ? 'variants' : 'cases'} checked against ESLint)`);
  process.exitCode = 1;
} else {
  console.log(values.parens
    ? `parenthesis sweep agrees with ESLint: ${variantsChecked - knownGapVariants} of ${variantsChecked} variants; the other ${knownGapVariants} belong to ports listed in paren-gaps.yml`
    : `rule tests agree with ESLint: ${cases - divergences} cases; ${divergences} recorded divergences unchanged`);
}
if (scriptOnly.length) console.log(`${scriptOnly.length} of them parse only as CommonJS scripts, where neostandard reports a parse error:\n  ${scriptOnly.join('\n  ')}`);
