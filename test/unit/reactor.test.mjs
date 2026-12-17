// Reactor, the harness layer: config checks, routing, hooks, connectors, plugins, every adapter against its
// fake (through the same conformance checks `jarvis harness test` runs), and jobs in parallel with fallback.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const R = path.resolve(import.meta.dirname, '../../src/reactor');
const { Reactor } = require(`${R}/index.js`);
const config = require(`${R}/core/config.js`);
const { Registry, scaffold, loadPlugin } = require(`${R}/core/registry.js`);
const { route, classify } = require(`${R}/core/router.js`);
const { hooksFor } = require(`${R}/core/hooks.js`);
const C = require(`${R}/core/connectors.js`);
const { EventStream, ev, collect } = require(`${R}/core/events.js`);
const { check } = require(`${R}/testing/conformance.js`);
const { streamJsonAdapter, claudeCode } = require(`${R}/adapters/claude-code.js`);
const { codex } = require(`${R}/adapters/codex.js`);
const { hermes } = require(`${R}/adapters/hermes.js`);
const { openclaw } = require(`${R}/adapters/openclaw.js`);
const { builtin } = require(`${R}/adapters/builtin.js`);
const { startFakeOpenAI } = require(`${R}/testing/fakes/openai-server.js`);
const { startFakeOpenClaw } = require(`${R}/testing/fakes/openclaw-gateway.js`);

const FAKES = `${R}/testing/fakes`;
const ACP = [process.execPath, `${FAKES}/acp-agent.js`];
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'reactor-test-'));
const passed = (results) => { const bad = results.filter((r) => !r.ok); assert.deepEqual(bad, [], bad.map((r) => `${r.name}: ${r.detail}`).join('\n')); };

describe('events', () => {
  test('a stream ends after turn.done and taps see everything', async () => {
    const s = new EventStream(); const seen = [];
    s.tap((e) => seen.push(e.type));
    s.push(ev('text.delta', { text: 'a' })); s.push(ev('turn.done', { stopReason: 'end_turn' })); s.push(ev('text.delta', { text: 'late' }));
    const r = await collect(s);
    assert.equal(r.text, 'a'); assert.deepEqual(seen, ['text.delta', 'turn.done']);
  });
  test('unknown event types are refused', () => assert.throws(() => ev('nonsense')));
});

describe('config', () => {
  const reg = new Registry();
  const info = (id, c) => reg.info(id, c);
  test('a plan sign-in with our own loop is refused, with hybrid suggested', () => {
    const v = config.validate({ profiles: { p: { harness: 'builtin', access: 'cli', provider: 'openai' } }, agents: { a: { profile: 'p' } } }, info);
    assert.equal(v.ok, false);
    assert.match(v.errors.map((e) => e.message).join(' '), /hybrid/);
  });
  test('unknown harness, missing profile, bad route and bad mode are all explained', () => {
    const v = config.validate({
      profiles: { p: { harness: 'nope' }, q: { harness: 'codex', mode: 'hybrid' } },
      agents: { a: { profile: 'missing' }, b: { profile: 'q' } },
      routes: [{ work: 'coding', agent: 'ghost' }],
      connectors: [{ name: 'x' }, { name: 'x', command: 'y' }],
    }, info);
    const text = v.errors.map((e) => `${e.path}: ${e.message}`).join('\n');
    for (const want of [/not a known harness/, /no profile named "missing"/, /no agent named "ghost"/, /can't run in "hybrid"/, /listed twice/, /needs a command/]) assert.match(text, want);
  });
  test('a good config passes, and load/save round-trips with mode 600', () => {
    const dir = tmp(); const f = path.join(dir, 'reactor.json');
    const cfg = { profiles: { p: { harness: 'claude-code', access: 'cli', mode: 'hybrid', tools: ['Read'] } }, agents: { jarvis: { profile: 'p' } }, routes: [], connectors: [] };
    assert.equal(config.validate(cfg, info).ok, true);
    config.save(cfg, f);
    assert.equal(fs.statSync(f).mode & 0o777, 0o600);
    assert.deepEqual(config.load(f).profiles, cfg.profiles);
    assert.equal(config.load(path.join(dir, 'missing.json')).agents.jarvis.profile, 'default');
  });
  test('profiles get all connectors, some, or none', () => {
    const cfg = { connectors: [{ name: 'a', command: 'x' }, { name: 'b', url: 'https://b' }] };
    assert.equal(config.connectorsFor(cfg, {}).length, 2);
    assert.deepEqual(config.connectorsFor(cfg, { connectors: ['b'] }).map((c) => c.name), ['b']);
    assert.equal(config.connectorsFor(cfg, { connectors: 'none' }).length, 0);
  });
});

describe('connectors', () => {
  const list = [{ name: 'gmail', command: 'gm', args: ['--x'], env: { T: '1' } }, { name: 'web', url: 'https://w', headers: { A: 'b' } }];
  test('ACP drops remote servers unless the agent takes HTTP', () => {
    assert.deepEqual(C.toAcp(list, {}).skipped, ['web']);
    const ok = C.toAcp(list, { mcpCapabilities: { http: true } });
    assert.equal(ok.mcpServers.length, 2);
    assert.deepEqual(ok.mcpServers[0].env, [{ name: 'T', value: '1' }]);
  });
  test('each harness gets its own format', () => {
    assert.equal(C.toClaude(list).mcpServers.web.type, 'http');
    assert.equal(C.toCodex(list).mcp_servers.web.url, 'https://w');
    assert.equal(C.toGemini(list).mcpServers.web.httpUrl, 'https://w');
  });
});

describe('router', () => {
  const cfg = config.normalize({ agents: { jarvis: { profile: 'p' }, friday: { profile: 'p' }, vision: { profile: 'p' } }, routes: [{ work: 'coding', agent: 'friday', fallback: ['jarvis'] }, { work: 'research', agent: 'vision', match: ['investigate'] }] });
  test('by name first', () => assert.deepEqual([route(cfg, { text: 'Friday, check mail' }).agent, route(cfg, { text: 'Friday, check mail' }).text], ['friday', 'check mail']));
  test('then by kind of work, the route\'s own words before the built-in ones', () => {
    assert.equal(route(cfg, { text: 'fix the failing test in the repo' }).agent, 'friday');
    assert.deepEqual(route(cfg, { text: 'fix the bug' }).fallback, ['jarvis']);
    assert.equal(classify(cfg, 'please investigate this'), 'research');
  });
  test('then the default agent; a name that isn\'t an agent is just text', () => {
    assert.equal(route(cfg, { text: 'what time is it' }).agent, 'jarvis');
    assert.equal(route(cfg, { text: 'Note: buy milk' }).agent, 'jarvis');
    assert.equal(route(cfg, { agent: 'ghost', text: 'x' }), null);
  });
  test('"test" inside another word is not coding', () => assert.equal(classify(cfg, 'the latest news'), null));
});

describe('hooks', () => {
  test('beforeTurn can rewrite or block; beforeTool can refuse with exit code 2', async () => {
    const h = hooksFor({ hooks: { beforeTurn: 'cat >/dev/null; echo \'{"text":"rewritten"}\'', beforeTool: 'cat >/dev/null; echo "no pushes" >&2; exit 2' } });
    assert.equal((await h.beforeTurn('hi')).text, 'rewritten');
    const v = await h.beforeTool({ name: 'Bash', args: { command: 'git push' } });
    assert.equal(v.allow, false); assert.match(v.reason, /no pushes/);
  });
  test('a JS hook gets the context', async () => {
    const dir = tmp(); const f = path.join(dir, 'h.js');
    fs.writeFileSync(f, 'module.exports = (c) => ({ allow: c.tool !== "rm" , reason: "not rm" });');
    const h = hooksFor({ hooks: { beforeTool: f } });
    assert.equal((await h.beforeTool({ name: 'rm' })).allow, false);
    assert.equal((await h.beforeTool({ name: 'ls' })).allow, true);
  });
  test('a broken or slow guard fails closed', async () => {
    assert.equal((await hooksFor({ hooks: { beforeTool: 'exit 1' } }).beforeTool({ name: 'x' })).allow, false);
    assert.equal((await hooksFor({ hooks: { beforeTool: { command: 'sleep 3', timeoutMs: 200 } } }).beforeTool({ name: 'x' })).allow, false);
    assert.equal((await hooksFor({ hooks: { beforeTurn: 'exit 1' } }).beforeTurn('x')).block, true);
  });
});

describe('registry and plugins', () => {
  test('all eight built-in harnesses are listed', () => {
    const ids = new Registry().list({}).map((h) => h.id);
    for (const id of ['claude-code', 'codex', 'gemini', 'opencode', 'hermes', 'openclaw', 'amp', 'builtin']) assert.ok(ids.includes(id), id);
  });
  test('an ACP harness needs only its start command', () => {
    const a = new Registry().get('mine', { harnesses: { mine: { acp: ['my-agent', '--acp'] } } });
    assert.equal(a.source, 'acp-config'); assert.deepEqual(a.launch({}), { command: 'my-agent', args: ['--acp'] });
  });
  test('claude-code and codex can switch to their ACP route', () => {
    const a = new Registry().get('claude-code', { harnesses: { 'claude-code': { route: 'acp' } } });
    assert.match(a.label, /ACP/);
  });
  test('a scaffolded plugin loads and passes the conformance checks', async () => {
    const dir = path.join(tmp(), 'hello'); scaffold(dir, { id: 'hello', name: 'Hello' });
    const reg = new Registry();
    const a = reg.get('hello', { harnesses: { hello: { plugin: dir } } });
    assert.equal(a.source, 'plugin');
    passed(await check(a, { cwd: '/tmp' }, { prompt: 'hi' }));
  });
  test('broken plugins are explained, not crashed on', () => {
    const dir = tmp(); fs.writeFileSync(path.join(dir, 'harness.json'), '{"id":"x"}');
    assert.throws(() => loadPlugin(dir), /missing name, version, entry/);
    const reg = new Registry();
    assert.equal(reg.get('x', { harnesses: { x: { plugin: dir } } }), null);
    assert.match(reg.list({ harnesses: { x: { plugin: dir } } }).find((h) => h.id === 'x').error, /missing/);
    const out = tmp(); fs.writeFileSync(path.join(out, 'harness.json'), JSON.stringify({ id: 'y', name: 'Y', version: '1', entry: '../../etc/passwd' }));
    assert.throws(() => loadPlugin(out), /inside the plugin folder/);
  });
});

describe('adapters against their fakes', () => {
  const CONNECTORS = [{ name: 'gmail', command: '/bin/echo' }];
  test('ACP', async () => {
    const a = new Registry().get('fake', { harnesses: { fake: { acp: ACP } } });
    passed(await check(a, { cwd: '/tmp', connectors: CONNECTORS }, { scripted: true }));
  });
  test('ACP reports a signed-out agent as a sign-in problem', async () => {
    const a = new Registry().get('fake', { harnesses: { fake: { acp: ACP } } });
    await assert.rejects(a.start({ cwd: '/tmp', env: { FAKE_ACP_AUTH: '1' } }), (e) => e.code === 'auth' && /Sign in/.test(e.message));
  });
  test('Claude Code (stream-json), hybrid mode passes the right flags', async () => {
    const a = streamJsonAdapter({ ...claudeCode, command: `${FAKES}/claude-stream.js` });
    passed(await check(a, { cwd: '/tmp', mode: 'hybrid', tools: ['Read'], systemPrompt: 'be FRIDAY', connectors: CONNECTORS }, { scripted: true }));
    const s = await a.start({ cwd: '/tmp', mode: 'hybrid', tools: [], systemPrompt: 'be FRIDAY' });
    const args = JSON.parse((await collect(s.send('args'))).text);
    await s.close();
    assert.deepEqual(args.slice(args.indexOf('--tools'), args.indexOf('--tools') + 6), ['--tools', '', '--strict-mcp-config', '--setting-sources', '', '--system-prompt']);
  });
  test('Codex (app-server)', async () => {
    passed(await check(codex, { cwd: '/tmp', connectors: CONNECTORS, settings: { command: `${FAKES}/codex-app-server.js` } }, { scripted: true }));
  });
  test('Hermes, attached to a running gateway', async () => {
    const fake = await startFakeOpenAI({ key: 'k' });
    try { passed(await check(hermes, { access: 'attach', settings: { attach: fake.url, apiKey: 'k' } }, { scripted: true })); }
    finally { await fake.close(); }
  });
  test('OpenClaw, attached to its gateway', async () => {
    const g = await startFakeOpenClaw({ token: 't' });
    try { passed(await check(openclaw, { settings: { attach: g.url, token: 't' } }, { scripted: true })); }
    finally { await g.close(); }
  });
  test('the built-in loop runs connector tools only after approval', async () => {
    const fake = await startFakeOpenAI({ key: 'k' });
    try {
      const s = await builtin.start({ provider: 'openai-compatible', model: 'm', settings: { baseUrl: `${fake.url}/v1`, apiKey: 'k' }, connectors: [{ name: 'tools', command: `${FAKES}/mcp-server.js` }] });
      const yes = s.send('tool'); yes.tap((e) => { if (e.type === 'approval.requested') s.answer(e.id, true); });
      assert.equal((await collect(yes)).text, 'tool said: echo: hi');
      const no = s.send('tool'); no.tap((e) => { if (e.type === 'approval.requested') s.answer(e.id, false); });
      assert.match((await collect(no)).text, /said no/);
      await s.close();
    } finally { await fake.close(); }
  });
});

describe('Reactor jobs', () => {
  const base = () => ({
    harnesses: { fake: { acp: ACP }, broken: { acp: ['/nonexistent/agent'] } },
    profiles: { quick: { harness: 'fake', access: 'cli' }, bad: { harness: 'broken', access: 'cli' } },
    agents: { jarvis: { profile: 'quick' }, friday: { profile: 'bad', fallback: ['quick'] }, vision: { profile: 'quick' }, ghost: { profile: 'bad' } },
    routes: [{ work: 'coding', agent: 'friday' }, { work: 'research', agent: 'vision' }],
    maxParallelJobs: 3,
  });
  test('different agents run at the same time; the same agent waits its turn', async () => {
    const r = new Reactor({ config: base(), cwd: '/tmp' });
    try {
      const a = r.run({ agent: 'jarvis', text: 'slow' }), b = r.run({ agent: 'vision', text: 'ping' }), c = r.run({ agent: 'jarvis', text: 'ping' });
      assert.equal((await b.done).text, 'pong');
      assert.equal(c.status, 'queued');
      r.cancel(a.id);
      assert.equal((await a.done).stopReason, 'cancelled');
      assert.equal((await c.done).text, 'pong');
    } finally { await r.close(); }
  });
  test('a harness that can\'t start falls back to the next profile, and says so', async () => {
    const r = new Reactor({ config: base(), cwd: '/tmp' });
    try {
      const j = r.run({ text: 'Friday, ping' });
      const res = await j.done;
      assert.equal(res.text, 'pong'); assert.equal(j.profile, 'quick');
      assert.ok(j.events.some((e) => e.code === 'fallback'));
      const g = await r.run({ agent: 'ghost', text: 'ping' }).done;
      assert.equal(g.ok, false); assert.match(g.error, /no harness/);
    } finally { await r.close(); }
  });
  test('approvals go to the listener; with none, nothing is approved', async () => {
    const r = new Reactor({ config: base(), cwd: '/tmp', approvalTimeoutMs: 300 });
    try {
      assert.equal((await r.run({ agent: 'jarvis', text: 'tool' }).done).text, 'denied');
      r.on('approval', (job, e) => r.answer(job.id, e.id, true));
      assert.equal((await r.run({ agent: 'jarvis', text: 'tool' }).done).text, 'allowed');
    } finally { await r.close(); }
  });
  test('a beforeTool hook refuses before the person is asked', async () => {
    const cfg = base();
    cfg.profiles.quick.hooks = { beforeTool: 'cat >/dev/null; echo \'{"allow":false,"reason":"read only"}\'' };
    const r = new Reactor({ config: cfg, cwd: '/tmp' });
    let asked = 0; r.on('approval', () => asked++);
    try {
      const j = r.run({ agent: 'jarvis', text: 'tool' });
      assert.equal((await j.done).text, 'denied'); assert.equal(asked, 0);
      assert.ok(j.events.some((e) => e.code === 'hook'));
    } finally { await r.close(); }
  });
  test('a queued job can be cancelled before it starts', async () => {
    const cfg = base(); cfg.maxParallelJobs = 1;
    const r = new Reactor({ config: cfg, cwd: '/tmp' });
    try {
      const a = r.run({ agent: 'jarvis', text: 'slow' }), b = r.run({ agent: 'vision', text: 'ping' });
      await new Promise((x) => setTimeout(x, 50));
      assert.equal(r.cancel(b.id), true); assert.equal((await b.done).stopReason, 'cancelled');
      r.cancel(a.id); await a.done;
    } finally { await r.close(); }
  });
});

after(() => {
  const open = process.getActiveResourcesInfo().filter((r) => !['TTYWrap', 'Timeout'].includes(r));
  if (open.length) console.error('still open after the tests:', open.join(', '));
});

describe('Reactor as an MCP server', () => {
  const { McpClient } = require(`${R}/kit/mcp-client.js`);
  const net = require('node:net');
  const SERVER = `${R}/mcp/server.js`;
  const start = (env) => new McpClient({ name: 'jarvis', command: process.execPath, args: [SERVER], env }).start();

  test('with JARVIS running: tools go to its socket', async () => {
    const dir = tmp(); const seen = [];
    const sock = net.createServer((c) => c.on('data', (d) => {
      const q = JSON.parse(String(d).trim()); seen.push(q.op);
      const out = q.op === 'ask-person' ? { ok: true, answer: 'yes', text: 'The user said yes.' } : q.op === 'rx-run' ? { ok: true, text: 'pong', agent: q.agent, harness: 'codex' } : q.op === 'rx-jobs' ? { ok: true, jobs: [{ agent: 'friday', harness: 'codex', status: 'running', title: 'fix it' }] } : { ok: true, text: 'done' };
      c.end(JSON.stringify(out) + '\n');
    }));
    await new Promise((r) => sock.listen(path.join(dir, 'jarvis.sock'), r));
    const c = await start({ JARVIS_STATE_DIR: dir });
    try {
      assert.deepEqual(c.tools.map((t) => t.name), ['delegate', 'jobs', 'ask_person', 'notify', 'remember']);
      assert.equal((await c.call('delegate', { task: 'ping', agent: 'friday' })).text, 'friday (codex): pong');
      assert.equal((await c.call('ask_person', { question: 'Send it?' })).text, 'The user said yes.');
      assert.match((await c.call('jobs', {})).text, /friday on codex: running/);
      assert.equal((await c.call('notify', { text: 'hi' })).ok, true);
      assert.equal((await c.call('remember', { fact: 'likes tea' })).ok, true);
      assert.deepEqual(seen, ['rx-run', 'ask-person', 'rx-jobs', 'notify', 'remember']);
    } finally { c.close(); sock.close(); }
  });

  test('without JARVIS: delegate runs on a local Reactor, the rest say JARVIS is not running', async () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'reactor.json'), JSON.stringify({ harnesses: { fake: { acp: ACP } }, profiles: { q: { harness: 'fake', access: 'cli' } }, agents: { friday: { profile: 'q' } } }));
    const c = await start({ JARVIS_STATE_DIR: dir });
    try {
      assert.equal((await c.call('delegate', { task: 'ping', agent: 'friday' })).text, 'friday (fake): pong');
      const r = await c.call('ask_person', { question: 'ok?' });
      assert.equal(r.ok, false); assert.match(r.text, /not running/);
    } finally { c.close(); }
  });
});

describe('fixes from the review', () => {
  const base = () => ({
    harnesses: { fake: { acp: ACP }, broken: { acp: ['/nonexistent/agent'] } },
    profiles: { quick: { harness: 'fake', access: 'cli' }, bad: { harness: 'broken', access: 'cli' } },
    agents: { jarvis: { profile: 'quick' }, friday: { profile: 'bad' }, vision: { profile: 'quick' } },
    routes: [{ work: 'coding', agent: 'friday', fallback: ['vision'] }],
  });

  test('a fallback to another agent frees both agents afterwards', async () => {
    const r = new Reactor({ config: base(), cwd: '/tmp' });
    try {
      const j = r.run({ text: 'ping', work: 'coding' });
      assert.equal((await j.done).text, 'pong'); assert.equal(j.agent, 'vision');
      await new Promise((x) => setImmediate(x));   // agents are released right after done resolves
      assert.equal(r.busyAgents.size, 0);
      const again = await Promise.race([r.run({ agent: 'friday', text: 'ping' }).done, new Promise((x) => setTimeout(() => x('stuck'), 3000))]);
      assert.notEqual(again, 'stuck');
    } finally { await r.close(); }
  });

  test('cancel while a beforeTurn hook runs stops the job', async () => {
    const cfg = base(); cfg.profiles.quick.hooks = { beforeTurn: 'cat >/dev/null; sleep 0.4; echo "{}"' };
    const r = new Reactor({ config: cfg, cwd: '/tmp' });
    try {
      const j = r.run({ agent: 'jarvis', text: 'ping' });
      setTimeout(() => r.cancel(j.id), 150);
      assert.equal((await j.done).stopReason, 'cancelled'); assert.equal(j.status, 'cancelled');
    } finally { await r.close(); }
  });

  test('a listener that throws doesn\'t stop the job from finishing', async () => {
    const r = new Reactor({ config: base(), cwd: '/tmp' });
    r.on('event', () => { throw new Error('boom'); });
    try { assert.equal((await r.run({ agent: 'jarvis', text: 'ping' }).done).text, 'pong'); }
    finally { await r.close(); }
  });

  test('after a harness crashes, the next job starts a fresh session', async () => {
    const r = new Reactor({ config: base(), cwd: '/tmp' });
    try {
      assert.equal((await r.run({ agent: 'jarvis', text: 'crash' }).done).ok, false);
      await new Promise((x) => setTimeout(x, 100));
      assert.equal((await r.run({ agent: 'jarvis', text: 'ping' }).done).text, 'pong');
    } finally { await r.close(); }
  });

  test('a "Try it" run uses its own session and refuses any action', async () => {
    const r = new Reactor({ config: base(), cwd: '/tmp' });
    try {
      assert.equal(await r.oneShot('jarvis', 'tool'), 'denied');
      assert.equal(r.sessions.size, 0);
    } finally { await r.close(); }
  });

  test('the persona reaches agents without system prompts, ahead of the first message only', async () => {
    const a = new Registry().get('fake', { harnesses: { fake: { acp: ACP } } });
    const s = await a.start({ cwd: '/tmp', systemPrompt: 'be FRIDAY', env: { FAKE_ACP_NO_SYSTEM: '1' } });
    try {
      assert.match((await collect(s.send('mcp'))).text, /system:be FRIDAY/);
      assert.equal((await collect(s.send('ping'))).text, 'pong');
    } finally { await s.close(); }
  });

  test('a before-hook that prints something other than JSON blocks', async () => {
    assert.equal((await hooksFor({ hooks: { beforeTool: 'cat >/dev/null; echo deny' } }).beforeTool({ name: 'x' })).allow, false);
    assert.equal((await hooksFor({ hooks: { beforeTurn: 'cat >/dev/null; echo nope' } }).beforeTurn('x')).block, true);
  });

  test('a beforeTool hook on a harness that never asks is refused', () => {
    const reg = new Registry();
    const v = config.validate({ profiles: { p: { harness: 'claude-code', access: 'cli', hooks: { beforeTool: 'x' } } }, agents: { a: { profile: 'p' } } }, (id, c) => reg.info(id, c));
    assert.match(v.errors.map((e) => e.message).join(' '), /never be called/);
  });

  test('a file that can\'t be read is never overwritten, and unknown keys survive a save', () => {
    const dir = tmp(); const f = path.join(dir, 'reactor.json');
    fs.writeFileSync(f, '{ "agents": { oops');
    const bad = config.load(f);
    assert.ok(bad.loadError);
    assert.throws(() => config.save(bad, f), /not saving/);
    assert.equal(fs.readFileSync(f, 'utf8'), '{ "agents": { oops');
    fs.writeFileSync(f, JSON.stringify({ defaultAgent: 'jarvis', agents: { jarvis: { profile: 'p' } }, profiles: { p: { harness: 'builtin', provider: 'ollama' } }, futureThing: 1 }));
    config.save(config.load(f), f);
    const back = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.equal(back.defaultAgent, 'jarvis'); assert.equal(back.futureThing, 1);
  });

  test('a cancel in the middle of tool calls leaves the history valid', async () => {
    const { runTurn } = require(`${R}/kit/loop.js`);
    const ctl = new AbortController(); const messages = [{ role: 'user', content: 'go' }];
    const chat = async () => ({ text: '', toolCalls: [{ id: 'a', name: 't', args: {} }, { id: 'b', name: 't', args: {} }] });
    const tools = [{ name: 't', autoApprove: true, run: async () => { ctl.abort(); return { ok: true, text: 'did a' }; } }];
    await runTurn({ chat, messages, tools, emit: () => {}, approve: async () => true, signal: ctl.signal });
    const results = messages.filter((m) => m.role === 'tool').map((m) => m.tool_call_id);
    assert.deepEqual(results, ['a', 'b']);
  });

  test('only a short, whole answer counts as yes or no', () => {
    const { approvalAnswer } = require(path.resolve(import.meta.dirname, '../../src/main/orchestrator.js'));
    for (const y of ['yes', 'Yes.', 'yes please', 'go ahead, Jarvis', 'allow it']) assert.equal(approvalAnswer(y), true, y);
    for (const n of ['no', "No, don't.", 'not now', 'no thank you']) assert.equal(approvalAnswer(n), false, n);
    for (const x of ["okay, what's the weather?", 'sure', 'ok', 'yes and also delete the logs', 'stop the music']) assert.equal(approvalAnswer(x), null, x);
  });
});

describe('fixes from the second review', () => {
  const base = () => ({
    harnesses: { fake: { acp: ACP } },
    profiles: { quick: { harness: 'fake', access: 'cli' } },
    agents: { jarvis: { profile: 'quick' } },
    connectors: [{ name: 'tools', command: '/bin/echo' }, { name: 'web', url: 'https://w' }],
  });

  test('a harness that ignores cancel can\'t hold the job: it ends, and the next job gets a fresh session', async () => {
    const cfg = base(); cfg.profiles.quick.env = { FAKE_ACP_IGNORE_CANCEL: '1' };
    const r = new Reactor({ config: cfg, cwd: '/tmp', cancelGraceMs: 400 });
    try {
      const j = r.run({ agent: 'jarvis', text: 'slow' });
      setTimeout(() => r.cancel(j.id), 200);
      const t0 = Date.now();
      assert.equal((await j.done).stopReason, 'cancelled');
      assert.ok(Date.now() - t0 < 2000, 'ended by the grace period, not by the 5 s stream');
      assert.equal((await r.run({ agent: 'jarvis', text: 'ping' }).done).text, 'pong');
    } finally { await r.close(); }
  });

  test('an approval that ended while a slow hook ran is never shown', async () => {
    const cfg = base(); cfg.profiles.quick.hooks = { beforeTool: 'cat >/dev/null; sleep 0.6; echo "{}"' };
    const r = new Reactor({ config: cfg, cwd: '/tmp', approvalTimeoutMs: 200 });
    let shown = 0; r.on('approval', () => shown++);
    try {
      assert.equal((await r.run({ agent: 'jarvis', text: 'tool' }).done).text, 'denied');
      await new Promise((x) => setTimeout(x, 700));
      assert.equal(shown, 0);
    } finally { await r.close(); }
  });

  test('each local connector is told which agent it serves', () => {
    const r = new Reactor({ config: base(), cwd: '/tmp' });
    const o = r.sessionOptions(config.resolveAgent(r.cfg, 'jarvis'));
    assert.equal(o.connectors[0].env.REACTOR_AGENT, 'jarvis');
    assert.equal(o.connectors[1].env, undefined);
    assert.equal(o.env.REACTOR_AGENT, 'jarvis');
  });

  test('a profile with a guard that could never run is refused when it starts', async () => {
    const r = new Reactor({ config: { profiles: { p: { harness: 'openclaw', access: 'attach', hooks: { beforeTool: 'x' } } }, agents: { a: { profile: 'p' } } }, cwd: '/tmp' });
    try { await assert.rejects(r.startSession('a'), /could never run/); } finally { await r.close(); }
  });

  test('a file that holds JSON but not a settings object is never overwritten', () => {
    const dir = tmp(); const f = path.join(dir, 'reactor.json');
    for (const body of ['null', '[]', '"x"']) {
      fs.writeFileSync(f, body);
      const c = config.load(f);
      assert.ok(c.loadError, body);
      assert.throws(() => config.save(c, f));
      assert.equal(fs.readFileSync(f, 'utf8'), body);
    }
  });

  test('a yes goes to the question asked last: a newer terminal prompt wins for two minutes, then the harness again', () => {
    const { Orchestrator } = require(path.resolve(import.meta.dirname, '../../src/main/orchestrator.js'));
    const asked = (h, p) => Orchestrator.prototype.harnessIsAsked.call({ get pendingHarnessApproval() { return h; }, pendingApproval: p });
    const now = Date.now();
    assert.equal(asked({ at: now - 1000 }, null), true);
    assert.equal(asked({ at: now - 1000 }, { at: now - 500 }), false);
    assert.equal(asked({ at: now - 500 }, { at: now - 1000 }), true);
    assert.equal(asked({ at: now - 300000 }, { at: now - 200000 }), true);
    assert.equal(asked(null, { at: now }), false);
  });
});

describe('fixes from the third review', () => {
  const orch = () => require(path.resolve(import.meta.dirname, '../../src/main/orchestrator.js'));

  test('with two questions waiting, only an answer that names one counts', () => {
    const { targetedAnswer } = orch();
    assert.deepEqual(targetedAnswer('yes to the session', 'web-app', 'friday'), { yes: true, to: 'terminal' });
    assert.deepEqual(targetedAnswer('No, terminal.', 'web-app', 'friday'), { yes: false, to: 'terminal' });
    assert.deepEqual(targetedAnswer('yes to web-app', 'web-app', 'friday'), { yes: true, to: 'terminal' });
    assert.deepEqual(targetedAnswer('Yes to Friday', 'web-app', 'friday'), { yes: true, to: 'harness' });
    assert.equal(targetedAnswer('yes', 'web-app', 'friday'), null);
    assert.equal(targetedAnswer('yes to the weather', 'web-app', 'friday'), null);
  });

  test('both count as waiting only while the terminal prompt is fresh', () => {
    const { Orchestrator } = orch();
    const both = (h, p) => Orchestrator.prototype.bothWaiting.call({ get pendingHarnessApproval() { return h; }, pendingApproval: p });
    assert.equal(both({ at: 1 }, { at: Date.now() }), true);
    assert.equal(both({ at: 1 }, { at: Date.now() - 200000 }), false);
    assert.equal(both(null, { at: Date.now() }), false);
  });

  test('"Try it" refuses a harness that acts without asking', async () => {
    const r = new Reactor({ config: { profiles: { p: { harness: 'openclaw', access: 'attach' } }, agents: { a: { profile: 'p' } } }, cwd: '/tmp' });
    try { await assert.rejects(r.oneShot('a', 'hi'), /can't be tried safely/); } finally { await r.close(); }
  });
});
