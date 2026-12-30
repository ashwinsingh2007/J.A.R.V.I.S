// core.sh's body: one request to the Jarvis server's socket (op 'core'), its answer printed.
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
const [a = '', ...rest] = process.argv.slice(2);
const q = a === 'stop' ? { op: 'core', cmd: 'stop', id: rest[0] || '' } : { op: 'core', cmd: 'start', description: a, task: rest.join(' ') };
if (q.cmd === 'start' && (!q.description || !q.task)) { console.log('Use: core.sh "<short -ing description>" "<the complete task>"  or  core.sh stop <job id>'); process.exit(2); }
const dir = process.env.JARVIS_STATE_DIR || path.join(os.homedir(), '.jarvis');
const sock = process.platform === 'win32' ? `\\\\.\\pipe\\jarvis-${os.userInfo().username}` : path.join(dir, 'jarvis.sock');
const c = net.connect(sock); let buf = '';
const timer = setTimeout(() => { console.log('Jarvis did not answer in time.'); process.exit(1); }, 15000);
c.on('connect', () => c.write(JSON.stringify(q) + '\n'));
c.on('data', (d) => { buf += d; });
c.on('error', () => { console.log('Jarvis is not running.'); process.exit(1); });
c.on('end', () => { clearTimeout(timer); let r = {}; try { r = JSON.parse(buf); } catch {} console.log(r.text || 'It did not work.'); process.exit(r.ok ? 0 : 1); });
