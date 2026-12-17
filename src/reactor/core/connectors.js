// One list of MCP servers ("connectors"), written into each harness in its own format.
// A connector is { name, command, args, env } (a local server over stdio) or { name, url, headers } (remote, HTTP).

const fs = require('fs');
const os = require('os');
const path = require('path');

const isRemote = (c) => !!c.url && !c.command;
const pairs = (o) => Object.entries(o || {}).map(([name, value]) => ({ name, value: String(value) }));

/** ACP session/new mcpServers. Remote servers are passed only when the agent says it supports HTTP MCP. */
function toAcp(list, agentCaps = {}) {
  const http = !!(agentCaps.mcpCapabilities && agentCaps.mcpCapabilities.http);
  const out = [], skipped = [];
  for (const c of list || []) {
    if (isRemote(c)) {
      if (http) out.push({ type: 'http', name: c.name, url: c.url, headers: pairs(c.headers) });
      else skipped.push(c.name);
    } else out.push({ name: c.name, command: c.command, args: c.args || [], env: pairs(c.env) });
  }
  return { mcpServers: out, skipped };
}

/** Claude Code's --mcp-config (and Amp's, which reads the same shape). */
function toClaude(list) {
  const mcpServers = {};
  for (const c of list || []) {
    mcpServers[c.name] = isRemote(c) ? { type: 'http', url: c.url, headers: c.headers || {} } : { command: c.command, args: c.args || [], env: c.env || {} };
  }
  return { mcpServers };
}

/** The Codex app-server's thread/start `config` overrides (mcp_servers in config.toml terms). */
function toCodex(list) {
  const mcp_servers = {};
  for (const c of list || []) {
    mcp_servers[c.name] = isRemote(c) ? { url: c.url, http_headers: c.headers || {} } : { command: c.command, args: c.args || [], env: c.env || {} };
  }
  return { mcp_servers };
}

/** Gemini CLI's settings.json mcpServers. */
function toGemini(list) {
  const mcpServers = {};
  for (const c of list || []) {
    mcpServers[c.name] = isRemote(c) ? { httpUrl: c.url, headers: c.headers || {} } : { command: c.command, args: c.args || [], env: c.env || {} };
  }
  return { mcpServers };
}

/**
 * A private folder for one session's generated settings, so nothing is written into the person's own config
 * files. Removed by cleanup(). Mode 700: connector env vars can hold tokens.
 */
function sessionDir(prefix = 'reactor') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  fs.chmodSync(dir, 0o700);
  return { dir, write: (name, data) => { const f = path.join(dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data, null, 2), { mode: 0o600 }); return f; }, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

module.exports = { toAcp, toClaude, toCodex, toGemini, sessionDir, isRemote };
