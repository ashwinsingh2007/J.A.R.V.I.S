// Unit tests for the web app's server side: the hub (pages, the WebSocket and its token), the page's
// audio relay, secrets at rest, and finding Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

process.env.JARVIS_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-web-unit-'));
process.env.JARVIS_TEST_MASTER_KEY = 'unit-test-key';
const require = createRequire(import.meta.url);
const { initPaths } = require('../../src/core/util');
initPaths(path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..'));
const { Hub } = require('../../src/core/hub');

/** A minimal WebSocket client (masks its frames, as a browser does). */
function wsConnect(port, { token, origin }) {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({ host: '127.0.0.1', port, path: `/ws?t=${token}`, headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': key, Origin: origin } });
    req.on('response', (res) => reject(new Error(`HTTP ${res.statusCode}`)));
    req.on('error', reject);
    req.on('upgrade', (res, sock) => {
      const got = [];
      let buf = Buffer.alloc(0);
      sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        while (buf.length >= 2) {
          let len = buf[1] & 0x7f, at = 2;
          if (len === 126) { len = buf.readUInt16BE(2); at = 4; }
          if (buf.length < at + len) break;
          if ((buf[0] & 0x0f) === 1) got.push(JSON.parse(buf.subarray(at, at + len).toString()));
          buf = buf.subarray(at + len);
        }
      });
      const send = (obj) => {
        const body = Buffer.from(JSON.stringify(obj)), mask = crypto.randomBytes(4);
        const head = body.length < 126 ? Buffer.from([0x81, 0x80 | body.length]) : Buffer.from([0x81, 0x80 | 126, body.length >> 8, body.length & 255]);
        const masked = Buffer.from(body.map((b, i) => b ^ mask[i & 3]));
        sock.write(Buffer.concat([head, mask, masked]));
      };
      resolve({ got, send, close: () => sock.destroy() });
    });
    req.end();
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('the hub serves the web app and its vendor files, never files outside web/', async () => {
  const hub = new Hub({ port: 0 });
  const port = await hub.listen();
  const get = (p) => fetch(`http://127.0.0.1:${port}${p}`);
  const index = await get('/');
  assert.equal(index.status, 200);
  assert.match(await index.text(), /Talk to Jarvis/);
  assert.equal((await get('/live.js')).headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.equal((await get('/vendor/three.min.js')).status, 200);
  assert.deepEqual(await (await get('/health')).json(), { jarvis: true });
  assert.notEqual((await get('/../package.json')).status, 200);
  assert.notEqual((await get('/%2e%2e/package.json')).status, 200);
  hub.close();
});

test('the page carries the token for this computer\'s own address only (the installed app opens at /)', async () => {
  const hub = new Hub({ port: 0 });
  const port = await hub.listen();
  const page = (host) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/', headers: { Host: host } }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve(b)); }).on('error', reject);
  });
  const tokenIn = (html) => (html.match(/<meta name="jarvis-token" content="([^"]*)">/) || [])[1];
  assert.equal(tokenIn(await page(`127.0.0.1:${port}`)), hub.token);
  assert.equal(tokenIn(await page(`localhost:${port}`)), hub.token);
  assert.equal(tokenIn(await page(`evil.example:${port}`)), '');
  hub.close();
});

test('the WebSocket needs the token and the page\'s own origin', async () => {
  const hub = new Hub({ port: 0 });
  const port = await hub.listen();
  const origin = `http://127.0.0.1:${port}`;
  await assert.rejects(wsConnect(port, { token: 'wrong'.padEnd(48, '0'), origin }), /403/);
  await assert.rejects(wsConnect(port, { token: hub.token, origin: 'https://evil.example' }), /403/);
  const c = await wsConnect(port, { token: hub.token, origin });
  c.close();
  hub.close();
});

test('HUD events reach the page (with the backlog), and the page\'s messages reach the server', async () => {
  const hub = new Hub({ port: 0 });
  const port = await hub.listen();
  hub.send('state', { state: 'idle' });        // before any window: kept
  const c = await wsConnect(port, { token: hub.token, origin: `http://127.0.0.1:${port}` });
  const texts = [], actions = [];
  hub.on('text', (t) => texts.push(t));
  hub.on('action', (n, m) => actions.push([n, m.patch]));
  c.send({ ch: 'hud', m: { type: 'ready' } });
  await wait(80);
  assert.equal(c.got[0].ch, 'hello');           // the web app's build first (an old window reloads)
  assert.match(c.got[0].build, /^[0-9a-f]{12}$/);
  const hud = () => c.got.filter((m) => m.ch === 'hud');
  assert.deepEqual(hud().map((m) => m.e.type), ['state']);
  hub.send('reply', { text: 'Hello' });
  hub.send('mic', { level: 0.4 });             // live levels are not kept for later windows
  c.send({ ch: 'hud', m: { type: 'text', text: 'what is running?' } });
  c.send({ ch: 'hud', m: { type: 'action', name: 'live:save', patch: { liveHud: 'cloud' } } });
  await wait(80);
  assert.deepEqual(hud().slice(1).map((m) => m.e.type), ['reply', 'mic']);
  assert.deepEqual(texts, ['what is running?']);
  assert.deepEqual(actions, [['live:save', { liveHud: 'cloud' }]]);
  assert.deepEqual(hub.backlog.map((e) => e.type), ['state', 'reply']);
  c.close();
  hub.close();
});

test('the page plays sounds and joins the voice room through the audio channel', async () => {
  const hub = new Hub({ port: 0 });
  const port = await hub.listen();
  hub.audio.send({ type: 'lk-join', url: 'ws://127.0.0.1:7880', token: 'x' });   // before the window opens
  const c = await wsConnect(port, { token: hub.token, origin: `http://127.0.0.1:${port}` });
  const levels = [];
  hub.audio.on('lk-mic-level', (v) => levels.push(v));
  c.send({ ch: 'hud', m: { type: 'ready' } });
  await wait(60);
  assert.equal(c.got.find((m) => m.ch === 'audio').m.type, 'lk-join', 'a window that opens later still joins the room');
  hub.audio.chime();
  c.send({ ch: 'audio', m: { type: 'lk-mic-level', v: 0.3 } });
  await wait(60);
  assert.ok(c.got.some((m) => m.ch === 'audio' && m.m.type === 'chime'));
  assert.deepEqual(levels, [0.3]);
  c.close();
  hub.close();
});

test('secrets: encrypted at rest, read back, and old Electron values read as empty', () => {
  const { encrypt, decrypt } = require('../../src/core/secrets');
  const e = encrypt('sk-test-123');
  assert.match(e, /^enc2:/);
  assert.ok(!e.includes('sk-test'));
  assert.equal(decrypt(e), 'sk-test-123');
  assert.notEqual(encrypt('same'), encrypt('same'), 'a fresh IV each time');
  assert.equal(decrypt('enc:AAAA'), '');
  assert.equal(decrypt('plain'), 'plain');
  assert.equal(decrypt('enc2:' + Buffer.from('tampered-data-that-is-long-enough!').toString('base64')), '');
});

test('the config keeps keys encrypted on disk', () => {
  const C = require('../../src/core/config');
  C.save({ geminiApiKey: 'AIza-secret' });
  const raw = fs.readFileSync(path.join(process.env.JARVIS_STATE_DIR, 'config.json'), 'utf8');
  assert.ok(!raw.includes('AIza-secret'));
  assert.equal(C.load().geminiApiKey, 'AIza-secret');
});

test('finding the browser: JARVIS_BROWSER wins; Chrome is looked for before Edge', () => {
  const chrome = require('../../src/core/chrome-app');
  process.env.JARVIS_BROWSER = '/opt/my-chrome';
  assert.deepEqual(chrome.find(), { kind: 'custom', bin: '/opt/my-chrome' });
  delete process.env.JARVIS_BROWSER;
  const kinds = chrome.candidates().map((c) => c.kind);
  if (process.platform !== 'linux') assert.ok(kinds.indexOf('chrome') < kinds.indexOf('edge'));
});

test('music: YouTube links give their video id, names are tidied, Hindi song stations are left out', () => {
  const Music = require('../../src/core/music');
  const id = 'eBlZbFQHtZc';
  for (const u of [`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?si=abc`, `youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}?start=3`, `https://m.youtube.com/watch?feature=share&v=${id}`, `https://www.youtube-nocookie.com/embed/${id}`, id]) assert.equal(Music.ytId(u), id, u);
  for (const u of [`https://evil.example/watch?v=${id}`, 'https://www.youtube.com/watch?v=short', 'not a link', '']) assert.equal(Music.ytId(u), null, u);
  assert.deepEqual(Music.ytNames('AC/DC - Back In Black (Official 4K Video)', 'acdcVEVO'), { title: 'Back In Black', artist: 'AC/DC' });
  assert.deepEqual(Music.ytNames('Metallica: Enter Sandman (Official Music Video)', 'Metallica'), { title: 'Enter Sandman', artist: 'Metallica' });
  assert.deepEqual(Music.ytNames('Immigrant Song (Remaster)', 'Led Zeppelin - Topic'), { title: 'Immigrant Song', artist: 'Led Zeppelin' });
  assert.deepEqual(Music.ytNames('Avengers: Doomsday OST - Back In Black', 'Movies Music'), { title: 'Avengers: Doomsday OST - Back In Black', artist: 'Movies Music' });
  assert.ok(Music.hindiSongs({ name: 'Hindi Gold Radio', language: 'hindi', tags: '' }));
  assert.ok(Music.hindiSongs({ name: 'Bollywood Gaane Purane', language: '', tags: '' }));
  assert.ok(Music.hindiSongs({ name: 'Hits Of Kishor Kumar', language: '', tags: '' }));
  assert.ok(!Music.hindiSongs({ name: 'Radio Swiss Jazz', language: 'english', tags: 'jazz' }));
  assert.ok(!Music.hindiSongs({ name: 'Tamil FM', language: 'tamil', tags: 'tamil' }));
});
