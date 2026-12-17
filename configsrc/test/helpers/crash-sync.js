// Test-only: runs a sync that terminates the process at a given transition, without
// running any finally blocks (process.exit), to simulate a crash. Usage:
//   node crash-sync.js <root> <afterStage|afterJournal|afterOperation|afterState> [command]
import { cleanCommand, syncCommand } from '../../src/ponyfill/commands.js';

const [root, stage, command = 'sync'] = process.argv.slice(2);
if (!root || !stage) throw new Error('usage: crash-sync.js <root> <stage> [sync|clean]');

const STAGES = /** @type {const} */ (['afterStage', 'afterJournal', 'afterOperation', 'afterState']);
const crashAt = STAGES.find(name => name === stage);
if (!crashAt) throw new Error(`unknown stage: ${stage}`);

/** @type {import('../../src/ponyfill/transaction.js').TransactionHooks} */
const hooks = { [crashAt]: () => process.exit(99) };

await (command === 'clean' ? cleanCommand({ all: true, hooks, root }) : syncCommand({ hooks, prune: true, root }));
process.exit(0);
