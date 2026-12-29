# JARVIS voice (LiveKit Agents)

JARVIS's voice runs as a standard [LiveKit Agents](https://docs.livekit.io/agents/) pipeline on your own computer:

microphone → Silero VAD → speech to text (Speaches, faster-whisper) → LiveKit's on-device turn detector → JARVIS → text to speech (Speaches, Kokoro) → speaker. Talking over JARVIS interrupts it.

It is the default voice (`voiceEngine: "livekit"`). Until `./setup.sh` has installed it, JARVIS uses the classic voice (the Swift ears and its own speaker).

| Piece | What | Where |
| --- | --- | --- |
| `livekit-server` | Media server, `127.0.0.1` only, fresh keys each start | `resources/livekit-server` (`setup.sh`) |
| `agent.py` | The LiveKit agent | this folder (`voice/.venv`) |
| [Speaches](https://speaches.ai) | OpenAI-compatible speech to text (Whisper) and Kokoro voice, on `127.0.0.1:8611` | `voice/speaches`, at the commit in `speaches.sha` |
| The room's other side | JARVIS's hidden audio window (`livekit-client`): sends the mic with the browser's echo cancellation, plays the agent's voice | `src/renderer/audio/voice.js` |

## Inside JARVIS

JARVIS (`src/core/voice/stack.js`) starts the three processes, sends the agent to the room and stops them all when it quits. The agent sends each finished turn to JARVIS, and JARVIS decides what it means exactly as before: asleep or awake, "stop", music, a question for the brain. JARVIS sends back what to say, sentence by sentence, and also speaks on its own (a job that finished, a reminder). They talk over a local HTTP channel with a fresh token:

- `POST /voice/event`: `turn`, `heard` (a stretch of speech), `user` and `agent` (state), `said` (an utterance finished, or was talked over), `ready`
- `GET /voice/events` (server-sent events): `say` (`id`, `text`, `end`), `stop`, `awake`, `voice`

Asleep, nothing the user says interrupts JARVIS. Awake, talking over it for half a second stops it, and what was said becomes the next turn.

## On its own

Without `JARVIS_CONTROL_URL` the agent is an ordinary LiveKit voice agent whose LLM is any OpenAI-compatible `/v1/chat/completions`:

```sh
uv run claude_brain.py 8765        # answers with Claude Code (read-only tools)
uv run agent.py console            # talk to it in this terminal
uv run test_pipeline.py clip1.wav ... --pause pause.wav --barge barge.wav
```

`test_pipeline.py` starts a local LiveKit server, a stub brain and the agent, joins as the user, plays 16 kHz WAV clips in real time, and checks the time to JARVIS's first sound, that a pause for thought reaches the brain as one turn, and that talking over JARVIS stops it. All of these expect Speaches on `JARVIS_SPEECH_URL` (default `http://127.0.0.1:8000/v1`).

To try the whole app without speaking, `JARVIS_TEST_MIC_FILE=clip.wav npm start` uses a WAV file as the microphone.

## Settings that matter (in `agent.py`)

- Whisper `tiny.en`: 0.4 s a sentence on CPU (`base.en` 0.6 s, `small.en` 1.7 s).
- Endpointing `min_delay` 0.8 s so the transcript arrives before the turn is committed; `max_delay` 3 s for pauses for thought (also how long a turn the detector wrongly thinks unfinished waits).
- Interruptions by VAD after 0.5 s of speech; `aec_warmup_duration` 1 s (LiveKit's default ignores the user for the first 3 s of a reply).
- Preemptive generation off: the brain can act, so it never starts before the user has finished.
- Each sentence from JARVIS goes to Kokoro as soon as it arrives, the next one while the last plays; a long first sentence is split at its first comma, so the voice starts sooner.
