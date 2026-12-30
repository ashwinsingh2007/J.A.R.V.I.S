// Voice (TTS) and listening (STT) providers for the Live window: test a key, list voices, play a
// preview, transcribe a mic test. Keys are stored encrypted (config.js SECRET_KEYS) and never logged.
//
// What runs while you talk: the LiveKit voice speaks with Kokoro and hears with local Whisper; the
// classic voice speaks with Kokoro, ElevenLabs, Edge or the system voice (cfg.ttsEngine). Choosing one
// of those here sets it. The other providers are stored for now (liveTts, liveStt) and used by the
// tests and previews here; using them while talking comes next.
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('./config');
const { run, paths } = require('./util');

const SAMPLE = 'Hello, I’m Jarvis. How can I help?';
const T = (ms = 15000) => AbortSignal.timeout(ms);
const speechUrl = (cfg) => `http://127.0.0.1:${cfg.speechPort}/v1`;
const audio = (buf, mime) => ({ ok: true, mime, data: Buffer.from(buf).toString('base64') });
async function ok(r, what) {
  if (r.ok) return r;
  const body = (await r.text().catch(() => '')).slice(0, 160).replace(/\s+/g, ' ');
  throw new Error(r.status === 401 || r.status === 403 ? `${what} refused the key` : `${what}: HTTP ${r.status} ${body}`);
}
const lang = (l) => String(l || '').toLowerCase();
const base = (l) => (!l || l === 'hinglish' ? '' : String(l).split('-')[0].toLowerCase());

// Static voice lists where the provider has no list call.
const OPENAI_VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse'].map((v) => ({ id: v, name: v[0].toUpperCase() + v.slice(1), lang: 'multilingual' }));
const DEEPGRAM_VOICES = ['thalia', 'andromeda', 'helena', 'apollo', 'arcas', 'aries', 'amalthea', 'asteria', 'athena', 'atlas', 'aurora', 'callista', 'cora', 'cordelia', 'delia', 'draco', 'electra', 'harmonia', 'hera', 'hermes', 'hyperion', 'iris', 'janus', 'juno', 'jupiter', 'luna', 'mars', 'minerva', 'neptune', 'odysseus', 'ophelia', 'orion', 'orpheus', 'pandora', 'phoebe', 'pluto', 'saturn', 'selene', 'theia', 'vesta', 'zeus']
  .map((v) => ({ id: `aura-2-${v}-en`, name: v[0].toUpperCase() + v.slice(1), lang: 'en' }));
const KOKORO_VOICES = [['hf_alpha', 'Alpha', 'hi'], ['hf_beta', 'Beta', 'hi'], ['hm_omega', 'Omega', 'hi'], ['hm_psi', 'Psi', 'hi'],
  ['bm_george', 'George', 'en-GB'], ['bm_lewis', 'Lewis', 'en-GB'], ['bf_emma', 'Emma', 'en-GB'], ['bf_isabella', 'Isabella', 'en-GB'],
  ['am_michael', 'Michael', 'en-US'], ['am_adam', 'Adam', 'en-US'], ['af_heart', 'Heart', 'en-US'], ['af_bella', 'Bella', 'en-US'], ['af_nicole', 'Nicole', 'en-US']]
  .map(([id, name, l]) => ({ id, name, lang: l }));

// ---------- voice (TTS) ----------
// 'chrome' (Chrome's own voices) and 'kokoro-web' (Kokoro in the page) run in the window: the server
// only stores the choice.
const IN_PAGE = { async voices() { return []; }, async speak() { return { ok: false, message: 'This voice plays in the window.' }; } };
const TTS = {
  chrome: IN_PAGE,
  'kokoro-web': IN_PAGE,
  elevenlabs: {
    key: 'elevenLabsApiKey',
    async voices(k) {
      const r = await ok(await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': k }, signal: T() }), 'ElevenLabs');
      return ((await r.json()).voices || []).map((v) => ({ id: v.voice_id, name: v.name, lang: (v.labels && (v.labels.language || v.labels.accent)) || '', note: v.category === 'cloned' ? 'your clone' : v.category || '' }));
    },
    async speak(k, voice, text, speed, cfg = {}) {
      // Live replies use the fast Flash model (cfg.elevenLabsModel); the voice preview keeps Multilingual v2.
      const model = text === SAMPLE ? 'eleven_multilingual_v2' : (cfg.elevenLabsModel || 'eleven_flash_v2_5');
      const r = await ok(await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice || 'JBFqnCBsd6RMkjVDRZzb')}?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': k, 'content-type': 'application/json' }, body: JSON.stringify({ text, model_id: model, voice_settings: { speed } }), signal: T(30000) }), 'ElevenLabs');
      return audio(await r.arrayBuffer(), 'audio/mpeg');
    },
  },
  fish: {
    key: 'fishApiKey',
    async voices(k) {
      const get = async (q) => ((await (await ok(await fetch(`https://api.fish.audio/model?page_size=50${q}`, { headers: { authorization: `Bearer ${k}` }, signal: T() }), 'Fish Audio')).json()).items || []);
      const mine = await get('&self=true'), popular = await get('&sort_by=score&language=hi').catch(() => []);
      return [...mine.map((m) => ({ ...m, mine: true })), ...popular].map((m) => ({ id: m._id, name: m.title, lang: (m.languages || []).join(', '), note: m.mine ? 'yours' : 'library' }));
    },
    async speak(k, voice, text, speed) {
      const r = await ok(await fetch('https://api.fish.audio/v1/tts', { method: 'POST', headers: { authorization: `Bearer ${k}`, 'content-type': 'application/json', model: 's1' }, body: JSON.stringify({ text, reference_id: voice, format: 'mp3', prosody: { speed } }), signal: T(30000) }), 'Fish Audio');
      return audio(await r.arrayBuffer(), 'audio/mpeg');
    },
  },
  cartesia: {
    key: 'cartesiaApiKey',
    async voices(k) {
      const r = await ok(await fetch('https://api.cartesia.ai/voices?limit=100', { headers: { 'X-API-Key': k, 'Cartesia-Version': '2025-04-16' }, signal: T() }), 'Cartesia');
      const j = await r.json();
      return (Array.isArray(j) ? j : j.data || []).map((v) => ({ id: v.id, name: v.name, lang: v.language || '', note: v.is_owner ? 'yours' : '' }));
    },
    async speak(k, voice, text, speed) {
      const r = await ok(await fetch('https://api.cartesia.ai/tts/bytes', { method: 'POST', headers: { 'X-API-Key': k, 'Cartesia-Version': '2025-04-16', 'content-type': 'application/json' },
        body: JSON.stringify({ model_id: 'sonic-2', transcript: text, voice: { mode: 'id', id: voice }, output_format: { container: 'mp3', sample_rate: 44100, bit_rate: 128000 }, speed: speed > 1.1 ? 'fast' : speed < 0.9 ? 'slow' : 'normal' }), signal: T(30000) }), 'Cartesia');
      return audio(await r.arrayBuffer(), 'audio/mpeg');
    },
  },
  deepgram: {
    key: 'deepgramApiKey',
    async voices(k) { await ok(await fetch('https://api.deepgram.com/v1/projects', { headers: { authorization: `Token ${k}` }, signal: T() }), 'Deepgram'); return DEEPGRAM_VOICES; },
    async speak(k, voice, text) {
      const r = await ok(await fetch(`https://api.deepgram.com/v1/speak?model=${encodeURIComponent(voice)}&encoding=mp3`, { method: 'POST', headers: { authorization: `Token ${k}`, 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal: T(30000) }), 'Deepgram');
      return audio(await r.arrayBuffer(), 'audio/mpeg');
    },
  },
  openai: {
    key: 'openaiApiKey',
    async voices(k) { await ok(await fetch('https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${k}` }, signal: T() }), 'OpenAI'); return OPENAI_VOICES; },
    async speak(k, voice, text, speed) {
      const r = await ok(await fetch('https://api.openai.com/v1/audio/speech', { method: 'POST', headers: { authorization: `Bearer ${k}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice, input: text, speed, response_format: 'mp3' }), signal: T(30000) }), 'OpenAI');
      return audio(await r.arrayBuffer(), 'audio/mpeg');
    },
  },
  google: {
    key: 'googleCloudApiKey',
    async voices(k) {
      const r = await ok(await fetch(`https://texttospeech.googleapis.com/v1/voices?key=${encodeURIComponent(k)}`, { signal: T() }), 'Google Cloud');
      return ((await r.json()).voices || []).map((v) => ({ id: `${v.languageCodes[0]}|${v.name}`, name: v.name, lang: v.languageCodes[0], note: /Chirp|Neural2|Studio/.test(v.name) ? 'natural' : '' }));
    },
    async speak(k, voice, text, speed) {
      const [languageCode, name] = voice.split('|');
      const r = await ok(await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(k)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: { text }, voice: { languageCode, name }, audioConfig: { audioEncoding: 'MP3', speakingRate: speed } }), signal: T(30000) }), 'Google Cloud');
      return audio(Buffer.from((await r.json()).audioContent || '', 'base64'), 'audio/mpeg');
    },
  },
  azure: {
    key: 'azureSpeechKey', region: true,
    async voices(k, cfg) {
      const r = await ok(await fetch(`https://${cfg.azureSpeechRegion}.tts.speech.microsoft.com/cognitiveservices/voices/list`, { headers: { 'Ocp-Apim-Subscription-Key': k }, signal: T() }), 'Azure Speech');
      return (await r.json()).map((v) => ({ id: v.ShortName, name: `${v.LocalName} (${v.Locale})`, lang: v.Locale, note: v.VoiceType === 'Neural' ? 'neural' : '' }));
    },
    async speak(k, voice, text, speed, cfg) {
      const loc = voice.split('-').slice(0, 2).join('-');
      const ssml = `<speak version="1.0" xml:lang="${loc}"><voice name="${voice}"><prosody rate="${Math.round((speed - 1) * 100)}%">${text.replace(/[<&>]/g, '')}</prosody></voice></speak>`;
      const r = await ok(await fetch(`https://${cfg.azureSpeechRegion}.tts.speech.microsoft.com/cognitiveservices/v1`, { method: 'POST', headers: { 'Ocp-Apim-Subscription-Key': k, 'content-type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3', 'User-Agent': 'jarvis' }, body: ssml, signal: T(30000) }), 'Azure Speech');
      return audio(await r.arrayBuffer(), 'audio/mpeg');
    },
  },
  edge: {
    async voices() {
      if (!fs.existsSync(paths.edgeTTS)) throw new Error('edge-tts isn’t installed (run ./setup.sh)');
      const r = await run(paths.edgeTTS, ['--list-voices'], { timeout: 20000 });
      return r.out.split('\n').map((l) => /^(\S+-\S+Neural)\s+(\S+)/.exec(l)).filter(Boolean).map((m) => ({ id: m[1], name: m[1].replace(/Neural$/, ''), lang: m[1].split('-').slice(0, 2).join('-'), note: m[2] }));
    },
    async speak(_k, voice, text, speed) {
      const out = path.join(os.tmpdir(), `jarvis-edge-${process.pid}.mp3`);
      const r = await run(paths.edgeTTS, ['--voice', voice, '--rate', `${speed >= 1 ? '+' : ''}${Math.round((speed - 1) * 100)}%`, '--text', text, '--write-media', out], { timeout: 30000 });
      if (r.code !== 0 || !fs.existsSync(out)) throw new Error(r.err || 'edge-tts failed');
      const b = fs.readFileSync(out); fs.rmSync(out, { force: true }); return audio(b, 'audio/mpeg');
    },
  },
  system: {
    async voices() {
      if (process.platform === 'darwin') {
        const r = await run('/usr/bin/say', ['-v', '?'], { timeout: 5000 });
        return r.out.split('\n').map((l) => /^(.+?)\s+([a-z]{2}_[A-Z]{2})\s+#/.exec(l)).filter(Boolean).filter((m) => /^(en|hi)_/.test(m[2])).map((m) => ({ id: m[1].trim(), name: m[1].trim(), lang: m[2] }));
      }
      if (process.platform === 'win32') {
        const r = await run('powershell', ['-NoProfile', '-Command', 'Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | % { $_.VoiceInfo.Name + "|" + $_.VoiceInfo.Culture }'], { timeout: 15000 });
        return r.out.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [n, c] = l.split('|'); return { id: n, name: n, lang: c }; });
      }
      return [];
    },
    async speak(_k, voice, text, speed) {
      const out = path.join(os.tmpdir(), `jarvis-say-${process.pid}.wav`);
      if (process.platform === 'darwin') await run('/usr/bin/say', ['-v', voice, '-r', String(Math.round(180 * speed)), '-o', out, '--data-format=LEI16@22050', text], { timeout: 30000 });
      else if (process.platform === 'win32') await run('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SelectVoice(${JSON.stringify(voice)}); $s.Rate = ${Math.round((speed - 1) * 10)}; $s.SetOutputToWaveFile(${JSON.stringify(out)}); $s.Speak(${JSON.stringify(text)}); $s.Dispose()`], { timeout: 30000 });
      if (!fs.existsSync(out)) throw new Error('The system voice made no sound');
      const b = fs.readFileSync(out); fs.rmSync(out, { force: true }); return audio(b, 'audio/wav');
    },
  },
  kokoro: {
    async voices(_k, cfg) {
      const r = await fetch(`${speechUrl(cfg)}/models`, { signal: T(3000) }).catch(() => null);
      return KOKORO_VOICES.map((v) => ({ ...v, note: r && r.ok ? 'on this computer' : 'on this computer (starts with Jarvis)' }));
    },
    async speak(_k, voice, text, speed, cfg) {
      const r = await fetch(`${speechUrl(cfg)}/audio/speech`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'speaches-ai/Kokoro-82M-v1.0-ONNX', voice, input: text, speed, response_format: 'mp3' }), signal: T(60000) }).catch(() => null);
      if (!r || !r.ok) throw new Error('The local voice isn’t running yet. It starts with Jarvis (./setup.sh installs it).');
      return audio(await r.arrayBuffer(), 'audio/mpeg');
    },
  },
};

// ---------- listening (STT) ----------
// Each takes a recorded clip (webm/opus) and a language: a BCP-47 tag, 'hinglish', or '' to detect it.
// A clip is WebM (the Test button's recording) or WAV (an utterance from Mic or Live): named and typed by what it is.
// Known names (vocab.js) for the providers that take a vocabulary: Whisper's prompt, Deepgram's key terms,
// AssemblyAI's word boost, Google's phrases. Product names and wake words only; no folder names.
const names = (cfg) => require('./vocab').sttNames(cfg || C.load());
// Whisper takes the prompt as text that came before: a plain sentence of names (a "Names:" label leaked into
// transcripts), and it spells them right (Signalyst, CalPal).
const sayPrompt = (l, cfg) => [l === 'hinglish' ? 'Hinglish: Hindi and English mixed, in Latin letters.' : '', `${names(cfg).slice(0, 12).join(', ')}.`].filter(Boolean).join(' ');
const isWav = (buf) => buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF';
const form = (buf, name, fields) => { const wav = isWav(buf); const f = new FormData(); f.append('file', new Blob([buf], { type: wav ? 'audio/wav' : 'audio/webm' }), wav ? name.replace(/\.webm$/, '.wav') : name); for (const [k, v] of Object.entries(fields)) if (v) f.append(k, v); return f; };
// 'chrome' (Chrome's own speech recognition) and 'whisper-web' (Whisper in the page) run in the window.
const STT = {
  chrome: null,
  'whisper-web': null,
  deepgram: {
    key: 'deepgramApiKey',
    async hear(k, buf, l, cfg) {
      const q = !l || l === 'hinglish' ? 'language=multi' : `language=${encodeURIComponent(l)}`;
      const kt = /^en/.test(l || '') ? names(cfg).map((w) => `&keyterm=${encodeURIComponent(w)}`).join('') : '';   // key terms: English models
      const r = await ok(await fetch(`https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&${q}${kt}`, { method: 'POST', headers: { authorization: `Token ${k}`, 'content-type': isWav(buf) ? 'audio/wav' : 'audio/webm' }, body: buf, signal: T(30000) }), 'Deepgram');
      const j = await r.json(); return ((((j.results || {}).channels || [])[0] || {}).alternatives || [{}])[0].transcript || '';
    },
  },
  elevenlabs: {
    key: 'elevenLabsApiKey',
    async hear(k, buf, l) {
      const r = await ok(await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': k }, body: form(buf, 'clip.webm', { model_id: 'scribe_v1', language_code: l === 'hinglish' ? 'hi' : base(l) }), signal: T(30000) }), 'ElevenLabs Scribe');
      return (await r.json()).text || '';
    },
  },
  openai: {
    key: 'openaiApiKey',
    async hear(k, buf, l, cfg) {
      const r = await ok(await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { authorization: `Bearer ${k}` }, body: form(buf, 'clip.webm', { model: 'gpt-4o-mini-transcribe', language: l === 'hinglish' ? '' : base(l), prompt: sayPrompt(l, cfg) }), signal: T(30000) }), 'OpenAI');
      return (await r.json()).text || '';
    },
  },
  // Groq: Whisper large-v3 turbo, very fast, free tier with rate limits.
  groq: {
    key: 'groqApiKey',
    async hear(k, buf, l, cfg) {
      const r = await ok(await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { authorization: `Bearer ${k}` }, body: form(buf, 'clip.webm', { model: 'whisper-large-v3-turbo', response_format: 'json', language: l === 'hinglish' || !l ? '' : base(l), prompt: sayPrompt(l, cfg) }), signal: T(30000) }), 'Groq');
      return (await r.json()).text || '';
    },
  },
  assemblyai: {
    key: 'assemblyaiApiKey',
    async hear(k, buf, l, cfg) {
      const up = await ok(await fetch('https://api.assemblyai.com/v2/upload', { method: 'POST', headers: { authorization: k }, body: buf, signal: T(30000) }), 'AssemblyAI');
      const { upload_url } = await up.json();
      const job = await (await ok(await fetch('https://api.assemblyai.com/v2/transcript', { method: 'POST', headers: { authorization: k, 'content-type': 'application/json' }, body: JSON.stringify({ audio_url: upload_url, word_boost: names(cfg), boost_param: 'default', ...(l && l !== 'hinglish' ? { language_code: base(l) } : { language_detection: true }) }), signal: T() }), 'AssemblyAI')).json();
      for (let i = 0; i < 40; i++) {
        await new Promise((res) => setTimeout(res, 1000));
        const j = await (await fetch(`https://api.assemblyai.com/v2/transcript/${job.id}`, { headers: { authorization: k }, signal: T() })).json();
        if (j.status === 'completed') return j.text || '';
        if (j.status === 'error') throw new Error(j.error || 'AssemblyAI failed');
      }
      throw new Error('AssemblyAI took too long');
    },
  },
  google: {
    key: 'googleCloudApiKey',
    async hear(k, buf, l, cfg) {
      const r = await ok(await fetch(`https://speech.googleapis.com/v1/speech:recognize?key=${encodeURIComponent(k)}`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ config: { encoding: 'WEBM_OPUS', sampleRateHertz: 48000, languageCode: l === 'hinglish' ? 'hi-IN' : l || 'en-US', alternativeLanguageCodes: l === 'hinglish' ? ['en-IN'] : [], speechContexts: [{ phrases: names(cfg) }] }, audio: { content: Buffer.from(buf).toString('base64') } }), signal: T(30000) }), 'Google Cloud');
      return ((await r.json()).results || []).map((x) => x.alternatives[0].transcript).join(' ');
    },
  },
  whisper: {
    async hear(_k, buf, l, cfg) {
      const r = await fetch(`${speechUrl(cfg)}/audio/transcriptions`, { method: 'POST', body: form(buf, isWav(buf) ? 'clip.wav' : 'clip.webm', { model: 'Systran/faster-whisper-tiny.en', prompt: sayPrompt('', cfg) }), signal: T(60000) }).catch(() => null);
      if (!r || !r.ok) throw new Error('Local Whisper isn’t running yet. It starts with Jarvis (./setup.sh installs it).');
      return (await r.json()).text || '';
    },
  },
};

// ---------- ready-made voices (speech to speech) ----------
const REALTIME = {
  'gemini-live': { key: 'geminiApiKey', async test(k) { await ok(await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': k }, signal: T() }), 'Gemini'); return 'Gemini key works.'; } },
  'openai-realtime': { key: 'openaiApiKey', async test(k) { await ok(await fetch('https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${k}` }, signal: T() }), 'OpenAI'); return 'OpenAI key works.'; } },
  'elevenlabs-agents': { key: 'elevenLabsApiKey', async test(k) { await ok(await fetch('https://api.elevenlabs.io/v1/convai/agents?page_size=5', { headers: { 'xi-api-key': k }, signal: T() }), 'ElevenLabs'); return 'ElevenLabs key works.'; } },
  hume: { key: 'humeApiKey', async test(k) { await ok(await fetch('https://api.hume.ai/v0/evi/configs?page_size=1', { headers: { 'X-Hume-Api-Key': k }, signal: T() }), 'Hume'); return 'Hume key works.'; } },
};
async function realtimeTest(id, values = {}) {
  const p = REALTIME[id]; if (!p) return { ok: false, message: 'Unknown voice' };
  const k = values[p.key] || C.load()[p.key];
  if (!k) return { ok: false, message: 'Paste an API key first.' };
  try { return { ok: true, message: await p.test(k) }; } catch (e) { return { ok: false, message: e.message }; }
}

const SECRET = new Set(['groqApiKey', 'humeApiKey', 'elevenLabsApiKey', 'fishApiKey', 'cartesiaApiKey', 'deepgramApiKey', 'openaiApiKey', 'googleCloudApiKey', 'azureSpeechKey', 'assemblyaiApiKey']);
function keyFor(p, values, cfg) { const k = p.key; return !k ? '' : (values[k] || cfg[k] || ''); }

async function voices(id, values = {}) {
  const p = TTS[id]; if (!p) return { ok: false, message: 'Unknown voice provider' };
  const cfg = { ...C.load(), ...(values.azureSpeechRegion ? { azureSpeechRegion: values.azureSpeechRegion } : {}) };
  const k = keyFor(p, values, cfg);
  if (p.key && !k) return { ok: false, message: 'Paste an API key first.' };
  if (p.region && !cfg.azureSpeechRegion) return { ok: false, message: 'Type your Azure region first, e.g. centralindia.' };
  try {
    const list = await p.voices(k, cfg);
    list.sort((a, b) => String(a.lang).localeCompare(String(b.lang)) || String(a.name).localeCompare(String(b.name)));
    return { ok: true, voices: list.slice(0, 1500), message: `${list.length} voice${list.length === 1 ? '' : 's'}${p.key ? ' · key works' : ''}` };
  } catch (e) { return { ok: false, message: e.message }; }
}
async function preview(id, voice, speed = 1, values = {}) {
  const p = TTS[id]; if (!p) return { ok: false, message: 'Unknown voice provider' };
  const cfg = { ...C.load(), ...(values.azureSpeechRegion ? { azureSpeechRegion: values.azureSpeechRegion } : {}) };
  try { return await p.speak(keyFor(p, values, cfg), voice, SAMPLE, Math.max(0.5, Math.min(2, +speed || 1)), cfg); } catch (e) { return { ok: false, message: e.message }; }
}
// Raw 24 kHz 16-bit mono PCM (what the LiveKit agent plays), straight from the providers that offer it.
const PCM = {
  elevenlabs: async (k, voice, text, speed, cfg) => Buffer.from(await (await ok(await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice || 'JBFqnCBsd6RMkjVDRZzb')}?output_format=pcm_24000`, { method: 'POST', headers: { 'xi-api-key': k, 'content-type': 'application/json' }, body: JSON.stringify({ text, model_id: cfg.elevenLabsModel || 'eleven_flash_v2_5', voice_settings: { speed } }), signal: T(30000) }), 'ElevenLabs')).arrayBuffer()),
  openai: async (k, voice, text, speed) => Buffer.from(await (await ok(await fetch('https://api.openai.com/v1/audio/speech', { method: 'POST', headers: { authorization: `Bearer ${k}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: voice || 'alloy', input: text, speed, response_format: 'pcm' }), signal: T(30000) }), 'OpenAI')).arrayBuffer()),
  fish: async (k, voice, text, speed) => Buffer.from(await (await ok(await fetch('https://api.fish.audio/v1/tts', { method: 'POST', headers: { authorization: `Bearer ${k}`, 'content-type': 'application/json', model: 's1' }, body: JSON.stringify({ text, reference_id: voice, format: 'pcm', sample_rate: 24000, prosody: { speed } }), signal: T(30000) }), 'Fish Audio')).arrayBuffer()),
};
/** A voice the server speaks as MP3/WAV (Edge, Cartesia, Deepgram, Google, Azure, the system voice):
 *  LiveKit takes raw 24 kHz audio, so it is decoded with PyAV, which LiveKit Agents already installs. */
const decodable = (id) => !!TTS[id] && TTS[id] !== IN_PAGE && !PCM[id] && id !== 'kokoro';
function toPcm24k(buf) {
  const py = path.join(__dirname, '..', '..', 'voice', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const code = 'import av,sys,io\nc=av.open(io.BytesIO(sys.stdin.buffer.read()))\nr=av.AudioResampler(format="s16",layout="mono",rate=24000)\nfor f in c.decode(audio=0):\n  for o in r.resample(f): sys.stdout.buffer.write(bytes(o.planes[0])[:o.samples*2])\nfor o in r.resample(None): sys.stdout.buffer.write(bytes(o.planes[0])[:o.samples*2])\n';
  return new Promise((resolve, reject) => {
    const p = require('child_process').spawn(py, ['-c', code], { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [], err = [];
    p.stdout.on('data', (d) => out.push(d)); p.stderr.on('data', (d) => err.push(d));
    p.on('error', reject);
    p.on('close', (c) => (c === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`couldn't decode the voice's audio: ${Buffer.concat(err).toString().trim().split('\n').pop() || c}`))));
    p.stdin.end(buf);
  });
}
/** For the LiveKit engine: which of the saved choices it can use itself (else the local Whisper/Kokoro). */
function forLiveKit(cfg = C.load()) {
  const t = cfg.liveTts || {}, s = cfg.liveStt || {};
  const keyOk = TTS[t.provider] && (!TTS[t.provider].key || keyFor(TTS[t.provider], {}, cfg));
  const tts = (PCM[t.provider] || decodable(t.provider)) && keyOk ? t.provider : '';
  const stt = STT[s.provider] && STT[s.provider].key && keyFor(STT[s.provider], {}, cfg) ? s.provider : '';
  const name = (id, list) => ({ chrome: 'Chrome', kokoro: 'Kokoro', whisper: 'local Whisper' }[id] || (list[id] && list[id].label) || id || 'Chrome');
  // Chrome's voice: the window speaks LiveKit's replies with it (windowVoice).
  const windowVoice = !tts && (t.provider || 'chrome') === 'chrome';
  return { tts, stt, windowVoice,
    ttsNote: tts || windowVoice || t.provider === 'kokoro' ? '' : `${name(t.provider, TTS)} can't run inside LiveKit, so it speaks with Kokoro`,
    sttNote: stt || s.provider === 'whisper' ? '' : `${name(s.provider, STT)} runs only in the window, so LiveKit listens with local Whisper` };
}
/** The same as pcmSay, as a stream of raw 24 kHz audio while it is made (ElevenLabs, OpenAI): the agent
 *  can start playing the first part of a sentence before the rest exists. null: this voice can't stream. */
async function pcmStream(text, speed) {
  const cfg = C.load(), t = cfg.liveTts || {}, k = keyFor(TTS[t.provider] || {}, {}, cfg), sp = Math.max(0.5, Math.min(2, +speed || +t.speed || 1));
  if (t.provider === 'elevenlabs' && k) {
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceFor('elevenlabs', t.voice))}/stream?output_format=pcm_24000&optimize_streaming_latency=2`, { method: 'POST', headers: { 'xi-api-key': k, 'content-type': 'application/json' }, body: JSON.stringify({ text: String(text).slice(0, 2000), model_id: cfg.elevenLabsModel || 'eleven_flash_v2_5', voice_settings: { speed: sp } }), signal: T(30000) });
    return (await ok(r, 'ElevenLabs')).body;
  }
  if (t.provider === 'openai' && k) {
    const r = await fetch('https://api.openai.com/v1/audio/speech', { method: 'POST', headers: { authorization: `Bearer ${k}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: voiceFor('openai', t.voice), input: String(text).slice(0, 2000), speed: sp, response_format: 'pcm' }), signal: T(30000) });
    return (await ok(r, 'OpenAI')).body;
  }
  return null;
}
async function pcmSay(text, speed) {
  const cfg = C.load(), t = cfg.liveTts || {}, p = TTS[t.provider];
  if (!PCM[t.provider]) {   // MP3/WAV from the server's own voice, decoded for LiveKit
    const r = await say(t.provider, t.voice, String(text).slice(0, 2000), Math.max(0.5, Math.min(2, +speed || +t.speed || 1)));
    if (!r.ok) throw new Error(r.message || 'the voice failed');
    return toPcm24k(Buffer.from(r.data, 'base64'));
  }
  return PCM[t.provider](keyFor(p, {}, cfg), voiceFor(t.provider, t.voice), String(text).slice(0, 2000), Math.max(0.5, Math.min(2, +speed || +t.speed || 1)), cfg);
}

/** A saved voice that belongs to another provider (a Chrome voice name after switching to ElevenLabs): that
 *  provider's default voice instead, so it never fails on "invalid ID". */
const DEFAULT_VOICE = { elevenlabs: 'JBFqnCBsd6RMkjVDRZzb', openai: 'alloy' };
function voiceFor(id, voice) {
  const v = String(voice || '');
  if (id === 'elevenlabs') return /^[A-Za-z0-9]{16,32}$/.test(v) ? v : DEFAULT_VOICE.elevenlabs;
  if (id === 'openai') return /^[a-z]+$/.test(v) ? v : DEFAULT_VOICE.openai;
  if (id === 'fish') return /^[a-f0-9]{24,40}$/i.test(v) ? v : undefined;
  return v;
}

/** One reply sentence in the chosen voice, for the window to play (the Custom voice engine). */
async function say(id, voice, text, speed = 1) {
  const p = TTS[id]; if (!p) return { ok: false, message: 'Unknown voice provider' };
  voice = voiceFor(id, voice);
  const cfg = C.load(), k = keyFor(p, {}, cfg);
  if (p.key && !k) return { ok: false, message: 'No key saved for this voice.' };
  try { return { ...(await p.speak(k, voice, String(text).slice(0, 1200), Math.max(0.5, Math.min(2, +speed || 1)), cfg)), voiceUsed: voice }; } catch (e) { return { ok: false, message: e.message }; }
}
async function hear(id, base64, language, values = {}) {
  const p = STT[id]; if (!p) return { ok: false, message: 'This one is tested in the window.' };
  const cfg = C.load(), k = keyFor(p, values, cfg);
  if (p.key && !k) return { ok: false, message: 'Paste an API key first.' };
  try {
    const text = await p.hear(k, Buffer.from(String(base64 || ''), 'base64'), language, cfg);
    return { ok: true, text: text.trim() || '(heard nothing)' };
  } catch (e) { return { ok: false, message: e.message }; }
}

/** Store keys (encrypted) and the choices. A provider the running voice can use is applied to it. */
function save(values = {}) {
  const patch = {};
  for (const [k, v] of Object.entries(values)) if (SECRET.has(k) && String(v || '').trim()) patch[k] = String(v).trim();
  if (values.realtime && REALTIME[values.realtime.provider]) patch.liveRealtime = { provider: values.realtime.provider, agent: String(values.realtime.agent || '').slice(0, 120) };
  if (values.azureSpeechRegion) patch.azureSpeechRegion = String(values.azureSpeechRegion).trim().slice(0, 40);
  if (values.tts && TTS[values.tts.provider]) {
    const t = { provider: values.tts.provider, voice: String(values.tts.voice || '').slice(0, 200), speed: Math.max(0.5, Math.min(2, +values.tts.speed || 1)), lang: String(values.tts.lang || '').slice(0, 20) };
    patch.liveTts = t;
    const engine = { kokoro: 'kokoro', elevenlabs: 'elevenlabs', edge: 'edge', system: 'native' }[t.provider];
    if (engine) patch.ttsEngine = engine;
    if (t.voice) Object.assign(patch, { kokoro: { kokoroVoice: t.voice, kokoroSpeed: t.speed }, elevenlabs: { elevenLabsVoiceId: t.voice }, edge: { edgeVoice: t.voice }, system: { nativeVoice: t.voice } }[t.provider] || {});
  }
  if (values.stt && (values.stt.provider in STT || values.stt.provider === 'system')) {
    const gain = Number(values.stt.gain);
    patch.liveStt = { provider: values.stt.provider, lang: String(values.stt.lang || '').slice(0, 20), mic: String(values.stt.mic || '').slice(0, 200), gain: [1, 1.5, 2, 3].includes(gain) ? gain : 1,
      sens: ['normal', 'high', 'max'].includes(values.stt.sens) ? values.stt.sens : 'high', ns: values.stt.sens === 'max' ? values.stt.ns !== false : true };
  }
  C.save(patch);
  return true;
}
/** Which keys are stored (never the keys themselves). */
function keysSaved(cfg) { return Object.fromEntries([...SECRET].map((k) => [k, !!cfg[k]])); }

module.exports = { TTS, STT, REALTIME, SAMPLE, voices, preview, say, hear, forLiveKit, pcmSay, pcmStream, voiceFor, realtimeTest, save, keysSaved };
