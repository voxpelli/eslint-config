// Spike (D3, control flow): can a small reachability pass of our own, over TypeScript's parser,
// report no-unreachable, no-fallthrough and array-callback-return exactly as ESLint does? Filtered tsc could not
// (experiments/tsc/README.md): TypeScript evaluates `if (true)`, ESLint does not; ESLint takes a
// `catch` as unreachable when nothing in the `try` can throw; and so on.
//
// The path model is our own: a boolean "is the current point reachable", not ESLint's segment
// graph. Its rules were read from ESLint's code-path analysis and checked against ESLint on small
// programs. The rules' own parts are ported from ESLint 10.16.0 (MIT, Copyright OpenJS Foundation
// and other contributors; NOTICE.md): no-unreachable's grouping of consecutive statements,
// no-fallthrough's comment lookup and patterns, array-callback-return's test for a callback, and
// the analyzer's isIdentifierReference and literal loop tests. ESLint is not imported. What the model encodes:
//
// - return and throw end the path; return goes through a `finally`, as does throw.
// - break and continue jump straight to their target, past any `finally`.
// - A loop whose test is a literal truthy value (or a `for` with no test) exits only by break.
//   A falsy literal test does not make the body unreachable.
// - A `catch` is reachable when the end of its `try` is, or when something in the `try` can throw:
//   a reachable throw, yield, call, `new`, member access or identifier reference.
// - A `finally` is reachable from the normal ends of `try` and `catch`, and from the returns,
//   throws and throwable points that it intercepts; after it, those continue outward.
// - A switch without `default` can skip every case.
// - Every function, class field initializer and static block starts a new, reachable path.
//
// no-unreachable reports runs of consecutive unreachable statements once, at the first, as
// ESLint's rule does; a reachable statement visited in between (such as a function body) ends a
// run. no-fallthrough reports the case after one whose end is reachable, unless a comment
// matching /falls?\s?through/iu (and not a directive) precedes it. array-callback-return, with
// neostandard's options, reports a callback of an array method (not forEach) whose block body can
// reach its end, and every return without a value in one.
//
//   node native/experiments/flow/reach.mjs [--rules no-unreachable,no-fallthrough,array-callback-return] [--out file]
//
// The pass itself moved to neostandard/scope/flow.js (2026-12-22), where the scope owner runs it
// for its candidates (ADR 0026); this file keeps the spike's measurement, with the code-path
// rules' extra fixtures. Results go in experiments/flow/README.md.

import { readFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import ts from 'typescript';

import { analyze } from '../../neostandard/scope/flow.js';

export { analyze } from '../../neostandard/scope/flow.js';

const KINDS = new Set(['.js', '.cjs', '.mjs']);
// ESLint's other rules built on code-path analysis: their tests exercise reachability too, so
// their snippets join the corpora as extra fixtures (with their parenthesis and comment variants).
const CODE_PATH_RULES = ['array-callback-return', 'consistent-return', 'constructor-super', 'getter-return', 'no-this-before-super', 'no-unreachable-loop', 'no-useless-return', 'require-atomic-updates'];

/**
 * @param {string[]} rules
 * @returns {(files: string[]) => Array<{ file: string, line: number, rule: string }>}
 */
export const checker = rules => given => {
  /** @type {Array<{ file: string, line: number, rule: string }>} */
  const findings = [];
  for (const file of given) {
    if (!KINDS.has(path.extname(file))) continue;
    // measureOwner's check is synchronous.
    // eslint-disable-next-line n/no-sync
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const { callbacks, fallthrough, unreachable } = analyze(source);
    const line = (/** @type {number} */ position) => source.getLineAndCharacterOfPosition(position).line + 1;
    if (rules.includes('no-unreachable')) for (const position of unreachable) findings.push({ file, line: line(position), rule: 'no-unreachable' });
    if (rules.includes('no-fallthrough')) for (const position of fallthrough) findings.push({ file, line: line(position), rule: 'no-fallthrough' });
    if (rules.includes('array-callback-return')) for (const { at } of callbacks) findings.push({ file, line: line(at), rule: 'array-callback-return' });
  }
  return findings;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { measureOwner } = await import('../../tools/owner-evidence.js');
  const { codesOf, testFileOf } = await import('../../tools/upstream-snippets.js');
  const { Linter } = await import('eslint');
  const { values } = parseArgs({ options: { out: { type: 'string' }, rules: { type: 'string' } } });
  const rules = values.rules ? values.rules.split(',') : ['no-unreachable', 'no-fallthrough', 'array-callback-return'];
  const started = performance.now();
  // Extra fixtures: the snippets ESLint can parse, as a module or as a script.
  const extraDir = fileURLToPath(new URL('../../.work/flow-extra', import.meta.url));
  await rm(extraDir, { force: true, recursive: true });
  await mkdir(extraDir, { recursive: true });
  const linter = new Linter();
  const parses = (/** @type {string} */ code) => ['module', 'commonjs'].some(sourceType => linter.verify(code, { languageOptions: { ecmaVersion: 'latest', sourceType: /** @type {'module'|'commonjs'} */ (sourceType) } }).every(message => !message.fatal));
  /** @type {string[]} */
  const fixtures = [];
  for (const rule of CODE_PATH_RULES) {
    for (const code of codesOf(await testFileOf(rule))) {
      if (!parses(code)) continue;
      const file = path.join(extraDir, `${fixtures.length}.js`);
      await writeFile(file, code);
      fixtures.push(file);
    }
  }
  const result = await measureOwner({ check: checker(rules), fixtures, name: 'flow-reach', rules });
  if (values.out) await writeFile(path.resolve(values.out), `${JSON.stringify({ result, typescript: ts.version }, undefined, 2)}\n`);
  for (const [rule, { corpora }] of Object.entries(result)) {
    process.stdout.write(`${rule}\n`);
    for (const { agree, corpus, eslint, extra, missed } of corpora) {
      process.stdout.write(`  ${corpus.name}: ESLint ${eslint}, agree ${agree}, missed ${missed.length}, extra ${extra.length}\n`);
      for (const { at } of [...missed.slice(0, 5).map(m => ({ at: `missed ${m.at}` })), ...extra.slice(0, 5).map(e => ({ at: `extra ${e.at}` }))]) process.stdout.write(`    ${at}\n`);
    }
  }
  process.stdout.write(`(${Math.round((performance.now() - started) / 1000)} s)\n`);
}
