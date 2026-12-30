// Tools for the Anthropic API and Ollama brains (Claude Code brings its own).
// Deliberately small and sandboxed: fixed script allowlist, no shell, no file
// writes except through memory.py and remind.py.
const fs = require('fs');
const path = require('path');
const C = require('../config');
const { run, paths } = require('../util');

// Same reach as the Claude Code brain: everything in scripts/ except opening terminals.
const SCRIPTS = ['sessions.sh', 'terminals.sh', 'read.sh', 'send.sh', 'keys.sh', 'mac.sh', 'memory.py', 'remind.py', 'deskbridge.sh'];

const SPECS = [
  {
    name: 'run_script',
    description: `Run one of the JARVIS helper scripts. Allowed: ${SCRIPTS.join(', ')}. Pass arguments as a list of strings.`,
    schema: {
      type: 'object',
      properties: {
        script: { type: 'string', enum: SCRIPTS },
        args: { type: 'array', items: { type: 'string' } },
      },
      required: ['script'],
    },
  },
  {
    name: 'open',
    description: 'Open a website (https URL) in the default browser, or an app by name (e.g. "Spotify", "Google Chrome"). Optional "app" opens the URL in that app.',
    schema: { type: 'object', properties: { target: { type: 'string' }, app: { type: 'string' } }, required: ['target'] },
  },
  {
    name: 'web_fetch',
    description: 'Fetch a web page or API over https and return its text (first 15000 characters).',
    schema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
  },
  {
    name: 'read_file',
    description: "Read a text file inside the user's home folder (first 20000 characters).",
    schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'remember',
    description: 'Save one durable fact about the user (name, preference, project nickname) to long-term memory.',
    schema: { type: 'object', properties: { fact: { type: 'string' } }, required: ['fact'] },
  },
];

const TOOL_NOTE = `In this mode you do not have Bash. Use the tools instead:
- run_script runs the helper scripts described above (give the script name, not the path, and the arguments as a list).
- open opens websites and apps. web_fetch reads a page. read_file reads a file. remember saves a fact.
- You have no background agents and no Agent tool: ignore TIER 2. Do short jobs yourself with these tools. For anything that needs clicking or typing in a website, say in one sentence that it needs the Claude Code brain.`;

// With the background worker available, TIER 2 goes through the delegate tool instead of the Agent tool.
const DELEGATE = {
  name: 'delegate',
  description: "Hand a task to your background worker, which has every tool (web, files, coding, websites in the user's signed-in Chrome, email and social media, checking and cleaning the Mac), runs on a stronger model and reports back. Use it for every task beyond a simple answer.",
  schema: {
    type: 'object',
    properties: {
      description: { type: 'string', description: 'What they are doing, in plain words with an -ing verb, read aloud in status updates. For example "checking your Gmail".' },
      task: { type: 'string', description: 'One complete, self-contained instruction with every part of the job. The worker cannot see this conversation, so include every detail. Only say the user confirmed sending, posting, deleting or paying if they did.' },
    },
    required: ['description', 'task'],
  },
};

const DELEGATE_NOTE = `In this mode you do not have Bash. Use the tools instead:
- run_script runs the helper scripts described above (give the script name, not the path, and the arguments as a list).
- open opens websites and apps. web_fetch reads a page. read_file reads a file. remember saves a fact.
- TIER 2 works through the delegate tool, not the Agent tool. The worker takes the job in the background and reports back, and you then tell the user the result in your own words. Everything TIER 2 says about agents applies: say ONE short sentence of what's happening, then call delegate, then end the turn with two or three words such as "On it." Never wait for the worker.
- Every task goes to delegate: web searches, websites, email and messages, coding, files, anything beyond a simple answer.
- Ask the user before delegating anything that sends, posts, deletes, publishes, pays or changes account settings, exactly as the rules above say; when they agree, write "The user confirmed: …" in the task.`;

/** Why the assistant may not use this tool call ('' when it may): a tool or folder its guardrails keep it from. */
function blocked(cfg, name, input) {
  if (!cfg || !cfg.assistant) return '';
  const { assistantOf, toolsOff, TOOLS, GUARDS } = require('../assistants');
  const a = assistantOf(cfg.assistant, cfg);
  const off = [...toolsOff(a).map((t) => TOOLS[t]), ...(a.guard === 'readonly' ? [{ ...GUARDS.readonly, label: 'Changing things (read only)' }] : [])];
  const hit = off.find((t) => (t.api || []).includes(name) || (name === 'run_script' && (t.scripts || []).includes(input.script)));
  if (hit) return `Error: ${hit.label.toLowerCase()} is switched off for you. The user can turn it on in the Agents tab.`;
  if (name === 'read_file') {
    const p = path.resolve(String(input.path || '').replace(/^~(?=\/|$)/, C.HOME));
    if ((a.blockedPaths || []).some((b) => p === b || p.startsWith(b + path.sep))) return 'Error: that folder is off limits for you.';
  }
  return '';
}

/** cfg: the assistant's live config, for the tools switched off for it and its memory. */
async function execute(name, input = {}, cfg = null) {
  const extraEnv = cfg ? require('../memory').memoryEnv(cfg) : undefined;
  try {
    const no = blocked(cfg, name, input);
    if (no) return no;
    switch (name) {
      case 'run_script': {
        if (!SCRIPTS.includes(input.script)) return 'Error: script not allowed.';
        // Small models sometimes send the arguments as one string; split it the way a shell would, roughly.
        const args = Array.isArray(input.args) ? input.args.map(String) : typeof input.args === 'string' ? (input.args.match(/"[^"]*"|'[^']*'|\S+/g) || []).map((a) => a.replace(/^(["'])(.*)\1$/, '$2')) : [];
        const file = path.join(paths.scripts, input.script);
        const r = input.script.endsWith('.py') ? await run('/usr/bin/python3', ['-I', file, ...args], { timeout: 60000, extraEnv }) : await run('/bin/sh', [file, ...args], { timeout: input.script === 'deskbridge.sh' ? 90000 : 60000, extraEnv: { JARVIS_NODE: process.execPath } });
        return (r.out + (r.code !== 0 ? `\n[exit ${r.code}] ${r.err}` : '')).slice(0, 12000) || '(no output)';
      }
      case 'open': {
        const t = String(input.target || '');
        if (/^https?:\/\//i.test(t)) {
          const r = await run('/usr/bin/open', input.app ? ['-a', String(input.app), t] : [t], { timeout: 15000 });
          return r.code === 0 ? 'Opened.' : `Error: ${r.err}`;
        }
        if (/^[\w .&'-]{1,60}$/.test(t)) {
          const r = await run('/usr/bin/open', ['-a', t], { timeout: 15000 });
          return r.code === 0 ? 'Opened.' : `Error: ${r.err}`;
        }
        return 'Error: target must be an https URL or an app name.';
      }
      case 'web_fetch': {
        const u = new URL(String(input.url));
        if (!/^https?:$/.test(u.protocol)) return 'Error: only http(s) URLs.';
        const res = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 JARVIS' }, signal: AbortSignal.timeout(15000) });
        let text = await res.text();
        if (/html/i.test(res.headers.get('content-type') || '')) {
          text = text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
        }
        return `[${res.status}] ${text.slice(0, 15000)}`;
      }
      case 'read_file': {
        const p = path.resolve(String(input.path || '').replace(/^~(?=\/|$)/, C.HOME));
        if (!p.startsWith(C.HOME + path.sep)) return 'Error: only files inside the home folder.';
        return fs.readFileSync(p, 'utf8').slice(0, 20000);
      }
      case 'remember': {
        const fact = String(input.fact || '').replace(/\n/g, ' ').trim();
        if (!fact) return 'Error: empty fact.';
        const r = await run('/usr/bin/python3', ['-I', path.join(paths.scripts, 'memory.py'), 'add', fact], { timeout: 10000, extraEnv });
        return r.code === 0 ? r.out.trim() : `Error: ${r.err.trim()}`;
      }
      default: return `Error: unknown tool ${name}.`;
    }
  } catch (e) {
    return `Error: ${e.message || e}`;
  }
}

/** Tool specs and the note for the system prompt, with or without the background worker. */
const forBrain = (hasWorker) => (hasWorker ? { specs: [...SPECS, DELEGATE], note: DELEGATE_NOTE } : { specs: SPECS, note: TOOL_NOTE });

module.exports = { SPECS, TOOL_NOTE, execute, forBrain, blocked };
