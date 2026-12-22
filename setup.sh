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

echo "› End-of-speech model, Smart Turn v3 (8 MB, BSD-2-Clause)"
st=models/smart-turn-v3.2-cpu.onnx
if [ ! -f "$st" ]; then
  curl -fL --progress-bar -o "$st.part" "https://huggingface.co/pipecat-ai/smart-turn-v3/resolve/f766f81d3cfdf7737ac64aad813d91bbfd56bf93/smart-turn-v3.2-cpu.onnx"
  if [ "$(shasum -a 256 "$st.part" | cut -d' ' -f1)" = "2bb026316b14a660486a75b1733cd3fbab8c2fd0314dc9af7be49f8cca967e4f" ]; then mv "$st.part" "$st"
  else rm -f "$st.part"; echo "  the download didn't match its hash (skipped; JARVIS uses the pause timer)"; fi
fi

echo "› Office Lounge music (Kevin MacLeod, CC BY 4.0)"
mkdir -p music
for t in "Airport Lounge" "Carefree" "Dreamer" "Easy Lemon" "Fresh Air" "Inspired" "Lobby Time" "Local Forecast - Elevator" "Wallpaper"; do
  f="music/$t.mp3"
  [ -f "$f" ] || curl -fsL -o "$f" "https://incompetech.com/music/royalty-free/mp3-royaltyfree/$(echo "$t" | sed 's/ /%20/g').mp3" || echo "  could not download $t (skipped)"
done

echo "Done. Run 'npm start' to try it, or './build.sh' to make JARVIS.app."
