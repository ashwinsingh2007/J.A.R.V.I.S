// A small MCP client for local servers over stdio: start the server, list its tools, call them.
// Used by the built-in loop so connectors work there too. Remote (HTTP) servers are left to the harnesses
// that support them.

const { JsonRpcPeer } = require('../core/jsonrpc');
const proc = require('../core/proc');

const PROTOCOL = '2025-06-18';

class McpClient {
  constructor(spec) { this.spec = spec; this.name = spec.name; this.tools = []; }

  async start({ timeoutMs = 30000 } = {}) {
    const bin = proc.which(this.spec.command);
    if (!bin) throw new Error(`connector ${this.name}: ${this.spec.command} not found`);
    this.proc = proc.start(bin, this.spec.args || [], { env: proc.childEnv(this.spec.env || {}), cwd: this.spec.cwd });
    this.peer = new JsonRpcPeer(this.proc.child.stdout, this.proc.child.stdin, { label: `connector ${this.name}`, timeoutMs });
    this.peer.onRequest('ping', async () => ({}));
    this.peer.onRequest('roots/list', async () => ({ roots: [] }));
    try {
      const init = await this.peer.request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'jarvis-reactor', version: '0.1.0' } });
      this.serverInfo = init.serverInfo || {};
      this.peer.notify('notifications/initialized', {});
      const list = await this.peer.request('tools/list', {});
      this.tools = list.tools || [];
    } catch (e) {
      this.close();
      throw new Error(`connector ${this.name} didn't start: ${e.message}${this.proc.stderrTail() ? ` (${this.proc.stderrTail().slice(-200)})` : ''}`);
    }
    return this;
  }

  /** Calls a tool; resolves { ok, text }. Tool errors come back as ok:false rather than throwing. */
  async call(tool, args, { signal } = {}) {
    const p = this.peer.request('tools/call', { name: tool, arguments: args || {} }, { timeoutMs: 300000 });
    let onAbort;
    const r = await (signal ? Promise.race([p, new Promise((_, rej) => { onAbort = () => rej(new Error('cancelled')); signal.addEventListener('abort', onAbort, { once: true }); })]) : p)
      .finally(() => { if (onAbort) signal.removeEventListener('abort', onAbort); });
    const text = (r.content || []).map((c) => (c.type === 'text' ? c.text : c.type === 'resource' ? c.resource?.text || '' : `[${c.type}]`)).join('\n');
    return { ok: !r.isError, text };
  }

  close() { this.peer?.close(); this.proc?.kill(); }
}

module.exports = { McpClient, PROTOCOL };
