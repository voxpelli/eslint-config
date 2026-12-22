// Experiment, since moved into the scope owner as candidates, off by default (ADR 0026, STATUS
// decision 13): the six rules are now neostandard/scope/syntax.js, and this file runs that module
// alone, without the scope model, so measure.mjs and columns.mjs time and compare it on its own.

import { readFileSync } from 'node:fs';

import { hasMisreadMember } from '../../neostandard/misread.js';
import { parse } from '../../neostandard/scope/model.js';
import { SYNTAX_RULES, syntaxFindings } from '../../neostandard/scope/syntax.js';

/** @typedef {{ file: string, line: number, column: number, message: string, rule: string }} Finding */

export const RULES = new Set(SYNTAX_RULES);

/**
 * @param {string} file
 * @param {string} raw the file's text, BOM included
 * @returns {Finding[]|undefined} undefined for a file TypeScript's parser misreads (UPSTREAM.md U22)
 */
export function checkText (file, raw) {
  const source = parse(file, raw);
  if (hasMisreadMember(source)) return;
  return syntaxFindings(source, raw.startsWith('\u{FEFF}'), SYNTAX_RULES).map(({ at, message, rule }) => {
    const { character, line } = source.getLineAndCharacterOfPosition(at);
    return { column: character + 1, file, line: line + 1, message, rule };
  });
}

/**
 * @param {string[]} files
 * @param {string[]} [unchecked]
 * @returns {Finding[]}
 */
export function checkSyntax (files, unchecked = []) {
  /** @type {Finding[]} */
  const findings = [];
  for (const file of files) {
    // eslint-disable-next-line n/no-sync -- an experiment over one file at a time, as the owners
    const found = checkText(file, readFileSync(file, 'utf8'));
    if (found) for (const finding of found) findings.push(finding);
    else unchecked.push(file);
  }
  return findings;
}
