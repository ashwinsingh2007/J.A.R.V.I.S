"""A stand-in for the JARVIS brain in tests: an OpenAI-compatible /v1/chat/completions that streams
"Of course, sir. You said: <the user's words>" Run: uv run stub_brain.py [port]"""

import json
import sys
import time

from aiohttp import web


async def chat(req: web.Request) -> web.StreamResponse:
    body = await req.json()
    said = next((m.get("content") for m in reversed(body.get("messages", [])) if m.get("role") == "user"), "")
    if isinstance(said, list):
        said = " ".join(p.get("text", "") for p in said if isinstance(p, dict))
    print(json.dumps({"heard": said, "at": time.time()}), flush=True)
    resp = web.StreamResponse(headers={"content-type": "text/event-stream"})
    await resp.prepare(req)
    for word in f"Of course, sir. You said: {said}".split(" "):
        chunk = {"id": "stub", "object": "chat.completion.chunk", "created": int(time.time()), "model": "jarvis",
                 "choices": [{"index": 0, "delta": {"content": word + " "}, "finish_reason": None}]}
        await resp.write(f"data: {json.dumps(chunk)}\n\n".encode())
    done = {"id": "stub", "object": "chat.completion.chunk", "created": int(time.time()), "model": "jarvis",
            "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]}
    await resp.write(f"data: {json.dumps(done)}\n\ndata: [DONE]\n\n".encode())
    return resp


app = web.Application()
app.router.add_post("/v1/chat/completions", chat)
web.run_app(app, host="127.0.0.1", port=int(sys.argv[1]) if len(sys.argv) > 1 else 8765, print=None)
