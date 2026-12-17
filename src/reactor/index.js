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
      model: p.model || '',
      provider: p.provider,
      keyEnv: p.keyEnv,
      systemPrompt: persona,
      connectors: r.connectors,
      mode: p.mode || (p.harness === 'builtin' ? 'reactor' : 'native'),
      tools: p.tools,
      access: p.access,
      env: p.env || {},
      settings: { ...(r.harness || {}), ...(p.settings || {}), ...(p.keyRef && this.opts.secret ? { apiKey: this.opts.secret(p.keyRef) } : {}) },
      approvalTimeoutMs: this.opts.approvalTimeoutMs,
      extraTools: this.opts.extraTools ? this.opts.extraTools(r.name) : [],
      guard: hooks.has('beforeTool') ? (call) => hooks.beforeTool(call) : undefined,
    };
  }

  /** The session for an agent on a profile, started once and reused. A failed start is not cached. */
  session(agentName, profileName) {
    const r = config.resolveAgent(this.cfg, agentName, profileName);
    if (!r) return Promise.reject(new Error(`no agent "${agentName}"${profileName ? ` with profile "${profileName}"` : ''}`));
    const key = `${agentName}|${r.profileName}`;
    if (!this.sessions.has(key)) {
      const adapter = this.registry.get(r.profile.harness, this.cfg);
      if (!adapter) return Promise.reject(new Error(this.registry.errors.get(r.profile.harness) || `unknown harness "${r.profile.harness}"`));
      const p = adapter.start(this.sessionOptions(r)).then((s) => Object.assign(s, { resolved: r, adapter }));
      this.sessions.set(key, p);
      p.catch(() => this.sessions.delete(key));
    }
    return this.sessions.get(key);
  }

  dropSessions() {
    for (const p of this.sessions.values()) p.then((s) => s.close(), () => {});
    this.sessions.clear();
  }

  // ---------- jobs ----------
  /**
   * Routes and queues a request. Returns the job at once; job.done resolves when it ends.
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
      done: new Promise((res) => { resolveDone = res; }),
    };
    job.finish = (result) => { job.status = result.ok ? 'done' : job.status === 'cancelled' ? 'cancelled' : 'failed'; job.endedAt = Date.now(); this.emit('job', job); resolveDone(result); };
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
      this.running++; this.busyAgents.add(job.agent);
      this.execute(job).finally(() => { this.running--; this.busyAgents.delete(job.agent); this.pump(); });
    }
  }

  record(job, e) { job.events.push(e); this.emit('event', job, e); }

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
    job.status = 'starting'; job.startedAt = Date.now(); this.emit('job', job);
    let session = null, used = null;
    for (const c of this.candidates(job)) {
      try { session = await this.session(c.agent, c.profile); used = c; break; }
      catch (e) {
        this.record(job, ev('error', { message: `${c.agent} couldn't start on ${this.cfg.profiles[c.profile].harness}: ${e.message}`, retryable: true, fatal: false, code: e.code || '' }));
      }
    }
    if (!session) return job.finish({ ok: false, text: '', stopReason: 'error', error: 'no harness for this job could start' });
    if (used.agent !== job.agent || used.profile !== this.cfg.agents[job.agent].profile) this.record(job, ev('error', { message: `using ${used.agent} on ${this.cfg.profiles[used.profile].harness} instead`, fatal: false, code: 'fallback' }));
    job.agent = used.agent; job.profile = used.profile; job.harness = session.adapter.id; job.status = 'running'; job.session = session;
    this.emit('job', job);

    const hooks = hooksFor(session.resolved.profile, { agent: used.agent, profile: used.profile });
    const pre = await hooks.beforeTurn(job.text);
    if (pre.block) { this.record(job, ev('error', { message: pre.reason, fatal: true })); return job.finish({ ok: false, text: '', stopReason: 'blocked', error: pre.reason }); }

    if (this.cancelledBeforeStart?.has(job.id)) { job.status = 'cancelled'; return job.finish({ ok: false, text: '', stopReason: 'cancelled' }); }
    const stream = session.send(pre.text);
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
    if (stopReason === 'cancelled') job.status = 'cancelled';
    const ok = !fatal && stopReason !== 'error' && stopReason !== 'cancelled';
    hooks.afterTurn({ ok, text, stopReason });
    job.finish({ ok, text, stopReason, error: fatal || undefined });
  }

  /** A harness asks for approval: profile hooks first (they can refuse), then the person. */
  async onApproval(job, session, hooks, e) {
    if (hooks.has('beforeTool')) {
      const v = await hooks.beforeTool({ name: e.tool, title: e.title, input: e.detail });
      if (!v.allow) { session.answer(e.id, false); this.record(job, ev('error', { message: `refused by a rule: ${v.reason}`, fatal: false, code: 'hook' })); return; }
    }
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
    const queued = this.queue.indexOf(job);
    if (queued >= 0) { this.queue.splice(queued, 1); job.status = 'cancelled'; job.finish({ ok: false, text: '', stopReason: 'cancelled' }); return true; }
    if (job.session) { job.status = 'cancelled'; job.session.cancel(); return true; }
    (this.cancelledBeforeStart ||= new Set()).add(job.id);
    return true;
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
