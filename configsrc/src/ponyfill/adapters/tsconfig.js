import { generatedHeader, relativePosixPath, singleSourceArtifact } from './shared.js';

/**
 * @import { Adapter } from './index.js'
 */

const EXTENSIONS = new Set(['.json']);

/**
 * A `tsconfig.json` whose only setting is `extends`. TypeScript resolves `include`, `files`
 * and path options in an extended config relative to that config, unless it uses
 * `${configDir}` (TypeScript 5.5+), so a policy that should check the project's files must
 * use `${configDir}`. See ADR-0011.
 *
 * @type {Adapter}
 */
export const tsconfigAdapter = {
  aliases: ['tsconfig.json'],
  claims: ['tsconfig.json'],
  family: 'tsconfig',
  id: 'tsconfig',
  output: 'tsconfig.json',
  render ({ filePlan, outputDirectory }) {
    const artifact = singleSourceArtifact(filePlan, 'tsconfig', EXTENSIONS);
    return [
      ...generatedHeader('tsconfig').map(line => `// ${line}`),
      '{',
      `  "extends": ${JSON.stringify(relativePosixPath(outputDirectory, artifact))}`,
      '}',
      '',
    ].join('\n');
  },
  version: '0.1.0',
};
