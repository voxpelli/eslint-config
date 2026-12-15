// Decides, for one layer over a root distribution, which engine owns each rule the layer's
// upstream ESLint config enables. Pure: no file system and no engine runs, so it is unit-tested
// with synthetic layers (test/unit/layer-plan.test.js). tools/layer.js reads the inputs and
// writes the outputs.
//
// The owners, tried in order (ADR 0012, ADR 0013, ADR 0014):
//
//   ast-grep  inherited: the base port is exact and the evidence transfers. A port measured on
//             source transfers when the layer sets the rule exactly as the base does. A port
//             measured on dprint output ("formatted") transfers only with a measurement on the
//             layer's own dprint output, under the layer's options.
//             own: the layer's ports are exact under the layer's options. A port may rebind a
//             base port (its rule `matches` the base id; the base directory goes in utilDirs),
//             and must then restate the base rule's files and ignores.
//   dprint    the layer's dprint output has 0 findings for the rule, measured under the setting
//             the layer uses.
//   tsc       the layer ships a tsconfig.json, every ESLint finding is a checker diagnostic
//             ("exact" or "covers"), and the layer sets the rule as the base does.
//   eslint    everything else.
//
// A rule moves only when the layer sets it identically in every file the off-block covers. The
// evidence was measured on .js, .cjs and .mjs files only, so the off-block, every shipped
// ast-grep port (files:) and dprint (typescript.associations) are scoped to those kinds: .jsx,
// .ts and the rest keep every rule in ESLint (ADR 0014, ADR 0016).

/** The file kinds the evidence measured: the only ones a moved rule can be enforced in. */
export const COVERED_EXTENSIONS = ['js', 'cjs', 'mjs'];

/**
 * @typedef Port
 * @property {string} id the ast-grep rule id
 * @property {string} eslint the ESLint rule it ports
 * @property {string} dir its directory, relative to its distribution
 * @property {'source'|'formatted'} corpus what it was measured on
 * @property {string[]} rebinds base rule ids it `matches` (layer ports only)
 * @property {{ files?: unknown, ignores?: unknown }} scope its rule file's files and ignores
 */

/**
 * @typedef {{ rules: Record<string, { status: string, eslintOptions: unknown }> }} PortEvidence
 */

/**
 * @typedef PlanInput
 * @property {string} layer the layer's name, as used in evidence text
 * @property {string} base the base distribution's name (its directory next to the layer's)
 * @property {Record<string, Record<string, unknown>>} variants the layer's effective rules per
 *   sampled path the off-block covers; the first key is the reference (probe.js)
 * @property {Record<string, unknown>} baseRules the base's effective rules for probe.js
 * @property {Record<string, string>} baseOwner ESLint rule -> owner in the base ledger
 * @property {Port[]} basePorts the base's shipped ports (rules/)
 * @property {Port[]} layerPorts the layer's own ports (rules/)
 * @property {boolean} shipsTsconfig
 * @property {object} evidence
 * @property {PortEvidence} evidence.layerPorts the layer's ports, measured under its options
 * @property {PortEvidence} evidence.inherited the base's formatted ports, on the layer's dprint output
 * @property {{ rules: Record<string, { status: string, files: number, eslintOptions: unknown }> }} evidence.dprint
 * @property {{ rules: Record<string, { status: string, codes: number[] }> }} evidence.tsc
 */

/**
 * @typedef Entry
 * @property {string} rule
 * @property {'ast-grep'|'dprint'|'tsc'|'eslint'} owner
 * @property {string} evidence
 * @property {string} [why] for an ESLint-owned rule that the base moved: why it stays
 */

/**
 * @param {unknown} value an ESLint rule entry
 * @returns {0|1|2}
 */
export function severityOf (value) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === 'error' || raw === 2) return 2;
  if (raw === 'warn' || raw === 1) return 1;
  return 0;
}

/**
 * Severity and options, normalized ("error" and 2 are the same setting).
 *
 * @param {unknown} value an ESLint rule entry
 * @returns {string}
 */
export const settingOf = (value) => JSON.stringify([severityOf(value), ...(Array.isArray(value) ? value.slice(1) : [])]);

/**
 * @param {PlanInput} input
 */
export function planLayer (input) {
  const { base, baseOwner, basePorts, baseRules, evidence, layer, layerPorts, shipsTsconfig, variants } = input;
  const [reference, ...others] = Object.keys(variants);
  if (!reference) throw new Error('planLayer needs the effective rules of at least one file');
  const rules = variants[reference] ?? {};

  /**
   * The first sampled path where the layer sets the rule differently, if any.
   *
   * @param {string} rule
   */
  const variesAt = (rule) => others.find(file => settingOf(variants[file]?.[rule]) !== settingOf(rules[rule]));
  /** @param {string} rule */
  const sameAsBase = (rule) => settingOf(rules[rule]) === settingOf(baseRules[rule]);
  /**
   * Exact evidence, recorded for the setting the layer uses.
   *
   * @param {PortEvidence} portEvidence
   * @param {string} rule
   */
  const exactFor = (portEvidence, rule) => {
    const measured = portEvidence.rules[rule];
    return measured?.status === 'exact' && settingOf(measured.eslintOptions) === settingOf(rules[rule]);
  };

  /** @type {Map<string, Port[]>} */
  const baseByRule = Map.groupBy(basePorts, port => port.eslint);
  /** @type {Map<string, Port>} */
  const baseById = new Map(basePorts.map(port => [port.id, port]));
  /** @type {Map<string, Port[]>} */
  const ownByRule = Map.groupBy(layerPorts, port => port.eslint);

  for (const port of layerPorts) {
    for (const id of port.rebinds) {
      const rebound = baseById.get(id);
      if (!rebound) throw new Error(`${layer}/${port.dir} matches "${id}", which is not a shipped ${base} port`);
      // Read as a utility, the base rule loses its files/ignores scope (ADR 0013): the layer
      // rule must state the same scope, or it would silently apply to more files.
      for (const key of /** @type {const} */ (['files', 'ignores'])) {
        if (JSON.stringify(port.scope[key]) !== JSON.stringify(rebound.scope[key])) {
          throw new Error(`${layer}/${port.dir} rebinds "${id}" but its ${key} differs from the base rule's: restate the base scope`);
        }
      }
    }
  }

  /**
   * The base ports a layer may inherit for a rule: all of them, or none.
   *
   * @param {string} rule
   * @returns {{ ports: Port[], how: string }|undefined}
   */
  const inheritable = (rule) => {
    const ports = baseByRule.get(rule);
    if (!ports || baseOwner[rule] !== 'ast-grep') return;
    const formatted = ports.some(port => port.corpus === 'formatted');
    if (formatted) return exactFor(evidence.inherited, rule) ? { how: `exact on ${layer}'s dprint output`, ports } : undefined;
    return sameAsBase(rule) ? { how: '', ports } : undefined;
  };

  /** @type {Entry[]} */
  const entries = [];
  for (const rule of Object.keys(rules).toSorted()) {
    if (severityOf(rules[rule]) === 0) continue;
    /** @type {Entry} */
    const entry = { evidence: '', owner: 'eslint', rule };
    const varies = variesAt(rule);
    const inherited = inheritable(rule);
    const own = ownByRule.get(rule);
    const measuredFormatter = evidence.dprint.rules[rule];
    // Compliance was measured under one setting: it is not evidence for another.
    const formatter = measuredFormatter && settingOf(measuredFormatter.eslintOptions) === settingOf(rules[rule]) ? measuredFormatter : undefined;
    const checker = evidence.tsc.rules[rule];
    const baseMoved = baseOwner[rule] && baseOwner[rule] !== 'eslint';
    if (varies) {
      if (baseMoved || own || formatter?.status === 'compliant') entry.why = `${layer} sets it differently for ${varies}`;
    } else if (inherited) {
      entry.owner = 'ast-grep';
      entry.evidence = `inherited: ${inherited.ports.map(port => `${base}/${port.dir}`).join(', ')}${inherited.how ? `, ${inherited.how}` : ''}`;
    } else if (own && exactFor(evidence.layerPorts, rule)) {
      const rebound = [...new Set(own.flatMap(port => port.rebinds))].map(id => `${base}/${baseById.get(id)?.dir}`);
      entry.owner = 'ast-grep';
      entry.evidence = `layer ports ${own.map(port => `${layer}/${port.dir}`).join(', ')}, exact under ${layer}'s options${rebound.length ? `; rebinds ${rebound.join(', ')} (utilDirs)` : ''}`;
    } else if (formatter?.status === 'compliant') {
      entry.owner = 'dprint';
      entry.evidence = `${layer}/dprint.json output has 0 findings over ${formatter.files} files`;
    } else if (shipsTsconfig && (checker?.status === 'exact' || checker?.status === 'covers') && sameAsBase(rule)) {
      entry.owner = 'tsc';
      entry.evidence = `${layer}/tsconfig.json: TS${checker.codes.join('/TS')} (${checker.status})`;
    } else if (baseMoved) {
      entry.why = sameAsBase(rule)
        ? `the ${baseOwner[rule]} evidence was measured on ${base}'s formatting, and is not exact on ${layer}'s`
        : `${layer} configures it differently (${JSON.stringify(rules[rule]).slice(0, 120)})`;
    }
    entries.push(entry);
  }

  const astGrep = entries.filter(entry => entry.owner === 'ast-grep').map(entry => entry.rule);
  const ownRules = new Set(astGrep.filter(rule => !inheritable(rule)));
  const inheritedDirs = astGrep.filter(rule => !ownRules.has(rule)).flatMap(rule => (baseByRule.get(rule) ?? []).map(port => port.dir)).toSorted();
  const ownPorts = [...ownRules].flatMap(rule => ownByRule.get(rule) ?? []);
  const ownDirs = ownPorts.map(port => port.dir).toSorted();
  const reboundDirs = [...new Set(ownPorts.flatMap(port => port.rebinds).map(id => baseById.get(id)?.dir ?? id))].toSorted();
  // A directory in both lists would load the same rule twice: ast-grep rejects duplicate ids.
  const both = reboundDirs.filter(dir => inheritedDirs.includes(dir));
  if (both.length) throw new Error(`inherited and rebound at once: ${both.join(', ')}`);

  return {
    counts: Object.fromEntries(['ast-grep', 'dprint', 'tsc', 'eslint'].map(owner => [owner, entries.filter(entry => entry.owner === owner).length])),
    entries,
    inheritedDirs,
    ownDirs,
    ownedElsewhere: entries.filter(entry => entry.owner !== 'eslint').map(entry => entry.rule),
    reboundDirs,
  };
}

/**
 * Which recorded input digests no longer match: evidence about other files is stale.
 *
 * @param {Record<string, string>|undefined} recorded file -> digest, as written with the evidence
 * @param {Record<string, string>} current file -> digest now
 * @returns {string[]} the files that changed, were never recorded, or are gone
 */
export function staleInputs (recorded, current) {
  const files = new Set([...Object.keys(recorded ?? {}), ...Object.keys(current)]);
  return [...files].filter(file => recorded?.[file] !== current[file]).toSorted();
}

const KIND = /\.([a-z]+)$/;

/**
 * The file kinds a glob list can select, or undefined when one glob could select any kind.
 *
 * @param {unknown} globs
 * @returns {Set<string>|undefined}
 */
function kindsOf (globs) {
  if (!Array.isArray(globs) || globs.length === 0) return;
  /** @type {Set<string>} */
  const kinds = new Set();
  for (const glob of globs) {
    const kind = typeof glob === 'string' ? KIND.exec(glob)?.[1] : undefined;
    if (!kind) return;
    kinds.add(kind);
  }
  return kinds;
}

/** The kinds @dprint/typescript formats by default, beyond the measured ones. */
export const DPRINT_TYPESCRIPT_EXTRA_KINDS = ['jsx', 'ts', 'tsx', 'mts', 'cts'];

/**
 * Where a distribution would hand off more file kinds than were measured (ADR 0016): ports
 * whose files: selects another kind (or anything), and kinds its dprint config still formats.
 *
 * @param {Array<{ file: string, scope: { files?: unknown } }>} ports the ports it runs
 * @param {unknown[]} [dprintAssociations] typescript.associations along its dprint config
 *   chain; undefined when it ships no dprint config
 * @returns {string[]}
 */
export function handOffProblems (ports, dprintAssociations) {
  /** @type {string[]} */
  const problems = [];
  for (const port of ports) {
    const kinds = kindsOf(port.scope.files);
    const extra = kinds ? [...kinds].filter(kind => !COVERED_EXTENSIONS.includes(kind)) : ['any'];
    if (extra.length) problems.push(`${port.file} reads ${extra.join(', ')} files: give it files: [${COVERED_EXTENSIONS.map(kind => `'**/*.${kind}'`).join(', ')}] or a subset`);
  }
  if (dprintAssociations) {
    const excluded = new Set(dprintAssociations
      .map(association => (typeof association === 'string' && association.startsWith('!') ? KIND.exec(association)?.[1] : undefined)));
    const formatted = DPRINT_TYPESCRIPT_EXTRA_KINDS.filter(kind => !excluded.has(kind));
    if (formatted.length) problems.push(`its dprint config formats ${formatted.join(', ')} files: exclude them with typescript.associations ("!**/*.${formatted[0]}")`);
  }
  return problems;
}
