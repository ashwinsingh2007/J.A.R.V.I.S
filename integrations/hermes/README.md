# JARVIS with Hermes Agent

Two directions:

**JARVIS uses Hermes.** Run the Hermes gateway with its API server on (in `~/.hermes/.env`:
`API_SERVER_ENABLED=true` and an `API_SERVER_KEY` of at least 16 characters, e.g. `openssl rand -hex 24`;
it needs the `aiohttp` package), then in JARVIS:

```sh
jarvis profile create hermes --harness hermes --access attach
jarvis agent herald --profile hermes
```

and in `~/.jarvis/reactor.json` give the key: `"harnesses": { "hermes": { "attach": "http://127.0.0.1:8642",
"apiKey": "<the same key>" } }` (or set `HERMES_API_KEY`). Put an assistant on `herald` in Agents › Thinks with.
Hermes's own model, skills, memory and chat channels come with it. Without a running gateway, JARVIS can
also start `hermes acp` itself (install with the `acp` extra: `pip install 'hermes-agent[acp]'`).

**Hermes uses JARVIS.** Add JARVIS's MCP server to `~/.hermes/config.yaml` (`jarvis harness mcp` prints the
exact paths):

```yaml
mcp_servers:
  jarvis:
    command: /path/to/node
    args: ["/path/to/jarvis/src/reactor/mcp/server.js"]
```

and copy `skills/jarvis` into your Hermes skills folder, so Hermes knows when to delegate, ask out loud
or notify through JARVIS.

Checked with hermes-agent 0.19.0 (ACP and the gateway API server).
