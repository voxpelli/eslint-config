// Challenges the first tsc measurement (measure.mjs), which may have been set up against tsc:
//
// - lib: it loaded lib.dom, a choice of the harness, while neostandard declares 143 globals of
//   its own. "aligned" checks with exactly those globals (noLib plus a generated declaration
//   file) and with every file forced to be a module.
// - corpus: the real corpus is library code, much of it transpiled with `var`, which
//   neostandard forbids. "compliant" keeps only files with no `no-var` finding.
// - grain: tsc reports the switch clause that falls through, ESLint the clause fallen into.
//   no-fallthrough is matched by the clause fallen into.
// - kind: tsc resolves names in JSDoc types, which ESLint's no-undef never reads. Each no-undef
//   difference is labelled by whether its line is a JSDoc tag.
//
//   node native/experiments/tsc/challenge.mjs [--out <file>]

import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import ts from 'typescript';

import { MAPPING, runTsc } from '../../tools/tsc-coverage.js';
import {
  eslintFor, fixtureCorpus, realCorpus, REPO_ROOT, runEslint,
} from '../../tools/differential.js';

const RULES = ['no-undef', 'no-redeclare', 'no-use-before-define', 'no-unreachable', 'no-fallthrough', 'no-unused-vars'];

/** @type {typeof MAPPING} */
const mapping = Object.fromEntries(RULES.map(rule => [rule, MAPPING[rule] ?? {
  codes: [7029], compilerOptions: { noFallthroughCasesInSwitch: true }, note: 'TS7029',
}]));

/** @returns {Promise<string>} a declaration file with exactly neostandard's globals */
async function globalsFile () {
  const { module } = await eslintFor(['no-undef']);
  const config = await module.calculateConfigForFile(path.join(REPO_ROOT, 'probe.js'));
  const names = Object.keys(config.languageOptions?.globals ?? {}).filter(name => /^[$a-z_][\w$]*$/i.test(name));
  const directory = await mkdtemp(path.join(tmpdir(), 'tsc-globals-'));
  const file = path.join(directory, 'globals.d.ts');
  await writeFile(file, names.map(name => `declare var ${name}: any;`).join('\n') + '\n');
  return file;
}

/**
 * Moves each TS7029 line to the next clause of its switch, where ESLint reports.
 *
 * @param {Map<string, number>} found
 * @returns {Promise<Map<string, number>>}
 */
async function toClauseFallenInto (found) {
  /** @type {Map<string, number>} */
  const moved = new Map();
  for (const [key, count] of found) {
    const separator = key.lastIndexOf(':');
    const file = key.slice(0, separator);
    const line = Number(key.slice(separator + 1));
    const source = ts.createSourceFile(file, await readFile(path.join(REPO_ROOT, file), 'utf8'), ts.ScriptTarget.Latest, true);
    /** @type {number|undefined} */
    let target;
    const visit = (/** @type {ts.Node} */ node) => {
      if (target !== undefined) return;
      if (ts.isCaseBlock(node)) {
        const { clauses } = node;
        for (const [index, clause] of clauses.entries()) {
          const next = clauses[index + 1];
          if (next && source.getLineAndCharacterOfPosition(clause.getStart(source)).line + 1 === line) {
            target = source.getLineAndCharacterOfPosition(next.getStart(source)).line + 1;
            return;
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    const movedKey = `${file}:${target ?? line}`;
    moved.set(movedKey, (moved.get(movedKey) ?? 0) + count);
  }
  return moved;
}

const JSDOC_TAG = /@(?:callback|import|param|property|returns?|template|this|type|typedef)\b/;

/**
 * @param {string[]} keys file:line keys
 * @returns {Promise<{ jsdoc: number, code: number }>}
 */
async function byKind (keys) {
  const result = { code: 0, jsdoc: 0 };
  /** @type {Map<string, string[]>} */
  const cache = new Map();
  for (const key of keys) {
    const separator = key.lastIndexOf(':');
    const file = key.slice(0, separator);
    let lines = cache.get(file);
    if (!lines) {
      lines = (await readFile(path.join(REPO_ROOT, file), 'utf8')).split('\n');
      cache.set(file, lines);
    }
    if (JSDOC_TAG.test(lines[Number(key.slice(separator + 1)) - 1] ?? '')) result.jsdoc += 1;
    else result.code += 1;
  }
  return result;
}

/**
 * @param {Map<string, number>} expected
 * @param {Map<string, number>} actual
 * @param {(key: string) => boolean} keep
 */
function compare (expected, actual, keep) {
  let agree = 0;
  let eslint = 0;
  /** @type {string[]} */
  const missed = [];
  /** @type {string[]} */
  const extra = [];
  for (const key of new Set([...expected.keys(), ...actual.keys()])) {
    if (!keep(key)) continue;
    const a = expected.get(key) ?? 0;
    const b = actual.get(key) ?? 0;
    eslint += a;
    agree += Math.min(a, b);
    for (let index = b; index < a; index += 1) missed.push(key);
    for (let index = a; index < b; index += 1) extra.push(key);
  }
  return {
    agree, eslint, extra: extra.toSorted(), missed: missed.toSorted(),
  };
}

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const globals = await globalsFile();
const SETUPS = {
  aligned: { options: { lib: ['lib.es2023.d.ts'], moduleDetection: ts.ModuleDetectionKind.Force, types: [] }, roots: [globals] },
  original: {},
};

const report = { corpora: /** @type {Record<string, unknown>[]} */ ([]) };
for (const [name, files] of /** @type {const} */ ([['fixtures', await fixtureCorpus()], ['real', await realCorpus()]])) {
  const eslint = await runEslint(files, [...RULES, 'no-var']);
  const unparsable = new Set(eslint.unparsable);
  const usable = files.filter(file => !unparsable.has(file));
  const varFiles = new Set((eslint.findings.get('no-var') ?? new Map()).keys().map(key => key.slice(0, key.lastIndexOf(':'))));
  for (const [setupName, setup] of Object.entries(SETUPS)) {
    const tsc = await runTsc(usable, mapping, undefined, setup);
    const fallthrough = await toClauseFallenInto(tsc.get('no-fallthrough') ?? new Map());
    for (const subset of ['all', 'compliant']) {
      const keep = (/** @type {string} */ key) => subset === 'all' || !varFiles.has(key.slice(0, key.lastIndexOf(':')));
      /** @type {Record<string, ReturnType<typeof compare>>} */
      const perRule = {};
      for (const rule of RULES) {
        perRule[rule] = compare(eslint.findings.get(rule) ?? new Map(), tsc.get(rule) ?? new Map(), keep);
      }
      perRule['no-fallthrough (by clause)'] = compare(eslint.findings.get('no-fallthrough') ?? new Map(), fallthrough, keep);
      const undef = perRule['no-undef'];
      const kinds = { extra: await byKind(undef?.extra ?? []), missed: await byKind(undef?.missed ?? []) };
      const compliantFiles = usable.filter(file => !varFiles.has(path.relative(REPO_ROOT, file))).length;
      report.corpora.push({ corpus: name, files: subset === 'all' ? usable.length : compliantFiles, noUndefKinds: kinds, perRule, setup: setupName, subset });
      process.stdout.write(`${name} ${setupName} ${subset} (${subset === 'all' ? usable.length : compliantFiles} files)\n`);
      for (const [rule, result] of Object.entries(perRule)) {
        process.stdout.write(`  ${rule.padEnd(28)} eslint ${String(result.eslint).padStart(5)} agree ${String(result.agree).padStart(5)} missed ${String(result.missed.length).padStart(5)} extra ${String(result.extra.length).padStart(5)}\n`);
      }
      process.stdout.write(`  no-undef by kind: extra ${JSON.stringify(kinds.extra)} missed ${JSON.stringify(kinds.missed)}\n`);
    }
  }
}
if (values.out) await writeFile(values.out, JSON.stringify(report, undefined, 2) + '\n');
