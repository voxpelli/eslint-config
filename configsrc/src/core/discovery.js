import { lstat, stat } from 'node:fs/promises';
import path from 'node:path';

import { ConfigSrcError, ioError } from './errors.js';
import { expandManifest } from './expand.js';
import { isWithin, validateFilenameKey } from './paths.js';

/**
 * @import { AccessPolicy } from './paths.js'
 * @import { ExpandedPlan, FilePlan, Limits } from './expand.js'
 */

export const MANIFEST_FILENAME = '.config-src';

/**
 * @typedef LookupStep
 * @property {string} directory
 * @property {string[]} physical Native candidates physically present, in candidate order
 * @property {'not-consulted'|'absent'|'no-mapping'|'mapped'} configSrc
 * @property {boolean} root Whether a consulted manifest declared `root = true`
 */

/**
 * @typedef {{ status: 'absent', trace: LookupStep[] }
 *  | { status: 'native', path: string, directory: string, trace: LookupStep[] }
 *  | { status: 'resolved', filename: string, directory: string, declaredIn: string, plan: FilePlan, expanded: ExpandedPlan, managedOutputs: string[], trace: LookupStep[] }
 * } LookupResult
 */

/**
 * @typedef ResolveConfigSourceOptions
 * @property {string} directory Absolute native lookup start directory
 * @property {string} boundary Absolute, inclusive, native search boundary
 * @property {string} filename The conventional filename the tool asks for
 * @property {string[]} [candidates] The native family's candidate filenames in native order; omitted or empty means [filename]
 * @property {AccessPolicy} accessPolicy
 * @property {(absolutePath: string) => boolean|Promise<boolean>} [isManagedOutput] Identifies verified managed stubs (ponyfill)
 * @property {Partial<Limits>} [limits]
 */

/**
 * @param {string} file
 * @returns {Promise<boolean>}
 */
async function exists (file) {
  try {
    await lstat(file);
    return true;
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? err.code : undefined;
    if (code === 'ENOENT' || code === 'ENOTDIR') return false;
    throw ioError(err, file, 'inspect candidate');
  }
}

/**
 * Discovers the configuration for `filename` the way a ConfigSrc-aware native tool would:
 * walk upwards from `directory` to `boundary` (inclusive); at each directory consult the
 * physical native candidates and `.config-src`; the nearest applicable candidate wins.
 *
 * Read-only. Absent and error are distinct outcomes; errors are thrown as ConfigSrcError.
 *
 * @param {ResolveConfigSourceOptions} options
 * @returns {Promise<LookupResult>}
 */
export async function resolveConfigSource (options) {
  const { accessPolicy, boundary, directory, filename, isManagedOutput, limits } = options;
  // An empty list means the filename alone, as an omitted one does (as in Go and Rust).
  const candidates = options.candidates?.length ? options.candidates : [filename];

  validateFilenameKey(filename);
  for (const candidate of candidates) validateFilenameKey(candidate);
  if (!candidates.includes(filename)) {
    throw new ConfigSrcError('INVALID_PATH', `Requested filename "${filename}" is not one of the native candidates`);
  }
  if (!path.isAbsolute(directory) || !path.isAbsolute(boundary)) {
    throw new ConfigSrcError('INVALID_PATH', 'directory and boundary must be absolute');
  }
  const start = path.resolve(directory);
  const stop = path.resolve(boundary);
  if (!isWithin(stop, start)) {
    throw new ConfigSrcError('INVALID_PATH', 'The lookup directory must be inside the boundary', { path: start });
  }

  /** @type {LookupStep[]} */
  const trace = [];
  let consultConfigSrc = true;

  for (let current = start; ; current = path.dirname(current)) {
    /** @type {string[]} */
    const physical = [];
    for (const candidate of candidates) {
      if (await exists(path.join(current, candidate))) physical.push(candidate);
    }

    /** @type {LookupStep} */
    const step = { configSrc: 'not-consulted', directory: current, physical, root: false };
    trace.push(step);

    if (consultConfigSrc) {
      const manifestPath = path.join(current, MANIFEST_FILENAME);
      let manifestExists = false;
      try {
        manifestExists = (await stat(manifestPath)).isFile();
      } catch (err) {
        const code = err && typeof err === 'object' && 'code' in err ? err.code : undefined;
        if (code !== 'ENOENT' && code !== 'ENOTDIR') throw ioError(err, manifestPath, 'inspect manifest');
      }

      if (manifestExists) {
        // A malformed or broken encountered manifest fails the lookup; it never falls back.
        const expanded = await expandManifest({ accessPolicy, manifestPath, ...(limits && { limits }) });
        step.root = expanded.root;
        const delegated = candidates.filter(candidate => expanded.files[candidate]);

        if (delegated.length > 1) {
          throw new ConfigSrcError('CONFIG_CONFLICT', `.config-src maps several aliases of the same native family: ${delegated.join(', ')}`, { path: manifestPath });
        }

        const [delegatedName] = delegated;
        const delegatedPlan = delegatedName ? expanded.files[delegatedName] : undefined;

        if (delegatedName && delegatedPlan) {
          step.configSrc = 'mapped';
          /** @type {string[]} */
          const managedOutputs = [];
          /** @type {string[]} */
          const unmanaged = [];
          for (const name of physical) {
            const absolute = path.join(current, name);
            if (isManagedOutput && await isManagedOutput(absolute)) {
              managedOutputs.push(absolute);
            } else {
              unmanaged.push(name);
            }
          }
          if (unmanaged.length) {
            throw new ConfigSrcError('CONFIG_CONFLICT', `Physical ${unmanaged.join(', ')} and a .config-src mapping for "${delegatedName}" are in the same directory`, {
              path: path.join(current, unmanaged[0] ?? ''),
              remediation: 'Remove one of them, or adopt the physical file as a managed stub explicitly.',
            });
          }
          return {
            declaredIn: manifestPath,
            directory: current,
            expanded,
            filename: delegatedName,
            managedOutputs,
            plan: delegatedPlan,
            status: 'resolved',
            trace,
          };
        }

        step.configSrc = 'no-mapping';
        if (expanded.root) consultConfigSrc = false;
      } else {
        step.configSrc = 'absent';
      }
    }

    const [nativeName] = physical;
    if (nativeName) {
      return { directory: current, path: path.join(current, nativeName), status: 'native', trace };
    }

    if (current === stop || path.dirname(current) === current) break;
  }

  return { status: 'absent', trace };
}
