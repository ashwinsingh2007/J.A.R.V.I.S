#!/usr/bin/env node
// A fake ACP agent for tests and conformance checks. What it does depends on the prompt:
//   "ping"            replies "pong" in two pieces
//   "tool"            starts a tool, asks permission, then says "allowed" or "denied"
//   "slow"            streams a word every 100 ms for 5 s; honours session/cancel
//   "mcp"             replies with the names of the MCP servers and the system prompt it was given
//   "crash"           exits mid-turn
//   anything else     echoes the prompt back
// FAKE_ACP_AUTH=1 makes session/new fail with "Authentication required", as an agent does when signed out.

let buf = '', nextId = 1000, session = null, cancelled = false;
const pending = new Map();
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const update = (u) => send({ method: 'session/update', params: { sessionId: session.id, update: u } });
const request = (method, params) => new Promise((resolve) => { const id = nextId++; pending.set(id, resolve); send({ id, method, params }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chunk = (text) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });

process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.method) handle(m); else if (pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  }
});
process.stdin.on('end', () => process.exit(0));

async function handle(m) {
  const reply = (result) => send({ id: m.id, result });
  const fail = (code, message) => send({ id: m.id, error: { code, message } });
  switch (m.method) {
    case 'initialize':
      return reply({ protocolVersion: 1, agentInfo: { name: 'fake-acp', version: '1.0.0' }, authMethods: [{ id: 'fake-login', name: 'fake login' }], agentCapabilities: { loadSession: false, mcpCapabilities: { http: !!process.env.FAKE_ACP_HTTP, sse: false }, promptCapabilities: {}, sessionCapabilities: process.env.FAKE_ACP_NO_SYSTEM ? {} : { systemPrompt: {} } } });
    case 'session/new':
      if (process.env.FAKE_ACP_AUTH) return fail(-32000, 'Authentication required');
      if (m.params.systemPrompt && process.env.FAKE_ACP_NO_SYSTEM) return fail(-32602, 'systemPrompt is not supported');
      session = { id: `fake-${Date.now()}`, mcp: m.params.mcpServers || [], systemPrompt: m.params.systemPrompt ? m.params.systemPrompt.content.map((b) => b.text).join('') : '', cwd: m.params.cwd };
      return reply({ sessionId: session.id });
    case 'session/cancel': if (!process.env.FAKE_ACP_IGNORE_CANCEL) cancelled = true; return;
    case 'session/prompt': {
      cancelled = false;
      let text = (m.params.prompt || []).map((b) => b.text || '').join('');
      // A persona sent ahead of the first message (agents without system prompts): kept, and the rest is the ask.
      const cut = text.lastIndexOf('\n\n---\n\n');
      if (cut >= 0) { session.systemPrompt = text.slice(0, cut); text = text.slice(cut + 7); }
      if (/crash/.test(text)) { chunk('about to'); setTimeout(() => process.exit(3), 30); return; }
      if (/^ping/.test(text)) { chunk('po'); await sleep(10); chunk('ng'); return reply({ stopReason: 'end_turn', usage: { inputTokens: 3, outputTokens: 2 } }); }
      if (/^mcp/.test(text)) { chunk(`mcp:${session.mcp.map((s) => s.name).join(',')};system:${session.systemPrompt}`); return reply({ stopReason: 'end_turn' }); }
      if (/^tool/.test(text)) {
        update({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Write notes.txt', kind: 'edit', status: 'pending', rawInput: { path: 'notes.txt' } });
        const r = await request('session/request_permission', { sessionId: session.id, toolCall: { toolCallId: 't1', title: 'Write notes.txt', kind: 'edit', rawInput: { path: 'notes.txt' } }, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] });
        const outcome = r && r.outcome;
        if (outcome && outcome.outcome === 'cancelled') return reply({ stopReason: 'cancelled' });
        const allowed = outcome && outcome.optionId === 'yes';
        update({ sessionUpdate: 'tool_call_update', toolCallId: 't1', status: allowed ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text: allowed ? 'wrote it' : 'not allowed' } }] });
        chunk(allowed ? 'allowed' : 'denied');
        return reply({ stopReason: 'end_turn' });
      }
      if (/^slow/.test(text)) {
        for (let k = 0; k < 50; k++) { if (cancelled) return reply({ stopReason: 'cancelled' }); chunk(`w${k} `); await sleep(100); }
        return reply({ stopReason: 'end_turn' });
      }
      chunk(text);
      return reply({ stopReason: 'end_turn' });
    }
    default: return fail(-32601, `unknown method ${m.method}`);
  }
}
