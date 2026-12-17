// The contract every harness adapter follows, and the session base class most adapters extend.
//
// An adapter is a plain object:
//   {
//     id: 'claude-code',                  unique, lowercase
//     label: 'Claude Code',
//     access: ['cli', 'api-key'],         which access types it supports: cli | api-key | local | attach
//     modes: ['native', 'hybrid'],        native: its own loop with its own tools; hybrid: its loop, our tools
//     detect(opts) -> Promise<{ installed, signedIn, running, version, detail }>
//     capabilities() -> { approvals, mcp, systemPrompt, subagents, attach, cancel }
//     start(options) -> Promise<Session>
//   }
//
// SessionOptions: { cwd, model, systemPrompt, connectors, mode, tools, access, env, settings, approvalTimeoutMs }
//
// A Session:
//   send(turn) -> async iterable of events (see events.js); turn = { text } or a string
//   answer(approvalId, allow)   reply to an approval.requested
//   cancel()                    stop the turn in progress; the stream still ends with turn.done
//   close()                     end the session and its process

const { EventStream, ev } = require('./events');

const ACCESS = Object.freeze(['cli', 'api-key', 'local', 'attach']);
const MODES = Object.freeze(['native', 'hybrid', 'reactor']);

class AdapterError extends Error {
  constructor(message, { retryable = false, code = '' } = {}) { super(message); this.retryable = retryable; this.code = code; }
}

/** Throws a readable error if `a` does not look like an adapter. Plugins are checked with this on load. */
function assertAdapter(a) {
  const missing = [];
  if (!a || typeof a !== 'object') throw new AdapterError('an adapter must be an object');
  if (typeof a.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(a.id)) missing.push('id (lowercase letters, digits and dashes)');
  if (typeof a.label !== 'string') missing.push('label');
  if (!Array.isArray(a.access) || !a.access.length || a.access.some((x) => !ACCESS.includes(x))) missing.push(`access (some of ${ACCESS.join(', ')})`);
  for (const fn of ['detect', 'capabilities', 'start']) if (typeof a[fn] !== 'function') missing.push(`${fn}()`);
  if (missing.length) throw new AdapterError(`adapter ${a.id || '(no id)'} is missing: ${missing.join('; ')}`);
  return a;
}

/**
 * Shared session machinery: one EventStream per turn, approvals waiting for answers, a busy flag so two turns
 * never run at once, and cancel bookkeeping. Subclasses implement `run(turn, out)` and optionally
 * `onCancel()`, `onAnswer(id, allow, meta)` and `onClose()`.
 */
class BaseSession {
  constructor(adapterId, options = {}) {
    this.adapterId = adapterId;
    this.options = options;
    this.busy = false;
    this.closed = false;
    this.approvals = new Map();   // id -> { resolve, meta, timer }
    this.out = null;              // the current turn's EventStream
    this.cancelled = false;
  }

  send(turn) {
    const t = typeof turn === 'string' ? { text: turn } : turn || {};
    const out = new EventStream();
    if (this.closed || this.dead) { out.push(ev('error', { message: this.dead ? 'the harness behind this session stopped' : 'this session is closed', fatal: true })); out.push(ev('turn.done', { stopReason: 'error' })); return out; }
    if (this.busy) { out.push(ev('error', { message: 'a turn is already running in this session', fatal: true })); out.push(ev('turn.done', { stopReason: 'error' })); return out; }
    this.busy = true; this.cancelled = false; this.out = out;
    // The turn is over the moment turn.done is pushed, so a caller that sends again right away isn't refused.
    out.tap((e) => {
      if (e.type !== 'turn.done') return;
      for (const id of [...this.approvals.keys()]) this.settleApproval(id, false, 'turn ended');
      if (this.out === out) { this.busy = false; this.out = null; }
    });
    Promise.resolve()
      .then(() => this.run(t, out))
      .then(() => { if (!out.closed) out.push(ev('turn.done', { stopReason: this.cancelled ? 'cancelled' : 'end_turn' })); })
      .catch((e) => { out.push(ev('error', { message: e.message || String(e), retryable: !!e.retryable, fatal: true })); })
      .finally(() => { if (!out.closed) out.push(ev('turn.done', { stopReason: this.cancelled ? 'cancelled' : 'error' })); });
    return out;
  }

  /**
   * Ask the person. Emits approval.requested and resolves with true/false once answer() is called, the turn is
   * cancelled (false) or `approvalTimeoutMs` passes (false). Nothing is ever approved by default.
   */
  askApproval(out, { id, title, detail = '', tool = '' }, meta) {
    return new Promise((resolve) => {
      const ms = this.options.approvalTimeoutMs ?? 10 * 60 * 1000;
      const timer = ms ? setTimeout(() => this.settleApproval(id, false, 'timeout'), ms) : null;
      this.approvals.set(id, { resolve, meta, timer, out });
      out.push(ev('approval.requested', { id, title, detail, tool }));
    });
  }

  settleApproval(id, allow, by) {
    const a = this.approvals.get(id);
    if (!a) return false;
    this.approvals.delete(id);
    if (a.timer) clearTimeout(a.timer);
    a.out.push(ev('approval.answered', { id, allow: !!allow, by }));
    a.resolve(!!allow);
    return true;
  }

  answer(id, allow) {
    const a = this.approvals.get(id);
    if (!a) return false;
    try { this.onAnswer?.(id, !!allow, a.meta); } catch {}
    return this.settleApproval(id, allow, 'person');
  }

  cancel() {
    if (!this.busy) return;
    this.cancelled = true;
    for (const id of [...this.approvals.keys()]) this.settleApproval(id, false, 'cancelled');
    try { this.onCancel?.(); } catch {}
    // A harness that ignores the cancel can't hold the job (and its agent) forever: after a grace period the
    // turn ends as cancelled and the session is retired, so the next job starts a fresh one.
    const out = this.out;
    const grace = this.options.cancelGraceMs ?? 8000;
    if (out) setTimeout(() => { if (!out.closed) { this.dead = true; out.push(ev('turn.done', { stopReason: 'cancelled' })); try { this.onClose?.(); } catch {} } }, grace).unref?.();
  }

  async close() {
    if (this.closed) return;
    this.cancel();
    this.closed = true;
    try { await this.onClose?.(); } catch {}
  }
}

module.exports = { ACCESS, MODES, AdapterError, assertAdapter, BaseSession };
