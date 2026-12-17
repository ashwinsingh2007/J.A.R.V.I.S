// Hermes Agent (Nous Research), two ways:
//   attach  a Hermes gateway that is already running, through its OpenAI-compatible API server
//           (default http://127.0.0.1:8642; enable with API_SERVER_ENABLED=true and an API_SERVER_KEY of at
//           least 16 characters in ~/.hermes/.env; it also needs the aiohttp package). Hermes's own model, tools, skills, memory and chat channels are used as they are.
//   spawn   `hermes acp`, through the generic ACP adapter.
// Checked against hermes-agent 0.19.0's gateway/platforms/api_server.py (M0): /health, /v1/chat/completions
// with X-Hermes-Session-Id for continuity, and `event: hermes.tool.progress` SSE events for tool steps.

const { BaseSession, AdapterError } = require('../core/contract');
const { ev } = require('../core/events');
const { createAcpAdapter } = require('./acp');
const { readSse } = require('../kit/sse');
const crypto = require('crypto');

const DEFAULT_URL = 'http://127.0.0.1:8642';

const acp = createAcpAdapter({ id: 'hermes', label: 'Hermes Agent', command: 'hermes', args: ['acp'], access: ['cli', 'api-key', 'local'] });

class HermesAttachSession extends BaseSession {
  constructor(options, url, key) {
    super('hermes', options);
    this.url = url.replace(/\/$/, '');
    this.key = key;
    this.sessionKey = `jarvis-${crypto.randomUUID()}`;
  }

  async run(turn, out) {
    out.push(ev('session.started', { harness: 'hermes', model: this.options.model || 'hermes-agent', sessionId: this.sessionKey }));
    this.abort = new AbortController();
    const headers = { 'content-type': 'application/json', 'X-Hermes-Session-Id': this.sessionKey };
    if (this.key) headers.authorization = `Bearer ${this.key}`;
    const messages = [];
    if (this.options.systemPrompt && !this.sentSystem) { messages.push({ role: 'system', content: this.options.systemPrompt }); this.sentSystem = true; }
    messages.push({ role: 'user', content: turn.text || '' });
    let res;
    try {
      res = await fetch(`${this.url}/v1/chat/completions`, { method: 'POST', headers, body: JSON.stringify({ model: this.options.model || 'hermes-agent', stream: true, messages }), signal: this.abort.signal });
    } catch (e) {
      if (this.cancelled) return;
      throw new AdapterError(`Hermes isn't answering at ${this.url}. Start it with "hermes gateway run" with API_SERVER_ENABLED=true and an API_SERVER_KEY of 16+ characters (Hermes refuses shorter keys). ${e.cause?.code || e.message}`, { code: 'unreachable', retryable: true });
    }
    if (res.status === 401 || res.status === 403) throw new AdapterError('Hermes refused the API key. Set the same key as API_SERVER_KEY in ~/.hermes/.env.', { code: 'auth' });
    if (!res.ok) throw new AdapterError(`Hermes answered ${res.status}: ${(await res.text()).slice(0, 200)}`, { retryable: res.status >= 500 });
    let text = '';
    const open = new Set();
    try {
      for await (const m of readSse(res, this.abort.signal)) {
        if (m.data === '[DONE]') break;
        let d; try { d = JSON.parse(m.data); } catch { continue; }
        if (m.event === 'hermes.tool.progress') {
          const id = d.toolCallId || `${d.tool}-${open.size}`;
          if (d.status === 'running' && !open.has(id)) { open.add(id); out.push(ev('tool.started', { id, name: d.tool || 'tool', title: d.label || d.tool || 'Tool', kind: 'other', input: null })); }
          else if (d.status && d.status !== 'running' && open.has(id)) { open.delete(id); out.push(ev('tool.finished', { id, ok: d.status !== 'failed' && d.status !== 'error', output: '' })); }
          continue;
        }
        const delta = d.choices && d.choices[0] && d.choices[0].delta;
        if (delta && typeof delta.content === 'string' && delta.content) { text += delta.content; out.push(ev('text.delta', { text: delta.content })); }
        if (d.usage) out.push(ev('usage', { inputTokens: d.usage.prompt_tokens || 0, outputTokens: d.usage.completion_tokens || 0, cost: null }));
      }
    } catch (e) { if (!this.cancelled) throw e; }
    for (const id of open) out.push(ev('tool.finished', { id, ok: !this.cancelled, output: '' }));
    out.push(ev('text.done', { text }));
    out.push(ev('turn.done', { stopReason: this.cancelled ? 'cancelled' : 'end_turn', text }));
  }

  onCancel() { this.abort?.abort(); }
}

const hermes = {
  id: 'hermes', label: 'Hermes Agent', access: ['attach', 'cli', 'api-key', 'local'], modes: ['native'],
  defaultUrl: DEFAULT_URL,
  async detect(opts = {}) {
    const url = (opts.attach || DEFAULT_URL).replace(/\/$/, '');
    let running = false;
    try { running = (await fetch(`${url}/health`, { signal: AbortSignal.timeout(1500) })).ok; } catch {}
    const spawned = await acp.detect();
    return { installed: spawned.installed || running, signedIn: null, running, version: spawned.version, detail: running ? `running at ${url}` : spawned.detail };
  },
  capabilities: () => ({ approvals: false, mcp: true, systemPrompt: true, subagents: true, attach: true, cancel: true, protocol: 'openai-compatible or acp' }),
  async start(options) {
    const s = options.settings || {};
    const url = s.attach || options.attach;
    if (options.access === 'attach' || url) {
      const key = s.apiKey || (s.keyEnv && process.env[s.keyEnv]) || process.env.HERMES_API_KEY || '';
      return new HermesAttachSession(options, url || DEFAULT_URL, key);
    }
    return acp.start(options);
  },
};

module.exports = { hermes, HermesAttachSession, DEFAULT_URL };
