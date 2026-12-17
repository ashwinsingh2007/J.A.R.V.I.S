// Finding and starting harness programs. An app started from Finder gets a short PATH, so the usual install
// folders are searched too.

const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const EXTRA = [
  path.join(os.homedir(), '.local', 'bin'), path.join(os.homedir(), '.npm-global', 'bin'), path.join(os.homedir(), '.bun', 'bin'),
  path.join(os.homedir(), '.cargo', 'bin'), path.join(os.homedir(), '.opencode', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin',
];

function searchPath(env = process.env) {
  const parts = String(env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const p of EXTRA) if (!parts.includes(p)) parts.push(p);
  return parts;
}

/** The full path of a program, or '' when it isn't installed. A path with a slash is checked as given. */
function which(name, env = process.env) {
  if (!name) return '';
  if (name.includes('/')) return isExec(name) ? name : '';
  for (const dir of searchPath(env)) { const f = path.join(dir, name); if (isExec(f)) return f; }
  return '';
}
function isExec(f) { try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } }

/** Runs a program to completion: { code, out, err }. Never throws. */
function run(cmd, args = [], { timeout = 15000, env, cwd } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, env: env || childEnv(), cwd, maxBuffer: 4 * 1024 * 1024 }, (e, out, err) => {
      resolve({ code: e ? (typeof e.code === 'number' ? e.code : 1) : 0, out: String(out || ''), err: String(err || '') });
    });
  });
}

/** The environment a harness starts with: ours, with the wider PATH, plus any extra variables. */
function childEnv(extra = {}) {
  return { ...process.env, PATH: searchPath().join(path.delimiter), ...extra };
}

/**
 * Starts a long-running harness process with pipes. Keeps the last 4 KB of its stderr for error messages, and
 * kill() ends it and anything it started (its process group).
 */
function start(cmd, args = [], { env, cwd } = {}) {
  const child = spawn(cmd, args, { cwd, env: env || childEnv(), stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  let tail = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => { tail = (tail + d).slice(-4096); });
  child.stdin.on('error', () => {});
  const handle = {
    child,
    stderrTail: () => tail.trim(),
    exited: new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal }))),
    // The harness and everything it started (its process group). Only while it runs: once it has exited, the
    // group was already cleaned up at exit (below), and its pid may since belong to someone else.
    kill() {
      if (child.exitCode !== null || child.signalCode) return;
      if (process.platform === 'win32') { try { child.kill(); } catch {} return; }
      try { process.kill(-child.pid, 'SIGTERM'); } catch {}
      setTimeout(() => { if (child.exitCode === null && !child.signalCode) { try { process.kill(-child.pid, 'SIGKILL'); } catch {} } }, 2000).unref();
    },
  };
  // When the harness exits (a crash included), whatever it started goes with it, at once: the group id can't
  // have been reused yet while those processes are alive.
  if (process.platform !== 'win32') child.on('exit', () => {
    try { process.kill(-child.pid, 'SIGTERM'); } catch { return; }   // no group left: nothing to clean up
    // Still there 2 s later (so the group, and its id, still exist): force it.
    setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 2000).unref();
  });
  child.on('error', (e) => { tail = (tail + `\n${e.message}`).slice(-4096); });
  return handle;
}

module.exports = { which, run, start, childEnv, searchPath };
