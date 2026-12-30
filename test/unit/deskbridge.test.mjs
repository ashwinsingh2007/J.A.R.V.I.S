// DeskBridge Jarvis mode (src/core/deskbridge.js) against a stand-in DeskBridge: health, pairing, tools.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.JARVIS_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-deskbridge-unit-'));
process.env.JARVIS_TEST_MASTER_KEY = 'k'.repeat(32);

const TOKEN = 'dbj_test_token_123456';
const seen = [];
let polls = 0, mode = 'approve';
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization || '', origin: req.headers.origin || '', body });
    const send = (code, j) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
    const authed = req.headers.authorization === `Bearer ${TOKEN}`;
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(req.headers.origin || '')) return send(403, { error: 'origin' });
    const u = req.url.replace('/jarvis/v1', '');
    if (u === '/health') return send(200, { ok: true, name: 'deskbridge', version: '9.9', paired: authed });
    if (u === '/pair' && req.method === 'POST') { polls = 0; return send(200, { requestId: 'req-12345678', code: '482913', expiresInSeconds: 300 }); }
    if (u === '/pair/req-12345678') { polls++; if (polls < 2) return send(200, { status: 'pending' }); return send(200, mode === 'approve' ? { status: 'approved', token: TOKEN } : { status: 'denied' }); }
    if (!authed) return send(401, { error: 'Not paired' });
    if (u === '/tools/list_sessions') return send(200, { text: JSON.stringify([{ agent: 'claude-code', sessionId: 's1', title: 'Fix footer', cwd: '/x/site' }]), isError: false });
    if (u === '/tools/send_to_session') return send(200, { text: 'Still running.\n---\n{}', note: 'Still running. Call get_job with jobId job-abcdef', data: { jobId: 'job-abcdef', status: 'running' }, isError: false });
    return send(404, { error: 'no' });
  });
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
process.env.JARVIS_TEST_DESKBRIDGE_PORT = String(fake.address().port);
process.env.JARVIS_TEST_DESKBRIDGE_OLD_PORT = '1';
after(() => fake.close());

const require = createRequire(import.meta.url);
const db = require('../../src/core/deskbridge.js');
const C = require('../../src/core/config.js');
const events = [];
db.init({ port: 8620, poll: 50, onStatus: (s) => events.push(s) });

test('finds DeskBridge and is not paired without a token', async () => {
  const s = await db.status();
  assert.equal(s.found, true); assert.equal(s.paired, false); assert.equal(s.version, '9.9');
  assert.equal(seen.at(-1).origin, 'http://127.0.0.1:8620');
  assert.equal((await db.tool('list_sessions', {})).ok, false);
});

test('pairing shows the code, saves the token encrypted when allowed', async () => {
  const r = await db.pair();
  assert.equal(r.ok, true); assert.equal(r.code, '482913');
  assert.equal((await db.status()).pairing.code, '482913');
  for (let i = 0; i < 40 && !events.length; i++) await new Promise((x) => setTimeout(x, 50));
  assert.equal(events.at(-1).paired, true);
  assert.equal(C.load().deskbridgeJarvisToken, TOKEN);
  const raw = fs.readFileSync(C.CONFIG_FILE, 'utf8');
  assert.ok(!raw.includes(TOKEN), 'the token is not stored in the clear');
});

test('tools send the token; output comes back as text', async () => {
  const r = await db.tool('list_sessions', { agent: 'claude-code' });
  assert.equal(r.ok, true);
  assert.equal(JSON.parse(r.text)[0].sessionId, 's1');
  assert.equal(seen.at(-1).auth, `Bearer ${TOKEN}`);
  assert.equal((await db.tool('Bad Name!', {})).ok, false);
  const s = await db.tool('send_to_session', { sessionId: 's1', message: 'hi' });
  assert.equal(s.data.jobId, 'job-abcdef'); assert.equal(s.data.status, 'running'); assert.match(s.note, /Still running/);
});

test('a revoked token reads as not connected', async () => {
  C.save({ deskbridgeJarvisToken: 'dbj_revoked_000000' });
  events.length = 0;
  const r = await db.tool('list_sessions', {});
  assert.equal(r.ok, false); assert.match(r.text, /connect again/i);
  assert.equal(events.at(-1).paired, false);
});

test('denied pairing saves nothing; forget clears the token', async () => {
  db.forget(); mode = 'deny'; events.length = 0;
  await db.pair();
  for (let i = 0; i < 40 && !events.length; i++) await new Promise((x) => setTimeout(x, 50));
  assert.match(events.at(-1).message, /denied/);
  assert.equal(C.load().deskbridgeJarvisToken, '');
});

test('not running', async () => {
  const port = process.env.JARVIS_TEST_DESKBRIDGE_PORT;
  fake.close(); await new Promise((r) => setTimeout(r, 50));
  const s = await db.status();
  assert.equal(s.found, false); assert.match(s.message, /isn't installed|not running/);
  process.env.JARVIS_TEST_DESKBRIDGE_PORT = port;
});
