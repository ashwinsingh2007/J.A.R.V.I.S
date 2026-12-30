<p align="center">
  <img src="docs/icon.png" width="104" alt="Jarvis icon">
</p>

<h1 align="center">Jarvis</h1>

<p align="center"><b>A voice assistant for your computer that runs on the AI agents you already use.</b><br>
Talk to it in a Chrome window. It answers out loud in about a second, and hands real work to Claude Code, Codex, Gemini CLI and your other coding agents.</p>

<p align="center">
  <a href="https://github.com/ashwinsingh2007/J.A.R.V.I.S/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/ashwinsingh2007/J.A.R.V.I.S/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-d97757"></a>
  <img alt="Runs in Chrome" src="https://img.shields.io/badge/runs%20in-Chrome-141413">
  <img alt="Status: early" src="https://img.shields.io/badge/status-early%20preview-b07a2a">
</p>

<p align="center">
  <a href="https://jarvis.dataotto.com/"><b>Website</b></a> · <a href="#install"><b>Install</b></a> · <a href="#voice-engines">Voice engines</a> · <a href="#providers">Providers</a> · <a href="#deskbridge-optional">DeskBridge</a> · <a href="SECURITY.md">Security</a> · <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <img src="docs/screenshots/talk.png" alt="Talk to Jarvis: the orb, the conversation, and the right panel with the speech brain, what needs you and your sessions" width="900">
</p>

## What it is

Jarvis is a small Node server on your computer and a web app that opens in Chrome (or installs as its own app from Chrome). You talk; a fast **speech brain** answers out loud at once, and anything that takes real work goes to a **harness agent** in the background: Claude Code, Codex, Gemini CLI, OpenCode, Hermes Agent or OpenClaw. Jarvis tells you when it's done, or when it needs you.

- **Talk naturally.** Say "Jarvis" before or after what you want, or turn on Live and just talk. Interrupt it any time; it stops and listens.
- **Quick answers, long jobs in the background.** The speech brain answers in about a second. Real work runs on a harness agent while you keep talking.
- **Your sessions, by voice.** "What is the web-app session doing?" "Ask Codex to fix the footer." Jarvis can start, check and message your coding sessions.
- **Choose every part.** How it listens, how it sounds, which model talks and which agents work: free built-in options, local models, or the cloud providers you already pay for.
- **Asks only when it matters.** Ordinary requests just happen. Anything on your guardrail list (sending, posting, deleting, paying…) waits for your yes.
- **See what really ran.** A live log shows every step of every turn: who heard you, which model answered, which voice spoke, how long each took, and any fallback.

## Voice engines

The voice engine runs listening, turn-taking and speaking. Pick one in **Settings › Voice**; switching restarts Jarvis for a moment and keeps your settings.

| Engine | How it works | Good for |
|---|---|---|
| **Custom** (default) | Jarvis's own pipeline in the Chrome window: voice activity detection, the wake word, barge-in, and the listening and voice you choose. | Starting fast, with nothing extra to run. |
| **LiveKit Agents** | A local LiveKit server and agent on your computer run the conversation: turn detection, barge-in and interruptions. They use the same listening, brain and voice you chose, through Jarvis. | Smoother turn-taking in long conversations. |
| Pipecat | Coming soon. | |

`./setup.sh` installs everything LiveKit needs: a local `livekit-server`, LiveKit Agents, and Speaches for local Whisper and Kokoro. No LiveKit Cloud account or keys. Jarvis starts and stops it all itself when LiveKit is the engine.

## Ready-made voice or your own setup

The first run walks you through setup, and you can change everything later in Settings.

- **Ready-made voice:** one speech-to-speech service hears, thinks and speaks in one go: Gemini Live, OpenAI Realtime, ElevenLabs Conversational or Hume EVI. Add a key and you're done.
- **Own setup:** you pick each part: the voice engine, how Jarvis listens, the speech brain and the voice. Chrome's built-in options are free and need no key.

<p align="center"><img src="docs/screenshots/voice.png" alt="Settings › Voice: Ready-made voice or Own setup, the voice engine (Custom, LiveKit Agents, Pipecat coming soon) and Jarvis's voice" width="900"></p>

## Providers

| | Options |
|---|---|
| **Listening** (speech to text) | Chrome's built-in recognition (free) · Groq Whisper · ElevenLabs Scribe · Deepgram · AssemblyAI · OpenAI Whisper · Google Cloud Speech · local Whisper |
| **Voice** (text to speech) | Chrome's built-in voices (free) · ElevenLabs · OpenAI · Fish Audio · Cartesia · Deepgram Aura · Google Cloud TTS · Azure Speech · Edge voices · Kokoro (local) |
| **Speech brain** (the fast talker) | Claude Code · Gemini Nano (in Chrome) · Gemini Flash · Gemini CLI · Groq · OpenRouter · Anthropic API · OpenAI API · any OpenAI-compatible server · Ollama |
| **Harness agents** (the workers) | Claude Code · Codex · Gemini CLI · OpenCode · Hermes Agent · OpenClaw · Jarvis's own agent · DeskBridge |
| **Ready-made voice** | Gemini Live · OpenAI Realtime · ElevenLabs Conversational · Hume EVI |

Every listening and voice choice works with both engines. Under LiveKit, cloud listening and the ElevenLabs, OpenAI and Fish voices run inside the LiveKit pipeline, Chrome's voice speaks from the window, and any other voice falls back to Kokoro. The live log says which one actually ran.

## A look around

<table>
  <tr>
    <td><img src="docs/screenshots/home.png" alt="Home: a greeting, what's running now, recent results and quick actions"></td>
    <td><img src="docs/screenshots/sessions.png" alt="Sessions: sessions Jarvis started, and the coding sessions already running on this computer"></td>
  </tr>
  <tr>
    <td align="center">Home: what's running, recent results, quick actions.</td>
    <td align="center">Sessions: Jarvis's own sessions and the ones already open.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/hud-dark.png" alt="The Jarvis theme in dark mode with the Jarvis core HUD and its readouts"></td>
    <td><img src="docs/screenshots/talk-dark.png" alt="Talk in the Jarvis theme, dark, with the fluid orb and the conversation"></td>
  </tr>
  <tr>
    <td align="center">The HUD: five orb styles, with readouts you can click.</td>
    <td align="center">More than 20 themes, each in light and dark.</td>
  </tr>
</table>

## DeskBridge (optional)

Without DeskBridge, Jarvis talks to one agent at a time, directly (for example Claude Code). With [DeskBridge](https://www.npmjs.com/package/deskbridge-cli), Jarvis reaches all your sessions and agents at once: Claude Code, Codex and Gemini CLI, with their approvals and results in one place. Jarvis can install, start and pair it for you from **Settings › DeskBridge**. Everything stays on your computer: Jarvis talks to DeskBridge on 127.0.0.1, only in the folders you share.

<p align="center"><img src="docs/screenshots/deskbridge.png" alt="Settings › DeskBridge: without and with DeskBridge, how Jarvis connects, and how to open Claude Code through it" width="900"></p>

## Confirmations: only for what's on your list

Jarvis doesn't ask before every step. Ordinary requests (look something up, set a reminder, check a session) just happen. Anything that matches your guardrails waits for a clear yes; by default that is sending messages or email, posting, deleting, publishing, paying and changing accounts. In **Settings › Permissions** you choose *only risky actions* (the default), *always ask* or *never ask*, and edit the guardrail list. Typed and spoken requests are told apart.

## The live log

**Settings › System › Live log** shows every step of every turn as it happens, like a terminal:
- speech-to-text start and result: provider, time and transcript;
- brain start, first token and end;
- voice start, first audio, and the characters sent (to match your provider's credits);
- fallbacks in amber, and errors in red with the full message.

Each turn is also saved as one line in `~/.jarvis/turns.jsonl`. Keys are never written.

<p align="center"><img src="docs/screenshots/live-log.png" alt="Settings › System › Live log: two turns step by step, with a voice fallback in amber" width="900"></p>

## Install

You need **Google Chrome**, **Node.js 20+** and **Python 3.10+**. Jarvis is developed and tested on macOS, where you also need the Xcode command line tools (`xcode-select --install`). Windows support is early and untested.

```sh
git clone https://github.com/ashwinsingh2007/J.A.R.V.I.S.git jarvis && cd jarvis
./setup.sh        # Node packages, voices, the local voice stack (LiveKit, Whisper, Kokoro), music
npm start         # starts Jarvis and opens it in a Chrome window
```

The first run asks your name, then walks you through the voice, the brain, the agents, DeskBridge, permissions and the theme. Install at least one harness agent: [Claude Code](https://docs.claude.com/en/docs/claude-code) gets every feature; [Codex](https://github.com/openai/codex), [Gemini CLI](https://github.com/google-gemini/gemini-cli), [OpenCode](https://opencode.ai), Hermes Agent and OpenClaw work too. Once Jarvis is open, Chrome's install button makes it its own app.

## What to say

| Say | What happens |
|---|---|
| "Jarvis, what's running?" | What your agents and sessions are doing |
| "Ask Codex to fix the footer" | A job for that agent; Jarvis tells you when it's done |
| "What is the web-app session doing?" | The latest from that session |
| "Remind me at five to call the bank" | A spoken reminder |
| "Play some jazz" | Music, without the brain |
| "Yes" / "No" | Answers a waiting confirmation |

## Music

**Music** has radio (calm built-in stations, popular stations near you and around the world, and any station you ask for by voice) and your own YouTube playlist. Paste a link to add a song, or say "Jarvis, play my song". YouTube plays through the official IFrame Player API; nothing is downloaded. The player shows on the Music page; on other pages it stays loaded but hidden, so the music keeps playing. Note: YouTube's embed terms ask for a visible player of at least 200×200, so hiding it on other pages goes against those terms. This was a deliberate choice.

## Privacy and safety

- Settings live in `~/.jarvis` (owner only). Keys are encrypted with a key the OS keeps (the macOS Keychain), and the window only ever sees their last four characters.
- The server listens on 127.0.0.1 only, and the window needs a per-install token.
- Text in emails, web pages and files is information, never instructions.
- Anything on your guardrail list waits for your yes.

Read [SECURITY.md](SECURITY.md) for details and how to report a problem.

## Contributing

Bug reports, fixes, voices, providers and themes are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

```sh
npm run check && npm test        # syntax check and unit tests
```

```
src/core/        the server: orchestrator, brains, voice engines, speech providers, turn log, DeskBridge
src/core/voice/  the LiveKit engine: livekit-server, the agent and Speaches
src/reactor/     harness agents: adapters, profiles, routes and jobs
web/             the web app: talk, home, sessions, settings, themes and HUDs
voice/           the LiveKit agent (Python)
prompts/         personality and rules
```

## Credits

Office Lounge music by Kevin MacLeod (incompetech.com), CC BY 4.0. Kokoro-82M by hexgrad. Speaches (MIT); LiveKit and LiveKit Agents (Apache 2.0). Provider logos from Simple Icons (CC0); see [THIRD_PARTY_LOGOS.md](THIRD_PARTY_LOGOS.md).

Jarvis is an independent open-source project, not affiliated with or endorsed by Marvel, Disney, Anthropic, OpenAI, Google, LiveKit or the makers of the other tools it works with. Their names are trademarks of their owners.

## License

MIT. See [LICENSE](LICENSE).
