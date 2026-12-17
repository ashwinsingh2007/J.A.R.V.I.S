#!/usr/bin/env node
// A fake `claude -p --input-format stream-json --output-format stream-json` for tests. Reads one user message
// per line and answers in Claude Code's stream format. Prompt words:
//   "ping"   replies "pong" as two deltas
//   "tool"   runs a fake Read tool, then replies "read it"
//   "args"   replies with the command-line arguments it was started with
//   "slow"   streams for 5 s; honours an interrupt control_request
//   "fail"   ends with an error result
// Anything else is echoed.

const args = process.argv.slice(2);
const sid = `sess-${process.pid}`;
let buf = '', interrupted = false, inited = false;
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const delta = (text) => out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, session_id: sid });
const result = (text, isError = false) => out({ type: 'result', subtype: isError ? 'error_during_execution' : 'success', is_error: isError, result: text, session_id: sid, usage: { input_tokens: 5, output_tokens: 3 }, total_cost_usd: 0.0001, errors: isError ? ['it broke'] : undefined });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) turn(JSON.parse(line)); }
});
process.stdin.on('end', () => process.exit(0));

async function turn(msg) {
  if (msg.type === 'control_request' && msg.request && msg.request.subtype === 'interrupt') { interrupted = true; return; }
  if (msg.type !== 'user') return;
  interrupted = false;
  if (!inited) { inited = true; out({ type: 'system', subtype: 'init', session_id: sid, model: (args[args.indexOf('--model') + 1] || 'fake-model'), tools: [] }); }
  const text = msg.message.content.map((b) => b.text || '').join('');
  if (/^ping/.test(text)) { delta('po'); delta('ng'); return result('pong'); }
  if (/^mcp/.test(text)) {
    const i = args.indexOf('--mcp-config');
    const names = i < 0 ? [] : Object.keys(JSON.parse(require('fs').readFileSync(args[i + 1], 'utf8')).mcpServers);
    const t = `mcp:${names.join(',')}`; delta(t); return result(t);
  }
  if (/^args/.test(text)) { const t = JSON.stringify(args); delta(t); return result(t); }
  if (/^tool/.test(text)) {
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Read', input: { file_path: '/tmp/x' } }] }, session_id: sid });
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'file text' }] }, session_id: sid });
    delta('read it'); return result('read it');
  }
  if (/^fail/.test(text)) return result('', true);
  if (/^slow/.test(text)) {
    for (let k = 0; k < 50; k++) { if (interrupted) return result('', true); delta(`w${k} `); await sleep(100); }
    return result('done');
  }
  delta(text); result(text);
}
