# Reactor: JARVIS's harness layer

Reactor lets JARVIS think with other agent programs ("harnesses") as well as its own, run several of them at
once, and lets any of them call back into JARVIS. It lives in `src/reactor/` with no Electron code, so it can
move to its own repo later.

| Harness | How Reactor drives it | Reached by |
| --- | --- | --- |
| Claude Code | `claude -p` with streamed JSON (or Zed's ACP wrapper) | your plan or an API key |
| Codex CLI | `codex app-server` (JSON-RPC), or Zed's ACP wrapper | your ChatGPT plan or an API key |
| Gemini CLI | ACP (`gemini --experimental-acp`) | Google sign-in or an API key |
| OpenCode | ACP (`opencode acp`) | any provider key, or its free models |
| Hermes Agent | a running gateway's OpenAI-compatible API (`API_SERVER_ENABLED=true`, a key of 16+ characters), or `hermes acp` | Hermes's own setup |
| OpenClaw | a running gateway's WebSocket protocol | OpenClaw's own setup |
| Amp | `amp -x --stream-json` | your Amp account |
| Built-in loop | Reactor's own small tool loop | an API key, or a local model |
| Anything that speaks ACP | its start command, nothing else | its own |

## The pieces

- **Harness**: an engine, from the table above.
- **Profile**: a harness plus settings: access (`cli`, `api-key`, `local`, `attach`), mode (`native`, `hybrid`,
  `reactor`), model, system prompt, allowed tools, connectors, hooks.
- **Agent**: a persona that runs on one profile, with fallback profiles. Many agents can share a profile.
- **Route**: a kind of work (coding, research, email…) → an agent, with fallback agents.
- **Connector**: an MCP server, set up once and written into every harness in its own format.

Everything is in `~/.jarvis/reactor.json`. An example:

```json
{
  "harnesses": { "hermes": { "attach": "http://127.0.0.1:8642" } },
  "profiles": {
    "claude-plan":   { "harness": "claude-code", "access": "cli", "mode": "native", "model": "sonnet" },
    "careful-coder": { "harness": "claude-code", "access": "cli", "mode": "hybrid", "tools": ["Read", "Edit"],
                       "hooks": { "beforeTool": "~/.jarvis/hooks/no-push.sh" } },
    "codex":         { "harness": "codex", "access": "cli" },
    "gemini-key":    { "harness": "builtin", "access": "api-key", "provider": "gemini", "model": "gemini-flash-latest" },
    "hermes":        { "harness": "hermes", "access": "attach" }
  },
  "agents": {
    "jarvis": { "profile": "claude-plan" },
    "friday": { "profile": "codex", "fallback": ["careful-coder"] },
    "vision": { "profile": "gemini-key" },
    "herald": { "profile": "hermes" }
  },
  "routes": [ { "work": "coding", "agent": "friday", "fallback": ["jarvis"] } ],
  "connectors": [ { "name": "files", "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "/Users/me/Documents"] } ],
  "maxParallelJobs": 3
}
```

**Plans stay in their own apps.** A Claude, ChatGPT or Google plan is only used through that provider's own
CLI. Reactor refuses a profile that puts a plan sign-in on its own loop and suggests **hybrid** mode instead:
the CLI's loop runs, but with its built-in tools off (or limited to `tools`), Reactor's connectors and
Reactor's persona. Claude Code supports hybrid today.

## In JARVIS

- **Agents › Brain & voice › Thinks with › Harness agent** puts an assistant on a Reactor agent.
- **Settings › Harnesses** shows every harness (installed, signed in, running), the agents, routes and
  connectors, and a **Test** button that runs the conformance checks.
- When a harness asks before an action, a card appears above Running now and JARVIS asks out loud. A short
  "yes" or "no", spoken or typed in the HUD, or a click, answers it. "Okay, what's the weather?" is a new
  request, not a yes, and answers from Telegram, iMessage, another computer or a script never count.
  Questions from several jobs wait in line. **Nothing is approved without an answer**: a timeout or a cancel
  is a no, and a profile's `beforeTool` hook runs before the person is asked.
- The persona (JARVIS's way of talking and its rules) reaches every harness: as a system prompt where the
  harness takes one, otherwise ahead of the first message of the session.

## From the terminal

```sh
jarvis harness list                       # every harness and its state
jarvis harness test codex                 # conformance checks against one harness
jarvis profile create careful --harness claude-code --access cli --mode hybrid --tools Read,Edit
jarvis agent friday --profile careful --fallback claude-plan
jarvis route coding friday --fallback jarvis
jarvis connectors add files npx -y @modelcontextprotocol/server-filesystem ~/Documents
jarvis --agent friday "fix the failing test"
jarvis harness mcp                        # how to give any agent JARVIS's own tools
```

## JARVIS's tools for any agent (MCP)

`src/reactor/mcp/server.js` is an MCP server any harness can add (`jarvis harness mcp` prints the line for
each). It gives an agent:

- `delegate`: hand a task to another agent, by name or kind of work, and get its result
- `jobs`: what every agent is doing
- `ask_person`: a yes/no question, shown and spoken by JARVIS; no answer within 5 minutes is a no
- `notify`: tell the user something now
- `remember`: save a fact to the shared memory

It talks to the running JARVIS over `~/.jarvis/jarvis.sock` (owner only). Without JARVIS, `delegate` runs
on a local Reactor.

## Build or customise a harness

From no code to a whole harness:

1. **Profile**: settings only (above).
2. **Hooks**: `beforeTurn` (rewrite or block a prompt), `beforeTool` (block a tool: print
   `{"allow": false, "reason": "…"}` or exit 2), `afterTurn`, `onEvent`. A shell command gets the context as
   JSON on stdin; a `.js` file exports a function. Before-hooks **fail closed**: a crash or a timeout blocks.
3. **Tools**: an MCP server in any language, added as a connector.
4. **Adapter**: an ACP harness needs only `"harnesses": { "mine": { "acp": ["mine", "--acp"] } }`. Anything
   else is a plugin: `jarvis harness new ./my-harness` makes a folder with `harness.json` and `index.js`,
   `jarvis harness add ./my-harness` installs it (it shows what the plugin may touch and asks first), and
   `jarvis harness test my-harness` checks it.
5. **Custom loop**: build it from the toolkit a plugin receives (`kit`): `BaseSession`, `ev`, `chat` (model
   APIs), `McpClient`, `runTurn` (the tool loop with approvals), `createAcpAdapter`, `readSse`.

Every adapter speaks the same events (`src/reactor/core/events.js`): `session.started`, `text.delta`,
`text.done`, `thought.delta`, `tool.started`, `tool.finished`, `approval.requested`, `approval.answered`,
`job.started`, `job.progress`, `job.finished`, `usage`, `error`, and exactly one `turn.done`, last.

## What was checked, and how (December 2026)

| Harness | Checked against | Result |
| --- | --- | --- |
| Claude Code 2.1.349 | the real CLI, signed in | conformance 5/5, hybrid mode, `delegate` through Reactor's MCP server |
| Claude Code via claude-agent-acp 0.23.1 | the real wrapper | a full prompt over ACP |
| OpenCode 1.19.6 | the real CLI, free model, no key | conformance 5/5 |
| Hermes Agent 0.19.0 | the real `hermes acp`, and a real `hermes gateway run` API server, both pointed at a fake model | a full prompt over ACP; attach mode conformance 5/5 |
| Gemini CLI 0.28.2 | the real CLI | ACP handshake; then "needs sign-in" (not signed in here) |
| Codex CLI 0.178.0 | the real app-server; its generated JSON schema | handshake and a thread; turns against a fake built from the schema |
| codex-acp 0.16.0 | the real wrapper | ACP handshake; then "needs sign-in" |
| OpenClaw 2026.12.14 | its docs and protocol schemas | a fake gateway built from them |
| Amp | its CLI help | written, not yet run against a signed-in Amp |

Every adapter also passes the conformance checks against a fake (`src/reactor/testing/fakes/`), in
`test/unit/reactor.test.mjs`. `npm run test:reactor-app` drives the app itself with an assistant on a
harness agent (throwaway state, fake microphone, muted).

## Hermes and OpenClaw

`integrations/hermes` and `integrations/openclaw` explain both directions (JARVIS using them, and them using
JARVIS through its MCP server), and include a `jarvis` skill for Hermes.
