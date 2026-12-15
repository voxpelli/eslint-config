// Errors the CLI reports without a stack trace (after node-cli-template's lib/utils/errors.js).

/** Wrong or missing input on the command line: exit 2, like any other usage error. */
export class InputError extends Error {
  /** @override */
  name = 'InputError';

  /**
   * @param {string} message
   * @param {string} [body] more detail, shown below the message
   */
  constructor (message, body) {
    super(message);
    /** @type {string|undefined} */
    this.body = body;
  }
}
