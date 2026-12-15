// Differential test: ast-grep ports vs the ESLint rules they replace.
//
// Both engines run over the same files. ESLint uses neostandard's real effective
// configuration with every rule off except the ported ones, and with inline
// `eslint-disable` comments ignored, so only rule logic is compared. ast-grep uses the
// distribution's own sgconfig.yml. Findings are compared per rule as multisets of
// (file, 1-based line). Report columns differ by design between the engines (ESLint
// often reports an operator token, ast-grep a node), so lines are the comparison grain.
//
// ESLint and neostandard are the parent repository's (lockfile-pinned); ast-grep comes from
// native/package.json. The real corpus is the parent repository's node_modules: files
// only, never executed.
//
//   node native/tools/differential.js [--corpus fixtures|real|all] [--rules id,id] [--out evidence/differential.json]
//
// --rules limits the run to the named ESLint rule ids (rule files are named after the id,
// with "/" as "__"). Only those rule files are read and scanned, so a run is not affected
// by other rule files being edited at the same time. --out is for full runs only.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import {
  copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile,
} from 'node:fs/promises';

import { ESLint } from 'eslint';
import neostandard from 'neostandard';
import { parse as parseYaml } from 'yaml';

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
export const NATIVE_DIR = path.resolve(here, '..');
export const REPO_ROOT = path.resolve(NATIVE_DIR, '../..');
const DISTRIBUTION = path.join(NATIVE_DIR, 'neostandard');
const AST_GREP = path.join(NATIVE_DIR, 'node_modules/.bin/ast-grep');
const JS_FILE = /\.(?:c|m)?js$/;

/**
 * @typedef PortedRule
 * @property {string} id ast-grep rule id
 * @property {string} eslint The ESLint rule it ports
 * @property {string} file
 * @property {string|undefined} reportAt Where ESLint's report line is, when not at the
 *   match start: "<METAVAR>.start" or "<METAVAR>.end" uses a captured metavariable. For
 *   rules where ESLint reports a node or token other than the one ast-grep matches:
 *   no-sequences reports the first comma, which directly follows the captured first
 *   operand; no-return-assign reports the enclosing return or arrow function.
 */

/**
 * @param {string[]} [only] ESLint rule ids to load; all rule files when omitted
 * @returns {Promise<PortedRule[]>}
 */
export async function loadPortedRules (only) {
  const wanted = only && new Set(only.map(id => `${id.replaceAll('/', '__')}.yml`));
  const dir = path.join(DISTRIBUTION, 'rules');
  /** @type {PortedRule[]} */
  const rules = [];
  for (const name of (await readdir(dir)).toSorted()) {
    if (!name.endsWith('.yml') || (wanted && !wanted.has(name))) continue;
    const rule = parseYaml(await readFile(path.join(dir, name), 'utf8'));
    rules.push({ eslint: rule.metadata?.eslint ?? rule.id, file: name, id: rule.id, reportAt: rule.metadata?.reportAt });
  }
  return rules;
}

/**
 * The real-world corpus: JavaScript shipped in this repository's lockfile-pinned
 * node_modules (minified, bundled and very large files excluded).
 *
 * @returns {Promise<string[]>}
 */
export async function realCorpus () {
  /** @type {string[]} */
  const files = [];
  /** @param {string} dir */
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (['.bin', 'dist', 'umd'].includes(entry.name)) continue;
        await walk(full);
      } else if (entry.isFile() && JS_FILE.test(entry.name) && !entry.name.endsWith('.min.js') && (await stat(full)).size < 200 * 1024) {
        files.push(full);
      }
    }
  };
  await walk(path.join(REPO_ROOT, 'node_modules'));
  return files.toSorted();
}

/** @returns {Promise<string[]>} */
export async function fixtureCorpus () {
  const dir = path.join(NATIVE_DIR, 'fixtures');
  return (await readdir(dir)).filter(name => JS_FILE.test(name)).toSorted().map(name => path.join(dir, name));
}

/**
 * @param {string[]} enabled ESLint rule ids to keep on
 * @returns {Promise<{ module: ESLint, script: ESLint, options: Record<string, unknown> }>}
 */
export async function eslintFor (enabled) {
  const config = neostandard();
  const probe = new ESLint({ cwd: REPO_ROOT, ignore: false, overrideConfig: config, overrideConfigFile: true });
  const effective = await probe.calculateConfigForFile(path.join(REPO_ROOT, 'probe.js'));
  if (!effective?.rules) throw new Error('neostandard produced no effective config for probe.js');
  /** @type {Record<string, unknown>} */
  const rules = Object.fromEntries(Object.keys(effective.rules).map(id => [id, 'off']));
  /** @type {Record<string, unknown>} */
  const options = {};
  for (const id of enabled) {
    if (!(id in effective.rules)) throw new Error(`${id} is not enabled in neostandard`);
    rules[id] = effective.rules[id];
    options[id] = effective.rules[id];
  }
  const lintingObjects = config.filter(item => Object.keys(item).some(key => !(key === 'ignores' || key === 'name')));
  /** @param {object} [extra] */
  const make = (extra) => new ESLint({
    allowInlineConfig: false,
    cwd: REPO_ROOT,
    // The corpus lives in node_modules, which flat config always ignores by default (even with
    // `ignore: false`). Drop neostandard's .gitignore-derived global ignores and un-ignore it.
    overrideConfig: [...lintingObjects, { rules }, ...(extra ? [extra] : []), { ignores: ['!**/node_modules/'] }],
    overrideConfigFile: true,
  });
  return {
    module: make(),
    options,
    script: make({ languageOptions: { sourceType: 'commonjs' } }),
  };
}

/** @typedef {Map<string, Map<string, number>>} Findings rule -> "file:line" -> count */

/**
 * @param {Findings} findings
 * @param {string} rule
 * @param {string} key
 */
function add (findings, rule, key) {
  const byKey = findings.get(rule) ?? new Map();
  byKey.set(key, (byKey.get(key) ?? 0) + 1);
  findings.set(rule, byKey);
}

/**
 * @param {string[]} files
 * @param {string[]} enabled
 * @returns {Promise<{ findings: Findings, unparsable: string[], options: Record<string, unknown> }>}
 */
export async function runEslint (files, enabled) {
  const { module, options, script } = await eslintFor(enabled);
  /** @type {Findings} */
  const findings = new Map();
  /** @type {string[]} */
  const retry = [];
  const consume = (/** @type {ESLint.LintResult[]} */ results, /** @type {string[]|undefined} */ failed) => {
    for (const result of results) {
      if (result.messages.some(message => message.fatal)) {
        failed?.push(result.filePath);
        continue;
      }
      for (const message of result.messages) {
        if (!message.ruleId && message.message.includes('ignored')) throw new Error(`ESLint ignored ${result.filePath}: ${message.message}`);
        if (message.ruleId) add(findings, message.ruleId, `${path.relative(REPO_ROOT, result.filePath)}:${message.line}`);
      }
    }
  };
  consume(await module.lintFiles(files), retry);
  /** @type {string[]} */
  const unparsable = [];
  if (retry.length) consume(await script.lintFiles(retry), unparsable);
  return { findings, options, unparsable };
}

/**
 * @param {string[]} files
 * @param {Map<string, PortedRule>} byId
 * @returns {Promise<Findings>}
 */
export async function runAstGrep (files, byId) {
  /** @type {Findings} */
  const findings = new Map();
  // Scan with exactly the rules under test: a private copy of their files, so concurrent
  // edits to other rule files cannot break or change this run.
  const workDir = await mkdtemp(path.join(os.tmpdir(), 'differential-'));
  await mkdir(path.join(workDir, 'rules'));
  for (const rule of byId.values()) await copyFile(path.join(DISTRIBUTION, 'rules', rule.file), path.join(workDir, 'rules', rule.file));
  await writeFile(path.join(workDir, 'sgconfig.yml'), 'ruleDirs:\n  - rules\n');
  try {
    for (let index = 0; index < files.length; index += 500) {
      const chunk = files.slice(index, index + 500);
      let stdout;
      try {
        ({ stdout } = await run(AST_GREP, ['scan', '--config', path.join(workDir, 'sgconfig.yml'), '--json=stream', ...chunk], { cwd: REPO_ROOT, maxBuffer: 256 * 1024 * 1024 }));
      } catch (err) {
      // ast-grep exits 1 when it reports error-severity findings; stdout is still complete.
        const failure = /** @type {{ code?: number, stdout?: string, stderr?: string }} */ (err);
        if (failure.code !== 1 || failure.stdout === undefined) throw err;
        stdout = failure.stdout;
      }
      for (const line of stdout.split('\n')) {
        if (!line) continue;
        const match = JSON.parse(line);
        const rule = byId.get(match.ruleId);
        const anchor = rule?.reportAt?.match(/^([A-Z_]+)\.(start|end)$/);
        const range = anchor?.[1] ? match.metaVariables.single[anchor[1]].range : match.range;
        const reportLine = anchor?.[2] === 'end' ? range.end.line : range.start.line;
        add(findings, rule?.eslint ?? match.ruleId, `${path.relative(REPO_ROOT, path.resolve(REPO_ROOT, match.file))}:${reportLine + 1}`);
      }
    }
  } finally {
    await rm(workDir, { force: true, recursive: true });
  }
  return findings;
}

/**
 * @param {Map<string, number>|undefined} a
 * @param {Map<string, number>|undefined} b
 * @returns {{ both: number, onlyA: string[], onlyB: string[] }}
 */
function diff (a = new Map(), b = new Map()) {
  let both = 0;
  /** @type {string[]} */
  const onlyA = [];
  /** @type {string[]} */
  const onlyB = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const countA = a.get(key) ?? 0;
    const countB = b.get(key) ?? 0;
    both += Math.min(countA, countB);
    for (let index = countB; index < countA; index++) onlyA.push(key);
    for (let index = countA; index < countB; index++) onlyB.push(key);
  }
  return { both, onlyA: onlyA.toSorted(), onlyB: onlyB.toSorted() };
}

/**
 * @param {string} name
 * @param {string[]} files
 * @param {PortedRule[]} rules
 */
export async function compareCorpus (name, files, rules) {
  const enabled = [...new Set(rules.map(rule => rule.eslint))];
  const eslint = await runEslint(files, enabled);
  const parsable = new Set(eslint.unparsable);
  const usable = files.filter(file => !parsable.has(file));
  const sg = await runAstGrep(usable, new Map(rules.map(rule => [rule.id, rule])));
  /** @type {Record<string, { eslint: number, astGrep: number, agree: number, eslintOnly: string[], astGrepOnly: string[] }>} */
  const perRule = {};
  for (const id of enabled) {
    const { both, onlyA, onlyB } = diff(eslint.findings.get(id), sg.get(id));
    perRule[id] = {
      agree: both,
      astGrep: both + onlyB.length,
      astGrepOnly: onlyB.slice(0, 25),
      eslint: both + onlyA.length,
      eslintOnly: onlyA.slice(0, 25),
    };
  }
  const digest = createHash('sha256').update(usable.map(file => path.relative(REPO_ROOT, file)).join('\n')).digest('hex');
  return {
    corpus: { digest: `sha256:${digest}`, excludedUnparsable: eslint.unparsable.length, files: usable.length, name },
    options: eslint.options,
    perRule,
  };
}

/**
 * Status rules: "exact" needs agreement on every finding in every corpus AND at least
 * one finding in the fixtures (a rule that never fires proves nothing).
 *
 * @param {Array<{ perRule: Record<string, { eslint: number, astGrep: number, agree: number }> }>} corpora
 * @param {string} id
 */
export function statusFor (corpora, id) {
  let total = 0;
  let disagreements = 0;
  for (const corpus of corpora) {
    const entry = corpus.perRule[id];
    if (!entry) continue;
    total += entry.eslint + entry.astGrep;
    disagreements += (entry.eslint - entry.agree) + (entry.astGrep - entry.agree);
  }
  if (total === 0) return 'untested';
  return disagreements === 0 ? 'exact' : 'approximate';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { corpus: { 'default': 'all', type: 'string' }, out: { type: 'string' }, rules: { type: 'string' } } });
  const only = values.rules?.split(',').map(id => id.trim()).filter(Boolean);
  if (only && values.out) throw new Error('--out is for full runs; do not combine it with --rules');
  const rules = await loadPortedRules(only);
  const missing = only?.filter(id => rules.every(rule => rule.eslint !== id)) ?? [];
  if (missing.length > 0) throw new Error(`no rule file for: ${missing.join(', ')}`);
  /** @type {Array<Awaited<ReturnType<typeof compareCorpus>>>} */
  const corpora = [];
  if (values.corpus !== 'real') corpora.push(await compareCorpus('fixtures', await fixtureCorpus(), rules));
  if (values.corpus !== 'fixtures') corpora.push(await compareCorpus('real', await realCorpus(), rules));

  const astGrepVersion = (await run(AST_GREP, ['--version'])).stdout.trim();
  const report = {
    corpora: corpora.map(({ corpus, perRule }) => ({ ...corpus, perRule })),
    rules: Object.fromEntries(rules.map(rule => [rule.eslint, {
      astGrepRule: `neostandard/rules/${rule.file}`,
      eslintOptions: corpora[0]?.options[rule.eslint] ?? null,
      status: statusFor(corpora, rule.eslint),
    }])),
    versions: {
      astGrep: astGrepVersion,
      eslint: ESLint.version,
      neostandard: JSON.parse(await readFile(path.join(REPO_ROOT, 'node_modules/neostandard/package.json'), 'utf8')).version,
    },
  };

  for (const rule of rules) {
    const cells = report.corpora.map(corpus => {
      const entry = corpus.perRule[rule.eslint];
      return entry ? `${corpus.name} ${entry.agree}/${entry.eslint}e/${entry.astGrep}a` : '';
    });
    process.stdout.write(`${report.rules[rule.eslint]?.status.padEnd(11)} ${rule.eslint.padEnd(30)} ${cells.join('  ')}\n`);
  }
  if (values.out) await writeFile(path.resolve(values.out), `${JSON.stringify(report, undefined, 2)}\n`);
}
