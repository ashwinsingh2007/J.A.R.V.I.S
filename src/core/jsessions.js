// Jarvis's own agent sessions: Claude Code, Codex or Gemini CLI working in a project folder, started from
// the window ("+ New session") or by voice ("start a new session in calai"). Each is its own conversation.
//
// With DeskBridge connected a session runs there (run_agent, then the same sessionId each turn), with its
// approvals asked by voice. Without it, Jarvis runs the CLI itself in the folder: Claude Code resumes its
// own session; Codex and Gemini CLI get the recent conversation with each message. Run directly, a session
// only reads and answers unless "can edit files" is on (Claude Code: acceptEdits; the others stay
// read-only). Sessions not kept open close after 30 idle minutes. Kept in STATE_DIR/jsessions.json.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const EventEmitter = require('events');
const C = require('./config');
const { log, which, env, findClaude } = require('./util');

const FILE = () => path.join(C.STATE_DIR, 'jsessions.json');
const AGENTS = { 'claude-code': 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI' };
const IDLE_CLOSE_MS = 30 * 60000;
const TURN_MS = 20 * 60000;

class JSessions extends EventEmitter {
  /** ask({ title, agent }) -> Promise<boolean>: the person's yes or no to an agent's question. */
  constructor({ ask } = {}) {
    super();
    this.ask = ask || (async () => false);
    this.list = [];
    this.procs = new Map();     // id -> child process of a running direct turn
    try { this.list = JSON.parse(fs.readFileSync(FILE(), 'utf8')).filter((s) => s && s.id && s.status !== 'closed'); } catch {}
    for (const s of this.list) if (s.status === 'working' || s.status === 'waiting') s.status = 'idle';   // Jarvis restarted mid-turn
    this.timer = setInterval(() => this.sweep(), 60000);
    this.timer.unref && this.timer.unref();
  }

  save() {
    try { fs.writeFileSync(FILE(), JSON.stringify(this.list.map((s) => ({ ...s, messages: s.messages.slice(-60) })), null, 1)); } catch (e) { log(`sessions: can't save: ${e.message}`); }
  }
  changed(s) { this.save(); this.emit('change', s); }
  get(id) { return this.list.find((s) => s.id === id) || null; }

  /** The window's view: no message bodies, just what a card shows. */
  summary() {
    return this.list.map((s) => {
      const last = [...s.messages].reverse().find((m) => m.role === 'agent');
      return { id: s.id, name: s.name, agent: s.agent, agentLabel: AGENTS[s.agent] || s.agent, folder: s.folder, via: s.via, status: s.status, keep: !!s.keep, edits: !!s.edits,
        last: last ? last.text.slice(0, 200) : '', lastAt: s.lastAt, createdAt: s.createdAt, count: s.messages.length, error: s.error || '' };
    });
  }

  /** A new session. folder: absolute, inside the home folder. */
  create({ agent = 'claude-code', folder, name = '', edits = false, keep = false } = {}) {
    if (!AGENTS[agent]) throw new Error('Pick Claude Code, Codex or Gemini CLI.');
    const dir = path.resolve(String(folder || '').trim().replace(/^~(?=\/|$)/, C.HOME));
    if (!dir.startsWith(C.HOME + path.sep)) throw new Error('Pick a folder inside your home folder.');
    try { if (!fs.statSync(dir).isDirectory()) throw new Error(); } catch { throw new Error(`There's no folder ${dir.replace(C.HOME, '~')}.`); }
    const db = require('./deskbridge');
    const s = {
      id: 's' + crypto.randomBytes(4).toString('hex'), name: String(name || path.basename(dir)).slice(0, 60), agent, folder: dir,
      via: db.connected() ? 'deskbridge' : 'direct', status: 'idle', keep: !!keep, edits: !!edits, agentSessionId: '',
      messages: [], createdAt: Date.now(), lastAt: Date.now(),
    };
    this.list.push(s);
    log(`sessions: new ${AGENTS[agent]} session "${s.name}" in ${dir.replace(C.HOME, '~')} (${s.via})`);
    this.changed(s);
    return s;
  }

  setKeep(id, keep) { const s = this.get(id); if (!s) return null; s.keep = !!keep; this.changed(s); return s; }
  setEdits(id, on) { const s = this.get(id); if (!s) return null; s.edits = !!on; this.changed(s); return s; }

  close(id) {
    const s = this.get(id); if (!s) return null;
    const p = this.procs.get(id); if (p) { try { p.kill('SIGTERM'); } catch {} this.procs.delete(id); }
    if (s.runId) require('./deskbridge').tool('cancel_run', { runId: s.runId }).catch(() => {});
    s.status = 'closed';
    this.list = this.list.filter((x) => x.id !== id);
    log(`sessions: closed "${s.name}"`);
    this.save(); this.emit('change', s);
    return s;
  }

  sweep() {
    const now = Date.now();
    for (const s of [...this.list]) if (!s.keep && s.status === 'idle' && now - s.lastAt > IDLE_CLOSE_MS) this.close(s.id);
  }

  /** One message to a session; resolves with the reply text (also kept in its messages). */
  async send(id, text) {
    const s = this.get(id); if (!s) throw new Error('That session is closed.');
    if (s.status === 'working' || s.status === 'waiting') throw new Error(`${s.name} is still working on the last message.`);
    const msg = String(text || '').trim().slice(0, 8000); if (!msg) throw new Error('Nothing to send.');
    s.messages.push({ role: 'you', text: msg, at: Date.now() });
    s.status = 'working'; s.error = ''; s.lastAt = Date.now();
    this.changed(s);
    let reply = '', ok = true;
    try {
      const r = s.via === 'deskbridge' ? await this.viaDeskBridge(s, msg) : await this.direct(s, msg);
      reply = r.text; ok = r.ok;
    } catch (e) { reply = e.message; ok = false; }
    if (!this.get(id)) return reply;     // closed meanwhile
    s.messages.push({ role: 'agent', text: reply || (ok ? '(no reply)' : 'It did not work.'), at: Date.now(), error: !ok });
    s.status = 'idle'; s.error = ok ? '' : reply.slice(0, 200); s.lastAt = Date.now(); s.runId = '';
    this.changed(s);
    this.emit('reply', s, reply, ok);
    return reply;
  }

  async viaDeskBridge(s, msg) {
    const db = require('./deskbridge');
    if (!db.connected()) { s.via = 'direct'; return this.direct(s, msg); }
    const onApproval = async ({ asks }) => {
      s.status = 'waiting'; this.changed(s);
      const yes = await this.ask({ title: asks, agent: `${s.name} (${AGENTS[s.agent]})` });
      s.status = 'working'; this.changed(s);
      return yes ? 'allow' : 'deny';
    };
    const r = await db.runAgent({ agent: s.agent, message: msg, ...(s.agentSessionId ? { sessionId: s.agentSessionId } : { path: s.folder }), onApproval });
    if (!r.viaDeskBridge) { log(`sessions: DeskBridge didn't take it (${r.text}); running directly`); s.via = 'direct'; return this.direct(s, msg); }
    if (r.sessionId) s.agentSessionId = r.sessionId;
    return { ok: r.ok, text: r.text };
  }

  /** The CLI, run by Jarvis in the session's folder. */
  direct(s, msg) {
    const recent = () => s.messages.slice(-9, -1).map((m) => `${m.role === 'you' ? 'User' : 'You'}: ${m.text.slice(0, 1500)}`).join('\n\n');
    let bin, args, parse;
    if (s.agent === 'claude-code') {
      bin = findClaude() || which('claude');
      args = ['-p', msg, '--output-format', 'json', ...(s.agentSessionId ? ['--resume', s.agentSessionId] : []), ...(s.edits ? ['--permission-mode', 'acceptEdits'] : [])];
      parse = (out) => { const j = JSON.parse(out.trim().split('\n').pop()); if (j.session_id) s.agentSessionId = j.session_id; return { ok: !j.is_error, text: String(j.result || '') }; };
    } else if (s.agent === 'codex') {
      bin = which('codex');
      const prompt = s.messages.length > 1 ? `The conversation so far:\n\n${recent()}\n\nNow: ${msg}` : msg;
      args = ['exec', '--skip-git-repo-check', '-C', s.folder, prompt];
      parse = (out) => ({ ok: true, text: out.trim().split('\n').slice(-40).join('\n') });
    } else {
      bin = which('gemini');
      const prompt = s.messages.length > 1 ? `The conversation so far:\n\n${recent()}\n\nNow: ${msg}` : msg;
      args = ['-p', prompt];
      parse = (out) => ({ ok: true, text: out.trim() });
    }
    if (!bin) return Promise.resolve({ ok: false, text: `${AGENTS[s.agent]} isn't installed on this computer.` });
    return new Promise((resolve) => {
      let out = '', err = '';
      const p = spawn(bin, args, { cwd: s.folder, env: env({ JARVIS: '1' }), stdio: ['ignore', 'pipe', 'pipe'] });
      this.procs.set(s.id, p);
      const timer = setTimeout(() => { try { p.kill('SIGTERM'); } catch {} }, TURN_MS);
      p.stdout.on('data', (d) => { out += d; if (out.length > 4e6) out = out.slice(-2e6); });
      p.stderr.on('data', (d) => { err += d; if (err.length > 2e5) err = err.slice(-1e5); });
      p.on('error', (e) => { clearTimeout(timer); this.procs.delete(s.id); resolve({ ok: false, text: `${AGENTS[s.agent]} didn't start: ${e.message}` }); });
      p.on('close', (code) => {
        clearTimeout(timer); this.procs.delete(s.id);
        if (code !== 0 && !out.trim()) return resolve({ ok: false, text: `${AGENTS[s.agent]} stopped: ${String(err).trim().split('\n').slice(-2).join(' ').slice(0, 300) || 'exit ' + code}` });
        try { resolve(parse(out)); } catch { resolve({ ok: code === 0, text: out.trim().slice(-6000) || err.trim().slice(-500) }); }
      });
    });
  }

  /** Folders a session can start in: the ones sessions use, and the projects under ~/Projects. */
  folders(extra = []) {
    const seen = new Set(), out = [];
    const add = (p) => { if (!p || seen.has(p) || !p.startsWith(C.HOME + path.sep)) return; try { if (!fs.statSync(p).isDirectory()) return; } catch { return; } seen.add(p); out.push(p); };
    extra.forEach(add);
    for (const base of [path.join(C.HOME, 'Projects'), path.join(C.HOME, 'Projects', 'personal'), path.join(C.HOME, 'code'), path.join(C.HOME, 'Developer')]) {
      let names = [];
      try { names = fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name); } catch {}
      for (const n of names) add(path.join(base, n));
    }
    return out.slice(0, 200);
  }

  /** "calai" → the best matching folder, or null. */
  findFolder(name, extra = []) {
    const want = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!want) return null;
    const all = this.folders(extra), base = (p) => path.basename(p).toLowerCase().replace(/[^a-z0-9]+/g, '');
    return all.find((p) => base(p) === want) || all.find((p) => base(p).startsWith(want)) || all.find((p) => base(p).includes(want)) || null;
  }
}

module.exports = { JSessions, AGENTS };
