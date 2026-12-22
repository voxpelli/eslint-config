import { spawn } from 'node:child_process';

/**
 * Minimal headless LSP client over stdio (JSON-RPC 2.0 with Content-Length framing).
 * Test-only; ConfigSrc defines no LSP protocol of its own.
 */
export class LspClient {
  /**
   * @param {string} command
   * @param {string[]} args
   * @param {{ cwd: string, onRequest: (method: string, params: any) => unknown }} options
   */
  constructor (command, args, { cwd, onRequest }) {
    this.process = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    this.nextId = 1;
    /** @type {Map<number, { resolve: (value: any) => void, reject: (err: Error) => void }>} */
    this.pending = new Map();
    /** @type {{ method: string, params: any }[]} */
    this.notifications = [];
    /** @type {Set<() => void>} */
    this.listeners = new Set();
    this.onRequest = onRequest;
    this.buffer = Buffer.alloc(0);
    this.stderr = '';
    this.process.stderr.on('data', (chunk) => { this.stderr += chunk; });
    this.process.stdout.on('data', (chunk) => this.#receive(chunk));
  }

  /** @param {Buffer} chunk */
  #receive (chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const headerEnd = this.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;
      const header = this.buffer.subarray(0, headerEnd).toString('ascii');
      const length = Number(/Content-Length: (\d+)/i.exec(header)?.[1]);
      if (this.buffer.length < headerEnd + 4 + length) return;
      const body = this.buffer.subarray(headerEnd + 4, headerEnd + 4 + length).toString('utf8');
      this.buffer = this.buffer.subarray(headerEnd + 4 + length);
      this.#dispatch(JSON.parse(body));
    }
  }

  /** @param {any} message */
  #dispatch (message) {
    if (message.id !== undefined && message.method) {
      this.#respond(message);
    } else if (message.id !== undefined) {
      const pending = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) pending?.reject(new Error(message.error.message));
      else pending?.resolve(message.result);
    } else {
      this.notifications.push({ method: message.method, params: message.params });
      for (const listener of this.listeners) listener();
    }
  }

  /** @param {any} message */
  async #respond (message) {
    try {
      const result = await this.onRequest(message.method, message.params);
      this.#send({ id: message.id, jsonrpc: '2.0', result: result ?? null });
    } catch (err) {
      this.#send({ error: { code: -32_603, message: String(err) }, id: message.id, jsonrpc: '2.0' });
    }
  }

  /** @param {object} message */
  #send (message) {
    const body = Buffer.from(JSON.stringify(message), 'utf8');
    this.process.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    this.process.stdin.write(body);
  }

  /**
   * @param {string} method
   * @param {unknown} params
   * @returns {Promise<any>}
   */
  request (method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { reject, resolve });
      this.#send({ id, jsonrpc: '2.0', method, params });
    });
  }

  /**
   * @param {string} method
   * @param {unknown} params
   */
  notify (method, params) {
    this.#send({ jsonrpc: '2.0', method, params });
  }

  /**
   * Waits for a notification matching `predicate`. Diagnostics are asynchronous:
   * an empty result is never treated as complete without a matching publication.
   *
   * @param {(notification: { method: string, params: any }) => boolean} predicate
   * @param {number} timeoutMs
   * @returns {Promise<{ method: string, params: any }>}
   */
  waitFor (predicate, timeoutMs) {
    return new Promise((resolve, reject) => {
      const check = () => {
        const found = this.notifications.find(item => predicate(item));
        if (!found) {
          return;
        }

        clearTimeout(timer);
        this.listeners.delete(check);
        resolve(found);
      };
      const timer = setTimeout(() => {
        this.listeners.delete(check);
        reject(new Error(`Timed out after ${timeoutMs}ms; stderr: ${this.stderr.slice(-2000)}`));
      }, timeoutMs);
      this.listeners.add(check);
      check();
    });
  }

  async shutdown () {
    try {
      await Promise.race([this.request('shutdown', null), new Promise(resolve => setTimeout(resolve, 2000))]);
      this.notify('exit', null);
    } finally {
      setTimeout(() => this.process.kill(), 500).unref();
    }
  }
}
