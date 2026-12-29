// Picks the brain: Claude Code if installed and signed in, else the Anthropic
// API if a key is set, else Gemini if a key is set, else a local Ollama model.
// "brainProvider" in the config forces one.
const { findClaude, run, log } = require('../util');
const ClaudeCodeBrain = require('./claude-code');
const ApiBrain = require('./api-brain');
const { Worker } = require('./worker');

/** What is available on this Mac. Used by onboarding and at start-up. */
async function detect(cfg) {
  const out = { claude: { path: null, version: '', loggedIn: false }, anthropic: { key: !!cfg.anthropicApiKey }, gemini: { key: !!cfg.geminiApiKey }, ollama: { running: false, models: [] } };
  const claude = findClaude();
  if (claude) {
    out.claude.path = claude;
    out.claude.version = (await run(claude, ['--version'], { timeout: 15000 })).out.trim();
    const auth = (await run(claude, ['auth', 'status'], { timeout: 15000 })).out;
    out.claude.loggedIn = /"loggedIn":\s*true/.test(auth);
  }
  try {
    const r = await fetch(`${cfg.ollamaUrl.replace(/\/$/, '')}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (r.ok) { out.ollama.running = true; out.ollama.models = ((await r.json()).models || []).map((m) => m.name); }
  } catch {}
  return out;
}

/** What the assistant's chosen brain still needs on this Mac, or '' when it can run ('auto' always can). */
function unavailable(cfg, found) {
  switch (cfg.brainProvider) {
    case 'claude-code': return !found.claude.path ? 'Claude Code, which is not installed' : !found.claude.loggedIn ? 'Claude Code, which needs you to sign in' : '';
    case 'anthropic': return cfg.anthropicApiKey ? '' : 'an Anthropic API key';
    case 'gemini': return cfg.geminiApiKey ? '' : 'a Gemini API key';
    case 'nano': return '';
    case 'openai': { const t = require('../live-brains').oaiTarget(cfg); return !/^https?:/.test(t.url) ? 'the base URL of its API' : t.key || cfg.liveFrontline === 'custom' ? '' : 'an API key'; }
    case 'ollama': return found.ollama.running ? '' : 'Ollama, which is not running on this Mac';
    case 'reactor': return cfg.reactorAgent && require('../reactor-host').agentNames().includes(cfg.reactorAgent) ? '' : `a Reactor agent${cfg.reactorAgent ? ` named ${cfg.reactorAgent}` : ''} (add one with: jarvis agent <name> --profile <profile>)`;
    default: return '';
  }
}

/** The brain to run. A chosen brain that can't run here falls back to the best one that can. */
function choose(cfg, found) {
  const want = unavailable(cfg, found) ? 'auto' : cfg.brainProvider || 'auto';
  if (want === 'reactor') return 'reactor';
  if (want === 'nano') return 'nano';
  if (want === 'claude-code' || (want === 'auto' && found.claude.path && found.claude.loggedIn)) {
    if (found.claude.path) return 'claude-code';
  }
  if (want === 'anthropic' || (want === 'auto' && cfg.anthropicApiKey)) {
    if (cfg.anthropicApiKey) return 'anthropic';
  }
  if (want === 'gemini' || (want === 'auto' && cfg.geminiApiKey)) {
    if (cfg.geminiApiKey) return 'gemini';
  }
  if (want === 'openai') return 'openai';
  if (want === 'ollama' || want === 'auto') return 'ollama';
  return found.claude.path ? 'claude-code' : cfg.anthropicApiKey ? 'anthropic' : cfg.geminiApiKey ? 'gemini' : 'ollama';
}

/** opts.fresh: another assistant took over, so start a new session from the shared conversation. */
function create(cfg, found, opts = {}) {
  const kind = choose(cfg, found);
  const missing = unavailable(cfg, found);
  log(`brain: provider ${kind} (setting: ${cfg.brainProvider}${missing ? `, which needs ${missing}` : ''})`);
  const brain = make(cfg, found, kind, opts);
  brain.fallback = missing;
  return brain;
}

function make(cfg, found, kind, opts) {
  if (kind === 'reactor') return new (require('./reactor-brain').ReactorBrain)(cfg);
  if (kind === 'nano') return new (require('./nano-brain').NanoBrain)(cfg);
  if (kind === 'claude-code') return new ClaudeCodeBrain(cfg, found.claude.path, opts);
  if (kind === 'ollama' && found.ollama.models.length && !found.ollama.models.some((m) => m === cfg.ollamaModel || m.startsWith(cfg.ollamaModel + ':'))) {
    log(`brain: ollama model ${cfg.ollamaModel} not installed; using ${found.ollama.models[0]}`);
    cfg = { ...cfg, ollamaModel: found.ollama.models[0] };
  }
  // The background worker takes heavy jobs off a brain that isn't Claude Code, when Claude Code is here to run it.
  // The worker setting is read per turn, so switching her off in Settings applies at once.
  const worker = found.claude.path && found.claude.loggedIn ? new Worker(cfg, found.claude.path) : null;
  log(`brain: worker ${worker ? `on Claude Code · ${cfg.agentModel}${cfg.worker === 'off' ? ' (switched off)' : ''}` : 'none (Claude Code not available)'}`);
  return new ApiBrain(cfg, kind, worker, opts);
}

/**
 * One reply from an assistant that may not be the one in use, for "Try it" in the Agents tab: its own
 * brain, model and prompt, no tools and nothing saved, so the conversation and memory are untouched.
 */
async function tryAgent(cfg, found, text) {
  const { systemPrompt } = require('./common');
  const why = unavailable(cfg, found);
  if (why) throw new Error(`It needs ${why}.`);
  const kind = choose(cfg, found);
  const system = systemPrompt(cfg, 'This is a test from the Agents tab: the user is trying you out. Answer as you normally would, but you have no tools here, so say what you would do instead of doing it.');
  if (kind === 'claude-code') return ClaudeCodeBrain.prototype.complete.call({ claudePath: found.claude.path, cfg }, system, text);
  if (kind === 'reactor') {
    // Its own Reactor agent, on a short-lived session of its own: nothing reaches the conversation in use,
    // and any action it asks to take is refused.
    return require('../reactor-host').get().oneShot(cfg.reactorAgent, `${system}\n\n---\n\n${text}`);
  }
  return ApiBrain.prototype.complete.call({ kind, cfg }, system, text);
}

/** The brain to use while the chosen one can't answer (Gemini Nano still downloading): the first that is set
 *  up here, an API key, then a running Ollama, then Claude Code. null when none is. */
function fallbackKind(cfg, found) {
  if (cfg.geminiApiKey) return 'gemini';
  if (cfg.anthropicApiKey) return 'anthropic';
  if (cfg.openaiApiKey) return 'openai';
  if (found.ollama && found.ollama.running && found.ollama.models.length) return 'ollama';
  if (found.claude && found.claude.path && found.claude.loggedIn) return 'claude-code';
  return null;
}
function makeKind(cfg, found, kind) { return make(cfg, found, kind, {}); }

module.exports = { detect, create, choose, unavailable, tryAgent, fallbackKind, makeKind };
