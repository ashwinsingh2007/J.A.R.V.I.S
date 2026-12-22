// Smart end of speech (src/main/turn.js and its use in src/main/wake.js).
//
// The model tests use real recordings (test/fixtures/turn) and the real model; they are skipped when
// the venv or models/smart-turn-v3.2-cpu.onnx is missing (./setup.sh installs both). The listener
// tests use a scripted model, so they check the timing rules exactly.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-turn-'));
process.env.JARVIS_STATE_DIR = STATE;
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const require = createRequire(import.meta.url);
const C = require('../../src/main/config');
const util = require('../../src/main/util');
util.initPaths(ROOT);
const { Turn, downloadModel, MODEL } = require('../../src/main/turn');
const { Wake } = require('../../src/main/wake');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Every Turn a test makes is stopped at the end, even when an assertion fails first.
const made = [];
const track = (t) => { made.push(t); return t; };
after(() => { for (const t of made) t.stop(); });
const FIX = path.join(ROOT, 'test/fixtures/turn');
const MODEL_PATH = path.join(ROOT, 'models', MODEL.file);
const haveModel = fs.existsSync(MODEL_PATH) && fs.existsSync(util.paths.python);

/** 16-bit mono WAV → Int16Array. */
function readWav(file) {
  const b = fs.readFileSync(file);
  let o = 12;
  while (o < b.length) {
    const id = b.toString('ascii', o, o + 4), size = b.readUInt32LE(o + 4);
    if (id === 'data') return new Int16Array(b.buffer.slice(b.byteOffset + o + 8, b.byteOffset + o + 8 + size));
    o += 8 + size + (size & 1);
  }
  throw new Error(`no data in ${file}`);
}
/** A quiet room: noise around -60 dBFS. */
const room = (seconds) => Int16Array.from({ length: Math.round(seconds * 16000) }, () => Math.round((Math.random() - 0.5) * 66));
const join = (...parts) => { const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const b64 = (s) => Buffer.from(s.buffer, s.byteOffset, s.byteLength).toString('base64');

/** Hand audio to a Turn in 100 ms chunks, as the ears do, with timestamps ending now. */
function pushAll(turn, samples, now = Date.now()) {
  const n = Math.ceil(samples.length / 1600);
  for (let i = 0; i < n; i++) turn.push(b64(samples.subarray(i * 1600, (i + 1) * 1600)), now - (n - 1 - i) * 100);
}

function fakeEars() {
  const e = new EventEmitter();
  e.pcm = [];
  return Object.assign(e, { setAwake() {}, armed() {}, reset() {}, mute() {}, wantPcm(reason, on) { e.pcm.push([reason, on]); } });
}

/** A scripted model: answer(callNumber) gives p, an Error, or a promise of either. */
function fakeTurn(cfg, answer) {
  const t = new EventEmitter();
  Object.defineProperty(t, 'wanted', { get: () => cfg.endOfSpeech !== 'timer' });
  return Object.assign(t, {
    ready: true, label: 'smart turn', calls: 0, started: 0, stopped: 0, marks: 0,
    hasAudio: () => true, quietFor: () => 10, mark() { this.marks++; },
    start() { this.started++; }, stop() { this.stopped++; },
    async predict() {
      this.calls++;
      const p = await answer(this.calls);
      if (p instanceof Error) throw p;
      return { p, ms: 3 };
    },
  });
}

function listener(cfgPatch, answer) {
  const cfg = { ...C.DEFAULTS, endOfSpeech: 'smart', ...cfgPatch };
  const ears = fakeEars();
  const turn = fakeTurn(cfg, answer);
  const w = new Wake(cfg, ears, turn);
  w.setConversation(true);
  const sent = [];
  w.on('command', (c) => sent.push({ c, at: Date.now() }));
  return { cfg, ears, turn, w, sent };
}

describe('the model, on real recordings', { skip: !haveModel && 'no venv or model (run ./setup.sh)', timeout: 120000 }, () => {
  let turn;
  const ready = async () => {
    if (turn) return turn;
    turn = track(new Turn({ endOfSpeech: 'smart' }));
    const up = new Promise((r) => turn.once('ready', r));
    turn.start();
    await up;
    return turn;
  };
  const ask = async (samples) => {
    const t = await ready();
    t.chunks = []; t.samples = 0;
    const now = Date.now();
    t.mark(now - samples.length / 16);
    pushAll(t, samples, now);
    return (await t.predict(5000)).p;
  };

  for (const n of [1, 2, 3]) {
    test(`finished sentence ${n} + 0.3 s of quiet: finished`, async () => {
      const p = await ask(join(readWav(`${FIX}/finished-${n}.wav`), room(0.3)));
      assert.ok(p > 0.5, `p=${p}`);
    });
    test(`unfinished sentence ${n} + 0.3 s of quiet: still talking`, async () => {
      const p = await ask(join(readWav(`${FIX}/unfinished-${n}.wav`), room(0.3)));
      assert.ok(p < 0.5, `p=${p}`);
    });
    test(`unfinished sentence ${n} + a 1.8 s pause for thought: still talking (the timer would have sent it at 1.5 s)`, async () => {
      const p = await ask(join(readWav(`${FIX}/unfinished-${n}.wav`), room(1.8)));
      assert.ok(p < 0.5, `p=${p}`);
    });
  }

  test('an answer takes well under the time it saves', async () => {
    const t = await ready();
    const ms = [];
    for (let i = 0; i < 5; i++) { const s = Date.now(); await ask(join(readWav(`${FIX}/finished-2.wav`), room(0.3))); ms.push(Date.now() - s); }
    ms.sort((a, b) => a - b);
    assert.ok(ms[2] < 250, `median ${ms[2]} ms`);
    t.stop();
  });

  test('in the listener, in real time: a finished sentence goes as soon as it ends, a pause for thought waits for the rest', async () => {
    const cfg = { ...C.DEFAULTS, endOfSpeech: 'smart', commandSilenceSeconds: 1.5 };
    const ears = fakeEars();
    const t = track(new Turn(cfg));
    const up = new Promise((r) => t.once('ready', r));
    const w = new Wake(cfg, ears, t);
    ears.on('pcm', (x) => t.push(x));
    w.setConversation(true);
    await up;
    const sent = [];
    w.on('command', (c) => sent.push({ c, at: Date.now() }));
    // Real-time playback: 100 ms chunks, the words arriving as a recogniser would send them.
    // Each text is sent 0.3 s after its last word was spoken, as Apple's recogniser does.
    const play = async (samples, words = [], lag = 0.3) => {
      const n = Math.ceil(samples.length / 1600);
      const due = words.map(([at, text]) => ({ at: at + lag, text }));
      for (let i = 0; i < n; i++) {
        ears.emit('pcm', b64(samples.subarray(i * 1600, (i + 1) * 1600)));
        const sec = (i + 1) / 10;
        while (due.length && due[0].at <= sec) ears.emit('text', due.shift().text, false);
        await sleep(100);
      }
    };
    // finished-3: speech from 0.6 s to 2.8 s ("My keyboard is typing the wrong characters"), then quiet.
    const fin = readWav(`${FIX}/finished-3.wav`);
    const END = 2.8;
    const t0 = Date.now();
    await play(join(fin, room(1.6)), [[1.2, 'my keyboard is'], [2.0, 'my keyboard is typing the wrong'], [END, 'my keyboard is typing the wrong characters']]);
    assert.deepEqual(sent.map((s) => s.c), ['my keyboard is typing the wrong characters']);
    const after = (sent[0].at - t0) / 1000 - END;
    assert.ok(after < 1.4, `sent ${after.toFixed(2)} s after the speech ended (the timer: 0.3 + 1.5 = 1.8 s)`);

    sent.length = 0;
    // unfinished-3: "So how does…", speech all the way to its end at 3.0 s; then a 2 s pause for thought.
    const part = readWav(`${FIX}/unfinished-3.wav`);
    await play(join(part, room(2.0)), [[1.5, 'so how'], [3.0, 'so how does']]);
    assert.equal(sent.length, 0, `not sent during a 2 s pause for thought (got ${JSON.stringify(sent.map((s) => s.c))})`);
    // The user goes on after the pause: the new words arrive as they speak.
    await play(join(fin, room(1.6)), [[1.2, 'so how does my keyboard is'], [2.0, 'so how does my keyboard is typing the wrong'], [END, 'so how does my keyboard is typing the wrong characters']]);
    assert.deepEqual(sent.map((s) => s.c), ['so how does my keyboard is typing the wrong characters']);
    t.stop();
  });
});

describe('the listener with smart end of speech', () => {
  test('a finished sentence is sent about 0.35 s after the last word, not after the 1.5 s timer', async () => {
    const { turn, ears, sent } = listener({ commandSilenceSeconds: 1.5 }, () => 0.93);
    const t0 = Date.now();
    ears.emit('text', 'what is the weather today', false);
    await sleep(700);
    assert.deepEqual(sent.map((s) => s.c), ['what is the weather today']);
    assert.ok(sent[0].at - t0 >= 330 && sent[0].at - t0 < 600, `${sent[0].at - t0} ms`);
    assert.equal(turn.calls, 1);
    assert.equal(turn.marks, 1, 'the audio for the model starts with the command');
  });

  test('a pause for thought longer than 1.5 s is not cut off; the words after it join the same command', async () => {
    let finished = false;
    const { ears, sent } = listener({ commandSilenceSeconds: 1.5 }, () => (finished ? 0.95 : 0.08));
    ears.emit('text', 'remind me to call mom', false);
    await sleep(2200);
    assert.equal(sent.length, 0, 'still listening after 2.2 s');
    finished = true;
    ears.emit('text', 'remind me to call mom tomorrow at five', false);
    await sleep(600);
    assert.deepEqual(sent.map((s) => s.c), ['remind me to call mom tomorrow at five']);
  });

  test('if the model keeps hearing a pause, the command still goes after 3 s', async () => {
    const { ears, sent } = listener({}, () => 0.1);
    const t0 = Date.now();
    ears.emit('text', 'open the project notes', false);
    await sleep(3800);
    assert.equal(sent.length, 1);
    const s = (sent[0].at - t0) / 1000;
    assert.ok(s >= 2.9 && s < 3.7, `${s} s`);
  });

  test('after a word like "and" it waits up to pauseGraceSeconds instead', async () => {
    const { ears, sent } = listener({ pauseGraceSeconds: 4 }, () => 0.1);
    const t0 = Date.now();
    ears.emit('text', 'buy milk and', false);
    await sleep(3400);
    assert.equal(sent.length, 0, 'not at 3 s');
    await sleep(1400);
    assert.equal(sent.length, 1);
    assert.ok((sent[0].at - t0) / 1000 >= 3.9, `${(sent[0].at - t0) / 1000} s`);
  });

  test('a model that fails falls back to the timer, counted from the last word', async () => {
    const { ears, sent, turn } = listener({ commandSilenceSeconds: 1 }, () => new Error('worker exited'));
    const t0 = Date.now();
    ears.emit('text', 'play some jazz', false);
    await sleep(800);
    assert.equal(sent.length, 0);
    await sleep(500);
    assert.deepEqual(sent.map((s) => s.c), ['play some jazz']);
    const s = (sent[0].at - t0) / 1000;
    assert.ok(s >= 0.95 && s < 1.25, `${s} s`);
    assert.equal(turn.calls, 1);
  });

  test('no model (not ready, or no audio from the ears): the timer, and the model is never asked', async () => {
    for (const broken of [(t) => { t.ready = false; }, (t) => { t.hasAudio = () => false; }]) {
      const { ears, sent, turn } = listener({ commandSilenceSeconds: 0.8 }, () => 0.99);
      broken(turn);
      const t0 = Date.now();
      ears.emit('text', 'read me the news', false);
      await sleep(600);
      assert.equal(sent.length, 0, 'not before the timer');
      await sleep(400);
      assert.equal(sent.length, 1);
      assert.ok(sent[0].at - t0 >= 780, `${sent[0].at - t0} ms`);
      assert.equal(turn.calls, 0);
    }
  });

  test('a late answer about words that have since grown is ignored', async () => {
    const { ears, sent, turn } = listener({}, (n) => (n === 1 ? sleep(400).then(() => 0.99) : 0.99));
    ears.emit('text', 'send an email', false);
    await sleep(450);                       // the first answer is still on its way…
    ears.emit('text', 'send an email to priya', false);
    await sleep(900);
    assert.deepEqual(sent.map((s) => s.c), ['send an email to priya']);
    assert.ok(turn.calls >= 2);
  });

  test('the "End of speech" setting: Timer uses the pause and stops the model; Smart starts it again', async () => {
    const { cfg, ears, turn, w, sent } = listener({ commandSilenceSeconds: 0.8 }, () => 0.99);
    assert.equal(turn.started, 1, 'started on waking');
    assert.deepEqual(ears.pcm.at(-1), ['turn', true], 'audio on for the model');
    cfg.endOfSpeech = 'timer';
    w.syncTurn();
    assert.equal(turn.stopped, 1);
    assert.deepEqual(ears.pcm.at(-1), ['turn', false], 'audio off');
    const t0 = Date.now();
    ears.emit('text', 'turn on the lights', false);
    await sleep(1000);
    assert.equal(sent.length, 1);
    assert.ok(sent[0].at - t0 >= 780, `timer: ${sent[0].at - t0} ms`);
    assert.equal(turn.calls, 0);
    cfg.endOfSpeech = 'smart';
    w.syncTurn();
    assert.equal(turn.started, 2);
    assert.deepEqual(ears.pcm.at(-1), ['turn', true]);
    const t1 = Date.now();
    ears.emit('text', 'turn off the lights', false);
    await sleep(700);
    assert.equal(sent.length, 2);
    assert.ok(sent[1].at - t1 < 600, `smart: ${sent[1].at - t1} ms`);
  });

  test('asleep, the model is neither started nor fed', () => {
    const cfg = { ...C.DEFAULTS, endOfSpeech: 'smart' };
    const ears = fakeEars();
    const turn = fakeTurn(cfg, () => 0.9);
    const w = new Wake(cfg, ears, turn);
    w.setConversation(false);
    assert.equal(turn.started, 0);
    assert.deepEqual(ears.pcm, [['turn', false]]);
  });

  test('"over" mode is unchanged: only "…over" sends, and the model is never asked', async () => {
    const { ears, sent, turn } = listener({ requireEndWord: true }, () => 0.99);
    ears.emit('text', 'write a haiku about rain', false);
    await sleep(1200);
    assert.equal(sent.length, 0);
    ears.emit('text', 'write a haiku about rain over', false);
    await sleep(800);
    assert.deepEqual(sent.map((s) => s.c), ['write a haiku about rain']);
    assert.equal(turn.calls, 0);
  });

  test('it waits for the voice to stop and the recogniser to catch up before asking (1.5 s for the accurate recogniser)', async () => {
    let lastSound = Date.now();
    const { ears, sent, turn } = listener({ appleSpeech: 'accurate' }, () => 0.99);
    turn.quietFor = () => (Date.now() - lastSound) / 1000;
    const t0 = Date.now();
    ears.emit('text', 'what is on my calendar', false);
    const talk = setInterval(() => { lastSound = Date.now(); }, 50);     // still talking for 0.8 s
    await sleep(800);
    clearInterval(talk);
    assert.equal(turn.calls, 0, 'not asked while the user is talking');
    await sleep(1500);
    assert.equal(sent.length, 1);
    const s = (sent[0].at - t0) / 1000;
    assert.ok(s >= 2.25 && s < 2.8, `asked 1.5 s after the voice stopped (0.8 s): sent at ${s} s`);
  });

  test('steady background noise (a fan, the TV) holds it back only 2 s, not forever', async () => {
    const { ears, sent, turn } = listener({}, () => 0.99);
    turn.quietFor = () => 0;                                   // the microphone always hears something
    const t0 = Date.now();
    ears.emit('text', 'set an alarm for seven', false);
    await sleep(1800);
    assert.equal(sent.length, 0);
    await sleep(700);
    assert.equal(sent.length, 1);
    assert.ok((sent[0].at - t0) / 1000 >= 1.95, `${(sent[0].at - t0) / 1000} s`);
  });

  test('ending with "over" still sends after 0.6 s without asking the model', async () => {
    const { ears, sent, turn } = listener({}, () => 0.01);
    const t0 = Date.now();
    ears.emit('text', 'call the office over', false);
    await sleep(800);
    assert.deepEqual(sent.map((s) => s.c), ['call the office']);
    assert.ok(sent[0].at - t0 >= 580);
    assert.equal(turn.calls, 0);
  });
});

describe('the Turn helper', () => {
  test('the audio it hands the model starts just before the command and is at most 8 s', () => {
    const t = new Turn({ endOfSpeech: 'smart' });
    const now = Date.now();
    pushAll(t, room(9.5), now);                 // 9.5 s of audio, newest chunk now
    t.mark(now - 2000);                         // the command was first heard 2 s ago
    assert.equal(t.segment().length, 36 * 1600, 'from 1.5 s before the first words: 3.5 s, plus the chunk that holds its start');
    t.mark(now - 60000);
    assert.equal(t.segment().length, 8 * 16000, 'capped at 8 s');
    assert.ok(t.samples <= 10.1 * 16000, 'keeps only the last 10 s');
  });

  test('quietFor() counts from the last chunk above the room\'s noise floor', () => {
    const t = new Turn({ endOfSpeech: 'smart' });
    const now = Date.now();
    const loud = Int16Array.from({ length: 1600 }, (_, i) => Math.round(Math.sin(i / 3) * 3000));
    t.push(b64(loud), now - 700);
    t.push(b64(room(0.1)), now - 600);
    t.push(b64(room(0.1)), now - 500);
    assert.ok(Math.abs(t.quietFor(now) - 0.7) < 0.01, `${t.quietFor(now)}`);
    assert.equal(new Turn({}).quietFor(), Infinity);
  });

  const worker = (mode) => track(new Turn({ endOfSpeech: 'smart' }, {
    python: process.execPath, script: path.join(ROOT, 'test/fixtures/fake-turn-worker.js'), model: path.join(FIX, 'finished-1.wav'),
    spawn: (cmd, args, o) => spawn(process.execPath, [args[1]], { ...o, env: { ...o.env, FAKE_TURN: mode } }),
    timeoutMs: 500,
  }));
  const started = async (t) => { const up = new Promise((r) => t.once('ready', r)); await t.start(); await up; t.mark(Date.now() - 1000); pushAll(t, room(1)); return t; };

  test('a working worker answers', async () => {
    const t = await started(worker('ok'));
    assert.deepEqual(await t.predict(), { p: 0.9, ms: 1 });
    t.stop();
  });

  test('a worker that crashes: the question fails, it is no longer ready, and says so', async () => {
    const t = await started(worker('crash'));
    const down = new Promise((r) => t.once('ready', r));
    await assert.rejects(t.predict(), /exited/);
    assert.equal(await down, false);
    assert.equal(t.ready, false);
    await assert.rejects(t.predict(), /not ready/);
  });

  test('a slow worker times out; three failures in a row stop it', async () => {
    const t = await started(worker('slow'));
    for (let i = 0; i < 3; i++) await assert.rejects(t.predict(), /took over 500 ms/);
    assert.equal(t.ready, false);
    assert.equal(t.proc, null);
  });

  test('a worker that answers with an error fails that question only', async () => {
    const t = await started(worker('error'));
    await assert.rejects(t.predict(), /bad audio/);
    assert.equal(t.ready, true);
    t.stop();
  });

  test('no Python venv: start() gives up quietly and the timer is used', async () => {
    const t = new Turn({ endOfSpeech: 'smart' }, { python: '/nonexistent/python3' });
    await t.start();
    assert.equal(t.ready, false);
    assert.equal(t.proc, null);
  });

  test('a missing model is downloaded first; a failed download leaves the timer in charge', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-turn-model-'));
    let asked = 0;
    const t = new Turn({ endOfSpeech: 'smart' }, {
      python: process.execPath, script: path.join(ROOT, 'test/fixtures/fake-turn-worker.js'), model: path.join(dir, 'm.onnx'),
      download: async () => { asked++; throw new Error('offline'); },
    });
    await t.start();
    assert.equal(asked, 1);
    assert.equal(t.proc, null);
  });

  test('timer mode never starts the worker', async () => {
    const t = worker('ok');
    t.cfg.endOfSpeech = 'timer';
    await t.start();
    assert.equal(t.proc, null);
  });
});

describe('the model download', () => {
  const body = Buffer.from('pretend model bytes');
  const sha = crypto.createHash('sha256').update(body).digest('hex');
  const fetchOk = async () => ({ ok: true, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) });

  test('is kept only when it matches the pinned hash', async () => {
    const dest = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-dl-')), 'm.onnx');
    await assert.rejects(downloadModel(dest, { fetchFn: fetchOk, sha256: '0'.repeat(64) }), /didn't match its hash/);
    assert.equal(fs.existsSync(dest), false);
    assert.deepEqual(fs.readdirSync(path.dirname(dest)), [], 'no partial file left behind');
    await downloadModel(dest, { fetchFn: fetchOk, sha256: sha });
    assert.deepEqual(fs.readFileSync(dest), body);
  });

  test('an HTTP error is reported', async () => {
    const dest = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-dl-')), 'm.onnx');
    await assert.rejects(downloadModel(dest, { fetchFn: async () => ({ ok: false, status: 404 }) }), /HTTP 404/);
  });

  test('the pinned model is the 8 MB Smart Turn v3.2 CPU build from a fixed revision', () => {
    assert.match(MODEL.url, /huggingface\.co\/pipecat-ai\/smart-turn-v3\/resolve\/[0-9a-f]{40}\/smart-turn-v3\.2-cpu\.onnx$/);
    assert.match(MODEL.sha256, /^[0-9a-f]{64}$/);
    assert.ok(MODEL.bytes > 8e6 && MODEL.bytes < 9e6);
    assert.equal(C.DEFAULTS.endOfSpeech, 'smart');
  });
});

describe('a recogniser that starts over after a pause', () => {
  test('the words before the pause are kept, with smart end of speech and with the timer', async () => {
    for (const endOfSpeech of ['smart', 'timer']) {
      let finished = false;
      const { ears, sent } = listener({ endOfSpeech, commandSilenceSeconds: 1.5, pauseGraceSeconds: 6 }, () => (finished ? 0.97 : 0.02));
      ears.emit('text', 'so how does', false);
      await sleep(1000);
      finished = true;
      ears.emit('text', 'my', false);                       // a new transcript, no 'restarted'
      ears.emit('text', 'my keyboard work', false);
      await sleep(endOfSpeech === 'smart' ? 700 : 1800);
      assert.deepEqual(sent.map((s) => s.c), ['so how does my keyboard work'], endOfSpeech);
    }
  });

  test('a correction of the same words is not mistaken for a new transcript', async () => {
    const { ears, sent } = listener({}, () => 0.97);
    ears.emit('text', 'what is the whether', false);
    await sleep(100);
    ears.emit('text', 'what is the weather', false);
    await sleep(700);
    assert.deepEqual(sent.map((s) => s.c), ['what is the weather']);
  });
});
