#!/usr/bin/env node
// Stand-in for scripts/turn_server.py in unit tests. FAKE_TURN: ok (p=0.9) | crash (exits on the first
// request) | slow (answers after 2 s) | error (answers ok:false) | silent (never says ready).
const mode = process.env.FAKE_TURN || 'ok';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
if (mode !== 'silent') out({ ready: true, load_ms: 1 });
let buf = '';
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    const { id } = JSON.parse(line);
    if (mode === 'crash') process.exit(3);
    if (mode === 'slow') setTimeout(() => out({ id, ok: true, p: 0.9, ms: 2000 }), 2000);
    else if (mode === 'error') out({ id, ok: false, error: 'bad audio' });
    else out({ id, ok: true, p: 0.9, ms: 1 });
  }
});
process.stdin.on('end', () => process.exit(0));
