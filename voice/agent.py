"""JARVIS's voice: a LiveKit Agents pipeline, run on this computer.

    microphone (in the room) -> Silero VAD -> speech to text (Speaches: faster-whisper)
      -> LiveKit's on-device turn detector -> the JARVIS brain (an OpenAI-compatible
      /v1/chat/completions that JARVIS serves; it answers with Claude Code or another harness)
      -> text to speech (Speaches: Kokoro) -> speaker (in the room); talking over it interrupts it.

Everything is standard LiveKit Agents; the only JARVIS parts are the addresses below.

    uv run agent.py start          (or: dev, download-files)

Environment (set by JARVIS when it starts the voice; defaults for running it by hand):
    LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET   the local LiveKit server
    JARVIS_SPEECH_URL     Speaches, default http://127.0.0.1:8000/v1
    JARVIS_STT_MODEL      default Systran/faster-whisper-tiny.en (0.4 s a sentence on CPU; base.en is 0.6 s)
    JARVIS_TTS_MODEL      default speaches-ai/Kokoro-82M-v1.0-ONNX
    JARVIS_VOICE          Kokoro voice, default bm_george
    JARVIS_BRAIN_URL      the JARVIS brain, default http://127.0.0.1:8765/v1
    JARVIS_BRAIN_KEY      the brain's token (JARVIS makes a fresh one each start)
    JARVIS_AGENT_NAME     default jarvis-voice (the agent only joins rooms it is sent to)
"""

import logging
import os

from dotenv import load_dotenv
from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    JobContext,
    JobProcess,
    MetricsCollectedEvent,
    TurnHandlingOptions,
    cli,
    inference,
    stt,
    tokenize,
    tts,
)
from livekit.plugins import openai, silero

load_dotenv()
log = logging.getLogger("jarvis-voice")

SPEECH_URL = os.environ.get("JARVIS_SPEECH_URL", "http://127.0.0.1:8000/v1")
STT_MODEL = os.environ.get("JARVIS_STT_MODEL", "Systran/faster-whisper-tiny.en")
TTS_MODEL = os.environ.get("JARVIS_TTS_MODEL", "speaches-ai/Kokoro-82M-v1.0-ONNX")
VOICE = os.environ.get("JARVIS_VOICE", "bm_george")
BRAIN_URL = os.environ.get("JARVIS_BRAIN_URL", "http://127.0.0.1:8765/v1")
BRAIN_KEY = os.environ.get("JARVIS_BRAIN_KEY", "local")
AGENT_NAME = os.environ.get("JARVIS_AGENT_NAME", "jarvis-voice")


class Jarvis(Agent):
    def __init__(self) -> None:
        # The persona, memory and tools live in the JARVIS brain, not here.
        super().__init__(instructions="You are JARVIS. Your reply is spoken aloud: keep it short.")


server = AgentServer()


def prewarm(proc: JobProcess) -> None:
    # 0.3 s of silence ends a stretch of speech for the recogniser; the turn detector, not the VAD,
    # decides whether the user has finished, so a pause for thought is still kept whole.
    proc.userdata["vad"] = silero.VAD.load(min_silence_duration=0.3)


server.setup_fnc = prewarm


@server.rtc_session(agent_name=AGENT_NAME)
async def entrypoint(ctx: JobContext) -> None:
    vad = ctx.proc.userdata["vad"]
    session: AgentSession = AgentSession(
        vad=vad,
        # Whisper hears whole utterances, so the VAD cuts the audio into them.
        stt=stt.StreamAdapter(
            stt=openai.STT(base_url=SPEECH_URL, api_key="local", model=STT_MODEL, language="en"),
            vad=vad,
        ),
        llm=openai.LLM(base_url=BRAIN_URL, api_key=BRAIN_KEY, model="jarvis"),
        # Kokoro makes a sentence at a time, so the first sentence is spoken as soon as it is ready; the
        # default splitter would glue a short opener ("Of course, sir.") to the next sentence.
        tts=tts.StreamAdapter(
            tts=openai.TTS(base_url=SPEECH_URL, api_key="local", model=TTS_MODEL, voice=VOICE, response_format="pcm"),
            sentence_tokenizer=tokenize.blingfire.SentenceTokenizer(min_sentence_len=6),
        ),
        turn_handling=TurnHandlingOptions(
            turn_detection=inference.TurnDetector(version="v1-mini"),
            # min_delay 0.8 s: Whisper delivers the words about 0.45 s after the 0.3 s of silence that ends the
            # speech; a turn committed before they arrive splits a sentence in two (LiveKit warns of this).
            # max_delay 4 s: a pause for thought may last that long (LiveKit's default is 2.5 s).
            endpointing={"mode": "fixed", "min_delay": 0.8, "max_delay": 4.0},
            # Talking over JARVIS for half a second stops it; a cough or "mm" that ends at once lets it resume.
            interruption={"mode": "vad", "min_duration": 0.5, "resume_false_interruption": True, "false_interruption_timeout": 1.0},
            # Off: the brain can act (run tools, start jobs), so it must not start before the user finishes.
            preemptive_generation={"enabled": False},
        ),
        tts_text_transforms=["filter_emoji", "filter_markdown"],
        # The browser's echo cancellation settles within a second; LiveKit's default ignores the user
        # for the first 3 s of every reply, so "stop" at the start of a long answer went unheard.
        aec_warmup_duration=1.0,
    )
    @session.on("metrics_collected")
    def _metrics(ev: MetricsCollectedEvent) -> None:
        # One line per stage, so the time from the user's last word to JARVIS's voice can be read off.
        m = ev.metrics
        keep = ("end_of_utterance_delay", "transcription_delay", "on_user_turn_completed_delay", "ttft", "ttfb", "duration", "audio_duration")
        log.info("timing %s %s", m.type, {k: round(getattr(m, k), 3) for k in keep if isinstance(getattr(m, k, None), (int, float))})

    @session.on("user_state_changed")
    def _user(ev) -> None:
        log.info("state user %s -> %s", ev.old_state, ev.new_state)

    @session.on("agent_state_changed")
    def _agent(ev) -> None:
        log.info("state agent %s -> %s", ev.old_state, ev.new_state)

    await session.start(agent=Jarvis(), room=ctx.room)


if __name__ == "__main__":
    cli.run_app(server)
