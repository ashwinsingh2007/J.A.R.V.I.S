#!/usr/bin/env node
// A fake `codex app-server` for tests: initialize, thread/start, turn/start, turn/interrupt and one command
// approval, in the app-server's own message shapes (no "jsonrpc" field, as Codex sends).
//   "ping" -> "pong"   "tool" -> asks to run `ls`, then "ran it" or "skipped it"   "slow" -> streams until interrupted
//   "config" -> replies with the thread's developerInstructions and MCP server names

let buf = '', next = 500, thread = null, turnN = 0, interrupted = false;
const pending = new Map();
const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const note = (method, params) => send({ method, params });
const ask = (method, params) => new Promise((r) => { const id = next++; pending.set(id, r); send({ id, method, params }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.method) handle(m); else if (pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  }
});
process.stdin.on('end', () => process.exit(0));

async function handle(m) {
  const reply = (result) => send({ id: m.id, result });
  if (m.method === 'initialize') return reply({ userAgent: 'fake-codex/0.1', platformOs: 'macos' });
  if (m.method === 'initialized') return;
  if (m.method === 'thread/start') { thread = { id: 'th-1', dev: m.params.developerInstructions || '', mcp: Object.keys((m.params.config && m.params.config.mcp_servers) || {}) }; return reply({ thread: { id: thread.id }, model: m.params.model || 'gpt-fake', approvalPolicy: m.params.approvalPolicy }); }
  if (m.method === 'turn/interrupt') { interrupted = true; return reply({}); }
  if (m.method !== 'turn/start') return send({ id: m.id, error: { code: -32601, message: 'unknown' } });
  const turnId = `tu-${++turnN}`; interrupted = false;
  reply({ turn: { id: turnId, status: 'inProgress' } });
  const t = { threadId: thread.id, turnId };
  const text = (m.params.input || []).map((x) => x.text || '').join('');
  const say = (delta) => note('item/agentMessage/delta', { ...t, itemId: 'msg', delta });
  const finish = (status, error) => note('turn/completed', { threadId: thread.id, turn: { id: turnId, status, error: error || null } });
  await sleep(5);
  if (/^ping/.test(text)) { say('po'); say('ng'); note('thread/tokenUsage/updated', { ...t, tokenUsage: { last: { inputTokens: 4, outputTokens: 2 } } }); return finish('completed'); }
  if (/^(config|mcp)/.test(text)) { say(`dev:${thread.dev};mcp:${thread.mcp.join(',')}`); return finish('completed'); }
  if (/^tool/.test(text)) {
    note('item/started', { ...t, item: { type: 'commandExecution', id: 'cmd1', command: 'ls', status: 'inProgress' }, startedAtMs: Date.now() });
    const r = await ask('item/commandExecution/requestApproval', { ...t, itemId: 'cmd1', approvalId: 'ap1', command: 'ls', reason: 'list files' });
    const ok = r && r.decision === 'accept';
    note('item/completed', { ...t, item: { type: 'commandExecution', id: 'cmd1', command: 'ls', status: ok ? 'completed' : 'declined', aggregatedOutput: ok ? 'a.txt' : '' }, completedAtMs: Date.now() });
    say(ok ? 'ran it' : 'skipped it'); return finish('completed');
  }
  if (/^slow/.test(text)) { for (let k = 0; k < 50; k++) { if (interrupted) return finish('interrupted'); say(`w${k} `); await sleep(100); } return finish('completed'); }
  say(text); finish('completed');
}
