import { peowlyCommands } from 'peowly-commands';

import { cliCommands } from './commands.js';

/**
 * @param {string[]} args
 * @returns {Promise<void>}
 */
export async function cli (args) {
  await peowlyCommands(cliCommands, { args, importMeta: import.meta, name: 'configsrc' });
}
