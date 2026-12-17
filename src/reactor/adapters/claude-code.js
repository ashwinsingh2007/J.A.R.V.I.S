// Claude Code driven directly through `claude -p` with streamed JSON in and out, the way JARVIS's own brain
// runs it. Also used for Amp, whose --stream-json output follows the same shape.
//
// Modes:
//   native  Claude Code's own tools and loop. Approvals follow the profile's permissionMode
//           (default, acceptEdits, plan or bypassPermissions); a turn can't stop to ask over this route,
//           so a profile that needs per-action approvals uses route "acp" (claude-agent-acp) instead.
//   hybrid  Claude Code's loop with its built-in tools off (or limited to profile.tools), only the connectors
//           Reactor passes in (--strict-mcp-config), no user settings, and Reactor's persona as the system prompt.

const fs = require('fs');
const { BaseSession, AdapterError } = require('../core/contract');
const { ev } = require('../core/events');
const { toClaude, sessionDir } = require('../core/connectors');
const proc = require('../core/proc');

const PERMISSION_MODES = ['default', 'acceptEdits', 'plan', 'bypassPermissions'];

class StreamJsonSession extends BaseSession {
  constructor(adapter, options) {
    super(adapter.id, options);
    this.adapter = adapter;
    this.claudeSession = '';
  }

  async open() {
    const bin = proc.which(this.adapter.command);
    if (!bin) throw new AdapterError(`${this.adapter.label} is not installed (${this.adapter.command} not found)`, { code: 'missing' });
    this.bin = bin;
    this.dir = sessionDir(this.adapter.id);
    return this;
  }

  args() {
    const o = this.options;
    const s = o.settings || {};
    const a = this.adapter.baseArgs.slice();
    if (o.model) a.push('--model', o.model);
    if (o.connectors && o.connectors.length) a.push('--mcp-config', this.dir.write('mcp.json', toClaude(o.connectors)));
    if (this.adapter.id === 'claude-code') {
      if (o.mode === 'hybrid') {
        a.push('--tools', (o.tools || []).join(','), '--strict-mcp-config', '--setting-sources', '');
        if (o.systemPrompt) a.push('--system-prompt', o.systemPrompt);
      } else if (o.systemPrompt) a.push('--append-system-prompt', o.systemPrompt);
      if (s.permissionMode) {
        if (!PERMISSION_MODES.includes(s.permissionMode)) throw new AdapterError(`permissionMode must be one of ${PERMISSION_MODES.join(', ')}`);
        a.push('--permission-mode', s.permissionMode);
      }
      if (Array.isArray(s.disallowedTools) && s.disallowedTools.length) a.push('--disallowedTools', s.disallowedTools.join(','));
      // Tools that may run without asking (a background run can't stop to ask), e.g. Reactor's own mcp__jarvis__*.
      if (Array.isArray(s.allowedTools) && s.allowedTools.length) a.push('--allowedTools', s.allowedTools.join(','));
      if (s.effort) a.push('--effort', s.effort);
      if (this.claudeSession) a.push('--resume', this.claudeSession);
    }
    return a;
  }

  ensure() {
    if (this.proc && this.proc.child.exitCode === null) return;
    const env = proc.childEnv({ ...(this.adapter.env || {}), ...(this.options.env || {}) });
    this.proc = proc.start(this.bin, this.args(), { cwd: this.options.cwd, env });
    this.buf = '';
    const p = this.proc;
    p.child.stdout.setEncoding('utf8');
    p.child.stdout.on('data', (d) => {
      this.buf += d; let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
        if (!line) continue;
        let obj; try { obj = JSON.parse(line); } catch { continue; }
        this.handle(obj);
      }
    });
    p.exited.then(({ code }) => {
      if (this.proc !== p) return;
      this.proc = null;
      const out = this.out;
      if (out && !out.closed) {
        if (!this.cancelled) out.push(ev('error', { message: `${this.adapter.label} stopped unexpectedly (exit ${code}). ${p.stderrTail().split('\n').slice(-2).join(' ').slice(-300)}`.trim(), fatal: true }));
        out.push(ev('turn.done', { stopReason: this.cancelled ? 'cancelled' : 'error', text: this.text }));
      }
    });
  }

  run(turn, out) {
    this.text = '';
    this.tools = new Map();
    this.started = false;
    this.ensure();
    if (this.claudeSession) { this.started = true; out.push(ev('session.started', { harness: this.adapter.id, model: this.options.model || '', sessionId: this.claudeSession })); }
    const msg = { type: 'user', message: { role: 'user', content: [{ type: 'text', text: turn.text || '' }] } };
    this.proc.child.stdin.write(JSON.stringify(msg) + '\n');
    return new Promise((resolve) => out.tap((e) => { if (e.type === 'turn.done') resolve(); }));
  }

  handle(obj) {
    const out = this.out;
    if (!out || out.closed) return;
    if (obj.parent_tool_use_id) return;   // a sub-agent's own traffic; its job events come as system task_*
    switch (obj.type) {
      case 'system':
        if (obj.subtype === 'init') {
          if (obj.session_id) this.claudeSession = obj.session_id;
          if (!this.started) { this.started = true; out.push(ev('session.started', { harness: this.adapter.id, model: obj.model || this.options.model || '', sessionId: obj.session_id || '' })); }
        } else if (obj.subtype === 'task_started') out.push(ev('job.started', { id: obj.task_id, title: obj.description || 'Background job' }));
        else if (obj.subtype === 'task_progress') out.push(ev('job.progress', { id: obj.task_id, text: obj.description || obj.summary || '' }));
        else if (obj.subtype === 'task_notification' || obj.subtype === 'task_completed') out.push(ev('job.finished', { id: obj.task_id, ok: obj.status !== 'failed', text: obj.summary || '' }));
        break;
      case 'stream_event': {
        const e = obj.event || {};
        if (e.type === 'content_block_delta' && e.delta) {
          if (typeof e.delta.text === 'string' && e.delta.text) { this.text += e.delta.text; out.push(ev('text.delta', { text: e.delta.text })); }
          else if (typeof e.delta.thinking === 'string' && e.delta.thinking) out.push(ev('thought.delta', { text: e.delta.thinking }));
        }
        break;
      }
      case 'assistant':
        for (const b of (obj.message && obj.message.content) || []) {
          if (b.type === 'tool_use' && !this.tools.has(b.id)) { this.tools.set(b.id, b.name); out.push(ev('tool.started', { id: b.id, name: b.name, title: b.name, kind: kindOf(b.name), input: b.input ?? null })); }
          // Without --include-partial-messages (Amp), whole text blocks arrive here instead of deltas.
          if (b.type === 'text' && b.text && !this.adapter.partial) { this.text += b.text; out.push(ev('text.delta', { text: b.text })); }
        }
        break;
      case 'user':
        for (const b of (obj.message && Array.isArray(obj.message.content) && obj.message.content) || []) {
          if (b.type === 'tool_result' && this.tools.has(b.tool_use_id)) {
            const text = typeof b.content === 'string' ? b.content : (b.content || []).map((c) => c.text || '').join('');
            out.push(ev('tool.finished', { id: b.tool_use_id, ok: !b.is_error, output: text.slice(0, 2000) }));
          }
        }
        break;
      case 'result': {
        if (obj.session_id) this.claudeSession = obj.session_id;
        const u = obj.usage || {};
        out.push(ev('usage', { inputTokens: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), outputTokens: u.output_tokens || 0, cost: obj.total_cost_usd ?? null }));
        const isError = !!obj.is_error;
        if (isError && !this.cancelled) out.push(ev('error', { message: (Array.isArray(obj.errors) && obj.errors.length ? obj.errors.join('. ') : obj.result) || 'the turn failed', fatal: true }));
        const text = typeof obj.result === 'string' && !isError ? obj.result : this.text;
        out.push(ev('text.done', { text }));
        out.push(ev('turn.done', { stopReason: this.cancelled ? 'cancelled' : isError ? 'error' : 'end_turn', text }));
        break;
      }
      default: break;
    }
  }

  onCancel() {
    const p = this.proc;
    if (!p) return;
    try { p.child.stdin.write(JSON.stringify({ type: 'control_request', request_id: `int-${Date.now()}`, request: { subtype: 'interrupt' } }) + '\n'); } catch {}
    // If the interrupt is ignored, end the process; the next turn starts it again on the same session.
    // Checks the cancelled turn's own stream, so a next turn that started meanwhile is left alone.
    const out = this.out;
    setTimeout(() => { if (this.proc === p && out && !out.closed) p.kill(); }, 5000).unref();
  }

  async onClose() { this.proc?.kill(); this.dir?.cleanup(); }
}

function kindOf(name) {
  const n = String(name || '').toLowerCase();
  if (/read|glob|grep|ls|search/.test(n)) return /search|grep|glob/.test(n) ? 'search' : 'read';
  if (/edit|write|notebook/.test(n)) return 'edit';
  if (/bash|shell|exec/.test(n)) return 'execute';
  if (/web|fetch/.test(n)) return 'fetch';
  if (/task|agent/.test(n)) return 'think';
  return 'other';
}

function streamJsonAdapter({ id, label, command, baseArgs, access, modes, partial = true, versionArgs = ['--version'], detectAuth }) {
  const adapter = {
    id, label, command, baseArgs, access, modes, partial,
    async detect() {
      const bin = proc.which(command);
      if (!bin) return { installed: false, signedIn: null, running: false, version: '', detail: `${command} not found` };
      const v = await proc.run(bin, versionArgs, { timeout: 20000 });
      return { installed: true, signedIn: detectAuth ? await detectAuth(bin) : null, running: false, version: (v.out || v.err).trim().split('\n')[0].slice(0, 80), detail: bin };
    },
    capabilities: () => ({ approvals: false, mcp: true, systemPrompt: true, subagents: id === 'claude-code', attach: false, cancel: true, protocol: 'stream-json' }),
    async start(options) { return new StreamJsonSession(adapter, options).open(); },
  };
  return adapter;
}

const claudeCode = streamJsonAdapter({
  id: 'claude-code', label: 'Claude Code', command: 'claude',
  baseArgs: ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages'],
  access: ['cli', 'api-key'], modes: ['native', 'hybrid'],
  async detectAuth(bin) { const r = await proc.run(bin, ['auth', 'status'], { timeout: 15000 }); return /"loggedIn":\s*true/.test(r.out); },
});

// Amp's --stream-json mirrors Claude Code's format (Amp's docs say so); checked against its CLI help in M0,
// not yet against a signed-in run. One prompt per process (-x), so each turn starts Amp afresh.
const amp = streamJsonAdapter({
  id: 'amp', label: 'Amp', command: 'amp',
  baseArgs: ['--stream-json', '--stream-json-input', '-x'],
  access: ['cli'], modes: ['native'], partial: false,
});

module.exports = { claudeCode, amp, streamJsonAdapter, StreamJsonSession, PERMISSION_MODES };
