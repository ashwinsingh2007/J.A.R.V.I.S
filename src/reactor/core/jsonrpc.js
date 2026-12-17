// JSON-RPC 2.0 over newline-delimited JSON on a pair of streams (a child process's stdin/stdout).
// ACP, the Codex app-server and MCP's stdio transport all use this shape. Requests from the other side are
// answered by onRequest handlers; unknown methods get a "method not found" error rather than silence, so the
// other side never waits forever.

const { EventEmitter } = require('events');

class JsonRpcPeer extends EventEmitter {
  /**
   * @param {import('stream').Readable} input   what the other side writes
   * @param {import('stream').Writable} output  where we write
   * @param {{ field?: boolean, timeoutMs?: number, label?: string }} opts
   *   field: include "jsonrpc":"2.0" (Codex's app-server leaves it out; both forms are accepted on read)
   */
  constructor(input, output, opts = {}) {
    super();
    this.output = output;
    this.field = opts.field !== false;
    this.timeoutMs = opts.timeoutMs || 0;
    this.label = opts.label || 'peer';
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.closed = false;
    let buf = '';
    input.setEncoding?.('utf8');
    input.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) this.receive(line);
      }
    });
    input.on('end', () => this.close(new Error(`${this.label} closed its output`)));
    input.on('error', (e) => this.close(e));
  }

  /** Answer requests of this method from the other side. fn(params) may return a value or a promise. */
  onRequest(method, fn) { this.handlers.set(method, fn); return this; }

  request(method, params, { timeoutMs } = {}) {
    if (this.closed) return Promise.reject(new Error(`${this.label} is closed`));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const ms = timeoutMs ?? this.timeoutMs;
      const timer = ms ? setTimeout(() => { this.pending.delete(id); reject(new Error(`${this.label}: ${method} timed out after ${ms} ms`)); }, ms) : null;
      this.pending.set(id, { resolve, reject, timer, method });
      this.write({ id, method, params });
    });
  }

  notify(method, params) { if (!this.closed) this.write({ method, params }); }

  write(msg) {
    const out = this.field ? { jsonrpc: '2.0', ...msg } : msg;
    try { this.output.write(JSON.stringify(out) + '\n'); } catch (e) { this.close(e); }
  }

  receive(line) {
    let msg;
    try { msg = JSON.parse(line); } catch { this.emit('noise', line); return; }
    if (msg.method && msg.id !== undefined && msg.id !== null) return this.answer(msg);
    if (msg.method) { this.emit('notification', msg.method, msg.params || {}); return; }
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    if (p.timer) clearTimeout(p.timer);
    if (msg.error) {
      const err = new Error(msg.error.message || `${p.method} failed`);
      err.code = msg.error.code; err.data = msg.error.data;
      p.reject(err);
    } else p.resolve(msg.result);
  }

  async answer(msg) {
    const fn = this.handlers.get(msg.method);
    if (!fn) { this.write({ id: msg.id, error: { code: -32601, message: `method not supported: ${msg.method}` } }); return; }
    try { this.write({ id: msg.id, result: (await fn(msg.params || {}, msg)) ?? null }); }
    catch (e) { this.write({ id: msg.id, error: { code: e.code || -32000, message: e.message || String(e) } }); }
  }

  close(err) {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.pending.values()) { if (p.timer) clearTimeout(p.timer); p.reject(err || new Error(`${this.label} closed`)); }
    this.pending.clear();
    this.emit('close', err);
  }
}

module.exports = { JsonRpcPeer };
