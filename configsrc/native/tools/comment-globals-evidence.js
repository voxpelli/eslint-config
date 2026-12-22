// Evidence for the commentGlobals option of neostandard-native's two owners (STATUS decision 10):
// neostandard/scope.js and neostandard/tsc.js reading `global` comments as ESLint does. Off by
// default, so the owners' own evidence (scope-evidence.js, tsc-owner-evidence.js) runs ESLint with
// inline config off and is unaffected; this measures the option on the files where it matters.
//
// - Files: every file of both owners' corpora (owner-evidence.js) with a block comment that
//   contains `global`, found with a loose text test, never with comment-globals.js itself (a
//   parsing bug would otherwise send a file out of the group, where both sides agree).
// - Referee: ESLint under neostandard with inline config on, counting suppressed messages too, so
//   an `eslint-disable` comment hides nothing. Files with a rule-config comment (`/* eslint … */`)
//   are left out and counted, as are files ESLint cannot parse.
// - Compared at line, column, rule and message, for every rule of both owners; fails when the
//   group is empty or ESLint finds nothing in it, so the row cannot pass vacuously.
//
//   node native/tools/comment-globals-evidence.js [--out evidence/comment-globals.json]

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { ESLint } from 'eslint';
import neostandard from 'neostandard';

import { ALL as SCOPE_RULES, checkScope } from '../neostandard/scope.js';
import { checkTsc, RULES as TSC_RULE_MAP } from '../neostandard/tsc.js';
import { NATIVE_DIR, REPO_ROOT } from './differential.js';
import { digestFiles } from './digests.js';
import { installed } from './evidence.js';
import { commentGlobalsInputs, ownerCorpora, scopeFixtures, tscFixtures } from './owner-evidence.js';

const { values } = parseArgs({ options: { out: { type: 'string' } } });

const TSC_RULES = Object.keys(TSC_RULE_MAP);
/** A block comment that contains `global` anywhere: loose on purpose. */
const LOOSE = /\/\*.*?global.*?\*\//su;
/** ESLint's rule-config comment: `/* eslint rule: … *\/`. */
const RULE_CONFIG = /\/\*\s*eslint\s/u;
/** As tsc-owner-evidence.js: TypeScript's suppression comments are not ESLint's. */
const neutralize = (/** @type {string} */ text) => text.replaceAll(/@ts-(?=ignore|nocheck|expect-error|check)/g, '@xx-');

/** @type {Map<string, string>} */
const files = new Map();
for (const [name, rules, fixtures] of /** @type {const} */ ([['scope-evidence', SCOPE_RULES, await scopeFixtures()], ['tsc-owner-evidence', TSC_RULES, await tscFixtures()]])) {
  for (const [, list] of await ownerCorpora({ fixtures, name, rules: [...rules] })) {
    for (const file of list) if (!files.has(file)) files.set(file, await readFile(file, 'utf8'));
  }
}
const scanned = files.size;
const group = [...files].filter(([, text]) => LOOSE.test(text));
const ruleConfig = group.filter(([, text]) => RULE_CONFIG.test(text)).map(([file]) => file);

const measured = new Set([...SCOPE_RULES, ...TSC_RULES]);
const lintingObjects = neostandard().filter(item => Object.keys(item).some(key => !(key === 'ignores' || key === 'name')));
/** @param {object[]} extra */
const make = (extra) => new ESLint({
  cwd: REPO_ROOT,
  // As differential.js's referee, but with inline config on. The corpus lives in node_modules,
  // which flat config always ignores by default: un-ignore it.
  overrideConfig: [...lintingObjects, ...extra, { ignores: ['!**/node_modules/'] }],
  overrideConfigFile: true,
});
const referees = [make([]), make([{ languageOptions: { sourceType: 'commonjs' } }])];
/** @type {string[]} */
const unparsable = [];
/** @type {Map<string, string[]>} file -> ESLint's findings, as `line:column  message  rule` */
const eslint = new Map();
for (const [file, text] of group) {
  if (ruleConfig.includes(file)) continue;
  let result;
  for (const referee of referees) {
    const [linted] = await referee.lintText(neutralize(text), { filePath: file });
    if (!linted || linted.messages.some(message => message.fatal)) continue;
    result = [...linted.messages, ...linted.suppressedMessages];
    break;
  }
  if (!result) {
    unparsable.push(file);
    continue;
  }
  eslint.set(file, result.filter(message => message.ruleId && measured.has(message.ruleId)).map(message => `${message.line}:${message.column}  ${message.message}  ${message.ruleId}`));
}
const usable = eslint.keys().toArray();
/** @type {string[]} */
const uncheckedScope = [];
/** @type {string[]} */
const uncheckedTsc = [];
/** @type {Map<string, string[]>} */
const ours = new Map(usable.map(file => [file, []]));
for (const { column, file, line, message, rule } of checkScope(usable, { commentGlobals: true, rules: [...SCOPE_RULES], unchecked: uncheckedScope })) {
  ours.get(file)?.push(`${line}:${column}  ${message}  ${rule}`);
}
const tscReadFile = (/** @type {string} */ file) => neutralize(files.get(path.resolve(file)) ?? '');
for (const { column, file, line, name, rule } of checkTsc(usable, { commentGlobals: true, readFile: tscReadFile, rules: TSC_RULES, unchecked: uncheckedTsc })) {
  ours.get(file)?.push(`${line}:${column}  ${TSC_RULE_MAP[/** @type {keyof typeof TSC_RULE_MAP} */ (rule)].message(name)}  ${rule}`);
}
const unchecked = new Set([...uncheckedScope, ...uncheckedTsc]);

/** @type {Record<string, { eslint: number, agree: number, missed: string[], extra: string[] }>} */
const rules = {};
const of = (/** @type {string} */ rule) => (rules[rule] ??= { agree: 0, eslint: 0, extra: [], missed: [] });
for (const file of usable) {
  if (unchecked.has(file)) continue;
  const relative = path.relative(REPO_ROOT, file);
  const left = [...(eslint.get(file) ?? [])];
  for (const finding of left) of(/** @type {string} */ (finding.split('  ').at(-1))).eslint++;
  for (const finding of ours.get(file) ?? []) {
    const rule = /** @type {string} */ (finding.split('  ').at(-1));
    const at = left.indexOf(finding);
    if (at === -1) of(rule).extra.push(`${relative}:${finding}`);
    else {
      left.splice(at, 1);
      of(rule).agree++;
    }
  }
  for (const finding of left) of(/** @type {string} */ (finding.split('  ').at(-1))).missed.push(`${relative}:${finding}`);
}
const total = Object.values(rules).reduce((sum, rule) => sum + rule.eslint, 0);
const report = {
  files: {
    group: group.length, ruleConfig: ruleConfig.length, scanned, unchecked: unchecked.size, unparsable: unparsable.length, usable: usable.length - unchecked.size,
  },
  inputs: await digestFiles(await commentGlobalsInputs()),
  rules: Object.fromEntries(Object.entries(rules).toSorted(([a], [b]) => a.localeCompare(b))),
  versions: { eslint: installed.eslint, neostandard: installed.neostandard, typescript: installed.typescript },
};
if (values.out) await writeFile(path.resolve(NATIVE_DIR, values.out), `${JSON.stringify(report, undefined, 2)}\n`);
process.stdout.write(`comment globals: ${report.files.usable} files of ${scanned} (group ${group.length}; left out: ${ruleConfig.length} with a rule-config comment, ${unparsable.length} unparsable, ${unchecked.size} unchecked)\n`);
for (const [rule, { agree, eslint: count, extra, missed }] of Object.entries(report.rules)) {
  process.stdout.write(`  ${rule}: ESLint ${count}, agree ${agree}, missed ${missed.length}, extra ${extra.length}\n`);
  for (const line of [...missed.slice(0, 10).map(m => `missed ${m}`), ...extra.slice(0, 10).map(e => `extra ${e}`)]) process.stdout.write(`    ${line}\n`);
}
if (report.files.usable === 0 || total === 0) throw new Error('the comment-globals group is empty, or ESLint finds nothing in it: the row would pass vacuously');
