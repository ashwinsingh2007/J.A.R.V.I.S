// A fake OpenAI-compatible server for tests: the Hermes API server's shape (streaming, hermes.tool.progress
// events, X-Hermes-Session-Id) and plain chat completions with tool calls, for the built-in loop.
// The last user message decides the reply:
//   "ping" -> "pong"
//   "tool" -> streaming: a hermes.tool.progress pair then "done"; non-streaming with tools: calls the first
//             tool with {"text":"hi"}, then answers "tool said: <result>"
//   "slow" -> streams a word every 100 ms for 5 s
// Requests need "Bearer test-key" when started with { key: 'test-key' }.

const http = require('http');

function startFakeOpenAI({ key = '' } = {}) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET' && (req.url === '/health' || req.url === '/v1/health')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"status":"ok"}'); }
    if (key && req.headers.authorization !== `Bearer ${key}`) { res.writeHead(401); return res.end('{"error":"bad key"}'); }
    if (req.method !== 'POST' || !/\/chat\/completions$/.test(req.url)) { res.writeHead(404); return res.end(); }
    let body = '';
    for await (const c of req) body += c;
    const r = JSON.parse(body);
    requests.push({ headers: req.headers, body: r });
    const msgs = r.messages || [];
    const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
    const said = typeof lastUser?.content === 'string' ? lastUser.content : (lastUser?.content || []).map((c) => c.text || '').join('');
    const toolResult = msgs[msgs.length - 1]?.role === 'tool' ? msgs[msgs.length - 1].content : null;

    if (!r.stream) {
      let message;
      if (toolResult !== null) message = { role: 'assistant', content: `tool said: ${toolResult}` };
      else if (/^tool/.test(said) && r.tools && r.tools.length) message = { role: 'assistant', content: null, tool_calls: [{ id: 'call_1', type: 'function', function: { name: r.tools[0].function.name, arguments: '{"text":"hi"}' } }] };
      else message = { role: 'assistant', content: /^ping/.test(said) ? 'pong' : said };
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ id: 'c1', object: 'chat.completion', choices: [{ index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 7, completion_tokens: 3 } }));
    }

    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const chunk = (content) => res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`);
    const progress = (p) => res.write(`event: hermes.tool.progress\ndata: ${JSON.stringify(p)}\n\n`);
    let gone = false; req.on('close', () => { gone = true; });
    if (/^tool/.test(said)) {
      progress({ tool: 'web_search', label: 'Searching the web', toolCallId: 'tc1', status: 'running' });
      progress({ tool: 'web_search', label: 'Searching the web', toolCallId: 'tc1', status: 'completed' });
      chunk('done');
    } else if (/^slow/.test(said)) {
      for (let k = 0; k < 50 && !gone; k++) { chunk(`w${k} `); await new Promise((x) => setTimeout(x, 100)); }
    } else if (/^ping/.test(said)) { chunk('po'); chunk('ng'); }
    else chunk(said);
    if (!gone) { res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 7, completion_tokens: 2 } })}\n\n`); res.write('data: [DONE]\n\n'); res.end(); }
  });
  const sockets = new Set();
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}`;
    resolve({ url, requests, close: () => new Promise((r) => { for (const s of sockets) s.destroy(); server.close(() => r()); }) });
  }));
}

module.exports = { startFakeOpenAI };
