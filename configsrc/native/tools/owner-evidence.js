// The evidence runner for owners that are not ast-grep ports (neostandard/tsc.js,
// neostandard/scope.js): the owner against ESLint under neostandard, per rule, compared per
// (file, line) as multisets, on every corpus the ports face (ADR 0020):
//
//   fixtures        the differential's fixtures
//   own-fixtures    the owner's own fixtures, if it has any (ESLint must parse every one)
//   real            the lockfile-pinned real corpus
//   eslint-tests    the snippets of ESLint's own tests for the owner's rules (upstream-snippets.js;
//                   the network on first run per tag)
//   parens-sweep    the parenthesis variants of those snippets and of the own fixtures
//   comments-sweep  their comment variants (sweep-variants.js)
//
// Every rule runs on every file of every corpus, not only on its own tests. An owner may own a rule
// only when every corpus agrees exactly (tools/ledger.js).

import {
  mkdir, readdir, readFile, rm, writeFile,
} from 'node:fs/promises';
import path from 'node:path';

import ts from 'typescript';

import { HARMLESS, hasMisreadMember, OF_MISREAD, parseDiagnostics } from '../neostandard/misread.js';
import { parse } from '../neostandard/scope/model.js';
import {
  fixtureCorpus, NATIVE_DIR, realCorpus, REPO_ROOT, runEslint,
} from './differential.js';
import { lockfiles } from './digests.js';
import { commentVariants, parenVariants } from './sweep-variants.js';
import { codesOf, testFileOf } from './upstream-snippets.js';

/** @typedef {{ file: string, line: number, rule: string }} OwnerFinding */
/** @typedef {{ at: string, label: string }} Difference */
/** @typedef {{ corpus: { name: string, files: number, excludedUnparsable: number, excludedUnchecked: number }, agree: number, eslint: number, missed: Difference[], extra: Difference[] }} CorpusResult */

/**
 * Writes each snippet to its own file under .work/<name>/<corpus>/, keeping the extension given.
 *
 * @param {string} dir
 * @param {Array<{ code: string, extension: string }>} snippets
 * @returns {Promise<string[]>}
 */
async function snippetFiles (dir, snippets) {
  await rm(dir, { force: true, recursive: true });
  await mkdir(dir, { recursive: true });
  /** @type {string[]} */
  const files = [];
  for (const { code, extension } of snippets) {
    const file = path.join(dir, `${files.length}${extension}`);
    await writeFile(file, code.endsWith('\n') ? code : `${code}\n`);
    files.push(file);
  }
  return files;
}

/**
 * Every corpus an owner faces, for the rules given: [name, absolute files].
 *
 * @param {object} owner
 * @param {string} owner.name names the work directory
 * @param {string[]} owner.rules the ESLint rules whose tests to take
 * @param {string[]} [owner.fixtures] its own fixtures
 * @returns {Promise<Array<[string, string[]]>>}
 */
export async function ownerCorpora ({ fixtures = [], name, rules }) {
  const work = path.join(NATIVE_DIR, '.work', name);
  const upstream = [];
  for (const rule of rules) for (const code of codesOf(await testFileOf(rule))) upstream.push({ code, extension: '.js' });
  const own = await Promise.all(fixtures.map(async file => ({ code: await readFile(file, 'utf8'), extension: path.extname(file) })));
  const toVary = [...own, ...upstream];
  const variantsOf = (/** @type {(code: string) => string[]} */ generate) => toVary.flatMap(({ code, extension }) => generate(code).map(variant => ({ code: variant, extension })));
  return [
    ['fixtures', await fixtureCorpus()],
    ...(fixtures.length ? /** @type {Array<[string, string[]]>} */ ([['own-fixtures', fixtures]]) : []),
    ['real', await realCorpus()],
    ['eslint-tests', await snippetFiles(path.join(work, 'eslint-tests'), upstream)],
    ['parens-sweep', await snippetFiles(path.join(work, 'parens-sweep'), variantsOf(parenVariants))],
    ['comments-sweep', await snippetFiles(path.join(work, 'comments-sweep'), variantsOf(commentVariants))],
  ];
}

/**
 * The owners read files with TypeScript's parser, which ESLint's referee does not: a file both
 * accept must have the tree ESLint has. Fails on a parse diagnostic outside what was measured
 * harmless (misread.js HARMLESS), and on an unchecked file that is not a misread member name
 * (UPSTREAM.md U22): an unchecked file for any other reason, such as a stack overflow, would
 * otherwise leave the comparison unseen.
 *
 * @param {string[]} usable the files ESLint parses
 * @param {string[]} unchecked the files the owner left unchecked
 * @returns {Promise<void>}
 */
async function assertParsedAsEslint (usable, unchecked) {
  const left = new Set(unchecked);
  for (const file of usable) {
    const source = parse(file, await readFile(file, 'utf8'));
    const misread = hasMisreadMember(source);
    if (left.has(file) !== misread) throw new Error(`${file}: ${misread ? 'misread by TypeScript (U22) but checked' : 'left unchecked, not for a misread member name (U22)'}`);
    const unexpected = parseDiagnostics(source).filter(diagnostic => !HARMLESS.has(diagnostic.code) && !(misread && OF_MISREAD.has(diagnostic.code)));
    if (unexpected.length) throw new Error(`${file}: TypeScript reports ${unexpected.map(diagnostic => `${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`).join('; ')}, where ESLint parses it: its tree may differ`);
  }
}

/**
 * @param {object} owner
 * @param {string} owner.name names the work directory
 * @param {string[]} owner.rules the ESLint rules it owns
 * @param {(files: string[], unchecked: string[]) => OwnerFinding[]} owner.check collects the files it
 *   could not check in unchecked; ESLint's findings there are left out, and counted
 * @param {string[]} [owner.fixtures] its own fixtures
 * @param {boolean} [owner.typescriptParser] it reads files with TypeScript's parser: fail on a file
 *   whose tree may differ from ESLint's, or that it left unchecked for another reason
 * @param {(key: string, side: 'missed'|'extra', rule: string) => Promise<string>} [owner.labelOf] the class of a difference
 * @returns {Promise<Record<string, { corpora: CorpusResult[] }>>} per rule
 */
export async function measureOwner ({
  check, fixtures = [], labelOf = async () => 'unclassified', name, rules, typescriptParser = false,
}) {
  const corpora = await ownerCorpora({ fixtures, name, rules });
  /** @type {Record<string, { corpora: CorpusResult[] }>} */
  const result = Object.fromEntries(rules.map(rule => [rule, { corpora: [] }]));
  for (const [corpus, files] of corpora) {
    const eslint = await runEslint(files, rules);
    const unparsable = new Set(eslint.unparsable);
    if (corpus === 'own-fixtures' && unparsable.size) throw new Error(`ESLint cannot parse ${[...unparsable].join(', ')}`);
    const usable = files.filter(file => !unparsable.has(file));
    /** @type {Map<string, Map<string, number>>} */
    const found = new Map(rules.map(rule => [rule, new Map()]));
    /** @type {string[]} */
    const unchecked = [];
    const findings = check(usable, unchecked);
    if (corpus === 'own-fixtures' && unchecked.length) throw new Error(`the owner cannot check ${unchecked.join(', ')}`);
    if (typescriptParser) await assertParsedAsEslint(usable, unchecked);
    const uncheckedKeys = new Set(unchecked.map(file => path.relative(REPO_ROOT, file)));
    for (const { file, line, rule } of findings) {
      const counts = found.get(rule);
      if (!counts) continue;
      const key = `${path.relative(REPO_ROOT, file)}:${line}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const rule of rules) {
      const expected = eslint.findings.get(rule) ?? new Map();
      const actual = found.get(rule) ?? new Map();
      let agree = 0;
      let total = 0;
      /** @type {Difference[]} */
      const missed = [];
      /** @type {Difference[]} */
      const extra = [];
      for (const key of [...new Set([...expected.keys(), ...actual.keys()])].toSorted()) {
        if (uncheckedKeys.has(key.slice(0, key.lastIndexOf(':')))) continue;
        const a = expected.get(key) ?? 0;
        const b = actual.get(key) ?? 0;
        total += a;
        agree += Math.min(a, b);
        for (let index = b; index < a; index += 1) missed.push({ at: key, label: await labelOf(key, 'missed', rule) });
        for (let index = a; index < b; index += 1) extra.push({ at: key, label: await labelOf(key, 'extra', rule) });
      }
      result[rule]?.corpora.push({
        agree, corpus: { excludedUnchecked: unchecked.length, excludedUnparsable: unparsable.size, files: usable.length - unchecked.length, name: corpus }, eslint: total, extra, missed,
      });
    }
  }
  return result;
}

/**
 * @param {{ corpora: Array<{ corpus: { name: string }, missed: unknown[], extra: unknown[] }> }} evidence one rule's
 * @returns {boolean} whether it agrees exactly on every corpus, the differential's fixtures and the
 *   real corpus first
 */
export const isExact = evidence => evidence.corpora[0]?.corpus.name === 'fixtures' &&
  evidence.corpora.some(corpus => corpus.corpus.name === 'real') &&
  evidence.corpora.length >= 5 &&
  evidence.corpora.every(corpus => corpus.missed.length === 0 && corpus.extra.length === 0);

const TOOLS = ['owner-evidence.js', 'sweep-variants.js', 'upstream-snippets.js'].map(file => path.join(NATIVE_DIR, 'tools', file));
const DISTRIBUTION = path.join(NATIVE_DIR, 'neostandard');

/**
 * What an owner's evidence was measured on, for the freshness check: the fixtures, the tools that
 * build the corpora, the owner's own files and the lockfiles (which pin ESLint, so its tests' tag,
 * and the real corpus).
 *
 * @param {string[]} files the owner's own
 * @returns {Promise<string[]>}
 */
export const ownerInputs = async files => [...(await fixtureCorpus()), ...TOOLS, ...files, ...lockfiles()];

/** @returns {Promise<string[]>} */
/** tools/tsc-coverage.js's inputs, as `--corpus all` measures them. */
export const tscInputs = async () => ownerInputs([path.join(NATIVE_DIR, 'tools/tsc-coverage.js'), ...(await scopeFixtures()), ...(await tscFixtures())]);

export const TSC_FIXTURES_DIR = path.join(NATIVE_DIR, 'fixtures/tsc');

/** @returns {Promise<string[]>} neostandard/tsc.js's own fixtures */
export const tscFixtures = async () => (await readdir(TSC_FIXTURES_DIR)).toSorted().map(file => path.join(TSC_FIXTURES_DIR, file));

export const tscOwnerInputs = async () => ownerInputs([...['comment-globals.js', 'tsc.js', 'globals.d.ts', 'misread.js', 'scope/model.js'].map(file => path.join(DISTRIBUTION, file)), ...(await tscFixtures())]);

export const SCOPE_FIXTURES_DIR = path.join(NATIVE_DIR, 'fixtures/scope');

/** @returns {Promise<string[]>} */
export const scopeFixtures = async () => (await readdir(SCOPE_FIXTURES_DIR)).toSorted().map(file => path.join(SCOPE_FIXTURES_DIR, file));

/** @returns {Promise<string[]>} */
export const commentGlobalsInputs = async () => ownerInputs([
  ...['comment-globals.js', 'globals.d.ts', 'misread.js', 'scope.js', 'scope/flow.js', 'scope/model.js', 'scope/rules.js', 'scope/syntax.js', 'tsc.js'].map(file => path.join(DISTRIBUTION, file)),
  path.join(NATIVE_DIR, 'tools/comment-globals-evidence.js'),
  ...(await scopeFixtures()),
  ...(await tscFixtures()),
]);

/** @returns {Promise<string[]>} */
export const scopeInputs = async () => ownerInputs([...['comment-globals.js', 'globals.d.ts', 'misread.js', 'scope.js', 'scope/flow.js', 'scope/model.js', 'scope/rules.js', 'scope/syntax.js'].map(file => path.join(DISTRIBUTION, file)), ...(await scopeFixtures())]);
