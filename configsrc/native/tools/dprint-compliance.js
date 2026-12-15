// Does dprint, with neostandard-native's dprint.json, produce code that satisfies
// neostandard's @stylistic rules? Measured, not assumed.
//
// The real corpus (see differential.js) is copied to native/.work/dprint, which gets a
// project dprint.json that only "extends" neostandard/dprint.json (as the ConfigSrc dprint
// adapter writes it) plus "includes". It is formatted, checked again for idempotence, and
// linted before and after with exactly neostandard's enabled @stylistic rules (inline
// config off). Any dprint failure is fatal: a run that formats nothing proves nothing.
//
// Status per rule:
//   compliant    0 findings in the formatted corpus: dprint can own the rule
//   violations   findings remain after formatting: ESLint keeps the rule
//
//   node native/tools/dprint-compliance.js [--out evidence/dprint-compliance.json]

import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';
import {
  copyFile, mkdir, readFile, rm, writeFile,
} from 'node:fs/promises';

import { ESLint } from 'eslint';
import neostandard from 'neostandard';

import {
  NATIVE_DIR, realCorpus, REPO_ROOT, runEslint,
} from './differential.js';

const run = promisify(execFile);
const DPRINT = path.join(NATIVE_DIR, 'node_modules/.bin/dprint');
const CONFIG = path.join(NATIVE_DIR, 'neostandard/dprint.json');
const WORK = path.join(NATIVE_DIR, '.work/dprint');
const PROJECT_CONFIG = path.join(WORK, 'dprint.json');

const probe = new ESLint({ cwd: REPO_ROOT, overrideConfig: neostandard(), overrideConfigFile: true });
const effective = await probe.calculateConfigForFile(path.join(REPO_ROOT, 'probe.js'));
if (!effective?.rules) throw new Error('neostandard produced no effective config for probe.js');
const stylistic = Object.entries(effective.rules)
  .filter(([id, value]) => id.startsWith('@stylistic/') && (Array.isArray(value) ? value[0] : value) !== 0)
  .map(([id]) => id)
  .toSorted();

const { values } = parseArgs({ options: { out: { type: 'string' } } });

// Flatten into WORK so dprint's node_modules exclusion and ESLint's ignores do not apply;
// the original path is kept for reporting.
await rm(WORK, { force: true, recursive: true });
await mkdir(WORK, { recursive: true });
const originals = await realCorpus();
/** @type {Map<string, string>} copy -> original (relative to the repository) */
const origin = new Map();
for (const [index, file] of originals.entries()) {
  const copy = path.join(WORK, `${String(index).padStart(5, '0')}-${path.basename(file)}`);
  await copyFile(file, copy);
  origin.set(copy, path.relative(REPO_ROOT, file));
}
const copies = origin.keys().toArray();
await writeFile(PROJECT_CONFIG, `${JSON.stringify({ 'extends': path.relative(WORK, CONFIG).split(path.sep).join('/'), includes: ['**/*.{js,cjs,mjs}'] }, undefined, 2)}\n`);

const before = await runEslint(copies, stylistic);
const unparsable = new Set(before.unparsable);
const usable = copies.filter(file => !unparsable.has(file));

/**
 * @param {'fmt'|'check'} command
 * @returns {Promise<{ ok: boolean, output: string }>}
 */
async function dprint (command) {
  try {
    const { stderr, stdout } = await run(DPRINT, [command, '--config', PROJECT_CONFIG], { cwd: WORK, maxBuffer: 256 * 1024 * 1024 });
    return { ok: true, output: `${stdout}${stderr}` };
  } catch (err) {
    const failure = /** @type {{ code?: number, stderr?: string, stdout?: string }} */ (err);
    return { ok: false, output: `${failure.stdout ?? ''}${failure.stderr ?? ''}` };
  }
}

/** @param {string[]} files */
const snapshot = async (files) => new Map(await Promise.all(files.map(async file => /** @type {const} */ ([file, await readFile(file, 'utf8')]))));

// Format everything (unparsable files too: dprint uses its own parser), then measure only
// the files ESLint could parse before formatting.
const original = await snapshot(usable);
const formatted = await dprint('fmt');
// dprint exits non-zero when any file fails to format, and names each such file.
const unformattable = usable.filter(file => !formatted.ok && formatted.output.includes(path.basename(file)));
if (!formatted.ok && unformattable.length === 0) throw new Error(`dprint fmt failed:\n${formatted.output.slice(0, 2000)}`);
const measured = usable.filter(file => !unformattable.includes(file));
const changed = measured.filter(file => original.get(file) !== readFileSync(file, 'utf8'));
if (changed.length === 0) throw new Error('dprint changed no file: the measurement would be vacuous');
const second = await dprint('check');
const after = await runEslint(measured, stylistic);

/** @param {Map<string, number>|undefined} findings */
const total = (findings) => findings?.values().reduce((sum, n) => sum + n, 0) ?? 0;
/** @param {Map<string, number>|undefined} findings */
const samples = (findings) => [...(findings?.keys() ?? [])].slice(0, 10).map((key) => {
  const at = key.lastIndexOf(':');
  return `${origin.get(path.resolve(REPO_ROOT, key.slice(0, at))) ?? key.slice(0, at)}:${key.slice(at + 1)}`;
});

const rules = Object.fromEntries(stylistic.map((id) => {
  const remaining = total(after.findings.get(id));
  return [id, {
    after: remaining,
    before: total(before.findings.get(id)),
    files: measured.length,
    samples: samples(after.findings.get(id)),
    status: remaining === 0 ? 'compliant' : 'violations',
  }];
}));

const report = {
  config: path.relative(NATIVE_DIR, CONFIG),
  corpus: { files: originals.length, measured: measured.length, unformattable: unformattable.map(file => origin.get(file)), unparsable: unparsable.size },
  changedByDprint: changed.length,
  idempotent: second.ok,
  idempotenceFailures: second.ok ? [] : second.output.split('\n').filter(lineText => lineText.includes(WORK)).slice(0, 20).map(lineText => lineText.replace(WORK, '<work>')),
  rules,
  versions: {
    dprint: (await run(DPRINT, ['--version'])).stdout.trim(),
    dprintTypescript: JSON.parse(await readFile(path.join(NATIVE_DIR, 'node_modules/@dprint/typescript/package.json'), 'utf8')).version,
    eslint: ESLint.version,
  },
};
if (values.out) await writeFile(path.resolve(NATIVE_DIR, values.out), `${JSON.stringify(report, undefined, 2)}\n`);
await rm(WORK, { force: true, recursive: true });

process.stdout.write(`measured ${measured.length} files, ${changed.length} changed by dprint (unformattable ${unformattable.length}, unparsable ${unparsable.size}); idempotent: ${report.idempotent}\n`);
for (const [id, rule] of Object.entries(rules)) process.stdout.write(`${rule.status.padEnd(10)} ${id.padEnd(48)} before ${String(rule.before).padStart(7)}  after ${rule.after}\n`);
