// A fake OpenClaw gateway for tests: a small WebSocket server (no dependencies) that speaks the protocol-v4
// frames the adapter uses. connect.challenge -> connect (token checked) -> agent -> agent events -> lifecycle end.
//   "ping" -> "pong"   "tool" -> a tool start/result pair, then "done"   "slow" -> streams until sessions.abort
//   "fail" -> a lifecycle error

const http = require('http');
const crypto = require('crypto');

function frame(text) {
  const data = Buffer.from(text);
  const len = data.length;
  const head = len < 126 ? Buffer.from([0x81, len]) : len < 65536 ? Buffer.from([0x81, 126, len >> 8, len & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x81; b[1] = 127; b.writeBigUInt64BE(BigInt(len), 2); return b; })();
  return Buffer.concat([head, data]);
}

function parse(buf) {
  const out = []; let off = 0;
  while (buf.length - off >= 2) {
    const op = buf[off] & 15, masked = buf[off + 1] & 128; let len = buf[off + 1] & 127, p = off + 2;
    if (len === 126) { if (buf.length < p + 2) break; len = buf.readUInt16BE(p); p += 2; } else if (len === 127) { if (buf.length < p + 8) break; len = Number(buf.readBigUInt64BE(p)); p += 8; }
    const mask = masked ? buf.slice(p, p + 4) : null; if (masked) p += 4;
    if (buf.length < p + len) break;
    const body = Buffer.from(buf.slice(p, p + len)); if (mask) for (let i = 0; i < body.length; i++) body[i] ^= mask[i % 4];
    out.push({ op, text: body.toString() }); off = p + len;
  }
  return { frames: out, rest: buf.slice(off) };
}

function startFakeOpenClaw({ token = '' } = {}) {
  const seen = [];
  const server = http.createServer((q, s) => { s.writeHead(426); s.end(); });
  server.on('upgrade', (req, socket) => {
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const send = (o) => { try { socket.write(frame(JSON.stringify(o))); } catch {} };
    const event = (name, payload) => send({ type: 'event', event: name, payload });
    send({ type: 'event', event: 'connect.challenge', payload: { nonce: 'n1', ts: Date.now() } });
    let buf = Buffer.alloc(0), authed = false; const aborted = new Set();
    socket.on('error', () => {});
    socket.on('data', async (d) => {
      const r = parse(Buffer.concat([buf, d])); buf = r.rest;
      for (const f of r.frames) {
        if (f.op === 8) { socket.end(); return; }
        if (f.op !== 1) continue;
        const m = JSON.parse(f.text); seen.push(m);
        const res = (ok, payload, error) => send({ type: 'res', id: m.id, ok, payload, error });
        if (m.method === 'connect') {
          if (token && !(m.params.auth && m.params.auth.token === token)) { res(false, null, { code: 'UNAUTHORIZED', message: 'bad token' }); socket.end(); return; }
          authed = true; res(true, { type: 'hello-ok', protocol: 4 }); continue;
        }
        if (!authed) { res(false, null, { code: 'UNAUTHORIZED', message: 'connect first' }); continue; }
        if (m.method === 'sessions.abort') { aborted.add(m.params.runId); res(true, { aborted: true }); continue; }
        if (m.method !== 'agent') { res(false, null, { code: 'NOT_FOUND', message: 'unknown method' }); continue; }
        const runId = `run-${seen.length}`;
        res(true, { runId, status: 'accepted' });
        const a = (stream, data) => event('agent', { runId, seq: 0, stream, ts: Date.now(), data });
        const msg = m.params.message;
        await new Promise((x) => setTimeout(x, 5));
        a('lifecycle', { phase: 'start' });
        if (/^ping/.test(msg)) { a('assistant', { delta: 'po' }); a('assistant', { delta: 'ng' }); a('lifecycle', { phase: 'end' }); }
        else if (/^tool/.test(msg)) { a('tool', { phase: 'start', name: 'exec', toolCallId: 'x1' }); a('tool', { phase: 'result', name: 'exec', toolCallId: 'x1', result: 'ok' }); a('assistant', { delta: 'done' }); a('lifecycle', { phase: 'end' }); }
        else if (/^fail/.test(msg)) a('lifecycle', { phase: 'error', error: 'model unavailable' });
        else if (/^slow/.test(msg)) {
          (async () => { for (let k = 0; k < 50; k++) { if (aborted.has(runId)) return a('lifecycle', { phase: 'error', error: 'aborted' }); a('assistant', { delta: `w${k} ` }); await new Promise((x) => setTimeout(x, 100)); } a('lifecycle', { phase: 'end' }); })();
        } else { a('assistant', { delta: msg }); a('lifecycle', { phase: 'end' }); }
      }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `ws://127.0.0.1:${server.address().port}`, seen, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }) })));
}

module.exports = { startFakeOpenClaw };
