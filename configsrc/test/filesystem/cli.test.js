import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { runCli } from '../helpers/project.js';

// The command line itself (peowly + peowly-commands): help, version, and that every usage
// error exits 2, the documented error code (ADR 0007).
describe('configsrc command line', () => {
  it('lists the commands on --help and exits 0', async () => {
    const { code, stdout } = await runCli(['--help']);
    assert.equal(code, 0);
    for (const command of ['check', 'clean', 'explain', 'plan', 'resolve', 'sync']) assert.ok(stdout.includes(`    ${command} `), command);
  });

  it('shows per-command flags on <command> --help', async () => {
    const { code, stdout } = await runCli(['sync', '--help']);
    assert.equal(code, 0);
    assert.match(stdout, /--dry-run/);
    assert.match(stdout, /--adopt/);
  });

  it('prints the package version on --version', async () => {
    const { code, stdout } = await runCli(['--version']);
    assert.equal(code, 0);
    assert.match(stdout.trim(), /^\d+\.\d+\.\d+/);
  });

  for (const [label, args, pattern] of /** @type {const} */ ([
    ['no command', [], /Commands/],
    ['an unknown command', ['nope'], /Unknown command "nope"/],
    ['an unknown flag', ['check', '--bogus'], /Invalid input/],
    ['a missing argument', ['explain'], /Invalid input: explain needs a filename/],
    ['clean without outputs', ['clean'], /Invalid input: clean needs/],
  ])) {
    it(`exits 2 on ${label}`, async () => {
      const { code, stderr, stdout } = await runCli([...args]);
      assert.equal(code, 2);
      // peowly prints help on stdout; our own messages go to stderr.
      assert.match(`${stderr}${stdout}`, pattern);
    });
  }
});
