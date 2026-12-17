// Who gets a request: the agent named in it, then a route for its kind of work, then the default agent.
//   "Friday, fix the build"        -> friday (by name), text "fix the build"
//   { work: 'research' }           -> the research route's agent
//   "compare M4 laptops"           -> a route whose keywords match ("compare" -> research), else the default

const KEYWORDS = {
  coding: ['code', 'bug', 'fix the', 'test', 'build', 'repo', 'refactor', 'function', 'compile', 'deploy', 'pull request', 'commit', 'branch'],
  research: ['research', 'compare', 'find out', 'look up', 'look into', 'what is the best', 'summarise the news', 'summarize the news', 'sources'],
  email: ['email', 'inbox', 'reply to', 'gmail', 'mail', 'draft a message', 'follow up with'],
  writing: ['write a', 'draft', 'rewrite', 'proofread', 'blog post'],
};

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The default agent: config.defaultAgent, else "jarvis", else the first agent. */
function defaultAgent(cfg) {
  const names = Object.keys(cfg.agents || {});
  if (cfg.defaultAgent && cfg.agents[cfg.defaultAgent]) return cfg.defaultAgent;
  return names.includes('jarvis') ? 'jarvis' : names[0] || null;
}

/** "Friday, do x" / "friday: do x" -> { agent: 'friday', text: 'do x' } when friday is an agent. */
function namedIn(cfg, text) {
  const m = /^\s*(?:hey\s+|ok\s+)?([a-z][a-z0-9-]*)\s*[,:]\s*(.+)$/is.exec(text || '');
  if (!m) return null;
  const name = m[1].toLowerCase();
  return cfg.agents && cfg.agents[name] ? { agent: name, text: m[2].trim() } : null;
}

/** The kind of work a sentence sounds like, from the routes' own keywords first, then the defaults. */
function classify(cfg, text) {
  const t = ` ${String(text || '').toLowerCase()} `;
  const has = (k) => new RegExp(`(^|[^a-z])${escape(k.toLowerCase())}([^a-z]|$)`).test(t);
  for (const r of cfg.routes || []) if ((r.match || []).some(has)) return r.work;
  for (const r of cfg.routes || []) if ((KEYWORDS[r.work] || []).some(has)) return r.work;
  return null;
}

/**
 * @param {object} cfg   the Reactor config
 * @param {{ agent?, work?, text }} req
 * @returns {{ agent, text, work, reason, fallback: string[] } | null}
 */
function route(cfg, req) {
  const text = req.text || '';
  if (req.agent) {
    if (!cfg.agents[req.agent]) return null;
    return { agent: req.agent, text, work: req.work || null, reason: 'asked for by name', fallback: [] };
  }
  const named = namedIn(cfg, text);
  if (named) return { ...named, work: null, reason: `addressed as ${named.agent}`, fallback: [] };
  const work = req.work || classify(cfg, text);
  if (work) {
    const r = (cfg.routes || []).find((x) => x.work === work && cfg.agents[x.agent]);
    if (r) return { agent: r.agent, text, work, reason: `${work} goes to ${r.agent}`, fallback: (r.fallback || []).filter((a) => cfg.agents[a]) };
  }
  const d = defaultAgent(cfg);
  return d ? { agent: d, text, work: work || null, reason: 'the default agent', fallback: [] } : null;
}

module.exports = { route, classify, namedIn, defaultAgent, KEYWORDS };
