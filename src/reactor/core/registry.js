// Which harnesses exist: the built-in adapters, any ACP harness added by its start command alone, and plugins
// (a folder with a harness.json manifest). The same lookup answers config validation.

const fs = require('fs');
const path = require('path');
const { assertAdapter, AdapterError } = require('./contract');
const { createAcpAdapter } = require('../adapters/acp');
const { claudeCode, amp } = require('../adapters/claude-code');
const { codex } = require('../adapters/codex');
const { hermes } = require('../adapters/hermes');
const { openclaw } = require('../adapters/openclaw');
const { builtin } = require('../adapters/builtin');
const proc = require('./proc');

const gemini = createAcpAdapter({
  id: 'gemini', label: 'Gemini CLI', command: 'gemini', args: ['--experimental-acp'], access: ['cli', 'api-key'],
  async detectAuth() { return !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || fs.existsSync(path.join(require('os').homedir(), '.gemini', 'oauth_creds.json'))); },
});
const opencode = createAcpAdapter({ id: 'opencode', label: 'OpenCode', command: 'opencode', args: ['acp'], access: ['cli', 'api-key', 'local'] });

// Second routes for harnesses whose own route can't stop to ask: Zed's ACP wrappers (fetched with npx).
const ROUTES = {
  'claude-code': { acp: () => createAcpAdapter({ id: 'claude-code', label: 'Claude Code (ACP)', command: 'npx', args: ['-y', '@zed-industries/claude-agent-acp@0.23.1'], access: ['cli', 'api-key'], versionArgs: null, subagents: true }) },
  codex: { acp: () => createAcpAdapter({ id: 'codex', label: 'Codex (ACP)', command: 'npx', args: ['-y', '@zed-industries/codex-acp@0.16.0'], access: ['cli', 'api-key'], versionArgs: null }) },
};

const BUILTIN = { 'claude-code': claudeCode, codex, gemini, opencode, hermes, openclaw, amp, builtin };

const MANIFEST_FIELDS = ['id', 'name', 'version', 'entry'];

/** Reads and checks a plugin folder's harness.json, then loads its adapter. */
function loadPlugin(dir) {
  const file = path.join(dir, 'harness.json');
  let m;
  try { m = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new AdapterError(`can't read ${file}: ${e.message}`); }
  const missing = MANIFEST_FIELDS.filter((k) => !m[k]);
  if (missing.length) throw new AdapterError(`${file} is missing ${missing.join(', ')}`);
  if (m.acp) {   // an ACP harness needs no code: { "acp": ["my-agent", "--acp"] }
    const [command, ...args] = m.acp;
    return Object.assign(createAcpAdapter({ id: m.id, label: m.name, command, args, access: m.access, modes: m.modes }), { manifest: m, source: 'plugin' });
  }
  const entry = path.resolve(dir, m.entry);
  if (!entry.startsWith(path.resolve(dir) + path.sep)) throw new AdapterError(`${file}: entry must be inside the plugin folder`);
  const mod = require(entry);
  const adapter = typeof mod === 'function' ? mod(require('../kit'), m) : mod.adapter || mod.default || mod;
  assertAdapter(adapter);
  if (adapter.id !== m.id) throw new AdapterError(`${file} says id "${m.id}" but the adapter says "${adapter.id}"`);
  return Object.assign(adapter, { manifest: m, source: 'plugin' });
}

class Registry {
  constructor() { this.plugins = new Map(); this.errors = new Map(); }

  /** The adapter for a harness id, taking this config's harness entry into account (route, ACP command, plugin). */
  get(id, cfg = {}) {
    const h = (cfg.harnesses && cfg.harnesses[id]) || {};
    if (h.plugin) {
      if (!this.plugins.has(h.plugin)) {
        try { this.plugins.set(h.plugin, loadPlugin(h.plugin)); this.errors.delete(id); }
        catch (e) { this.errors.set(id, e.message); return null; }
      }
      return this.plugins.get(h.plugin);
    }
    if (Array.isArray(h.acp) && h.acp.length) {
      const [command, ...args] = h.acp;
      return Object.assign(createAcpAdapter({ id, label: h.label || id, command, args, access: h.access, modes: h.modes }), { source: 'acp-config' });
    }
    if (h.route && ROUTES[id] && ROUTES[id][h.route]) return ROUTES[id][h.route]();
    return BUILTIN[id] || null;
  }

  /** { access, modes } for config validation, or null when the harness is unknown. */
  info(id, cfg) { const a = this.get(id, cfg); return a ? { access: a.access, modes: a.modes, approvals: !!a.capabilities().approvals } : null; }

  /** Every harness this config can use: built-ins first, then config-added and plugin ones. */
  list(cfg = {}) {
    const ids = new Set([...Object.keys(BUILTIN), ...Object.keys(cfg.harnesses || {})]);
    return [...ids].map((id) => {
      const a = this.get(id, cfg);
      return { id, label: a ? a.label : id, source: a ? a.source || 'built-in' : 'broken', access: a ? a.access : [], modes: a ? a.modes : [], error: this.errors.get(id) || (a ? '' : 'unknown harness') };
    });
  }
}

/** Starts a plugin folder from a template (`jarvis harness new`). kind: 'acp' | 'adapter'. */
function scaffold(dir, { id, name = id, kind = 'adapter', command = '' } = {}) {
  if (!/^[a-z][a-z0-9-]*$/.test(id || '')) throw new AdapterError('a harness id is lowercase letters, digits and dashes');
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new AdapterError(`${dir} already exists and isn't empty`);
  fs.mkdirSync(dir, { recursive: true });
  const manifest = { id, name, version: '0.1.0', entry: 'index.js', access: ['cli'], modes: ['native'], settings: {}, touches: ['Runs the harness program and the tools it uses'] };
  if (kind === 'acp') manifest.acp = [command || id, '--acp'];
  fs.writeFileSync(path.join(dir, 'harness.json'), JSON.stringify(manifest, null, 2) + '\n');
  if (kind !== 'acp') fs.writeFileSync(path.join(dir, 'index.js'), TEMPLATE.replaceAll('__ID__', id).replaceAll('__NAME__', name));
  fs.writeFileSync(path.join(dir, 'README.md'), `# ${name}\n\nA JARVIS harness plugin.\n\n- Install: \`jarvis harness add ${dir}\`\n- Check it: \`jarvis harness test ${id}\`\n`);
  return manifest;
}

const TEMPLATE = `// __NAME__: a JARVIS harness adapter. JARVIS calls this function with its toolkit (kit) and this plugin's
// harness.json (manifest), and uses the adapter it returns. Keep to the shared events
// (session.started, text.delta, tool.started/finished, approval.requested, turn.done ...).
// Check it with: jarvis harness test __ID__
module.exports = (kit, manifest) => {
  const { BaseSession, ev } = kit;

  class Session extends BaseSession {
    async run(turn, out) {
      out.push(ev('session.started', { harness: manifest.id, model: this.options.model || '', sessionId: '' }));
      // Talk to your harness here: stream its reply as text.delta, tools as tool.started/tool.finished,
      // and ask first with await this.askApproval(out, { id, title }) before anything risky.
      const text = 'Hello from __NAME__: ' + (turn.text || '');
      out.push(ev('text.delta', { text }));
      out.push(ev('text.done', { text }));
      out.push(ev('turn.done', { stopReason: 'end_turn', text }));
    }
  }

  return {
    id: manifest.id, label: manifest.name, access: manifest.access || ['cli'], modes: manifest.modes || ['native'],
    async detect() { return { installed: true, signedIn: null, running: false, version: manifest.version, detail: '' }; },
    capabilities: () => ({ approvals: true, mcp: false, systemPrompt: true, subagents: false, attach: false, cancel: true }),
    async start(options) { return new Session(manifest.id, options); },
  };
};
`;

module.exports = { Registry, BUILTIN, ROUTES, loadPlugin, scaffold, which: proc.which };
