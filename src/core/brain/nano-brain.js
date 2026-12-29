// The frontline on Chrome's built-in Gemini Nano. Nano runs in the Jarvis window (web/nano.js, Chrome's
// Prompt API), so this brain sends each turn to the page and turns the streamed reply into the usual brain
// events: sentences to speak, done. Nano can't use tools: for real work it says one sentence and a line
// "HANDOFF: <task>", which becomes a 'handoff' event: the orchestrator gives the task to the default
// background agent.
const EventEmitter = require('events');
const { log } = require('../util');
const { SentenceSplitter, fill, read } = require('./common');

let hub = null, found = null;
/** The server hands over its hub (src/core/hub.js) and what it found here, before any Nano brain is made. */
function attach(h, f) { hub = h; found = f; }

class NanoBrain extends EventEmitter {
  constructor(cfg) {
    super();
    this.cfg = cfg;
    this.label = 'gemini nano · in chrome';
    this.isBusy = false;
    this.isReady = true;
    this.turn = 0;
    this.splitter = new SentenceSplitter((s) => this.emit('sentence', s), (c) => this.emit('canvas', c));
    this.onMsg = (m) => this.fromPage(m);
    if (hub) hub.on('nano', this.onMsg);
  }

  system() {
    let t = fill(read('nano.md', 'You are Jarvis, a concise spoken assistant.'), this.cfg);
    if (this.cfg.userName) t += `\nThe user's name is ${this.cfg.userName}.`;
    return t;
  }

  warmUp() { setTimeout(() => this.emit('ready', 0), 0); }

  /** A brain for while Nano can't answer (not downloaded yet): its events pass through as this one's. */
  fallbackBrain() {
    if (this.fb !== undefined) return this.fb;
    const brains = require('./index');
    const kind = found ? brains.fallbackKind(this.cfg, found) : null;
    this.fb = kind ? brains.makeKind(this.cfg, found, kind) : null;
    if (this.fb) {
      log(`brain: nano not ready; answering with ${this.fb.label} meanwhile`);
      for (const ev of ['sentence', 'canvas', 'delta', 'tool', 'task', 'progress', 'job-result', 'handoff']) this.fb.on(ev, (...a) => this.emit(ev, ...a));
      this.fb.on('done', (...a) => { this.isBusy = false; this.emit('done', ...a); });
    }
    return this.fb;
  }

  ask(prompt) {
    if (this.isBusy) this.cancel();
    this.lastPrompt = prompt;
    if (!hub || !hub.visible) { setImmediate(() => this.emit('done', 'Gemini Nano runs in the Jarvis window. Open it, and ask again.', true)); return; }
    this.isBusy = true;
    this.id = `n${++this.turn}`; this.viaFallback = false;
    this.text = ''; this.held = ''; this.handoff = '';
    this.splitter.reset();
    log(`brain: nano asked '${String(prompt).split('\n')[0].slice(0, 80)}'`);
    hub.broadcast({ ch: 'nano', m: { op: 'ask', id: this.id, system: this.system(), prompt: String(prompt).slice(0, 6000) } });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.isBusy) this.finish('Gemini Nano did not answer.', true); }, 90000);
  }

  fromPage(m) {
    if (!m || m.id !== this.id || !this.isBusy) return;
    if (m.op === 'delta') this.push(String(m.text || ''));
    else if (m.op === 'done') this.finish(this.text, false);
    else if (m.op === 'error') {
      // Nano isn't on this computer yet: the fallback answers, if there is one.
      const fb = m.unavailable && this.fallbackBrain();
      if (fb) { clearTimeout(this.timer); this.isBusy = true; this.viaFallback = true; fb.ask(this.lastPrompt); return; }
      this.finish(String(m.text || 'Gemini Nano failed.'), true);
    }
  }

  /** Streamed text: the HANDOFF line is kept out of the speech. */
  push(delta) {
    this.text += delta;
    this.held += delta;
    const at = this.held.search(/(^|\n)\s*HANDOFF:/);
    if (at >= 0) { const before = this.held.slice(0, at); if (before) this.splitter.push(before); this.handoff += this.held.slice(at); this.held = ''; return; }
    if (this.handoff) { this.handoff += delta; this.held = ''; return; }
    // Hold back a partial line that may turn out to be the HANDOFF line.
    const nl = this.held.lastIndexOf('\n');
    const tail = this.held.slice(nl + 1);
    if (/^\s*H?A?N?D?O?F?F?:?$/i.test(tail) && tail.trim()) { const out = this.held.slice(0, nl + 1); if (out) this.splitter.push(out); this.held = tail; return; }
    this.splitter.push(this.held); this.held = '';
    this.emit('delta', delta);
  }

  finish(text, isError) {
    clearTimeout(this.timer);
    if (!this.isBusy) return;
    this.isBusy = false;
    if (this.held && !/^\s*HANDOFF/i.test(this.held)) this.splitter.push(this.held);
    this.held = '';
    this.splitter.flush(true);
    const task = (this.handoff.match(/HANDOFF:\s*([\s\S]+)/) || [])[1];
    if (!isError && task && task.trim()) this.emit('handoff', task.trim().slice(0, 4000));
    this.emit('done', isError ? text : text.replace(/\n?\s*HANDOFF:[\s\S]*$/, '').trim(), !!isError);
  }

  cancel() {
    if (this.viaFallback && this.fb) { this.viaFallback = false; this.fb.cancel(); return; }
    if (!this.isBusy) return;
    if (hub) hub.broadcast({ ch: 'nano', m: { op: 'cancel', id: this.id } });
    this.isBusy = false;
    clearTimeout(this.timer);
    this.splitter.reset();
    this.emit('done', '', false, true);
  }

  reset() { this.cancel(); if (hub) hub.broadcast({ ch: 'nano', m: { op: 'reset' } }); }
  reconfigure() {}
  contextInfo() { return { summary: '', rolledAt: 0, lines: 0, tokens: 0, limit: 0, rolling: false }; }
  dispose() { this.cancel(); if (hub) hub.off('nano', this.onMsg); this.removeAllListeners(); }
}

module.exports = { NanoBrain, attach };
