// "What's using my disk" (System page): folder sizes you can drill into, and the usual things worth
// clearing, with their sizes. It only reads; nothing is removed unless the person clicks an item and
// confirms it in the window. Then a folder goes to the Trash (never deleted outright), or a tool's own
// clean command runs (brew cleanup, npm cache clean…). Only paths this scan offered can be moved,
// only inside the home folder, never the home folder itself or a system folder.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const HOME = os.homedir();
const offered = new Map();   // path -> bytes, what the scan showed (the only paths 'trash' accepts)

const sh = (cmd, args, ms = 120000) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: ms, maxBuffer: 32 * 1024 * 1024, windowsHide: true }, (err, out) => resolve(String(out || '')));
});
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const insideHome = (p) => { const r = path.relative(HOME, path.resolve(p)); return !!r && !r.startsWith('..') && !path.isAbsolute(r); };

/** One folder's size in bytes (du -sk), or 0. */
async function size(p) {
  if (!exists(p)) return 0;
  const out = await sh('du', ['-sk', p]);
  return (Number(out.split('\t')[0]) || 0) * 1024;
}

/** The folders and big files in dir, largest first; progress(done, total) as each is measured. */
async function list(dir, progress = () => {}) {
  dir = path.resolve(dir || HOME);
  if (dir !== HOME && !insideHome(dir)) throw new Error('Only folders in your home folder.');
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { throw new Error(`Can’t read ${dir}: ${e.code || e.message}`); }
  const items = [];
  let done = 0;
  for (const name of names) {
    const p = path.join(dir, name);
    let st; try { st = fs.lstatSync(p); } catch { done++; continue; }
    if (st.isSymbolicLink()) { done++; continue; }
    const bytes = st.isDirectory() ? await size(p) : st.size;
    items.push({ name, path: p, dir: st.isDirectory(), bytes });
    offered.set(p, bytes);
    progress(++done, names.length);
  }
  items.sort((a, b) => b.bytes - a.bytes);
  return { dir, parent: dir === HOME ? null : path.dirname(dir), items: items.filter((x) => x.bytes > 0).slice(0, 40) };
}

// The usual suspects. action: 'trash' (the folder goes to the Trash), 'cmd' (the tool cleans itself),
// 'reveal' (shown in Finder: a model or the Trash, which the person handles themselves).
const L = (...p) => path.join(HOME, ...p);
const KNOWN = [
  { id: 'xcode-derived', label: 'Xcode DerivedData', note: 'Build files Xcode makes again when needed.', path: L('Library/Developer/Xcode/DerivedData'), action: 'trash' },
  { id: 'xcode-archives', label: 'Xcode Archives', note: 'Old app builds you archived. Keep the ones you may need to resubmit.', path: L('Library/Developer/Xcode/Archives'), action: 'trash' },
  { id: 'ios-support', label: 'iOS DeviceSupport', note: 'Debug files for iPhone versions; made again when a device connects.', path: L('Library/Developer/Xcode/iOS DeviceSupport'), action: 'trash' },
  { id: 'simulators', label: 'Old simulators', note: 'Simulators for iOS versions no longer installed (xcrun simctl delete unavailable).', path: L('Library/Developer/CoreSimulator/Devices'), action: 'cmd', cmd: ['xcrun', ['simctl', 'delete', 'unavailable']] },
  { id: 'caches', label: 'App caches (~/Library/Caches)', note: 'Apps rebuild them; some apps sign you out or redownload.', path: L('Library/Caches'), action: 'reveal' },
  { id: 'npm', label: 'npm cache', path: L('.npm/_cacache'), action: 'cmd', cmd: ['npm', ['cache', 'clean', '--force']] },
  { id: 'yarn', label: 'Yarn cache', path: L('Library/Caches/Yarn'), action: 'cmd', cmd: ['yarn', ['cache', 'clean']] },
  { id: 'pnpm', label: 'pnpm store', path: L('Library/pnpm/store'), action: 'cmd', cmd: ['pnpm', ['store', 'prune']] },
  { id: 'pip', label: 'pip cache', path: L('Library/Caches/pip'), action: 'cmd', cmd: ['pip3', ['cache', 'purge']] },
  { id: 'brew', label: 'Homebrew downloads', path: L('Library/Caches/Homebrew'), action: 'cmd', cmd: ['brew', ['cleanup', '--prune=all']] },
  { id: 'ollama', label: 'Ollama models', note: 'Remove a model with: ollama rm <name>.', path: L('.ollama/models'), action: 'reveal' },
  { id: 'hf', label: 'Hugging Face models', path: L('.cache/huggingface'), action: 'reveal' },
  { id: 'trash', label: 'Trash', note: 'Already in the Trash. Empty it from the Finder when you’re sure.', path: L('.Trash'), action: 'reveal' },
];

/** The known items with their sizes, node_modules folders, Docker, and big old files in Downloads. */
async function candidates(progress = () => {}) {
  const out = [];
  let done = 0; const total = KNOWN.length + 3;
  for (const k of KNOWN) {
    const bytes = await size(k.path);
    if (bytes > 50e6) { out.push({ ...k, cmd: k.cmd ? `${k.cmd[0]} ${k.cmd[1].join(' ')}` : '', bytes }); offered.set(k.path, bytes); }
    progress(++done, total);
  }
  // node_modules folders outside ~/Library: each can go to the Trash (npm install brings it back).
  const nm = (await sh('find', [HOME, '-maxdepth', '6', '-path', L('Library'), '-prune', '-o', '-path', L('.Trash'), '-prune', '-o', '-type', 'd', '-name', 'node_modules', '-prune', '-print'], 90000)).split('\n').filter(Boolean);
  const mods = [];
  for (const p of nm.slice(0, 200)) { const bytes = await size(p); if (bytes > 20e6) { mods.push({ path: p, bytes }); offered.set(p, bytes); } }
  mods.sort((a, b) => b.bytes - a.bytes);
  if (mods.length) out.push({ id: 'node_modules', label: 'node_modules folders', note: 'npm install brings one back when you work on that project again.', action: 'trash', group: mods.slice(0, 25), bytes: mods.reduce((a, b) => a + b.bytes, 0) });
  progress(++done, total);
  // Big files in Downloads not opened for 30 days.
  const big = (await sh('find', [L('Downloads'), '-type', 'f', '-size', '+200M', '-mtime', '+30'], 30000)).split('\n').filter(Boolean)
    .map((p) => { try { const b = fs.statSync(p).size; offered.set(p, b); return { path: p, bytes: b }; } catch { return null; } }).filter(Boolean).sort((a, b) => b.bytes - a.bytes);
  if (big.length) out.push({ id: 'downloads', label: 'Big old files in Downloads', note: 'Over 200 MB, not changed for a month.', action: 'trash', group: big.slice(0, 25), bytes: big.reduce((a, b) => a + b.bytes, 0) });
  progress(++done, total);
  // Docker: its own numbers and its own clean command (removes images no container uses).
  const df = await sh('docker', ['system', 'df', '--format', '{{.Type}}\t{{.Size}}\t{{.Reclaimable}}'], 15000);
  const img = df.split('\n').find((l) => l.startsWith('Images'));
  if (img) out.push({ id: 'docker', label: 'Docker images', note: `Docker can free about ${img.split('\t')[2] || 'some space'} (unused images).`, action: 'cmd', cmd: 'docker image prune -a', sizeText: img.split('\t')[1], bytes: 0 });
  progress(++done, total);
  return out.sort((a, b) => b.bytes - a.bytes);
}

const CMDS = Object.fromEntries([...KNOWN.filter((k) => k.cmd).map((k) => [k.id, k.cmd]), ['docker', ['docker', ['image', 'prune', '-a', '-f']]]]);

/** After the person confirmed: a folder or file the scan offered goes to the Trash. */
function trash(p) {
  p = path.resolve(String(p || ''));
  if (!offered.has(p) || !insideHome(p) || !exists(p)) throw new Error('Jarvis can only move what this scan showed, inside your home folder.');
  if (path.dirname(p) === HOME && fs.statSync(p).isDirectory()) throw new Error('That’s one of the main folders in your home folder; open it and pick what inside it to remove.');
  const bin = path.join(HOME, '.Trash');
  if (p === bin || p.startsWith(bin + path.sep)) throw new Error('It is already in the Trash.');
  const base = path.basename(p);
  let dest = path.join(bin, base);
  for (let i = 2; exists(dest); i++) dest = path.join(bin, `${base} ${i}`);
  fs.renameSync(p, dest);
  offered.delete(p);
  return { moved: p, to: dest };
}

/** After the person confirmed: the tool's own clean command. */
function clean(id) {
  const c = CMDS[id];
  if (!c) return Promise.reject(new Error('Unknown clean command.'));
  return new Promise((resolve) => execFile(c[0], c[1], { timeout: 10 * 60000, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}` } }, (err, out, e) => {
    resolve({ ok: !err, text: String(err ? (e || err.message) : out || 'Done.').trim().split('\n').slice(-4).join('\n') });
  }));
}

module.exports = { list, candidates, trash, clean, HOME };
