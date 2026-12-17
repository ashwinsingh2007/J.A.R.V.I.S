#!/usr/bin/env node
// Reactor as an MCP server (stdio). Any MCP client (Claude Code, Codex, Gemini CLI, OpenCode, Hermes, OpenClaw)
// can add it to work with JARVIS's other agents and with the user:
//
//   delegate     hand a task to another agent (by name or kind of work) and get its result
//   jobs         what every agent is doing now
//   ask_person   ask the user a yes/no question; JARVIS shows it and says it, and returns the answer
//   notify       tell the user something now
//   remember     save a fact to JARVIS's shared memory
//
// It talks to the running JARVIS over its private socket (~/.jarvis/jarvis.sock, owner only). Without JARVIS,
// delegate runs the task on a local Reactor and the others say JARVIS isn't running.
//
// Add it:  claude mcp add jarvis -- node /path/to/src/reactor/mcp/server.js
//          (or `jarvis harness mcp` prints the setup for each harness)

const net = require('net');
const os = require('os');
const path = require('path');

const STATE = process.env.JARVIS_STATE_DIR || path.join(os.homedir(), '.jarvis');
const SOCK = path.join(STATE, 'jarvis.sock');
const PROTOCOL = '2025-06-18';
// Set by Reactor on every session it starts, and inherited by the harness's MCP servers: who is asking.
const FROM = process.env.REACTOR_AGENT || '';

const TOOLS = [
  { name: 'delegate', description: 'Hand a task to another of the user\'s agents and wait for its result. Name the agent (such as friday or vision), or the kind of work (coding, research, email, writing) and the right agent is chosen. Give one complete, self-contained instruction.',
    inputSchema: { type: 'object', properties: { task: { type: 'string', description: 'The whole task, with everything the other agent needs' }, agent: { type: 'string' }, work: { type: 'string' } }, required: ['task'] } },
  { name: 'jobs', description: 'What each of the user\'s agents is doing now, and recent jobs.', inputSchema: { type: 'object', properties: {} } },
  { name: 'ask_person', description: 'Ask the user a yes/no question and wait for the answer (up to 5 minutes; no answer counts as no). Use it before anything that sends, posts, deletes, pays or can\'t be undone.',
    inputSchema: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] } },
  { name: 'notify', description: 'Tell the user something right away: JARVIS shows it and says it aloud.', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  { name: 'remember', description: 'Save a lasting fact about the user to JARVIS\'s shared memory, which every agent reads.', inputSchema: { type: 'object', properties: { fact: { type: 'string' } }, required: ['fact'] } },
];

/**
 * One request to the running JARVIS. Resolves its answer, or null only when JARVIS wasn't reachable at all.
 * Once the request was sent, a dropped connection is an error, never null, so a task is never run twice.
 */
function jarvis(req, timeoutMs) {
  return new Promise((resolve) => {
    const c = net.createConnection(SOCK);
    let buf = '', done = false, sent = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(t); c.destroy(); resolve(v); } };
    const lost = () => finish(sent ? { ok: false, text: 'JARVIS stopped before it answered; the task may still have run there.' } : null);
    const t = setTimeout(() => finish({ ok: false, text: 'JARVIS took too long to answer.' }), timeoutMs);
    c.on('connect', () => { sent = true; c.write(JSON.stringify(req) + '\n'); });
    c.on('data', (d) => { buf += d; const i = buf.indexOf('\n'); if (i >= 0) { try { finish(JSON.parse(buf.slice(0, i))); } catch { finish({ ok: false, text: 'JARVIS sent an answer I could not read.' }); } } });
    c.on('error', lost);
    c.on('end', () => { if (buf.trim()) { try { return finish(JSON.parse(buf)); } catch {} } lost(); });
  });
}

let local = null;
async function runLocally(args) {
  const { Reactor } = require('../index');
  local ||= new Reactor({ cwd: process.cwd() });
  const job = local.run({ agent: args.agent, work: args.work, text: args.task });
  const r = await job.done;
  return { ok: r.ok, text: r.ok ? r.text : r.error || 'It did not finish.', agent: job.agent, harness: job.harness };
}

async function call(name, args = {}) {
  const NOT_RUNNING = 'JARVIS is not running, so the user can\'t be reached this way.';
  switch (name) {
    case 'delegate': {
      if (!args.task) return fail('delegate needs a task');
      const q = { op: 'rx-run', text: String(args.task), agent: args.agent, work: args.work, title: String(args.task).slice(0, 60), from: FROM };
      if (FROM && args.agent && args.agent === FROM) return fail(`that would hand the task to ${FROM} itself; do it yourself, or name another agent`);
      const r = (await jarvis(q, 31 * 60000)) || (await runLocally(args));
      return r.ok ? ok(`${r.agent ? `${r.agent} (${r.harness}): ` : ''}${r.text}`) : fail(r.text || 'the other agent did not finish');
    }
    case 'jobs': {
      const r = await jarvis({ op: 'rx-jobs' }, 10000);
      if (!r) return ok(local ? JSON.stringify(local.list()) : 'JARVIS is not running and nothing has run here.');
      return ok(r.jobs.length ? r.jobs.map((j) => `${j.agent || '?'} on ${j.harness || '?'}: ${j.status} · ${j.title}`).join('\n') : 'No jobs.');
    }
    case 'ask_person': {
      const r = await jarvis({ op: 'ask-person', text: String(args.question || ''), from: FROM }, 6 * 60000);
      return r ? (r.ok ? ok(r.text) : fail(r.text)) : fail(NOT_RUNNING);
    }
    case 'notify': { const r = await jarvis({ op: 'notify', text: String(args.text || '') }, 15000); return r ? (r.ok ? ok(r.text) : fail(r.text)) : fail(NOT_RUNNING); }
    case 'remember': { const r = await jarvis({ op: 'remember', text: String(args.fact || '') }, 15000); return r ? (r.ok ? ok(r.text) : fail(r.text)) : fail(NOT_RUNNING); }
    default: return fail(`no tool called ${name}`);
  }
}
const ok = (text) => ({ content: [{ type: 'text', text }] });
const fail = (text) => ({ content: [{ type: 'text', text }], isError: true });

// ---------- MCP over stdio ----------
function serve(input = process.stdin, output = process.stdout) {
  let buf = '';
  const send = (m) => output.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  input.setEncoding('utf8');
  input.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.id === undefined || m.id === null || !m.method) continue;   // notifications need no answer
      handle(m).then((result) => send({ id: m.id, result }), (e) => send({ id: m.id, error: { code: -32000, message: e.message } }));
    }
  });
  input.on('end', () => { if (local) local.close(); });
  async function handle(m) {
    if (m.method === 'initialize') return { protocolVersion: m.params?.protocolVersion || PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'jarvis-reactor', version: '0.1.0' }, instructions: 'Work with the user\'s other agents through JARVIS: delegate tasks, check jobs, and ask the user before anything risky.' };
    if (m.method === 'ping') return {};
    if (m.method === 'tools/list') return { tools: TOOLS };
    if (m.method === 'tools/call') return call(m.params.name, m.params.arguments || {});
    const e = new Error(`method not supported: ${m.method}`); e.code = -32601; throw e;
  }
}

if (require.main === module) serve();

module.exports = { serve, call, TOOLS };
