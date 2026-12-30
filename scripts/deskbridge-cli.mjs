// deskbridge.sh's body: one request to the Jarvis server's socket (op 'deskbridge'), its answer printed.
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

// --agent claude-code|codex|gemini anywhere picks the coding agent (lists show every agent without it).
const argv = process.argv.slice(2);
let agent = '';
const ai = argv.indexOf('--agent');
if (ai >= 0) { agent = argv[ai + 1] || ''; argv.splice(ai, 2); }
const [cmd = 'status', a = '', ...rest] = argv;
const b = rest.join(' ');
const q = { op: 'deskbridge', cmd, ...(agent ? { agent } : {}) };
switch (cmd) {
  case 'status': break;
  case 'sessions': if (a) q.project = [a, b].filter(Boolean).join(' '); break;
  case 'search': q.query = [a, b].filter(Boolean).join(' '); break;
  case 'read': q.sessionId = a; q.count = Number(b) || 10; break;
  case 'send': q.cmd = 'send'; q.sessionId = a; q.message = b; break;
  case 'new': q.cmd = 'send'; q.path = a; q.message = b; break;
  case 'job': q.jobId = a; break;
  default: console.log('Use: status | sessions [project] | search <words> | read <sessionId> [n] | send <sessionId> <message> | new <folder> <message> | job <jobId>'); process.exit(2);
}
if ((cmd === 'send' || cmd === 'new' || cmd === 'read') && !a) { console.log(`${cmd} needs ${cmd === 'new' ? 'a folder' : 'a sessionId'}.`); process.exit(2); }
if ((cmd === 'send' || cmd === 'new') && !b) { console.log('No message given.'); process.exit(2); }
if (cmd === 'new' && !path.isAbsolute(a)) q.path = path.resolve(os.homedir(), a.replace(/^~\/?/, ''));

const dir = process.env.JARVIS_STATE_DIR || path.join(os.homedir(), '.jarvis');
const sock = process.platform === 'win32' ? `\\\\.\\pipe\\jarvis-${os.userInfo().username}` : path.join(dir, 'jarvis.sock');
const c = net.connect(sock);
let buf = '';
const timer = setTimeout(() => { console.log('Jarvis did not answer in time.'); process.exit(1); }, 90000);
c.on('connect', () => c.write(JSON.stringify(q) + '\n'));
c.on('data', (d) => { buf += d; });
c.on('error', () => { console.log('Jarvis is not running.'); process.exit(1); });
c.on('end', () => {
  clearTimeout(timer);
  let r = {};
  try { r = JSON.parse(buf); } catch { console.log('Jarvis sent an unreadable answer.'); process.exit(1); }
  console.log(r.text || (r.ok ? 'Done.' : 'It did not work.'));
  process.exit(r.ok ? 0 : 1);
});
