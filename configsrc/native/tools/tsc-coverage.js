// Which neostandard rules does the TypeScript checker (checkJs) cover, measured rather
// than assumed?
//
// ESLint (neostandard's effective config, only the candidate rules on, inline config off)
// and the TypeScript checker run over the same files as differential.js. Each candidate
// rule maps to the TypeScript diagnostic codes that express it; findings are compared
// per rule as multisets of (file, line).
//
// Status:
//   exact      every finding agrees (and the rule fires on the fixtures)
//   covers     every ESLint finding has a TypeScript finding; TypeScript reports more
//              (stricter, e.g. it reports both duplicate declarations)
//   partial    some ESLint findings have no TypeScript counterpart
//   none       no ESLint finding is matched
//
// Corpora (--corpus all, the default): the differential's fixtures, the real corpus, and, as the
// shipped owners face (tools/owner-evidence.js), ESLint's own tests for the mapped rules and their
// parenthesis and comment variants, and the owners' own fixtures (fixtures/scope/, fixtures/tsc/).
// Every rule is compared on every corpus.
//
// TypeScript's own suppression comments (@ts-ignore, @ts-nocheck, @ts-expect-error) are
// neutralized, as ESLint runs with allowInlineConfig: false. Type errors that have no
// ESLint counterpart are not compared: only the mapped codes count.
//
//   node native/tools/tsc-coverage.js [--corpus fixtures|real|all] [--out evidence/tsc-coverage.json]

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import ts from 'typescript';

import { digestFiles, lockfiles } from './digests.js';
import {
  fixtureCorpus, NATIVE_DIR, realCorpus, REPO_ROOT, runEslint,
} from './differential.js';
import {
  ownerCorpora, scopeFixtures, tscFixtures, tscInputs,
} from './owner-evidence.js';

/**
 * ESLint rule -> TypeScript diagnostic codes that express it. Each mapping was checked by
 * hand against a probe file; the measurement below is what decides the status.
 *
 * @type {Record<string, { codes: number[], compilerOptions?: ts.CompilerOptions, messageFilter?: RegExp, note: string }>}
 */
export const MAPPING = {
  'constructor-super': { codes: [2377, 17_009], note: 'TS2377 derived constructor without super(); TS17009 this before super' },
  'no-class-assign': { codes: [2629], note: 'TS2629 cannot assign to a class' },
  'no-const-assign': { codes: [2588], note: 'TS2588 cannot assign to a constant' },
  'no-dupe-args': { codes: [2300], note: 'TS2300 duplicate identifier (parameters)' },
  'no-dupe-class-members': { codes: [2393, 2300], note: 'TS2393 duplicate function implementation, TS2300 duplicate identifier; TypeScript reports both declarations' },
  'no-dupe-keys': { codes: [1117], note: 'TS1117 object literal with duplicate properties' },
  'no-func-assign': { codes: [2630], note: 'TS2630 cannot assign to a function' },
  'no-import-assign': { codes: [2632, 2540], note: 'TS2632 cannot assign to an import; TS2540 read-only property (namespace import member)' },
  'no-obj-calls': { codes: [2349, 2351], messageFilter: /\b(?:Math|JSON|Reflect|Atomics|Intl)\b/, note: 'TS2349 not callable, TS2351 not constructable, restricted to the global non-callable objects' },
  'no-redeclare': { codes: [2451, 2300], note: 'TS2451 cannot redeclare block-scoped variable; TypeScript allows var redeclaration' },
  'no-this-before-super': { codes: [17_009, 17_011], note: 'TS17009 this before super, TS17011 super property before super' },
  'no-undef': { codes: [2304, 2552, 2580, 2581, 2582, 2583, 2584, 2591, 2592, 2593, 2662], note: 'TS2304 cannot find name, and its "did you mean / install types" variants' },
  'no-unreachable': { codes: [7027], compilerOptions: { allowUnreachableCode: false }, note: 'TS7027 unreachable code (allowUnreachableCode: false)' },
  'no-unused-vars': { codes: [6133, 6196, 6198, 6199, 6205], compilerOptions: { noUnusedLocals: true }, note: 'noUnusedLocals; neostandard sets args: none, so noUnusedParameters stays off' },
  'no-use-before-define': { codes: [2448, 2449, 2450], note: 'TS2448/2449/2450 used before declaration (block-scoped, class, enum)' },
};

/** @type {ts.CompilerOptions} */
export const BASE_OPTIONS = {
  allowJs: true,
  checkJs: true,
  lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'],
  maxNodeModuleJsDepth: 0,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  noEmit: true,
  skipLibCheck: true,
  target: ts.ScriptTarget.ES2022,
  typeRoots: [path.join(NATIVE_DIR, '../node_modules/@types')],
  types: ['node'],
};

/**
 * Same length, so diagnostic positions are unchanged.
 *
 * @param text
 */
const neutralizeSuppressions = (/** @type {string} */ text) => text.replaceAll(/@ts-(?=ignore|nocheck|expect-error|check)/g, '@xx-');

/**
 * @param {string[]} files
 * @param {typeof MAPPING} [mapping]
 * @param {{ diagnostics: number, mapped: number }} [stats] counts every diagnostic in the corpus files, and those with a mapped code
 * @param {{ options?: ts.CompilerOptions, roots?: string[] }} [setup] option overrides, and extra root files (such as a globals declaration)
 * @returns {Promise<Map<string, Map<string, number>>>} rule -> "file:line" -> count
 */
export async function runTsc (files, mapping = MAPPING, stats, setup = {}) {
  const options = { ...BASE_OPTIONS, ...setup.options };
  for (const { compilerOptions } of Object.values(mapping)) Object.assign(options, compilerOptions);
  /** @type {Map<number, string[]>} */
  const byCode = new Map();
  for (const [rule, { codes }] of Object.entries(mapping)) {
    for (const code of codes) byCode.set(code, [...(byCode.get(code) ?? []), rule]);
  }
  /** @type {Map<string, Map<string, number>>} */
  const findings = new Map();
  const host = ts.createCompilerHost(options);
  const originalGetSourceFile = host.getSourceFile.bind(host);
  const corpus = new Set(files);
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
    if (!corpus.has(path.resolve(fileName))) return originalGetSourceFile(fileName, languageVersion, onError, shouldCreate);
    const text = ts.sys.readFile(fileName);
    return text === undefined ? undefined : ts.createSourceFile(fileName, neutralizeSuppressions(text), languageVersion, true);
  };
  for (let index = 0; index < files.length; index += 400) {
    const chunk = files.slice(index, index + 400);
    const program = ts.createProgram([...chunk, ...(setup.roots ?? [])], options, host);
    for (const file of chunk) {
      const source = program.getSourceFile(file);
      if (!source) continue;
      for (const diagnostic of [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)]) {
        const rules = byCode.get(diagnostic.code);
        if (stats) {
          stats.diagnostics += 1;
          if (rules) stats.mapped += 1;
        }
        if (!rules || diagnostic.start === undefined) continue;
        const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
        const line = source.getLineAndCharacterOfPosition(diagnostic.start).line + 1;
        const key = `${path.relative(REPO_ROOT, file)}:${line}`;
        for (const rule of rules) {
          const filter = mapping[rule]?.messageFilter;
          if (filter && !filter.test(message)) continue;
          const perRule = findings.get(rule) ?? new Map();
          perRule.set(key, (perRule.get(key) ?? 0) + 1);
          findings.set(rule, perRule);
        }
      }
    }
  }
  return findings;
}

/**
 * @param {Map<string, number>|undefined} eslint
 * @param {Map<string, number>|undefined} tsc
 */
export function compare (eslint = new Map(), tsc = new Map()) {
  let agree = 0;
  /** @type {string[]} */
  const eslintOnly = [];
  /** @type {string[]} */
  const tscOnly = [];
  for (const key of new Set([...eslint.keys(), ...tsc.keys()])) {
    const a = eslint.get(key) ?? 0;
    const b = tsc.get(key) ?? 0;
    // Line grain: TypeScript may report one construct more than once on a line (both
    // duplicates); a line counts as agreeing when both engines report it.
    if (a > 0 && b > 0) agree += a;
    else if (a > 0) eslintOnly.push(key);
    else tscOnly.push(key);
  }
  return {
    agree, eslint: eslint.values().reduce((sum, n) => sum + n, 0), eslintOnly: eslintOnly.toSorted().slice(0, 25), eslintOnlyLines: eslintOnly.length, tscOnly: tscOnly.toSorted().slice(0, 25), tscOnlyLines: tscOnly.length,
  };
}

/**
 * @param {string} name
 * @param {string[]} files
 */
export async function measure (name, files) {
  const rules = Object.keys(MAPPING);
  const eslint = await runEslint(files, rules);
  const unparsable = new Set(eslint.unparsable);
  const usable = files.filter(file => !unparsable.has(file));
  const tsc = await runTsc(usable);
  return { corpus: { excludedUnparsable: unparsable.size, files: usable.length, name }, perRule: Object.fromEntries(rules.map(rule => [rule, compare(eslint.findings.get(rule), tsc.get(rule))])) };
}

/**
 * @param {Array<Awaited<ReturnType<typeof measure>>>} corpora
 * @param {string} rule
 * @returns {'exact'|'covers'|'partial'|'none'|'untested'}
 */
export function statusFor (corpora, rule) {
  const all = corpora.map(corpus => corpus.perRule[rule]);
  const eslintTotal = all.reduce((sum, r) => sum + (r?.eslint ?? 0), 0);
  if (eslintTotal === 0) return 'untested';
  const missed = all.reduce((sum, r) => sum + (r?.eslintOnlyLines ?? 0), 0);
  const extra = all.reduce((sum, r) => sum + (r?.tscOnlyLines ?? 0), 0);
  const agreed = all.reduce((sum, r) => sum + (r?.agree ?? 0), 0);
  if (agreed === 0) return 'none';
  if (missed > 0) return 'partial';
  return extra === 0 ? 'exact' : 'covers';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { corpus: { 'default': 'all', type: 'string' }, out: { type: 'string' } } });
  /** @type {Array<Awaited<ReturnType<typeof measure>>>} */
  const corpora = [];
  if (values.corpus === 'all') {
    for (const [name, files] of await ownerCorpora({ fixtures: [...(await scopeFixtures()), ...(await tscFixtures())], name: 'tsc-coverage', rules: Object.keys(MAPPING) })) corpora.push(await measure(name, files));
  } else {
    if (values.corpus !== 'real') corpora.push(await measure('fixtures', await fixtureCorpus()));
    if (values.corpus !== 'fixtures') corpora.push(await measure('real', await realCorpus()));
  }
  const report = {
    corpora,
    // The options a project's tsconfig.json must set for a rule's evidence to hold: checking
    // JavaScript at all, and the rule's own (tools/layer.js checks a layer's tsconfig.json).
    requires: { allowJs: true, checkJs: true },
    // The fixtures measured: a later edit makes this evidence stale (tools/layer.js refuses it).
    inputs: await digestFiles(values.corpus === 'all' ? await tscInputs() : [...(values.corpus === 'real' ? [] : await fixtureCorpus()), ...lockfiles()]),
    rules: Object.fromEntries(Object.entries(MAPPING).map(([rule, { codes, compilerOptions = {}, note }]) => [rule, { codes, compilerOptions, note, status: statusFor(corpora, rule) }])),
    versions: {
      eslint: (await import('eslint')).ESLint.version,
      neostandard: JSON.parse(await readFile(path.join(REPO_ROOT, 'node_modules/neostandard/package.json'), 'utf8')).version,
      typescript: ts.version,
    },
  };
  if (values.out) await writeFile(path.resolve(NATIVE_DIR, values.out), `${JSON.stringify(report, undefined, 2)}\n`);
  for (const rule of Object.keys(MAPPING)) {
    const cells = corpora.map(({ corpus, perRule }) => {
      const r = perRule[rule];
      return `${corpus.name} ${r?.agree}/${r?.eslint}e  -${r?.eslintOnlyLines} +${r?.tscOnlyLines}`;
    });
    process.stdout.write(`${report.rules[rule]?.status.padEnd(9)} ${rule.padEnd(24)} ${cells.join(' '.repeat(3))}\n`);
  }
}
