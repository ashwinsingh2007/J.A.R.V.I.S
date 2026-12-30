// Shared pieces for every brain provider.
//
// A brain is an EventEmitter with:
//   events:  'delta' (text), 'sentence' (text), 'tool' ({name, summary}),
//            'done' (finalText, isError), 'ready' (seconds)
//   methods: warmUp(), ask(prompt), cancel(), reset()
//   fields:  isBusy, isReady, label
const fs = require('fs');
const path = require('path');
const C = require('../config');
const { paths } = require('../util');
const { assistantOf } = require('../assistants');
const canvas = require('../canvas');

/** Emits complete sentences as soon as they appear so speech starts early. */
/**
 * Splits streamed text into sentences to speak. Fenced blocks (```jarvis-canvas JSON, or code) and
 * markdown tables are never spoken: they go to onCanvas, cleaned (canvas.js), to be drawn instead.
 */
class SentenceSplitter {
  constructor(onSentence, onCanvas) { this.onSentence = onSentence; this.onCanvas = onCanvas || null; this.reset(); }
  reset() { this.buf = ''; this.line = ''; this.midLine = false; this.fence = null; this.table = []; this.spokeFirst = false; }
  push(text) {
    this.line += text;
    let nl;
    while ((nl = this.line.indexOf('\n')) >= 0) { const l = this.line.slice(0, nl); this.line = this.line.slice(nl + 1); this.takeLine(l); }
    // A line still arriving is spoken as it comes, unless it may open a fence or a table row.
    if (!this.fence && this.line && (this.midLine || !/^\s*[`|]/.test(this.line))) {
      this.endTable(); this.buf += this.line; this.line = ''; this.midLine = true;
    }
    this.flush(false);
  }
  takeLine(l) {
    const mid = this.midLine; this.midLine = false;
    if (this.fence) {
      if (/^\s*```\s*$/.test(l)) { const f = this.fence; this.fence = null; this.emitFence(f); } else this.fence.body.push(l);
      return;
    }
    if (!mid) {
      const m = /^\s*```\s*([\w+-]*)\s*$/.exec(l);
      if (m) { this.endTable(); this.fence = { lang: m[1], body: [] }; return; }
      if (canvas.TABLE_LINE.test(l)) { this.table.push(l); return; }
    }
    this.endTable();
    this.buf += l + '\n';
  }
  endTable() {
    if (!this.table.length) return;
    const t = this.table; this.table = [];
    const b = canvas.tableOf(t);
    if (b && this.onCanvas) this.onCanvas({ title: '', blocks: [b] });
  }
  emitFence(f) {
    if (!this.onCanvas) return;
    const c = f.lang === 'jarvis-canvas' ? canvas.parse(f.body.join('\n')) : (() => { const b = canvas.block({ type: 'code', lang: f.lang, code: f.body.join('\n') }); return b && { title: '', blocks: [b] }; })();
    if (c) this.onCanvas(c);
  }
  flush(force) {
    if (force) {
      if (this.line) { const l = this.line; this.line = ''; this.takeLine(l); }
      if (this.fence) { const f = this.fence; this.fence = null; this.emitFence(f); }
      this.endTable();
    }
    // A long first sentence: speak up to a comma so the user hears something quickly.
    if (!this.spokeFirst && this.buf.length > 70 && !/[.!?]\s/.test(this.buf)) {
      const comma = this.buf.lastIndexOf(',');
      if (comma > 25) {
        const chunk = this.buf.slice(0, comma + 1).trim();
        this.buf = this.buf.slice(comma + 1);
        this.spokeFirst = true;
        this.onSentence(chunk);
      }
    }
    let m;
    while ((m = /([.!?])\s+/.exec(this.buf))) {
      const s = this.buf.slice(0, m.index + 1).trim();
      this.buf = this.buf.slice(m.index + m[0].length);
      if (s) { this.spokeFirst = true; this.onSentence(s); }
    }
    // The first sentence, finished right at the end of what came so far ("Paris, sir."): said now, not
    // when the next word arrives. Not after a number ("3.") or a short abbreviation ("Dr.", "e.g.").
    if (!force && !this.spokeFirst && this.buf.trim().length > 3 && /[!?]$|[^\d\s.]{3,}\.$/.test(this.buf) && !/\b(?:mrs?|dr|st|vs|etc|e\.g|i\.e|approx|no)\.$/i.test(this.buf)) {
      const s = this.buf.trim(); this.buf = ''; this.spokeFirst = true; this.onSentence(s);
    }
    if (force) {
      const rest = this.buf.trim();
      this.buf = '';
      if (rest) this.onSentence(rest);
    }
  }
}

/** What the brain asks before acting: Settings → Permissions, Confirmations (cfg.confirmLevel, cfg.guardrails). */
const READ_BACK = '- Typed requests end with "(typed)": never read them back; do them as written (guardrails still apply). For spoken requests, read the instruction back only when it is long, unclear or could be misheard ("active" vs "inactive"); otherwise just do it.';
function confirmRules(cfg) {
  const list = (Array.isArray(cfg.guardrails) && cfg.guardrails.length ? cfg.guardrails : C.DEFAULTS.guardrails).map((g) => `  - ${g}`).join('\n');
  const ask = 'read it back in one sentence and ask "Shall I go ahead?"; act only after a clear yes';
  if (cfg.confirmLevel === 'always') return `- Confirm before every action that changes something: sending to a session, starting an agent task that changes anything, and every guardrail below. For each, ${ask}.\n- Guardrails:\n${list}\n${READ_BACK}`;
  if (cfg.confirmLevel === 'never') return `- Don't ask before acting: do what the user asks and say what you did. Only these always need a clear yes first: payments or purchases, changing security or permission settings, and anything that can't be undone.\n${READ_BACK}`;
  return `- Act directly on reading, searching, coding instructions to a project session and other reversible work: do it, then say in a few words what you did. Don't ask "shall I?" for these.\n- Confirm ONLY for these guardrails (${ask}):\n${list}\n- An instruction for a session or an agent that itself asks it to do one of the guardrails (delete, deploy, push, publish, email, pay…) is a guardrail too.\n${READ_BACK}`;
}

/** Placeholders, and the screen-control parts (between <!--screen--> markers) only when allowed. */
function fill(text, cfg) {
  text = text.replace(/<!--screen-->([\s\S]*?)<!--\/screen-->\n?/g, (_, inner) => (cfg.screenControl ? inner : ''));
  // DeskBridge parts: a whole block (closing marker on its own line) or a note inside a line.
  text = text.replace(/<!--deskbridge-->([\s\S]*?)(\n?)<!--\/deskbridge-->(\n?)/g, (_, inner, nl1, nl2) => (cfg.deskbridgeJarvisToken ? inner + nl1 : '') + (nl1 ? '' : nl2));
  if (text.includes('{{CONFIRM_RULES}}')) text = text.replace('{{CONFIRM_RULES}}', confirmRules(cfg));
  if (text.includes('{{KNOWN_NAMES}}')) text = text.replace('{{KNOWN_NAMES}}', require('../vocab').knownNames(cfg, 60).join(', '));
  return text.replaceAll('{{SCRIPTS}}', paths.scripts).replaceAll('{{HONORIFIC}}', cfg.honorific).replaceAll('{{HOME}}', C.HOME)
    .replaceAll('{{ROOT}}', paths.root).replaceAll('{{STATE}}', C.STATE_DIR)
    .replaceAll('{{NAME}}', assistantOf(cfg.assistant, cfg).name).replaceAll('{{PERSONA}}', assistantOf(cfg.assistant, cfg).persona);
}

function read(file, fallback) {
  try { return fs.readFileSync(path.join(paths.prompts, file), 'utf8'); } catch { return fallback; }
}

/**
 * What makes this assistant its own: its guardrails, its role, the quick commands the user gave it, and
 * the tools switched off for it. The safety rules above always win.
 */
function agentBlock(cfg) {
  const { assistantOf, roleFocus, toolsOff, TOOLS, GUARDS } = require('../assistants');
  const a = assistantOf(cfg.assistant, cfg);
  let out = '';
  const guard = (GUARDS[a.guard] || {}).rule;
  if (guard) out += `\n\n${guard}`;
  if ((a.blockedPaths || []).length) out += `\n\nGUARDRAIL: never open, read, list, search or change anything in these folders, with any tool or command: ${a.blockedPaths.join(', ')}. If a task needs them, say they are off limits for you.`;
  const focus = roleFocus(a);
  if (focus) out += `\n\nYOUR ROLE: ${focus} This is your focus, not a limit: you still do anything the user asks. Anything that sends, posts or replies to someone still needs the user's yes first.`;
  const cmds = (a.commands || []).filter((c) => c && c.name && c.prompt);
  if (cmds.length) out += `\n\nQUICK COMMANDS the user set up for you. When they say or type one (with or without a slash), do what it says:\n${cmds.map((c) => `- "${c.name}": ${c.prompt}`).join('\n')}`;
  if (a.maintainer) out += '\n\n' + fill(read('maintain.md', ''), cfg);
  const off = toolsOff(a);
  if (off.length) out += `\n\nSWITCHED OFF FOR YOU (the user can turn them on in the Agents tab): ${off.map((t) => TOOLS[t].label.toLowerCase()).join('; ')}. Don't try them; if a task needs one, say so in one sentence.`;
  return out;
}

/** Instructions for the background worker, with what the assistant knows about the user. */
function workerPrompt(cfg) {
  let text = fill(read('worker.md', 'Do the task fully, then end with one short paragraph starting with RESULT:.'), cfg);
  if (cfg.userName) text += `\n\nThe user's name is ${cfg.userName}.`;
  text += agentBlock(cfg);
  text += require('../memory').promptFor(cfg, 'use it in your work, never recite it');
  return text;
}

/**
 * System prompt with placeholders filled and the memory file appended.
 * file: system.md for capable models, local.md (shorter) for small local ones.
 * worker: keep the parts between <!--worker--> markers (the background worker is available).
 */
function systemPrompt(cfg, extra = '', { file = 'system.md', worker = false } = {}) {
  let text;
  try { text = fs.readFileSync(path.join(paths.prompts, file), 'utf8'); } catch { text = 'You are {{NAME}}, a concise spoken assistant.'; }
  text = fill(text, cfg).replace(/<!--worker-->([\s\S]*?)<!--\/worker-->\n?/g, (_, inner) => (worker ? inner : ''));
  if (cfg.userName) text += `\n\nThe user's name is ${cfg.userName}.`;
  text += agentBlock(cfg);
  if (extra) text += '\n\n' + extra;
  // The Live window draws a canvas beside the answer (canvas.js).
  if (cfg.ui === 'live' && !worker) text += '\n\n' + canvas.PROMPT;
  text += require('../memory').promptFor(cfg);
  return text;
}

/**
 * Claude Code settings for the brain and its worker: the user's deny rules and PreToolUse hooks, plus
 * ours, plus the claude.ai connectors this assistant may not use.
 */
function claudeSettings(cfg) {
  let user = {};
  try { user = JSON.parse(fs.readFileSync(`${C.HOME}/.claude/settings.json`, 'utf8')); } catch {}
  const deny = Array.isArray(user.permissions && user.permissions.deny) ? [...user.permissions.deny] : [];
  // Path rules only take effect as Edit(...); they cover Write as well.
  deny.push(`Edit(/${C.HOME}/.claude/**)`, `Edit(/${paths.root}/**)`, `Edit(/${C.STATE_DIR}/config.json)`);
  if (cfg) deny.push(...require('../mcp').denyFor(cfg));
  // This assistant's tools and guardrails, folders it may not open included. Only a maintainer may
  // work on JARVIS's code, and even then in a worktree, never in the checkout JARVIS runs from.
  if (cfg && cfg.assistant) {
    const { assistantOf, denyRules } = require('../assistants');
    const a = assistantOf(cfg.assistant, cfg);
    deny.push(...denyRules(a));
    if (!a.maintainer) deny.push(`Edit(/${C.STATE_DIR}/maintain/**)`, 'Bash(*maintain.sh*)');
  }
  const out = { permissions: { deny } };
  if (user.hooks && Array.isArray(user.hooks.PreToolUse)) out.hooks = { PreToolUse: user.hooks.PreToolUse };
  return JSON.stringify(out);
}

/** The assistant's own skills (a plugin of links) and MCP servers, for a Claude Code process. */
function claudeExtras(cfg) {
  const plugin = require('../skills').pluginFor(cfg);
  const mcp = require('../mcp').configFor(cfg);
  return [...(plugin ? ['--plugin-dir', plugin] : []), ...(mcp ? ['--mcp-config', mcp] : [])];
}

/**
 * Tools Claude Code may not use: new terminals only come from the user, and screen control only when allowed.
 * The jarvis command is the user typing to JARVIS, so JARVIS's own processes may not run it.
 * The brain also has no web search: searching is the worker's job, so JARVIS hands it over instead.
 */
function claudeDisallowed(cfg, { brain = false } = {}) {
  const { assistantOf, denyRules } = require('../assistants');
  // Path rules only hold as settings deny rules (claudeSettings), so they are left out here.
  const a = cfg.assistant ? assistantOf(cfg.assistant, cfg) : null;
  const off = a ? denyRules(a).filter((r) => !/^(Read|Edit)\(\//.test(r)) : [];
  if (a && !a.maintainer) off.push('Bash(*maintain.sh*)');
  return [`Bash(${paths.scripts}/open-session.sh*)`, 'Bash(*open-session.sh*)', 'Bash(jarvis *)', 'Bash(jarvis)', 'Bash(*/jarvis *)', 'Bash(*jarvis.mjs*)', 'Bash(*jarvis.sock*)', ...(cfg.screenControl ? [] : ['Bash(*hands.sh*)', 'Bash(*jarvis-hands*)']),
    // The talking brain stays instant: no web fetching or in-process agents (the core does those).
    ...(brain ? ['WebSearch', 'WebFetch', 'Agent', 'Task', 'Bash(curl *)', 'Bash(*curl *)', 'Bash(wget *)', 'Bash(*wget *)'] : []), ...off].filter((x, i, all) => all.indexOf(x) === i).join(',');
}

function summarise(name, input = {}) {
  const cut = (s) => String(s || '').slice(0, 90);
  switch (name) {
    case 'Bash': return cut(String(input.command || '').replaceAll(paths.scripts + '/', ''));
    case 'run_script': return cut(`${input.script || ''} ${[].concat(input.args || []).join(' ')}`);
    case 'Read': case 'Glob': case 'Grep': case 'read_file': return cut(input.file_path || input.pattern || input.path);
    case 'WebSearch': return cut(input.query);
    case 'WebFetch': case 'web_fetch': return cut(input.url);
    case 'open': return cut(input.target);
    case 'Agent': case 'Task': return cut(`agent: ${input.description || input.prompt || ''}`);
    case 'delegate': return cut(`agent: ${input.description || input.task || ''}`);
    default: return cut(JSON.stringify(input));
  }
}

module.exports = { SentenceSplitter, systemPrompt, workerPrompt, agentBlock, summarise, claudeSettings, claudeExtras, claudeDisallowed, fill, read };
