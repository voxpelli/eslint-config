export { MANIFEST_FILENAME, resolveConfigSource } from './discovery.js';
export { ConfigSrcError, ERROR_CODES, isConfigSrcError } from './errors.js';
export { DEFAULT_LIMITS, expandManifest, fold } from './expand.js';
export { decodeManifest, parseManifest } from './parse.js';
export {
  resolveReference, toPortable, validateFilenameKey, validateReference,
} from './paths.js';

/**
 * @typedef {import('./discovery.js').LookupResult} LookupResult
 * @typedef {import('./discovery.js').LookupStep} LookupStep
 * @typedef {import('./discovery.js').ResolveConfigSourceOptions} ResolveConfigSourceOptions
 * @typedef {import('./errors.js').ConfigSrcErrorCode} ConfigSrcErrorCode
 * @typedef {import('./expand.js').ExpandedPlan} ExpandedPlan
 * @typedef {import('./expand.js').FilePlan} FilePlan
 * @typedef {import('./expand.js').InputRecord} InputRecord
 * @typedef {import('./expand.js').Limits} Limits
 * @typedef {import('./expand.js').Operation} Operation
 * @typedef {import('./parse.js').Manifest} Manifest
 * @typedef {import('./paths.js').AccessPolicy} AccessPolicy
 */
