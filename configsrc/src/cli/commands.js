// The configsrc commands, one peowly-commands entry each. Every command parses its own flags
// with peowly, runs the matching function from ../ponyfill/commands.js, prints the result and
// sets the exit code: 0 converged, 1 drift or an ownership conflict, 2 an error (ADR 0007).

import process from 'node:process';

import { formatHelpMessage, peowly } from 'peowly';

import { isConfigSrcError } from '../core/errors.js';
import { InputError } from './errors.js';
import { human, json } from './format.js';
import {
  checkCommand, checkErrorResult, cleanCommand, explainCommand, planCommand, resolveCommand, syncCommand,
} from '../ponyfill/commands.js';
import {
  familyFlags, outputFlags, ownershipFlags, projectFlags,
} from './flags.js';

/**
 * Parse a command's argv with peowly, with its own --help.
 *
 * @template {import('peowly').AnyFlags} Flags
 * @param {object} definition
 * @param {string} definition.name the full command name, e.g. "configsrc sync"
 * @param {string} definition.description
 * @param {Flags} definition.flags
 * @param {string} [definition.usage]
 * @param {string[]} [definition.examples]
 * @param {string[]} argv
 * @param {import('peowly-commands').CliMeta} meta
 * @returns {import('peowly').PeowlyResult<Flags>}
 */
function parse ({ description, examples, flags, name, usage }, argv, meta) {
  return peowly({
    ...meta,
    args: argv,
    description,
    help: formatHelpMessage(name, { flags, ...(examples && { examples }), ...(usage && { usage }) }),
    options: flags,
  });
}

/**
 * Run a command function and report its outcome on stdout and in the exit code.
 *
 * @param {string} command
 * @param {boolean} asJson
 * @param {() => Promise<{ exitCode: number, result: Record<string, any> }>} execute
 * @param {(err: import('../core/errors.js').ConfigSrcError) => Promise<Record<string, unknown>>} [errorResult]
 *   the --json envelope for an error; `{ error, status: 'error' }` by default
 * @returns {Promise<void>} resolves once the outcome is printed
 */
async function report (command, asJson, execute, errorResult = async (err) => ({ error: err.toJSON(), status: 'error' })) {
  try {
    const { exitCode, result } = await execute();
    process.stdout.write(`${asJson ? json(result) : human(command, result)}\n`);
    process.exitCode = exitCode;
  } catch (err) {
    // With --json the error is data too; the human message still goes to stderr (bin/configsrc.js).
    if (asJson && isConfigSrcError(err)) process.stdout.write(`${json(await errorResult(err))}\n`);
    throw err;
  }
}

/**
 * @param {{ 'allow-read'?: string[] | undefined, root?: string | undefined }} flags
 * @returns {{ allowRead: string[], root: string }}
 */
const project = (flags) => ({ allowRead: flags['allow-read'] ?? [], root: flags.root ?? process.cwd() });

/** @type {import('peowly-commands').CliCommands} */
export const cliCommands = {
  check: {
    description: 'Verify outputs, ownership and inputs (read-only)',
    async run (argv, meta, { parentName }) {
      const { flags } = parse({ description: this.description, flags: { ...projectFlags, ...familyFlags, ...outputFlags }, name: `${parentName} check` }, argv, meta);
      await report('check', flags.json, () => checkCommand({ ...project(flags), ...(flags.family && { families: flags.family }) }), err => checkErrorResult(project(flags).root, err));
    },
  },
  clean: {
    description: 'Remove unchanged, owned outputs only',
    async run (argv, meta, { parentName }) {
      const { flags, input } = parse({
        description: this.description,
        examples: ['eslint.config.mjs', '--all'],
        flags: {
          root: projectFlags.root,
          ...outputFlags,
          all: { 'default': false, description: 'Every owned output', type: 'boolean' },
        },
        name: `${parentName} clean`,
        usage: '<output...> | --all',
      }, argv, meta);
      if (!flags.all && input.length === 0) throw new InputError('clean needs the outputs to remove, or --all');
      await report('clean', flags.json, () => cleanCommand({ all: flags.all, outputs: input, root: flags.root ?? process.cwd() }));
    },
  },
  explain: {
    description: 'Discovery, trace and materialization status of one filename (read-only)',
    async run (argv, meta, { parentName }) {
      const { flags, input } = parse({
        description: this.description,
        examples: ['eslint.config.js', 'dprint.json --from packages/app'],
        flags: {
          ...projectFlags,
          ...outputFlags,
          from: { description: 'Start discovery from this directory', type: 'string' },
        },
        name: `${parentName} explain`,
        usage: '<filename>',
      }, argv, meta);
      const [filename, ...extra] = input;
      if (!filename) throw new InputError('explain needs a filename, such as eslint.config.js');
      if (extra.length) throw new InputError(`explain takes one filename, got ${input.length}`);
      await report('explain', flags.json, () => explainCommand({ ...project(flags), filename, ...(flags.from && { from: flags.from }) }));
    },
  },
  plan: {
    description: 'Preview creates, updates, retirements and conflicts (read-only)',
    async run (argv, meta, { parentName }) {
      const { flags } = parse({ description: this.description, flags: { ...projectFlags, ...familyFlags, ...ownershipFlags, ...outputFlags }, name: `${parentName} plan` }, argv, meta);
      await report('plan', flags.json, () => planCommand({ ...project(flags), adopt: flags.adopt, prune: flags.prune, ...(flags.family && { families: flags.family }) }));
    },
  },
  resolve: {
    description: 'The resolved plan, with provenance (read-only)',
    async run (argv, meta, { parentName }) {
      const { flags } = parse({ description: this.description, flags: { ...projectFlags, ...outputFlags }, name: `${parentName} resolve` }, argv, meta);
      await report('resolve', flags.json, () => resolveCommand(project(flags)));
    },
  },
  sync: {
    description: 'Materialize native config files safely',
    async run (argv, meta, { parentName }) {
      const { flags } = parse({
        description: this.description,
        flags: {
          ...projectFlags,
          ...familyFlags,
          ...ownershipFlags,
          ...outputFlags,
          'dry-run': { 'default': false, description: 'Plan only; write nothing', type: 'boolean' },
        },
        name: `${parentName} sync`,
      }, argv, meta);
      await report('sync', flags.json, () => syncCommand({ ...project(flags), adopt: flags.adopt, dryRun: flags['dry-run'], prune: flags.prune, ...(flags.family && { families: flags.family }) }));
    },
  },
};
