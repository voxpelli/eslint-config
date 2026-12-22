import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { handOffProblems, planLayer, staleInputs } from '../../native/tools/layer-plan.js';

/**
 * @param {Partial<import('../../native/tools/layer-plan.js').Port> & { id: string }} port
 * @returns {import('../../native/tools/layer-plan.js').Port}
 */
const port = (port) => ({ corpus: 'source', dir: `rules/${port.id}`, eslint: port.id, rebinds: [], scope: {}, ...port });

/**
 * A synthetic base distribution with one ast-grep port per rule ("fmt" checks formatted code),
 * and a layer that starts out setting everything as the base does.
 *
 * @param {Partial<import('../../native/tools/layer-plan.js').PlanInput>} [overrides]
 * @returns {import('../../native/tools/layer-plan.js').PlanInput}
 */
const input = (overrides = {}) => ({
  base: 'root',
  baseOwner: { 'eqeqeq': 'ast-grep', 'fmt': 'ast-grep', 'no-const-assign': 'tsc', 'semi': 'dprint' },
  basePorts: [port({ id: 'eqeqeq' }), port({ corpus: 'formatted', id: 'fmt' })],
  baseRules: { 'eqeqeq': ['error', 'always'], 'fmt': ['error'], 'no-const-assign': 'error', 'semi': ['error', 'never'] },
  evidence: {
    dprint: { rules: {} },
    inherited: { rules: {} },
    layerPorts: { rules: {} },
    tsc: { rules: { 'no-const-assign': { codes: [2588], status: 'exact' } } },
  },
  layer: 'thin',
  layerPorts: [],
  shipsTsconfig: false,
  variants: { 'probe.js': { 'eqeqeq': [2, 'always'], 'fmt': 2, 'no-const-assign': 2, 'semi': [2, 'never'] } },
  ...overrides,
});

/**
 * @param {ReturnType<typeof planLayer>} plan
 * @param {string} rule
 */
const owner = (plan, rule) => plan.entries.find(entry => entry.rule === rule)?.owner;

// top -> mid -> root. mid disables "fmt" (no style) and ships its own rebinding port for
// "eqeqeq"; root ships the originals. top sets everything as root does, eqeqeq as mid does.
const chain = (/** @type {Partial<import('../../native/tools/layer-plan.js').PlanInput>} */ overrides = {}) => input({
  base: 'mid',
  baseOwner: { 'eqeqeq': 'ast-grep', 'fmt': 'ast-grep', 'no-const-assign': 'tsc', 'semi': 'dprint' },
  basePorts: [
    port({ dir: 'rules/eqeqeq', home: 'mid', id: 'eqeqeq', rebinds: ['eqeqeq'], rebound: ['root/rules/eqeqeq'] }),
    port({ corpus: 'formatted', home: 'root', id: 'fmt' }),
  ],
  governors: { eqeqeq: 'mid', fmt: 'root' },
  layer: 'top',
  rulesOf: {
    mid: { eqeqeq: [2, 'smart'], fmt: 'off' },
    root: { 'eqeqeq': ['error', 'always'], 'fmt': ['error'], 'no-const-assign': 'error', 'semi': ['error', 'never'] },
  },
  variants: { 'probe.js': { 'eqeqeq': [2, 'smart'], 'fmt': 2, 'no-const-assign': 2, 'semi': [2, 'never'] } },
  ...overrides,
});

describe('planLayer', () => {
  it('inherits a source port when the layer sets the rule as the base does ("error" and 2 alike)', () => {
    const plan = planLayer(input());
    assert.equal(owner(plan, 'eqeqeq'), 'ast-grep');
    assert.deepEqual(plan.inheritedDirs, ['root/rules/eqeqeq']);
  });

  it('keeps a rule in ESLint, with a reason, when the layer configures it differently and has no port', () => {
    const plan = planLayer(input({ variants: { 'probe.js': { eqeqeq: [2, 'smart'] } } }));
    const entry = plan.entries.find(item => item.rule === 'eqeqeq');
    assert.equal(entry?.owner, 'eslint');
    assert.match(entry?.why ?? '', /configures it differently/);
    assert.deepEqual(plan.inheritedDirs, []);
  });

  it('does not inherit a formatted port without a measurement on the layer\'s own formatting', () => {
    assert.equal(owner(planLayer(input()), 'fmt'), 'eslint');
  });

  it('inherits a formatted port measured exact on the layer\'s formatting, under the layer\'s setting', () => {
    const base = input();
    const exact = { rules: { fmt: { eslintOptions: [2], status: 'exact' } } };
    assert.equal(owner(planLayer({ ...base, evidence: { ...base.evidence, inherited: exact } }), 'fmt'), 'ast-grep');
    const otherSetting = { rules: { fmt: { eslintOptions: [2, 'other'], status: 'exact' } } };
    assert.equal(owner(planLayer({ ...base, evidence: { ...base.evidence, inherited: otherSetting } }), 'fmt'), 'eslint');
  });

  it('moves nothing that the layer sets differently in some covered file', () => {
    const plan = planLayer(input({
      variants: {
        'probe.js': { eqeqeq: [2, 'always'] },
        'test/probe.js': { eqeqeq: 'off' },
      },
    }));
    const entry = plan.entries.find(item => item.rule === 'eqeqeq');
    assert.equal(entry?.owner, 'eslint');
    assert.match(entry?.why ?? '', /differently for test\/probe\.js/);
  });

  it('gives the rule to the layer\'s own port when it is exact under the layer\'s options', () => {
    const base = input();
    const plan = planLayer({
      ...base,
      evidence: { ...base.evidence, layerPorts: { rules: { eqeqeq: { eslintOptions: [2, 'smart'], status: 'exact' } } } },
      layerPorts: [port({ id: 'eqeqeq', rebinds: ['eqeqeq'] })],
      variants: { 'probe.js': { eqeqeq: ['error', 'smart'] } },
    });
    assert.equal(owner(plan, 'eqeqeq'), 'ast-grep');
    assert.deepEqual(plan.ownDirs, ['rules/eqeqeq']);
    assert.deepEqual(plan.reboundDirs, ['root/rules/eqeqeq']);
    assert.deepEqual(plan.inheritedDirs, []);
  });

  it('refuses a rebinding port whose files or ignores differ from the base rule\'s', () => {
    const base = input();
    assert.throws(() => planLayer({
      ...base,
      basePorts: [port({ id: 'eqeqeq', scope: { files: ['**/*.cjs'] } })],
      layerPorts: [port({ id: 'eqeqeq', rebinds: ['eqeqeq'] })],
    }), /files differs from the base rule's/);
  });

  it('refuses a rebind of an id the base does not ship', () => {
    assert.throws(() => planLayer(input({ layerPorts: [port({ id: 'x', rebinds: ['missing'] })] })), /not a port thin could inherit/);
  });

  it('refuses a directory that is both inherited and rebound', () => {
    const base = input();
    assert.throws(() => planLayer({
      ...base,
      basePorts: [port({ id: 'eqeqeq' }), port({ eslint: 'yoda', id: 'yoda' })],
      baseOwner: { ...base.baseOwner, yoda: 'ast-grep' },
      baseRules: { ...base.baseRules, yoda: 2 },
      evidence: { ...base.evidence, layerPorts: { rules: { eqeqeq: { eslintOptions: [2, 'smart'], status: 'exact' } } } },
      layerPorts: [port({ id: 'eqeqeq', rebinds: ['yoda'] })],
      variants: { 'probe.js': { eqeqeq: [2, 'smart'], yoda: 2 } },
    }), /inherited and rebound at once: root\/rules\/yoda/);
  });

  it('moves a rule to dprint only under the setting the compliance was measured with', () => {
    const base = input();
    const dprint = { rules: { semi: { eslintOptions: [2, 'never'], files: 10, status: 'compliant' } } };
    assert.equal(owner(planLayer({ ...base, evidence: { ...base.evidence, dprint } }), 'semi'), 'dprint');
    const changed = planLayer({ ...base, evidence: { ...base.evidence, dprint }, variants: { 'probe.js': { semi: [2, 'always'] } } });
    assert.equal(owner(changed, 'semi'), 'eslint');
  });

  it('says a dprint-owned base rule stays in ESLint because the layer has no formatter', () => {
    const entry = planLayer(input({ shipsDprint: false })).entries.find(item => item.rule === 'semi');
    assert.equal(entry?.owner, 'eslint');
    assert.match(entry?.why ?? '', /delivers no dprint config/);
    assert.match(planLayer(input()).entries.find(item => item.rule === 'semi')?.why ?? '', /measured on root's formatting/);
  });

  it('gives a rule to tsc only when the layer ships a tsconfig.json', () => {
    assert.equal(owner(planLayer(input()), 'no-const-assign'), 'eslint');
    assert.equal(owner(planLayer(input({ shipsTsconfig: true })), 'no-const-assign'), 'tsc');
  });

  describe('over a chain of layers (ADR 0018)', () => {
    it('inherits a middle layer\'s rebinding port with the utility it rebinds', () => {
      const plan = planLayer(chain());
      assert.equal(owner(plan, 'eqeqeq'), 'ast-grep');
      assert.deepEqual(plan.inheritedDirs, ['mid/rules/eqeqeq']);
      assert.deepEqual(plan.reboundDirs, ['root/rules/eqeqeq']);
      assert.match(plan.entries.find(entry => entry.rule === 'eqeqeq')?.evidence ?? '', /rebinds root\/rules\/eqeqeq/);
    });

    it('compares a source port with the setting of its home, not of the root', () => {
      // top sets eqeqeq as root does, not as mid (the port's home) does: no transfer.
      assert.equal(owner(planLayer(chain({ variants: { 'probe.js': { eqeqeq: [2, 'always'] } } })), 'eqeqeq'), 'eslint');
    });

    it('inherits a grandparent\'s formatted port that the middle layer does not enable, given a measurement', () => {
      const base = chain();
      const exact = { rules: { fmt: { eslintOptions: [2], status: 'exact' } } };
      const plan = planLayer({ ...base, evidence: { ...base.evidence, inherited: exact } });
      assert.equal(owner(plan, 'fmt'), 'ast-grep');
      assert.deepEqual(plan.inheritedDirs, ['mid/rules/eqeqeq', 'root/rules/fmt']);
    });

    it('records why a rule the governing layer keeps in ESLint stays there, though the root moved it', () => {
      const plan = planLayer(chain({
        baseOwner: { yoda: 'eslint' },
        basePorts: [],
        governors: { yoda: 'mid' },
        movedBy: { yoda: 'root' },
        rulesOf: { mid: { yoda: 2 }, root: { yoda: 2 } },
        variants: { 'probe.js': { yoda: 2 } },
      }));
      const entry = plan.entries.find(item => item.rule === 'yoda');
      assert.equal(entry?.owner, 'eslint');
      assert.match(entry?.why ?? '', /mid enables it and keeps it in ESLint, so root's ownership is not inherited/);
    });

    it('records a varying setting for a rule the root moved and the governing layer keeps', () => {
      const plan = planLayer(chain({
        baseOwner: { yoda: 'eslint' },
        basePorts: [],
        governors: { yoda: 'mid' },
        movedBy: { yoda: 'root' },
        rulesOf: { mid: { yoda: 2 }, root: { yoda: 2 } },
        variants: { 'probe.js': { yoda: 2 }, 'test/probe.js': { yoda: 'off' } },
      }));
      assert.match(plan.entries.find(item => item.rule === 'yoda')?.why ?? '', /differently for test\/probe\.js/);
    });

    it('refuses an inherited rebinding port whose rebound ports were not resolved', () => {
      const base = chain();
      assert.throws(() => planLayer({ ...base, basePorts: [port({ dir: 'rules/eqeqeq', home: 'mid', id: 'eqeqeq', rebinds: ['eqeqeq'] })] }), /where those ports live was not given/);
    });

    it('refuses two inheritable ports with one id', () => {
      assert.throws(() => planLayer(chain({
        basePorts: [port({ home: 'mid', id: 'eqeqeq' }), port({ eslint: 'fmt', home: 'root', id: 'eqeqeq' })],
      })), /both have the id "eqeqeq"/);
    });

    it('refuses a layer port that rebinds a port which itself rebinds', () => {
      const base = chain();
      assert.throws(() => planLayer({
        ...base,
        evidence: { ...base.evidence, layerPorts: { rules: { eqeqeq: { eslintOptions: [2, 'smart'], status: 'exact' } } } },
        layerPorts: [port({ id: 'eqeqeq', rebinds: ['eqeqeq'] })],
      }), /itself rebinds/);
    });

    it('refuses an own port that shares an id with an inherited one', () => {
      const base = chain();
      const exact = { rules: { fmt: { eslintOptions: [2], status: 'exact' } } };
      assert.throws(() => planLayer({
        ...base,
        evidence: { ...base.evidence, inherited: exact, layerPorts: { rules: { semi: { eslintOptions: [2, 'never'], status: 'exact' } } } },
        layerPorts: [port({ eslint: 'semi', id: 'fmt' })],
      }), /share an id/);
    });
  });

  it('lists the rules owned elsewhere, and skips rules that are off', () => {
    const plan = planLayer(input({ shipsTsconfig: true, variants: { 'probe.js': { 'eqeqeq': [2, 'always'], 'no-const-assign': 2, 'semi': 'off' } } }));
    assert.deepEqual(plan.ownedElsewhere, ['eqeqeq', 'no-const-assign']);
    assert.equal(owner(plan, 'semi'), undefined);
  });
});

describe('staleInputs', () => {
  it('names files that changed, were added or are gone', () => {
    assert.deepEqual(staleInputs({ a: 'sha256:1', b: 'sha256:2', gone: 'sha256:3' }, { a: 'sha256:1', b: 'sha256:x', added: 'sha256:4' }), ['added', 'b', 'gone']);
  });

  it('treats evidence without recorded inputs as stale', () => {
    assert.deepEqual(staleInputs(undefined, { a: 'sha256:1' }), ['a']);
  });
});

describe('handOffProblems (ADR 0016)', () => {
  const MEASURED = ['**/*.js', '**/*.cjs', '**/*.mjs'];
  const ALL_EXCLUDED = ['!**/*.jsx', '!**/*.ts', '!**/*.tsx', '!**/*.mts', '!**/*.cts'];

  it('accepts ports scoped to measured kinds, or a subset, and a dprint config that excludes the rest', () => {
    assert.deepEqual(handOffProblems([
      { file: 'a.yml', scope: { files: MEASURED } },
      { file: 'b.yml', scope: { files: ['**/*.cjs'] } },
    ], ALL_EXCLUDED), []);
  });

  it('refuses a port without files:, which reads .jsx too', () => {
    const [problem] = handOffProblems([{ file: 'a.yml', scope: {} }]);
    assert.match(problem ?? '', /a\.yml reads any files/);
  });

  it('refuses a port that selects an unmeasured kind or an open-ended glob', () => {
    assert.match(handOffProblems([{ file: 'a.yml', scope: { files: ['**/*.jsx'] } }])[0] ?? '', /reads jsx/);
    assert.match(handOffProblems([{ file: 'a.yml', scope: { files: ['src/**'] } }])[0] ?? '', /reads any/);
  });

  it('refuses a dprint config that still formats an unmeasured kind', () => {
    const [problem] = handOffProblems([], ALL_EXCLUDED.filter(glob => glob !== '!**/*.jsx'));
    assert.match(problem ?? '', /formats jsx/);
  });

  it('has no dprint check without a dprint config', () => {
    assert.deepEqual(handOffProblems([]), []);
  });
});
