// Stress test: times every shipped ast-grep port on files with very many siblings, and
// neostandard-native's two owners that are not ports, the scope owner (neostandard/scope.js, ADR
// 0024) and the TypeScript owner (neostandard/tsc.js, ADR 0022, ADR 0025), on the same files and
// on scope- and class-heavy ones.
//
// ast-grep rules can turn quadratic in ways a normal corpus never shows: `inside` with `field`
// and `nthChild` cost time in proportion to a node's siblings, and constraints are checked only
// after the whole rule has matched (UPSTREAM.md U10). Each port is scanned alone (its distribution's sgconfig.yml, filtered to the port's rule ids) over generated
// files of 5,000 to 10,000 siblings (array elements, arguments, object properties, statements,
// switch cases, class members, underscored var declarations), one per line so the report's own cost stays out of the
// measurement (UPSTREAM.md U11). A port over the budget fails the run.
//
//   node native/tools/stress.js [--budget 2000] [--rules id,id|scope|tsc]

import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

import { parse as parseYaml } from 'yaml';

import { ALL as SCOPE_ALL, checkScope } from '../neostandard/scope.js';
import { checkTsc, RULES as TSC_RULES } from '../neostandard/tsc.js';

const run = promisify(execFile);
const NATIVE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AST_GREP = path.join(NATIVE_DIR, 'node_modules/.bin/ast-grep');
const DISTRIBUTIONS = ['neostandard', 'voxpelli-nostyle', 'voxpelli'];
const N = 5000;
/**
 * Known exceptions, each with its own budget and reason; a run over that budget still fails.
 *
 * @type {Record<string, { budget: number, reason: string }>}
 */
const EXCEPTIONS = {
  'neostandard/tsc.js on destructure-wide.js': {
    budget: 10_000,
    reason: 'TypeScript\'s control-flow analysis (isMatchingReference) over 10,000 bindings assigned in one statement: about 5 s, where ESLint with all of neostandard takes under 1 s',
  },
  'neostandard/scope.js on loop-conditions.js': {
    budget: 15_000,
    reason: 'no-unmodified-loop-condition compares each loop condition with each write of its variable, quadratic as ESLint\'s rule is: about 6 s on 10,000 loops of one variable, where ESLint\'s rule alone takes about 4 s (2026-12-22)',
  },
  'neostandard/tsc.js on use-before.js': {
    budget: 10_000,
    reason: 'TypeScript\'s reachability analysis (isReachableFlowNodeWorker) over 10,000 calls and declarations in one scope: about 5 s, where ESLint with all of neostandard takes about 2 s',
  },
  'neostandard/no-duplicate-case on cases.js': {
    budget: 15_000,
    reason: 'compares each case with every earlier case (`follows` to the start of the switch); quadratic in the number of cases, which ESLint avoids with a hash set',
  },
  'neostandard/camelcase on vars.js': {
    budget: 40_000,
    reason: 'searches the earlier statements of its scope for each underscored var, since ESLint reports a redeclared name once; quadratic in the number of var declarations in one scope, which ESLint avoids with its scope manager (about 19 s; 17 s before nested blocks, parameters and functions were searched too)',
  },
  'neostandard/camelcase on vars-in-function.js': {
    budget: 60_000,
    reason: 'as on vars.js, and each earlier if statement is searched for a nested var (about 38 s; 11 s before nested blocks were searched)',
  },
};

/** @param {(index: number) => string} item */
const many = item => Array.from({ length: N }, (_, index) => item(index));

/** @type {Record<string, string>} */
const FILES = {
  'args.js': `f(\n${many(index => `!x${index}`).join(',\n')}\n)\n`,
  'array-binary.js': `export default [\n${many(index => `a${index} + b && c || d`).join(',\n')}\n]\n`,
  'array-calls.js': `export default [\n${many(index => `f(x${index})`).join(',\n')}\n]\n`,
  'array-ids.js': `export default [\n${many(index => `a${index}`).join(',\n')}\n]\n`,
  'array-numbers.js': `export default [\n${many(String).join(',\n')}\n]\n`,
  'array-ternaries.js': `export default [\n${many(index => `a ? b${index} : c`).join(',\n')}\n]\n`,
  'cases.js': `switch (x) {\n${many(index => `  case ${index}: f()`).join('\n')}\n}\n`,
  'members.js': `export class A {\n${many(index => `  m${index} () { return this }`).join('\n')}\n}\n`,
  'object.js': `export default {\n${many(index => `  k${index}: v${index}`).join(',\n')}\n}\n`,
  'statements.js': `${many(index => `x${index} = y${index}\nif (a) b()`).join('\n')}\n`,
  // Underscored var declarations, each redeclared once: camelcase's redeclaration search.
  'vars.js': `${many(index => `var my_v${index} = my_w\nvar my_v${index}`).join('\n')}\n`,
  'vars-in-function.js': `export function f (my_p) {\n${many(index => `  var my_v${index} = my_p\n  if (my_p) { var my_v${index} }`).join('\n')}\n}\n`,
};

/** Why the owners may leave deep-nesting.js unchecked, and still pass (the ADRs' known gaps). */
const UNCHECKED_REASON = 'TypeScript\'s parser and checker overflow the stack on about 1,000 nested functions, where ESLint does not; the file is reported as unchecked, exit code 2 (ADR 0024, ADR 0025)';

/**
 * Shapes that load the owners that are not ports: many variables, references, scopes, pattern
 * names or derived classes. Only those owners are timed on them.
 *
 * @type {Record<string, string>}
 */
const SCOPE_FILES = {
  'deep-nesting.js': `${'function f () {\n'.repeat(1000)}let a; a = 1; return a\n${'}\n'.repeat(1000)}`,
  'destructure-outer.js': `export function g (${many(index => `p${index}`).join(', ')}) { let a; [a, ${many(index => `p${index}`).join(', ')}] = arr; return a }\n`,
  'destructure-wide.js': `let ${many(index => `a${index}`).join(', ')}\n;[${many(index => `a${index}`).join(', ')}] = arr\n;({ ${many(index => `k${index}: a${index}`).join(', ')} } = obj)\n`,
  'lets.js': `${many(index => `let a${index} = 1\na${index} = a${index} + 1`).join('\n')}\n`,
  'lets-once.js': `${many(index => `let a${index} = ${index}`).join('\n')}\nexport default [${many(index => `a${index}`).join(', ')}]\n`,
  'nested-functions.js': `${many(index => `function f${index} (p${index}) { let q = p${index}; return () => q + x }`).join('\n')}\nvar x = 1\n`,
  'derived-classes.js': `class Base {}\n${many(index => `export class C${index} extends Base { constructor (p) { if (p) { super() } else { super(p) } this.v = p } }`).join('\n')}\n`,
  // One variable tested and written in every loop: no-unmodified-loop-condition's modifier search.
  'loop-conditions.js': `export function f (n, m) {\n${many(index => `  while (n > ${index}) { n-- }\n  while (m) { if (n) break }`).join('\n')}\n}\n`,
  // An alias chain that doubles no-obj-calls' paths at each step, as it does ESLint's
  // ReferenceTracker: 2^16 findings (ESLint about 0.4 s, 2026-12-22).
  'obj-call-aliases.js': `const a0 = Math\n${Array.from({ length: 16 }, (_, index) => `const a${index + 1} = a${index} || a${index}`).join('\n')}\nexport default a16()\n`,
  // Many names in global comments, read with the commentGlobals option.
  'global-comments.js': `/* global ${many(index => `g${index}`).join(', ')} */\n/* global ${many(index => `g${index}:off`).join(', ')} */\n${many(index => `g${index}()`).join('\n')}\n`,
  'use-before.js': `${many(index => `f${index}(v${index})`).join('\n')}\n${many(index => `let v${index} = 1; function f${index} () {}`).join('\n')}\n`,
  // Irregular whitespace outside and inside strings on every line: no-irregular-whitespace removes
  // each string's errors from all of them, quadratic as ESLint's rule is.
  'irregular-whitespace.js': `${many(index => `export const s${index} = '\u{00A0}'\u{00A0}`).join('\n')}\n`,
  // Keys and class members, each given twice: the two duplicate rules' maps.
  'dupe-keys.js': `export default {\n${many(index => `  k${index}: 1, k${index}: 2`).join(',\n')}\n}\nexport class D {\n${many(index => `  m${index} () {}\n  m${index} () {}`).join('\n')}\n}\n`,
};

const { values } = parseArgs({ options: { budget: { 'default': '2000', type: 'string' }, rules: { type: 'string' } } });
const budget = Number(values.budget);
const only = values.rules?.split(',').map(id => id.trim().replaceAll('/', '__'));

const work = await mkdtemp(path.join(os.tmpdir(), 'stress-'));
try {
  for (const [name, content] of Object.entries({ ...FILES, ...SCOPE_FILES })) await writeFile(path.join(work, name), content);
  /** @type {string[]} */
  const slow = [];
  let ports = 0;
  for (const distribution of DISTRIBUTIONS) {
    const rulesDir = path.join(NATIVE_DIR, distribution, 'rules');
    // voxpelli has no ports of its own: it runs its ancestors' ports, timed with them.
    for (const port of await readdir(rulesDir).catch(() => [])) {
      if (only && !only.includes(port)) continue;
      // The distribution's own sgconfig.yml, so a layer port that rebinds a base port finds it.
      const ids = [];
      for (const file of await readdir(path.join(rulesDir, port))) {
        if (file.endsWith('.yml')) ids.push(parseYaml(await readFile(path.join(rulesDir, port, file), 'utf8')).id);
      }
      const scan = ['scan', '--config', path.join(NATIVE_DIR, distribution, 'sgconfig.yml'), '--filter', `^(?:${ids.join('|')})$`, '--json=compact'];
      ports++;
      for (const name of Object.keys(FILES)) {
        const started = performance.now();
        await run(AST_GREP, [...scan, path.join(work, name)], { maxBuffer: 256 * 1024 * 1024 })
          .catch((/** @type {{ code?: number }} */ err) => { if (err.code !== 1) throw err; });
        const ms = Math.round(performance.now() - started);
        const key = `${distribution}/${port} on ${name}`;
        const allowed = EXCEPTIONS[key]?.budget ?? budget;
        if (ms > allowed) slow.push(`${key}: ${ms} ms (budget ${allowed} ms)`);
        else if (EXCEPTIONS[key]) process.stdout.write(`stress: exception ${key}: ${ms} ms, ${EXCEPTIONS[key].reason}\n`);
      }
    }
  }
  // Both owners with their candidates too (ADR 0026), so that a candidate is ready to own when decided.
  const checkAllScope = (/** @type {string[]} */ files, /** @type {{ unchecked: string[] }} */ options) => checkScope(files, { ...options, commentGlobals: true, rules: SCOPE_ALL });
  const checkAllTsc = (/** @type {string[]} */ files, /** @type {{ unchecked: string[] }} */ options) => checkTsc(files, { ...options, commentGlobals: true, rules: Object.keys(TSC_RULES) });
  for (const [owner, check] of /** @type {const} */ ([['scope', checkAllScope], ['tsc', checkAllTsc]])) {
    if (only && !only.includes(owner)) continue;
    for (const name of Object.keys({ ...FILES, ...SCOPE_FILES })) {
      /** @type {string[]} */
      const unchecked = [];
      const started = performance.now();
      check([path.join(work, name)], { unchecked });
      const ms = Math.round(performance.now() - started);
      const key = `neostandard/${owner}.js on ${name}`;
      const allowed = EXCEPTIONS[key]?.budget ?? budget;
      if (ms > allowed) slow.push(`${key}: ${ms} ms (budget ${allowed} ms)`);
      else if (EXCEPTIONS[key]) process.stdout.write(`stress: exception ${key}: ${ms} ms, ${EXCEPTIONS[key].reason}\n`);
      if (unchecked.length && name !== 'deep-nesting.js') slow.push(`neostandard/${owner}.js could not check ${name} (stack overflow)`);
      if (unchecked.length && name === 'deep-nesting.js') process.stdout.write(`stress: neostandard/${owner}.js could not check ${name}: ${UNCHECKED_REASON}\n`);
    }
  }
  if (slow.length > 0) {
    process.stderr.write(`stress: over the ${budget} ms budget:\n  ${slow.join('\n  ')}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`stress: ${ports} ports x ${Object.keys(FILES).length} files, and the scope and TypeScript owners on ${Object.keys(FILES).length + Object.keys(SCOPE_FILES).length} files each, all under ${budget} ms\n`);
  }
} finally {
  await rm(work, { force: true, recursive: true });
}
