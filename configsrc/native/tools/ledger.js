// Policy coverage ledger: every rule neostandard enables for a .js file, which engine owns
// it in the neostandard-native distribution, and the evidence for that.
//
// Ownership is only ever assigned from measured evidence:
//   ast-grep  the port agrees exactly with ESLint (evidence/differential.json)
//   tsc       never in neostandard-native: neostandard does not type-check, and owning a
//             rule through tsc would make every user run checkJs and receive all of its
//             other type errors, which is a policy change, not a port. Exact tsc results
//             are recorded as candidates for layers that already type-check (voxpelli).
//   dprint    dprint output, measured over the corpus, satisfies the rule
//             (evidence/dprint-compliance.json)
//   eslint    everything else: the residual ESLint config keeps enforcing it
// A replacement that is stricter, partial or approximate is listed as a candidate, but
// ESLint keeps the rule, so the distribution never enforces less than neostandard.
//
// Writes ledger.json, LEDGER.md and neostandard/eslint.config.js (the residual config).
//
//   node native/tools/ledger.js

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { ESLint } from 'eslint';
import neostandard from 'neostandard';

import { parse as parseYaml } from 'yaml';

import { NATIVE_DIR, REPO_ROOT } from './differential.js';

/**
 * @param {string} file
 * @returns {Promise<any>}
 */
async function readEvidence (file) {
  try {
    return JSON.parse(await readFile(path.join(NATIVE_DIR, 'evidence', file), 'utf8'));
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') return;
    throw err;
  }
}

/** @param {unknown} value */
const severityOf = (value) => (Array.isArray(value) ? value[0] : value);

const probe = new ESLint({ cwd: REPO_ROOT, overrideConfig: neostandard(), overrideConfigFile: true });
const effective = await probe.calculateConfigForFile(path.join(REPO_ROOT, 'probe.js'));
if (!effective?.rules) throw new Error('neostandard produced no effective config for probe.js');

const differential = await readEvidence('differential.json');
const tsc = await readEvidence('tsc-coverage.json');
const dprint = await readEvidence('dprint-compliance.json');

/**
 * @typedef Entry
 * @property {string} rule
 * @property {unknown[]} options
 * @property {'ast-grep'|'tsc'|'dprint'|'eslint'} owner
 * @property {string} evidence one line: what the ownership rests on
 * @property {Array<{ engine: string, status: string, detail: string }>} candidates replacements measured but not (yet) good enough
 * @property {string} [knownGaps] for ast-grep owners: what the port cannot see (from its note),
 *   which the corpus did not exercise. Exact means exact on the measured corpus, no more.
 */

/** @type {Entry[]} */
const entries = [];
for (const [rule, value] of Object.entries(effective.rules).toSorted(([a], [b]) => a.localeCompare(b))) {
  const severity = severityOf(value);
  if (severity === 0 || severity === 'off') continue;
  const options = Array.isArray(value) ? value.slice(1) : [];
  /** @type {Entry} */
  const entry = { candidates: [], evidence: 'no verified replacement', options, owner: 'eslint', rule };

  const port = differential?.rules?.[rule];
  // The distribution ships rules/ (sgconfig.yml's ruleDirs); candidates/ is never run by users.
  const shipped = port?.astGrepRule.startsWith('neostandard/rules/');
  const exact = port?.status === 'exact';
  if (port && shipped !== exact) {
    throw new Error(`${port.astGrepRule} is ${port.status}: exact ports belong in neostandard/rules/, others in neostandard/candidates/`);
  }
  if (port?.status === 'exact') {
    entry.owner = 'ast-grep';
    entry.evidence = port.corpus === 'formatted'
      ? `${port.astGrepRule}: exact on fixtures and on the dprint-formatted real corpus (checks what dprint leaves)`
      : `${port.astGrepRule}: exact on fixtures and real corpus`;
    const note = parseYaml(await readFile(path.join(NATIVE_DIR, port.astGrepRule), 'utf8'))?.note;
    if (typeof note === 'string') entry.knownGaps = note.replaceAll(/\s+/g, ' ').trim();
  } else if (port) {
    entry.candidates.push({ detail: port.astGrepRule, engine: 'ast-grep', status: port.status });
  }

  const checker = tsc?.rules?.[rule];
  if (checker) {
    entry.candidates.push({ detail: `TS${checker.codes.join('/TS')}`, engine: 'tsc', status: checker.status });
  }

  const formatter = dprint?.rules?.[rule];
  if (formatter && entry.owner === 'eslint' && formatter.status === 'compliant') {
    entry.owner = 'dprint';
    entry.evidence = `dprint output has 0 findings over ${formatter.files} files`;
  } else if (formatter) {
    entry.candidates.push({ detail: formatter.detail ?? '', engine: 'dprint', status: formatter.status });
  }

  entries.push(entry);
}

const counts = Object.fromEntries(['ast-grep', 'tsc', 'dprint', 'eslint'].map(owner => [owner, entries.filter(entry => entry.owner === owner).length]));
const versions = { eslint: ESLint.version, neostandard: JSON.parse(await readFile(path.join(REPO_ROOT, 'node_modules/neostandard/package.json'), 'utf8')).version };

await writeFile(path.join(NATIVE_DIR, 'ledger.json'), `${JSON.stringify({ counts, entries, versions }, undefined, 2)}\n`);

const residual = entries.filter(entry => entry.owner !== 'eslint').map(entry => entry.rule);
await writeFile(path.join(NATIVE_DIR, 'neostandard', 'eslint.config.js'), `// Generated by native/tools/ledger.js. Do not edit.
//
// The residual ESLint layer of neostandard-native: neostandard ${versions.neostandard} with the
// ${residual.length} rules that another engine verifiably enforces turned off. See LEDGER.md.
import neostandard from 'neostandard'

/** Rules owned by ast-grep, dprint, with the evidence in native/ledger.json. */
const OWNED_ELSEWHERE = ${JSON.stringify(residual, undefined, 2).replaceAll('"', "'")}

export default [
  ...neostandard(),
  { name: 'neostandard-native/owned-elsewhere', rules: Object.fromEntries(OWNED_ELSEWHERE.map(rule => [rule, 'off'])) },
]
`);

const cell = (/** @type {string} */ text) => text.replaceAll('|', '\\|');
const line = (/** @type {Entry} */ entry) => {
  const candidates = entry.candidates.map(candidate => `${candidate.engine}: ${candidate.status}`).join('; ');
  return `| \`${entry.rule}\` | ${entry.owner} | ${entry.owner === 'eslint' ? '' : cell(entry.evidence)} | ${cell(entry.knownGaps ?? '')} | ${candidates} |`;
};
await writeFile(path.join(NATIVE_DIR, 'LEDGER.md'), `# Policy coverage ledger: neostandard-native

Generated by \`native/tools/ledger.js\` from neostandard ${versions.neostandard}'s effective config
for a \`.js\` file (ESLint ${versions.eslint}) and the evidence files in \`native/evidence/\`. Do not
edit by hand.

A rule moves away from ESLint only when its replacement is **measured** to enforce the same
policy over the fixtures and the real corpus. Candidates that are stricter, partial or
approximate are listed, but ESLint keeps those rules, so the distribution never enforces less
than neostandard. "Exact" means exact on the measured corpus: an ast-grep port cannot see scope
(shadowed globals, for example), and each port's known gaps are listed next to it. See
[ADR 0010](../docs/adr/0010-evidence-based-rule-ownership.md).

| Owner | Rules |
|---|---|
${Object.entries(counts).map(([owner, n]) => `| ${owner} | ${n} |`).join('\n')}
| **total** | **${entries.length}** |

| Rule | Owner | Evidence | Notes and known gaps | Measured candidates |
|---|---|---|---|---|
${entries.map(entry => line(entry)).join('\n')}
`);

process.stdout.write(`${JSON.stringify(counts)} of ${entries.length}\n`);
