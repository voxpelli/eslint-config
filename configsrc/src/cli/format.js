// Human-readable rendering of command results. --json prints the result object as is.

/**
 * @param {unknown} value
 * @returns {string}
 */
export const json = (value) => JSON.stringify(value, undefined, 2);

/**
 * @param {string} command
 * @param {Record<string, any>} result
 * @returns {string}
 */
export function human (command, result) {
  /** @type {string[]} */
  const lines = [];
  /** @type {any[]} */
  const outputs = result['outputs'] ?? [];
  /** @type {any[]} */
  const findings = result['findings'] ?? [];
  /** @type {any[]} */
  const notMaterialized = result['notMaterialized'] ?? [];
  switch (command) {
    case 'plan':
    case 'sync':
      for (const output of outputs) {
        lines.push(`${String(output.action).padEnd(15)} ${output.output}${output.source ? ` <- ${output.source}` : ''}${output.reason ? `  (${output.reason})` : ''}`);
      }
      if (outputs.length === 0) lines.push('nothing to materialize');
      if (result['status']) lines.push(`status: ${result['status']}`);
      break;
    case 'check':
      for (const finding of findings) lines.push(`${finding.code.padEnd(18)} ${finding.output}: ${finding.action}${finding.reason ? ` (${finding.reason})` : ''}`);
      lines.push(`status: ${result['status']}`);
      break;
    case 'clean':
      for (const output of outputs) lines.push(`${output.action.padEnd(10)} ${output.output}${output.reason ? `  (${output.reason})` : ''}`);
      break;
    default:
      return json(result);
  }
  for (const item of notMaterialized) {
    lines.push(`warning: "${item.filename}" is not materialized (${item.reason})`);
  }
  return lines.join('\n');
}
