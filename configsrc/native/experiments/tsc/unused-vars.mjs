// no-unused-vars against tsc's noUnusedLocals, matched by (file, variable name) rather than
// (file, line): ESLint reports a variable that is only ever assigned at its last write, tsc at
// its declaration, so line matching counts one finding as a miss and an extra.
//
//   node native/experiments/tsc/unused-vars.mjs [--out <file>]

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import ts from 'typescript';

import {
  eslintFor, fixtureCorpus, realCorpus, REPO_ROOT,
} from '../../tools/differential.js';
import { BASE_OPTIONS } from '../../tools/tsc-coverage.js';

/** Codes that name the unused binding in their message, and codes that cover a whole list. */
const NAMED = new Set([6133, 6196]);
const ALL_OF = new Set([6192, 6198, 6199]);

/**
 * @param {string[]} files
 * @returns {Promise<{ found: Array<{ file: string, line: number, name: string }>, unparsable: Set<string> }>}
 */
async function eslintUnused (files) {
  const { module, script } = await eslintFor(['no-unused-vars']);
  /** @type {Array<{ file: string, line: number, name: string }>} */
  const found = [];
  /** @type {string[]} */
  const retry = [];
  /** @type {Set<string>} */
  const unparsable = new Set();
  const consume = (/** @type {import('eslint').ESLint.LintResult[]} */ results, /** @type {(file: string) => void} */ onFatal) => {
    for (const result of results) {
      if (result.messages.some(message => message.fatal)) {
        onFatal(result.filePath);
        continue;
      }
      for (const message of result.messages) {
        if (message.ruleId !== 'no-unused-vars') continue;
        const name = /^'([^']+)'/.exec(message.message)?.[1] ?? '?';
        found.push({ file: path.relative(REPO_ROOT, result.filePath), line: message.line, name });
      }
    }
  };
  consume(await module.lintFiles(files), file => { retry.push(file); });
  if (retry.length > 0) consume(await script.lintFiles(retry), file => unparsable.add(file));
  return { found, unparsable };
}

/**
 * @param {string[]} files
 * @returns {Array<{ code: number, file: string, line: number, name: string, text: string }>}
 */
function tscUnused (files) {
  const options = { ...BASE_OPTIONS, noUnusedLocals: true };
  const host = ts.createCompilerHost(options);
  const original = host.getSourceFile.bind(host);
  const corpus = new Set(files);
  host.getSourceFile = (fileName, version, onError, create) => {
    if (!corpus.has(path.resolve(fileName))) return original(fileName, version, onError, create);
    const text = ts.sys.readFile(fileName);
    return text === undefined ? undefined : ts.createSourceFile(fileName, text.replaceAll(/@ts-(?=ignore|nocheck|expect-error|check)/g, '@xx-'), version, true);
  };
  /** @type {Array<{ code: number, file: string, line: number, name: string, text: string }>} */
  const found = [];
  const program = ts.createProgram(files, options, host);
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (!source) continue;
    for (const diagnostic of program.getSemanticDiagnostics(source)) {
      if (diagnostic.start === undefined || !(NAMED.has(diagnostic.code) || ALL_OF.has(diagnostic.code))) continue;
      const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
      const line = source.getLineAndCharacterOfPosition(diagnostic.start).line + 1;
      const name = NAMED.has(diagnostic.code) ? (/^'([^']+)'/.exec(message)?.[1] ?? '?') : '*';
      found.push({ code: diagnostic.code, file: path.relative(REPO_ROOT, file), line, name, text: source.text.split('\n')[line - 1]?.trim().slice(0, 100) ?? '' });
    }
  }
  return found;
}

/**
 * @param {{ file: string, line: number }} item
 * @returns {Promise<string>}
 */
const lineText = async ({ file, line }) => (await readFile(path.join(REPO_ROOT, file), 'utf8')).split('\n')[line - 1]?.trim().slice(0, 100) ?? '';

/**
 * @param {{ name: string, text: string }} item
 * @returns {string}
 */
const tscClass = ({ name, text }) => {
  if (name.startsWith('#')) return 'private class member';
  if (/^\*|@import|@typedef|@type/.test(text)) return 'JSDoc import or type';
  return 'other';
};

/**
 * @param {string} name
 * @param {string[]} files
 */
async function measure (name, files) {
  const eslint = await eslintUnused(files);
  const tsc = tscUnused(files.filter(file => !eslint.unparsable.has(file)));
  /** @type {Map<string, Array<{ file: string, line: number, name: string }>>} */
  const pending = new Map();
  for (const item of eslint.found) {
    const key = `${item.file}\0${item.name}`;
    pending.set(key, [...(pending.get(key) ?? []), item]);
  }
  let sameLine = 0;
  let otherLine = 0;
  /** @type {Array<{ eslintLine: number, file: string, name: string, tscLine: number, unambiguous: boolean }>} */
  const otherLinePairs = [];
  /** @param {string} file @param {string} binding */
  const countIn = (file, binding) => eslint.found.filter(item => item.file === file && item.name === binding).length + tsc.filter(item => item.file === file && item.name === binding).length;
  /** @type {typeof tsc} */
  const tscOnly = [];
  /** @type {Set<string>} */
  const allOfLines = new Set();
  for (const item of tsc) {
    if (item.name === '*') {
      allOfLines.add(`${item.file}:${item.line}`);
      continue;
    }
    const candidates = pending.get(`${item.file}\0${item.name}`);
    if (!candidates?.length) {
      tscOnly.push(item);
      continue;
    }
    const index = Math.max(0, candidates.findIndex(candidate => candidate.line === item.line));
    const [match] = candidates.splice(index, 1);
    if (match?.line === item.line) {
      sameLine += 1;
    } else if (match) {
      otherLine += 1;
      otherLinePairs.push({ eslintLine: match.line, file: item.file, name: item.name, tscLine: item.line, unambiguous: countIn(item.file, item.name) === 2 });
    }
  }
  // A "1 of these are all unused" diagnostic stands for every ESLint finding on its line.
  let byAllOf = 0;
  /** @type {Array<{ file: string, line: number, name: string, text: string }>} */
  const eslintOnly = [];
  for (const items of pending.values()) {
    for (const item of items) {
      if (allOfLines.has(`${item.file}:${item.line}`)) byAllOf += 1;
      else eslintOnly.push({ ...item, text: await lineText(item) });
    }
  }
  /** @type {Record<string, number>} */
  const tscOnlyByClass = {};
  for (const item of tscOnly) tscOnlyByClass[tscClass(item)] = (tscOnlyByClass[tscClass(item)] ?? 0) + 1;
  return {
    corpus: { files: files.length - eslint.unparsable.size, name },
    eslint: eslint.found.length,
    eslintOnly,
    matched: { byAllOf, otherLine, sameLine },
    otherLinePairs,
    tsc: tsc.length,
    tscOnly: tscOnly.map(item => ({ ...item, 'class': tscClass(item) })),
    tscOnlyByClass,
  };
}

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const corpora = [await measure('fixtures', await fixtureCorpus()), await measure('real', await realCorpus())];
if (values.out) await writeFile(values.out, JSON.stringify({ corpora, typescript: ts.version }, undefined, 2) + '\n');
for (const c of corpora) {
  console.log(c.corpus.name, c.corpus.files, 'files; eslint', c.eslint, 'tsc', c.tsc, 'matched', JSON.stringify(c.matched), 'eslintOnly', c.eslintOnly.length, 'tscOnly', JSON.stringify(c.tscOnlyByClass));
  for (const item of c.eslintOnly) console.log('  eslint-only', `${item.file}:${item.line}`, item.name, '|', item.text);
  const unclassified = c.tscOnly.filter(entry => entry.class === 'other');
  for (const item of unclassified) console.log('  tsc-only', `${item.file}:${item.line}`, item.code, item.name, '|', item.text);
}
