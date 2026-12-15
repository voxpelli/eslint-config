import { parseArgs } from 'node:util';

import { isConfigSrcError } from '../core/errors.js';
import {
  checkCommand, cleanCommand, EXIT, explainCommand, planCommand, resolveCommand, syncCommand,
} from './commands.js';

const USAGE = `configsrc — experimental ConfigSrc ponyfill (unreleased prototype)

Usage:
  configsrc resolve                 Resolved plan with provenance (read-only)
  configsrc explain <filename>      Discovery, trace and materialization status (read-only)
  configsrc plan                    Preview creates/updates/retirements/conflicts (read-only)
  configsrc sync                    Materialize native config files safely
  configsrc check                   Verify outputs, ownership and inputs (read-only)
  configsrc clean <output...>|--all Remove unchanged, owned outputs only

Options:
  --root <dir>        Project root (default: current directory)
  --allow-read <dir>  Trust an installed binding directory outside the root (repeatable)
  --family <name>     Limit to a native family, e.g. eslint-flat (repeatable)
  --from <dir>        explain: start discovery from this directory
  --adopt             sync/plan: take ownership of byte-identical existing outputs
  --prune             sync/plan: delete unchanged owned outputs no longer required
  --dry-run           sync: plan only
  --json              Machine-readable output on stdout

Exit codes: 0 converged/success, 1 drift or ownership conflict (nothing destructive done), 2 error.`;

/**
 * @param {unknown} value
 * @param {number} [indent]
 * @returns {string}
 */
const json = (value, indent = 2) => JSON.stringify(value, undefined, indent);

/**
 * @param {string} command
 * @param {Record<string, any>} result
 * @returns {string}
 */
function human (command, result) {
  /** @type {string[]} */
  const lines = [];
  switch (command) {
    case 'plan':
    case 'sync':
      for (const output of result['outputs'] ?? []) {
        lines.push(`${String(output.action).padEnd(15)} ${output.output}${output.source ? ` <- ${output.source}` : ''}${output.reason ? `  (${output.reason})` : ''}`);
      }
      if (!(result['outputs'] ?? []).length) lines.push('nothing to materialize');
      if (result['status']) lines.push(`status: ${result['status']}`);

      break;

    case 'check':
      for (const finding of result['findings']) lines.push(`${finding.code.padEnd(18)} ${finding.output}: ${finding.reason}`);
      lines.push(`status: ${result['status']}`);

      break;

    case 'clean':
      for (const output of result['outputs']) lines.push(`${output.action.padEnd(10)} ${output.output}${output.reason ? `  (${output.reason})` : ''}`);

      break;

    default:
      return json(result);
  }
  for (const item of result['notMaterialized'] ?? []) {
    lines.push(`warning: "${item.filename}" is not materialized (${item.reason})`);
  }
  return lines.join('\n');
}

/**
 * @param {string[]} argv
 * @param {{ stdout: (text: string) => void, stderr: (text: string) => void, cwd: string }} io
 * @returns {Promise<number>}
 */
export async function main (argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      args: argv,
      options: {
        'adopt': { type: 'boolean' },
        'all': { type: 'boolean' },
        'allow-read': { multiple: true, type: 'string' },
        'dry-run': { type: 'boolean' },
        'family': { multiple: true, type: 'string' },
        'from': { type: 'string' },
        'help': { 'short': 'h', type: 'boolean' },
        'json': { type: 'boolean' },
        'prune': { type: 'boolean' },
        'root': { type: 'string' },
      },
      strict: true,
    });
  } catch (err) {
    io.stderr(`${err instanceof Error ? err.message : String(err)}\n\n${USAGE}`);
    return EXIT.ERROR;
  }
  const { positionals, values } = parsed;
  const [command, ...rest] = positionals;
  if (values.help || !command) {
    (values.help ? io.stdout : io.stderr)(USAGE);
    return values.help ? EXIT.OK : EXIT.ERROR;
  }

  const root = values.root ?? io.cwd;
  const allowRead = values['allow-read'] ?? [];
  const planOptions = {
    adopt: values.adopt ?? false,
    allowRead,
    prune: values.prune ?? false,
    root,
    ...values.family ? { families: values.family } : {},
  };

  try {
    /** @type {{ exitCode: number, result: Record<string, any> }} */
    let outcome;
    switch (command) {
      case 'resolve':
        outcome = await resolveCommand({ allowRead, root });
        break;
      case 'explain': {
        const [filename] = rest;
        if (!filename) {
          io.stderr('explain requires a filename');
          return EXIT.ERROR;
        }
        outcome = await explainCommand({ allowRead, filename, root, ...values.from ? { from: values.from } : {} });
        break;
      }
      case 'plan':
        outcome = await planCommand(planOptions);
        break;
      case 'sync':
        outcome = await syncCommand({ ...planOptions, dryRun: values['dry-run'] ?? false });
        break;
      case 'check':
        outcome = await checkCommand({ allowRead, root, ...values.family ? { families: values.family } : {} });
        break;
      case 'clean':
        outcome = await cleanCommand({ all: values.all ?? false, outputs: rest, root });
        break;
      default:
        io.stderr(`Unknown command "${command}"\n\n${USAGE}`);
        return EXIT.ERROR;
    }
    io.stdout(values.json ? json(outcome.result) : human(command, outcome.result));
    return outcome.exitCode;
  } catch (err) {
    if (isConfigSrcError(err)) {
      if (values.json) {
        io.stdout(json({ error: err.toJSON(), status: 'error' }));
      }
      io.stderr(`configsrc: ${err.code}: ${err.message}${err.path ? `\n  at ${err.path}` : ''}${err.chain.length ? `\n  via ${err.chain.join(' -> ')}` : ''}${err.remediation ? `\n  hint: ${err.remediation}` : ''}`);
      return EXIT.ERROR;
    }
    throw err;
  }
}
