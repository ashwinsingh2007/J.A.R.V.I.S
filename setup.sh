#!/bin/sh
# One-time setup: Python voice engines, the Kokoro model, the local music
# tracks and the speech sidecar. Safe to run again.
set -e
cd "$(dirname "$0")"

echo "› Node packages"
npm install --no-fund --no-audit

echo "› Speech sidecar (Swift)"
sh native/build-ears.sh
sh native/build-hands.sh

PY=$(command -v python3.12 || command -v python3.11 || command -v python3)
echo "› Python voice engines ($PY)"
[ -x .venv/bin/python3 ] || "$PY" -m venv .venv
.venv/bin/pip install -q --upgrade pip
.venv/bin/pip install -q edge-tts kokoro-onnx soundfile

echo "› Kokoro voice model (~330 MB)"
mkdir -p models
base=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
[ -f models/kokoro-v1.0.onnx ] || curl -fL --progress-bar -o models/kokoro-v1.0.onnx "$base/kokoro-v1.0.onnx"
[ -f models/voices-v1.0.bin ] || curl -fL --progress-bar -o models/voices-v1.0.bin "$base/voices-v1.0.bin"

echo "› The LiveKit voice (voice/): LiveKit server, LiveKit Agents, Speaches (Whisper + Kokoro)"
mkdir -p resources
if [ ! -x resources/livekit-server ]; then
  if command -v livekit-server >/dev/null 2>&1; then
    cp "$(command -v livekit-server)" resources/livekit-server
  elif command -v brew >/dev/null 2>&1; then
    # Homebrew's prebuilt package, checked against the hash Homebrew publishes. No install, no admin rights.
    set -- $(brew info --json=v2 livekit | python3 -c '
import json, platform, sys
f = json.load(sys.stdin)["formulae"][0]["bottle"]["stable"]["files"]
arm = platform.machine() == "arm64"
tags = [t for t in f if t.startswith("arm64_") == arm and "linux" not in t]
t = tags[0] if tags else None
print(f[t]["url"], f[t]["sha256"]) if t else None')
    if [ -n "$1" ]; then
      tmp=$(mktemp -d)
      curl -fsL -H "Authorization: Bearer QQ==" -o "$tmp/lk.tar.gz" "$1" \
        && [ "$(shasum -a 256 "$tmp/lk.tar.gz" | cut -d' ' -f1)" = "$2" ] \
        && tar -xzf "$tmp/lk.tar.gz" -C "$tmp" && cp "$tmp"/livekit/*/bin/livekit-server resources/livekit-server \
        || echo "  could not get livekit-server (skipped; JARVIS uses the classic voice)"
      rm -rf "$tmp"
    fi
  else
    echo "  no Homebrew: install livekit-server yourself (https://docs.livekit.io/home/self-hosting/local/), or JARVIS uses the classic voice"
  fi
fi
# Speaches runs ffmpeg to convert audio.
command -v ffmpeg >/dev/null 2>&1 || echo "  no ffmpeg: install it yourself (brew install ffmpeg), or the voice's start-up test fails"
# uv makes the voice's Python environments (it fetches Python 3.12 itself when needed).
UV=$(command -v uv || true)
if [ -z "$UV" ]; then .venv/bin/pip install -q uv; UV=.venv/bin/uv; fi
(cd voice && "$UV" sync --frozen -q && .venv/bin/python agent.py download-files >/dev/null 2>&1 || echo "  could not fetch the agent's models (it fetches them on first start)")
# Speaches, at the commit JARVIS was tested with (MIT): Whisper and Kokoro behind an OpenAI-style API.
SPEACHES_SHA=$(cat voice/speaches.sha)
if [ ! -d voice/speaches/.git ]; then git clone -q https://github.com/speaches-ai/speaches.git voice/speaches; fi
(cd voice/speaches && git fetch -q origin && git checkout -q "$SPEACHES_SHA" && "$UV" sync --frozen -q --python 3.12)
# The two models it serves (about 380 MB, kept in ~/.cache/huggingface); it would fetch them on first start anyway.
voice/speaches/.venv/bin/python -c "
from huggingface_hub import snapshot_download as get
for m in ('Systran/faster-whisper-tiny.en', 'speaches-ai/Kokoro-82M-v1.0-ONNX'): get(m)" >/dev/null 2>&1 || echo "  could not fetch the speech models (Speaches fetches them on first start)"

echo "› Office Lounge music (Kevin MacLeod, CC BY 4.0)"
mkdir -p music
for t in "Airport Lounge" "Carefree" "Dreamer" "Easy Lemon" "Fresh Air" "Inspired" "Lobby Time" "Local Forecast - Elevator" "Wallpaper"; do
  f="music/$t.mp3"
  [ -f "$f" ] || curl -fsL -o "$f" "https://incompetech.com/music/royalty-free/mp3-royaltyfree/$(echo "$t" | sed 's/ /%20/g').mp3" || echo "  could not download $t (skipped)"
done

echo "Done. Run 'npm start' to try it, or './build.sh' to make JARVIS.app."
