// Moves ast-grep ports between neostandard/candidates/ and neostandard/rules/ to match the
// evidence: exact ports ship (rules/<name>/<name>.yml, one directory each), all others are
// candidates. Uses `git mv` so history follows the files, then rewrites the paths recorded
// in evidence/differential.json. Run after a full differential run, before ledger.js.
//
//   node native/tools/promote.js

import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { loadPortedRules, NATIVE_DIR } from './differential.js';

const run = promisify(execFile);
const DISTRIBUTION = path.join(NATIVE_DIR, 'neostandard');
const EVIDENCE = path.join(NATIVE_DIR, 'evidence/differential.json');

const evidence = JSON.parse(await readFile(EVIDENCE, 'utf8'));
/** @type {string[]} */
const moves = [];
for (const port of await loadPortedRules()) {
  const status = evidence.rules[port.eslint]?.status;
  if (!status) throw new Error(`${port.file} has no evidence: run differential.js --out first`);
  const name = path.basename(port.file);
  const target = status === 'exact' ? `rules/${name.slice(0, -'.yml'.length)}/${name}` : `candidates/${name}`;
  if (target === port.file) continue;
  await mkdir(path.dirname(path.join(DISTRIBUTION, target)), { recursive: true });
  await run('git', ['mv', port.file, target], { cwd: DISTRIBUTION });
  moves.push(`${port.file} -> ${target}`);
}

// Several files can port one ESLint rule (variants); the evidence records one of them.
for (const port of await loadPortedRules()) {
  const entry = evidence.rules[port.eslint];
  if (entry && path.basename(entry.astGrepRule) === path.basename(port.file)) entry.astGrepRule = `neostandard/${port.file}`;
}
for (const entry of /** @type {Array<{ astGrepRule: string, status: string }>} */ (Object.values(evidence.rules))) {
  const shipped = entry.astGrepRule.startsWith('neostandard/rules/');
  const exact = entry.status === 'exact';
  if (shipped !== exact) throw new Error(`inconsistent after moves: ${JSON.stringify(entry)}`);
}
await writeFile(EVIDENCE, `${JSON.stringify(evidence, undefined, 2)}\n`);
process.stdout.write(moves.length ? `${moves.join('\n')}\n` : 'nothing to move\n');
