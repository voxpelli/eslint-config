// Generates voxpelli-native: a thin layer over neostandard-native for @voxpelli/eslint-config.
//
// For every rule @voxpelli/eslint-config enables, the owner is decided from evidence:
//
//   ast-grep  neostandard-native's port is exact, measured on source code (not on dprint
//             output, which differs in this layer), AND voxpelli sets the rule exactly as
//             neostandard does (severity and options): the measurement transfers, so the
//             layer's sgconfig.yml lists that port's directory in ../neostandard/rules.
//             Or: voxpelli configures it differently and the layer's own ports
//             (voxpelli/rules) are exact under voxpelli's options
//             (evidence/voxpelli/differential.json). A layer port may rebind a base port: its
//             rule `matches` the base rule's id and the base directory is listed in utilDirs,
//             so nothing is copied (ADR 0013).
//   dprint    voxpelli/dprint.json's output has 0 findings for voxpelli's options
//             (evidence/voxpelli/dprint-compliance.json).
//   tsc       the layer ships tsconfig.json, so the checker is part of its policy. A rule
//             moves when every ESLint finding is also a checker diagnostic ("exact" or
//             "covers" in evidence/tsc-coverage.json) and voxpelli sets it as neostandard
//             does. "covers" reports more, but those extra diagnostics fail the type check
//             anyway, so nothing is lost and nothing is added (ADR 0012).
//   eslint    everything else.
//
// Writes voxpelli/sgconfig.yml, voxpelli/eslint.config.js, voxpelli/ledger.json and
// voxpelli/LEDGER.md.
//
//   node native/tools/voxpelli-layer.js

import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';

import { parse as parseYaml } from 'yaml';

import { loadPortedRules, NATIVE_DIR } from './differential.js';
import {
  effectiveRules, LAYERS, optionsOf, severityOf,
} from './layers.js';

/**
 * @param {string} file relative to native/
 * @returns {Promise<any>}
 */
const readJson = async (file) => JSON.parse(await readFile(path.join(NATIVE_DIR, file), 'utf8'));

const [neo, vox] = await Promise.all([effectiveRules(LAYERS.neostandard), effectiveRules(LAYERS.voxpelli)]);
const baseLedger = await readJson('ledger.json');
const tsc = await readJson('evidence/tsc-coverage.json');
const dprint = await readJson('evidence/voxpelli/dprint-compliance.json');
const layerEvidence = await readJson('evidence/voxpelli/differential.json');
/** neostandard-native's "formatted" ports, measured on this layer's dprint output (--inherited). */
const inheritedEvidence = await readJson('evidence/voxpelli/inherited-formatted.json');
/** @type {Map<string, string>} ESLint rule -> owner in neostandard-native */
const baseOwner = new Map(baseLedger.entries.map((/** @type {{ rule: string, owner: string }} */ entry) => [entry.rule, entry.owner]));

/** ESLint rule -> shipped port directories (a rule can have several, e.g. a script variant). */
const portDirs = new Map();
/**
 * A rule's evidence for this layer is exact, and was recorded for the options voxpelli sets.
 *
 * @param {{ rules: Record<string, { status: string, eslintOptions: unknown }> }} evidence
 * @param {string} rule
 */
const exactFor = (evidence, rule) => evidence.rules[rule]?.status === 'exact' && JSON.stringify(evidence.rules[rule]?.eslintOptions) === JSON.stringify(vox[rule]);
for (const port of await loadPortedRules()) {
  // Ports of "formatted" checks were measured on neostandard-native's dprint output; this
  // layer formats differently, so they are inherited only on a measurement of this layer's
  // output (evidence/voxpelli/inherited-formatted.json).
  if (!port.file.startsWith('rules/') || (port.corpus === 'formatted' && !exactFor(inheritedEvidence, port.eslint))) continue;
  const dir = path.posix.dirname(port.file);
  portDirs.set(port.eslint, [...(portDirs.get(port.eslint) ?? []), dir]);
}

/** Base port id -> its directory, relative to neostandard/ (for rebinding through utilDirs). */
const baseDirOf = new Map((await loadPortedRules()).filter(port => port.file.startsWith('rules/')).map(port => [port.id, path.posix.dirname(port.file)]));
/** ESLint rule -> the layer's own ports. */
const layerPorts = Map.groupBy((await loadPortedRules(undefined, LAYERS.voxpelli.dir)).filter(port => port.file.startsWith('rules/')), port => port.eslint);
/** @param {string} file */
const readRule = async (file) => parseYaml(await readFile(file, 'utf8'));
for (const port of layerPorts.values().toArray().flat()) {
  const own = await readRule(path.join(LAYERS.voxpelli.dir, port.file));
  for (const id of port.rebinds) {
    const baseDir = baseDirOf.get(id);
    if (!baseDir) throw new Error(`voxpelli/${port.file} matches "${id}", which is not a shipped neostandard-native port`);
    // Read as a utility, the base rule loses its files/ignores scope (ADR 0013): the layer
    // rule must state the same scope, or it would silently apply to more files.
    const base = await readRule(path.join(LAYERS.neostandard.dir, baseDir, `${path.posix.basename(baseDir)}.yml`));
    for (const key of ['files', 'ignores']) {
      if (JSON.stringify(own[key]) !== JSON.stringify(base[key])) throw new Error(`voxpelli/${port.file} rebinds "${id}" but its ${key} differs from the base rule's: restate the base scope`);
    }
  }
}

/**
 * The layer's own ports own a rule only with exact evidence recorded for the options
 * voxpelli sets today.
 *
 * @param {string} rule
 */
const layerPortsExact = (rule) => layerPorts.has(rule) && exactFor(layerEvidence, rule);

/** @param {string} rule */
const sameAsBase = (rule) => severityOf(vox[rule]) === severityOf(neo[rule]) && JSON.stringify(optionsOf(vox[rule])) === JSON.stringify(optionsOf(neo[rule]));

/**
 * @typedef Entry
 * @property {string} rule
 * @property {'ast-grep'|'dprint'|'tsc'|'eslint'} owner
 * @property {string} evidence
 * @property {string} [why] for ESLint-owned rules that neostandard-native moved: why it stays
 */

/** @type {Entry[]} */
const entries = [];
for (const rule of Object.keys(vox).toSorted()) {
  if (severityOf(vox[rule]) === 0) continue;
  const base = baseOwner.get(rule);
  /** @type {Entry} */
  const entry = { evidence: '', owner: 'eslint', rule };
  const formatter = dprint.rules[rule];
  const checker = tsc.rules[rule];
  if (base === 'ast-grep' && portDirs.has(rule) && (exactFor(inheritedEvidence, rule) || sameAsBase(rule))) {
    entry.owner = 'ast-grep';
    entry.evidence = `inherited: ${portDirs.get(rule).map((/** @type {string} */ dir) => `neostandard/${dir}`).join(', ')}${exactFor(inheritedEvidence, rule) ? ', exact on this layer\'s dprint output' : ''}`;
  } else if (layerPortsExact(rule)) {
    const ports = layerPorts.get(rule) ?? [];
    const rebound = [...new Set(ports.flatMap(port => port.rebinds))].map(id => `neostandard/${baseDirOf.get(id)}`);
    entry.owner = 'ast-grep';
    entry.evidence = `layer ports ${ports.map(port => `voxpelli/${path.posix.dirname(port.file)}`).join(', ')}, exact under voxpelli's options${rebound.length ? `; rebinds ${rebound.join(', ')} (utilDirs)` : ''}`;
  } else if (formatter?.status === 'compliant') {
    entry.owner = 'dprint';
    entry.evidence = `voxpelli/dprint.json output has 0 findings over ${formatter.files} files`;
  } else if ((checker?.status === 'exact' || checker?.status === 'covers') && sameAsBase(rule)) {
    entry.owner = 'tsc';
    entry.evidence = `voxpelli/tsconfig.json: TS${checker.codes.join('/TS')} (${checker.status})`;
  } else if (base && base !== 'eslint') {
    entry.why = sameAsBase(rule) ? `the ${base} evidence was measured on neostandard-native's formatting, and is not exact on this layer's` : `voxpelli configures it differently (${JSON.stringify(vox[rule]).slice(0, 120)})`;
  }
  entries.push(entry);
}

const counts = Object.fromEntries(['ast-grep', 'dprint', 'tsc', 'eslint'].map(owner => [owner, entries.filter(entry => entry.owner === owner).length]));
const astGrepRules = entries.filter(entry => entry.owner === 'ast-grep').map(entry => entry.rule);
const ownPorts = astGrepRules.filter(rule => layerPortsExact(rule)).flatMap(rule => layerPorts.get(rule) ?? []);
const inheritedDirs = astGrepRules
  .filter(rule => !layerPortsExact(rule))
  .flatMap(rule => portDirs.get(rule))
  .toSorted();
const ownDirs = ownPorts.map(port => path.posix.dirname(port.file)).toSorted();
const reboundDirs = [...new Set(ownPorts.flatMap(port => port.rebinds).map(id => baseDirOf.get(id)))].toSorted();
// A directory in both lists would load the same rule twice: ast-grep rejects duplicate ids.
const both = reboundDirs.filter(reboundDir => inheritedDirs.includes(reboundDir));
if (both.length) throw new Error(`inherited and rebound at once: ${both.join(', ')}`);
const ownedElsewhere = entries.filter(entry => entry.owner !== 'eslint').map(entry => entry.rule);
const dir = LAYERS.voxpelli.dir;

await writeFile(path.join(dir, 'sgconfig.yml'), `# Generated by native/tools/voxpelli-layer.js. Do not edit.
#
# ast-grep project configs have no "extends" and cannot switch an inherited rule off, so this
# layer lists the neostandard-native ports it inherits, one directory per rule: those that
# @voxpelli/eslint-config configures exactly as neostandard does. Rules it configures
# differently are its own ports (rules/); a port that rebinds a base rule loads that rule's
# directory under utilDirs, where ast-grep reads it as a utility, not a rule (ADR 0013).
ruleDirs:
${[...inheritedDirs.map(ruleDir => `../neostandard/${ruleDir}`), ...ownDirs].map(ruleDir => `  - ${ruleDir}`).join('\n')}
${reboundDirs.length ? `utilDirs:\n${reboundDirs.map(utilDir => `  - ../neostandard/${utilDir}`).join('\n')}\n` : ''}`);

await writeFile(path.join(dir, 'eslint.config.js'), `// Generated by native/tools/voxpelli-layer.js. Do not edit.
//
// The residual ESLint layer of voxpelli-native: @voxpelli/eslint-config with the
// ${ownedElsewhere.length} rules that another engine verifiably enforces turned off. See LEDGER.md.
import { voxpelli } from '@voxpelli/eslint-config';

/** Rules owned by ast-grep, dprint or tsc, with the evidence in voxpelli/ledger.json. */
const OWNED_ELSEWHERE = ${JSON.stringify(ownedElsewhere, undefined, 2).replaceAll('"', "'").replace(/'\n\]$/, "',\n]")};

export default [
  ...voxpelli(),
  { name: 'voxpelli-native/owned-elsewhere', rules: Object.fromEntries(OWNED_ELSEWHERE.map(rule => [rule, 'off'])) },
];
`);

await writeFile(path.join(dir, 'ledger.json'), `${JSON.stringify({ counts, entries }, undefined, 2)}\n`);

const moved = entries.filter(entry => entry.owner !== 'eslint' || entry.why);
await writeFile(path.join(dir, 'LEDGER.md'), `# Policy coverage ledger: voxpelli-native

Generated by \`native/tools/voxpelli-layer.js\`. Do not edit by hand. voxpelli-native extends
[neostandard-native](../LEDGER.md) through \`.config-src\` and replaces its four files.

| Owner | Rules |
|---|---|
${Object.entries(counts).map(([owner, n]) => `| ${owner} | ${n} |`).join('\n')}
| **total enabled** | **${entries.length}** |

Rules that leave ESLint, and rules neostandard-native moved that this layer keeps in ESLint:

| Rule | Owner | Evidence, or why ESLint keeps it |
|---|---|---|
${moved.map(entry => `| \`${entry.rule}\` | ${entry.owner} | ${(entry.why ?? entry.evidence).replaceAll('|', '\\|')} |`).join('\n')}
`);

process.stdout.write(`${JSON.stringify(counts)} of ${entries.length}; ${inheritedDirs.length} inherited ast-grep rule dirs, ${ownDirs.length} own, ${reboundDirs.length} rebound\n`);
