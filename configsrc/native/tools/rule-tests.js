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
// --comments is the comment sweep, run the same way: each variant has ` /* c */ `, or ` // c` and a
// line break, at one boundary between two tokens (the syntax tree is unchanged), and its ratchet is
// <distribution>/comment-gaps.yml: per port, the number of variants it misses and of `line`
// differences (the same reports but one, on another line); the sweep fails when a count changes.
// A port that reports a line ESLint does not (or more often on it) fails whether it is listed or
// not (ADR 0020); a variant recorded in rule-divergences.yml is skipped. Ports that
// check dprint output (metadata.corpus "formatted") get each variant as the distribution's dprint
// formats it, since dprint keeps comments; a variant dprint cannot format is skipped.
//
// Usage: node tools/rule-tests.js [--layer neostandard|voxpelli-nostyle] [--only id,id] [--parens|--comments [--show-gaps]]

import { execFile } from 'node:child_process';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';
import {
  mkdir, mkdtemp, readdir, readFile, rm, writeFile,
} from 'node:fs/promises';

import { Linter } from 'eslint';
import { parse as parseYaml } from 'yaml';

import { layerNamed } from './layers.js';
import {
  loadPortedRules, NATIVE_DIR, runAstGrep, runEslint,
} from './differential.js';

const run = promisify(execFile);
const DPRINT = path.join(NATIVE_DIR, 'node_modules/.bin/dprint');

const { values } = parseArgs({ options: { comments: { type: 'boolean' }, layer: { type: 'string' }, only: { type: 'string' }, parens: { type: 'boolean' }, 'show-gaps': { type: 'boolean' } } });
/** @type {'parens'|'comments'|undefined} */
const sweep = values.parens ? 'parens' : (values.comments ? 'comments' : undefined);
const gapsFileName = sweep === 'comments' ? 'comment-gaps.yml' : 'paren-gaps.yml';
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
let unformattable = 0;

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

/**
 * Every variant of the code with ` /* c *\/ `, or a line comment and a line break, at one boundary
 * between two tokens whose syntax tree is the original's.
 *
 * @param {string} code
 * @returns {string[]}
 */
const commentVariants = (code) => {
  const parsed = parseJs(code);
  if (!parsed) return [];
  const shape = shapeOf(parsed.ast);
  const tokens = /** @type {{ tokens?: Array<{ range: [number, number] }> }} */ (parsed.ast).tokens ?? [];
  /** @type {Set<string>} */
  const variants = new Set();
  for (const token of tokens.slice(0, -1)) {
    const at = token.range[1];
    for (const comment of [' /* c */ ', ' // c\n']) {
      const variant = `${code.slice(0, at)}${comment}${code.slice(at)}`;
      const reparsed = parseJs(variant, parsed.sourceType);
      if (reparsed && shapeOf(reparsed.ast) === shape) variants.add(variant);
    }
  }
  return [...variants];
};

/** @type {Set<string>} ids of --only seen in some layer */
const onlySeen = new Set();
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

  for (const id of only ?? []) if (byId.has(id)) onlySeen.add(id);
  /** @type {Array<{ id: string, code: string, eslint: number, port: number, verdict: string }>} */
  const registry = parseYaml(await readFile(path.join(layer.dir, 'rule-divergences.yml'), 'utf8').catch(() => '[]')) ?? [];
  for (const [index, entry] of registry.entries()) {
    if (!byId.has(entry.id)) failures.push(`${name}/rule-divergences.yml [${index}]: no port ${entry.id} in ${name}/rules`);
    if (!VERDICTS.has(entry.verdict)) failures.push(`${name}/rule-divergences.yml [${index}]: verdict must be one of ${[...VERDICTS].join(', ')}`);
    if (entry.eslint === entry.port) failures.push(`${name}/rule-divergences.yml [${index}]: the counts agree, so it is no divergence`);
  }
  /** @type {Map<string, number>} paren-gap port id → disagreeing variants this run */
  const parenGaps = new Map();
  /** @type {Map<string, { miss: number, line: number }>} comment-gap port id → recorded counts */
  const commentRecorded = new Map();
  /** @type {Map<string, { miss: number, line: number }>} comment-gap port id → counts this run */
  const commentNow = new Map();
  if (sweep === 'parens') {
    /** @type {string[]} */
    const listed = parseYaml(await readFile(path.join(layer.dir, gapsFileName), 'utf8').catch(() => '[]')) ?? [];
    for (const id of listed) {
      if (byId.has(id)) parenGaps.set(id, 0);
      else failures.push(`${name}/${gapsFileName}: no port ${id} in ${name}/rules`);
    }
  } else if (sweep === 'comments') {
    /** @type {Record<string, { miss?: number, line?: number }>} */
    const listed = parseYaml(await readFile(path.join(layer.dir, gapsFileName), 'utf8').catch(() => '{}')) ?? {};
    for (const [id, counts] of Object.entries(listed)) {
      if (!byId.has(id)) failures.push(`${name}/${gapsFileName}: no port ${id} in ${name}/rules`);
      commentRecorded.set(id, { line: counts.line ?? 0, miss: counts.miss ?? 0 });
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
        if (sweep) {
          const recorded = new Set(registry.filter(entry => entry.id === id).map(entry => entry.code.trim()));
          for (const [number, variant] of (sweep === 'parens' ? parenVariants(code) : commentVariants(code)).entries()) {
            if (recorded.has(variant.trim())) continue;
            const file = path.join(workDir, ...(sweep === 'comments' && port.corpus === 'formatted' ? ['formatted'] : []), id.replaceAll('/', '__'), `${kind}-${index + 1}-${number + 1}${extension}`);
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
    if (!port || sweep || (only && !only.has(entry.id))) continue;
    const rule = parseYaml(await readFile(path.join(layer.dir, port.file), 'utf8'));
    /** @type {string[]} */
    const globs = rule.files ?? ['**/*.js'];
    const extension = globs.includes('**/*.js') ? '.js' : path.extname(globs[0] ?? '.js');
    const file = path.join(workDir, 'divergences', `${index + 1}${extension}`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, entry.code.endsWith('\n') ? entry.code : `${entry.code}\n`);
    written.set(file, { code: entry.code, expected: { eslint: entry.eslint, port: entry.port }, id: entry.id, index, kind: 'divergence' });
  }
  // Comment variants of ports that check dprint output: as the distribution's dprint formats them.
  const formattedDir = path.join(workDir, 'formatted');
  if (sweep === 'comments' && written.keys().some(file => file.startsWith(`${formattedDir}${path.sep}`))) {
    await writeFile(path.join(workDir, 'dprint.json'), `${JSON.stringify({ 'extends': path.relative(workDir, path.join(layer.dir, 'dprint.json')).split(path.sep).join('/'), includes: ['formatted/**/*'] })}\n`);
    const { stderr } = await run(DPRINT, ['fmt'], { cwd: workDir, maxBuffer: 64 * 1024 * 1024 }).catch((/** @type {{ stderr?: string }} */ err) => ({ stderr: err.stderr ?? '' }));
    for (const failed of stderr.matchAll(/^Error formatting (\S+)\./gm)) {
      if (written.delete(path.resolve(workDir, failed[1] ?? ''))) unformattable++;
    }
    for (const [file, entry] of written) {
      if (file.startsWith(`${formattedDir}${path.sep}`)) entry.code = await readFile(file, 'utf8');
    }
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
        // In the comment sweep, a miss or a `line` difference counts towards the port's recorded
        // counts; an over-report always fails.
        const kind = kindOf(fromEslint, fromAstGrep);
        if (sweep === 'comments' && kind !== 'over' && !values['show-gaps']) {
          knownGapVariants++;
          const now = commentNow.get(id) ?? { line: 0, miss: 0 };
          now[kind]++;
          commentNow.set(id, now);
          continue;
        }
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
  for (const id of new Set([...commentRecorded.keys(), ...commentNow.keys()])) {
    if (only && !only.has(id)) continue;
    const recorded = commentRecorded.get(id) ?? { line: 0, miss: 0 };
    const now = commentNow.get(id) ?? { line: 0, miss: 0 };
    if (recorded.miss !== now.miss || recorded.line !== now.line) failures.push(`${name}/${gapsFileName}: ${id} recorded ${JSON.stringify(recorded)}, now ${JSON.stringify(now)}`);
  }
  for (const [id, count] of parenGaps) {
    if (count === 0 && !values['show-gaps'] && (!only || only.has(id))) failures.push(`${name}/${gapsFileName}: ${id} now agrees with ESLint on every variant, so remove it from the list`);
  }
}

for (const dir of runDirs) await rm(dir, { force: true, recursive: true });
for (const id of only ?? []) if (!onlySeen.has(id)) failures.push(`--only: no port ${id} in ${names.join(' or ')}`);

/**
 * A `line×count` list as a map from line to count.
 *
 * @param {string} words
 * @returns {Map<string, number>}
 */
function countsOf (words) {
  return new Map(words.split(' ').filter(Boolean).map(word => {
    const [line = '', count = '0'] = word.split('×', 2);
    return [line, Number(count)];
  }));
}

/**
 * How the second `line×count` list differs from the first: `over` if it reports some line more
 * often, unless the only difference is one report moved to another line (`line`); else `miss`.
 * `line` is wider than upstream-tests.js's (one report on each side): here the other reports may
 * agree. A comment between a node's start and the token ESLint reports at moves ESLint's report.
 *
 * @param {string} expected
 * @param {string} actual
 * @returns {'over'|'line'|'miss'}
 */
function kindOf (expected, actual) {
  const want = countsOf(expected);
  const got = countsOf(actual);
  let excess = 0;
  let deficit = 0;
  for (const line of new Set([...want.keys(), ...got.keys()])) {
    const difference = (got.get(line) ?? 0) - (want.get(line) ?? 0);
    if (difference > 0) excess += difference;
    else deficit -= difference;
  }
  if (excess === 1 && deficit === 1) return 'line';
  return excess > 0 ? 'over' : 'miss';
}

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
  console.error(`\n${failures.length} problem(s) in the rule tests (${cases} ${sweep ? 'variants' : 'cases'} checked against ESLint)`);
  process.exitCode = 1;
} else {
  console.log(sweep
    ? `${sweep === 'parens' ? 'parenthesis' : 'comment'} sweep agrees with ESLint: ${variantsChecked - knownGapVariants} of ${variantsChecked} variants; the other ${knownGapVariants} are recorded in ${gapsFileName}${unformattable ? ` (${unformattable} variants skipped: dprint cannot format them)` : ''}`
    : `rule tests agree with ESLint: ${cases - divergences} cases; ${divergences} recorded divergences unchanged`);
}
if (scriptOnly.length) console.log(`${scriptOnly.length} of them parse only as CommonJS scripts, where neostandard reports a parse error:\n  ${scriptOnly.join('\n  ')}`);
