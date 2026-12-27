"""A test brain that answers with Claude Code: an OpenAI-compatible /v1/chat/completions that sends
the user's last words to `claude -p` and streams its reply back as it is written.

One Claude Code conversation per run: the first turn starts it, later turns resume it, so it
remembers what was said. Tools are read-only (Read, Grep, Glob, WebSearch, WebFetch); anything
else is refused, because nobody is there to approve it. This is for trying the voice by hand
until the real JARVIS brain endpoint exists.

Run: uv run claude_brain.py [port]   (JARVIS_CLAUDE_MODEL picks the model, default haiku)"""

import asyncio
import json
import os
import sys
import time
import uuid

from aiohttp import web

MODEL = os.environ.get("JARVIS_CLAUDE_MODEL", "haiku")
CWD = os.environ.get("JARVIS_CLAUDE_CWD", os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SPOKEN = ("You are JARVIS, talking out loud. Your reply is spoken by a voice, so answer in one to "
          "three short sentences of plain speech: no markdown, lists, code or links. Address the user as sir.")
SESSION = str(uuid.uuid4())
started = False


def chunk(delta: dict, finish: str | None = None) -> bytes:
    body = {"id": "claude", "object": "chat.completion.chunk", "created": int(time.time()), "model": "jarvis",
            "choices": [{"index": 0, "delta": delta, "finish_reason": finish}]}
    return f"data: {json.dumps(body)}\n\n".encode()


async def chat(req: web.Request) -> web.StreamResponse:
    global started
    body = await req.json()
    said = next((m.get("content") for m in reversed(body.get("messages", [])) if m.get("role") == "user"), "")
    if isinstance(said, list):
        said = " ".join(p.get("text", "") for p in said if isinstance(p, dict))
    t0 = time.time()
    print(f"heard: {said}", flush=True)

    args = ["claude", "-p", said, "--model", MODEL, "--output-format", "stream-json", "--verbose",
            "--include-partial-messages", "--append-system-prompt", SPOKEN,
            "--tools", "Read,Grep,Glob,WebSearch,WebFetch"]
    args += ["--resume", SESSION] if started else ["--session-id", SESSION]
    started = True
    proc = await asyncio.create_subprocess_exec(*args, cwd=CWD, stdin=asyncio.subprocess.DEVNULL,
                                                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                                                limit=16 * 1024 * 1024)
    resp = web.StreamResponse(headers={"content-type": "text/event-stream"})
    await resp.prepare(req)
    first, reply = None, []
    try:
        async for line in proc.stdout:
            try:
                ev = json.loads(line)
            except ValueError:
                continue
            if ev.get("type") != "stream_event":
                continue
            e = ev.get("event", {})
            if e.get("type") == "content_block_delta" and e.get("delta", {}).get("type") == "text_delta":
                text = e["delta"]["text"]
                if first is None:
                    first = time.time() - t0
                reply.append(text)
                await resp.write(chunk({"content": text}))
            elif e.get("type") == "message_stop" and reply:
                # a turn that used a tool has more messages after this one; separate them
                reply.append(" ")
                await resp.write(chunk({"content": " "}))
        await proc.wait()
        if proc.returncode:
            err = (await proc.stderr.read()).decode(errors="replace").strip()
            print(f"claude exited {proc.returncode}: {err[-500:]}", flush=True)
            if not reply:
                await resp.write(chunk({"content": "Sorry sir, Claude Code didn't answer."}))
        await resp.write(chunk({}, "stop") + b"data: [DONE]\n\n")
    except (ConnectionResetError, asyncio.CancelledError):
        print("interrupted", flush=True)
        raise
    finally:
        if proc.returncode is None:
            proc.kill()
    print(f"said ({first or 0:.1f}s to first word, {time.time() - t0:.1f}s total): {''.join(reply).strip()}", flush=True)
    return resp


app = web.Application()
app.router.add_post("/v1/chat/completions", chat)
web.run_app(app, host="127.0.0.1", port=int(sys.argv[1]) if len(sys.argv) > 1 else 8765, print=None)
