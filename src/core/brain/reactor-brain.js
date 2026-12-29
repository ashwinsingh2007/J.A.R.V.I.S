// A JARVIS brain that runs on a Reactor agent, so an assistant can think with Codex, Gemini CLI, OpenCode,
// Hermes, OpenClaw, Amp or the built-in loop, not only Claude Code. Reactor's events become the brain events
// the orchestrator already handles: sentences to speak, tool steps, background jobs, done. Approvals go
// through Reactor's 'approval' event (after hooks), which main.js turns into the HUD card and spoken question.

const EventEmitter = require('events');
const { log } = require('../util');
const { SentenceSplitter, systemPrompt } = require('./common');
const host = require('../reactor-host');

class ReactorBrain extends EventEmitter {
  constructor(cfg) {
    super();
    this.cfg = cfg;
    this.agent = cfg.reactorAgent;
    this.isBusy = false;
    this.isReady = true;
    this.job = null;
    this.splitter = new SentenceSplitter((s) => this.emit('sentence', s), (c) => this.emit('canvas', c));
    this.label = `reactor · ${this.agent}`;
    this.onEvent = (job, e) => { if (this.job && job.id === this.job.id) this.handle(job, e); };
    host.get().on('event', this.onEvent);
    host.setModel(this.agent, cfg.reactorModel || '');
    this.persona();
  }

  persona() {
    host.setPersona(this.agent, systemPrompt(this.cfg, 'You are running on another agent harness. Speak your answers: short, plain sentences, no lists of links. Before anything that sends, posts, deletes or pays, ask the user first.'));
  }

  warmUp() { setTimeout(() => this.emit('ready', 0), 0); }
  reconfigure() { this.persona(); }
  contextInfo() { return { summary: '', rolledAt: 0, lines: 0, tokens: 0, limit: 0, rolling: false }; }

  ask(prompt) {
    if (this.isBusy) this.cancel();
    this.isBusy = true;
    this.text = '';
    this.cancelled = false;
    this.splitter.reset();
    this.job = host.get().run({ agent: this.agent, text: prompt });
    log(`brain: reactor ${this.agent} asked '${String(prompt).split('\n')[0].slice(0, 80)}'`);
    const job = this.job;
    job.done.then((r) => {
      if (this.job !== job) return;
      this.isBusy = false;
      this.job = null;
      this.splitter.flush(true);
      if (r.stopReason === 'cancelled' || this.cancelled) { this.emit('done', '', false, true); return; }
      this.emit('done', r.ok ? r.text : r.error || `${this.agent} couldn't finish that.`, !r.ok);
    });
  }

  handle(job, e) {
    switch (e.type) {
      case 'text.delta': this.text += e.text; this.emit('delta', e.text); this.splitter.push(e.text); break;
      case 'tool.started': this.emit('tool', { name: e.name, summary: `${job.harness}: ${e.title || e.name}`.slice(0, 120) }); break;
      case 'job.started': this.emit('task', { id: e.id, description: e.title, status: 'running' }); break;
      case 'job.progress': this.emit('progress', { id: e.id, step: e.text, tools: 0 }); break;
      case 'job.finished': this.emit('task', { id: e.id, description: '', status: e.ok ? 'completed' : 'failed' }); break;
      // Approvals aren't raised from here: Reactor raises them after the profile's hooks (main.js shows them).
      case 'error': if (!e.fatal) log(`brain: reactor ${this.agent}: ${e.message}`); break;
      default: break;
    }
  }

  cancel() {
    if (!this.job) return;
    this.cancelled = true;
    this.splitter.reset();
    host.get().cancel(this.job.id);
  }

  reset() { this.cancel(); host.setPersona(this.agent, `${Date.now()}`); this.persona(); }

  dispose() {
    this.cancel();
    host.get().off('event', this.onEvent);
    this.removeAllListeners();
  }
}

module.exports = { ReactorBrain };
