// no-useless-escape's ast-grep candidate (neostandard/candidates/no-useless-escape.yml) on every
// corpus of tools/owner-evidence.js, at line grain (STATUS decision 8). The candidate reports a
// regular expression or string once, where ESLint reports each useless escape in it, so it is
// expected to miss counts on lines it reports; this also lists the lines it does not report.
//
//   node native/experiments/useless-escape/measure.mjs [--out experiments/useless-escape/result.json]

import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { NATIVE_DIR, REPO_ROOT } from '../../tools/differential.js';
import { measureOwner } from '../../tools/owner-evidence.js';

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const RULE = path.join(NATIVE_DIR, 'neostandard/candidates/no-useless-escape.yml');
const BIN = path.join(NATIVE_DIR, 'node_modules/.bin/ast-grep');
/** @type {Set<string>} file:line, relative to the repository root */
const portLines = new Set();

/**
 * @param {string[]} files
 * @returns {Array<{ file: string, line: number, rule: string }>}
 */
const check = (files) => {
  /** @type {Array<{ file: string, line: number, rule: string }>} */
  const found = [];
  for (let index = 0; index < files.length; index += 400) {
    // measureOwner's check is synchronous.
    // eslint-disable-next-line n/no-sync
    const run = spawnSync(BIN, ['scan', '--rule', RULE, '--json=compact', ...files.slice(index, index + 400)], { maxBuffer: 1 << 28 });
    for (const match of JSON.parse(run.stdout.toString() || '[]')) {
      const line = match.range.start.line + 1;
      portLines.add(`${path.relative(REPO_ROOT, match.file)}:${line}`);
      found.push({ file: match.file, line, rule: 'no-useless-escape' });
    }
  }
  return found;
};

const result = await measureOwner({ check, name: 'useless-escape', rules: ['no-useless-escape'] });
const corpora = result['no-useless-escape']?.corpora ?? [];
const summary = corpora.map(({ agree, corpus, eslint, extra, missed }) => {
  const missedLines = [...new Set(missed.map(({ at }) => at))];
  return {
    agree,
    corpus: corpus.name,
    eslint,
    extra: extra.map(({ at }) => at),
    linesNotReported: missedLines.filter(at => !portLines.has(at)),
    missed: missed.length,
    missedOnLines: missedLines.length,
  };
});
if (values.out) await writeFile(path.resolve(NATIVE_DIR, values.out), `${JSON.stringify(summary, undefined, 2)}\n`);
for (const row of summary) {
  process.stdout.write(`${row.corpus}: ESLint ${row.eslint}, agree ${row.agree}, missed ${row.missed} on ${row.missedOnLines} lines (${row.linesNotReported.length} not reported at all), extra ${row.extra.length}\n`);
  for (const at of row.linesNotReported) process.stdout.write(`  not reported ${at}\n`);
  for (const at of row.extra) process.stdout.write(`  extra ${at}\n`);
}
