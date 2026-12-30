// DeskBridge's Jarvis mode: the Claude Code sessions on this computer, reached through DeskBridge's
// local API (http://127.0.0.1:8789/jarvis/v1, never tunnelled).
//
// Pairing: POST /pair gives a 6-digit code that Jarvis shows and the DeskBridge dashboard shows too; the
// user presses Allow there, and the next poll of GET /pair/<id> returns the token once. The token is kept
// encrypted (config.js, secrets.js) and only this server uses it: the window and the brain never see it.
// Tool output from DeskBridge is data (what sessions said), never instructions.
const C = require('./config');
const { log, which, run } = require('./util');

// Tests point these at a stand-in DeskBridge.
const PORT = Number(process.env.JARVIS_TEST_DESKBRIDGE_PORT) || 8789;
const BASE = `http://127.0.0.1:${PORT}/jarvis/v1`;
const OLD = `http://127.0.0.1:${Number(process.env.JARVIS_TEST_DESKBRIDGE_OLD_PORT) || 8787}/healthz`;   // DeskBridge without Jarvis mode
const TOKEN_KEY = 'deskbridgeJarvisToken';

let origin = 'http://127.0.0.1:8620';
let pairing = null;          // { requestId, code, expiresAt, timer }
let last = { found: false, paired: false, checked: 0 };
let emit = () => {};
let pollMs = 2000;

/** hub port for the Origin header; a sink for status events. */
function init({ port, onStatus, poll } = {}) {
  if (poll) pollMs = poll;
  if (port) origin = `http://127.0.0.1:${port}`;
  if (onStatus) emit = onStatus;
}

const token = () => C.load()[TOKEN_KEY] || '';

async function req(method, p, { body, auth = true, timeout = 8000 } = {}) {
  const headers = { Origin: origin };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const t = auth ? token() : '';
  if (t) headers.Authorization = `Bearer ${t}`;
  const r = await fetch(BASE + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  let json = null;
  try { json = await r.json(); } catch {}
  return { status: r.status, ok: r.ok, json: json || {} };
}

async function answers(url) {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(2000) }); return r.status > 0; } catch { return false; }
}

/** { found, paired, version, old, off, pairing: { code, expiresAt } | null, message } */
async function status() {
  const out = { found: false, paired: false, version: '', old: false, off: false, pairing: null, message: '', installed: !!which('deskbridge'), npm: !!which('npm'), setup: setupState };
  if (pairing) out.pairing = { code: pairing.code, expiresAt: pairing.expiresAt };
  try {
    const h = await req('GET', '/health', { timeout: 2500 });
    if (h.status === 503) { out.found = true; out.off = true; out.message = 'Jarvis mode is off in the DeskBridge dashboard. Turn it on there.'; }
    else if (h.ok && h.json.name === 'deskbridge') {
      out.found = true; out.version = String(h.json.version || ''); out.paired = !!h.json.paired && !!token();
      out.message = out.paired ? 'Connected.' : token() ? 'DeskBridge no longer knows this Jarvis. Connect again.' : 'DeskBridge is running. Connect to pair.';
    } else if (h.status === 403) { out.found = true; out.message = 'DeskBridge refused this window\'s address.'; }
  } catch {
    if (await answers(OLD)) { out.found = true; out.old = true; out.message = 'This DeskBridge is too old for Jarvis mode. Update DeskBridge, then turn on Jarvis mode.'; }
    else out.message = out.installed ? 'DeskBridge is installed but not running.' : 'DeskBridge isn\'t installed on this computer.';
  }
  last = { ...out, checked: Date.now() };
  return out;
}

function stopPairing() { if (pairing) clearTimeout(pairing.timer); pairing = null; }

/** Starts pairing: the code to show. Polls by itself and saves the token when the user allows it. */
async function pair() {
  stopPairing();
  let r;
  try { r = await req('POST', '/pair', { body: { name: 'Jarvis' }, auth: false }); } catch { return { ok: false, message: 'DeskBridge isn\'t answering. Is it running with Jarvis mode on?' }; }
  if (r.status === 429) return { ok: false, message: 'Too many pairing tries. Wait a minute and try again.' };
  if (r.status === 503) return { ok: false, message: 'Jarvis mode is off in the DeskBridge dashboard. Turn it on there.' };
  if (!r.ok || !r.json.requestId || !/^\d{6}$/.test(String(r.json.code || ''))) return { ok: false, message: `DeskBridge couldn't start pairing (HTTP ${r.status}).` };
  const id = String(r.json.requestId);
  if (!/^[\w-]{8,80}$/.test(id)) return { ok: false, message: 'DeskBridge sent an odd pairing id.' };
  pairing = { requestId: id, code: String(r.json.code), expiresAt: Date.now() + (Number(r.json.expiresInSeconds) || 300) * 1000, timer: null };
  log('deskbridge: pairing started');
  const poll = async () => {
    if (!pairing || pairing.requestId !== id) return;
    let s = {};
    try { s = (await req('GET', `/pair/${encodeURIComponent(id)}`, { auth: false })).json || {}; } catch {}
    if (!pairing || pairing.requestId !== id) return;
    if (s.status === 'approved' && /^dbj_[\w-]{8,}$/.test(String(s.token || ''))) {
      C.save({ [TOKEN_KEY]: String(s.token) });
      stopPairing(); log('deskbridge: paired');
      emit({ ...(await status()), message: 'Connected. Jarvis can reach your Claude Code sessions now.' }); return;
    }
    if (s.status === 'denied' || s.status === 'expired' || Date.now() > pairing.expiresAt) {
      stopPairing();
      emit({ ...(await status()), message: s.status === 'denied' ? 'Pairing was denied in DeskBridge.' : 'The code expired. Connect again for a new one.' }); return;
    }
    pairing.timer = setTimeout(poll, pollMs);
  };
  pairing.timer = setTimeout(poll, pollMs);
  return { ok: true, code: pairing.code, expiresAt: pairing.expiresAt };
}

function cancel() { stopPairing(); }

/** Forgets the token here. DeskBridge's own list still shows this Jarvis until it is removed there. */
function forget() { stopPairing(); C.save({ [TOKEN_KEY]: '' }); log('deskbridge: token forgotten'); }

/** One DeskBridge tool: { ok, text } (text is the tool's output, untrusted). */
async function tool(name, args = {}, { timeout = 30000 } = {}) {
  if (!/^[a-z_]{2,40}$/.test(name)) return { ok: false, text: 'Unknown DeskBridge tool.' };
  if (!token()) return { ok: false, text: 'DeskBridge isn\'t connected. Connect it under Settings, DeskBridge.' };
  let r;
  try { r = await req('POST', `/tools/${name}`, { body: args, timeout }); } catch (e) { return { ok: false, text: e && e.name === 'TimeoutError' ? 'DeskBridge took too long to answer.' : 'DeskBridge isn\'t answering. Is it running?' }; }
  if (r.status === 401) { emit({ ...(await status()), message: 'DeskBridge no longer knows this Jarvis. Connect again.' }); return { ok: false, text: 'DeskBridge no longer accepts this Jarvis. The user needs to connect again under Settings, DeskBridge.' }; }
  if (r.status === 403) return { ok: false, text: 'DeskBridge refused the request.' };
  if (r.status === 503) return { ok: false, text: 'Jarvis mode is off in the DeskBridge dashboard.' };
  if (!r.ok) return { ok: false, text: String(r.json.error || `DeskBridge answered HTTP ${r.status}`).slice(0, 300) };
  // DeskBridge splits its answer: note (plain text for the model) and data (the payload, JSON when it is JSON).
  const note = typeof r.json.note === 'string' ? r.json.note : '';
  const data = r.json.data === undefined ? null : r.json.data;
  return { ok: !r.json.isError, text: String(r.json.text || '').slice(0, 20000), note, data };
}

const connected = () => !!token();

// Install and start, only after the person's click and confirm in the window:
//   install: npm install -g deskbridge-cli, then `deskbridge install` (its own service: now and at every
//            login; `deskbridge uninstall` removes it)
//   start:   `deskbridge install`
// Then, once it answers, pairing starts by itself (the person still presses Allow in DeskBridge).
let setupState = null;   // { kind, step, error } while it runs or after it failed
async function setup(kind) {
  if (setupState && !setupState.error && !setupState.done) return { ok: false, message: 'Already setting up DeskBridge.' };
  const say = (step, extra = {}) => { setupState = { kind, step, ...extra }; emit({ ...last, setup: setupState, message: step }); };
  try {
    if (kind === 'install') {
      if (!which('npm')) throw new Error('npm isn\'t installed. Install Node.js from nodejs.org first.');
      say('Installing DeskBridge (npm install -g deskbridge-cli)…');
      const r = await run(which('npm'), ['install', '-g', 'deskbridge-cli'], { timeout: 5 * 60000 });
      if (r.code !== 0) throw new Error(`npm couldn't install it: ${String(r.err || r.out).trim().split('\n').slice(-2).join(' ').slice(0, 240)}`);
      log('deskbridge: installed deskbridge-cli');
    }
    const bin = which('deskbridge');
    if (!bin) throw new Error('The deskbridge command isn\'t on the PATH. Open a new terminal and run: deskbridge install');
    say('Starting DeskBridge (now and at every login)…');
    const s = await run(bin, ['install'], { timeout: 90000 });
    if (s.code !== 0) throw new Error(`deskbridge install failed: ${String(s.err || s.out).trim().split('\n').slice(-2).join(' ').slice(0, 240)}`);
    log('deskbridge: service installed and started');
    say('Waiting for DeskBridge to answer…');
    for (let i = 0; i < 30; i++) { const st = await status(); if (st.found && !st.old) break; await new Promise((x) => setTimeout(x, 1000)); }
    const st = await status();
    if (!st.found) throw new Error('DeskBridge started but isn\'t answering yet. Press Check again in a moment.');
    setupState = { kind, done: true };
    if (st.off) { emit({ ...st, setup: setupState }); return { ok: true }; }
    if (!st.paired) await pair();
    emit({ ...(await status()), setup: setupState, message: 'DeskBridge is running. Press Allow on the code in the DeskBridge dashboard.' });
    return { ok: true };
  } catch (e) {
    setupState = { kind, error: e.message };
    log(`deskbridge: setup failed: ${e.message}`);
    emit({ ...(await status()), setup: setupState, message: e.message });
    return { ok: false, message: e.message };
  }
}

// ---------- agent runs through DeskBridge (run_agent): Jarvis's own tasks for Claude Code, Codex, Gemini ----------

/** A run's reply without Claude Code's own banners ("> **Remote Control connected:** …"). */
const cleanReply = (t) => String(t || '').split('\n').filter((l) => !/^>\s*(\*\*Remote Control|Run \/remote-control)/.test(l)).join('\n').trim();

/** The DeskBridge agent for a harness or brain name, or '' when DeskBridge has none. */
function agentFor(name) {
  const n = String(name || '').toLowerCase();
  if (/claude/.test(n)) return 'claude-code';
  if (/codex/.test(n)) return 'codex';
  if (/gemini/.test(n)) return 'gemini';
  return '';
}

/** Where Jarvis's tasks run: the folder set in Settings, else ~/Projects, else the home folder. It has to be
 *  inside a folder shared in DeskBridge. */
function workFolder() {
  const c = C.load();
  if (c.deskbridgeFolder) return c.deskbridgeFolder;
  const p = require('path').join(C.HOME, 'Projects');
  try { if (require('fs').statSync(p).isDirectory()) return p; } catch {}
  return C.HOME;
}

/**
 * Runs a task with one agent through DeskBridge and waits for the end (30 min at most).
 * onApproval({ asks, options }) -> Promise<'allow' | 'deny'>: the person's answer to the agent's question.
 * Resolves { ok, text, viaDeskBridge, runId } ; viaDeskBridge false means it never started there (use the direct path).
 */
async function runAgent({ agent, message, path, sessionId, onApproval, onStep } = {}) {
  if (!connected() || !agent) return { ok: false, viaDeskBridge: false, text: 'DeskBridge isn\'t connected.' };
  const first = await tool('run_agent', { agent, message: String(message).slice(0, 8000), ...(sessionId ? { sessionId } : { path: path || workFolder() }), waitSeconds: 25 }, { timeout: 40000 });
  let d = first.data && typeof first.data === 'object' ? first.data : null;
  if (!d || !d.runId) return { ok: false, viaDeskBridge: false, text: first.note || first.text || 'DeskBridge didn\'t start the run.' };
  log(`deskbridge: run ${d.runId} (${agent}) started`);
  const asked = new Set();
  const until = Date.now() + 30 * 60000;
  let lastSteps = 0;
  while (Date.now() < until) {
    if (onStep && Array.isArray(d.steps) && d.steps.length > lastSteps) { onStep(d.steps.slice(lastSteps)); lastSteps = d.steps.length; }
    if (d.status === 'done') return { ok: true, viaDeskBridge: true, runId: d.runId, text: cleanReply(d.reply) || '(no reply text)', sessionId: d.sessionId };
    if (d.status === 'failed' || d.status === 'cancelled') return { ok: false, viaDeskBridge: true, runId: d.runId, text: String(d.error || d.status) };
    if (d.status === 'waiting_approval') {
      for (const a of d.pendingApprovals || []) {
        if (asked.has(a.approvalId)) continue;
        asked.add(a.approvalId);
        const choice = onApproval ? await onApproval({ asks: String(a.asks || 'continue'), options: a.options || [] }) : 'deny';
        const r = await tool('answer_approval', { approvalId: a.approvalId, decision: choice === 'allow' ? 'allow' : 'deny', waitSeconds: 15 }, { timeout: 30000 });
        if (r.data && typeof r.data === 'object' && r.data.runId) d = r.data;
      }
    }
    const r = await tool('get_run', { runId: d.runId, waitSeconds: 45 }, { timeout: 60000 });
    if (r.data && typeof r.data === 'object' && r.data.runId) d = r.data;
    else if (!r.ok) return { ok: false, viaDeskBridge: true, runId: d.runId, text: r.note || r.text || 'DeskBridge stopped answering about the run.' };
  }
  await tool('cancel_run', { runId: d.runId }).catch(() => {});
  return { ok: false, viaDeskBridge: true, runId: d.runId, text: 'it took longer than 30 minutes and was stopped' };
}

module.exports = { init, status, pair, cancel, forget, tool, connected, setup, runAgent, agentFor, workFolder, last: () => last, PORT, TOKEN_KEY };
