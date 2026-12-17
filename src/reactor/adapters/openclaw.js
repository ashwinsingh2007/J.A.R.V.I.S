// OpenClaw, attached to a running OpenClaw gateway over its WebSocket protocol (version 4).
// Checked against openclaw 2026.12.14's docs and schemas (M0): a connect.challenge event, a `connect` request
// with role "operator" and a token, then the `agent` RPC (message, sessionKey, idempotencyKey), `agent` events
// with stream assistant | tool | lifecycle, and sessions.abort to stop. OpenClaw's own model, channels, skills
// and approvals stay in charge; Reactor watches and relays.

const crypto = require('crypto');
const { BaseSession, AdapterError } = require('../core/contract');
const { ev } = require('../core/events');

const DEFAULT_URL = 'ws://127.0.0.1:18789';
const PROTOCOL = 4;

class GatewayClient {
  constructor(url, token, { timeoutMs = 30000 } = {}) {
    this.url = url; this.token = token; this.timeoutMs = timeoutMs;
    this.pending = new Map(); this.listeners = new Set();
  }

  connect() {
    if (typeof WebSocket !== 'function') return Promise.reject(new AdapterError('this Node.js has no WebSocket; Node 22 or later is needed'));
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      const fail = (m) => { try { ws.close(); } catch {} reject(new AdapterError(m, { code: 'unreachable', retryable: true })); };
      const timer = setTimeout(() => fail(`OpenClaw didn't finish connecting at ${this.url} within ${this.timeoutMs / 1000} s`), this.timeoutMs);
      let sent = false;
      const sendConnect = () => {
        if (sent) return; sent = true;
        this.request('connect', {
          minProtocol: PROTOCOL, maxProtocol: PROTOCOL,
          client: { id: 'jarvis-reactor', version: '0.1.0', platform: process.platform, mode: 'operator' },
          role: 'operator', scopes: ['operator.read', 'operator.write'], caps: [], commands: [], permissions: {},
          auth: this.token ? { token: this.token } : {}, userAgent: 'jarvis-reactor/0.1.0',
        }).then((hello) => { clearTimeout(timer); this.hello = hello; resolve(this); }, (e) => { clearTimeout(timer); fail(`OpenClaw refused the connection: ${e.message}`); });
      };
      ws.addEventListener('open', () => setTimeout(sendConnect, 300));   // after a challenge, or anyway
      ws.addEventListener('error', () => { clearTimeout(timer); fail(`OpenClaw isn't answering at ${this.url}. Start it with "openclaw gateway".`); });
      ws.addEventListener('close', () => { this.closed = true; for (const p of this.pending.values()) p.reject(new Error('OpenClaw closed the connection')); this.pending.clear(); for (const fn of this.listeners) fn({ event: '__closed' }); });
      ws.addEventListener('message', (m) => {
        let f; try { f = JSON.parse(typeof m.data === 'string' ? m.data : Buffer.from(m.data).toString()); } catch { return; }
        if (f.type === 'event' && f.event === 'connect.challenge') return sendConnect();
        if (f.type === 'res') {
          const p = this.pending.get(f.id); if (!p) return;
          this.pending.delete(f.id);
          f.ok ? p.resolve(f.payload) : p.reject(new Error((f.error && (f.error.message || f.error.code)) || 'request failed'));
        } else if (f.type === 'event') for (const fn of this.listeners) fn(f);
      });
    });
  }

  /** A request with a deadline: a gateway that went away fails the request instead of hanging it. */
  request(method, params, timeoutMs = this.timeoutMs) {
    if (this.closed || !this.ws || this.ws.readyState > 1) return Promise.reject(new Error('OpenClaw closed the connection'));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`OpenClaw didn't answer ${method} within ${timeoutMs / 1000} s`)); }, timeoutMs);
      this.pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      this.ws.send(JSON.stringify({ type: 'req', id, method, params }));
    });
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  close() { try { this.ws.close(); } catch {} }
}

class OpenClawSession extends BaseSession {
  constructor(options, client) {
    super('openclaw', options);
    this.client = client;
    client.on((f) => { if (f.event === '__closed') this.closed = true; });
    this.sessionKey = (options.settings && options.settings.sessionKey) || `jarvis:${crypto.randomUUID()}`;
  }

  async run(turn, out) {
    out.push(ev('session.started', { harness: 'openclaw', model: this.options.model || '', sessionId: this.sessionKey }));
    let text = '';
    const tools = new Map();
    let finish;
    const ended = new Promise((r) => { finish = r; });
    const off = this.client.on((f) => {
      if (f.event === '__closed') return finish({ error: 'OpenClaw closed the connection' });
      if (f.event !== 'agent' || !f.payload || f.payload.runId !== this.runId) return;
      const { stream, data = {} } = f.payload;
      if (stream === 'assistant') {
        if (data.replace) { text = data.text || ''; }
        else if (typeof data.delta === 'string' && data.delta) { text += data.delta; out.push(ev('text.delta', { text: data.delta })); }
        else if (typeof data.text === 'string' && data.text.length > text.length) { const add = data.text.slice(text.length); text = data.text; out.push(ev('text.delta', { text: add })); }
      } else if (stream === 'tool') {
        const id = data.toolCallId || data.id || `${data.name}-${tools.size}`;
        const phase = data.phase || data.status;
        if ((phase === 'start' || phase === 'running') && !tools.has(id)) { tools.set(id, true); out.push(ev('tool.started', { id, name: data.name || 'tool', title: data.title || data.name || 'Tool', kind: 'other', input: data.args ?? null })); }
        else if ((phase === 'result' || phase === 'end' || phase === 'error' || phase === 'completed') && tools.has(id)) { tools.delete(id); out.push(ev('tool.finished', { id, ok: phase !== 'error' && !data.isError, output: String(data.result || '').slice(0, 2000) })); }
      } else if (stream === 'usage') out.push(ev('usage', { inputTokens: data.input || data.inputTokens || 0, outputTokens: data.output || data.outputTokens || 0, cost: data.cost ?? null }));
      else if (stream === 'lifecycle') {
        if (data.phase === 'end') finish({});
        else if (data.phase === 'error') finish({ error: data.error || data.errorMessage || 'the run failed', aborted: /abort|cancel/i.test(String(data.error || data.reason || '')) });
      }
    });
    try {
      const params = { message: turn.text || '', sessionKey: this.sessionKey, idempotencyKey: crypto.randomUUID() };
      if (this.options.settings && this.options.settings.agentId) params.agentId = this.options.settings.agentId;
      if (this.options.model) params.model = this.options.model;
      if (this.options.systemPrompt) params.extraSystemPrompt = this.options.systemPrompt;
      const ack = await this.client.request('agent', params);
      this.runId = ack && ack.runId;
      if (!this.runId) throw new AdapterError('OpenClaw accepted the message but gave no run id');
      if (this.cancelled) this.onCancel();
      const end = await ended;
      for (const id of tools.keys()) out.push(ev('tool.finished', { id, ok: false, output: '' }));
      if (end.error && !this.cancelled && !end.aborted) out.push(ev('error', { message: `OpenClaw: ${end.error}`, fatal: true }));
      out.push(ev('text.done', { text }));
      out.push(ev('turn.done', { stopReason: this.cancelled || end.aborted ? 'cancelled' : end.error ? 'error' : 'end_turn', text }));
    } finally { off(); this.runId = null; }
  }

  onCancel() { if (this.runId) this.client.request('sessions.abort', { key: this.sessionKey, runId: this.runId }).catch(() => {}); }
  async onClose() { this.client.close(); }
}

const openclaw = {
  id: 'openclaw', label: 'OpenClaw', access: ['attach'], modes: ['native'], defaultUrl: DEFAULT_URL,
  async detect(opts = {}) {
    const url = opts.attach || DEFAULT_URL;
    try {
      const c = new GatewayClient(url, opts.token || process.env.OPENCLAW_GATEWAY_TOKEN || '', { timeoutMs: 2500 });
      await c.connect(); c.close();
      return { installed: true, signedIn: true, running: true, version: '', detail: `running at ${url}` };
    } catch (e) { return { installed: false, signedIn: null, running: false, version: '', detail: e.message }; }
  },
  capabilities: () => ({ approvals: false, mcp: false, systemPrompt: true, subagents: true, attach: true, cancel: true, protocol: 'openclaw-gateway-v4' }),
  async start(options) {
    const s = options.settings || {};
    const token = s.token || (s.tokenEnv && process.env[s.tokenEnv]) || process.env.OPENCLAW_GATEWAY_TOKEN || '';
    const client = await new GatewayClient(s.attach || DEFAULT_URL, token).connect();
    return new OpenClawSession(options, client);
  },
};

module.exports = { openclaw, GatewayClient, DEFAULT_URL };
