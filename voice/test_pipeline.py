"""End-to-end check of the voice pipeline on this computer, with real recordings and no microphone.

Starts a local LiveKit server (fresh keys), the stub brain and the agent; expects Speaches on
JARVIS_SPEECH_URL. Joins as the user, plays each clip in real time, and measures from the end of
the speech to the first sound of JARVIS's reply; then checks a pause for thought and an interruption.

    uv run test_pipeline.py clip1.wav ... [--pause p1.wav ...] [--barge b.wav]   (16 kHz mono 16-bit WAV)

--pause: a sentence with a pause for thought in it; it must reach the brain as ONE turn.
--barge: said while JARVIS is talking; JARVIS must stop, then answer it.
"""

import asyncio
import json
import os
import secrets
import socket
import subprocess
import sys
import time
import wave
from pathlib import Path

import numpy as np
from livekit import api, rtc

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SERVER = os.environ.get("LIVEKIT_SERVER_BIN", str(ROOT / "resources" / "livekit-server"))
RATE = 16000
LOUD = 0.02  # RMS x 8, as the ears measure it


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def read_wav(path: str) -> np.ndarray:
    with wave.open(path) as w:
        assert w.getframerate() == RATE and w.getnchannels() == 1 and w.getsampwidth() == 2, path
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)


def speech_end(s: np.ndarray) -> float:
    """Seconds into the clip where the last loud 100 ms window ends."""
    end = 0
    for i in range(0, len(s), 1600):
        w = s[i:i + 1600].astype(np.float64)
        if len(w) and np.sqrt(np.mean(w * w)) / 32768 * 8 >= LOUD:
            end = i + len(w)
    return end / RATE


def quiet(sec: float) -> np.ndarray:
    return (np.random.rand(int(sec * RATE)) - 0.5).astype(np.float32).__mul__(66).astype(np.int16)


class User:
    """The person in the room: publishes audio, listens for JARVIS's voice and transcripts."""

    def __init__(self, room: rtc.Room):
        self.room = room
        self.source = rtc.AudioSource(RATE, 1)
        self.voice_at: list[float] = []      # times JARVIS's audio went from silent to loud
        self.last_loud = 0.0
        self.speaking = False
        self.said: list[tuple[float, str, str]] = []  # (time, who, text)
        room.on("track_subscribed", self._track)
        room.register_text_stream_handler("lk.transcription", self._transcript)

    def _track(self, track, *_):
        if track.kind == rtc.TrackKind.KIND_AUDIO:
            asyncio.ensure_future(self._listen(track))

    async def _listen(self, track):
        quiet_frames = 0
        async for ev in rtc.AudioStream(track, sample_rate=RATE, num_channels=1):
            d = np.frombuffer(ev.frame.data, dtype=np.int16).astype(np.float64)
            loud = len(d) and np.sqrt(np.mean(d * d)) / 32768 * 8 >= LOUD
            if loud and not self.speaking:
                self.speaking = True
                self.voice_at.append(time.time())
            if loud:
                quiet_frames = 0
                self.last_loud = time.time()
            elif self.speaking:
                quiet_frames += 1
                if quiet_frames > 50:  # 0.5 s of silence: JARVIS stopped
                    self.speaking = False

    def _transcript(self, reader, participant):
        async def read():
            text = await reader.read_all()
            if reader.info.attributes.get("lk.transcription_final") == "true":
                self.said.append((time.time(), participant, text))
        asyncio.ensure_future(read())

    async def play(self, s: np.ndarray) -> float:
        """Real time, 10 ms frames. Returns when playback started."""
        t0 = time.time()
        for i in range(0, len(s), 160):
            chunk = np.zeros(160, dtype=np.int16)
            part = s[i:i + 160]
            chunk[:len(part)] = part
            await self.source.capture_frame(rtc.AudioFrame(chunk.tobytes(), RATE, 1, 160))
        return t0


def iso(t: float) -> str:
    return time.strftime("%H:%M:%S", time.gmtime(t)) + f".{int(t * 1000) % 1000:03d}"


def agent_states() -> list[tuple[float, str]]:
    out = []
    for line in (HERE / ".test-agent.log").read_text(errors="ignore").splitlines():
        if not line.startswith("{"):
            continue
        try:
            o = json.loads(line)
        except ValueError:
            continue
        m = o.get("message", "")
        if m.startswith("state "):
            from datetime import datetime
            out.append((datetime.fromisoformat(o["timestamp"]).timestamp(), m))
    return out


def agent_stop_after(t0: float) -> float | None:
    """Seconds from the user starting to talk (after t0, while the agent spoke) to the agent stopping."""
    speaking, began = False, None
    for t, m in agent_states():
        if m == "state agent thinking -> speaking":
            speaking = True
        elif m.startswith("state agent speaking ->"):
            if began is not None:
                return t - began
            speaking = False
        elif m == "state user listening -> speaking" and speaking and t >= t0:
            began = t
    return None


def brain_turns() -> list[str]:
    try:
        return [json.loads(l)["heard"] for l in (HERE / ".test-brain.log").read_text().splitlines() if l.startswith("{")]
    except FileNotFoundError:
        return []


async def main(clips: list[str], pauses: list[str], barge: str | None) -> int:
    port, tcp, udp = free_port(), free_port(), free_port()
    key, secret = "jarvis" + secrets.token_hex(6), secrets.token_urlsafe(24)
    url = f"ws://127.0.0.1:{port}"
    env = {**os.environ, "LIVEKIT_URL": url, "LIVEKIT_API_KEY": key, "LIVEKIT_API_SECRET": secret}
    procs = [subprocess.Popen([SERVER, "--bind", "127.0.0.1", "--node-ip", "127.0.0.1"], env={
        **os.environ, "LIVEKIT_KEYS": f"{key}: {secret}",
        "LIVEKIT_CONFIG": f"port: {port}\nrtc:\n  tcp_port: {tcp}\n  udp_port: {udp}\n  use_external_ip: false\nlogging:\n  level: warn\n"},
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)]
    brain_port = free_port()
    brain_log = open(HERE / ".test-brain.log", "w")
    procs.append(subprocess.Popen([sys.executable, str(HERE / "stub_brain.py"), str(brain_port)], stdout=brain_log, stderr=subprocess.STDOUT))
    agent_log = open(HERE / ".test-agent.log", "w")
    procs.append(subprocess.Popen([sys.executable, str(HERE / "agent.py"), "start"], cwd=HERE, stdout=agent_log, stderr=subprocess.STDOUT,
                                  env={**env, "JARVIS_BRAIN_URL": f"http://127.0.0.1:{brain_port}/v1"}))
    failed = 0

    def ok(name: str, good: bool, detail: str = "") -> None:
        nonlocal failed
        failed += not good
        print(f"  {'✓' if good else '✗'} {name}{f' ({detail})' if detail else ''}", flush=True)

    try:
        for _ in range(100):  # the agent's worker registers with the server
            time.sleep(0.2)
            if "registered worker" in (HERE / ".test-agent.log").read_text(errors="ignore"):
                break
        room_name = "jarvis-test-" + secrets.token_hex(3)
        token = api.AccessToken(key, secret).with_identity("user").with_grants(api.VideoGrants(room_join=True, room=room_name)).to_jwt()
        room = rtc.Room()
        user = User(room)
        await room.connect(url, token)
        await room.local_participant.publish_track(rtc.LocalAudioTrack.create_audio_track("mic", user.source),
                                                    rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
        lk = api.LiveKitAPI(url.replace("ws", "http"), key, secret)
        t_join = time.time()
        here = lambda: any(p.identity.startswith("agent-") for p in room.remote_participants.values())
        # A dispatch made before the worker has registered is lost, so ask again until the agent comes.
        while not here() and time.time() - t_join < 60:
            await lk.agent_dispatch.create_dispatch(api.CreateAgentDispatchRequest(agent_name="jarvis-voice", room=room_name))
            for _ in range(40):
                if here():
                    break
                await asyncio.sleep(0.2)
        ok("the agent joined", any(p.identity.startswith("agent-") for p in room.remote_participants.values()), f"{time.time() - t_join:.1f} s")
        await asyncio.sleep(3)

        print("\nFinished sentences: from the end of the speech to the first sound of the reply")
        latencies = []
        for clip in clips:
            s = np.concatenate([read_wav(clip), quiet(0.2)])
            n_voice, n_said = len(user.voice_at), len(user.said)
            t0 = await user.play(s)
            end = t0 + speech_end(s)
            for _ in range(150):           # up to 15 s for the reply to start
                await user.play(quiet(0.1))
                if len(user.voice_at) > n_voice:
                    break
            got = len(user.voice_at) > n_voice
            lat = (user.voice_at[n_voice] - end) * 1000 if got else None
            await asyncio.sleep(0.5)
            while user.speaking:           # let it finish
                await user.play(quiet(0.2))
            heard = [t for _, who, t in user.said[n_said:] if who == "user"]
            print(f"    {Path(clip).name}: {f'{lat:.0f} ms' if got else 'no reply'} | heard '{' '.join(heard)[:70]}'", flush=True)
            if got:
                latencies.append(lat)
            await user.play(quiet(1.0))
        if latencies:
            ok(f"every clip answered; median {sorted(latencies)[len(latencies) // 2]:.0f} ms, max {max(latencies):.0f} ms", len(latencies) == len(clips))
        if pauses:
            print("\nPauses for thought: must reach the brain as one turn")
        for clip in pauses:
            n = len(brain_turns())
            await user.play(np.concatenate([read_wav(clip), quiet(0.2)]))
            for _ in range(100):
                await user.play(quiet(0.1))
                if len(brain_turns()) > n and not user.speaking:
                    break
            await user.play(quiet(1.5))
            while user.speaking:
                await user.play(quiet(0.2))
            got = brain_turns()[n:]
            ok(f"{Path(clip).name}: {len(got)} turn(s) {got}", len(got) == 1)

        if barge and clips:
            print("\nInterrupting: talk over JARVIS")
            n_voice, n = len(user.voice_at), len(brain_turns())
            await user.play(np.concatenate([read_wav(clips[0]), quiet(0.2)]))
            while len(user.voice_at) == n_voice:
                await user.play(quiet(0.05))
            await user.play(quiet(0.4))                      # JARVIS has been talking for 0.4 s
            t_barge = time.time()
            print(f"    [test] talking over JARVIS from {iso(t_barge)}", flush=True)
            await user.play(read_wav(barge))
            print(f"    [test] done talking over at {iso(time.time())}", flush=True)
            # From the agent's own log: the user starts speaking while it speaks -> it stops speaking.
            await asyncio.sleep(0.5)
            stop = agent_stop_after(t_barge)
            ok(f"JARVIS stopped {stop * 1000:.0f} ms after the user started talking over it" if stop is not None else "JARVIS stopped when talked over", stop is not None and stop < 1.0)
            for _ in range(100):
                await user.play(quiet(0.1))
                if len(brain_turns()) > n + 1:
                    break
            ok("and answered what was said over it", len(brain_turns()) > n + 1, (brain_turns()[n + 1:] or [''])[0][:60])

        print(f"\nmemory: {memory(procs)}")
        await room.disconnect()
        await lk.aclose()
    finally:
        for p in procs:
            p.terminate()
        for p in procs:
            try:
                p.wait(5)
            except subprocess.TimeoutExpired:
                p.kill()
    return 1 if failed else 0


def memory(procs) -> str:
    out = subprocess.run(["ps", "-A", "-o", "pid=,ppid=,rss=,command="], capture_output=True, text=True).stdout.splitlines()
    rows = [l.split(None, 3) for l in out]
    kids = {str(p.pid) for p in procs}
    changed = True
    while changed:
        changed = False
        for pid, ppid, _, _ in rows:
            if ppid in kids and pid not in kids:
                kids.add(pid)
                changed = True
    total = sum(int(r[2]) for r in rows if r[0] in kids) / 1024
    return f"{total:.0f} MB for the LiveKit server, agent and stub brain (Speaches not included)"


if __name__ == "__main__":
    args, pauses, barge, mode = [], [], None, "clips"
    for a in sys.argv[1:]:
        if a in ("--pause", "--barge"):
            mode = a
        elif mode == "--pause":
            pauses.append(a)
        elif mode == "--barge":
            barge = a
        else:
            args.append(a)
    sys.exit(asyncio.run(main(args, pauses, barge)))
