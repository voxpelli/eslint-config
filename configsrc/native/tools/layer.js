// Generates a layered native distribution: a thin layer over a root distribution (today
// voxpelli-native over neostandard-native), from its upstream ESLint config and the evidence
// measured for it. The decisions are tools/layer-plan.js's; this reads the inputs, refuses stale
// evidence, and writes the layer's sgconfig.yml, eslint.config.js, ledger.json and LEDGER.md.
// Its dprint.json and tsconfig.json are written by hand: they are the layer's policy, and the
// evidence is measured against them.
//
//   node native/tools/layer.js --layer voxpelli           write
//   node native/tools/layer.js --layer voxpelli --check   exit 1 if the written files are out of date
//
// Evidence the layer needs, in native/<layer.evidence>/ (each records the digests of its inputs):
//
//   differential.json          differential.js --layer <name>              the layer's own ports
//   inherited-formatted.json   differential.js --layer <name> --inherited  the base's formatted ports
//   dprint-compliance.json     dprint-compliance.js --layer <name> --keep  the layer's dprint.json
//
// and the base's tsc-coverage.json when the layer ships a tsconfig.json.

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import ts from 'typescript';

import { dprintChain, filesUnder } from './digests.js';
import { COVERED_EXTENSIONS, planLayer } from './layer-plan.js';
import {
  fixtureCorpus, fixtureFiles, loadPortedRules, NATIVE_DIR,
} from './differential.js';
import {
  assertHandOff, exists, freshEvidence, lockfiles, portsOf, readJson,
} from './evidence.js';
import {
  effectiveRules, effectiveRulesIfLinted, layerNamed, probePaths,
} from './layers.js';

const { values } = parseArgs({ options: { check: { type: 'boolean' }, layer: { type: 'string' } } });
if (!values.layer) throw new Error('--layer <name> is required');
const layer = layerNamed(values.layer);
if (!layer.base || !layer.upstream) throw new Error(`${layer.name} is a root distribution, not a layer: generate it with ledger.js`);
const base = layerNamed(layer.base);
// A layer over a layer would inherit the base layer's rebinds and its own inherited dirs.
// Nothing needs that yet, so it is refused rather than guessed (ADR 0014).
if (base.base) throw new Error(`${layer.name} extends ${base.name}, which is itself a layer: only layers over a root distribution are supported`);

/** @param {string} dir a distribution directory */
const posix = (dir) => path.relative(NATIVE_DIR, dir).split(path.sep).join('/');

const [basePorts, layerPorts] = await Promise.all([portsOf(base.dir), portsOf(layer.dir)]);
const shipsDprint = await exists(path.join(layer.dir, 'dprint.json'));
const shipsTsconfig = await exists(path.join(layer.dir, 'tsconfig.json'));
const dprintFiles = shipsDprint ? await dprintChain(path.join(layer.dir, 'dprint.json')) : [];
const baseById = new Map(basePorts.map(port => [port.id, port]));

/**
 * @param {import('./layer-plan.js').Port[]} ports @param {string} dir
 * @param dir
 */
const portFiles = async (ports, dir) => (await Promise.all(ports.map(port => filesUnder(path.join(dir, port.dir))))).flat();
// differential.js --layer measures every port in the layer, candidates included.
const allLayerPorts = (await loadPortedRules(undefined, layer.dir)).map(port => ({ dir: path.posix.dirname(port.file), rebinds: port.rebinds }));
const fixtures = await fixtureFiles();

// Each evidence file, and the inputs it must have been measured on.
const sources = {
  dprint: {
    command: `dprint-compliance.js --layer ${layer.name} --keep --out ${layer.evidence}/dprint-compliance.json`,
    file: `${layer.evidence}/dprint-compliance.json`,
    inputs: [...dprintFiles, ...lockfiles()],
    needed: shipsDprint,
  },
  inherited: {
    command: `differential.js --layer ${layer.name} --inherited --out ${layer.evidence}/inherited-formatted.json`,
    file: `${layer.evidence}/inherited-formatted.json`,
    inputs: [...fixtures, ...(await portFiles(basePorts.filter(port => port.corpus === 'formatted'), base.dir)), ...dprintFiles, ...lockfiles()],
    needed: shipsDprint && basePorts.some(port => port.corpus === 'formatted'),
  },
  layerPorts: {
    command: `differential.js --layer ${layer.name} --out ${layer.evidence}/differential.json`,
    file: `${layer.evidence}/differential.json`,
    inputs: [
      ...fixtures,
      ...(await Promise.all(allLayerPorts.map(port => filesUnder(path.join(layer.dir, port.dir))))).flat(),
      ...(await portFiles(allLayerPorts.flatMap(port => port.rebinds).map(id => baseById.get(id)).filter(port => port !== undefined), base.dir)),
      ...(layerPorts.some(port => port.corpus === 'formatted') ? dprintFiles : []),
      ...lockfiles(),
    ],
    needed: layerPorts.length > 0,
  },
};

const tscSource = {
  command: `tsc-coverage.js --out ${base.evidence}/tsc-coverage.json`,
  file: `${base.evidence}/tsc-coverage.json`,
  inputs: [...(await fixtureCorpus()), ...lockfiles()],
  needed: shipsTsconfig,
};
const evidence = await freshEvidence({ ...sources, tsc: tscSource });
const { tsc } = evidence;

// The layer's setting for each rule in every file kind and path pattern the off-block covers.
const covered = [];
/** @type {Record<string, Record<string, unknown>>} */
const variants = { 'probe.js': await effectiveRules(layer) };
for (const file of probePaths(layer.config(), COVERED_EXTENSIONS)) {
  const extension = path.extname(file).slice(1);
  if (!COVERED_EXTENSIONS.includes(extension)) continue;
  const rules = await effectiveRulesIfLinted(layer, file);
  if (!rules) continue;
  variants[file] ??= rules;
  if (!file.includes('/') && file.startsWith('probe.')) covered.push(extension);
}

const plan = planLayer({
  base: base.name,
  baseOwner: Object.fromEntries((await readJson(path.relative(NATIVE_DIR, base.ledger))).entries.map((/** @type {{ rule: string, owner: string }} */ entry) => [entry.rule, entry.owner])),
  basePorts,
  baseRules: await effectiveRules(base),
  evidence: { dprint: evidence.dprint, inherited: evidence.inherited, layerPorts: evidence.layerPorts, tsc },
  layer: layer.name,
  layerPorts,
  shipsTsconfig,
  variants,
});

// The ports this layer runs, and its dprint config, may read only the file kinds the off-block
// covers (ADR 0016).
const portsRun = [
  ...basePorts.filter(port => plan.inheritedDirs.includes(port.dir)).map(port => ({ ...port, file: `${posix(base.dir)}/${port.file}` })),
  ...layerPorts.map(port => ({ ...port, file: `${posix(layer.dir)}/${port.file}` })),
];
await assertHandOff(`${layer.name}-native`, portsRun, dprintFiles);

// A rule the checker owns needs the compiler options it was measured with.
if (shipsTsconfig) {
  const tsconfigFile = path.join(layer.dir, 'tsconfig.json');
  const { config, error } = ts.readConfigFile(tsconfigFile, ts.sys.readFile);
  if (error) throw new Error(`${tsconfigFile}: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`);
  const options = config?.compilerOptions ?? {};
  for (const entry of plan.entries) {
    if (entry.owner !== 'tsc') continue;
    const required = { ...tsc.requires, ...tsc.rules[entry.rule]?.compilerOptions };
    const missing = Object.entries(required).filter(([key, value]) => options[key] !== value);
    if (missing.length) throw new Error(`${layer.name}/tsconfig.json must set ${missing.map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join(', ')} for tsc to own ${entry.rule}`);
  }
}

const name = `${layer.name}-native`;
const toBase = path.posix.relative(posix(layer.dir), posix(base.dir));
const offFiles = covered.toSorted((a, b) => COVERED_EXTENSIONS.indexOf(a) - COVERED_EXTENSIONS.indexOf(b)).map(extension => `**/*.${extension}`);
const generatedBy = `native/tools/layer.js --layer ${layer.name}`;
// Whether the layer's manifest extends the base's, or only reuses its ast-grep ports by path.
const extendsBase = /^extends\s*=/m.test(await readFile(path.join(layer.dir, '.config-src'), 'utf8'));

/** @type {Record<string, string>} file in the layer directory -> content */
const outputs = {};

outputs['sgconfig.yml'] = `# Generated by ${generatedBy}. Do not edit.
#
# ast-grep project configs have no "extends" and cannot switch an inherited rule off, so this
# layer lists the ${base.name}-native ports it inherits, one directory per rule: those whose
# evidence transfers to this layer's settings. Rules it configures differently are its own
# ports (rules/); a port that rebinds a base rule loads that rule's directory under utilDirs,
# where ast-grep reads it as a utility, not a rule (ADR 0013).
ruleDirs:
${[...plan.inheritedDirs.map(dir => `${toBase}/${dir}`), ...plan.ownDirs].map(dir => `  - ${dir}`).join('\n')}
${plan.reboundDirs.length ? `utilDirs:\n${plan.reboundDirs.map(dir => `  - ${toBase}/${dir}`).join('\n')}\n` : ''}`;

outputs['eslint.config.js'] = `// Generated by ${generatedBy}. Do not edit.
//
// The residual ESLint layer of ${name}: ${layer.upstream.specifier} with the
// ${plan.ownedElsewhere.length} rules that another engine verifiably enforces turned off. See LEDGER.md.
import { ${layer.upstream.name} } from '${layer.upstream.specifier}';

/** Rules owned by ast-grep, dprint or tsc, with the evidence in ledger.json. */
const OWNED_ELSEWHERE = ${JSON.stringify(plan.ownedElsewhere, undefined, 2).replaceAll('"', "'").replace(/'\n\]$/, "',\n]")};

export default [
  ...${layer.upstream.name}(${layer.upstream.options ? JSON.stringify(layer.upstream.options).replaceAll('"', '').replaceAll(':', ': ').replace(/^\{/, '{ ').replace(/\}$/, ' }') : ''}),
  {
    name: '${name}/owned-elsewhere',
    // Only where the other engines run and were measured: ast-grep reads JavaScript, not
    // TypeScript, so other files keep these rules in ESLint (ADR 0014).
    files: ${JSON.stringify(offFiles).replaceAll('"', "'").replaceAll(',', ', ')},
    rules: Object.fromEntries(OWNED_ELSEWHERE.map(rule => [rule, 'off'])),
  },
];
`;

outputs['ledger.json'] = `${JSON.stringify({ counts: plan.counts, entries: plan.entries }, undefined, 2)}\n`;

const moved = plan.entries.filter(entry => entry.owner !== 'eslint' || entry.why);
const baseLedgerMd = path.posix.join(path.posix.relative(posix(layer.dir), posix(path.dirname(base.ledger))) || '.', 'LEDGER.md');
outputs['LEDGER.md'] = `# Policy coverage ledger: ${name}

Generated by \`${generatedBy}\`. Do not edit by hand. ${name} extends
[${base.name}-native](${baseLedgerMd})${extendsBase ? ' through `.config-src` and replaces its files' : ": its manifest does not extend the base's, whose outputs it must not all inherit, but its sgconfig.yml runs the base's ast-grep ports by path (ADR 0016)"}.
Rules leave ESLint only in ${offFiles.map(glob => `\`${glob}\``).join(', ')}.

| Owner | Rules |
|---|---|
${Object.entries(plan.counts).map(([owner, n]) => `| ${owner} | ${n} |`).join('\n')}
| **total enabled** | **${plan.entries.length}** |

Rules that leave ESLint, and rules ${base.name}-native moved that this layer keeps in ESLint:

| Rule | Owner | Evidence, or why ESLint keeps it |
|---|---|---|
${moved.map(entry => `| \`${entry.rule}\` | ${entry.owner} | ${(entry.why ?? entry.evidence).replaceAll('|', String.raw`\|`)} |`).join('\n')}
`;

outputs['eslint.config.d.ts'] = `// Types for the distribution's eslint.config.js, so projects that type-check JavaScript can
// import it (the generated stub does).
declare const config: import('eslint').Linter.Config[];
export default config;
`;

const summary = `${JSON.stringify(plan.counts)} of ${plan.entries.length}; ${plan.inheritedDirs.length} inherited ast-grep rule dirs, ${plan.ownDirs.length} own, ${plan.reboundDirs.length} rebound; off in ${offFiles.join(' ')}`;
if (values.check) {
  /** @type {string[]} */
  const outdated = [];
  for (const [file, content] of Object.entries(outputs)) {
    const current = await readFile(path.join(layer.dir, file), 'utf8').catch(() => '');
    if (current !== content) outdated.push(`${posix(layer.dir)}/${file}`);
  }
  if (outdated.length) {
    process.stderr.write(`out of date, regenerate with node ${generatedBy}: ${outdated.join(', ')}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`up to date: ${summary}\n`);
  }
} else {
  for (const [file, content] of Object.entries(outputs)) await writeFile(path.join(layer.dir, file), content);
  process.stdout.write(`${summary}\n`);
}
