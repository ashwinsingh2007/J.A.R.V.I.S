// Smart end of speech: has the user finished, or only paused for thought?
//
// The ears pass the raw microphone audio (16 kHz mono s16le, ~100 ms chunks) while JARVIS is awake.
// This keeps the last few seconds, and when the user goes quiet the wake listener asks predict():
// a small on-device model (Smart Turn v3 by Daily / Pipecat, BSD-2-Clause, 8 MB) hears how the
// sentence ended, not only the words, and answers with the chance that the turn is over. It runs in a
// Python worker (scripts/turn_server.py) next to Kokoro's, using the same venv, so nothing new is
// installed. The model is downloaded once and checked against a fixed hash.
//
// Nothing here is required: no model, no Python, a crash or a slow answer and the listener falls back
// to its timer (commandSilenceSeconds), as before.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const EventEmitter = require('events');
const { log, env, jsonLines, paths } = require('./util');

const MODEL = {
  file: 'smart-turn-v3.2-cpu.onnx',
  url: 'https://huggingface.co/pipecat-ai/smart-turn-v3/resolve/f766f81d3cfdf7737ac64aad813d91bbfd56bf93/smart-turn-v3.2-cpu.onnx',
  sha256: '2bb026316b14a660486a75b1733cd3fbab8c2fd0314dc9af7be49f8cca967e4f',
  bytes: 8679182,
};
const RATE = 16000;
const KEEP_SECONDS = 10;          // audio kept; the model hears at most the last 8 s
const MAX_SECONDS = 8;
const PREROLL_SECONDS = 1.5;      // the recogniser's first words arrive this long after the speech starts
const LOUD = 0.02;                // the ears' level scale (RMS × 8): about -52 dBFS, as in SoundGate.swift

class Turn extends EventEmitter {
  /** opts (for tests): python, script, model, spawn, download (fn), timeoutMs */
  constructor(cfg, opts = {}) {
    super();
    this.cfg = cfg;
    this.opts = opts;
    this.proc = null;
    this.ready = false;
    this.jobs = new Map();
    this.chunks = [];               // { at (ms), samples: Int16Array, loud: bool }
    this.samples = 0;
    this.segmentAt = 0;
    this.lastLoudAt = 0;
    this.failures = 0;
  }

  get wanted() { return this.cfg.endOfSpeech !== 'timer'; }
  get modelPath() { return this.opts.model || path.join(paths.models, MODEL.file); }
  get label() { return this.ready ? 'smart turn' : ''; }

  /** Start the worker (downloading the model first if needed). Safe to call often. */
  async start() {
    if (!this.wanted || this.proc || this.starting) return;
    this.starting = true;
    try {
      const python = this.opts.python || paths.python;
      const script = this.opts.script || path.join(paths.scripts, 'turn_server.py');
      if (!fs.existsSync(python) || !fs.existsSync(script)) { log('turn: no Python venv (run ./setup.sh); using the pause timer'); return; }
      if (!fs.existsSync(this.modelPath)) await (this.opts.download || downloadModel)(this.modelPath);
      if (!this.wanted || this.proc) return;
      const p = (this.opts.spawn || spawn)(python, ['-u', script, '--model', this.modelPath], { env: env(), stdio: ['pipe', 'pipe', 'pipe'] });
      this.proc = p;
      const t0 = Date.now();
      jsonLines(p.stdout, (o) => this.onWorker(o, t0));
      p.stderr.on('data', (d) => log(`turn stderr: ${String(d).trim().slice(0, 200)}`));
      p.on('error', (e) => log(`turn: worker failed to start (${e.message})`));
      p.on('exit', (code, sig) => {
        if (this.proc !== p) return;
        log(`turn: worker exited (${code ?? sig}); using the pause timer`);
        this.proc = null;
        this.ready = false;
        for (const j of this.jobs.values()) j.reject(new Error('turn worker exited'));
        this.jobs.clear();
        this.emit('ready', false);
      });
    } catch (e) {
      log(`turn: smart end of speech unavailable (${e.message}); using the pause timer`);
    } finally {
      this.starting = false;
    }
  }

  stop() {
    const p = this.proc;
    this.proc = null;
    if (this.ready) { this.ready = false; this.emit('ready', false); }
    for (const j of this.jobs.values()) j.reject(new Error('turn worker stopped'));
    this.jobs.clear();
    if (p) try { p.kill(); } catch {}
  }

  onWorker(o, t0) {
    if (o.ready) {
      this.ready = true;
      this.failures = 0;
      log(`turn: smart end of speech ready (model ${o.load_ms} ms, started in ${Date.now() - t0} ms)`);
      this.emit('ready', true);
      return;
    }
    const j = this.jobs.get(o.id);
    if (!j) return;
    this.jobs.delete(o.id);
    if (o.ok) j.resolve({ p: o.p, ms: o.ms }); else j.reject(new Error(o.error || 'turn failed'));
  }

  // ---------- audio ----------

  /** One chunk of microphone audio from the ears (base64 s16le). */
  push(b64, now = Date.now()) {
    const buf = Buffer.from(b64, 'base64');
    const samples = new Int16Array(buf.buffer, buf.byteOffset, buf.length >> 1);
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    const level = samples.length ? Math.min(1, Math.sqrt(sum / samples.length) / 32768 * 8) : 0;
    const loud = level >= LOUD;
    if (loud) this.lastLoudAt = now;
    this.chunks.push({ at: now, samples: Int16Array.from(samples), loud });
    this.samples += samples.length;
    while (this.chunks.length > 1 && this.samples - this.chunks[0].samples.length >= KEEP_SECONDS * RATE) this.samples -= this.chunks.shift().samples.length;
  }

  /** A command starts being heard: the audio the model hears starts a little before it. */
  mark(now = Date.now()) { this.segmentAt = now - PREROLL_SECONDS * 1000; }

  /** Seconds since the microphone last heard something above the noise floor. */
  quietFor(now = Date.now()) { return this.lastLoudAt ? (now - this.lastLoudAt) / 1000 : Infinity; }

  /** Has fresh audio arrived lately? Without it (the ears never sent any) the model can't be asked. */
  hasAudio(now = Date.now()) { return this.chunks.length > 0 && now - this.chunks[this.chunks.length - 1].at < 1000; }

  /** The audio of the current command, at most the last 8 s. */
  segment() {
    const parts = [];
    let n = 0;
    for (let i = this.chunks.length - 1; i >= 0 && n < MAX_SECONDS * RATE; i--) {
      const c = this.chunks[i];
      if (c.at < this.segmentAt) break;
      parts.unshift(c.samples);
      n += c.samples.length;
    }
    const out = new Int16Array(Math.min(n, MAX_SECONDS * RATE));
    let o = out.length;
    for (let i = parts.length - 1; i >= 0 && o > 0; i--) {
      const s = parts[i];
      const take = Math.min(s.length, o);
      out.set(s.subarray(s.length - take), o - take);
      o -= take;
    }
    return out;
  }

  /**
   * Chance (0..1) that the user has finished: { p, ms }. Rejects when the worker isn't ready, fails
   * or takes longer than timeoutMs; the caller then uses the timer.
   */
  predict(timeoutMs = this.opts.timeoutMs || 600) {
    if (!this.ready || !this.proc) return Promise.reject(new Error('turn model not ready'));
    const pcm = this.segment();
    if (pcm.length < RATE / 4) return Promise.reject(new Error('not enough audio'));
    const id = Math.random().toString(36).slice(2);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.jobs.delete(id); this.failed(); reject(new Error(`turn model took over ${timeoutMs} ms`)); }, timeoutMs);
      this.jobs.set(id, {
        resolve: (r) => { clearTimeout(timer); this.failures = 0; resolve(r); },
        reject: (e) => { clearTimeout(timer); this.failed(); reject(e); },
      });
      try {
        this.proc.stdin.write(JSON.stringify({ id, pcm: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64') }) + '\n');
      } catch (e) { this.jobs.delete(id); clearTimeout(timer); this.failed(); reject(e); }
    });
  }

  /** Three failures in a row: stop asking until the worker is restarted, so every turn isn't slowed. */
  failed() {
    if (++this.failures >= 3 && this.proc) { log('turn: model failing repeatedly; stopping it, using the pause timer'); this.stop(); }
  }
}

let downloading = null;
/** Download the model once, check its hash, then move it into place. */
function downloadModel(dest, { url = MODEL.url, sha256 = MODEL.sha256, fetchFn = fetch } = {}) {
  if (downloading) return downloading;
  downloading = (async () => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    try {
      const st = fs.statfsSync(path.dirname(dest));
      if (st.bavail * st.bsize < 100 * 1024 * 1024) throw new Error('less than 100 MB of disk free');
    } catch (e) { if (/disk free/.test(e.message)) throw e; }
    log(`turn: downloading the end-of-speech model (${(MODEL.bytes / 1e6).toFixed(1)} MB, once)`);
    const r = await fetchFn(url, { signal: AbortSignal.timeout(120000) });
    if (!r.ok) throw new Error(`model download failed: HTTP ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    const got = crypto.createHash('sha256').update(buf).digest('hex');
    if (got !== sha256) throw new Error(`model download didn't match its hash (got ${got.slice(0, 12)}…)`);
    const tmp = `${dest}.${process.pid}.part`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, dest);
    log('turn: end-of-speech model downloaded and verified');
  })().finally(() => { downloading = null; });
  return downloading;
}

module.exports = { Turn, downloadModel, MODEL };
