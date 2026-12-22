import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';

import { ConfigSrcError } from '../../core/errors.js';
import { generatedHeader, relativePosixPath, singleSourceArtifact } from './shared.js';

/**
 * @import { Adapter } from './index.js'
 */

const EXTENSIONS = new Set(['.yaml', '.yml']);
const DIRECTORY_LISTS = new Set(['ruleDirs', 'utilDirs']);
/** Keys that only matter where the policy is developed: dropped from the project's copy. */
const DROPPED = new Set(['testConfigs']);

/**
 * ast-grep's project config has no `extends`, so this adapter is the first that reads the
 * artifact: it copies `ruleDirs` and `utilDirs`, rebased to point at the policy's
 * directories, and fails closed on any other key it does not understand. The output depends
 * on the artifact's content; the plan re-renders it, so a policy change shows as drift.
 * See ADR-0011.
 *
 * @type {Adapter}
 */
export const astGrepAdapter = {
  aliases: ['sgconfig.yml', 'sgconfig.yaml'],
  claims: ['sgconfig.yml', 'sgconfig.yaml'],
  family: 'ast-grep',
  id: 'ast-grep',
  output: 'sgconfig.yml',
  async render ({ filePlan, outputDirectory }) {
    const artifact = singleSourceArtifact(filePlan, 'ast-grep', EXTENSIONS);
    let document;
    try {
      document = parseYaml(await readFile(artifact, 'utf8'), { maxAliasCount: 0, uniqueKeys: true });
    } catch (err) {
      throw new ConfigSrcError('UNSUPPORTED_COMPOSITION', `Could not read the ast-grep project config: ${err instanceof Error ? err.message : String(err)}`, { path: artifact });
    }
    if (!document || typeof document !== 'object' || Array.isArray(document)) {
      throw new ConfigSrcError('UNSUPPORTED_COMPOSITION', 'The ast-grep project config must be a mapping', { path: artifact });
    }
    const unknown = Object.keys(document).filter(key => !DIRECTORY_LISTS.has(key) && !DROPPED.has(key));
    if (unknown.length) {
      throw new ConfigSrcError('UNSUPPORTED_COMPOSITION', `ast-grep project config keys not supported by this adapter version: ${unknown.join(', ')}`, { path: artifact });
    }
    const lines = generatedHeader('ast-grep').map(line => `# ${line}`);
    for (const key of DIRECTORY_LISTS) {
      const list = /** @type {Record<string, unknown>} */ (document)[key];
      if (list === undefined) continue;
      if (!Array.isArray(list) || list.some(item => typeof item !== 'string' || item === '' || path.isAbsolute(item))) {
        throw new ConfigSrcError('UNSUPPORTED_COMPOSITION', `"${key}" must be a list of relative directory paths`, { path: artifact });
      }
      lines.push(`${key}:`);
      for (const item of /** @type {string[]} */ (list)) {
        lines.push(`  - ${JSON.stringify(relativePosixPath(outputDirectory, path.resolve(path.dirname(artifact), item)))}`);
      }
    }
    if (!lines.includes('ruleDirs:')) {
      throw new ConfigSrcError('UNSUPPORTED_COMPOSITION', 'The ast-grep project config has no ruleDirs', { path: artifact });
    }
    return `${lines.join('\n')}\n`;
  },
  version: '0.1.0',
};
