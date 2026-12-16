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
// Usage: node tools/rule-tests.js [--layer neostandard|voxpelli-nostyle] [--only id,id]

import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  mkdir, mkdtemp, readdir, readFile, rm, writeFile,
} from 'node:fs/promises';

import { parse as parseYaml } from 'yaml';

import { layerNamed } from './layers.js';
import {
  loadPortedRules, NATIVE_DIR, runAstGrep, runEslint,
} from './differential.js';

const { values } = parseArgs({ options: { layer: { type: 'string' }, only: { type: 'string' } } });
const names = values.layer ? [values.layer] : ['neostandard', 'voxpelli-nostyle'];
const only = values.only ? new Set(values.only.split(',')) : undefined;

/** @type {string[]} */
const failures = [];
let cases = 0;
let divergences = 0;
/** @type {string[]} */
const scriptOnly = [];
const VERDICTS = new Set(['port misses', 'port over-reports', 'pending maintainer', 'accepted improvement']);
/** @type {string[]} */
const runDirs = [];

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
  if (ports.length === 0) failures.push(`${name}: no ports of its own in ${name}/rules, so there is nothing to test`);

  // A directory per run, so concurrent runs cannot clobber each other's cases.
  await mkdir(path.join(NATIVE_DIR, '.work/rule-tests'), { recursive: true });
  const workDir = await mkdtemp(path.join(NATIVE_DIR, '.work/rule-tests', `${name}-`));
  runDirs.push(workDir);
  /** @type {Map<string, { id: string, kind: 'valid'|'invalid'|'divergence', index: number, code: string, expected?: { eslint: number, port: number } }>} */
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
        const file = path.join(workDir, id.replaceAll('/', '__'), `${kind}-${index + 1}${extension}`);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, code.endsWith('\n') ? code : `${code}\n`);
        written.set(file, { code, id, index, kind });
      }
    }
  }
  for (const [index, entry] of registry.entries()) {
    const port = byId.get(entry.id);
    if (!port || (only && !only.has(entry.id))) continue;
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
    const where = kind === 'divergence' ? `${name}/rule-divergences.yml [${index}] (${id})` : `${name}/rule-tests/${fileOf(id)} ${kind}[${index}]`;
    const rule = byId.get(id)?.eslint ?? id;
    const relative = path.relative(path.resolve(NATIVE_DIR, '../..'), file);
    if (eslint.unparsable.includes(file) || eslint.unparsable.includes(relative)) {
      failures.push(`${where}: does not parse\n    ${code.trim().replaceAll('\n', '\n    ')}`);
      continue;
    }
    /** @param {Map<string, Map<string, number>>} findings */
    const lines = (findings) => [...(findings.get(rule) ?? new Map())].filter(([key]) => key.startsWith(`${relative}:`)).map(([key, count]) => `${key.slice(relative.length + 1)}×${count}`).toSorted().join(' ');
    const fromEslint = lines(eslint.findings);
    const fromAstGrep = lines(astGrep);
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
}

for (const dir of runDirs) await rm(dir, { force: true, recursive: true });

if (failures.length) {
  console.error(failures.join('\n'));
  console.error(`\n${failures.length} problem(s) in the rule tests (${cases} cases checked against ESLint)`);
  process.exitCode = 1;
} else {
  console.log(`rule tests agree with ESLint: ${cases - divergences} cases; ${divergences} recorded divergences unchanged`);
}
if (scriptOnly.length) console.log(`${scriptOnly.length} of them parse only as CommonJS scripts, where neostandard reports a parse error:\n  ${scriptOnly.join('\n  ')}`);
