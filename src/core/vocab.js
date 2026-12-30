// The names Jarvis should expect to hear: its own, the tools it talks about, and the user's projects
// (folder names under ~/Projects). The brain gets them to make sense of misheard words, and speech-to-text
// providers that take a vocabulary (Whisper's prompt, Deepgram's keywords, AssemblyAI's word boost) get
// them too.
const fs = require('fs');
const os = require('os');
const path = require('path');

const FIXED = ['Jarvis', 'DeskBridge', 'CareerTap', 'Signalyst', 'CalPal', 'LiveKit', 'Kokoro', 'ElevenLabs', 'Groq', 'Deepgram',
  'Claude', 'Claude Code', 'Codex', 'Gemini', 'Haiku', 'Sonnet', 'Opus', 'OpenRouter', 'Ollama', 'GitHub', 'Gmail', 'iTerm', 'YouTube'];

function projectNames() {
  const out = [];
  for (const base of ['Projects', 'Projects/personal']) {
    try { for (const n of fs.readdirSync(path.join(os.homedir(), base))) { const w = n.replace(/[-_]/g, ' '); if (!n.startsWith('.') && !/\.\w{2,4}$/.test(n) && !/\d/.test(w) && w.split(' ').length <= 3) out.push(w); } } catch {}
  }
  return out;
}

/** Known names, most useful first, without repeats (case ignored). */
function knownNames(cfg = {}, max = 80) {
  const seen = new Set(), out = [];
  for (const w of [...FIXED, ...(cfg.wakeWords || []).map((w) => w[0].toUpperCase() + w.slice(1)), ...projectNames()]) {
    const k = String(w).toLowerCase(); if (!k || seen.has(k)) continue; seen.add(k); out.push(w);
    if (out.length >= max) break;
  }
  return out;
}

/** For cloud speech-to-text: the product names and wake words only (not the user's folder names). */
function sttNames(cfg = {}) { return knownNames({ wakeWords: cfg.wakeWords || [] }, 200).filter((w) => FIXED.includes(w) || (cfg.wakeWords || []).some((x) => x.toLowerCase() === w.toLowerCase())); }

module.exports = { knownNames, sttNames, FIXED };
