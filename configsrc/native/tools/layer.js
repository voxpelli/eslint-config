// Generates a layered native distribution: a thin layer over a root distribution or over
// another layer (today voxpelli-nostyle-native over neostandard-native, and voxpelli-native over
// voxpelli-nostyle-native), from its upstream ESLint config and the evidence measured for it. The decisions are tools/layer-plan.js's; this reads the inputs, refuses stale
// evidence, and writes the layer's sgconfig.yml, eslint.config.js, ledger.json and LEDGER.md.
// Its dprint.json and tsconfig.json are written by hand, or inherited through its .config-src:
// they are the layer's policy, and the evidence is measured against them. Which file the layer
// delivers for each is asked of ConfigSrc itself (expandManifest).
//
// Over a chain of layers, each rule is governed by the nearest ancestor that enables it, and
// the layer can inherit the ports that ancestor runs for it, wherever they live (ADR 0018).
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
import { parse as parseYaml } from 'yaml';

import { expandManifest } from '../../src/core/index.js';

import { dprintChain, filesUnder } from './digests.js';
import { COVERED_EXTENSIONS, planLayer } from './layer-plan.js';
import { fixtureFiles, loadPortedRules, NATIVE_DIR } from './differential.js';
import {
  assertHandOff, freshEvidence, lockfiles, portsOf, readJson,
} from './evidence.js';
import { tscInputs } from './owner-evidence.js';
import {
  effectiveRules, effectiveRulesIfLinted, layerNamed, probePaths, severityOf,
} from './layers.js';

const { values } = parseArgs({ options: { check: { type: 'boolean' }, layer: { type: 'string' } } });
if (!values.layer) throw new Error('--layer <name> is required');
const layer = layerNamed(values.layer);
if (!layer.base || !layer.upstream) throw new Error(`${layer.name} is a root distribution, not a layer: generate it with ledger.js`);
const base = layerNamed(layer.base);

/** @param {string} dir a distribution directory */
const posix = (dir) => path.relative(NATIVE_DIR, dir).split(path.sep).join('/');

// The ancestors, nearest first, down to the root distribution.
const ancestors = [base];
for (let next = base; next.base;) {
  next = layerNamed(next.base);
  if (ancestors.includes(next)) throw new Error(`${layer.name}: its bases form a cycle at ${next.name}`);
  ancestors.push(next);
}
const root = /** @type {import('./layers.js').Layer} */ (ancestors.at(-1));
// A port is named by its home's directory under native/ (layer-plan.js qualifies with it).
for (const distribution of [layer, ...ancestors]) {
  if (posix(distribution.dir) !== distribution.name) throw new Error(`${distribution.name} must live in native/${distribution.name}`);
}

/**
 * The ports an ancestor runs (its sgconfig.yml's ruleDirs), each with its home, and the
 * qualified directories of the ports it rebinds, resolved in its home's own ancestry.
 *
 * @param {import('./layers.js').Layer} ancestor
 * @returns {Promise<Array<import('./layer-plan.js').Port & { file: string }>>}
 */
async function portsRunBy (ancestor) {
  const sgconfig = parseYaml(await readFile(path.join(ancestor.dir, 'sgconfig.yml'), 'utf8'));
  const ruleDirs = (sgconfig.ruleDirs ?? []).map((/** @type {string} */ dir) => path.resolve(ancestor.dir, dir));
  const lineage = ancestors.slice(ancestors.indexOf(ancestor));
  /** @type {Array<import('./layer-plan.js').Port & { file: string }>} */
  const runs = [];
  for (const home of lineage) {
    for (const port of await portsOf(home.dir)) {
      const absolute = path.join(home.dir, port.dir);
      if (ruleDirs.every((/** @type {string} */ dir) => absolute !== dir && !absolute.startsWith(dir + path.sep))) continue;
      /** @type {string[]} */
      const rebound = [];
      for (const id of port.rebinds) {
        // Resolved where the rebinding port lives: the nearest port with that id further up.
        /** @type {string|undefined} */
        let target;
        for (const upstream of lineage.slice(lineage.indexOf(home) + 1)) {
          const found = (await portsOf(upstream.dir)).find(candidate => candidate.id === id);
          if (found) { target = `${upstream.name}/${found.dir}`; break; }
        }
        if (!target) throw new Error(`${home.name}/${port.dir} rebinds "${id}", which no ancestor of ${home.name} ships`);
        rebound.push(target);
      }
      runs.push({ ...port, home: home.name, ...(rebound.length > 0 && { rebound }) });
    }
  }
  return runs;
}

// Each ancestor's effective rules, ledger and the ports it runs.
const lineageData = await Promise.all(ancestors.map(async ancestor => ({
  ancestor,
  owner: Object.fromEntries((await readJson(path.relative(NATIVE_DIR, ancestor.ledger))).entries.map((/** @type {{ rule: string, owner: string }} */ entry) => [entry.rule, entry.owner])),
  rules: await effectiveRules(ancestor),
  runs: await portsRunBy(ancestor),
})));

// Each rule is governed by the nearest ancestor that enables it (ADR 0018).
/** @type {Record<string, string>} */
const baseOwner = {};
/** @type {Record<string, string>} */
const governors = {};
/** @type {Record<string, string>} */
const movedBy = {};
/** @type {Map<string, import('./layer-plan.js').Port & { file: string }>} */
const pool = new Map();
const allRules = new Set(lineageData.flatMap(({ rules }) => Object.keys(rules)));
for (const rule of allRules) {
  const governing = lineageData.find(({ rules }) => severityOf(rules[rule]) > 0);
  if (!governing) continue;
  governors[rule] = governing.ancestor.name;
  if (governing.owner[rule]) baseOwner[rule] = governing.owner[rule];
  const mover = lineageData.find(({ owner }) => owner[rule] && owner[rule] !== 'eslint');
  if (mover && mover !== governing) movedBy[rule] = mover.ancestor.name;
  if (governing.owner[rule] !== 'ast-grep') continue;
  for (const port of governing.runs) if (port.eslint === rule) pool.set(`${port.home}/${port.dir}`, port);
}
const basePorts = pool.values().toArray();
const layerPorts = await portsOf(layer.dir);

// The files the layer delivers, as ConfigSrc resolves its manifest.
const { files: delivered } = await expandManifest({
  accessPolicy: { readRoots: [NATIVE_DIR] },
  manifestPath: path.join(layer.dir, '.config-src'),
});
const deliveredFile = (/** @type {string} */ name) => delivered[name]?.source?.artifact;
const dprintFile = deliveredFile('dprint.json');
const tsconfigFile = deliveredFile('tsconfig.json');
const shipsDprint = dprintFile !== undefined;
const shipsTsconfig = tsconfigFile !== undefined;
const dprintFiles = dprintFile ? await dprintChain(dprintFile) : [];
const byId = new Map(basePorts.map(port => [port.id, port]));
// differential.js loads rebound and inherited formatted ports from the root distribution only.
for (const port of layerPorts) {
  for (const id of port.rebinds) {
    if (byId.get(id)?.home !== root.name) throw new Error(`${layer.name}/${port.dir} rebinds "${id}", which is not a ${root.name} port: differential.js measures rebinds of root ports only`);
  }
}

/**
 * @param {import('./layer-plan.js').Port[]} ports ports with a home
 */
const portFiles = async (ports) => (await Promise.all(ports.map(port => filesUnder(path.join(NATIVE_DIR, port.home ?? '', port.dir))))).flat();
const formattedPorts = basePorts.filter(port => port.corpus === 'formatted');
const notRoot = formattedPorts.filter(port => port.home !== root.name);
if (notRoot.length) throw new Error(`${layer.name} would inherit formatted ports outside ${root.name} (${notRoot.map(port => `${port.home}/${port.dir}`).join(', ')}): differential.js --inherited measures root ports only`);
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
    inputs: [...fixtures, ...(await portFiles(formattedPorts)), ...dprintFiles, ...lockfiles()],
    needed: shipsDprint && formattedPorts.length > 0,
  },
  layerPorts: {
    command: `differential.js --layer ${layer.name} --out ${layer.evidence}/differential.json`,
    file: `${layer.evidence}/differential.json`,
    inputs: [
      ...fixtures,
      ...(await Promise.all(allLayerPorts.map(port => filesUnder(path.join(layer.dir, port.dir))))).flat(),
      ...(await portFiles(allLayerPorts.flatMap(port => port.rebinds).map(id => byId.get(id)).filter(port => port !== undefined))),
      ...(layerPorts.some(port => port.corpus === 'formatted') ? dprintFiles : []),
      ...lockfiles(),
    ],
    needed: layerPorts.length > 0,
  },
};

const tscSource = {
  command: `tsc-coverage.js --out ${root.evidence}/tsc-coverage.json`,
  file: `${root.evidence}/tsc-coverage.json`,
  inputs: await tscInputs(),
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
  baseOwner,
  basePorts,
  baseRules: /** @type {Record<string, unknown>} */ (lineageData.at(-1)?.rules),
  governors,
  evidence: { dprint: evidence.dprint, inherited: evidence.inherited, layerPorts: evidence.layerPorts, tsc },
  layer: layer.name,
  layerPorts,
  movedBy,
  rulesOf: Object.fromEntries(lineageData.map(({ ancestor, rules }) => [ancestor.name, rules])),
  shipsDprint,
  shipsTsconfig,
  variants,
});

// The ports this layer runs, and its dprint config, may read only the file kinds the off-block
// covers (ADR 0016).
const portsRun = [
  ...basePorts.filter(port => plan.inheritedDirs.includes(`${port.home}/${port.dir}`)).map(port => ({ ...port, file: `${port.home}/${port.file}` })),
  ...layerPorts.map(port => ({ ...port, file: `${posix(layer.dir)}/${port.file}` })),
];
await assertHandOff(`${layer.name}-native`, portsRun, dprintFiles);

// A rule the checker owns needs the compiler options it was measured with.
if (tsconfigFile) {
  const { config, error } = ts.readConfigFile(tsconfigFile, ts.sys.readFile);
  if (error) throw new Error(`${tsconfigFile}: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`);
  const options = config?.compilerOptions ?? {};
  for (const entry of plan.entries) {
    if (entry.owner !== 'tsc') continue;
    const required = { ...tsc.requires, ...tsc.rules[entry.rule]?.compilerOptions };
    const missing = Object.entries(required).filter(([key, value]) => options[key] !== value);
    if (missing.length) throw new Error(`${posix(tsconfigFile)} must set ${missing.map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join(', ')} for tsc to own ${entry.rule}`);
  }
}

const name = `${layer.name}-native`;
/** @param {string} qualified a home/dir under native/ */
const fromLayer = (qualified) => path.posix.relative(posix(layer.dir), qualified);
const homes = new Set([...plan.inheritedDirs, ...plan.reboundDirs].map(dir => dir.split('/', 1)[0]));
const homesText = ancestors.filter(ancestor => homes.has(ancestor.name)).map(ancestor => `${ancestor.name}-native`).join(' and ');
const offFiles = covered.toSorted((a, b) => COVERED_EXTENSIONS.indexOf(a) - COVERED_EXTENSIONS.indexOf(b)).map(extension => `**/*.${extension}`);
const generatedBy = `native/tools/layer.js --layer ${layer.name}`;
// Whether the layer's manifest extends the base's, or only reuses its ast-grep ports by path.
const extendsBase = /^extends\s*=/m.test(await readFile(path.join(layer.dir, '.config-src'), 'utf8'));

/** @type {Record<string, string>} file in the layer directory -> content */
const outputs = {};

outputs['sgconfig.yml'] = `# Generated by ${generatedBy}. Do not edit.
#
# ast-grep project configs have no "extends" and cannot switch an inherited rule off, so this
# layer lists the ports it inherits, from ${homesText}, one directory per rule: those whose
# evidence transfers to this layer's settings. Each rule's ports come from the nearest ancestor
# that enables the rule (ADR 0018). Rules a layer configures differently are its own ports
# (rules/); a port that rebinds a base rule loads that rule's directory under utilDirs,
# where ast-grep reads it as a utility, not a rule (ADR 0013).
ruleDirs:
${[...plan.inheritedDirs.map(dir => fromLayer(dir)), ...plan.ownDirs].map(dir => `  - ${dir}`).join('\n')}
${plan.reboundDirs.length ? `utilDirs:\n${plan.reboundDirs.map(dir => `  - ${fromLayer(dir)}`).join('\n')}\n` : ''}`;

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
const manifest = path.join(layer.dir, '.config-src');
const outputNames = Object.keys(delivered).toSorted();
const ownOutputs = outputNames.filter(file => delivered[file]?.source?.declaredIn === manifest);
const inheritedOutputs = outputNames.filter(file => !ownOutputs.includes(file));
const code = (/** @type {string[]} */ files) => files.map(file => `\`${file}\``).join(', ');
const throughManifest = ` through \`.config-src\`: it delivers its own ${code(ownOutputs)}${inheritedOutputs.length ? ` and inherits ${code(inheritedOutputs)}` : ''}`;
const further = ancestors.length > 1
  ? ` A rule its base does not enable is governed by the nearest ancestor that does: its ports come from ${homesText} (ADR 0018).`
  : '';
outputs['LEDGER.md'] = `# Policy coverage ledger: ${name}

Generated by \`${generatedBy}\`. Do not edit by hand. ${name} extends
[${base.name}-native](${baseLedgerMd})${extendsBase ? throughManifest : ": its manifest does not extend the base's, whose outputs it must not all inherit, but its sgconfig.yml runs the base's ast-grep ports by path (ADR 0016)"}.${further}
Rules leave ESLint only in ${offFiles.map(glob => `\`${glob}\``).join(', ')}.

| Owner | Rules |
|---|---|
${Object.entries(plan.counts).map(([owner, n]) => `| ${owner} | ${n} |`).join('\n')}
| **total enabled** | **${plan.entries.length}** |

Rules that leave ESLint, and rules ${ancestors.length > 1 ? 'an ancestor' : `${base.name}-native`} moved that this layer keeps in ESLint:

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
