import { generatedHeader, relativePosixPath, singleSourceArtifact } from './shared.js';

/**
 * @import { Adapter } from './index.js'
 */

/** dprint's own config candidates in the project directory (dprint 0.67.1). */
export const DPRINT_CANDIDATES = Object.freeze(['dprint.json', 'dprint.jsonc', '.dprint.json', '.dprint.jsonc']);

const EXTENSIONS = new Set(['.json', '.jsonc']);

/**
 * A `dprint.json` whose only setting is `extends`. Verified with dprint 0.67.1: plugin paths
 * in the extended file resolve relative to that file, and its `excludes` are inherited, but
 * its `includes` are not: which files to format stays the project's choice. See ADR-0011.
 *
 * @type {Adapter}
 */
export const dprintAdapter = {
  aliases: DPRINT_CANDIDATES,
  claims: DPRINT_CANDIDATES,
  family: 'dprint',
  id: 'dprint',
  output: 'dprint.json',
  render ({ filePlan, outputDirectory }) {
    const artifact = singleSourceArtifact(filePlan, 'dprint', EXTENSIONS);
    return [
      ...generatedHeader('dprint').map(line => `// ${line}`),
      '{',
      `  "extends": ${JSON.stringify(relativePosixPath(outputDirectory, artifact))}`,
      '}',
      '',
    ].join('\n');
  },
  version: '0.1.0',
};
