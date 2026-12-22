// Policy coverage ledger of the root distribution: every rule neostandard enables for the
// measured file kinds (.js, .cjs, .mjs), which engine owns it in neostandard-native, and the
// evidence for that.
//
// Ownership is only ever assigned from measured evidence:
//   ast-grep  the port agrees exactly with ESLint (evidence/differential.json)
//   tsc       only by a recorded authority (DECIDED: no-undef by maintainer decision, ADR 0022;
//             no-this-before-super on the standing order "tsc first", ADR 0021 and 0025, its
//             confirmation open), through neostandard/tsc.js, which reports nothing but those
//             rules, and only when it is exact on every corpus (evidence/tsc-owner.json). Plain tsc owns no rule here: it would give every user
//             all of checkJs's other type errors. Exact tsc results for other rules are
//             recorded as candidates for layers that already type-check (voxpelli).
//   scope     neostandard/scope.js, our own scope model (ADR 0024), exact on every corpus of
//             tools/owner-evidence.js (evidence/scope.json): the rules in its RULES
//   dprint    dprint output, measured over the corpus, satisfies the rule
//             (evidence/dprint-compliance.json)
//   eslint    everything else: the residual ESLint config keeps enforcing it
// A replacement that is stricter, partial or approximate is listed as a candidate, and ESLint
// keeps the rule. A shipped port is exact only on the measured corpora: differences found since
// (neostandard/rule-divergences.yml, checked by tools/rule-tests.js) are listed next to it.
//
// It shares the layer generator's guards (tools/evidence.js, ADR 0014, ADR 0016): a rule moves
// only if neostandard sets it the same in every measured file kind and path pattern, the
// off-block is scoped to those file kinds, the ports and dprint read no other kinds, and
// evidence measured on other inputs or tool versions than today's is refused.
//
// Writes ledger.json, LEDGER.md and neostandard/eslint.config.js (the residual config).
//
//   node native/tools/ledger.js           write
//   node native/tools/ledger.js --check   exit 1 if the written files are out of date

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { parse as parseYaml } from 'yaml';

import { dprintChain, filesUnder } from './digests.js';
import { COVERED_EXTENSIONS, settingOf, severityOf } from './layer-plan.js';
import {
  commentGlobalsInputs, isExact, scopeInputs, tscInputs, tscOwnerInputs,
} from './owner-evidence.js';
import { KINDS as TSC_KINDS, OWNED as TSC_OWNED_RULES } from '../neostandard/tsc.js';
import { KINDS as SCOPE_KINDS, OWNED as SCOPE_OWNED_RULES } from '../neostandard/scope.js';
import { fixtureFiles, loadPortedRules, NATIVE_DIR } from './differential.js';
import {
  assertHandOff, freshEvidence, installed, lockfiles, portsOf,
} from './evidence.js';
import {
  effectiveRules, effectiveRulesIfLinted, layerNamed, probePaths,
} from './layers.js';

const { values } = parseArgs({ options: { check: { type: 'boolean' } } });
const root = layerNamed('neostandard');
const DISTRIBUTION = root.dir;
const dprintFiles = await dprintChain(path.join(DISTRIBUTION, 'dprint.json'));
const allPorts = await loadPortedRules();
/** @type {Array<{ id: string, code: string, verdict: string }>} */
const divergences = parseYaml(await readFile(path.join(DISTRIBUTION, 'rule-divergences.yml'), 'utf8')) ?? [];
/** @type {Set<string>} ports that miss parenthesized shapes, from the parenthesis sweep */
/** @type {string[]} */
const parenGapList = parseYaml(await readFile(path.join(DISTRIBUTION, 'paren-gaps.yml'), 'utf8')) ?? [];
const parenGaps = new Set(parenGapList);
/** @param {string} verdict */
const countOf = verdict => divergences.filter((/** @type {{ verdict: string }} */ divergence) => divergence.verdict === verdict).length;
/** @type {{ tag?: string, plugins?: Record<string, string>, rules?: Record<string, { over?: number, miss?: number, line?: number, directive?: number, parser?: number }> }} per ESLint rule, from tools/upstream-tests.js */
const upstreamGaps = parseYaml(await readFile(path.join(DISTRIBUTION, 'upstream-gaps.yml'), 'utf8').catch(() => '')) ?? {};
const upstreamRules = upstreamGaps.rules ?? {};
/** @param {'over'|'miss'|'line'} kind */
const upstreamTotal = kind => Object.entries(upstreamRules).filter(([rule]) => !rule.includes('/')).reduce((sum, [, entry]) => sum + (entry[kind] ?? 0), 0);
const upstreamOverPorts = Object.entries(upstreamRules).filter(([rule, entry]) => !rule.includes('/') && (entry.over ?? 0) > 0).length;
/** @param {'over'|'miss'|'line'} kind */
const pluginTotal = kind => Object.entries(upstreamRules).filter(([rule]) => rule.includes('/')).reduce((sum, [, entry]) => sum + (entry[kind] ?? 0), 0);
/** @param {string} rule */
const upstreamSourceOf = rule => {
  const plugin = Object.keys(upstreamGaps.plugins ?? {}).find(name => rule.startsWith(name === '@stylistic/eslint-plugin' ? '@stylistic/' : `${name.replace('eslint-plugin-', '')}/`));
  return plugin ? `${plugin} ${upstreamGaps.plugins?.[plugin]}` : `ESLint ${upstreamGaps.tag}`;
};
const eslintOfPort = new Map(allPorts.map(port => [port.id, port.eslint]));

const sources = {
  differential: {
    command: `differential.js --out ${root.evidence}/differential.json`,
    file: `${root.evidence}/differential.json`,
    inputs: [
      ...(await fixtureFiles()),
      ...(await Promise.all(allPorts.map(port => filesUnder(path.dirname(path.join(DISTRIBUTION, port.file)))))).flat(),
      ...(allPorts.some(port => port.corpus === 'formatted') ? dprintFiles : []),
      ...lockfiles(),
    ],
    needed: true,
  },
  dprint: {
    command: `dprint-compliance.js --keep --out ${root.evidence}/dprint-compliance.json`,
    file: `${root.evidence}/dprint-compliance.json`,
    inputs: [...dprintFiles, ...lockfiles()],
    needed: true,
  },
  tscOwner: {
    command: `tsc-owner-evidence.js --out ${root.evidence}/tsc-owner.json`,
    file: `${root.evidence}/tsc-owner.json`,
    inputs: await tscOwnerInputs(),
    needed: true,
  },
  scope: {
    command: `scope-evidence.js --out ${root.evidence}/scope.json`,
    file: `${root.evidence}/scope.json`,
    inputs: await scopeInputs(),
    needed: true,
  },
  commentGlobals: {
    command: `comment-globals-evidence.js --out ${root.evidence}/comment-globals.json`,
    file: `${root.evidence}/comment-globals.json`,
    inputs: await commentGlobalsInputs(),
    needed: true,
  },
  tsc: {
    command: `tsc-coverage.js --out ${root.evidence}/tsc-coverage.json`,
    file: `${root.evidence}/tsc-coverage.json`,
    inputs: await tscInputs(),
    needed: true,
  },
};
const {
  commentGlobals, differential, dprint, scope, tsc, tscOwner,
} = await freshEvidence(sources);
// The owners' commentGlobals option (STATUS decision 10) owns nothing, but is shipped: it must stay
// exact where it matters.
const commentDifferences = Object.entries(commentGlobals.rules).filter(([, { extra, missed }]) => extra.length || missed.length).map(([rule]) => rule);
if (commentDifferences.length) throw new Error(`${sources.commentGlobals.file} is not exact for ${commentDifferences.join(', ')}: fix the option or take it out`);

/**
 * Rules neostandard-native's scope owner (neostandard/scope.js) may own, by ADR 0024 and ROADMAP
 * milestone D3, when it is exact on every corpus of tools/owner-evidence.js. The maintainer has
 * not confirmed this yet: it is on the list of open decisions (ADR 0024).
 */
const SCOPE_OWNED = {
  adr: 'ADR 0024 (D3; maintainer confirmation open)',
  checker: 'neostandard/scope.js',
  gaps: 'No autofix (ESLint fixes prefer-const); eslint-disable comments do not reach it; every file is analysed as a module.',
  rules: SCOPE_OWNED_RULES,
};

/**
 * @param {Array<{ corpus: { name: string }, eslint: number }>} corpora
 * @returns {string}
 */
const corporaText = corpora => corpora.map(corpus => `${corpus.corpus.name} (${corpus.eslint})`).join(', ');

/**
 * Rules a filtered TypeScript checker (neostandard/tsc.js) may own in neostandard-native, with the
 * decision, the checker and its evidence: no-undef by maintainer decision, no-this-before-super on
 * the maintainer's order "tsc first" (ADR 0025; that rule's confirmation is open). The checker
 * still has to be exact on every corpus.
 *
 * @type {Record<string, { checker: string, authority: string, gaps: string, evidence: undefined|{ corpora: Array<{ corpus: { name: string }, eslint: number, agree: number, missed: unknown[], extra: unknown[] }> } }>}
 */
const DECIDED = {
  'no-this-before-super': {
    checker: 'neostandard/tsc.js',
    authority: 'the maintainer\'s standing order "tsc first" (ADR 0021, 2026-12-16), not a decision for this rule: ADR 0025, confirmation open',
    evidence: tscOwner.rules['no-this-before-super'],
    gaps: 'eslint-disable comments do not reach the checker; @ts-ignore, @ts-expect-error and @ts-nocheck silence it, and every other diagnostic on the line. Needs typescript installed.',
  },
  'no-undef': {
    checker: 'neostandard/tsc.js',
    authority: 'maintainer decision 2026-12-16, ADR 0022',
    evidence: tscOwner.rules['no-undef'],
    gaps: 'Globals a project adds (languageOptions.globals, /* global */ comments) and eslint-disable comments do not reach the checker; @ts-ignore, @ts-expect-error and @ts-nocheck silence it, and every other diagnostic on the line. Needs typescript installed.',
  },
};

// neostandard's setting for each rule in every measured file kind and path pattern it lints.
/** @type {string[]} */
const covered = [];
/** @type {Record<string, Record<string, unknown>>} */
const variants = { 'probe.js': await effectiveRules(root) };
for (const file of probePaths(root.config(), COVERED_EXTENSIONS)) {
  const extension = path.extname(file).slice(1);
  if (!COVERED_EXTENSIONS.includes(extension)) continue;
  const rules = await effectiveRulesIfLinted(root, file);
  if (!rules) continue;
  variants[file] ??= rules;
  if (!file.includes('/') && file.startsWith('probe.')) covered.push(extension);
}
const reference = /** @type {Record<string, unknown>} */ (variants['probe.js']);

/**
 * @typedef Entry
 * @property {string} rule
 * @property {unknown[]} options
 * @property {'ast-grep'|'tsc'|'scope'|'dprint'|'eslint'} owner
 * @property {string} evidence one line: what the ownership rests on
 * @property {string} [why] why ESLint keeps a rule that has an exact replacement
 * @property {Array<{ engine: string, status: string, detail: string }>} candidates replacements measured but not (yet) good enough
 * @property {string} [knownGaps] for ast-grep owners: what the port cannot see (from its note),
 *   which the corpus did not exercise. Exact means exact on the measured corpus, no more.
 */

/** @type {Entry[]} */
const entries = [];
for (const [rule, value] of Object.entries(reference).toSorted(([a], [b]) => a.localeCompare(b))) {
  const severity = severityOf(value);
  if (severity === 0) continue;
  const options = Array.isArray(value) ? value.slice(1) : [];
  /** @type {Entry} */
  const entry = { candidates: [], evidence: 'no verified replacement', options, owner: 'eslint', rule };
  const varies = Object.entries(variants).find(([, rules]) => settingOf(rules[rule]) !== settingOf(value));

  const port = differential.rules?.[rule];
  // The distribution ships rules/ (sgconfig.yml's ruleDirs); candidates/ is never run by users.
  const shipped = port?.astGrepRule.startsWith('neostandard/rules/');
  const exact = port?.status === 'exact';
  if (port && shipped !== exact) {
    throw new Error(`${port.astGrepRule} is ${port.status}: exact ports belong in neostandard/rules/, others in neostandard/candidates/`);
  }
  if (exact && varies) {
    throw new Error(`${port.astGrepRule} is shipped, but neostandard sets ${rule} differently for ${varies[0]}: move it to candidates/`);
  }
  if (exact) {
    entry.owner = 'ast-grep';
    entry.evidence = port.corpus === 'formatted'
      ? `${port.astGrepRule}: exact on fixtures and on the dprint-formatted real corpus (checks what dprint leaves)`
      : `${port.astGrepRule}: exact on fixtures and real corpus`;
    const realFindings = (differential.corpora ?? []).filter((/** @type {{ name: string }} */ corpus) => !corpus.name.startsWith('fixtures'))
      .reduce((/** @type {number} */ sum, /** @type {{ perRule?: Record<string, { eslint: number }> }} */ corpus) => sum + (corpus.perRule?.[rule]?.eslint ?? 0), 0);
    if (realFindings === 0) entry.evidence += ' (no finding on the real corpus: exact on fixtures only)';
    const note = parseYaml(await readFile(path.join(NATIVE_DIR, port.astGrepRule), 'utf8'))?.note;
    if (typeof note === 'string') entry.knownGaps = note.replaceAll(/\s+/g, ' ').trim();
    const parenGapPorts = [...parenGaps].filter(id => eslintOfPort.get(id) === rule);
    if (parenGapPorts.length) {
      entry.knownGaps = `${entry.knownGaps ?? ''} Parenthesized shapes: ${parenGapPorts.map(id => `\`${id}\``).join(', ')} not yet sweep-clean (paren-gaps.yml).`.trim();
    }
    const upstream = upstreamRules[rule];
    if (upstream && ((upstream.over ?? 0) + (upstream.miss ?? 0) + (upstream.line ?? 0)) > 0) {
      const snippets = (/** @type {number} */ count) => `${count} snippet${count === 1 ? '' : 's'}`;
      const parts = [
        upstream.over && `over-reports on ${snippets(upstream.over)}`,
        upstream.miss && `misses on ${snippets(upstream.miss)}`,
        upstream.line && `reports on another line than ESLint on ${snippets(upstream.line)}`,
      ].filter(Boolean);
      entry.knownGaps = `${entry.knownGaps ?? ''} On ${upstreamSourceOf(rule)}'s own tests for this rule (upstream-gaps.yml), the port ${parts.join(', ')}.`.trim();
    }
    const known = divergences.filter(divergence => eslintOfPort.get(divergence.id) === rule);
    if (known.length) {
      entry.knownGaps = `${entry.knownGaps ?? ''} Known divergences (rule-divergences.yml): ${known.map(divergence => `\`${divergence.code.replaceAll('\n', ' ')}\` (${divergence.verdict})`).join('; ')}.`.trim();
    }
  } else if (port) {
    entry.candidates.push({ detail: port.astGrepRule, engine: 'ast-grep', status: port.status });
  }

  const decision = DECIDED[rule];
  if (decision && entry.owner === 'eslint') {
    const corpora = decision.evidence?.corpora ?? [];
    if (decision.evidence && isExact(decision.evidence) && !varies) {
      entry.owner = 'tsc';
      entry.evidence = `${decision.checker} (TypeScript, filtered to this rule): exact on ${corporaText(corpora)}; ${decision.authority}`;
      entry.knownGaps = decision.gaps;
    } else {
      entry.candidates.push({ detail: decision.checker, engine: 'tsc', status: varies ? `exact, but neostandard sets it differently for ${varies[0]}` : 'not exact' });
    }
  }

  const scopeEvidence = SCOPE_OWNED.rules.includes(rule) ? scope.rules?.[rule] : undefined;
  if (scopeEvidence && entry.owner === 'eslint') {
    if (isExact(scopeEvidence) && !varies) {
      entry.owner = 'scope';
      entry.evidence = `${SCOPE_OWNED.checker} (our scope model): exact on ${corporaText(scopeEvidence.corpora)}; ${SCOPE_OWNED.adr}`;
      entry.knownGaps = SCOPE_OWNED.gaps;
    } else {
      entry.candidates.push({ detail: SCOPE_OWNED.checker, engine: 'scope', status: varies ? `exact, but neostandard sets it differently for ${varies[0]}` : 'not exact' });
    }
  }

  // Built in an owner, off by default (ADR 0026): turned on by the maintainer's yes.
  for (const [engine, detail, built] of /** @type {const} */ ([['scope', SCOPE_OWNED.checker, scope.candidates?.[rule]], ['tsc', 'neostandard/tsc.js', tscOwner.candidates?.[rule]]])) {
    if (built && entry.owner === 'eslint') entry.candidates.push({ detail, engine, status: `${isExact(built) ? 'exact' : 'not exact'}; built, off by default (ADR 0026)` });
  }

  const checker = tsc.rules?.[rule];
  if (checker) {
    entry.candidates.push({ detail: `TS${checker.codes.join('/TS')}`, engine: 'tsc', status: checker.status });
  }

  const formatter = dprint.rules?.[rule];
  if (formatter && entry.owner === 'eslint' && formatter.status === 'compliant' && !varies) {
    entry.owner = 'dprint';
    entry.evidence = `dprint output has 0 findings over ${formatter.files} files`;
  } else if (formatter) {
    entry.candidates.push({ detail: formatter.detail ?? '', engine: 'dprint', status: formatter.status });
    if (formatter.status === 'compliant' && varies) entry.why = `neostandard sets it differently for ${varies[0]}`;
  }

  entries.push(entry);
}

// The ports neostandard-native runs, and its dprint config, may read only the measured kinds.
await assertHandOff('neostandard-native', (await portsOf(DISTRIBUTION)).map(port => ({ ...port, file: `neostandard/${port.file}` })), dprintFiles);

// The two commands report every rule they have, in the kinds they read: each such rule must have
// left ESLint there, or a user would get every finding twice (once from ESLint).
const measuredKinds = COVERED_EXTENSIONS.map(extension => `.${extension}`).toSorted();
for (const [command, kinds] of /** @type {const} */ ([['neostandard/tsc.js', TSC_KINDS], ['neostandard/scope.js', SCOPE_KINDS]])) {
  if (JSON.stringify(kinds.toSorted()) !== JSON.stringify(measuredKinds)) throw new Error(`${command} reads ${kinds.join(', ')}, but the measured kinds are ${measuredKinds.join(', ')} (ADR 0016)`);
}
for (const [owner, rules] of /** @type {const} */ ([['tsc', TSC_OWNED_RULES], ['scope', SCOPE_OWNED.rules]])) {
  for (const rule of rules) {
    const entry = entries.find(candidate => candidate.rule === rule);
    if (entry?.owner !== owner) throw new Error(`${rule}: its ${owner} owner reports it, but the ledger leaves it with ${entry?.owner ?? 'no one'}; fix the owner or remove the rule from it`);
  }
}

const counts = Object.fromEntries(['ast-grep', 'tsc', 'scope', 'dprint', 'eslint'].map(owner => [owner, entries.filter(entry => entry.owner === owner).length]));
const versions = { eslint: installed.eslint, neostandard: installed.neostandard };
const offFiles = covered.toSorted((a, b) => COVERED_EXTENSIONS.indexOf(a) - COVERED_EXTENSIONS.indexOf(b)).map(extension => `**/*.${extension}`);
const residual = entries.filter(entry => entry.owner !== 'eslint').map(entry => entry.rule);

/** @type {Record<string, string>} path relative to native/ -> content */
const outputs = {};
outputs['ledger.json'] = `${JSON.stringify({ counts, entries, offFiles, versions }, undefined, 2)}\n`;

outputs['neostandard/eslint.config.js'] = `// Generated by native/tools/ledger.js. Do not edit.
//
// The residual ESLint layer of neostandard-native: neostandard ${versions.neostandard} with the
// ${residual.length} rules that another engine verifiably enforces turned off. See LEDGER.md.
import neostandard from 'neostandard'

/** Rules owned by ${Object.keys(counts).filter(owner => owner !== 'eslint' && counts[owner]).join(', ')}, with the evidence in native/ledger.json. */
const OWNED_ELSEWHERE = ${JSON.stringify(residual, undefined, 2).replaceAll('"', "'")}

export default [
  ...neostandard(),
  {
    name: 'neostandard-native/owned-elsewhere',
    // Only in the file kinds the evidence measured, which are the only ones the ast-grep ports
    // and dprint read: .jsx, .ts and every other kind keep these rules in ESLint (ADR 0016).
    files: ${JSON.stringify(offFiles).replaceAll('"', "'").replaceAll(',', ', ')},
    rules: Object.fromEntries(OWNED_ELSEWHERE.map(rule => [rule, 'off'])),
  },
]
`;

const shippedCount = entries.filter(entry => entry.owner === 'ast-grep').length;
const zeroReal = entries.filter(entry => entry.owner === 'ast-grep' && entry.evidence?.includes('no finding on the real corpus')).length;
const cell = (/** @type {string} */ text) => text.replaceAll('|', '\\|');
const line = (/** @type {Entry} */ entry) => {
  const candidates = entry.candidates.map(candidate => `${candidate.engine}: ${candidate.status}`).join('; ');
  return `| \`${entry.rule}\` | ${entry.owner} | ${cell(entry.owner === 'eslint' ? entry.why ?? '' : entry.evidence)} | ${cell(entry.knownGaps ?? '')} | ${candidates} |`;
};
outputs['LEDGER.md'] = `# Policy coverage ledger: neostandard-native

Generated by \`native/tools/ledger.js\` from neostandard ${versions.neostandard}'s effective config
(ESLint ${versions.eslint}) and the evidence files in \`native/evidence/\`. Do not edit by hand.

A rule moves away from ESLint only when its replacement is **measured** to enforce the same
policy over the fixtures and the real corpus, and only in the file kinds that were measured:
${offFiles.map(glob => `\`${glob}\``).join(', ')}. Every other kind (\`.jsx\`, \`.ts\`, …) keeps
every rule in ESLint, and the ast-grep ports and dprint do not read it. Candidates that are
stricter, partial or approximate are listed, and ESLint keeps those rules. "Exact" means no
difference on the measured corpora, not equivalence: ${zeroReal} of the ${shippedCount} shipped
ports have no finding on the real corpus, so their evidence is the fixtures alone, and the rule
tests record ${divergences.length} snippets where a port and ESLint differ today
(\`neostandard/rule-divergences.yml\`, listed next to each port): ${countOf('port misses') + countOf('port over-reports')} open, ${countOf('engine defect')} that
tree-sitter cannot parse (UPSTREAM.md U16) and ${countOf('accepted improvement')} accepted. The parenthesis sweep
(\`rule-tests.js --parens\`) checks every case with an expression in parentheses, which ESLint
sees through; ${parenGaps.size === 0 ? 'every port agrees with ESLint on it' : `${parenGaps.size} ${parenGaps.size === 1 ? 'port does' : 'ports do'} not yet (\`neostandard/paren-gaps.yml\`)`}.${upstreamGaps.tag ? ` On ESLint ${upstreamGaps.tag}'s own tests for the core rules (\`tools/upstream-tests.js\`, \`neostandard/upstream-gaps.yml\`), ${upstreamTotal('over') === 0 ? 'the ports over-report on no snippet' : `the ports over-report on ${upstreamTotal('over')} snippets, in ${upstreamOverPorts} rules, which ADR 0020 sends back to ESLint unless fixed`}, miss on ${upstreamTotal('miss')} (a snippet can be both) and give ${upstreamTotal('line')} snippets their one report on another line than ESLint's.${upstreamGaps.plugins ? ` On the own tests of ${Object.entries(upstreamGaps.plugins).map(([name, pluginTag]) => `${name} ${pluginTag}`).join(' and ')}, the ports of their rules over-report on ${pluginTotal('over')} snippets and miss on ${pluginTotal('miss')}; ports that check dprint output (all of @stylistic's) are compared on the snippets as dprint formats them.` : ''}` : ''} An ast-grep port cannot see
scope (shadowed globals, for example); each port's known gaps are listed next to it. A rule owned by tsc is checked by a TypeScript checker filtered to that rule alone,
which the maintainer chose and which is exact on every corpus; it needs \`typescript\` installed. A rule
owned by scope is checked by \`neostandard/scope.js\`, our own scope model, exact on the same corpora
(fixtures, its own fixtures, the real corpus, ESLint's own tests and their parenthesis and comment
variants); it has no autofix.
See [ADR 0010](../docs/adr/0010-evidence-based-rule-ownership.md),
[ADR 0016](../docs/adr/0016-measured-file-kinds.md) and
[ADR 0022](../docs/adr/0022-tsc-owns-no-undef.md) and
[ADR 0024](../docs/adr/0024-scope-owner.md).

| Owner | Rules |
|---|---|
${Object.entries(counts).map(([owner, n]) => `| ${owner} | ${n} |`).join('\n')}
| **total** | **${entries.length}** |

| Rule | Owner | Evidence, or why ESLint keeps it | Notes and known gaps | Measured candidates |
|---|---|---|---|---|
${entries.map(entry => line(entry)).join('\n')}
`;

const summary = `${JSON.stringify(counts)} of ${entries.length}; off in ${offFiles.join(' ')}`;
if (values.check) {
  /** @type {string[]} */
  const outdated = [];
  for (const [file, content] of Object.entries(outputs)) {
    const current = await readFile(path.join(NATIVE_DIR, file), 'utf8').catch(() => '');
    if (current !== content) outdated.push(`native/${file}`);
  }
  if (outdated.length) {
    process.stderr.write(`out of date, regenerate with node native/tools/ledger.js: ${outdated.join(', ')}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`up to date: ${summary}\n`);
  }
} else {
  for (const [file, content] of Object.entries(outputs)) await writeFile(path.join(NATIVE_DIR, file), content);
  process.stdout.write(`${summary}\n`);
}
