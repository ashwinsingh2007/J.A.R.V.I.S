# JARVIS with OpenClaw

**JARVIS uses OpenClaw.** With the OpenClaw gateway running (default `ws://127.0.0.1:18789`):

```sh
jarvis profile create claw --harness openclaw --access attach
jarvis agent claw --profile claw
```

and give the gateway token in `~/.jarvis/reactor.json` (`"harnesses": { "openclaw": { "token": "…" } }`) or
`OPENCLAW_GATEWAY_TOKEN`. JARVIS connects as an operator client, sends each request with the `agent` RPC,
streams the run's events, and stops a run with `sessions.abort`. OpenClaw's model, channels, skills and
approvals stay in charge.

**OpenClaw uses JARVIS.** Add JARVIS's MCP server (`jarvis harness mcp` prints the command and path) to
OpenClaw's MCP servers, and the `jarvis` skill from `../hermes/skills/jarvis` to its skills. OpenClaw's
agents can then delegate to the user's other agents and ask them questions out loud through JARVIS.

Written against openclaw 2026.12.14's gateway protocol (version 4); tested against a fake gateway built from
its schemas, not yet against a live gateway.
