// The `jarvis harness | profile | route | connectors` commands, and `jarvis --agent <name> "…"`.
// They edit ~/.jarvis/reactor.json and run checks directly, so JARVIS doesn't need to be running.

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const config = require('./core/config');
const { Registry, scaffold, loadPlugin } = require('./core/registry');
const { check, report } = require('./testing/conformance');

const COMMANDS = ['harness', 'profile', 'route', 'connectors'];

const HELP = `Harnesses, profiles, routes and connectors (saved in ~/.jarvis/reactor.json):

  jarvis harness list                       every harness: installed, signed in, running
  jarvis harness test <id>                  run the conformance checks against one harness
  jarvis harness new <folder> [--acp <cmd>] start a harness plugin from a template
  jarvis harness add <folder>               install a harness plugin (asks first)
  jarvis harness remove <id>                forget a plugin or ACP harness
  jarvis harness check                      check the whole config for problems
  jarvis harness mcp                        how to give any agent JARVIS's tools (delegate, ask_person…)

  jarvis profile list
  jarvis profile create <name> --harness <id> [--access cli|api-key|local|attach]
         [--mode native|hybrid|reactor] [--model <m>] [--tools a,b] [--provider <p>] [--key-env <VAR>]
  jarvis profile remove <name>
  jarvis agent <name> --profile <profile> [--fallback p1,p2]   put an agent on a profile

  jarvis route list
  jarvis route <work> <agent> [--fallback a,b] [--match word,word]
  jarvis route remove <work>

  jarvis connectors list
  jarvis connectors add <name> <command> [args…]   a local MCP server
  jarvis connectors add <name> https://…            a remote one
  jarvis connectors remove <name>

  jarvis --agent <name> "…"                 run one request on that agent, here in the terminal`;

function flags(args) {
  const out = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) { const k = a.slice(2); const v = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; out[k] = v; }
    else out._.push(a);
  }
  return out;
}
const list = (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined);

class Cli {
  constructor({ file = config.DEFAULT_PATH, out = console.log, err = console.error, ask } = {}) {
    this.file = file; this.out = out; this.err = err; this.ask = ask || askYesNo;
    this.registry = new Registry();
    this.cfg = config.load(file);
  }

  save() {
    if (this.cfg.loadError) { this.err(`✗ ${this.cfg.loadError}`); this.err('Not saved: fix the file first, so nothing in it is lost.'); return 1; }
    const v = config.validate(this.cfg, (id, c) => this.registry.info(id, c));
    if (!v.ok) { for (const e of v.errors) this.err(`✗ ${e.path}: ${e.message}`); this.err('Not saved.'); return 1; }
    config.save(this.cfg, this.file);
    for (const w of v.warnings) this.out(`! ${w.path}: ${w.message}`);
    this.out(`Saved ${this.file}`);
    return 0;
  }

  async run(argv) {
    const [group, sub, ...rest] = argv;
    if (group === 'agent') return this.agent([sub, ...rest]);
    if (!COMMANDS.includes(group) || sub === 'help' || sub === '--help') { this.out(HELP); return group && COMMANDS.includes(group) ? 0 : 2; }
    return this[group](sub, rest);
  }

  // ---------- harness ----------
  async harness(sub, rest) {
    const f = flags(rest);
    switch (sub || 'list') {
      case 'list': {
        const rows = this.registry.list(this.cfg);
        for (const h of rows) {
          const a = this.registry.get(h.id, this.cfg);
          const d = a ? await a.detect({ attach: (this.cfg.harnesses[h.id] || {}).attach }) : { installed: false, detail: h.error };
          const state = d.running ? 'running' : d.installed ? (d.signedIn === false ? 'installed, not signed in' : d.signedIn ? 'installed, signed in' : 'installed') : 'not installed';
          this.out(`${h.id.padEnd(12)} ${h.label.padEnd(20)} ${state}${d.version ? ` · ${d.version}` : ''}${h.source !== 'built-in' ? ` · ${h.source}` : ''}${h.error ? ` · ${h.error}` : ''}`);
        }
        return 0;
      }
      case 'check': {
        const v = config.validate(this.cfg, (id, c) => this.registry.info(id, c));
        for (const e of v.errors) this.out(`✗ ${e.path}: ${e.message}`);
        for (const w of v.warnings) this.out(`! ${w.path}: ${w.message}`);
        if (v.ok) this.out(`The config is fine: ${Object.keys(this.cfg.profiles).length} profiles, ${Object.keys(this.cfg.agents).length} agents, ${this.cfg.routes.length} routes, ${this.cfg.connectors.length} connectors.`);
        return v.ok ? 0 : 1;
      }
      case 'test': {
        const id = f._[0];
        const a = id && this.registry.get(id, this.cfg);
        if (!a) { this.err(id ? `No harness "${id}". See: jarvis harness list` : 'jarvis harness test <id>'); return 2; }
        const profile = Object.values(this.cfg.profiles).find((p) => p.harness === id) || {};
        this.out(`Checking ${a.label}${profile.model ? ` (${profile.model})` : ''}. This sends a few short prompts and may use your plan or key…`);
        const results = await check(a, { cwd: process.cwd(), model: profile.model || f.model, mode: profile.mode, provider: profile.provider, keyEnv: profile.keyEnv, access: profile.access, tools: profile.tools, settings: { ...(this.cfg.harnesses[id] || {}), ...(profile.settings || {}) } }, { scripted: !!f.scripted });
        const r = report(results); this.out(r.text); return r.ok ? 0 : 1;
      }
      case 'new': {
        const dir = f._[0]; if (!dir) { this.err('jarvis harness new <folder> [--id <id>] [--acp <command>]'); return 2; }
        const id = f.id || path.basename(path.resolve(dir)).toLowerCase().replace(/[^a-z0-9-]/g, '-');
        const m = scaffold(path.resolve(dir), { id, name: f.name || id, kind: f.acp ? 'acp' : 'adapter', command: typeof f.acp === 'string' ? f.acp : '' });
        this.out(`Made ${path.resolve(dir)} (${m.acp ? 'an ACP harness: no code needed' : 'edit index.js'}). Then: jarvis harness add ${dir} && jarvis harness test ${id}`);
        return 0;
      }
      case 'add': {
        const dir = f._[0] && path.resolve(f._[0]);
        if (!dir || !fs.existsSync(path.join(dir, 'harness.json'))) { this.err('jarvis harness add <folder with a harness.json>'); return 2; }
        let a; try { a = loadPlugin(dir); } catch (e) { this.err(`✗ ${e.message}`); return 1; }
        const m = a.manifest;
        this.out(`${m.name} ${m.version} (${m.id})${m.acp ? ` runs: ${m.acp.join(' ')}` : ` runs code from ${path.join(dir, m.entry)}`}`);
        for (const t of m.touches || ['(it does not say what it touches)']) this.out(`  may touch: ${t}`);
        this.out('A harness plugin can do anything JARVIS can do on this Mac.');
        if (!f.yes && !(await this.ask('Install it? [y/N] '))) { this.out('Not installed.'); return 1; }
        this.cfg.harnesses[m.id] = { ...(this.cfg.harnesses[m.id] || {}), plugin: dir };
        return this.save();
      }
      case 'mcp': {
        // How to give any harness JARVIS's own tools (delegate, jobs, ask_person, notify, remember).
        const server = path.join(__dirname, 'mcp', 'server.js');
        const node = process.execPath;
        this.out(`JARVIS's MCP server: ${server}\nIt gives an agent: delegate, jobs, ask_person, notify, remember.\n`);
        this.out(`Claude Code   claude mcp add jarvis -- "${node}" "${server}"`);
        this.out(`Codex CLI     codex mcp add jarvis -- "${node}" "${server}"`);
        this.out(`Gemini CLI    gemini mcp add jarvis "${node}" "${server}"`);
        this.out(`OpenCode      in opencode.json: "mcp": { "jarvis": { "type": "local", "command": ["${node}", "${server}"] } }`);
        this.out(`Hermes        in ~/.hermes/config.yaml:\n                mcp_servers:\n                  jarvis:\n                    command: "${node}"\n                    args: ["${server}"]`);
        this.out(`Anything else { "command": "${node}", "args": ["${server}"] }`);
        this.out('\nHarnesses that JARVIS starts itself get it when you add it as a connector: jarvis connectors add jarvis "' + node + '" "' + server + '"');
        return 0;
      }
      case 'remove': {
        const id = f._[0];
        if (!this.cfg.harnesses[id]) { this.err(`No added harness "${id}" (built-in harnesses can't be removed).`); return 1; }
        delete this.cfg.harnesses[id];
        return this.save();
      }
      default: this.out(HELP); return 2;
    }
  }

  // ---------- profiles and agents ----------
  async profile(sub, rest) {
    const f = flags(rest);
    if (!sub || sub === 'list') {
      for (const [n, p] of Object.entries(this.cfg.profiles)) this.out(`${n.padEnd(16)} ${p.harness}${p.provider ? `/${p.provider}` : ''} · ${p.access || 'default access'} · ${p.mode || 'native'}${p.model ? ` · ${p.model}` : ''}${p.tools ? ` · tools ${p.tools.join(',') || 'none'}` : ''}`);
      return 0;
    }
    if (sub === 'remove') {
      const n = f._[0];
      const users = Object.entries(this.cfg.agents).filter(([, a]) => a.profile === n || (a.fallback || []).includes(n)).map(([k]) => k);
      if (users.length) { this.err(`${n} is used by ${users.join(', ')}. Move them to another profile first.`); return 1; }
      delete this.cfg.profiles[n]; return this.save();
    }
    if (sub === 'create') {
      const n = f._[0];
      if (!n || !f.harness) { this.err('jarvis profile create <name> --harness <id> [--access …] [--mode …] [--model …]'); return 2; }
      const p = { harness: f.harness };
      for (const k of ['access', 'mode', 'model', 'provider']) if (typeof f[k] === 'string') p[k] = f[k];
      if (typeof f['key-env'] === 'string') p.keyEnv = f['key-env'];
      if (f.tools !== undefined) p.tools = f.tools === true ? [] : list(f.tools);
      this.cfg.profiles[n] = p;
      return this.save();
    }
    this.out(HELP); return 2;
  }

  async agent([name, ...rest]) {
    const f = flags(rest);
    if (!name || !f.profile) { this.err('jarvis agent <name> --profile <profile> [--fallback p1,p2]'); return 2; }
    this.cfg.agents[name] = { ...(this.cfg.agents[name] || {}), profile: f.profile };
    if (f.fallback) this.cfg.agents[name].fallback = list(f.fallback);
    return this.save();
  }

  // ---------- routes ----------
  async route(sub, rest) {
    const f = flags(rest);
    if (!sub || sub === 'list') {
      if (!this.cfg.routes.length) this.out('No routes yet. Example: jarvis route coding friday --fallback jarvis');
      for (const r of this.cfg.routes) this.out(`${r.work.padEnd(12)} → ${r.agent}${r.fallback && r.fallback.length ? `, then ${r.fallback.join(', ')}` : ''}${r.match ? ` (words: ${r.match.join(', ')})` : ''}`);
      return 0;
    }
    if (sub === 'remove') { this.cfg.routes = this.cfg.routes.filter((r) => r.work !== f._[0]); return this.save(); }
    const agent = f._[0];
    if (!agent) { this.err('jarvis route <work> <agent> [--fallback a,b] [--match word,word]'); return 2; }
    const r = { work: sub, agent };
    if (f.fallback) r.fallback = list(f.fallback);
    if (f.match) r.match = list(f.match);
    this.cfg.routes = [...this.cfg.routes.filter((x) => x.work !== sub), r];
    return this.save();
  }

  // ---------- connectors ----------
  async connectors(sub, rest) {
    if (!sub || sub === 'list') {
      if (!this.cfg.connectors.length) this.out('No connectors yet. Example: jarvis connectors add files npx -y @modelcontextprotocol/server-filesystem ~/Documents');
      for (const c of this.cfg.connectors) this.out(`${c.name.padEnd(14)} ${c.url || [c.command, ...(c.args || [])].join(' ')}`);
      return 0;
    }
    if (sub === 'remove') { this.cfg.connectors = this.cfg.connectors.filter((c) => c.name !== rest[0]); return this.save(); }
    if (sub === 'add') {
      const [name, target, ...args] = rest;
      if (!name || !target) { this.err('jarvis connectors add <name> <command> [args…] | <https://url>'); return 2; }
      const c = /^https?:\/\//.test(target) ? { name, url: target } : { name, command: target, args };
      this.cfg.connectors = [...this.cfg.connectors.filter((x) => x.name !== name), c];
      return this.save();
    }
    this.out(HELP); return 2;
  }
}

/** `jarvis --agent <name> "…"`: one request on one agent, streamed here, approvals asked here. */
async function runOnAgent(agent, text, { file = config.DEFAULT_PATH, out = process.stdout, ask = askYesNo } = {}) {
  const { Reactor } = require('./index');
  const reactor = new Reactor({ configPath: file, cwd: process.cwd() });
  const v = reactor.validate();
  if (!v.ok) { for (const e of v.errors) console.error(`✗ ${e.path}: ${e.message}`); return 1; }
  reactor.on('approval', async (job, e) => reactor.answer(job.id, e.id, await ask(`\n${job.agent} wants to: ${e.title}${e.detail ? ` (${e.detail.slice(0, 120)})` : ''}. Allow? [y/N] `)));
  reactor.on('event', (job, e) => {
    if (e.type === 'text.delta') out.write(e.text);
    else if (e.type === 'tool.started') out.write(`\n· ${e.title}\n`);
    else if (e.type === 'error') out.write(`\n${e.fatal ? '✗' : '!'} ${e.message}\n`);
  });
  const job = reactor.run({ agent, text });
  process.on('SIGINT', () => reactor.cancel(job.id));
  const r = await job.done;
  out.write(`\n${job.agent ? `(${job.agent} on ${job.harness || '?'})` : ''}\n`);
  await reactor.close();
  return r.ok ? 0 : 1;
}

function askYesNo(q) {
  if (!process.stdin.isTTY) return Promise.resolve(false);
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  return new Promise((resolve) => rl.question(q, (a) => { rl.close(); resolve(/^y(es)?$/i.test(a.trim())); }));
}

module.exports = { Cli, runOnAgent, COMMANDS, HELP };
