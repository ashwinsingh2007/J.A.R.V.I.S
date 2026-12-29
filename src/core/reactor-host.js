// JARVIS's one Reactor (the harness layer in src/reactor): shared by every assistant whose brain is "reactor",
// the HUD's Settings › Harnesses page and approvals. Reactor knows nothing about Electron; this file is the seam.

const path = require('path');
const C = require('./config');
const { log } = require('./util');
const { Reactor } = require('../reactor');
const { check, report } = require('../reactor/testing/conformance');

let reactor = null;
const personas = new Map();   // Reactor agent -> the JARVIS persona its sessions start with
const models = new Map();     // Reactor agent -> a model chosen in Jarvis (Speech brain), over its profile's

function get() {
  if (reactor) return reactor;
  reactor = new Reactor({
    configPath: path.join(C.STATE_DIR, 'reactor.json'),
    cwd: C.HOME,
    approvalTimeoutMs: 5 * 60 * 1000,
    systemPrompt: (agent) => personas.get(agent) || '',
    model: (agent) => models.get(agent) || '',
  });
  const v = reactor.validate();
  if (!v.ok) log(`reactor: config problems: ${v.errors.map((e) => `${e.path} ${e.message}`).join('; ')}`);
  reactor.on('job', (j) => log(`reactor: ${j.id} ${j.agent || '?'} ${j.harness || ''} ${j.status}`));
  return reactor;
}

/** The persona an agent's sessions start with. A change restarts that agent's sessions. */
function setPersona(agent, text) {
  if (personas.get(agent) === text) return;
  personas.set(agent, text);
  get().dropAgent(agent);   // a session in the middle of a turn finishes it first
}

/** Everything Settings › Harnesses shows. */
async function status() {
  const r = get();
  r.reload();
  const harnesses = await Promise.all(r.harnesses().map(async (h) => {
    const d = await r.detect(h.id);
    return { ...h, installed: d.installed, signedIn: d.signedIn, running: d.running, version: d.version, detail: d.detail };
  }));
  const c = r.cfg;
  return { file: r.configPath, harnesses, profiles: c.profiles, agents: c.agents, routes: c.routes, connectors: c.connectors.map(({ name, url, command }) => ({ name, target: url || command })), check: r.validate(), jobs: r.list().slice(-20) };
}

/** Runs the basic conformance checks against one harness, on its first profile's settings. */
async function test(id) {
  const r = get();
  const a = r.registry.get(id, r.cfg);
  if (!a) return { ok: false, text: `No harness "${id}".` };
  const p = Object.values(r.cfg.profiles).find((x) => x.harness === id) || {};
  const results = await check(a, { cwd: C.HOME, model: p.model, mode: p.mode, tools: p.tools, provider: p.provider, keyEnv: p.keyEnv, access: p.access, settings: { ...(r.cfg.harnesses[id] || {}), ...(p.settings || {}) } }, { timeoutMs: 90000 });
  return report(results);
}

/** The agents an assistant can be put on (for the Agents tab's brain menu). */
function agentNames() { return Object.keys(get().cfg.agents); }

/** The model an agent's sessions use, over its profile's ('' for the profile's own). A change restarts them. */
function setModel(agent, model) {
  if ((models.get(agent) || '') === (model || '')) return;
  if (model) models.set(agent, model); else models.delete(agent);
  get().dropAgent(agent);
}

module.exports = { get, setPersona, setModel, status, test, agentNames };
