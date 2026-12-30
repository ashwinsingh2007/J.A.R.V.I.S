// The LiveKit agent watchdog: a stuck agent (it hears nothing while the window hears words) is restarted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { AgentWatch } = createRequire(import.meta.url)('../../src/core/voice/agent-watch.js');

function rig() {
  let t = 100000, restarts = 0;
  const w = new AgentWatch({ restart: () => restarts++, now: () => t });
  return { w, at: (ms) => { t = ms; }, restarts: () => restarts };
}

test('an agent that hears the person is left alone', () => {
  const r = rig();
  r.at(200000); r.w.agentHeard();
  r.at(201000); assert.equal(r.w.check(200500), false);
  r.at(260000); r.w.agentHeard(); r.at(262000); assert.equal(r.w.check(261000), false);
  assert.equal(r.restarts(), 0);
});

test('two misses in a minute restart a stuck agent, once', () => {
  const r = rig();
  r.at(300000); assert.equal(r.w.check(296000), false);   // one miss: not yet
  r.at(320000); assert.equal(r.w.check(316000), true);    // two: restart
  assert.equal(r.restarts(), 1);
  r.at(330000); r.w.check(326000); r.at(340000); assert.equal(r.w.check(336000), false);   // not again within a minute
  assert.equal(r.restarts(), 1);
});

test('misses far apart do not add up', () => {
  const r = rig();
  r.at(300000); r.w.check(296000);
  r.at(400000); assert.equal(r.w.check(396000), false);
  assert.equal(r.restarts(), 0);
});

test('the agent hearing anything clears the misses', () => {
  const r = rig();
  r.at(300000); r.w.check(296000);
  r.at(305000); r.w.agentHeard();
  r.at(320000); assert.equal(r.w.check(316000), false);
  assert.equal(r.restarts(), 0);
});
