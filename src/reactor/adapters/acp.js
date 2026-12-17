// The generic Agent Client Protocol adapter. One implementation drives every harness that speaks ACP:
// Gemini CLI, OpenCode and Hermes natively, Claude Code and Codex through Zed's wrappers, and any harness a
// developer adds with just its start command ("harnesses": { "my-agent": { "acp": ["my-agent", "--acp"] } }).
//
// Verified in M0 (December 2026): claude-agent-acp 0.23.1 and OpenCode 1.19.6 complete a prompt end to end;
// Gemini CLI 0.28.2 and codex-acp 0.16.0 complete initialize and then ask for sign-in.

const { JsonRpcPeer } = require('../core/jsonrpc');
const { BaseSession, AdapterError } = require('../core/contract');
const { ev } = require('../core/events');
const { toAcp } = require('../core/connectors');
const proc = require('../core/proc');

const PROTOCOL_VERSION = 1;
const AUTH_HINTS = [/auth/i, /sign[ -]?in/i, /log ?in/i, /api key/i, /401/, /credential/i];

class AcpSession extends BaseSession {
  constructor(adapter, options) {
    super(adapter.id, options);
    this.adapter = adapter;
    this.text = '';
    this.tools = new Map();
  }

  async open() {
    const { command, args } = this.adapter.launch(this.options);
    const bin = proc.which(command);
    if (!bin) throw new AdapterError(`${this.adapter.label} is not installed (${command} not found)`, { code: 'missing' });
    this.proc = proc.start(bin, args, { cwd: this.options.cwd, env: proc.childEnv({ ...(this.adapter.env || {}), ...(this.options.env || {}) }) });
    this.peer = new JsonRpcPeer(this.proc.child.stdout, this.proc.child.stdin, { label: this.adapter.label, timeoutMs: this.options.requestTimeoutMs || 120000 });
    this.peer.on('notification', (method, params) => { if (method === 'session/update') this.onUpdate(params); });
    this.peer.onRequest('session/request_permission', (p) => this.onPermission(p));
    // The harness stopped: this session is finished, so Reactor starts a fresh one for the next job.
    this.peer.on('close', () => { this.closed = true; });

    const init = await this.call('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'jarvis-reactor', version: '0.1.0' },
    }, { timeoutMs: this.options.startTimeoutMs || 60000 });
    this.agentInfo = init.agentInfo || {};
    this.agentCaps = init.agentCapabilities || {};
    this.authMethods = init.authMethods || [];
    const { mcpServers, skipped } = toAcp(this.options.connectors, this.agentCaps);
    this.skippedConnectors = skipped;
    const params = { cwd: this.options.cwd, mcpServers };
    // The persona: as a system prompt where the agent says it takes one (ACP sessionCapabilities.systemPrompt),
    // otherwise ahead of the first message, so it reaches every agent either way.
    if (this.options.systemPrompt) {
      if (this.agentCaps.sessionCapabilities && this.agentCaps.sessionCapabilities.systemPrompt) params.systemPrompt = { mode: 'append', content: [{ type: 'text', text: this.options.systemPrompt }] };
      else this.personaPending = this.options.systemPrompt;
    }
    const s = await this.call('session/new', params, { timeoutMs: this.options.startTimeoutMs || 60000 });
    this.sessionId = s.sessionId;
    this.models = s.models || null;
    if (this.options.model && this.models) {
      // Optional in ACP: agents that list models take session/set_model. Ignored where unsupported.
      await this.peer.request('session/set_model', { sessionId: this.sessionId, modelId: this.options.model }).catch(() => {});
    }
    return this;
  }

  /** A request whose failure becomes a readable AdapterError (sign-in problems are marked as such). */
  async call(method, params, opts) {
    try { return await this.peer.request(method, params, opts); }
    catch (e) {
      const tail = this.peer.closed ? this.proc.stderrTail().split('\n').slice(-3).join(' ').slice(-300) : '';
      const msg = this.peer.closed ? `stopped unexpectedly${tail ? ` (${tail})` : ''}` : e.message || String(e);
      const auth = e.code === 401 || AUTH_HINTS.some((r) => r.test(msg));
      const how = auth && this.authMethods?.length ? ` Sign in with ${this.adapter.label} first (${this.authMethods.map((m) => m.name || m.id).join(', ')}).` : '';
      throw new AdapterError(`${this.adapter.label}: ${msg}.${how}`.replace('..', '.'), { code: auth ? 'auth' : 'request', retryable: !auth });
    }
  }

  async run(turn, out) {
    this.text = '';
    this.tools.clear();
    out.push(ev('session.started', { harness: this.adapter.id, model: this.options.model || '', sessionId: this.sessionId, agent: this.agentInfo.name || '' }));
    if (this.skippedConnectors?.length && !this.warnedSkipped) this.warnedSkipped = true, out.push(ev('error', { message: `${this.adapter.label} can't use remote connectors, so these were left out: ${this.skippedConnectors.join(', ')}`, retryable: false, fatal: false }));
    let text = turn.text || '';
    if (this.personaPending) { text = `${this.personaPending}\n\n---\n\n${text}`; this.personaPending = ''; }
    const prompt = [{ type: 'text', text }];
    const r = await this.call('session/prompt', { sessionId: this.sessionId, prompt }, { timeoutMs: this.options.turnTimeoutMs || 0 });
    for (const [id, t] of this.tools) if (!t.done) out.push(ev('tool.finished', { id, ok: r.stopReason === 'end_turn', output: '' }));
    if (r.usage) out.push(ev('usage', { inputTokens: r.usage.inputTokens || 0, outputTokens: r.usage.outputTokens || 0, cost: null }));
    out.push(ev('text.done', { text: this.text }));
    out.push(ev('turn.done', { stopReason: this.cancelled ? 'cancelled' : r.stopReason || 'end_turn', text: this.text }));
  }

  onUpdate(p) {
    const out = this.out;
    if (!out || p.sessionId !== this.sessionId) return;
    const u = p.update || {};
    const textOf = (c) => (c && c.type === 'text' ? c.text || '' : '');
    switch (u.sessionUpdate) {
      case 'agent_message_chunk': { const t = textOf(u.content); if (t) { this.text += t; out.push(ev('text.delta', { text: t })); } break; }
      case 'agent_thought_chunk': { const t = textOf(u.content); if (t) out.push(ev('thought.delta', { text: t })); break; }
      case 'tool_call': {
        this.tools.set(u.toolCallId, { done: false });
        out.push(ev('tool.started', { id: u.toolCallId, name: u.name || u.kind || 'tool', title: u.title || u.name || 'Tool', kind: u.kind || 'other', input: u.rawInput ?? null }));
        if (u.status === 'completed' || u.status === 'failed') this.finishTool(u);
        break;
      }
      case 'tool_call_update': if (u.status === 'completed' || u.status === 'failed') this.finishTool(u); break;
      case 'usage_update': out.push(ev('usage', { used: u.used, size: u.size, cost: u.cost ? u.cost.amount : null, currency: u.cost ? u.cost.currency : null })); break;
      case 'subagent_update': out.push(ev('job.progress', { id: u.subagentId || u.id || 'subagent', text: u.title || u.status || '' })); break;
      default: break;   // plans, commands, modes and the rest don't change what the person sees
    }
  }

  finishTool(u) {
    const t = this.tools.get(u.toolCallId);
    if (t && t.done) return;
    this.tools.set(u.toolCallId, { done: true });
    const text = (u.content || []).map((c) => (c.type === 'content' && c.content && c.content.type === 'text' ? c.content.text : '')).join('').slice(0, 2000);
    this.out.push(ev('tool.finished', { id: u.toolCallId, ok: u.status === 'completed', output: text }));
  }

  async onPermission(p) {
    const out = this.out;
    const options = p.options || [];
    const pick = (kinds) => options.find((o) => kinds.includes(o.kind));
    if (!out || this.cancelled) return { outcome: { outcome: 'cancelled' } };
    const tc = p.toolCall || {};
    const id = `acp-${tc.toolCallId || Date.now()}`;
    const allow = await this.askApproval(out, { id, title: tc.title || 'Allow this action?', detail: tc.rawInput ? JSON.stringify(tc.rawInput).slice(0, 400) : '', tool: tc.kind || '' });
    if (this.cancelled) return { outcome: { outcome: 'cancelled' } };
    const opt = allow ? pick(['allow_once']) || pick(['allow_always']) : pick(['reject_once']) || pick(['reject_always']);
    if (!opt) return { outcome: { outcome: 'cancelled' } };
    return { outcome: { outcome: 'selected', optionId: opt.optionId } };
  }

  onCancel() { if (this.peer && this.sessionId) this.peer.notify('session/cancel', { sessionId: this.sessionId }); }
  async onClose() { this.peer?.close(); this.proc?.kill(); }
}

/**
 * Makes an ACP adapter.
 * @param {{ id, label, command, args, access?, modes?, env?, detectAuth?, versionArgs? }} spec
 */
function createAcpAdapter(spec) {
  const adapter = {
    id: spec.id,
    label: spec.label,
    access: spec.access || ['cli', 'api-key'],
    modes: spec.modes || ['native'],
    env: spec.env || {},
    launch: (opts) => ({ command: spec.command, args: typeof spec.args === 'function' ? spec.args(opts) : spec.args || [] }),
    async detect() {
      const bin = proc.which(spec.command);
      if (!bin) return { installed: false, signedIn: null, running: false, version: '', detail: `${spec.command} not found` };
      let version = '';
      if (spec.versionArgs !== null) { const r = await proc.run(bin, spec.versionArgs || ['--version'], { timeout: 20000 }); version = (r.out || r.err).trim().split('\n').pop().slice(0, 80); }
      const signedIn = spec.detectAuth ? await spec.detectAuth() : null;
      return { installed: true, signedIn, running: false, version, detail: bin };
    },
    capabilities: () => ({ approvals: true, mcp: true, systemPrompt: true, subagents: !!spec.subagents, attach: false, cancel: true, protocol: 'acp' }),
    async start(options) {
      const s = new AcpSession(adapter, options);
      try { return await s.open(); }
      catch (e) { s.closed = true; await s.onClose(); throw e; }   // a failed start leaves no process behind
    },
  };
  return adapter;
}

module.exports = { createAcpAdapter, AcpSession, PROTOCOL_VERSION };
