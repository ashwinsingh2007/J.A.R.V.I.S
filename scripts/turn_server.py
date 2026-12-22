#!/usr/bin/env python3
"""Smart Turn worker: has the speaker finished, or only paused? One JSON request per line on stdin,
one JSON reply per line on stdout. The model stays loaded.

  start: turn_server.py --model models/smart-turn-v3.2-cpu.onnx
  out  : {"ready": true, "load_ms": 140}
  in   : {"id": "abc", "pcm": "<base64 of 16 kHz mono s16le>"}
  out  : {"id": "abc", "ok": true, "p": 0.93, "ms": 14}      p = chance the turn is over

The model is Smart Turn v3 by Daily / Pipecat (BSD-2-Clause, https://github.com/pipecat-ai/smart-turn):
a Whisper Tiny encoder that hears how something was said, not only the words. Its input is the
last 8 seconds of audio as Whisper log-mel features. They are worked out here with numpy, the same
way as transformers' WhisperFeatureExtractor(chunk_length=8) with do_normalize=True, so nothing
beyond onnxruntime and numpy (already installed for Kokoro) is needed.
"""
import base64
import json
import os
import sys
import time

import numpy as np

RATE = 16000
SECONDS = 8
N_FFT = 400
HOP = 160
N_MELS = 80


def _hz_to_mel(f):
    """Slaney mel scale: linear below 1 kHz, logarithmic above."""
    f = np.asarray(f, dtype=np.float64)
    mel = 3.0 * f / 200.0
    log = f >= 1000.0
    return np.where(log, 15.0 + np.log(np.maximum(f, 1e-10) / 1000.0) * (27.0 / np.log(6.4)), mel)


def _mel_to_hz(m):
    m = np.asarray(m, dtype=np.float64)
    f = 200.0 * m / 3.0
    log = m >= 15.0
    return np.where(log, 1000.0 * np.exp(np.log(6.4) / 27.0 * (m - 15.0)), f)


def mel_filters():
    """(201, 80) triangular filters with Slaney area normalisation, as transformers builds them."""
    fft_freqs = np.linspace(0, RATE // 2, 1 + N_FFT // 2)
    mels = np.linspace(_hz_to_mel(0.0), _hz_to_mel(8000.0), N_MELS + 2)
    filter_freqs = _mel_to_hz(mels)
    diff = np.diff(filter_freqs)
    slopes = filter_freqs[None, :] - fft_freqs[:, None]
    down = -slopes[:, :-2] / diff[:-1]
    up = slopes[:, 2:] / diff[1:]
    fb = np.maximum(0.0, np.minimum(down, up))
    fb *= 2.0 / (filter_freqs[2:N_MELS + 2] - filter_freqs[:N_MELS])
    return fb


MEL = mel_filters()
WINDOW = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(N_FFT) / N_FFT)   # periodic Hann


def last_seconds(audio):
    """The last 8 seconds; shorter audio is padded with silence at the start, as in training."""
    n = RATE * SECONDS
    if len(audio) >= n:
        return audio[-n:]
    return np.concatenate([np.zeros(n - len(audio), dtype=np.float32), audio])


def features(audio):
    """float32 audio in [-1, 1] at 16 kHz -> (1, 80, 800) log-mel input for the model."""
    x = last_seconds(np.asarray(audio, dtype=np.float32)).astype(np.float64)
    x = (x - x.mean()) / np.sqrt(x.var() + 1e-7)
    x = np.pad(x, N_FFT // 2, mode="reflect")
    frames = 1 + (len(x) - N_FFT) // HOP
    idx = np.arange(N_FFT)[None, :] + HOP * np.arange(frames)[:, None]
    spec = np.abs(np.fft.rfft(x[idx] * WINDOW, n=N_FFT)) ** 2          # (frames, 201)
    mel = np.maximum(1e-10, spec @ MEL)                                   # (frames, 80)
    logmel = np.log10(mel).T[:, :-1]                                      # (80, 800)
    logmel = np.maximum(logmel, logmel.max() - 8.0)
    logmel = (logmel + 4.0) / 4.0
    return logmel[None].astype(np.float32)


def session(path):
    import onnxruntime as ort
    so = ort.SessionOptions()
    so.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    so.inter_op_num_threads = 1
    so.intra_op_num_threads = 1
    so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return ort.InferenceSession(path, sess_options=so, providers=["CPUExecutionProvider"])


def predict(sess, audio):
    """Chance (0..1) that the speaker has finished."""
    out = sess.run(None, {"input_features": features(audio)})
    return float(np.asarray(out[0]).reshape(-1)[0])


def pcm_to_float(b64):
    return np.frombuffer(base64.b64decode(b64), dtype="<i2").astype(np.float32) / 32768.0


def main():
    args = sys.argv[1:]
    model = args[args.index("--model") + 1] if "--model" in args else os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "models", "smart-turn-v3.2-cpu.onnx")
    t0 = time.time()
    sess = session(model)
    predict(sess, np.zeros(RATE, dtype=np.float32))   # warm up, so the first real answer is fast
    sys.stdout.write(json.dumps({"ready": True, "load_ms": int((time.time() - t0) * 1000)}) + "\n")
    sys.stdout.flush()
    for line in sys.stdin:
        try:
            req = json.loads(line)
        except ValueError:
            continue
        rid = req.get("id", "")
        try:
            t = time.time()
            p = predict(sess, pcm_to_float(req["pcm"]))
            reply = {"id": rid, "ok": True, "p": round(p, 4), "ms": int((time.time() - t) * 1000)}
        except Exception as e:  # keep serving after a bad request
            reply = {"id": rid, "ok": False, "error": str(e)[:200]}
        sys.stdout.write(json.dumps(reply) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
