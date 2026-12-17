#!/usr/bin/env node
// A fake MCP server over stdio for tests. Tools: echo { text } -> "echo: <text>", fail {} -> an error result.

let buf = '';
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.id === undefined || !m.method) continue;
    const reply = (result) => send({ id: m.id, result });
    if (m.method === 'initialize') reply({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fake-mcp', version: '1.0.0' } });
    else if (m.method === 'tools/list') reply({ tools: [
      { name: 'echo', description: 'Repeats the text back', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
      { name: 'fail', description: 'Always fails', inputSchema: { type: 'object', properties: {} } },
    ] });
    else if (m.method === 'tools/call') {
      if (m.params.name === 'echo') reply({ content: [{ type: 'text', text: `echo: ${m.params.arguments.text}` }] });
      else reply({ content: [{ type: 'text', text: 'it failed' }], isError: true });
    } else send({ id: m.id, error: { code: -32601, message: 'unknown method' } });
  }
});
process.stdin.on('end', () => process.exit(0));
