// The Jarvis server's front door: serves the web app (web/) and one WebSocket, on 127.0.0.1 only.
// A random token, kept in STATE_DIR/web-token, guards both: the launcher opens the page with it, and a
// request without it is refused. The hub stands in for the old HUD window (send, sendRaw, on 'text' /
// 'action' / 'visible') and for the old audio window (PageAudio below), so the orchestrator and the
// voice don't know the difference.
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const EventEmitter = require('events');
const C = require('./config');
const { log, paths } = require('./util');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
const MAX_FRAME = 8 * 1024 * 1024;

/** The web app's build: its files' sizes and times, read once per start (a window compares it on reconnect). */
let buildId = '';
function build() {
  if (buildId) return buildId;
  const dir = path.join(paths.root, 'web'), h = require('crypto').createHash('sha1');
  try { for (const f of fs.readdirSync(dir).sort()) { const st = fs.statSync(path.join(dir, f)); if (st.isFile()) h.update(`${f}:${st.size}:${st.mtimeMs}`); } } catch {}
  return (buildId = h.digest('hex').slice(0, 12));
}

/** The token: made once, kept by the user only. */
function token() {
  const file = path.join(C.STATE_DIR, 'web-token');
  try { const t = fs.readFileSync(file, 'utf8').trim(); if (/^[a-f0-9]{48}$/.test(t)) return t; } catch {}
  const t = crypto.randomBytes(24).toString('hex');
  fs.mkdirSync(C.STATE_DIR, { recursive: true });
  fs.writeFileSync(file, t, { mode: 0o600 });
  return t;
}
const same = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ---------- a small WebSocket (RFC 6455): text frames, ping/pong, close ----------
function frame(data, op = 1) {
  const body = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
  const n = body.length;
  const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); return h; })();
  return Buffer.concat([head, body]);
}
class Socket extends EventEmitter {
  constructor(sock) {
    super();
    this.sock = sock; this.buf = Buffer.alloc(0); this.parts = [];
    sock.on('data', (d) => { this.buf = Buffer.concat([this.buf, d]); this.read(); });
    sock.on('close', () => this.emit('close'));
    sock.on('error', () => sock.destroy());
  }
  read() {
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = b[0] & 0x80, op = b[0] & 0x0f, masked = b[1] & 0x80;
      let len = b[1] & 0x7f, at = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); at = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); at = 10; }
      if (len > MAX_FRAME || !masked) { this.close(1009); return; }   // a browser always masks
      if (b.length < at + 4 + len) return;
      const mask = b.subarray(at, at + 4), data = Buffer.from(b.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      this.buf = b.subarray(at + 4 + len);
      if (op === 8) { this.close(1000); return; }
      if (op === 9) { this.sock.write(frame(data, 10)); continue; }
      if (op === 10) continue;
      this.parts.push(data);
      if (fin) { const msg = Buffer.concat(this.parts).toString('utf8'); this.parts = []; this.emit('message', msg); }
    }
  }
  send(s) { if (!this.sock.destroyed) this.sock.write(frame(s)); }
  close(code = 1000) { try { const c = Buffer.alloc(2); c.writeUInt16BE(code); this.sock.end(frame(c, 8)); } catch {} }
}

class Hub extends EventEmitter {
  constructor({ port = 0 } = {}) {
    super();
    this.token = token();
    this.clients = new Set();
    this.backlog = [];          // HUD events from before the page connected, replayed in order
    this.ready = false;
    this.wantPort = port;
    this.audio = new PageAudio(this);
    this.routes = {};          // path -> (req, res, url): pages the server adds (the OpenRouter sign-in comes back to one)
  }

  /** Starts listening; resolves to the port. */
  listen() {
    this.server = http.createServer((req, res) => this.serve(req, res));
    this.server.on('upgrade', (req, sock) => this.upgrade(req, sock));
    return new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.wantPort, '127.0.0.1', () => { this.port = this.server.address().port; log(`web: Jarvis at http://127.0.0.1:${this.port}/`); resolve(this.port); });
    });
  }
  get url() { return `http://127.0.0.1:${this.port}/?t=${this.token}&platform=${process.platform}`; }

  serve(req, res) {
    const u = new URL(req.url, 'http://x');
    const deny = (code, text) => { res.writeHead(code, { 'content-type': 'text/plain' }); res.end(text); };
    if (this.routes[u.pathname]) return this.routes[u.pathname](req, res, u);
    if (u.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"jarvis":true}'); return; }
    // Pages and files: the web app itself needs no token (it has no data); the socket does.
    let file;
    if (u.pathname === '/vendor/livekit-client.umd.js') file = path.join(paths.root, 'node_modules', 'livekit-client', 'dist', 'livekit-client.umd.js');
    else {
      const rel = decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname);
      file = path.normalize(path.join(paths.root, 'web', rel));
      if (!file.startsWith(path.join(paths.root, 'web') + path.sep)) return deny(403, 'no');
    }
    fs.readFile(file, (err, data) => {
      if (err) return deny(404, 'not found');
      // The page itself carries the token, so the installed app (opened at / from the Dock or Spotlight,
      // with no ?t=) can connect. Only for this computer's own addresses: a page another site loads
      // through DNS rebinding has a different Host and gets none, and other sites can't read it.
      if (file.endsWith(path.sep + 'index.html')) {
        const host = String(req.headers.host || '');
        const mine = host === `127.0.0.1:${this.port}` || host === `localhost:${this.port}`;
        data = Buffer.from(String(data).replace('<meta name="jarvis-token" content="">', `<meta name="jarvis-token" content="${mine ? this.token : ''}">`));
        res.setHeader('cache-control', 'no-store');
      }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': res.getHeader('cache-control') || 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
      res.end(data);
    });
  }

  upgrade(req, sock) {
    const u = new URL(req.url, 'http://x');
    const origin = req.headers.origin || '';
    const okOrigin = origin === `http://127.0.0.1:${this.port}` || origin === `http://localhost:${this.port}`;
    if (u.pathname !== '/ws' || !okOrigin || !same(u.searchParams.get('t'), this.token) || !req.headers['sec-websocket-key']) {
      sock.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      if (u.pathname === '/ws' && okOrigin) log('web: refused a connection with a wrong token');
      return;
    }
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const ws = new Socket(sock);
    this.clients.add(ws);
    log(`web: a window connected (${this.clients.size} open)`);
    ws.on('close', () => { this.clients.delete(ws); log(`web: a window closed (${this.clients.size} open)`); if (!this.clients.size) { this.ready = false; this.emit('visible', false); } });
    ws.on('message', (s) => {
      let msg; try { msg = JSON.parse(s); } catch { return; }
      if (msg.ch === 'audio' && msg.m && typeof msg.m.type === 'string') { this.audio.fromPage(msg.m); return; }
      if (msg.ch === 'nano' && msg.m) { this.emit('nano', msg.m); return; }
      if (msg.ch !== 'hud' || !msg.m || typeof msg.m.type !== 'string') return;
      const m = msg.m;
      if (m.type === 'ready') {
        // A window that opens later gets what happened before it, then the live stream.
        ws.send(JSON.stringify({ ch: 'hello', build: build() }));   // a window on an older build reloads itself
        for (const e of this.backlog) ws.send(JSON.stringify({ ch: 'hud', e }));
        this.ready = true;
        this.emit('visible', true);
        this.emit('ready', ws);
        this.audio.replay(ws);
      } else if (m.type === 'text' && m.text) this.emit('text', String(m.text).slice(0, 8000), { spoken: !!m.spoken });
      else if (m.type === 'action' && m.name) this.emit('action', String(m.name), m);
    });
  }

  broadcast(obj) { const s = JSON.stringify(obj); for (const c of this.clients) c.send(s); }

  /** What the HUD window offered. Events are kept (the last 400) for a window that opens later. */
  send(type, payload = {}) {
    const e = { ...payload, type };
    if (!['mic', 'voice', 'window', 'music-cmd', 'music', 'music-search', 'music-yt', 'turn-step', 'turn-steps'].includes(type)) { this.backlog.push(e); if (this.backlog.length > 400) this.backlog.shift(); }
    this.broadcast({ ch: 'hud', e });
  }
  sendRaw(type, data) { this.send(type, { data }); }
  get visible() { return this.clients.size > 0; }
  get win() { const hub = this; return { isVisible: () => hub.visible, isDestroyed: () => false }; }
  show() { this.emit('show'); }
  toggleFullScreen() {}
  reload() { this.broadcast({ ch: 'reload' }); }
  close() { for (const c of this.clients) c.close(1001); if (this.server) this.server.close(); }
}

/**
 * The old audio window's part, now in the Chrome page: the LiveKit room (room.js) and sounds (sound.js).
 * Messages that must not be lost (joining the room) are kept until a window is there.
 */
class PageAudio extends EventEmitter {
  constructor(hub) { super(); this.hub = hub; this.sticky = null; }
  send(msg) {
    if (msg.type === 'lk-join') this.sticky = msg;
    if (msg.type === 'lk-mute' && this.sticky) this.sticky = { ...this.sticky, muted: !!msg.on };   // a window joining later gets the mic's current state
    if (msg.type === 'lk-leave') this.sticky = null;
    this.hub.broadcast({ ch: 'audio', m: msg });
  }
  replay(ws) { if (this.sticky) ws.send(JSON.stringify({ ch: 'audio', m: this.sticky })); }
  fromPage(m) { if (m.type === 'log') log(`page: ${String(m.v).slice(0, 300)}`); else this.emit(m.type, m.v); }
  playTTS(file, volume = 1) {
    let data;
    try { data = fs.readFileSync(file); } catch { log(`audio: cannot read ${file}`); setTimeout(() => this.emit('tts-ended'), 0); return; }
    fs.rm(file, () => {});
    if (!this.hub.visible) { setTimeout(() => this.emit('tts-ended'), 0); return; }
    this.send({ type: 'tts-play', data: data.toString('base64'), volume });
  }
  stopTTS() { this.send({ type: 'tts-stop' }); }
  setTTSVolume(v) { this.send({ type: 'tts-volume', v }); }
  chime() { this.send({ type: 'chime' }); }
}

module.exports = { Hub, PageAudio, Socket, frame, token };
