// The events every harness adapter speaks, whatever harness is underneath, and a small queue that turns
// pushed events into an async iterator (`for await (const ev of session.send(turn))`).
//
// One turn yields, in order: zero or more text/tool/approval/job/usage events, then exactly one `turn.done`
// (or an `error` with `fatal: true` followed by `turn.done`). Nothing comes after `turn.done`.

const TYPES = Object.freeze([
  'session.started',   // { harness, model, sessionId }
  'text.delta',        // { text }                       a piece of the reply as it streams
  'text.done',         // { text }                       the whole reply of this turn
  'thought.delta',     // { text }                       reasoning, when the harness shares it
  'tool.started',      // { id, name, title, kind, input }
  'tool.finished',     // { id, ok, output }
  'approval.requested',// { id, title, detail, tool }    waits for session.answer(id, allow)
  'approval.answered', // { id, allow, by }
  'job.started',       // { id, title }                  background work the harness runs itself
  'job.progress',      // { id, text }
  'job.finished',      // { id, ok, text }
  'usage',             // { inputTokens, outputTokens, cost }
  'error',             // { message, retryable, fatal }
  'turn.done',         // { stopReason, text }           always last
]);
const KNOWN = new Set(TYPES);

/** A new event of a known type, stamped with the time. */
function ev(type, fields = {}) {
  if (!KNOWN.has(type)) throw new Error(`unknown reactor event type: ${type}`);
  return { type, at: Date.now(), ...fields };
}

/** Pushed events in, an async iterator out. Ends after `turn.done` or end(). */
class EventStream {
  constructor() { this.items = []; this.waiters = []; this.closed = false; this.listeners = []; }

  push(event) {
    if (this.closed) return;
    for (const fn of this.listeners) { try { fn(event); } catch {} }
    if (this.waiters.length) this.waiters.shift()({ value: event, done: false });
    else this.items.push(event);
    if (event.type === 'turn.done') this.end();
  }

  /** Watch every event without consuming the stream (used by hooks and the job manager). */
  tap(fn) { this.listeners.push(fn); return this; }

  end() {
    if (this.closed) return;
    this.closed = true;
    while (this.waiters.length) this.waiters.shift()({ value: undefined, done: true });
  }

  [Symbol.asyncIterator]() {
    return {
      next: () => {
        if (this.items.length) return Promise.resolve({ value: this.items.shift(), done: false });
        if (this.closed) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => this.waiters.push(resolve));
      },
      return: () => { this.end(); return Promise.resolve({ value: undefined, done: true }); },
    };
  }
}

/** Reads a whole turn into { text, events, stopReason } (tests and one-shot runs). */
async function collect(iterable) {
  const events = [];
  let text = '', stopReason = '';
  for await (const e of iterable) {
    events.push(e);
    if (e.type === 'text.delta') text += e.text;
    if (e.type === 'turn.done') { stopReason = e.stopReason; if (e.text) text = e.text; }
  }
  return { text, events, stopReason };
}

module.exports = { TYPES, ev, EventStream, collect };
