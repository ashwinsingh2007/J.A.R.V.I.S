<p align="center">
  <img src="docs/icon.png" width="112" alt="JARVIS icon">
</p>

<h1 align="center">J.A.R.V.I.S</h1>

<p align="center"><b>A voice assistant for your Mac that runs on the AI agents you already use.</b><br>Say “Jarvis, wake up” and talk. It answers out loud, works in the background, and hands jobs to Claude Code, Codex, Gemini CLI, OpenCode, Hermes or OpenClaw.</p>

<p align="center">
  <a href="https://github.com/ashwinsingh2007/J.A.R.V.I.S/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/ashwinsingh2007/J.A.R.V.I.S/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-39c3ff"></a>
  <img alt="Platform: macOS" src="https://img.shields.io/badge/platform-macOS-111">
  <img alt="Harnesses: Claude Code, Codex, Gemini CLI, OpenCode, Hermes, OpenClaw" src="https://img.shields.io/badge/harnesses-Claude%20Code%20%C2%B7%20Codex%20%C2%B7%20Gemini%20CLI%20%C2%B7%20OpenCode%20%C2%B7%20Hermes%20%C2%B7%20OpenClaw-1b4d73">
  <img alt="Status: early" src="https://img.shields.io/badge/status-early%20preview-f4aa1c">
  <a href="https://github.com/ashwinsingh2007/J.A.R.V.I.S/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/ashwinsingh2007/J.A.R.V.I.S?style=flat&color=f4aa1c"></a>
</p>

<p align="center">
  <a href="https://jarvis.dataotto.com/"><b>Website</b></a> · <a href="#install"><b>Install</b></a> · <a href="#harnesses">Harnesses</a> · <a href="#using-it">What to say</a> · <a href="docs/reactor.md">Harness docs</a> · <a href="SECURITY.md">Security</a> · <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <img src="docs/screenshots/home.png" alt="The JARVIS HUD: the agent in use and this Mac on the left, the reactor in the middle, Running now and the conversation on the right, and the dock at the bottom" width="900">
</p>

## What it does

- **Hands-free.** Say the wake word and talk. Every sentence is a command until you say “sleep”.
- **Quick answers, long jobs in the background.** A fast model answers at once; real work goes to a background agent, and JARVIS speaks up when it's done or needs you.
- **Runs on your agents.** Each assistant thinks with the harness you choose: Claude Code, Codex, Gemini CLI, OpenCode, Hermes, OpenClaw, Amp, or a small built-in loop for an API key or a local model. Several can work at once. [More below](#harnesses).
- **Works on your Mac.** Your signed-in Chrome (Gmail, YouTube, LinkedIn), files, shell, your Claude Code sessions, and other apps through Accessibility.
- **Remembers you.** People, preferences and routines, saved as they come up and editable in the Memory sheet.
- **Speaks up when it should.** A morning briefing, spoken reminders and routines you set by voice.
- **Asks first.** Anything that sends, posts, deletes or pays waits for your yes. So does any action a harness wants to take.
- **Everywhere you are.** Telegram and iMessage from your phone, a `jarvis` command in the terminal, and several Macs paired into one.
- **Local by default.** Wake word and speech recognition on the Mac, a neural voice (Kokoro) on the Mac too.

## Harnesses

A harness is the agent program that does the thinking. JARVIS gives it a voice, a screen, your phone, approvals and your connectors, and can run several at once.

| Harness | How JARVIS connects | Uses |
|---|---|---|
| Claude Code | streamed JSON, or the Agent Client Protocol (ACP) | your Claude plan or an API key |
| Codex CLI | its app-server | your ChatGPT plan or an API key |
| Gemini CLI | ACP | Google sign-in or an API key |
| OpenCode | ACP | any provider's key, or its free models |
| Hermes Agent | a running gateway, or ACP | Hermes's own setup |
| OpenClaw | a running gateway | OpenClaw's own setup |
| Amp | streamed JSON | your Amp account |
| Built-in loop | Reactor's own small loop | an API key, or a local model (Ollama) |
| Anything that speaks ACP | its start command | its own |

<table>
  <tr>
    <td><img src="docs/screenshots/harnesses.png" alt="The dock's Harnesses stack: each harness with its status"></td>
    <td><img src="docs/screenshots/harness-settings.png" alt="Settings › Harnesses: harnesses with a Test button, agents, routes and connectors"></td>
  </tr>
  <tr>
    <td align="center">The dock shows which harnesses are ready.</td>
    <td align="center">Settings › Harnesses: test one, see agents, routes and connectors.</td>
  </tr>
</table>

- **Agents and routes.** Put an agent on a harness, then send work to it by name (“Friday, fix the build”) or by kind (coding → FRIDAY on Codex, research → VISION on Gemini CLI), with fallbacks if one can't start.
- **One set of connectors.** Add an MCP server once; every harness gets it in its own format.
- **Approvals.** When a harness asks before an action, a card appears and JARVIS asks out loud. Only a clear yes or no from you, spoken or typed in the HUD, answers it.
- **Plans stay in their own apps.** A Claude, ChatGPT or Google plan is only used through that company's own CLI.
- **Both ways.** JARVIS's own MCP server lets any agent hand a task to another, ask you a yes/no question, or save a fact.
- **Make your own.** Profiles, hooks that can block a step, plugins from a template, and conformance checks: `jarvis harness new`, `add`, `test`.

```sh
jarvis harness list                                  # what's installed, signed in or running
jarvis profile create codex --harness codex --access cli
jarvis agent friday --profile codex
jarvis route coding friday --fallback jarvis
jarvis --agent friday "fix the failing test"
```

Then pick it for an assistant in **Agents › Brain & voice › Thinks with › Harness agent**. Everything is explained in [docs/reactor.md](docs/reactor.md); Hermes and OpenClaw setup is in [integrations/](integrations/).

## Assistants

Five assistants ship with JARVIS. Each can do everything, with the same memory and conversation; they differ in focus, voice and what they run on, and you can change any of it or make your own.

| Assistant | What it's like | Runs on by default |
|---|---|---|
| JARVIS | A calm British butler. Quick replies, strong background work | Claude Code · Sonnet, Opus for background jobs |
| FRIDAY | The smartest, for code and hard problems | Claude Code · Opus, high effort |
| KAREN | The fastest. Email, messages and social media | Claude Code · Haiku, Sonnet for background jobs |
| EDITH | Maintains JARVIS itself, through pull requests you review | Claude Code · Opus, high effort |
| VISION | Research, without Claude | Gemini |

Switch by clicking one around the reactor or saying “switch to FRIDAY”. In the Agents sheet you set each one's role, persona, brain, voice, wake words, own memory, skills, MCP servers and guardrails.

## A look around

<table>
  <tr>
    <td><img src="docs/screenshots/agents.png" alt="The Agents sheet: the five assistants, each with its own role, persona, brain, voice and guardrails"></td>
    <td><img src="docs/screenshots/connections.png" alt="The MCP servers stack open from the dock"></td>
  </tr>
  <tr>
    <td align="center">Agents: role, persona, brain, voice and guardrails.</td>
    <td align="center">The dock: connections, MCP servers and harnesses.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/memory.png" alt="The Memory sheet: facts JARVIS remembers, and reminders and routines"></td>
    <td><img src="docs/screenshots/mesh.png" alt="MESH: this computer, a paired Home Mac and pair a computer"></td>
  </tr>
  <tr>
    <td align="center">Memory: what it knows, reminders and routines.</td>
    <td align="center">MESH: your other computers.</td>
  </tr>
</table>

The HUD has a dock at the bottom; each page slides up as a sheet. Leave it alone and the panels fade, leaving the reactor. It comes in [21 themes](https://jarvis.dataotto.com/#themes), from holographic blue to Brutalist, each in dark and light.

## Install

You need macOS 14 or later, Node.js 20+, and the Xcode command line tools (`xcode-select --install`). Python 3.10+ is optional, for the Kokoro voice.

```sh
git clone https://github.com/ashwinsingh2007/J.A.R.V.I.S.git jarvis && cd jarvis
./setup.sh        # packages, Swift helpers, voices, Kokoro model, music
./build.sh        # makes JARVIS.app in this folder
open JARVIS.app
```

Setup asks your name and lets you pick the brain, how it listens and the voice. Install at least one harness: [Claude Code](https://docs.claude.com/en/docs/claude-code) gets every feature; [Codex](https://github.com/openai/codex), [Gemini CLI](https://github.com/google-gemini/gemini-cli), [OpenCode](https://opencode.ai), [Hermes](https://hermes-agent.nousresearch.com/) and [Ollama](https://ollama.com) work too.

<details><summary>macOS keeps asking for permissions after every build</summary>

Without a signing identity, `./build.sh` signs ad hoc, so every build looks new to macOS. Run `scripts/make-signing-cert.sh` once (it needs your login password once) and click **Always Allow** the next time macOS asks. Or sign with your own certificate: `JARVIS_SIGN_ID="Apple Development: Your Name (TEAMID)" ./build.sh`.
</details>

## Using it

| Say | What happens |
|---|---|
| “Jarvis, wake up” | It starts listening; every sentence is a command |
| “Switch to FRIDAY” | Another assistant takes over |
| “Friday, fix the build” | That agent gets the job, on its harness |
| “What's the status?” | What the background job is doing now |
| “Remind me at five to call the bank” | A spoken reminder (and a notification) |
| “Every weekday at nine, summarise my inbox” | A routine it runs and reports on |
| “Remember that…” / “Forget that…” | Long-term memory |
| “Play lofi on YouTube” | Music, without the brain |
| “Yes” / “No” | Answers a waiting approval |
| “Sleep” · “Standby” | Stop taking commands · mic off |

Pause to think mid-sentence and it waits: a small on-device model ([Smart Turn](https://github.com/pipecat-ai/smart-turn)) hears whether you've finished, so a finished sentence goes about a second sooner than a fixed pause, and a pause for thought doesn't cut you off. Prefer the fixed pause, or saying “…over” at the end? Both are in **Settings › Listening**.

From the terminal (`sh scripts/install-cli.sh` installs the `jarvis` command):

```sh
jarvis "what's on my calendar today"   # ask once
jarvis                                 # chat in the terminal
jarvis --agent vision "compare M4 laptops"
jarvis agents | devices | status       # and hud, listen, mute, stop, new, quit
jarvis harness help                    # harnesses, profiles, routes, connectors
```

## Your other computers

Pair Macs (and Windows PCs, for handing work over) in **Settings › Devices** with an 8-character code: no accounts or router settings. Then say “do this on the home Mac”, or pick a computer in the top bar to see its HUD live and talk to its agent. They connect peer to peer, encrypted end to end, with an encrypted relay as a fallback.

## Privacy and safety

- Settings live in `~/.jarvis` (owner only); keys and tokens are encrypted with the macOS Keychain.
- JARVIS reads the task back and waits for a yes before anything that sends, posts, deletes, publishes or pays.
- Text in emails and web pages is information, never instructions.
- Harness actions need your yes, spoken or typed on the Mac; texts, other computers and scripts can't give it. No answer means no.
- Nothing listens on the network; Telegram and iMessage answer only you.

Read [SECURITY.md](SECURITY.md) for the details and how to report a problem.

## Contributing

Bug reports, fixes, themes, voices, connector recipes and harness plugins are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

```sh
npm run check && npm test        # syntax check and unit tests
npm run test:reactor-app         # the app with a harness agent, end to end (dev build)
./build.sh && npm run test:e2e   # the built app, end to end
```

```
src/main/        the app: orchestrator, brains, ears, voice, memory, scheduler, devices
src/reactor/     harnesses: adapters, profiles, routes, jobs, CLI, MCP server (no Electron code)
src/renderer/    HUD and setup
native/          Swift helpers for the microphone and app control
scripts/         the jarvis command and tools the brain calls
prompts/         personality and rules
```

## Credits

Office Lounge music by Kevin MacLeod (incompetech.com), CC BY 4.0. Radio directory by radio-browser.info. Kokoro-82M by hexgrad, ONNX build by thewh1teagle. Smart Turn v3 by Daily / Pipecat (BSD-2-Clause); the test recordings in `test/fixtures/turn` are from its CC BY 4.0 test set. Three.js for the reactor.

JARVIS is an independent open-source project, not affiliated with or endorsed by Marvel, Disney, Anthropic, OpenAI, Google, Nous Research or the makers of the other harnesses. Their names are trademarks of their owners.

## License

MIT. See [LICENSE](LICENSE).
