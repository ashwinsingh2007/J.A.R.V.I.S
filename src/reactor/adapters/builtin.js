// Reactor's own small loop, for an API key or a local model when no CLI harness is wanted: quick replies,
// the profile's connectors as tools, and approval before any tool that isn't on the auto-approve list.
// Heavy work (code, files, research) is better on a CLI harness running the same key; this stays light.

const { BaseSession, AdapterError } = require('../core/contract');
const { ev } = require('../core/events');
const { chat, PROVIDERS } = require('../kit/models');
const { McpClient } = require('../kit/mcp-client');
const { runTurn } = require('../kit/loop');

const KEY_ENV = { openai: 'OPENAI_API_KEY', openrouter: 'OPENROUTER_API_KEY', gemini: 'GEMINI_API_KEY', anthropic: 'ANTHROPIC_API_KEY' };
const safeName = (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);

class BuiltinSession extends BaseSession {
  constructor(options) {
    super('builtin', options);
    const s = options.settings || {};
    this.provider = options.provider || s.provider;
    this.key = s.apiKey || (options.keyEnv && process.env[options.keyEnv]) || (s.keyEnv && process.env[s.keyEnv]) || process.env[KEY_ENV[this.provider] || ''] || '';
    this.messages = options.systemPrompt ? [{ role: 'system', content: options.systemPrompt }] : [];
    this.clients = [];
    this.tools = [];
  }

  async open() {
    if (!PROVIDERS.includes(this.provider)) throw new AdapterError(`the built-in loop needs a provider: ${PROVIDERS.join(', ')}`);
    if (!this.options.model) throw new AdapterError(`choose a model for ${this.provider}`);
    if (!this.key && this.provider !== 'ollama' && this.provider !== 'openai-compatible') throw new AdapterError(`no API key for ${this.provider}: set ${KEY_ENV[this.provider]} or the profile's keyEnv`, { code: 'auth' });
    const s = this.options.settings || {};
    const auto = new Set(s.autoApprove || []);
    this.skipped = [];
    for (const c of this.options.connectors || []) {
      if (!c.command) { this.skipped.push(c.name); continue; }
      const client = await new McpClient(c).start();
      this.clients.push(client);
      for (const t of client.tools) {
        const name = safeName(`${c.name}__${t.name}`);
        this.tools.push({ name, title: `${c.name}: ${t.name}`, description: t.description || '', inputSchema: t.inputSchema, autoApprove: auto.has('*') || auto.has(name), run: (args, signal) => client.call(t.name, args, { signal }) });
      }
    }
    for (const t of this.options.extraTools || []) this.tools.push(t);
    return this;
  }

  async run(turn, out) {
    out.push(ev('session.started', { harness: 'builtin', model: `${this.provider}/${this.options.model}`, sessionId: '' }));
    if (this.skipped.length && !this.warned) { this.warned = true; out.push(ev('error', { message: `The built-in loop only runs local connectors; left out: ${this.skipped.join(', ')}`, fatal: false })); }
    this.abort = new AbortController();
    this.messages.push({ role: 'user', content: turn.text || '' });
    const s = this.options.settings || {};
    let r;
    try {
      r = await runTurn({
        chat: (messages, tools, signal) => chat({ provider: this.provider, model: this.options.model, key: this.key, baseUrl: s.baseUrl, messages, tools, signal, maxTokens: s.maxTokens }),
        messages: this.messages,
        tools: this.tools,
        emit: (e) => out.push(e),
        approve: (call) => this.askApproval(out, { id: `builtin-${call.id}`, title: `Use ${call.tool.title}?`, detail: JSON.stringify(call.args || {}).slice(0, 400), tool: call.name }),
        guard: this.options.guard,
        maxSteps: s.maxSteps || 12,
        signal: this.abort.signal,
      });
    } catch (e) {
      if (this.cancelled || e.name === 'AbortError') { out.push(ev('turn.done', { stopReason: 'cancelled', text: '' })); return; }
      throw new AdapterError(e.message, { retryable: !!e.retryable });
    }
    out.push(ev('text.done', { text: r.text }));
    out.push(ev('turn.done', { stopReason: this.cancelled ? 'cancelled' : r.stoppedEarly ? 'max_turn_requests' : 'end_turn', text: r.text }));
  }

  onCancel() { this.abort?.abort(); }
  async onClose() { for (const c of this.clients) c.close(); }
}

const builtin = {
  id: 'builtin', label: 'Built-in loop', access: ['api-key', 'local'], modes: ['reactor'],
  async detect() { return { installed: true, signedIn: null, running: false, version: '0.1.0', detail: 'part of JARVIS' }; },
  capabilities: () => ({ approvals: true, mcp: true, systemPrompt: true, subagents: false, attach: false, cancel: true, protocol: 'model api' }),
  async start(options) {
    const s = new BuiltinSession(options);
    try { return await s.open(); }
    catch (e) { s.closed = true; await s.onClose(); throw e; }
  },
};

module.exports = { builtin, BuiltinSession, KEY_ENV };
