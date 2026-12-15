import assert from 'node:assert/strict';
import { access, rm } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  loadFixtures, materializeFixture, project, runCase, supportsSymlinks,
} from './helpers/conformance.js';

const fixtures = await loadFixtures();
const symlinks = await supportsSymlinks();

describe('conformance corpus (JS reference implementation)', () => {
  it('has fixtures', () => {
    assert.ok(fixtures.length > 0);
  });

  for (const fixture of fixtures) {
    const skip = fixture.requires?.includes('symlinks') && !symlinks ? 'symlinks unsupported on this platform' : false;

    it(`${fixture.id}: ${fixture.description}`, { skip }, async () => {
      const root = await materializeFixture(fixture);
      try {
        for (const [index, testCase] of fixture.cases.entries()) {
          const actual = await runCase(root, testCase.request);
          assert.deepEqual(
            project(actual, testCase.expected),
            testCase.expected,
            `case ${testCase.name ?? index}`
          );
        }
        for (const token of fixture.assertAbsent ?? []) {
          await assert.rejects(access(path.join(root, ...token.split('/'))), `${token} must not exist`);
        }
      } finally {
        await rm(root, { force: true, recursive: true });
      }
    });
  }
});
