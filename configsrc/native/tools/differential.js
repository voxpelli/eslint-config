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
// Ports whose metadata.corpus is "formatted" check what dprint leaves behind; their
// real-world corpus is the dprint-formatted copy instead of the original files.
//
//   node native/tools/differential.js [--corpus fixtures|real|all] [--rules id,id] [--layer voxpelli] [--out evidence/differential.json]
//
// --rules limits the run to the named ESLint rule ids (rule files are named after the id,
// with "/" as "__"). Only those rule files are read and scanned, so a run is not affected
// by other rule files being edited at the same time. --out is for full runs only.
//
// --layer measures a layer's own ports (e.g. voxpelli-nostyle/rules) against ESLint configured with
// that layer's upstream config. A layer port may rebind a base port (ADR 0013): its rule
// `matches` the base rule's id, and the base port's directory is loaded through utilDirs.
//
// --layer voxpelli --inherited measures the base's own "formatted" ports for the layer: on the
// layer's dprint output (`dprint-compliance.js --layer voxpelli --keep`, and the formatted
// fixtures reformatted with the layer's dprint.json), against ESLint with the layer's options.
// Their base evidence was measured on the base's formatting, so it does not transfer.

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

import { layerNamed } from './layers.js';
import {
  digestFiles, dprintChain, filesUnder, lockfiles,
} from './digests.js';

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
export const NATIVE_DIR = path.resolve(here, '..');
export const REPO_ROOT = path.resolve(NATIVE_DIR, '../..');
const DISTRIBUTION = path.join(NATIVE_DIR, 'neostandard');
const AST_GREP = path.join(NATIVE_DIR, 'node_modules/.bin/ast-grep');
const DPRINT = path.join(NATIVE_DIR, 'node_modules/.bin/dprint');
/** Shipped ports (sgconfig.yml's ruleDirs) and candidates ESLint keeps owning. */
export const PORT_DIRS = /** @type {const} */ (['rules', 'candidates']);
export const FORMATTED_DIR = path.join(NATIVE_DIR, '.work/dprint');
const JS_FILE = /\.(?:c|m)?js$/;

/**
 * @typedef PortedRule
 * @property {string} id ast-grep rule id
 * @property {string} eslint The ESLint rule it ports
 * @property {string} file Path relative to the distribution: rules/<id>/<id>.yml for ports the
 *   distribution ships, candidates/<id>.yml for ports that are not (yet) exact
 * @property {string[]} rebinds Ids the rule `matches` that are not its own local utils: for a
 *   layer port, the base ports it rebinds (ADR 0013), whose directories go in utilDirs
 * @property {'source'|'formatted'} corpus "formatted" for checks that run after dprint: their
 *   real-world corpus is the dprint-formatted copy (native/.work/dprint, written by
 *   `dprint-compliance.js --keep`) rather than the original files
 * @property {string|undefined} reportAt Where ESLint's report line is, when not at the
 *   match start: "<METAVAR>.start" or "<METAVAR>.end" uses a captured metavariable. For
 *   rules where ESLint reports a node or token other than the one ast-grep matches:
 *   no-sequences reports the first comma, which directly follows the captured first
 *   operand; no-return-assign reports the enclosing return or arrow function.
 */

/**
 * @param {string[]} [only] ESLint rule ids to load; all rule files when omitted
 * @param {string} [distribution] the distribution directory; neostandard-native by default
 * @returns {Promise<PortedRule[]>}
 */
export async function loadPortedRules (only, distribution = DISTRIBUTION) {
  // A rule may have variants in extra files named <id>--<variant>.yml (one ast-grep match per
  // node, so e.g. two reports for one node need two rules); --rules selects them all.
  const stems = only?.map(id => id.replaceAll('/', '__'));
  const wanted = stems && { has: (/** @type {string} */ name) => stems.some(stem => name === `${stem}.yml` || (name.startsWith(`${stem}--`) && name.endsWith('.yml'))) };
  /** @type {PortedRule[]} */
  const rules = [];
  for (const dir of PORT_DIRS) {
    /** @type {import('node:fs').Dirent[]} */
    let entries;
    try {
      entries = await readdir(path.join(distribution, dir), { withFileTypes: true });
    } catch (err) {
      // A layer need not have candidates (or any ports of its own).
      if (distribution !== DISTRIBUTION && /** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') continue;
      throw err;
    }
    // Shipped ports live one per directory (rules/<name>/<name>.yml), so a layer's
    // sgconfig.yml can list exactly the rules it inherits; candidates are flat.
    for (const entry of entries.toSorted((a, b) => a.name.localeCompare(b.name))) {
      const name = entry.isDirectory() ? `${entry.name}.yml` : entry.name;
      const relative = entry.isDirectory() ? `${entry.name}/${name}` : name;
      if (!name.endsWith('.yml') || (wanted && !wanted.has(name))) continue;
      const rule = parseYaml(await readFile(path.join(distribution, dir, relative), 'utf8'));
      const corpus = rule.metadata?.corpus ?? 'source';
      if (corpus !== 'source' && corpus !== 'formatted') throw new Error(`${dir}/${name}: metadata.corpus must be "source" or "formatted"`);
      rules.push({ corpus, eslint: rule.metadata?.eslint ?? rule.id, file: `${dir}/${relative}`, id: rule.id, rebinds: rebindsOf(rule), reportAt: rule.metadata?.reportAt });
    }
  }
  return rules.toSorted((a, b) => a.file.localeCompare(b.file));
}

/**
 * The ids a rule references with `matches` (plain or parameterized), minus its local utils.
 *
 * @param {{ rule?: unknown, utils?: Record<string, unknown>, constraints?: unknown }} rule
 * @returns {string[]}
 */
export function rebindsOf (rule) {
  /** @type {Set<string>} */
  const ids = new Set();
  /** @param {unknown} node */
  const walk = (node) => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
    } else if (node && typeof node === 'object') {
      for (const [key, value] of Object.entries(node)) {
        if (key === 'matches' && typeof value === 'string') ids.add(value);
        else if (key === 'matches' && value && typeof value === 'object') for (const id of Object.keys(value)) ids.add(id);
        walk(value);
      }
    }
  };
  walk([rule.rule, rule.utils, rule.constraints]);
  for (const local of Object.keys(rule.utils ?? {})) ids.delete(local);
  return [...ids].toSorted();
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

/**
 * Hand-written fixtures. Ports of "formatted" checks use fixtures/formatted/, which must be
 * dprint output already (`dprint check` passes), like the code those ports will see.
 *
 * @param {'source'|'formatted'} [kind]
 * @param {{ name: string, dir: string }} [layer] reformat the formatted fixtures with this layer's dprint.json
 * @returns {Promise<string[]>}
 */
export async function fixtureCorpus (kind = 'source', layer) {
  const dir = path.join(NATIVE_DIR, 'fixtures', ...(kind === 'formatted' ? ['formatted'] : []));
  const files = (await readdir(dir, { withFileTypes: true }))
    .filter(entry => entry.isFile() && JS_FILE.test(entry.name))
    .map(entry => path.join(dir, entry.name))
    .toSorted();
  if (kind !== 'formatted' || !layer || layer.name === 'neostandard') return files;
  // The formatted fixtures are neostandard-native's output: reformat copies with the layer's dprint.json.
  const work = path.join(NATIVE_DIR, `.work/fixtures-formatted-${layer.name}`);
  await rm(work, { force: true, recursive: true });
  await mkdir(work, { recursive: true });
  for (const file of files) await copyFile(file, path.join(work, path.basename(file)));
  await writeFile(path.join(work, 'dprint.json'), `${JSON.stringify({ 'extends': path.relative(work, path.join(layer.dir, 'dprint.json')).split(path.sep).join('/'), includes: ['**/*.js'] })}\n`);
  await run(DPRINT, ['fmt'], { cwd: work });
  return files.map(file => path.join(work, path.basename(file)));
}

/**
 * Every hand-written fixture, source and formatted: an input of every measurement that uses them.
 *
 * @returns {Promise<string[]>}
 */
export async function fixtureFiles () {
  return [...(await fixtureCorpus('source')), ...(await fixtureCorpus('formatted'))];
}

/**
 * The dprint-formatted copy of the real corpus, as left by `dprint-compliance.js --keep`:
 * only the files that were parsable and formattable.
 *
 * @param {string} [layerName] whose formatting; neostandard-native's by default
 * @returns {Promise<string[]>}
 */
export async function formattedCorpus (layerName = 'neostandard') {
  const dir = layerName === 'neostandard' ? FORMATTED_DIR : path.join(NATIVE_DIR, `.work/dprint-${layerName}`);
  let list;
  try {
    list = await readFile(path.join(dir, 'measured.txt'), 'utf8');
  } catch {
    throw new Error(`No formatted corpus: run \`node tools/dprint-compliance.js --layer ${layerName} --keep\` first`);
  }
  return list.split('\n').filter(Boolean).map(name => path.join(dir, name));
}

/**
 * @param {string[]} enabled ESLint rule ids to keep on
 * @param {() => import('eslint').Linter.Config[]} [makeConfig] the upstream config (neostandard by default)
 * @returns {Promise<{ module: ESLint, script: ESLint, options: Record<string, unknown> }>}
 */
export async function eslintFor (enabled, makeConfig = neostandard) {
  const config = makeConfig();
  const probe = new ESLint({ cwd: REPO_ROOT, ignore: false, overrideConfig: config, overrideConfigFile: true });
  const effective = await probe.calculateConfigForFile(path.join(REPO_ROOT, 'probe.js'));
  if (!effective?.rules) throw new Error('neostandard produced no effective config for probe.js');
  /** @type {Record<string, unknown>} */
  const rules = Object.fromEntries(Object.keys(effective.rules).map(id => [id, 'off']));
  /** @type {Record<string, unknown>} */
  const options = {};
  for (const id of enabled) {
    if (!(id in effective.rules)) throw new Error(`${id} is not enabled in the measured config`);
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
 * @param {() => import('eslint').Linter.Config[]} [makeConfig]
 * @returns {Promise<{ commonjs: string[], findings: Findings, unparsable: string[], options: Record<string, unknown> }>}
 */
export async function runEslint (files, enabled, makeConfig) {
  const { module, options, script } = await eslintFor(enabled, makeConfig);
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
  // Files that parsed only as CommonJS scripts, so a tool that mirrors ESLint can do the same.
  const commonjs = retry.filter(file => !unparsable.includes(file));
  return {
    commonjs, findings, options, unparsable,
  };
}

/**
 * @param {string[]} files
 * @param {Map<string, PortedRule>} byId
 * @param {string} [distribution] where the rule files are; neostandard-native by default
 * @returns {Promise<Findings>}
 */
export async function runAstGrep (files, byId, distribution = DISTRIBUTION) {
  /** @type {Findings} */
  const findings = new Map();
  // Scan with exactly the rules under test: a private copy of their files, so concurrent
  // edits to other rule files cannot break or change this run.
  const workDir = await mkdtemp(path.join(os.tmpdir(), 'differential-'));
  await mkdir(path.join(workDir, 'rules'));
  for (const rule of byId.values()) await copyFile(path.join(distribution, rule.file), path.join(workDir, 'rules', path.basename(rule.file)));
  // Rebound base ports are read in place, as utilities (ADR 0013).
  const basePorts = new Map((await loadPortedRules()).map(port => [port.id, path.dirname(path.join(DISTRIBUTION, port.file))]));
  const utilDirs = [...new Set(byId.values().flatMap(rule => rule.rebinds.filter(id => basePorts.has(id)).map(id => basePorts.get(id))))];
  await writeFile(path.join(workDir, 'sgconfig.yml'), `ruleDirs:\n  - rules\n${utilDirs.length ? `utilDirs:\n${utilDirs.map(dir => `  - ${JSON.stringify(dir)}\n`).join('')}` : ''}`);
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
 * @param {{ dir: string|undefined, config: () => import('eslint').Linter.Config[] }} [layer] measure under a layer's ESLint config; ports from `dir` (the base when undefined)
 */
export async function compareCorpus (name, files, rules, layer) {
  const enabled = [...new Set(rules.map(rule => rule.eslint))];
  const eslint = await runEslint(files, enabled, layer?.config);
  const parsable = new Set(eslint.unparsable);
  const usable = files.filter(file => !parsable.has(file));
  const sg = await runAstGrep(usable, new Map(rules.map(rule => [rule.id, rule])), layer?.dir);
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
  const { values } = parseArgs({ options: { corpus: { 'default': 'all', type: 'string' }, inherited: { type: 'boolean' }, layer: { type: 'string' }, out: { type: 'string' }, rules: { type: 'string' } } });
  const only = values.rules?.split(',').map(id => id.trim()).filter(Boolean);
  if (only && values.out) throw new Error('--out is for full runs; do not combine it with --rules');
  const layer = values.layer ? layerNamed(values.layer) : undefined;
  if (values.inherited && !layer) throw new Error('--inherited needs --layer');
  // --inherited: the base's shipped "formatted" ports, run from the base distribution.
  const rules = values.inherited
    ? (await loadPortedRules(only)).filter(rule => rule.file.startsWith('rules/') && rule.corpus === 'formatted')
    : await loadPortedRules(only, layer?.dir);
  const measuredIn = values.inherited ? undefined : layer?.dir;
  const measured = layer && { config: layer.config, dir: measuredIn };
  const missing = only?.filter(id => rules.every(rule => rule.eslint !== id)) ?? [];
  if (missing.length > 0) throw new Error(`no rule file for: ${missing.join(', ')}`);
  /** @type {Array<Awaited<ReturnType<typeof compareCorpus>>>} */
  const corpora = [];
  const sourceRules = rules.filter(rule => rule.corpus === 'source');
  const formattedRules = rules.filter(rule => rule.corpus === 'formatted');
  if (values.corpus !== 'real' && sourceRules.length) corpora.push(await compareCorpus('fixtures', await fixtureCorpus(), sourceRules, measured));
  if (values.corpus !== 'real' && formattedRules.length) corpora.push(await compareCorpus('fixtures-formatted', await fixtureCorpus('formatted', layer), formattedRules, measured));
  if (values.corpus !== 'fixtures' && sourceRules.length) corpora.push(await compareCorpus('real', await realCorpus(), sourceRules, measured));
  if (values.corpus !== 'fixtures' && formattedRules.length) corpora.push(await compareCorpus('formatted', await formattedCorpus(layer?.name), formattedRules, measured));

  const astGrepVersion = (await run(AST_GREP, ['--version'])).stdout.trim();
  // The files this measurement depends on, so a later edit makes the evidence stale
  // (tools/layer.js refuses it): the fixtures, each measured port's directory, the base ports
  // it rebinds, and the dprint config chain that formatted a layer's corpus. The real corpus is
  // the lockfile's node_modules: its digest is in corpora[].digest, its versions in versions.
  const portsDir = values.inherited ? DISTRIBUTION : layer?.dir ?? DISTRIBUTION;
  const baseDirs = new Map((await loadPortedRules()).map(port => [port.id, path.dirname(path.join(DISTRIBUTION, port.file))]));
  const inputFiles = [
    ...(values.corpus === 'real' ? [] : await fixtureFiles()),
    ...(await Promise.all(rules.map(rule => filesUnder(path.dirname(path.join(portsDir, rule.file)))))).flat(),
    ...(await Promise.all(rules.flatMap(rule => rule.rebinds.filter(id => baseDirs.has(id)).map(id => filesUnder(/** @type {string} */ (baseDirs.get(id))))))).flat(),
    ...(formattedRules.length ? await dprintChain(path.join(layer && !values.inherited ? layer.dir : DISTRIBUTION, 'dprint.json')) : []),
    ...(values.inherited && layer ? await dprintChain(path.join(layer.dir, 'dprint.json')) : []),
    ...lockfiles(),
  ];
  const report = {
    corpora: corpora.map(({ corpus, perRule }) => ({ ...corpus, perRule })),
    inputs: await digestFiles(inputFiles),
    rules: Object.fromEntries(rules.map(rule => [rule.eslint, {
      astGrepRule: `${values.inherited ? 'neostandard' : layer?.name ?? 'neostandard'}/${rule.file}`,
      corpus: rule.corpus,
      eslintOptions: corpora.find(corpus => rule.eslint in corpus.options)?.options[rule.eslint] ?? null,
      status: statusFor(corpora, rule.eslint),
    }])),
    versions: {
      astGrep: astGrepVersion,
      eslint: ESLint.version,
      ...(layer?.name === 'voxpelli' && { voxpelliEslintConfig: JSON.parse(await readFile(path.join(REPO_ROOT, 'package.json'), 'utf8')).version }),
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
