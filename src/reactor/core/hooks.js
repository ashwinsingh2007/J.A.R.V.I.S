// Profile hooks: small scripts that run at fixed points.
//   beforeTurn  can rewrite the prompt ({ "text": "..." }) or block the turn ({ "block": true, "reason": "..." })
//   beforeTool  can block a tool call ({ "allow": false, "reason": "..." }, or exit code 2)
//   afterTurn   sees the finished turn
//   onEvent     sees every event
// A hook is a shell command (gets the context as JSON on stdin, may print JSON) or a path to a .js file that
// exports a function(context) returning the same shape. "before" hooks fail closed: if one crashes or times out,
// the turn or tool is blocked, because a guard that silently stops working is worse than none.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { childEnv } = require('./proc');

const NAMES = ['beforeTurn', 'afterTurn', 'beforeTool', 'onEvent'];

function runCommand(command, input, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn('/bin/sh', ['-c', command], { env: childEnv({ JARVIS_HOOK: '1' }), stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    let out = '', err = '', done = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(t); resolve(r); } };
    // On timeout the whole process group goes, so a command the hook started can't outlive it.
    const t = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } finish({ code: -1, out, err: `timed out after ${timeoutMs} ms` }); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => finish({ code: -1, out, err: e.message }));
    child.on('close', (code) => finish({ code, out, err }));
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(input));
  });
}

/**
 * Runs one hook. Returns the hook's JSON answer, {} when it printed nothing, or { error } when it failed.
 * spec: "command string" | "/path/to/hook.js" | { command, timeoutMs }
 */
async function runHook(spec, context) {
  const s = typeof spec === 'string' ? { command: spec } : spec || {};
  const timeoutMs = s.timeoutMs || 10000;
  if (!s.command) return { error: 'empty hook' };
  if (/\.c?js$/.test(s.command) && fs.existsSync(s.command)) {
    try {
      const fn = require(path.resolve(s.command));
      let timer;
      const r = await Promise.race([Promise.resolve((typeof fn === 'function' ? fn : fn.default)(context)), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`timed out after ${timeoutMs} ms`)), timeoutMs); })]).finally(() => clearTimeout(timer));
      return r && typeof r === 'object' ? r : {};
    } catch (e) { return { error: e.message }; }
  }
  const r = await runCommand(s.command, context, timeoutMs);
  if (r.code === 2) return { allow: false, block: true, reason: (r.err || r.out).trim().slice(0, 300) || 'blocked by a hook' };
  if (r.code !== 0) return { error: `exit ${r.code}: ${(r.err || '').trim().slice(0, 300)}` };
  const text = r.out.trim();
  if (!text) return {};
  // Output that isn't JSON is a hook that meant something we can't read ("deny", a typo): a before-hook blocks.
  try { return JSON.parse(text); } catch { return { unreadable: text.slice(0, 120) }; }
}

/** The hooks of one profile, bound to an agent's context. */
function hooksFor(profile, base = {}) {
  const h = (profile && profile.hooks) || {};
  const has = (n) => !!h[n];
  let queue = Promise.resolve();
  return {
    has,
    async beforeTurn(text) {
      if (!has('beforeTurn')) return { text };
      const r = await runHook(h.beforeTurn, { hook: 'beforeTurn', ...base, text });
      if (r.error) return { block: true, reason: `the beforeTurn hook failed (${r.error})` };
      if (r.unreadable) return { block: true, reason: `the beforeTurn hook printed something that isn't JSON ("${r.unreadable}")` };
      if (r.block) return { block: true, reason: r.reason || 'blocked by the beforeTurn hook' };
      return { text: typeof r.text === 'string' ? r.text : text };
    },
    async beforeTool(call) {
      if (!has('beforeTool')) return { allow: true };
      const r = await runHook(h.beforeTool, { hook: 'beforeTool', ...base, tool: call.name, title: call.title || '', input: call.args ?? call.input ?? null });
      if (r.error) return { allow: false, reason: `the beforeTool hook failed (${r.error})` };
      if (r.unreadable) return { allow: false, reason: `the beforeTool hook printed something that isn't JSON ("${r.unreadable}")` };
      if (r.allow === false || r.block) return { allow: false, reason: r.reason || 'blocked by the beforeTool hook' };
      return { allow: true };
    },
    afterTurn(result) { if (has('afterTurn')) runHook(h.afterTurn, { hook: 'afterTurn', ...base, ...result }).catch(() => {}); },
    // One at a time, and not for every streamed word: text and thought pieces are left out (afterTurn has the text).
    onEvent(event) {
      if (!has('onEvent') || event.type === 'text.delta' || event.type === 'thought.delta') return;
      queue = queue.then(() => runHook(h.onEvent, { hook: 'onEvent', ...base, event })).catch(() => {});
    },
  };
}

module.exports = { NAMES, runHook, hooksFor };
