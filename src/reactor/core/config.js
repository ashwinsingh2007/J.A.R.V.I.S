// Reactor's settings: harnesses, profiles, agents, routes and connectors, in one JSON file
// (~/.jarvis/reactor.json by default). Read by the library, the `jarvis harness` commands and the JARVIS app.
//
//   harnesses   per-harness setup: attach URL, start command (for any ACP harness), plugin folder, route
//   profiles    a harness plus its settings: access, mode, model, prompt, tools, connectors, hooks
//   agents      a persona that points at one profile, with fallback profiles
//   routes      a kind of work -> an agent, with fallback agents
//   connectors  MCP servers, set up once and handed to every harness
//
// validate() explains every problem in plain words; nothing here throws on a bad file.

const fs = require('fs');
const os = require('os');
const path = require('path');

// JARVIS_STATE_DIR moves JARVIS's whole state folder (tests, a second install); JARVIS_REACTOR_CONFIG just this file.
const DEFAULT_PATH = process.env.JARVIS_REACTOR_CONFIG || path.join(process.env.JARVIS_STATE_DIR || path.join(os.homedir(), '.jarvis'), 'reactor.json');

const EMPTY = Object.freeze({ version: 1, harnesses: {}, profiles: {}, agents: {}, routes: [], connectors: [], maxParallelJobs: 3 });

/** A starting config: one agent on Claude Code with the person's plan. */
function starter() {
  return {
    version: 1,
    harnesses: {},
    profiles: { default: { harness: 'claude-code', access: 'cli', mode: 'native' } },
    agents: { jarvis: { profile: 'default', role: 'front desk' } },
    routes: [],
    connectors: [],
    maxParallelJobs: 3,
  };
}

function normalize(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const { loadError, ...rest } = c;
  return {
    ...rest,            // keys this version doesn't know are kept, so saving never loses them
    version: 1,
    harnesses: obj(c.harnesses),
    profiles: obj(c.profiles),
    agents: obj(c.agents),
    routes: Array.isArray(c.routes) ? c.routes.filter((r) => r && typeof r === 'object') : [],
    connectors: Array.isArray(c.connectors) ? c.connectors.filter((r) => r && typeof r === 'object') : [],
    maxParallelJobs: Number.isInteger(c.maxParallelJobs) ? c.maxParallelJobs : 3,
  };
}
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

function load(file = DEFAULT_PATH) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return Object.assign(normalize({}), { loadError: `${file} doesn't hold a settings object` });
    return normalize(raw);
  }
  catch (e) { if (e.code === 'ENOENT') return starter(); return Object.assign(normalize({}), { loadError: `could not read ${file}: ${e.message}` }); }
}

function save(cfg, file = DEFAULT_PATH) {
  // A config that couldn't be read is never written back: that would replace the person's file with an empty one.
  if (cfg && cfg.loadError) throw new Error(`not saving: ${cfg.loadError}. Fix the file first.`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const clean = normalize(cfg);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
  return clean;
}

/**
 * Every problem with a config, as { path, message } in plain words, plus warnings that don't stop it running.
 * `harnessInfo(id)` returns { access, modes } for a known harness, or null (from the registry).
 */
function validate(cfg, harnessInfo) {
  const errors = [], warnings = [];
  const err = (p, m) => errors.push({ path: p, message: m });
  const warn = (p, m) => warnings.push({ path: p, message: m });
  const c = normalize(cfg);

  for (const [name, p] of Object.entries(c.profiles)) {
    const at = `profiles.${name}`;
    if (!p || typeof p !== 'object') { err(at, 'must be an object'); continue; }
    const info = p.harness ? harnessInfo(p.harness, c) : null;
    if (!p.harness) { err(`${at}.harness`, 'says which harness runs this profile, such as claude-code, codex, gemini, opencode, hermes, openclaw, amp or builtin'); continue; }
    if (!info) { err(`${at}.harness`, `"${p.harness}" is not a known harness. Add it under "harnesses" with a start command, or install it as a plugin.`); continue; }
    const access = p.access || info.access[0];
    if (!info.access.includes(access)) err(`${at}.access`, `${p.harness} can't be reached by "${access}". It supports: ${info.access.join(', ')}.`);
    const mode = p.mode || (p.harness === 'builtin' ? 'reactor' : 'native');
    if (!info.modes.includes(mode)) err(`${at}.mode`, `${p.harness} can't run in "${mode}" mode. It supports: ${info.modes.join(', ')}.`);
    if (p.harness === 'builtin' && access === 'cli') err(`${at}.access`, 'A plan sign-in only works inside its own app or CLI. Put this profile on claude-code, codex or gemini in "hybrid" mode instead, which uses your plan and Reactor\'s tools and rules.');
    if (p.harness === 'builtin' && !p.provider) err(`${at}.provider`, 'the built-in loop needs a provider: anthropic, openai, openrouter, gemini or ollama');
    if (p.harness === 'builtin' && access === 'api-key' && !p.keyEnv && !p.keyRef) warn(`${at}.keyEnv`, 'no key named: set keyEnv (an environment variable) or keyRef (a key JARVIS keeps in the Keychain)');
    if (p.tools !== undefined && !Array.isArray(p.tools)) err(`${at}.tools`, 'must be a list of tool names');
    if (p.connectors !== undefined && p.connectors !== 'all' && p.connectors !== 'none' && !Array.isArray(p.connectors)) err(`${at}.connectors`, 'must be "all", "none" or a list of connector names');
    if (Array.isArray(p.connectors)) for (const n of p.connectors) if (!c.connectors.some((x) => x.name === n)) err(`${at}.connectors`, `no connector named "${n}"`);
    if (p.hooks !== undefined) {
      if (typeof p.hooks !== 'object' || Array.isArray(p.hooks)) err(`${at}.hooks`, 'must be an object of hook name to command');
      else for (const k of Object.keys(p.hooks)) if (!['beforeTurn', 'afterTurn', 'beforeTool', 'onEvent'].includes(k)) err(`${at}.hooks.${k}`, 'unknown hook: use beforeTurn, afterTurn, beforeTool or onEvent');
      // A guard that can never run is worse than none: it looks like protection.
      if (p.hooks && p.hooks.beforeTool && info.approvals === false)
        err(`${at}.hooks.beforeTool`, `${p.harness} runs its tools without asking first, so a beforeTool hook would never be called. Use a harness that asks (ACP harnesses, Codex, the built-in loop), or limit its tools instead.`);
    }
  }

  for (const [name, a] of Object.entries(c.agents)) {
    const at = `agents.${name}`;
    if (!/^[a-z][a-z0-9-]*$/.test(name)) err(at, 'agent names are lowercase letters, digits and dashes');
    if (!a || !a.profile) { err(`${at}.profile`, 'says which profile this agent runs on'); continue; }
    if (!c.profiles[a.profile]) err(`${at}.profile`, `no profile named "${a.profile}"`);
    for (const f of a.fallback || []) if (!c.profiles[f]) err(`${at}.fallback`, `no profile named "${f}"`);
  }

  c.routes.forEach((r, i) => {
    const at = `routes[${i}]`;
    if (!r.work) err(`${at}.work`, 'names the kind of work, such as coding or research');
    if (!c.agents[r.agent]) err(`${at}.agent`, `no agent named "${r.agent}"`);
    for (const f of r.fallback || []) if (!c.agents[f]) err(`${at}.fallback`, `no agent named "${f}"`);
  });

  const seen = new Set();
  c.connectors.forEach((x, i) => {
    const at = `connectors[${i}]`;
    if (!x.name) err(`${at}.name`, 'every connector needs a name');
    else if (seen.has(x.name)) err(`${at}.name`, `"${x.name}" is listed twice`); else seen.add(x.name);
    if (!x.command && !x.url) err(at, 'needs a command (a local MCP server) or a url (a remote one)');
  });

  if (c.maxParallelJobs < 1 || c.maxParallelJobs > 16) err('maxParallelJobs', 'must be between 1 and 16');
  if (c.defaultAgent !== undefined && !c.agents[c.defaultAgent]) err('defaultAgent', `no agent named "${c.defaultAgent}"`);
  if (cfg && cfg.loadError) err('file', cfg.loadError);
  if (!Object.keys(c.agents).length) warn('agents', 'no agents yet: add one that points at a profile');
  return { ok: !errors.length, errors, warnings };
}

/** The connectors a profile gets: all of them unless it names some or says "none". */
function connectorsFor(cfg, profile) {
  const all = cfg.connectors || [];
  if (!profile || profile.connectors === undefined || profile.connectors === 'all') return all;
  if (profile.connectors === 'none') return [];
  return all.filter((x) => profile.connectors.includes(x.name));
}

/** Everything needed to start an agent's session: its profile (or a fallback profile by name) and connectors. */
function resolveAgent(cfg, agentName, profileName) {
  const agent = cfg.agents[agentName];
  if (!agent) return null;
  const pname = profileName || agent.profile;
  const profile = cfg.profiles[pname];
  if (!profile) return null;
  return { name: agentName, agent, profileName: pname, profile, harness: cfg.harnesses[profile.harness] || {}, connectors: connectorsFor(cfg, profile) };
}

module.exports = { DEFAULT_PATH, EMPTY, starter, normalize, load, save, validate, connectorsFor, resolveAgent };
