/**
 * Stable, machine-readable error codes. Provisional (handover §5), but fixtures
 * depend on them, so changes need an ADR and a fixture update.
 */
export const ERROR_CODES = /** @type {const} */ ([
  'PARSE_ERROR',
  'UNSUPPORTED_VERSION',
  'UNSUPPORTED_FEATURE',
  'INVALID_PATH',
  'ACCESS_DENIED',
  'MISSING_REFERENCE',
  'UNKNOWN_SET',
  'INVALID_SELECTION',
  'SET_CONSTRAINT',
  'CYCLE',
  'LIMIT_EXCEEDED',
  'CONFIG_CONFLICT',
  'UNSUPPORTED_COMPOSITION',
  'INVALID_STATE',
  'UNMANAGED_OUTPUT',
  'DIRTY_OUTPUT',
  'STALE_PLAN',
  'RECOVERY_REQUIRED',
  'IO_ERROR',
]);

/** @typedef {typeof ERROR_CODES[number]} ConfigSrcErrorCode */

/**
 * @typedef ConfigSrcErrorDetails
 * @property {string} [path] Absolute logical path the error concerns
 * @property {string[]} [chain] Logical manifest paths, outermost first
 * @property {string} [remediation]
 * @property {unknown} [cause]
 */

export class ConfigSrcError extends Error {
  /**
   * @param {ConfigSrcErrorCode} code
   * @param {string} message
   * @param {ConfigSrcErrorDetails} [details]
   */
  constructor (code, message, details = {}) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.name = 'ConfigSrcError';
    /** @type {ConfigSrcErrorCode} */
    this.code = code;
    /** @type {string|undefined} */
    this.path = details.path;
    /** @type {string[]} */
    this.chain = details.chain ?? [];
    /** @type {string|undefined} */
    this.remediation = details.remediation;
  }

  toJSON () {
    return {
      code: this.code,
      message: this.message,
      ...this.path === undefined ? {} : { path: this.path },
      ...this.chain.length ? { chain: this.chain } : {},
      ...this.remediation === undefined ? {} : { remediation: this.remediation },
    };
  }
}

/**
 * @param {unknown} err
 * @returns {err is ConfigSrcError}
 */
export function isConfigSrcError (err) {
  return err instanceof ConfigSrcError;
}

/**
 * Wraps an unexpected filesystem error. Never used to hide a typed error.
 *
 * @param {unknown} err
 * @param {string} path
 * @param {string} action
 * @returns {ConfigSrcError}
 */
export function ioError (err, path, action) {
  if (isConfigSrcError(err)) return err;
  const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : 'UNKNOWN';
  return new ConfigSrcError('IO_ERROR', `Failed to ${action} (${code})`, { cause: err, path });
}
