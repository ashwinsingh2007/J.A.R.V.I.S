// Brains for the Live window: which are set up here, how each is connected, and "Test connection".
// Several may be on at once (cfg.liveBrains), one is the default (cfg.liveBrain). DeskBridge is a
// connection layer: through it Jarvis reaches the Claude Code, Codex and Gemini CLI sessions of every
// computer DeskBridge has, not only this one's CLIs.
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
const SECRET_FIELDS = new Set(['geminiApiKey', 'openaiApiKey', 'deskbridgeToken']);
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
  const b = BRAINS[id];
  if (!b) return { ok: false, message: 'Unknown brain' };
  const cfg = C.load();
  const conn = (cfg.liveConnect && cfg.liveConnect[id]) || {};
  const pick = (k) => (values[k] !== undefined && values[k] !== '' ? values[k] : SECRET_FIELDS.has(k) ? cfg[k] : conn[k]) || '';
  try {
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

/** Store what the connect panel typed: secrets encrypted, the rest under liveConnect[id]. */
function save(id, values = {}) {
  const b = BRAINS[id];
  if (!b) return false;
  const cfg = C.load();
  const conn = { ...(cfg.liveConnect || {}) };
  const mine = { ...(conn[id] || {}) };
  const patch = {};
  for (const f of b.fields) {
    if (!(f in values)) continue;
    const v = String(values[f] || '').trim().slice(0, 4000);
    if (SECRET_FIELDS.has(f)) { if (v) patch[f] = v; }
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
  for (const [id, b] of Object.entries(BRAINS)) {
    const conn = (cfg.liveConnect && cfg.liveConnect[id]) || {};
    out[id] = Object.fromEntries(b.fields.map((f) => [f, SECRET_FIELDS.has(f) ? (cfg[f] ? '•saved' : '') : conn[f] || '']));
  }
  return out;
}

module.exports = { BRAINS, test, save, fieldsOf, deskbridgeSessions, DESKBRIDGE_URL };
