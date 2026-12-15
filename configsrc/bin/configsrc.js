#!/usr/bin/env node
import { main } from '../src/ponyfill/cli.js';

const exitCode = await main(process.argv.slice(2), {
  cwd: process.cwd(),
  stderr: (text) => { process.stderr.write(`${text}\n`); },
  stdout: (text) => { process.stdout.write(`${text}\n`); },
});
process.exitCode = exitCode;
