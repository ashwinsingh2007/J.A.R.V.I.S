// Unit tests for the LiveKit voice's JARVIS side (src/main/voice, Wake.turn): no LiveKit, no audio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import EventEmitter from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.JARVIS_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-voice-unit-'));
const require = createRequire(import.meta.url);
const util = require('../../src/main/util');
util.initPaths(path.resolve(import.meta.dirname, '..', '..'));
const C = require('../../src/main/config');
const { Wake } = require('../../src/main/wake');
const { LiveKitSpeaker } = require('../../src/main/voice/speaker');
const { token, voicePath } = require('../../src/main/voice/stack');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wake on fake LiveKit ears: what it emits, in order. */
function wakeOn(over = {}) {
  const ears = new EventEmitter();
  Object.assign(ears, { setAwake() {}, reset() {}, armed() {}, mute() {} });
  const wake = new Wake({ ...C.DEFAULTS, wakeWords: ['jarvis'], ...over }, ears);
  const got = [];
  for (const e of ['wake', 'command', 'partial', 'dropped']) wake.on(e, (v) => got.push([e, v]));
  return { ears, wake, got };
}

test('asleep, a turn only counts with the name', () => {
  const { ears, got } = wakeOn();
  ears.emit('turn', 'What time is it?');
  assert.deepEqual(got, []);
  ears.emit('turn', 'Jarvis, wake up.');
  assert.deepEqual(got.filter(([e]) => e === 'command'), [['command', 'wake up']]);
});

test('"wake up, Jarvis" (name last) wakes it too', () => {
  const { ears, got } = wakeOn();
  ears.emit('turn', 'Wake up, Jarvis.');
  assert.deepEqual(got, [['command', 'wake up']]);
});

test('asleep, "wake up" on its own wakes it (Whisper can miss the name), "I could not sleep" does not', () => {
  const { ears, got } = wakeOn();
  ears.emit('turn', 'I could not sleep last night.');
  ears.emit('turn', 'Wake up.');
  assert.deepEqual(got, [['command', 'wake up']]);
});

test('"Jarvis" alone waits for the command in the next turn', () => {
  const { ears, got } = wakeOn();
  ears.emit('turn', 'Jarvis.');
  assert.deepEqual(got.filter(([e]) => e === 'command'), []);
  ears.emit('turn', 'What is on my calendar?');
  assert.deepEqual(got.filter(([e]) => e === 'command'), [['command', 'what is on my calendar']]);
});

test('awake, every turn is a command, with "Jarvis," taken off the front', () => {
  const { ears, wake, got } = wakeOn();
  wake.setConversation(true);
  ears.emit('turn', 'What is the capital of France?');
  ears.emit('turn', 'Jarvis, and of Spain?');
  assert.deepEqual(got.filter(([e]) => e === 'command'), [['command', 'what is the capital of france'], ['command', 'and of spain']]);
});

test('awake: speaking shows listening, the stretches show as they come, a turn that never comes is dropped', async () => {
  const { ears, wake, got } = wakeOn();
  wake.setConversation(true);
  ears.emit('user', 'speaking');
  ears.emit('heard', 'Tell me');
  ears.emit('heard', 'a joke.');
  assert.deepEqual(got, [['wake', false], ['partial', 'tell me'], ['partial', 'tell me a joke']]);
  wake.dropTimer && clearTimeout(wake.dropTimer);
  ears.emit('turn', '');
  assert.deepEqual(got.at(-1), ['dropped', undefined]);
});

test('with requireEndWord, a turn without "over" is not sent', () => {
  const { ears, wake, got } = wakeOn({ requireEndWord: true });
  wake.setConversation(true);
  ears.emit('turn', 'Turn on the lights');
  ears.emit('turn', 'Turn on the lights, over.');
  assert.deepEqual(got.filter(([e]) => e === 'command'), [['command', 'turn on the lights']]);
});

test('standby: nothing is heard', () => {
  const { ears, wake, got } = wakeOn();
  wake.setMuted(true);
  ears.emit('turn', 'Jarvis, wake up.');
  assert.deepEqual(got, []);
});

/** A speaker on a fake stack that records what would go to the agent. */
function speakerOn(cfg = {}) {
  const stack = new EventEmitter();
  stack.sent = [];
  stack.connected = true;
  stack.send = (m) => { if (!stack.connected) return false; stack.sent.push(m); return true; };
  stack.setVoice = () => {};
  const audio = new EventEmitter();
  audio.send = () => {};
  const sp = new LiveKitSpeaker({ ...C.DEFAULTS, voiceMuted: false, ...cfg }, stack, audio);
  const ev = [];
  for (const e of ['start', 'finish', 'interrupted']) sp.on(e, () => ev.push(e));
  return { sp, stack, ev };
}

test('sentences of one answer go to the agent as one utterance, closed soon after the brain is done', async () => {
  const { sp, stack, ev } = speakerOn();
  let busy = true;
  sp.setBusy(() => busy);
  sp.speak('Of course, sir.');
  sp.speak('It is **sunny** today.');
  assert.deepEqual(stack.sent, [{ type: 'say', id: 's1', text: 'Of course, sir.' }, { type: 'say', id: 's1', text: 'It is sunny today.' }]);
  await sleep(450);
  assert.equal(stack.sent.length, 2, 'stays open while the brain is still answering');
  busy = false;
  await sleep(450);
  assert.deepEqual(stack.sent.at(-1), { type: 'say', id: 's1', end: true });
  assert.ok(sp.isSpeaking);
  stack.emit('event', { type: 'agent', state: 'speaking' });
  stack.emit('event', { type: 'said', id: 's1', interrupted: false });
  assert.ok(!sp.isSpeaking);
  assert.deepEqual(ev, ['start', 'finish']);
  sp.shutdown();
});

test('talked over: the rest is dropped and the orchestrator hears of it', () => {
  const { sp, stack, ev } = speakerOn();
  sp.speak('A long story begins.');
  stack.emit('event', { type: 'agent', state: 'speaking' });
  stack.emit('event', { type: 'said', id: 's1', interrupted: true });
  assert.deepEqual(stack.sent.at(-1), { type: 'stop' });
  assert.deepEqual(ev, ['start', 'interrupted', 'finish']);
  assert.ok(!sp.isSpeaking);
  sp.shutdown();
});

test('no agent connected, or the voice muted: nothing is said, but the turn still ends', async () => {
  const off = speakerOn();
  off.stack.connected = false;
  off.sp.speak('Hello, sir.');
  await sleep(300);
  assert.deepEqual(off.ev, ['start', 'finish']);
  off.sp.shutdown();
  const muted = speakerOn({ voiceMuted: true });
  muted.sp.speak('Hello, sir.');
  await sleep(300);
  assert.deepEqual(muted.stack.sent, []);
  assert.deepEqual(muted.ev, ['start', 'finish']);
  muted.sp.shutdown();
});

test('LiveKit tokens are HS256 JWTs with the grant', () => {
  const t = token('key', 'secret', 'me', { roomJoin: true, room: 'jarvis' });
  const [h, b, sig] = t.split('.');
  assert.equal(crypto.createHmac('sha256', 'secret').update(`${h}.${b}`).digest('base64url'), sig);
  const body = JSON.parse(Buffer.from(b, 'base64url'));
  assert.equal(body.iss, 'key');
  assert.equal(body.sub, 'me');
  assert.deepEqual(body.video, { roomJoin: true, room: 'jarvis' });
  assert.ok(body.exp > Date.now() / 1000);
});

test('the PATH for Speaches keeps what it had and adds the Homebrew folders once', () => {
  const p = (...dirs) => dirs.join(path.delimiter);
  assert.equal(voicePath(p('/usr/bin', '/bin'), ''), p('/usr/bin', '/bin', '/opt/homebrew/bin', '/usr/local/bin'));
  assert.equal(voicePath(p('/usr/bin', '/usr/local/bin'), p('/opt/homebrew/bin', '/usr/bin', '/opt/tools')), p('/usr/bin', '/usr/local/bin', '/opt/homebrew/bin', '/opt/tools'));
  assert.equal(voicePath('', ''), p('/opt/homebrew/bin', '/usr/local/bin'));
});
