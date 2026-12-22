// Spike (D3, "tsc first"): can a filtered TypeScript check own the residual rules that have a tsc
// candidate in the ledger, as neostandard/no-undef.js owns no-undef (ADR 0022)? Each rule is a set
// of diagnostic codes plus, where a code is shared, a test on the node it is reported at. The
// result is scored by tools/owner-evidence.js on every corpus, as the shipped owners are.
//
// The check loads TypeScript's own ES lib (no DOM), unlike no-undef.js, which declares ESLint's
// globals as `any`: no-obj-calls needs Math, JSON and the rest typed as not callable.
//
//   node native/experiments/tsc/filtered.mjs [--rules no-obj-calls,...] [--out file]
//
// Not shipped. Results go in experiments/tsc/README.md.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import ts from 'typescript';

import { measureOwner } from '../../tools/owner-evidence.js';
import { hasFallthroughComment } from '../flow/reach.mjs';

const KINDS = new Set(['.js', '.cjs', '.mjs']);

/**
 * @param {ts.Node} node
 * @param {(node: ts.Node) => boolean} test
 * @returns {boolean}
 */
const hasAncestor = (node, test) => {
  for (let current = node.parent; current; current = current.parent) if (test(current)) return true;
  return false;
};

/**
 * ESLint reports a duplicated parameter once per name, at the function; TypeScript reports every
 * declaration. This places the finding where ESLint does (the opening parenthesis of the
 * parameters), and names it so it counts once.
 *
 * @param {ts.Node} node the parameter's identifier
 * @param {ts.SourceFile} source
 * @returns {{ at: number, once: string }|undefined}
 */
const atFunction = (node, source) => {
  const fn = node.parent?.parent;
  if (!fn || !ts.isFunctionLike(fn)) return;
  // TS2300 also lands on a parameter that a function declaration in the body redeclares.
  const name = node.getText(source);
  if (fn.parameters.filter(parameter => ts.isIdentifier(parameter.name) && parameter.name.text === name).length < 2) return;
  // ESLint's location: the parameter list's opening parenthesis.
  const paren = fn.getChildren(source).find(child => child.kind === ts.SyntaxKind.OpenParenToken);
  return { at: (paren ?? fn).getStart(source), once: `${fn.pos}:${node.getText(source)}` };
};

/**
 * ESLint reports a fall-through at the next case, unless a fall-through comment precedes it;
 * TypeScript at the case that falls.
 *
 * @param {ts.Node} node
 * @param {ts.SourceFile} source
 * @returns {{ at: number, once: string }|undefined}
 */
const atNextCase = (node, source) => {
  /** @type {ts.Node|undefined} */
  let clause = node;
  while (clause && !ts.isCaseOrDefaultClause(clause)) clause = clause.parent;
  if (!clause || !ts.isCaseOrDefaultClause(clause)) return;
  const clauses = clause.parent.clauses;
  const next = clauses[clauses.indexOf(clause) + 1];
  if (!next || hasFallthroughComment(source, clause, next)) return;
  return { at: next.getStart(source), once: String(next.pos) };
};

/** @type {Record<string, { codes: number[], where?: (node: ts.Node) => boolean, place?: (node: ts.Node, source: ts.SourceFile) => { at: number, once: string }|undefined }>} */
const RULES = {
  // For comparison with the scope owner, which owns these now (ADR 0024).
  'no-class-assign': { codes: [2629] },
  'no-const-assign': { codes: [2588] },
  'no-func-assign': { codes: [2630] },
  // The residual rules with a tsc candidate.
  'no-dupe-args': { codes: [2300], place: atFunction, where: node => node.parent !== undefined && ts.isParameter(node.parent) },
  'no-dupe-class-members': { codes: [2300, 2393], where: node => hasAncestor(node, ts.isClassLike) && (node.parent === undefined || !ts.isParameter(node.parent)) },
  'no-import-assign': { codes: [2632, 2540] },
  'no-obj-calls': { codes: [2349, 2351] },
  'no-this-before-super': { codes: [17009, 17011] },
  // Control flow (D3): measured before any model of our own is written.
  'constructor-super': { codes: [2377, 2335, 17005] },
  'no-fallthrough': { codes: [7029], place: atNextCase },
  'no-unreachable': { codes: [7027] },
};

/** @type {ts.CompilerOptions} */
const OPTIONS = {
  allowJs: true,
  checkJs: true,
  lib: ['lib.es2023.d.ts'],
  module: ts.ModuleKind.Preserve,
  moduleDetection: ts.ModuleDetectionKind.Force,
  allowUnreachableCode: false,
  noEmit: true,
  noFallthroughCasesInSwitch: true,
  noResolve: true,
  target: ts.ScriptTarget.ESNext,
  types: [],
};

/**
 * @param {ts.SourceFile} source
 * @param {number} position
 * @returns {ts.Node}
 */
const nodeAt = (source, position) => {
  /** @type {ts.Node} */
  let found = source;
  /** @param {ts.Node} node */
  const visit = node => {
    if (position >= node.getStart(source) && position < node.getEnd()) {
      found = node;
      ts.forEachChild(node, visit);
    }
  };
  ts.forEachChild(source, visit);
  return found;
};

/**
 * @param {string[]} rules
 * @returns {(files: string[]) => Array<{ file: string, line: number, rule: string }>}
 */
const checker = rules => given => {
  const files = given.filter(file => KINDS.has(path.extname(file)));
  /** @type {Array<{ file: string, line: number, rule: string }>} */
  const findings = [];
  for (let index = 0; index < files.length; index += 400) {
    const chunk = files.slice(index, index + 400);
    const program = ts.createProgram(chunk, OPTIONS);
    for (const file of chunk) {
      const source = program.getSourceFile(file);
      if (!source) continue;
      /** @type {Set<string>} */
      const once = new Set();
      for (const diagnostic of [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)]) {
        if (diagnostic.start === undefined) continue;
        for (const rule of rules) {
          const { codes, place, where } = RULES[rule] ?? { codes: [] };
          if (!codes.includes(diagnostic.code)) continue;
          const node = nodeAt(source, diagnostic.start);
          if (where && !where(node)) continue;
          const placed = place ? place(node, source) : { at: diagnostic.start, once: undefined };
          if (!placed) continue;
          if (placed.once !== undefined) {
            if (once.has(`${rule}:${placed.once}`)) continue;
            once.add(`${rule}:${placed.once}`);
          }
          findings.push({ file, line: source.getLineAndCharacterOfPosition(placed.at).line + 1, rule });
        }
      }
    }
  }
  return findings;
};

const { values } = parseArgs({ options: { out: { type: 'string' }, rules: { type: 'string' } } });
const rules = values.rules ? values.rules.split(',') : Object.keys(RULES);
const started = performance.now();
const fixtures = [fileURLToPath(new URL('fixtures/dupe-args.cjs', import.meta.url))];
const result = await measureOwner({ check: checker(rules), fixtures, name: 'tsc-filtered', rules });
if (values.out) await writeFile(path.resolve(values.out), `${JSON.stringify({ result, typescript: ts.version }, undefined, 2)}\n`);
for (const [rule, { corpora }] of Object.entries(result)) {
  process.stdout.write(`${rule}\n`);
  for (const { agree, corpus, eslint, extra, missed } of corpora) {
    process.stdout.write(`  ${corpus.name}: ESLint ${eslint}, agree ${agree}, missed ${missed.length}, extra ${extra.length}\n`);
    for (const { at } of [...missed.slice(0, 4).map(m => ({ at: `missed ${m.at}` })), ...extra.slice(0, 4).map(e => ({ at: `extra ${e.at}` }))]) process.stdout.write(`    ${at}\n`);
  }
}
process.stdout.write(`(${Math.round((performance.now() - started) / 1000)} s)\n`);
