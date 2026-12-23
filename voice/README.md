# JARVIS voice (LiveKit Agents)

JARVIS's voice runs as a standard [LiveKit Agents](https://docs.livekit.io/agents/) pipeline on your own computer:

microphone → Silero VAD → speech to text (Speaches, faster-whisper) → LiveKit's on-device turn detector → the JARVIS brain (an OpenAI-compatible endpoint) → text to speech (Speaches, Kokoro) → speaker. Talking over JARVIS interrupts it.

| Piece | What | Where |
| --- | --- | --- |
| `livekit-server` | Media server, `127.0.0.1` only, fresh keys each start | `resources/livekit-server` (`setup.sh`) |
| `agent.py` | The LiveKit agent | this folder, `uv run agent.py start` |
| [Speaches](https://speaches.ai) | OpenAI-compatible speech to text and Kokoro voice | installed with `uv` (below) |
| Brain | `/v1/chat/completions` served by JARVIS | `JARVIS_BRAIN_URL` |

## Try it

```sh
cd voice && uv sync && uv run agent.py download-files
# Speaches (once): git clone https://github.com/speaches-ai/speaches && cd speaches && uv sync
# then: ENABLE_UI=false PRELOAD_MODELS='["Systran/faster-whisper-tiny.en","speaches-ai/Kokoro-82M-v1.0-ONNX"]' \
#       uv run uvicorn --factory --host 127.0.0.1 --port 8000 speaches.main:create_app
uv run test_pipeline.py clip1.wav ... --pause pause.wav --barge barge.wav
```

`test_pipeline.py` starts a local LiveKit server, a stub brain and the agent, joins as the user, plays 16 kHz WAV clips in real time, and checks the time to JARVIS's first sound, that a pause for thought reaches the brain as one turn, and that talking over JARVIS stops it.

## Settings that matter (in `agent.py`)

- Whisper `tiny.en`: 0.4 s a sentence on CPU (`base.en` 0.6 s, `small.en` 1.7 s).
- Endpointing `min_delay` 0.8 s so the transcript arrives before the turn is committed; `max_delay` 4 s for pauses for thought.
- Interruptions by VAD after 0.5 s of speech; `aec_warmup_duration` 1 s (LiveKit's default ignores the user for the first 3 s of a reply).
- Preemptive generation off: the brain can act, so it never starts before the user has finished.
- Sentences of 6+ characters go to Kokoro one at a time, so a short opener is spoken first.
