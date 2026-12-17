// Codex CLI driven through `codex app-server`: JSON-RPC over stdio, the interface OpenAI's own editors use.
// Written against the schema `codex app-server generate-json-schema` produced for codex-cli 0.178.0 (M0).
// Unlike `codex exec`, approvals arrive as requests we answer, so nothing has to be switched off to run.

const { JsonRpcPeer } = require('../core/jsonrpc');
const { BaseSession, AdapterError } = require('../core/contract');
const { ev } = require('../core/events');
const { toCodex } = require('../core/connectors');
const proc = require('../core/proc');

const TOOL_ITEMS = new Set(['commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall', 'webSearch', 'collabAgentToolCall', 'imageGeneration']);

class CodexSession extends BaseSession {
  constructor(adapter, options) { super(adapter.id, options); this.adapter = adapter; }

  async open() {
    const command = (this.options.settings && this.options.settings.command) || this.adapter.command;
    const bin = proc.which(command);
    if (!bin) throw new AdapterError('Codex CLI is not installed (codex not found). Install it with: npm i -g @openai/codex', { code: 'missing' });
    this.proc = proc.start(bin, this.adapter.args, { cwd: this.options.cwd, env: proc.childEnv(this.options.env || {}) });
    this.peer = new JsonRpcPeer(this.proc.child.stdout, this.proc.child.stdin, { field: false, label: 'Codex', timeoutMs: 120000 });
    this.peer.on('notification', (m, p) => this.onNote(m, p));
    this.peer.on('close', () => { this.closed = true; });
    const approval = (kind) => async (p) => this.approve(kind, p);
    this.peer.onRequest('item/commandExecution/requestApproval', approval('command'));
    this.peer.onRequest('item/fileChange/requestApproval', approval('files'));
    this.peer.onRequest('item/permissions/requestApproval', approval('permissions'));
    this.peer.onRequest('execCommandApproval', approval('legacy-command'));
    this.peer.onRequest('applyPatchApproval', approval('legacy-files'));
    this.peer.onRequest('mcpServer/elicitation/request', async () => ({ action: 'decline' }));
    try {
      await this.peer.request('initialize', { clientInfo: { name: 'jarvis-reactor', title: 'JARVIS', version: '0.1.0' } }, { timeoutMs: 60000 });
      this.peer.notify('initialized', {});
      const s = this.options.settings || {};
      const params = {
        cwd: this.options.cwd,
        approvalPolicy: s.approvalPolicy || 'on-request',
        sandbox: s.sandbox || 'workspace-write',
      };
      if (this.options.model) params.model = this.options.model;
      if (this.options.systemPrompt) params.developerInstructions = this.options.systemPrompt;
      if (this.options.connectors && this.options.connectors.length) params.config = toCodex(this.options.connectors);
      const r = await this.peer.request('thread/start', params, { timeoutMs: 60000 });
      this.threadId = r.thread.id;
      this.model = r.model || this.options.model || '';
    } catch (e) {
      const tail = this.peer.closed ? ` (${this.proc.stderrTail().split('\n').slice(-2).join(' ').slice(-300)})` : '';
      throw new AdapterError(`Codex: ${e.message}${tail}`, { code: /auth|login|sign/i.test(e.message) ? 'auth' : 'start' });
    }
    return this;
  }

  async run(turn, out) {
    this.text = '';
    out.push(ev('session.started', { harness: 'codex', model: this.model, sessionId: this.threadId }));
    const done = new Promise((resolve) => out.tap((e) => { if (e.type === 'turn.done') resolve(); }));
    const r = await this.peer.request('turn/start', { threadId: this.threadId, input: [{ type: 'text', text: turn.text || '' }] });
    this.turnId = r.turn && r.turn.id;
    if (this.cancelled) this.onCancel();
    const closed = new Promise((resolve) => this.peer.once('close', () => resolve('closed')));
    if ((await Promise.race([done, closed])) === 'closed' && !out.closed) throw new AdapterError(`Codex stopped unexpectedly. ${this.proc.stderrTail().slice(-200)}`);
  }

  onNote(method, p) {
    const out = this.out;
    if (!out || out.closed || (p.threadId && p.threadId !== this.threadId)) return;
    switch (method) {
      case 'item/agentMessage/delta': if (p.delta) { this.text += p.delta; out.push(ev('text.delta', { text: p.delta })); } break;
      case 'item/reasoning/summaryTextDelta': case 'item/reasoning/textDelta': if (p.delta) out.push(ev('thought.delta', { text: p.delta })); break;
      case 'item/started': {
        const it = p.item || {};
        if (TOOL_ITEMS.has(it.type)) out.push(ev('tool.started', { id: it.id, name: it.type, title: titleOf(it), kind: kindOf(it.type), input: it.command || it.arguments || null }));
        break;
      }
      case 'item/completed': {
        const it = p.item || {};
        if (TOOL_ITEMS.has(it.type)) out.push(ev('tool.finished', { id: it.id, ok: !/fail|declin|error/i.test(String(it.status || '')), output: String(it.aggregatedOutput || it.result || '').slice(0, 2000) }));
        if (it.type === 'agentMessage' && it.text && !this.text) this.text = it.text;
        break;
      }
      case 'thread/tokenUsage/updated': {
        const t = (p.tokenUsage && (p.tokenUsage.last || p.tokenUsage.total)) || {};
        out.push(ev('usage', { inputTokens: t.inputTokens || 0, outputTokens: t.outputTokens || 0, cost: null }));
        break;
      }
      case 'error': out.push(ev('error', { message: (p.error && p.error.message) || 'Codex reported an error', retryable: !!p.willRetry, fatal: !p.willRetry })); break;
      case 'turn/completed': {
        const t = p.turn || {};
        if (t.status === 'failed' && !this.cancelled) out.push(ev('error', { message: (t.error && t.error.message) || 'the turn failed', fatal: true }));
        out.push(ev('text.done', { text: this.text }));
        out.push(ev('turn.done', { stopReason: this.cancelled || t.status === 'interrupted' ? 'cancelled' : t.status === 'failed' ? 'error' : 'end_turn', text: this.text }));
        break;
      }
      default: break;
    }
  }

  async approve(kind, p) {
    const out = this.out;
    const legacy = kind.startsWith('legacy');
    const no = legacy ? { decision: 'denied' } : { decision: 'decline' };
    if (!out || this.cancelled) return no;
    const title = kind.includes('command') ? `Run: ${[].concat(p.command || []).join(' ')}`.slice(0, 200) : kind.includes('files') ? 'Change files' : 'Grant extra permissions';
    const allow = await this.askApproval(out, { id: `codex-${p.approvalId || p.itemId || p.callId || Date.now()}`, title, detail: p.reason || '', tool: kind });
    if (!allow) return no;
    return legacy ? { decision: 'approved' } : { decision: 'accept' };
  }

  onCancel() { if (this.peer && this.threadId && this.turnId) this.peer.request('turn/interrupt', { threadId: this.threadId, turnId: this.turnId }).catch(() => {}); }
  async onClose() { this.peer?.close(); this.proc?.kill(); }
}

function titleOf(it) {
  if (it.type === 'commandExecution') return `Run ${String(it.command || '').slice(0, 120)}`;
  if (it.type === 'fileChange') return `Edit ${(it.changes || []).map((c) => c.path).slice(0, 3).join(', ') || 'files'}`;
  if (it.type === 'mcpToolCall') return `${it.server || 'MCP'}: ${it.tool || 'tool'}`;
  if (it.type === 'webSearch') return `Search: ${it.query || ''}`;
  return it.type;
}
function kindOf(t) { return t === 'commandExecution' ? 'execute' : t === 'fileChange' ? 'edit' : t === 'webSearch' ? 'search' : 'other'; }

const codex = {
  id: 'codex', label: 'Codex CLI', command: 'codex', args: ['app-server'],
  access: ['cli', 'api-key'], modes: ['native'],
  async detect() {
    const bin = proc.which('codex');
    if (!bin) return { installed: false, signedIn: null, running: false, version: '', detail: 'codex not found' };
    const v = await proc.run(bin, ['--version']);
    const auth = await proc.run(bin, ['login', 'status']);
    return { installed: true, signedIn: /logged in/i.test(auth.out + auth.err) && !/not logged in/i.test(auth.out + auth.err), running: false, version: v.out.trim(), detail: bin };
  },
  capabilities: () => ({ approvals: true, mcp: true, systemPrompt: true, subagents: false, attach: false, cancel: true, protocol: 'codex-app-server' }),
  async start(options) {
    const s = new CodexSession(codex, options);
    try { return await s.open(); }
    catch (e) { s.closed = true; await s.onClose(); throw e; }
  },
};

module.exports = { codex, CodexSession };
