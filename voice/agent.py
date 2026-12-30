"""JARVIS's voice: a LiveKit Agents pipeline, run on this computer.

    microphone (in the room) -> Silero VAD -> speech to text (Speaches: faster-whisper)
      -> LiveKit's on-device turn detector -> JARVIS -> text to speech (Speaches: Kokoro)
      -> speaker (in the room); talking over it interrupts it.

Two ways to run it:

  Inside JARVIS (JARVIS_CONTROL_URL is set; JARVIS starts it). Each finished turn goes to JARVIS, which
  decides what it means: asleep or awake, "stop", a command, a question for the brain. JARVIS sends
  back what to say, and says things on its own too (a job that finished, a reminder). It talks to
  JARVIS over a local HTTP channel: GET /voice/events (what to say) and POST /voice/event (what was
  heard, who is speaking).

  On its own (no JARVIS_CONTROL_URL): an ordinary LiveKit voice agent whose LLM is any
  OpenAI-compatible /v1/chat/completions at JARVIS_BRAIN_URL (stub_brain.py, claude_brain.py). For
  `agent.py console` and test_pipeline.py.

    uv run agent.py start          (or: dev, console, download-files)

Environment:
    LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET   the local LiveKit server
    JARVIS_CONTROL_URL    JARVIS's voice channel, with JARVIS_CONTROL_TOKEN
    JARVIS_SPEECH_URL     Speaches, default http://127.0.0.1:8000/v1
    JARVIS_STT_MODEL      default Systran/faster-whisper-tiny.en (0.4 s a sentence on CPU; base.en is 0.6 s)
    JARVIS_TTS_MODEL      default speaches-ai/Kokoro-82M-v1.0-ONNX
    JARVIS_VOICE          Kokoro voice, default bm_george; JARVIS_VOICE_SPEED, default 1.0
    JARVIS_BRAIN_URL      on its own: the brain, default http://127.0.0.1:8765/v1 (JARVIS_BRAIN_KEY)
    JARVIS_AGENT_NAME     default jarvis-voice (the agent only joins rooms it is sent to)
"""

import asyncio
import json
import logging
import os
import signal
import threading
import time
from collections.abc import AsyncIterable

import aiohttp
from dotenv import load_dotenv
from livekit import rtc
from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    JobContext,
    JobProcess,
    MetricsCollectedEvent,
    ModelSettings,
    StopResponse,
    TurnHandlingOptions,
    cli,
    inference,
    llm,
    stt,
    tokenize,
    tts,
    utils,
)
from livekit.plugins import openai, silero

load_dotenv()
log = logging.getLogger("jarvis-voice")

SPEECH_URL = os.environ.get("JARVIS_SPEECH_URL", "http://127.0.0.1:8000/v1")
SPEECH_KEY = os.environ.get("JARVIS_SPEECH_KEY", "local")   # Jarvis's speech proxy (the saved choices) checks it
STT_MODEL = os.environ.get("JARVIS_STT_MODEL", "Systran/faster-whisper-tiny.en")
TTS_MODEL = os.environ.get("JARVIS_TTS_MODEL", "speaches-ai/Kokoro-82M-v1.0-ONNX")
VOICE = os.environ.get("JARVIS_VOICE", "bm_george")
SPEED = float(os.environ.get("JARVIS_VOICE_SPEED", "1.0") or 1.0)
BRAIN_URL = os.environ.get("JARVIS_BRAIN_URL", "http://127.0.0.1:8765/v1")
BRAIN_KEY = os.environ.get("JARVIS_BRAIN_KEY", "local")
AGENT_NAME = os.environ.get("JARVIS_AGENT_NAME", "jarvis-voice")
# Words Whisper should expect (the assistant's name above all); tiny.en hears "Jarvis" as "enjoy this" without it.
STT_PROMPT = os.environ.get("JARVIS_STT_PROMPT", "Jarvis. Wake up, Jarvis.")
CONTROL_URL = os.environ.get("JARVIS_CONTROL_URL", "").rstrip("/")
CONTROL_TOKEN = os.environ.get("JARVIS_CONTROL_TOKEN", "")


class Control:
    """The channel to JARVIS: events go up as POSTs, what to say comes down as server-sent events."""

    def __init__(self) -> None:
        self.http: aiohttp.ClientSession | None = None
        self.tasks: set[asyncio.Task] = set()

    async def open(self) -> None:
        self.http = aiohttp.ClientSession(headers={"authorization": f"Bearer {CONTROL_TOKEN}"})

    def post(self, **event) -> None:
        """Fire and forget: the pipeline never waits on JARVIS."""
        if not self.http:
            return

        async def send() -> None:
            try:
                async with self.http.post(f"{CONTROL_URL}/voice/event", json=event, timeout=aiohttp.ClientTimeout(total=5)) as r:
                    await r.read()
            except Exception as e:  # JARVIS restarting: the event is lost, nothing else
                log.warning("control: %s not sent (%s)", event.get("type"), e)

        t = asyncio.create_task(send())
        self.tasks.add(t)
        t.add_done_callback(self.tasks.discard)

    async def events(self) -> AsyncIterable[dict]:
        """What JARVIS wants, for as long as the session lasts; reconnects if JARVIS drops the stream."""
        while True:
            try:
                async with self.http.get(f"{CONTROL_URL}/voice/events", timeout=aiohttp.ClientTimeout(total=None, sock_read=None)) as r:
                    r.raise_for_status()
                    async for line in r.content:
                        line = line.strip()
                        if line.startswith(b"data:"):
                            yield json.loads(line[5:])
            except asyncio.CancelledError:
                raise
            except Exception as e:
                log.warning("control: event stream dropped (%s), reconnecting", e)
            await asyncio.sleep(1)

    async def close(self) -> None:
        if self.http:
            await self.http.close()


def split_opening(sentence: str) -> list[str]:
    """'The Moon is slowly drifting away from Earth, about four centimetres a year.' -> two parts, at the
    first comma, semicolon or dash after 20 characters, if the sentence is long and both parts are."""
    if len(sentence) < 70:
        return [sentence]
    for i, ch in enumerate(sentence):
        if i >= 20 and ch in ",;:—" and len(sentence) - i > 25:
            return [sentence[: i + 1] + " ", sentence[i + 1 :].lstrip()]
    return [sentence]


class Jarvis(Agent):
    def __init__(self, control: Control | None, voice: tts.TTS) -> None:
        # The persona, memory and tools live in the JARVIS brain, not here.
        super().__init__(instructions="You are JARVIS. Your reply is spoken aloud: keep it short.")
        self.control = control
        self.voice = voice

    async def on_user_turn_completed(self, turn_ctx: llm.ChatContext, new_message: llm.ChatMessage) -> None:
        if not self.control:
            return  # on its own: the LLM answers
        text = (new_message.text_content or "").strip()
        log.info("turn: %s", text)
        if text:
            self.control.post(type="turn", text=text)
        # JARVIS answers through say(), when and if it wants to (asleep, it ignores most of what it hears).
        raise StopResponse()

    async def tts_node(self, text: AsyncIterable[str], model_settings: ModelSettings) -> AsyncIterable[rtc.AudioFrame]:
        """Each piece of text JARVIS sends is a whole sentence, so each is made into speech as soon as it
        arrives, the next one while the last one plays. (LiveKit's own node holds a sentence back until
        the next one starts, and its stream stops after the first flushed sentence.)"""
        if not self.control:
            async for frame in Agent.default.tts_node(self, text, model_settings):
                yield frame
            return
        frames: asyncio.Queue = asyncio.Queue()

        async def produce() -> None:
            first = True
            try:
                async for chunk in text:
                    # Kokoro takes about 0.4 s per second of speech, so a long first sentence is said in two
                    # parts, split at its first pause: the voice starts sooner.
                    for part in (split_opening(chunk) if first else [chunk]):
                        if part.strip():
                            async with self.voice.synthesize(part.strip()) as stream:
                                async for ev in stream:
                                    frames.put_nowait(ev.frame)
                    first = False
            except Exception:
                log.exception("tts failed")
            finally:
                frames.put_nowait(None)

        task = asyncio.create_task(produce())
        try:
            while (frame := await frames.get()) is not None:
                yield frame
        finally:
            await utils.aio.cancel_and_wait(task)


def watch_parent() -> None:
    """Started by JARVIS: stop when JARVIS is gone, job processes and all (they share our process group)."""
    pid = int(os.environ.get("JARVIS_PARENT_PID") or 0)
    if not pid:
        return

    def run() -> None:
        while True:
            time.sleep(2)
            try:
                os.kill(pid, 0)
            except ProcessLookupError:
                log.warning("JARVIS (pid %d) is gone; stopping", pid)
                os.killpg(os.getpgrp(), signal.SIGTERM)
                return
            except PermissionError:
                pass

    threading.Thread(target=run, daemon=True, name="watch-jarvis").start()


server = AgentServer()


def prewarm(proc: JobProcess) -> None:
    # 0.3 s of silence ends a stretch of speech for the recogniser; the turn detector, not the VAD,
    # decides whether the user has finished, so a pause for thought is still kept whole.
    proc.userdata["vad"] = silero.VAD.load(min_silence_duration=0.3)


server.setup_fnc = prewarm


@server.rtc_session(agent_name=AGENT_NAME)
async def entrypoint(ctx: JobContext) -> None:
    vad = ctx.proc.userdata["vad"]
    control = Control() if CONTROL_URL else None
    voice = openai.TTS(base_url=SPEECH_URL, api_key=SPEECH_KEY, model=TTS_MODEL, voice=VOICE, speed=SPEED, response_format="pcm")
    session: AgentSession = AgentSession(
        vad=vad,
        # Whisper hears whole utterances, so the VAD cuts the audio into them.
        stt=stt.StreamAdapter(
            stt=openai.STT(base_url=SPEECH_URL, api_key=SPEECH_KEY, model=STT_MODEL, language="en", prompt=STT_PROMPT),
            vad=vad,
        ),
        # Inside JARVIS there is no LLM here: JARVIS gets the turn and speaks its answer.
        llm=None if control else openai.LLM(base_url=BRAIN_URL, api_key=BRAIN_KEY, model="jarvis"),
        # Kokoro makes a sentence at a time, so the first sentence is spoken as soon as it is ready; the
        # default splitter would glue a short opener ("Of course, sir.") to the next sentence.
        tts=tts.StreamAdapter(tts=voice, sentence_tokenizer=tokenize.blingfire.SentenceTokenizer(min_sentence_len=6)),
        turn_handling=TurnHandlingOptions(
            turn_detection=inference.TurnDetector(version="v1-mini"),
            # min_delay 0.8 s: Whisper delivers the words about 0.45 s after the 0.3 s of silence that ends the
            # speech; a turn committed before they arrive splits a sentence in two (LiveKit warns of this).
            # max_delay 3 s: a pause for thought may last that long (LiveKit's default is 2.5 s); it is also how
            # long a turn the detector wrongly thinks unfinished waits, so it is not longer.
            endpointing={"mode": "fixed", "min_delay": 0.8, "max_delay": 3.0},
            # Talking over JARVIS for half a second stops it; a cough or "mm" that ends at once lets it resume.
            interruption={"mode": "vad", "min_duration": 0.5, "resume_false_interruption": True, "false_interruption_timeout": 1.0},
            # Off: the brain can act (run tools, start jobs), so it must not start before the user finishes.
            preemptive_generation={"enabled": False},
        ),
        # JARVIS cleans its sentences itself; a transform here could split one, and it would be spoken in two.
        tts_text_transforms=None if control else ["filter_emoji", "filter_markdown"],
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
        if control:
            control.post(type="user", state=ev.new_state)

    @session.on("agent_state_changed")
    def _agent(ev) -> None:
        log.info("state agent %s -> %s", ev.old_state, ev.new_state)
        if control:
            control.post(type="agent", state=ev.new_state)

    @session.on("user_input_transcribed")
    def _heard(ev) -> None:
        if control and ev.is_final and ev.transcript.strip():
            control.post(type="heard", text=ev.transcript.strip())

    if control:
        await control.open()
        ctx.add_shutdown_callback(control.close)
    await session.start(agent=Jarvis(control, voice), room=ctx.room)
    if not control:
        return

    awake = False
    # JARVIS's utterances still being written: id -> the queue of their sentences (None ends one).
    open_says: dict[str, asyncio.Queue] = {}

    def start_say(sid: str) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue()
        open_says[sid] = q

        async def text() -> AsyncIterable[str]:
            while (s := await q.get()) is not None:
                yield s

        # Asleep, nothing the user says is meant for JARVIS, so it does not cut JARVIS off either.
        handle = session.say(text(), allow_interruptions=awake, add_to_chat_ctx=False)

        def done(_h) -> None:
            if open_says.get(sid) is q:
                del open_says[sid]
            control.post(type="said", id=sid, interrupted=handle.interrupted)

        handle.add_done_callback(done)
        return q

    async def follow() -> None:
        nonlocal awake
        async for ev in control.events():
            kind = ev.get("type")
            if kind == "say":
                q = open_says.get(ev["id"])
                if q is None:
                    log.info("say %s (%s)", ev["id"], "interruptible" if awake else "not interruptible")
                    q = start_say(ev["id"])
                if ev.get("text"):
                    q.put_nowait(ev["text"].strip() + " ")
                if ev.get("end"):
                    q.put_nowait(None)
            elif kind == "stop":
                for q in open_says.values():
                    q.put_nowait(None)
                session.interrupt(force=True)
            elif kind == "awake":
                awake = bool(ev.get("on"))
            elif kind == "voice":
                voice.update_options(voice=ev.get("voice") or VOICE, speed=float(ev.get("speed") or 1.0))

    task = asyncio.create_task(follow())

    async def stop_following() -> None:
        await utils.aio.cancel_and_wait(task)

    ctx.add_shutdown_callback(stop_following)
    control.post(type="ready")


if __name__ == "__main__":
    watch_parent()
    cli.run_app(server)
