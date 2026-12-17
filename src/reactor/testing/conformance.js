// Conformance checks: the same checks against any adapter, so built-in adapters, plugins and custom harnesses
// all behave the same way for JARVIS. `jarvis harness test <id>` runs them; CI runs them against the fakes.
//
// basic     works with any real harness: it starts, a turn streams and ends with turn.done, nothing comes
//           after turn.done, cancel ends a turn, a second turn works, and close() ends it.
// scripted  for the fakes and test doubles, which follow the prompt words ping / tool / slow / mcp:
//           also approvals both ways and connectors being passed in.

const { collect } = require('../core/events');

const LONG = 'Count from 1 to 300, one number per line, with no other text.';

/**
 * @returns {Promise<Array<{ name, ok, detail, ms }>>}
 */
async function check(adapter, options = {}, { scripted = false, timeoutMs = 120000, prompt, approvals, connectors } = {}) {
  const results = [];
  const step = async (name, fn) => {
    const t0 = Date.now();
    try {
      const detail = await withTimeout(fn(), timeoutMs, name);
      results.push({ name, ok: true, detail: detail || '', ms: Date.now() - t0 });
      return true;
    } catch (e) { results.push({ name, ok: false, detail: e.message, ms: Date.now() - t0 }); return false; }
  };
  const ping = scripted ? 'ping' : prompt || 'Reply with the single word: pong';

  let session;
  if (!(await step('starts a session', async () => { session = await adapter.start(options); return `${adapter.label}`; }))) return results;

  await step('a turn streams and ends with turn.done', async () => {
    const r = await collect(session.send(ping));
    order(r.events);
    if (r.stopReason !== 'end_turn') throw new Error(`stopReason was ${r.stopReason}${errors(r)}`);
    if (!r.text.trim()) throw new Error('the reply was empty');
    if (scripted && r.text !== 'pong') throw new Error(`expected "pong", got "${r.text}"`);
    return `replied ${JSON.stringify(r.text.slice(0, 40))}`;
  });

  await step('cancel ends a turn', async () => {
    const stream = session.send(scripted ? 'slow' : LONG);
    let fired = false;
    stream.tap((e) => { if (!fired && (e.type === 'text.delta' || e.type === 'tool.started')) { fired = true; setTimeout(() => session.cancel(), 50); } });
    const r = await collect(stream);
    order(r.events);
    if (!fired) throw new Error(`the turn ended (${r.stopReason}) before anything streamed, so cancel couldn't be tried`);
    if (!['cancelled', 'end_turn'].includes(r.stopReason)) throw new Error(`stopReason was ${r.stopReason}${errors(r)}`);
    return r.stopReason === 'end_turn' ? 'finished before the cancel landed' : 'cancelled';
  });

  await step('a second turn works after cancel', async () => {
    const r = await collect(session.send(ping));
    order(r.events);
    if (r.stopReason !== 'end_turn' || !r.text.trim()) throw new Error(`stopReason ${r.stopReason}, text ${JSON.stringify(r.text)}${errors(r)}`);
  });

  const caps = adapter.capabilities();
  if (scripted && (approvals ?? caps.approvals)) {
    for (const allow of [true, false]) {
      await step(`an approval answered ${allow ? 'yes' : 'no'} is honoured`, async () => {
        const stream = session.send('tool');
        let asked = 0;
        stream.tap((e) => { if (e.type === 'approval.requested') { asked++; setTimeout(() => session.answer(e.id, allow), 5); } });
        const r = await collect(stream);
        order(r.events);
        if (!asked) throw new Error('no approval was requested');
        const answered = r.events.find((e) => e.type === 'approval.answered');
        if (!answered || answered.allow !== allow) throw new Error('the answer was not recorded');
        const fin = r.events.find((e) => e.type === 'tool.finished');
        if (!fin || fin.ok !== allow) throw new Error(`the tool ${allow ? "didn't run" : 'ran anyway'}`);
      });
    }
  }
  if (scripted && connectors !== false && caps.mcp) {
    if (options.connectors && options.connectors.length) {
      await step('connectors are passed in', async () => {
        const r = await collect(session.send('mcp'));
        const want = options.connectors.filter((c) => c.command).map((c) => c.name);
        for (const n of want) if (!r.text.includes(n)) throw new Error(`"${n}" didn't reach the harness (${r.text})`);
      });
    }
  }

  await step('close ends the session', async () => {
    await session.close();
    const r = await collect(session.send(ping));
    if (r.stopReason !== 'error') throw new Error('a closed session still ran a turn');
  });
  return results;
}

/** Throws unless the events are well formed: one turn.done, last, and nothing unknown. */
function order(events) {
  const done = events.filter((e) => e.type === 'turn.done');
  if (done.length !== 1) throw new Error(`expected one turn.done, got ${done.length}`);
  if (events[events.length - 1].type !== 'turn.done') throw new Error('events came after turn.done');
  const asked = new Set(events.filter((e) => e.type === 'approval.requested').map((e) => e.id));
  for (const e of events) if (e.type === 'approval.answered' && !asked.has(e.id)) throw new Error('an approval was answered that was never asked');
}

const errors = (r) => { const m = r.events.filter((e) => e.type === 'error').map((e) => e.message); return m.length ? ` (${m.join('; ').slice(0, 300)})` : ''; };
function withTimeout(p, ms, name) { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${name}: no answer within ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(t)); }

/** One line per check, for the terminal. */
function report(results) {
  const pass = results.filter((r) => r.ok).length;
  const lines = results.map((r) => `${r.ok ? '✓' : '✗'} ${r.name}${r.detail ? ` (${r.detail})` : ''}  ${r.ms} ms`);
  lines.push(`${pass} of ${results.length} checks passed`);
  return { ok: pass === results.length, text: lines.join('\n') };
}

module.exports = { check, report, order };
