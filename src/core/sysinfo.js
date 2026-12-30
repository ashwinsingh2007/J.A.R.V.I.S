// This computer's live state for the System page: CPU, memory, disk, battery, network, uptime, OS
// and model. Read by the server (not the browser), every few seconds while the page is open.
// macOS reads pmset, vm_stat, ipconfig, sw_vers and system_profiler; Windows and Linux fill what Node knows.
const fs = require('fs');
const os = require('os');
const dns = require('dns');
const { execFile } = require('child_process');
const C = require('./config');

const sh = (cmd, args, ms = 3000) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: ms, windowsHide: true }, (err, out) => resolve(err ? '' : String(out)));
});

let lastCpu = null;
function cpuPct() {
  const now = os.cpus().map((c) => c.times);
  const sum = (t) => t.user + t.nice + t.sys + t.irq + t.idle;
  let pct = null;
  if (lastCpu && lastCpu.length === now.length) {
    let busy = 0, all = 0;
    now.forEach((t, i) => { const a = lastCpu[i]; const d = sum(t) - sum(a); all += d; busy += d - (t.idle - a.idle); });
    pct = all > 0 ? Math.round((busy / all) * 100) : null;
  }
  lastCpu = now;
  return pct;
}

async function memory() {
  const total = os.totalmem();
  if (process.platform !== 'darwin') return { total, used: total - os.freemem() };
  // macOS: "free" leaves out reclaimable cache, so used = app memory + wired + compressed (Activity Monitor's way).
  const v = await sh('vm_stat', []);
  const page = Number((v.match(/page size of (\d+)/) || [])[1]) || 16384;
  const n = (k) => Number((v.match(new RegExp(k + ':\\s+(\\d+)')) || [])[1]) || 0;
  const used = (n('Anonymous pages') - n('Pages purgeable') + n('Pages wired down') + n('Pages occupied by compressor')) * page;
  return { total, used: used > 0 && used < total ? used : total - os.freemem() };
}

async function battery() {
  if (process.platform !== 'darwin') return null;
  const b = await sh('pmset', ['-g', 'batt']);
  const m = b.match(/(\d+)%;\s*([^;]+);\s*([^\n]*)/);
  if (!m) return null;
  const left = (m[3].match(/(\d+:\d+) remaining/) || [])[1];
  return { pct: Number(m[1]), state: m[2].trim(), remaining: left && left !== '0:00' ? left : '', ac: /AC Power/.test(b) };
}

async function network() {
  const online = await new Promise((r) => dns.lookup('google.com', (e) => r(!e)));
  let wifi = null;
  if (process.platform === 'darwin') {
    const s = await sh('ipconfig', ['getsummary', 'en0']);
    const ssid = (s.match(/\n\s+SSID : (.+)/) || [])[1];
    if (ssid) wifi = { name: ssid.trim() === '<redacted>' ? '' : ssid.trim() };
  }
  const ifaces = Object.entries(os.networkInterfaces()).filter(([n, l]) => !/^lo|utun|awdl|llw|bridge|anpi/.test(n) && l.some((a) => a.family === 'IPv4' && !a.internal));
  return { online, wifi, ip: (ifaces[0] && ifaces[0][1].find((a) => a.family === 'IPv4').address) || '' };
}

let fixed = null;   // what doesn't change: OS version and the machine's name
async function machine() {
  if (fixed) return fixed;
  if (process.platform === 'darwin') {
    const [ver, hw] = await Promise.all([sh('sw_vers', ['-productVersion']), sh('system_profiler', ['SPHardwareDataType'], 8000)]);
    const g = (k) => ((hw.match(new RegExp(k + ': (.+)')) || [])[1] || '').trim();
    fixed = { os: `macOS ${ver.trim()}`, model: g('Model Name') || os.hostname(), chip: g('Chip') || os.cpus()[0].model, modelId: g('Model Identifier') };
  } else {
    fixed = { os: `${process.platform === 'win32' ? 'Windows' : 'Linux'} ${os.release()}`, model: os.hostname(), chip: (os.cpus()[0] || {}).model || '', modelId: '' };
  }
  return fixed;
}

async function read() {
  const cpu = cpuPct();
  const [mem, bat, net, m] = await Promise.all([memory(), battery(), network(), machine()]);
  let disk = null;
  try { const st = fs.statfsSync(C.HOME); disk = { free: st.bavail * st.bsize, total: st.blocks * st.bsize }; } catch {}
  return { at: Date.now(), cpu, cores: os.cpus().length, load: os.loadavg()[0], mem, disk, battery: bat, net, uptime: os.uptime(), ...m };
}

/** The apps using the most memory (helpers counted with their app), with CPU. */
async function apps() {
  if (process.platform === 'win32') return [];
  const out = await sh('ps', ['-axo', 'rss=,pcpu=,comm=']);
  const by = new Map();
  for (const line of out.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+([\d.]+)\s+(.+)$/); if (!m) continue;
    const cmd = m[3];
    const app = (cmd.match(/\/([^/]+)\.app\//) || [])[1] || cmd.split('/').pop();
    const a = by.get(app) || { name: app, bytes: 0, cpu: 0, procs: 0 };
    a.bytes += Number(m[1]) * 1024; a.cpu += Number(m[2]); a.procs++;
    by.set(app, a);
  }
  return [...by.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 6).map((a) => ({ ...a, cpu: Math.round(a.cpu) }));
}

module.exports = { read, apps };
