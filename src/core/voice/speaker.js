// JARVIS's voice through the LiveKit agent, in the shape the orchestrator expects from Speaker.
//
// Sentences that follow each other go to the agent as one utterance, so Kokoro makes the next sentence
// while the last one plays. The utterance closes once JARVIS has nothing more to say for now: soon
// after the brain finishes, or after a long gap while it works.
//
// events: 'start', 'finish', 'level' (0..1), 'interrupted' (the user talked over it)
const EventEmitter = require('events');
const { log, clean } = require('../util');

const CLOSE_IDLE_MS = 300;     // the brain is done: close the utterance this long after its last sentence
const CLOSE_GAP_MS = 2500;     // the brain is still working: close it after this long without a sentence

class LiveKitSpeaker extends EventEmitter {
  constructor(cfg, stack, audio) {
    super();
    this.cfg = cfg;
    this.stack = stack;
    this.audio = audio;
    this.n = 0;
    this.open = null;            // the utterance being written: { id, last }
    this.pending = new Set();    // utterances the agent hasn't finished saying
    this.started = false;        // 'start' sent for this stretch of speech
    this.active = false;         // something was given to say and 'finish' hasn't been sent
    this.busy = () => false;     // the orchestrator says whether the brain is still answering
    stack.on('event', (ev) => {
      if (ev.type === 'agent' && ev.state === 'speaking' && this.pending.size && !this.started) { this.started = true; this.emit('start'); }
      if (ev.type === 'said') this.said(String(ev.id), !!ev.interrupted);
    });
    // The agent left (it crashed, or JARVIS is stopping): nothing in flight will be said.
    stack.on('agent', (here) => { if (!here && this.pending.size) { this.pending.clear(); this.open = null; this.finishIfDone(); } });
    audio.on('lk-voice-level', (v) => this.emit('level', v));
    this.tick = setInterval(() => this.maybeClose(), 100).unref();
    this.sendVoice();
  }

  get isSpeaking() { return this.pending.size > 0; }
  get label() { return `kokoro ${this.cfg.kokoroVoice} · livekit`; }
  get volume() { const v = Number(this.cfg.voiceVolume); return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1; }

  setBusy(fn) { this.busy = fn; }
  sendVoice() { this.stack.setVoice(this.cfg.kokoroVoice || 'bm_george', Number(this.cfg.kokoroSpeed) || 1); this.audio.send({ type: 'lk-volume', v: this.volume }); }

  speak(sentence) {
    const s = clean(sentence);
    if (!s) return;
    if (this.cfg.voiceMuted) { this.silent(s); return; }
    this.active = true;
    if (!this.open) {
      this.open = { id: `s${++this.n}`, last: 0 };
      this.pending.add(this.open.id);
    }
    this.open.last = Date.now();
    if (!this.stack.send({ type: 'say', id: this.open.id, text: s })) {
      log(`tts: the voice agent isn't connected, not saying '${s.slice(0, 50)}'`);
      this.pending.delete(this.open.id);
      this.open = null;
      this.blip();
    }
  }

  maybeClose() {
    const o = this.open;
    if (!o) return;
    const quiet = Date.now() - o.last;
    if (quiet >= CLOSE_GAP_MS || (quiet >= CLOSE_IDLE_MS && !this.busy())) {
      this.open = null;
      if (!this.stack.send({ type: 'say', id: o.id, end: true })) { this.pending.delete(o.id); this.finishIfDone(); }
    }
  }

  said(id, interrupted) {
    if (!this.pending.delete(id)) return;
    if (this.open && this.open.id === id) this.open = null;
    if (interrupted) {
      log('tts: interrupted by the user');
      // Whatever else was queued belonged to the reply the user just cut off.
      this.drop();
      this.emit('interrupted');
    }
    this.finishIfDone();
  }

  finishIfDone() {
    if (this.pending.size || this.open || !this.active) return;
    this.active = false;
    this.started = false;
    this.emit('level', 0);
    this.emit('finish');
  }

  /** Nothing can be said: a turn still starts and ends, so everything waiting on the voice carries on. */
  blip() {
    this.active = true;
    if (!this.started) { this.started = true; this.emit('start'); }
    clearTimeout(this.blipTimer);
    this.blipTimer = setTimeout(() => this.finishIfDone(), 250);
  }

  silent(s) {
    log(`tts: muted, not saying '${s.slice(0, 50)}'`);
    this.blip();
  }

  drop() {
    this.open = null;
    this.pending.clear();
    this.stack.send({ type: 'stop' });
  }

  stop() {
    this.drop();
    this.finishIfDone();
  }

  reconfigure() { this.stop(); this.sendVoice(); }
  applyVolume() {
    this.audio.send({ type: 'lk-volume', v: this.volume });
    if (this.cfg.voiceMuted && this.isSpeaking) this.stop();
  }
  shutdown() { clearInterval(this.tick); }
}

module.exports = { LiveKitSpeaker };
