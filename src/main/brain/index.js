// The brain is Claude Code: one long-lived `claude -p` process (claude-code.js), with its background
// worker as a subagent. This finds Claude Code on the Mac and says whether it is ready to use.
const { findClaude, run } = require('../util');
const ClaudeCodeBrain = require('./claude-code');

/** Claude Code on this Mac: where it is, its version, and whether it is signed in. */
async function detect() {
  const out = { claude: { path: null, version: '', loggedIn: false } };
  const claude = findClaude();
  if (claude) {
    out.claude.path = claude;
    out.claude.version = (await run(claude, ['--version'], { timeout: 15000 })).out.trim();
    const auth = (await run(claude, ['auth', 'status'], { timeout: 15000 })).out;
    out.claude.loggedIn = /"loggedIn":\s*true/.test(auth);
  }
  return out;
}

/** What Claude Code still needs on this Mac, or '' when it can run. */
function unavailable(found) {
  const c = (found && found.claude) || {};
  return !c.path ? 'Claude Code, which is not installed' : !c.loggedIn ? 'Claude Code, which needs you to sign in' : '';
}

/** opts.fresh: another assistant took over, so start a new session from the shared conversation. */
function create(cfg, found, opts = {}) {
  return new ClaudeCodeBrain(cfg, found.claude.path, opts);
}

/**
 * One reply from an assistant that may not be the one in use, for "Try it" in the Agents tab: its own
 * model and prompt, no tools and nothing saved, so the conversation and memory are untouched.
 */
async function tryAgent(cfg, found, text) {
  const { systemPrompt } = require('./common');
  const why = unavailable(found);
  if (why) throw new Error(`It needs ${why}.`);
  const system = systemPrompt(cfg, 'This is a test from the Agents tab: the user is trying you out. Answer as you normally would, but you have no tools here, so say what you would do instead of doing it.');
  return ClaudeCodeBrain.prototype.complete.call({ claudePath: found.claude.path, cfg }, system, text);
}

module.exports = { detect, create, unavailable, tryAgent };
