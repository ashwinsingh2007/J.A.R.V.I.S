// Brains for the Live window, in two parts:
//  - Frontline (cfg.liveFrontline): ONE brain that talks to you, a fast API model or Claude Code. It
//    sets brainProvider and the model.
//  - Background (cfg.liveBrains, default cfg.liveBrain): the harness agents the frontline hands work to.
// Each can be connected by hand (CLI path, key, endpoint) and tested. DeskBridge (a connection layer to
// other computers' sessions) is kept here but not offered in the window for now.
//
// Keys and tokens are stored encrypted with the OS keychain (config.js SECRET_KEYS) and never logged.
const { execFile } = require('child_process');
const C = require('./config');

const BRAINS = {
  'claude-code': { harness: 'claude-code', bin: 'claude', fields: ['command'] },
  gemini: { harness: 'gemini', bin: 'gemini', fields: ['command', 'geminiApiKey'] },
  codex: { harness: 'codex', bin: 'codex', fields: ['command', 'openaiApiKey'] },
  opencode: { harness: 'opencode', bin: 'opencode', fields: ['command', 'endpoint'] },
  hermes: { harness: 'hermes', bin: 'hermes', fields: ['command', 'endpoint'] },
  openclaw: { harness: 'openclaw', bin: 'openclaw', fields: ['command', 'endpoint'] },
  deskbridge: { fields: ['url', 'deskbridgeToken'] },
};
// Frontline providers. base: an OpenAI-compatible API (brainProvider 'openai' with this base and key).
const FRONTLINE = {
  nano: { provider: 'nano', fields: [] },
  'claude-code': { provider: 'claude-code', modelKey: 'model', fields: ['command', 'model'], models: [{ id: 'haiku', note: 'fastest · best for talking' }, { id: 'sonnet', note: 'balanced' }, { id: 'opus', note: 'most capable · slowest' }], defaultModel: 'haiku' },
  // Gemini CLI as the brain: through its Reactor agent (the one on the gemini harness).
  'gemini-cli': { provider: 'reactor', harness: 'gemini', modelKey: 'reactorModel', fields: ['command', 'model'], models: [{ id: 'flash', note: 'fast · best for talking' }, { id: 'flash-lite', note: 'fastest' }, { id: 'pro', note: 'most capable · slowest' }], defaultModel: 'flash' },
  anthropic: { provider: 'anthropic', modelKey: 'anthropicModel', keyField: 'anthropicApiKey', fields: ['anthropicApiKey', 'model'] },
  openai: { provider: 'openai', base: 'https://api.openai.com/v1', keyField: 'openaiApiKey', fields: ['openaiApiKey', 'model'] },
  gemini: { provider: 'gemini', modelKey: 'geminiModel', keyField: 'geminiApiKey', fields: ['geminiApiKey', 'model'] },
  groq: { provider: 'openai', base: 'https://api.groq.com/openai/v1', keyField: 'groqApiKey', fields: ['groqApiKey', 'model'] },
  openrouter: { provider: 'openai', base: 'https://openrouter.ai/api/v1', keyField: 'openrouterApiKey', fields: ['openrouterApiKey', 'model'] },
  ollama: { provider: 'ollama', modelKey: 'ollamaModel', fields: ['ollamaUrl', 'model'] },
  custom: { provider: 'openai', keyField: 'customApiKey', fields: ['customBaseUrl', 'customApiKey', 'model'] },
};
/** Where an OpenAI-compatible frontline sends chats (api-brain.js). */
function oaiTarget(cfg) {
  const f = FRONTLINE[cfg.liveFrontline];
  if (!f || f.provider !== 'openai') return { url: 'https://api.openai.com/v1/chat/completions', key: cfg.openaiApiKey, model: cfg.openaiModel };
  const base = (f.base || cfg.customBaseUrl || '').replace(/\/$/, '');
  return { url: base + '/chat/completions', key: cfg[f.keyField] || '', model: cfg.openaiModel, headers: cfg.liveFrontline === 'openrouter' ? { 'HTTP-Referer': 'https://github.com/ashwinsingh2007/jarvis', 'X-Title': 'Jarvis' } : {} };
}
/** A short note per model, where it's known: fast, cheap, free, local/private. */
function note(provider, id, extra = {}) {
  const n = [];
  if (provider === 'ollama') n.push('local/private');
  if (provider === 'groq') n.push('very fast');
  if (/mini|nano|flash|haiku|lite|instant|8b|small|turbo/i.test(id)) n.push('fast');
  if (extra.free || /:free$/.test(id)) n.push('free');
  else if (extra.price !== undefined && extra.price < 0.5) n.push('cheap');
  if (extra.price !== undefined && !extra.free) n.push(`$${extra.price.toFixed(2)}/M in`);
  return [...new Set(n)].join(' · ');
}
const SECRET_FIELDS = new Set(['geminiApiKey', 'openaiApiKey', 'deskbridgeToken', 'anthropicApiKey', 'groqApiKey', 'openrouterApiKey', 'customApiKey']);
// Plain settings of their own, stored at the top of the config, not under liveConnect.
const CONFIG_FIELDS = new Set(['ollamaUrl', 'customBaseUrl']);
const DESKBRIDGE_URL = 'http://127.0.0.1:8787';

/** `<command> --version`, without a shell; resolves to the first line, or rejects. */
function version(cmd) {
  return new Promise((resolve, reject) => {
    execFile(cmd, ['--version'], { timeout: 8000, windowsHide: true, shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd) }, (err, out, errOut) => {
      if (err) return reject(new Error(err.code === 'ENOENT' ? `${cmd} isn't installed or isn't on the PATH` : (String(errOut || err.message).split('\n')[0] || 'failed')));
      resolve(String(out || errOut).trim().split('\n')[0]);
    });
  });
}

async function reachable(url, headers = {}) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(6000) });
  return r;
}

/** DeskBridge's sessions on every computer it has, through its MCP endpoint (list_sessions). */
async function deskbridgeSessions(url, token) {
  const r = await fetch(url.replace(/\/$/, '') + '/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_sessions', arguments: {} } }),
    signal: AbortSignal.timeout(10000),
  });
  if (r.status === 401 || r.status === 403) throw new Error('DeskBridge refused the token. Sign in again and paste a fresh one.');
  if (!r.ok) throw new Error(`DeskBridge answered HTTP ${r.status}`);
  const text = await r.text();
  const json = JSON.parse((text.match(/^data: (.*)$/m) || [null, text])[1]);
  if (json.error) throw new Error(json.error.message || 'DeskBridge error');
  const body = (json.result && json.result.content || []).map((c) => c.text || '').join('\n');
  let list = [];
  try { const j = JSON.parse(body); list = Array.isArray(j) ? j : j.sessions || []; } catch { list = body.split('\n').filter((l) => l.trim()); }
  return list;
}

/**
 * Test one brain with the fields typed in (or the stored ones). Returns { ok, message, detail? }.
 * values: { command, endpoint, url, geminiApiKey, openaiApiKey, deskbridgeToken }.
 */
async function test(id, values = {}, { testKey } = {}) {
  const front = id.startsWith('front:');
  const key = front ? id.slice(6) : id;
  const b = front ? FRONTLINE[key] : BRAINS[key];
  if (!b) return { ok: false, message: 'Unknown brain' };
  const cfg = C.load();
  const conn = (cfg.liveConnect && cfg.liveConnect[id]) || {};
  const pick = (k) => (values[k] !== undefined && values[k] !== '' ? values[k] : SECRET_FIELDS.has(k) || CONFIG_FIELDS.has(k) ? cfg[k] : conn[k]) || '';
  try {
    if (front && key === 'nano') return { ok: true, message: 'Gemini Nano runs in the Jarvis window.' };
    if (front && values.listOnly && b.models) return { ok: true, models: b.models, message: '' };
    if (front && !b.models) {
      const models = await frontModels(key, pick, testKey);
      if (!models.ok) return models;
      const want = pick('model') || conn.model || '';
      const have = models.list.some((m) => m.id === want);
      return { ok: true, models: models.list.slice(0, 300), message: `${models.what} · ${models.list.length} model${models.list.length === 1 ? '' : 's'}${want && !have ? ` · ${want} isn't there` : ''}` };
    }
    if (front && b.harness) {
      const v = await version(pick('command') || 'gemini');
      let agent = null;
      try { agent = require('./live-route').agentFor(b.harness, require('./reactor-host').get().cfg); } catch {}
      return agent ? { ok: true, models: b.models, message: `gemini: ${v} · agent ${agent}` } : { ok: false, message: `gemini: ${v}, but Reactor has no agent on Gemini CLI yet. Add one: jarvis agent gemini --profile <a gemini profile>.` };
    }
    if (front) { const v = await version(pick('command') || 'claude'); return { ok: true, models: b.models, message: `claude: ${v}` }; }
    if (id === 'deskbridge') {
      const url = pick('url') || DESKBRIDGE_URL;
      const h = await reachable(url.replace(/\/$/, '') + '/healthz').catch(() => null);
      if (!h || !h.ok) return { ok: false, message: `DeskBridge isn't answering at ${url}. Is it running?` };
      const info = await h.json().catch(() => ({}));
      const token = pick('deskbridgeToken');
      if (!token) return { ok: true, partial: true, message: `DeskBridge ${info.version || ''} is running. Add a token to list its sessions.`.replace('  ', ' ') };
      const list = await deskbridgeSessions(url, token);
      return { ok: true, message: `Connected: ${list.length} session${list.length === 1 ? '' : 's'} on DeskBridge.`, sessions: list.slice(0, 50) };
    }
    const parts = [];
    const cmd = pick('command') || b.bin;
    const v = await version(cmd).catch((e) => { parts.push(e.message); return ''; });
    if (v) parts.push(`${cmd}: ${v}`);
    const endpoint = pick('endpoint');
    if (endpoint) {
      const r = await reachable(endpoint).catch(() => null);
      parts.push(r ? `Endpoint answers (HTTP ${r.status})` : `Endpoint ${endpoint} isn't answering`);
      if (r && !v) return { ok: true, message: parts.join(' · ') };
    }
    if (id === 'gemini' && pick('geminiApiKey') && testKey) {
      const k = await testKey('gemini', pick('geminiApiKey'));
      parts.push(k.ok ? 'API key works' : `API key refused (${k.msg})`);
    }
    if (id === 'codex' && pick('openaiApiKey')) {
      const r = await fetch('https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${pick('openaiApiKey')}` }, signal: AbortSignal.timeout(10000) }).catch(() => null);
      parts.push(r && r.ok ? 'API key works' : `API key refused${r ? ` (HTTP ${r.status})` : ''}`);
    }
    return { ok: !!v, message: parts.join(' · ') || 'No answer' };
  } catch (e) {
    return { ok: false, message: e.message };
  }
}

/** The models a frontline provider offers, with notes. { ok, what, list: [{ id, note }] } or { ok: false, message }. */
async function frontModels(key, pick, testKey) {
  const f = FRONTLINE[key];
  if (key === 'ollama') {
    const url = (pick('ollamaUrl') || 'http://127.0.0.1:11434').replace(/\/$/, '');
    const r = await reachable(url + '/api/tags').catch(() => null);
    if (!r || !r.ok) return { ok: false, message: `Ollama isn't answering at ${url}. Install it from ollama.com and start it.` };
    const list = ((await r.json()).models || []).map((m) => ({ id: m.name, note: note('ollama', m.name) }));
    if (!list.length) return { ok: false, message: 'Ollama is running but has no models. In a terminal: ollama pull llama3.2' };
    return { ok: true, what: 'Ollama is running', list };
  }
  const k = pick(f.keyField);
  if (key === 'anthropic' || key === 'gemini') {
    if (!k) return { ok: false, message: 'Paste an API key first.' };
    const r = await testKey(key, k);
    if (!r.ok) return { ok: false, message: `API key refused (${r.msg})` };
    let list = (r.models || []).map((id) => ({ id, note: note(key, id) }));
    if (key === 'gemini') {
      const top = [['gemini-flash-latest', 'Flash · fast · best for talking'], ['gemini-flash-lite-latest', 'Flash-Lite · fastest'], ['gemini-pro-latest', 'Pro · most capable · slowest']].map(([id, n]) => ({ id, note: n }));
      list = [...top, ...list.filter((m) => !top.some((t) => t.id === m.id))];
    }
    return { ok: true, what: 'API key works', list };
  }
  // OpenAI-compatible: OpenAI, Groq, OpenRouter, a custom endpoint.
  const base = (f.base || pick('customBaseUrl') || '').replace(/\/$/, '');
  if (!base) return { ok: false, message: 'Type the base URL first, e.g. https://api.example.com/v1' };
  if (!k && key !== 'openrouter' && key !== 'custom') return { ok: false, message: 'Paste an API key first.' };
  const r = await fetch(base + '/models', { headers: k ? { authorization: `Bearer ${k}` } : {}, signal: AbortSignal.timeout(12000) }).catch((e) => ({ ok: false, status: e.message }));
  if (!r.ok) return { ok: false, message: r.status === 401 || r.status === 403 ? 'API key refused' : `No answer from ${base} (${r.status})` };
  const data = ((await r.json()).data || []);
  const list = data.map((m) => {
    const price = m.pricing && m.pricing.prompt !== undefined ? Number(m.pricing.prompt) * 1e6 : undefined;
    return { id: m.id, note: note(key, m.id, { price: Number.isFinite(price) ? price : undefined, free: price === 0 }) };
  }).filter((m) => key !== 'openai' || /^(gpt|o\d|chatgpt)/.test(m.id));
  return { ok: true, what: key === 'openrouter' && !k ? 'OpenRouter answers (add a key to use it)' : 'API key works', list };
}

/** Store what the connect panel typed: secrets encrypted, the rest under liveConnect[id]. */
function save(id, values = {}) {
  const front = id.startsWith('front:');
  const b = front ? FRONTLINE[id.slice(6)] : BRAINS[id];
  if (!b) return false;
  const cfg = C.load();
  const conn = { ...(cfg.liveConnect || {}) };
  const mine = { ...(conn[id] || {}) };
  const patch = {};
  for (const f of b.fields) {
    if (!(f in values)) continue;
    const v = String(values[f] || '').trim().slice(0, 4000);
    if (SECRET_FIELDS.has(f)) { if (v) patch[f] = v; } else if (CONFIG_FIELDS.has(f)) { if (v) patch[f] = v; }
    else if (front && f === 'model') { if (v) { mine.model = v; if (cfg.liveFrontline === id.slice(6)) Object.assign(patch, modelPatch(id.slice(6), v)); } }
    else if (v) mine[f] = v; else delete mine[f];
  }
  conn[id] = mine;
  patch.liveConnect = conn;
  C.save(patch);
  return true;
}

/** What the window shows for each brain's fields: stored values, secrets only as "saved". */
function fieldsOf(cfg) {
  const out = {};
  const all = [...Object.entries(BRAINS), ...Object.entries(FRONTLINE).map(([k, v]) => ['front:' + k, v])];
  for (const [id, b] of all) {
    const conn = (cfg.liveConnect && cfg.liveConnect[id]) || {};
    out[id] = Object.fromEntries(b.fields.map((f) => [f, SECRET_FIELDS.has(f) ? (cfg[f] ? '•saved' : '') : CONFIG_FIELDS.has(f) ? cfg[f] || '' : conn[f] || '']));
  }
  return out;
}

/** The config patch for a frontline choice: the provider and its model. */
function modelPatch(id, model) {
  const f = FRONTLINE[id];
  if (!f || !model) return {};
  return { [f.modelKey || 'openaiModel']: model };
}
function frontlinePatch(id, cfg = C.load()) {
  const f = FRONTLINE[id];
  if (!f) return null;
  if (f.harness) {
    let agent = null;
    try { agent = require('./live-route').agentFor(f.harness, require('./reactor-host').get().cfg); } catch {}
    return { liveFrontline: id, brainProvider: f.provider, reactorAgent: agent || '', reactorModel: ((cfg.liveConnect || {})['front:' + id] || {}).model || f.defaultModel || '' };
  }
  const chosen = ((cfg.liveConnect || {})['front:' + id] || {}).model || f.defaultModel;
  return { liveFrontline: id, brainProvider: f.provider, ...modelPatch(id, chosen) };
}

module.exports = { BRAINS, FRONTLINE, frontlinePatch, oaiTarget, note, test, save, fieldsOf, deskbridgeSessions, DESKBRIDGE_URL };
