// "Gemini se karo", "Codex ko de do", "use OpenCode for this", "ask Hermes to…": a task named for one of
// the background brains goes to that brain's agent in Reactor, whatever the default is.
const NAMES = {
  'claude-code': ['claude code', 'claude', 'क्लॉड'],
  gemini: ['gemini cli', 'gemini', 'जेमिनी'],
  codex: ['codex', 'कोडेक्स'],
  opencode: ['open code', 'opencode'],
  hermes: ['hermes agent', 'hermes'],
  openclaw: ['open claw', 'openclaw'],
};
const LABEL = { 'claude-code': 'Claude Code', gemini: 'Gemini CLI', codex: 'Codex', opencode: 'OpenCode', hermes: 'Hermes Agent', openclaw: 'OpenClaw' };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ALL = Object.entries(NAMES).flatMap(([id, ns]) => ns.map((n) => [id, n])).sort((a, b) => b[1].length - a[1].length);
const NAME_RE = ALL.map(([, n]) => esc(n)).join('|');
// "<name> se/ko/pe/par/via/with/using …" (Hindi or English after), or "use/ask/with/via/using/through <name>".
const AFTER = new RegExp(`(?:^|[^\\p{L}])(${NAME_RE})\\s+(?:se|से|ko|को|pe|पे|par|पर|via|with|using|ke\\s+through|ke\\s+zariye|के\\s+ज़रिए)(?=[^\\p{L}]|$)`, 'iu');
const BEFORE = new RegExp(`(?:^|[^\\p{L}])(?:use|ask|with|via|using|through|tell)\\s+(${NAME_RE})(?=[^\\p{L}]|$)`, 'iu');

/** { brain, label, text } when the sentence names a brain to do it; else null. */
function parse(text) {
  const t = String(text || '');
  const m = AFTER.exec(t) || BEFORE.exec(t);
  if (!m) return null;
  const said = m[1].toLowerCase();
  const hit = ALL.find(([, n]) => n === said);
  if (!hit) return null;
  return { brain: hit[0], label: LABEL[hit[0]], text: t.trim() };
}

/** The Reactor agent that runs on this brain's harness (its profile's harness), or null. */
function agentFor(brain, rcfg) {
  const agents = (rcfg && rcfg.agents) || {}, profiles = (rcfg && rcfg.profiles) || {};
  const harnessOf = (a) => { const p = profiles[a.profile] || {}; return String(p.harness || a.harness || '').toLowerCase(); };
  const want = brain === 'claude-code' ? /claude/ : new RegExp(brain.replace('-', '.?'));
  const hit = Object.entries(agents).find(([, a]) => want.test(harnessOf(a || {})));
  return hit ? hit[0] : null;
}

module.exports = { parse, agentFor, LABEL };
