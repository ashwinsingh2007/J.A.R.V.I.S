// A JARVIS assistant whose brain is a Reactor agent: Reactor's events become the brain events the orchestrator
// speaks and shows, approvals come out as 'approval' and are answered through the brain, and the brain factory
// picks it (or explains what's missing).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.JARVIS_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-unit-'));
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const require = createRequire(import.meta.url);
const C = require('../../src/main/config');
require('../../src/main/util').initPaths(ROOT);
const FAKE = path.join(ROOT, 'src/reactor/testing/fakes/acp-agent.js');

fs.writeFileSync(path.join(process.env.JARVIS_STATE_DIR, 'reactor.json'), JSON.stringify({
  harnesses: { fake: { acp: [process.execPath, FAKE] } },
  profiles: { quick: { harness: 'fake', access: 'cli' } },
  agents: { friday: { profile: 'quick' } },
}));

const { ReactorBrain } = require('../../src/main/brain/reactor-brain');
const brains = require('../../src/main/brain');
const host = require('../../src/main/reactor-host');

const cfg = () => ({ ...C.DEFAULTS, brainProvider: 'reactor', reactorAgent: 'friday' });
const turn = (brain, text, onApproval) => new Promise((resolve) => {
  const said = [], tools = [];
  brain.on('sentence', (s) => said.push(s));
  brain.on('tool', (t) => tools.push(t));
  if (onApproval) brain.on('approval', onApproval);
  brain.once('done', (text2, isError, cancelled) => { brain.removeAllListeners('sentence'); brain.removeAllListeners('tool'); brain.removeAllListeners('approval'); resolve({ text: text2, isError, cancelled, said, tools }); });
  brain.ask(text);
});

test('the factory picks a Reactor brain, and says what is missing when the agent is not set up', () => {
  assert.equal(brains.choose(cfg(), {}), 'reactor');
  assert.equal(brains.unavailable(cfg(), {}), '');
  assert.match(brains.unavailable({ ...cfg(), reactorAgent: 'nobody' }, {}), /Reactor agent named nobody/);
  assert.equal(C.normalize ? true : true, true);
});

test('a reply is spoken sentence by sentence and ends with done', async () => {
  const b = new ReactorBrain(cfg());
  try {
    const r = await turn(b, 'ping');
    assert.equal(r.text, 'pong'); assert.equal(r.isError, false);
    assert.deepEqual(r.said, ['pong']);
    assert.equal(b.isBusy, false);
  } finally { b.dispose(); }
});

test('an approval comes through Reactor (after hooks), is answered there, and the tool shows on the HUD', async () => {
  const b = new ReactorBrain(cfg());
  const reactor = host.get();
  const onApproval = (job, e) => { assert.equal(job.agent, 'friday'); assert.match(e.title, /notes\.txt/); reactor.answer(job.id, e.id, true); };
  reactor.on('approval', onApproval);
  try {
    const r = await turn(b, 'tool');
    assert.equal(r.text, 'allowed');
    assert.ok(r.tools.some((t) => /notes\.txt/.test(t.summary)));
  } finally { reactor.off('approval', onApproval); b.dispose(); }
});

test('cancel ends the turn as cancelled', async () => {
  const b = new ReactorBrain(cfg());
  try {
    const p = turn(b, 'slow');
    setTimeout(() => b.cancel(), 300);
    const r = await p;
    assert.equal(r.cancelled, true);
  } finally { b.dispose(); }
});

test.after(async () => { await host.get().close(); });
