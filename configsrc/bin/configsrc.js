#!/usr/bin/env node
// Top-level error handling, after voxpelli/node-cli-template's cli.js. Exit codes (ADR 0007):
// 0 converged, 1 drift or an ownership conflict (set by the command), 2 any error.

import { PeowlyCommandMissingError, PeowlyCommandOmittedError } from 'peowly-commands';

import { InputError } from '../src/cli/errors.js';
import { cli } from '../src/cli/main.js';
import { isConfigSrcError } from '../src/core/errors.js';

const EXIT_ERROR = 2;

try {
  await cli(process.argv.slice(2));
} catch (err) {
  if (err instanceof PeowlyCommandOmittedError) err.showHelp(EXIT_ERROR);
  if (err instanceof PeowlyCommandMissingError) {
    process.stderr.write(`Unknown command "${err.commandName}"\n`);
    err.showHelp(EXIT_ERROR);
  }

  if (isConfigSrcError(err)) {
    process.stderr.write(`configsrc: ${err.code}: ${err.message}${err.path ? `\n  at ${err.path}` : ''}${err.chain.length ? `\n  via ${err.chain.join(' -> ')}` : ''}${err.remediation ? `\n  hint: ${err.remediation}` : ''}\n`);
  } else if (err instanceof InputError) {
    process.stderr.write(`Invalid input: ${err.message}${err.body ? `\n\n${err.body}` : ''}\n`);
  } else if (err instanceof Error && 'code' in err && typeof err.code === 'string' && err.code.startsWith('ERR_PARSE_ARGS_')) {
    process.stderr.write(`Invalid input: ${err.message}\n`);
  } else {
    process.stderr.write(`Unexpected error: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
  }
  process.exitCode = EXIT_ERROR;
}
