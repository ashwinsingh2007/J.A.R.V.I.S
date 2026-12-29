// Reactor: JARVIS's harness layer. It knows the harnesses, keeps one session per agent, routes each request
// to an agent, runs jobs in parallel (one at a time per agent), falls back when a harness can't start, and
// applies the profile's hooks and the person's approvals.
//
//   const reactor = new Reactor();                       // reads ~/.jarvis/reactor.json
//   const job = reactor.run({ text: 'Friday, fix the failing test' });
//   reactor.on('event', (job, e) => ...);                // every event of every job
//   reactor.on('approval', (job, e) => reactor.answer(job.id, e.id, true));
//   await job.done;                                      // { ok, text, stopReason }
//
// No Electron or HUD code lives under src/reactor, so it can move to its own repo later.

const os = require('os');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const config = require('./core/config');
const { Registry } = require('./core/registry');
const { route } = require('./core/router');
const { hooksFor } = require('./core/hooks');
const { ev } = require('./core/events');

class Reactor extends EventEmitter {
  /**
   * @param {{ configPath?, config?, cwd?, approvalTimeoutMs?, extraTools?, systemPrompt? }} opts
   *   config: use this object instead of reading the file (tests, or JARVIS passing its own)
   *   systemPrompt(agentName, agent): extra persona text JARVIS adds for each agent
   */
  constructor(opts = {}) {
    super();
    this.setMaxListeners(50);
    this.opts = opts;
    this.configPath = opts.configPath || config.DEFAULT_PATH;
    this.cfg = opts.config ? config.normalize(opts.config) : config.load(this.configPath);
    this.registry = opts.registry || new Registry();
    this.sessions = new Map();   // "agent|profile" -> Promise<Session>
    this.jobs = new Map();
    this.queue = [];
    this.busyAgents = new Set();
    this.running = 0;
    this.closed = false;
  }

  // ---------- config ----------
  reload() { this.cfg = config.load(this.configPath); return this.cfg; }
  setConfig(cfg, { save = false } = {}) {
    this.cfg = config.normalize(cfg);
    if (save) config.save(this.cfg, this.configPath);
    this.dropSessions();
    return this.validate();
  }
  validate() { return config.validate(this.cfg, (id, c) => this.registry.info(id, c)); }
  harnesses() { return this.registry.list(this.cfg); }

  async detect(id) {
    const a = this.registry.get(id, this.cfg);
    if (!a) return { installed: false, signedIn: null, running: false, version: '', detail: this.registry.errors.get(id) || 'unknown harness' };
    const h = this.cfg.harnesses[id] || {};
    try { return await a.detect({ attach: h.attach, token: h.token }); }
    catch (e) { return { installed: false, signedIn: null, running: false, version: '', detail: e.message }; }
  }

  // ---------- sessions ----------
  /** The options a profile's session starts with. */
  sessionOptions(r) {
    const p = r.profile;
    const persona = [p.systemPrompt, r.agent.persona, this.opts.systemPrompt ? this.opts.systemPrompt(r.name, r.agent) : ''].filter(Boolean).join('\n\n');
    const hooks = hooksFor(p, { agent: r.name, profile: r.profileName });
    return {
      cwd: p.cwd || this.opts.cwd || os.homedir(),
      model: (this.opts.model && this.opts.model(r.name)) || p.model || '',
      provider: p.provider,
      keyEnv: p.keyEnv,
      systemPrompt: persona,
      // Each local connector learns which agent it serves too (some harnesses don't pass their environment on).
      connectors: r.connectors.map((c) => (c.command ? { ...c, env: { ...(c.env || {}), REACTOR_AGENT: r.name } } : c)),
      mode: p.mode || (p.harness === 'builtin' ? 'reactor' : 'native'),
      tools: p.tools,
      access: p.access,
      // REACTOR_AGENT reaches the harness's MCP servers too, so JARVIS's own server knows who is asking.
      env: { ...(p.env || {}), REACTOR_AGENT: r.name },
      settings: { ...(r.harness || {}), ...(p.settings || {}), ...(p.keyRef && this.opts.secret ? { apiKey: this.opts.secret(p.keyRef) } : {}) },
      approvalTimeoutMs: this.opts.approvalTimeoutMs,
      cancelGraceMs: p.cancelGraceMs ?? this.opts.cancelGraceMs,
      extraTools: this.opts.extraTools ? this.opts.extraTools(r.name) : [],
      guard: hooks.has('beforeTool') ? (call) => hooks.beforeTool(call) : undefined,
    };
  }

  /** Starts a session for an agent on a profile (not cached). */
  startSession(agentName, profileName, overrides = {}) {
    const r = config.resolveAgent(this.cfg, agentName, profileName);
    if (!r) return Promise.reject(new Error(`no agent "${agentName}"${profileName ? ` with profile "${profileName}"` : ''}`));
    const adapter = this.registry.get(r.profile.harness, this.cfg);
    if (!adapter) return Promise.reject(new Error(this.registry.errors.get(r.profile.harness) || `unknown harness "${r.profile.harness}"`));
    // A guard that could never run is refused here too, not only in validate(): it would look like protection.
    if (r.profile.hooks && r.profile.hooks.beforeTool && !adapter.capabilities().approvals) return Promise.reject(new Error(`${adapter.label} runs its tools without asking, so profile "${r.profileName}"'s beforeTool hook could never run. Remove it or use a harness that asks.`));
    const opts = { ...this.sessionOptions(r), ...overrides };
    return adapter.start(opts).then((s) => Object.assign(s, { resolved: r, adapter }));
  }

  /**
   * The session for an agent on a profile, started once and reused. A failed start isn't kept, and neither
   * is a session whose harness has since stopped: the next job starts a fresh one.
   */
  async session(agentName, profileName) {
    const r = config.resolveAgent(this.cfg, agentName, profileName);
    if (!r) throw new Error(`no agent "${agentName}"${profileName ? ` with profile "${profileName}"` : ''}`);
    const key = `${agentName}|${r.profileName}`;
    const cached = this.sessions.get(key);
    if (cached) {
      const s = await cached.catch(() => null);
      if (s && !s.closed && !s.dead) return s;
      if (this.sessions.get(key) === cached) this.sessions.delete(key);
      if (s && s.dead) s.close();   // its harness stopped: make sure nothing it started is left running
    }
    const p = this.startSession(agentName, profileName);
    this.sessions.set(key, p);
    p.catch(() => { if (this.sessions.get(key) === p) this.sessions.delete(key); });
    return p;
  }

  /** Closes an agent's sessions; one in the middle of a turn closes once the turn ends. */
  dropAgent(agentName) {
    for (const [key, p] of [...this.sessions]) {
      if (!key.startsWith(`${agentName}|`)) continue;
      this.sessions.delete(key);
      p.then((s) => { if (s.busy && s.out) s.out.tap((e) => { if (e.type === 'turn.done') s.close(); }); else s.close(); }, () => {});
    }
  }

  dropSessions() { for (const a of new Set([...this.sessions.keys()].map((k) => k.split('|')[0]))) this.dropAgent(a); }

  /**
   * One request on its own short-lived session (the Agents tab's "Try it"): nothing touches the agent's
   * shared session or conversation.
   */
  async oneShot(agentName, text) {
    // A test run must not act. Claude Code runs with no tools and no connectors; harnesses that ask first get
    // every request refused below; harnesses that act without asking (Hermes, OpenClaw, Amp) aren't tried.
    const a = this.cfg.agents[agentName], p = a && this.cfg.profiles[a.profile];
    const r = config.resolveAgent(this.cfg, agentName);
    const adapter = p && this.registry.get(p.harness, this.cfg);
    if (!r || !adapter) throw new Error(`no agent "${agentName}"`);
    let overrides = {};
    if (p.harness === 'claude-code') {
      const { allowedTools, permissionMode, ...settings } = this.sessionOptions(r).settings;
      overrides = { mode: 'hybrid', tools: [], connectors: [], settings };
    } else if (!adapter.capabilities().approvals) {
      throw new Error(`${adapter.label} acts without asking first, so it can't be tried safely here. Try it in a real conversation instead.`);
    }
    const s = await this.startSession(agentName, undefined, overrides);
    try {
      let reply = '', err = '';
      for await (const e of s.send(text)) {
        if (e.type === 'text.delta') reply += e.text;
        if (e.type === 'error' && e.fatal) err = e.message;
        if (e.type === 'approval.requested') s.answer(e.id, false);   // a test run is never allowed to act
        if (e.type === 'turn.done' && e.text) reply = e.text;
      }
      if (err && !reply) throw new Error(err);
      return reply;
    } finally { await s.close(); }
  }

  // ---------- jobs ----------
  /**
   * Routes and queues a request. Returns the job at once; job.done resolves when it ends (it always does).
   * @param {{ agent?, work?, text, title? }} req
   */
  run(req) {
    const r = route(this.cfg, req);
    const id = `job-${crypto.randomUUID().slice(0, 8)}`;
    let resolveDone;
    const job = {
      id, title: req.title || (req.text || '').slice(0, 80), text: r ? r.text : req.text, work: r ? r.work : null,
      agent: r ? r.agent : null, reason: r ? r.reason : '', fallbackAgents: r ? r.fallback : [],
      profile: null, harness: null, status: 'queued', reply: '', events: [], startedAt: 0, endedAt: 0,
      cancelRequested: false, reserved: [],
      done: new Promise((res) => { resolveDone = res; }),
    };
    job.finish = (result) => {
      if (job.endedAt) return;
      job.status = result.ok ? 'done' : job.cancelRequested || result.stopReason === 'cancelled' ? 'cancelled' : 'failed';
      job.endedAt = Date.now();
      try { this.emit('job', job); } catch {}
      resolveDone(result);
    };
    this.jobs.set(id, job);
    if (!r) { setImmediate(() => job.finish({ ok: false, text: '', stopReason: 'error', error: 'no agent to run this: add one in the Reactor config' })); return job; }
    this.queue.push(job);
    this.emit('job', job);
    setImmediate(() => this.pump());
    return job;
  }

  pump() {
    const max = this.cfg.maxParallelJobs || 3;
    for (let i = 0; i < this.queue.length && this.running < max;) {
      const job = this.queue[i];
      if (this.busyAgents.has(job.agent)) { i++; continue; }
      this.queue.splice(i, 1);
      this.running++;
      this.reserve(job, job.agent);
      this.execute(job)
        .catch((e) => { this.record(job, ev('error', { message: `the job failed inside Reactor: ${e.message}`, fatal: true })); job.finish({ ok: false, text: '', stopReason: 'error', error: e.message }); })
        .finally(() => { this.running--; for (const a of job.reserved) this.busyAgents.delete(a); job.reserved = []; this.pump(); });
    }
  }

  /** An agent works on one job at a time; a job holds every agent it uses until it ends. */
  reserve(job, agent) { this.busyAgents.add(agent); if (!job.reserved.includes(agent)) job.reserved.push(agent); }

  record(job, e) {
    job.events.push(e);
    try { this.emit('event', job, e); } catch (err) { job.events.push(ev('error', { message: `a listener failed: ${err.message}`, fatal: false })); }
  }

  /** The agent and profile pairs to try, in order: the agent's profile and fallbacks, then fallback agents. */
  candidates(job) {
    const list = [];
    const add = (agent) => {
      const a = this.cfg.agents[agent]; if (!a) return;
      for (const p of [a.profile, ...(a.fallback || [])]) if (this.cfg.profiles[p] && !list.some((x) => x.agent === agent && x.profile === p)) list.push({ agent, profile: p });
    };
    add(job.agent);
    for (const a of job.fallbackAgents || []) add(a);
    return list;
  }

  async execute(job) {
    const asked = job.agent;
    job.status = 'starting'; job.startedAt = Date.now(); this.emit('job', job);
    let session = null, used = null;
    for (const c of this.candidates(job)) {
      if (job.cancelRequested) break;
      // A fallback agent that is busy with its own job is skipped rather than shared.
      if (c.agent !== asked && this.busyAgents.has(c.agent) && !job.reserved.includes(c.agent)) continue;
      const borrowed = !job.reserved.includes(c.agent);
      this.reserve(job, c.agent);   // held while its session starts, so no other job can share it meanwhile
      try { session = await this.session(c.agent, c.profile); used = c; break; }
      catch (e) {
        if (borrowed) { this.busyAgents.delete(c.agent); job.reserved = job.reserved.filter((x) => x !== c.agent); }
        const p = this.cfg.profiles[c.profile];
        this.record(job, ev('error', { message: `${c.agent} couldn't start on ${p ? p.harness : '?'}: ${e.message}`, retryable: true, fatal: false, code: e.code || '' }));
      }
    }
    if (job.cancelRequested) return job.finish({ ok: false, text: '', stopReason: 'cancelled' });
    if (!session) return job.finish({ ok: false, text: '', stopReason: 'error', error: 'no harness for this job could start' });
    this.reserve(job, used.agent);
    const first = this.cfg.agents[asked];
    if (used.agent !== asked || (first && used.profile !== first.profile)) this.record(job, ev('error', { message: `using ${used.agent} on ${session.adapter.id} instead`, fatal: false, code: 'fallback' }));
    job.agent = used.agent; job.profile = used.profile; job.harness = session.adapter.id; job.status = 'running'; job.session = session;
    this.emit('job', job);

    const hooks = hooksFor(session.resolved.profile, { agent: used.agent, profile: used.profile });
    const pre = await hooks.beforeTurn(job.text);
    if (pre.block) { this.record(job, ev('error', { message: pre.reason, fatal: true })); return job.finish({ ok: false, text: '', stopReason: 'blocked', error: pre.reason }); }
    if (job.cancelRequested) return job.finish({ ok: false, text: '', stopReason: 'cancelled' });

    const stream = session.send(pre.text);
    job.sending = true;
    let text = '', stopReason = '', fatal = '';
    for await (const e of stream) {
      this.record(job, e);
      hooks.onEvent(e);
      if (e.type === 'text.delta') text += e.text;
      if (e.type === 'error' && e.fatal) fatal = e.message;
      if (e.type === 'approval.requested') this.onApproval(job, session, hooks, e);
      if (e.type === 'turn.done') { stopReason = e.stopReason; if (e.text) text = e.text; }
    }
    job.reply = text;
    const ok = !fatal && stopReason !== 'error' && stopReason !== 'cancelled';
    hooks.afterTurn({ ok, text, stopReason });
    job.finish({ ok, text, stopReason, error: fatal || undefined });
  }

  /**
   * A harness asks for approval: profile hooks first (they can refuse), then the person through the
   * 'approval' event, which only ever fires after the hooks have allowed it.
   */
  async onApproval(job, session, hooks, e) {
    if (hooks.has('beforeTool')) {
      const v = await hooks.beforeTool({ name: e.tool, title: e.title, input: e.detail });
      if (!v.allow) { session.answer(e.id, false); this.record(job, ev('error', { message: `refused by a rule: ${v.reason}`, fatal: false, code: 'hook' })); return; }
    }
    // The hook took a while: the request may have ended (timed out, cancelled, its turn over) meanwhile.
    if (job.endedAt || !session.approvals || !session.approvals.has(e.id)) return;
    if (this.listenerCount('approval')) this.emit('approval', job, e);
    // With nobody listening, the request waits until it times out and is refused; nothing is approved by default.
  }

  answer(jobId, approvalId, allow) {
    const job = this.jobs.get(jobId);
    return !!(job && job.session && job.session.answer(approvalId, allow));
  }

  cancel(jobId) {
    const job = this.jobs.get(jobId);
    if (!job || job.endedAt) return false;
    job.cancelRequested = true;
    const queued = this.queue.indexOf(job);
    if (queued >= 0) { this.queue.splice(queued, 1); job.finish({ ok: false, text: '', stopReason: 'cancelled' }); return true; }
    if (job.sending && job.session) job.session.cancel();
    return true;   // a job still starting checks cancelRequested before it sends
  }

  list() { return [...this.jobs.values()].map(({ id, title, agent, profile, harness, work, status, reason, startedAt, endedAt }) => ({ id, title, agent, profile, harness, work, status, reason, startedAt, endedAt })); }

  async close() {
    this.closed = true;
    for (const j of this.jobs.values()) if (!j.endedAt) this.cancel(j.id);
    const all = [...this.sessions.values()];
    this.sessions.clear();
    await Promise.all(all.map((p) => p.then((s) => s.close(), () => {})));
  }
}

module.exports = { Reactor, config, ev };
