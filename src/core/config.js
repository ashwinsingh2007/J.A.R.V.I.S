// Runtime configuration: ~/.jarvis/config.json over the defaults below.
// Secrets (API keys, bot tokens) are encrypted with a key the OS keeps (secrets.js).
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = os.homedir();
const STATE_DIR = process.env.JARVIS_STATE_DIR || path.join(HOME, '.jarvis');
const CONFIG_FILE = path.join(STATE_DIR, 'config.json');
const SECRET_KEYS = new Set(['anthropicApiKey', 'geminiApiKey', 'elevenLabsApiKey', 'telegramToken', 'openaiApiKey', 'deskbridgeToken', 'deskbridgeJarvisToken', 'groqApiKey', 'openrouterApiKey', 'customApiKey', 'fishApiKey', 'cartesiaApiKey', 'deepgramApiKey', 'googleCloudApiKey', 'azureSpeechKey', 'assemblyaiApiKey', 'humeApiKey']);
const { SCOPED, PROFILE, assistantOf, exists } = require('./assistants');

const DEFAULTS = {
  onboarded: false,
  userName: '',
  honorific: 'sir',
  theme: 'jarvis',                // jarvis | terminal | neon | stark | minimal | glass, or one in themes.css
  themeMode: 'dark',              // dark | light | system
  webPort: 8620,                  // the web app, on 127.0.0.1 (a fixed port, so Chrome keeps the mic permission)
  liveLook: 'classic',            // design theme, MeetInk's: classic | liquid | neon | … (live.js LOOKS)
  liveAccent: 'theme',            // accent colour: theme (the design theme's own) or one of live.js ACCENTS
  liveHud: 'original',            // HUD style: original | cloud | fluid | glow | core
  liveQuiet: false,               // Live: cards only, no spoken notes when a session finishes or asks
  liveBrains: ['claude-code'],    // Live: the brains turned on (live-brains.js); liveBrain is the default
  liveConnect: {},                // Live: how each brain is reached: { gemini: { command, endpoint }, deskbridge: { url } }
  liveFrontline: 'nano',          // who talks to you (live-brains.js FRONTLINE): Chrome's Gemini Nano first
  liveFrontlineChosen: false,     // the person picked the speech brain themselves (else the first that works is used)
  liveVoiceMode: 'own',           // voice: 'ready' (Gemini Live / OpenAI Realtime) or 'own' (listening, frontline, voice)
  liveBrain: 'claude-code',       // the brain picked in onboarding: claude-code | gemini | codex | opencode | hermes | openclaw | mix
  wakeWords: ['jarvis', 'jervis', 'jarvus', 'jar vis'],
  assistant: 'jarvis',            // which assistant is in use: jarvis | friday | karen | edith | vision (assistants.js)
  assistantSettings: {},          // the user's own changes, per assistant: { friday: { model: 'sonnet', persona: '…' } }
  customAssistants: {},           // assistants the user made: { coach: { name, tier, about, needs, hello, persona, settings } }

  // Brain: "auto" picks Claude Code, then the Anthropic API, then Gemini, then Ollama.
  brainProvider: 'auto',          // auto | claude-code | anthropic | gemini | ollama | reactor
  reactorModel: '',               // with brainProvider reactor: a model over the agent's profile's (Speech brain › Gemini CLI)
  reactorAgent: '',               // with brainProvider reactor: the Reactor agent (~/.jarvis/reactor.json) this assistant runs on
  model: 'sonnet',                // Claude Code model alias
  effort: 'low',
  agentModel: 'opus',             // model for the background worker
  worker: 'claude-code',          // the background worker when the brain isn't Claude Code: claude-code | off
  screenControl: true,
  greetOnStart: true,             // "Online, sir. Say wake up when you need me." at start
  autoHide: true,                 // HOME hides its panels after a few idle seconds, leaving the reactor
  morningBriefing: true,          // briefing on the first "wake up" of the morning
  checkIns: 'sometimes',          // proactive check-ins while awake and quiet: off | sometimes (~3 h) | often (~90 min)            // agents may use Mac apps outside Chrome (Accessibility, mouse, keyboard), after asking
  anthropicApiKey: '',
  anthropicModel: 'claude-sonnet-5-5',
  geminiApiKey: '',
  geminiModel: 'gemini-flash-latest', // Google's alias for the newest Flash model
  ollamaUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'llama3.2',

  // Voice: livekit (LiveKit Agents: Whisper, LiveKit's turn detector, Kokoro, talk over it to interrupt; see voice/)
  // or classic (the Swift ears and the speaker below). livekit falls back to classic until ./setup.sh has installed it.
  voiceEngine: 'livekit',
  speechPort: 8611,               // Speaches (the voice's speech to text and Kokoro), on 127.0.0.1

  // Ears
  sttEngine: 'apple',             // apple (on-device) | elevenlabs (Scribe realtime)
  speechLocale: 'en-US',
  appleSpeech: 'instant',         // instant (classic dictation, word by word) | accurate (SpeechAnalyzer, ~1 s updates)
  commandSilenceSeconds: 1.5,
  pauseGraceSeconds: 6.0,
  endWords: ['over', 'over and out'],
  requireEndWord: false,
  echoCancel: 'auto',             // auto: only while JARVIS talks or music plays (saves about a quarter of a core) | always

  // Mouth
  ttsEngine: 'kokoro',            // kokoro | elevenlabs | edge | native
  kokoroVoice: 'bm_george',
  kokoroSpeed: 1.05,
  edgeVoice: 'en-GB-RyanNeural',
  nativeVoice: 'Daniel',
  elevenLabsApiKey: '',
  openaiApiKey: '',               // OpenAI: the frontline GPT model, and Codex
  openaiModel: 'gpt-5-mini',      // the model of an OpenAI-compatible frontline (OpenAI, Groq, OpenRouter, custom)
  groqApiKey: '',
  openrouterApiKey: '',
  customApiKey: '',
  customBaseUrl: '',
  // Live window voice providers (live-voice.js): keys, and the choices.
  fishApiKey: '', cartesiaApiKey: '', deepgramApiKey: '', googleCloudApiKey: '', azureSpeechKey: '', assemblyaiApiKey: '',
  azureSpeechRegion: '',
  humeApiKey: '',
  liveTts: { provider: 'chrome', voice: '', speed: 1, lang: '' },
  liveStt: { provider: 'chrome', lang: 'en-IN', mic: '', gain: 1, sens: 'high', ns: true },
  wakeOff: false,
  liveTalk: false,
  liveRightHidden: null,          // the activity panel on the right hidden (null: not chosen yet)
  hudChat: true,                  // Jarvis with chat (the conversation shows) or without (just the orb)                // the Live button: a conversation that stays on until it is turned off                 // Listening: Built-in, the window's wake word is switched off (the pill's ✕)
  liveRealtime: { provider: 'gemini-live', agent: '' },  // with liveVoiceMode 'ready'              // a custom OpenAI-compatible endpoint, e.g. https://host/v1
  deskbridgeToken: '',            // DeskBridge OAuth access token, for listing its sessions
  deskbridgeJarvisToken: '',      // DeskBridge Jarvis mode (deskbridge.js): from pairing, used only by the server
  deskbridgeFolder: '',
  liveEngine: 'custom',           // the voice engine: custom (the window hears and speaks) | livekit (LiveKit Agents on this Mac) | pipecat (coming)
  coreModel: 'sonnet',             // Jarvis's core (the background brain that does the real work): sonnet | opus | haiku
  confirmLevel: 'risky',          // what Jarvis asks before acting: always | risky (only the guardrails) | never
  guardrails: ['deleting files, data, emails or messages', 'deploying, pushing or publishing', 'sending a message, email or post to anyone', 'paying, buying or subscribing', 'quitting apps', 'cleaning files or freeing disk space', 'using your screen (moving the mouse or typing in apps)', 'changing security, privacy or permission settings', 'changing account settings', 'anything that can\'t be undone'],           // where Jarvis's agent tasks run through DeskBridge ('' = ~/Projects or home)
  elevenLabsVoiceId: 'JBFqnCBsd6RMkjVDRZzb',   // "George", British
  elevenLabsModel: 'eleven_flash_v2_5',
  maxSpokenSentences: 99,

  musicVolume: 0.3,
  voiceVolume: 1,                 // the agents' voice, 0 to 1 (the speaker button next to the mic)
  voiceMuted: false,              // muted: replies show as text only
  musicStation: 'lofi',
  radioCountry: 'IN',
  radioFavourites: [],
  // The Music view's YouTube playlist ({ id, title, artist }, names from YouTube's oEmbed), played by the
  // window's YouTube player. Starts with the user's song, then official uploads of similar hard rock.
  ytPlaylist: [   // the user's song, then one official upload each from 14 hard rock artists
    { id: 'eBlZbFQHtZc', title: 'Avengers: Doomsday OST - Back In Black', artist: 'Movies Music' },
    { id: 'pAgnJDJN4VA', title: 'Back In Black', artist: 'AC/DC' },
    { id: 'o1tj2zJ2Wvg', title: 'Welcome To The Jungle', artist: "Guns N' Roses" },
    { id: 'rY0WxgSXdEE', title: 'Another One Bites the Dust', artist: 'Queen' },
    { id: '0qanF-91aJo', title: 'Paranoid', artist: 'Black Sabbath' },
    { id: 'SwYN7mTi6HM', title: 'Jump', artist: 'Van Halen' },
    { id: '0UIB9Y4OFPs', title: 'Pour Some Sugar On Me', artist: 'Def Leppard' },
    { id: 'X4bgXH3sJ2Q', title: 'The Trooper', artist: 'Iron Maiden' },
    { id: 'lDK9QqIzhwk', title: "Livin' On A Prayer", artist: 'Bon Jovi' },
    { id: 'CD-E-LDc384', title: 'Enter Sandman', artist: 'Metallica' },
    { id: '4xmckWVPRaI', title: "We're Not Gonna Take It", artist: 'Twisted Sister' },
    { id: 'tMDFv5m18Pw', title: 'Crazy Train', artist: 'Ozzy Osbourne' },
    { id: '3mbvWn1EY6g', title: 'Ace Of Spades', artist: 'Motörhead' },
    { id: '9jK-NcRmVcw', title: 'The Final Countdown', artist: 'Europe' },
    { id: 'btPJPFnesV4', title: 'Eye Of The Tiger', artist: 'Survivor' },
  ],
  announceSessions: true,

  telegramToken: '',
  telegramChatId: 0,
  telegramVoiceReplies: true,

  // iMessage: JARVIS reads texts from these handles only (the user's own phone number or Apple ID email).
  imessageEnabled: false,
  imessageHandles: [],
};

const { encrypt, decrypt } = require('./secrets');

function readRaw() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; }
}

function writeRaw(json) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const sorted = Object.fromEntries(Object.keys(json).sort().map((k) => [k, json[k]]));
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(sorted, null, 2));
  try { fs.chmodSync(CONFIG_FILE, 0o600); } catch {}
}

/**
 * Before assistants, the brain, model and voice settings sat at the top level. They are the user's
 * own choices, so they become their changes to JARVIS.
 */
function migrate(raw) {
  if (raw.assistant) return false;
  const mine = {};
  for (const k of SCOPED) if (k in raw) { mine[k] = raw[k]; delete raw[k]; }
  raw.assistant = 'jarvis';
  raw.assistantSettings = { ...(raw.assistantSettings || {}), jarvis: { ...mine, ...((raw.assistantSettings || {}).jarvis || {}) } };
  return true;
}

/** The live config; asId reads it as that assistant would run, without switching to it. */
function load(asId) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const raw = readRaw();
  if (Object.keys(raw).length && migrate(raw)) writeRaw(raw);
  const cfg = { ...DEFAULTS };
  for (const [k, v] of Object.entries(raw)) cfg[k] = SECRET_KEYS.has(k) ? decrypt(v) : v;
  // The assistant's preset, then the user's own changes to it.
  if (asId) cfg.assistant = asId;
  if (!exists(cfg.assistant, cfg)) cfg.assistant = 'jarvis';
  const mine = (cfg.assistantSettings && typeof cfg.assistantSettings === 'object' && cfg.assistantSettings[cfg.assistant]) || {};
  const preset = assistantOf(cfg.assistant, cfg).settings || {};
  for (const k of SCOPED) {
    if (k in preset) cfg[k] = preset[k];
    if (k in mine) cfg[k] = mine[k];
  }
  // Older Swift-app values
  if (cfg.sttEngine === 'analyzer' || cfg.sttEngine === 'legacy') cfg.sttEngine = 'apple';
  if (String(cfg.nativeVoice).startsWith('com.apple.')) cfg.nativeVoice = 'Daniel';
  return sanitize(cfg);
}

const ENUMS = {
  brainProvider: ['auto', 'claude-code', 'anthropic', 'gemini', 'openai', 'ollama', 'reactor', 'nano'],
  voiceEngine: ['livekit', 'classic'],
  sttEngine: ['apple', 'elevenlabs'],
  appleSpeech: ['instant', 'accurate'],
  echoCancel: ['auto', 'always'],
  ttsEngine: ['kokoro', 'elevenlabs', 'edge', 'native'],
  effort: ['low', 'medium', 'high'],
  agentModel: ['opus', 'sonnet', 'haiku', 'fable', 'inherit'],
  worker: ['claude-code', 'off'],
  checkIns: ['off', 'sometimes', 'often'],
  theme: ['jarvis', 'terminal', 'neon', 'stark', 'minimal', 'glass', 'volt', 'midnight', 'forest', 'sunset', 'ivory', 'aurora', 'paper', 'cyberpunk', 'brutalist', 'neopop', 'clay', 'neumorphic', 'retro', 'swiss', 'material'],
  themeMode: ['dark', 'light', 'system'],
  liveLook: ['classic', 'liquid', 'neon', 'midnight', 'forest', 'paper', 'sunset', 'jarvis', 'stark', 'terminal', 'minimal', 'maximal', 'brutalist', 'neopop', 'neumorphic', 'clay', 'skeuo', 'retro', 'cyber', 'material', 'flat', 'swiss'],
  liveAccent: ['theme', 'clay', 'blue', 'magenta', 'indigo', 'green', 'sienna', 'coral', 'violet', 'jarvis'],
  liveHud: ['original', 'cloud', 'fluid', 'glow', 'core'],
  liveBrain: ['claude-code', 'gemini', 'codex', 'opencode', 'hermes', 'openclaw', 'deskbridge'],
  liveFrontline: ['nano', 'claude-code', 'gemini-cli', 'anthropic', 'openai', 'gemini', 'groq', 'openrouter', 'ollama', 'custom'],
  liveVoiceMode: ['own', 'ready'],
  confirmLevel: ['always', 'risky', 'never'],
  liveEngine: ['custom', 'livekit'],
};
const RANGES = {
  commandSilenceSeconds: [0.5, 15], pauseGraceSeconds: [1, 30], kokoroSpeed: [0.5, 2],
  musicVolume: [0, 1], voiceVolume: [0, 1], maxSpokenSentences: [1, 999],
};

/** Hand-edited or junk values fall back to something that works. */
function sanitize(cfg) {
  for (const [k, allowed] of Object.entries(ENUMS)) if (!allowed.includes(cfg[k])) cfg[k] = DEFAULTS[k];
  for (const [k, [lo, hi]] of Object.entries(RANGES)) {
    const n = Number(cfg[k]);
    cfg[k] = Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : DEFAULTS[k];
  }
  cfg.guardrails = (Array.isArray(cfg.guardrails) ? cfg.guardrails : DEFAULTS.guardrails).map((g) => String(g || '').trim().slice(0, 140)).filter(Boolean).slice(0, 25);
  if (!cfg.guardrails.length) cfg.guardrails = DEFAULTS.guardrails.slice();
  const chat = Number(cfg.telegramChatId);
  cfg.telegramChatId = Number.isSafeInteger(chat) ? chat : 0;
  cfg.imessageEnabled = cfg.imessageEnabled === true;
  cfg.imessageHandles = (Array.isArray(cfg.imessageHandles) ? cfg.imessageHandles : String(cfg.imessageHandles || '').split(','))
    .filter((h) => typeof h === 'string').map((h) => h.trim()).filter((h) => h && h.length <= 80).slice(0, 5);
  for (const k of ['honorific', 'model', 'anthropicModel', 'geminiModel', 'openaiModel', 'ollamaModel', 'ollamaUrl', 'speechLocale', 'kokoroVoice', 'edgeVoice', 'nativeVoice', 'elevenLabsVoiceId', 'elevenLabsModel']) {
    cfg[k] = typeof cfg[k] === 'string' && cfg[k].trim() ? cfg[k].trim() : DEFAULTS[k];
  }
  if (!/^https?:\/\/[^\s]+$/.test(cfg.ollamaUrl)) cfg.ollamaUrl = DEFAULTS.ollamaUrl;
  cfg.reactorModel = typeof cfg.reactorModel === 'string' && /^[\w.:\/-]{0,80}$/.test(cfg.reactorModel.trim()) ? cfg.reactorModel.trim() : '';
  cfg.reactorAgent = typeof cfg.reactorAgent === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(cfg.reactorAgent.trim()) ? cfg.reactorAgent.trim() : '';
  cfg.userName = typeof cfg.userName === 'string' ? cfg.userName.trim().slice(0, 40) : '';
  cfg.voiceMuted = cfg.voiceMuted === true;
  for (const k of ['assistantSettings', 'customAssistants']) if (!cfg[k] || typeof cfg[k] !== 'object' || Array.isArray(cfg[k])) cfg[k] = {};
  if (!cfg.liveConnect || typeof cfg.liveConnect !== 'object' || Array.isArray(cfg.liveConnect)) cfg.liveConnect = {};
  for (const k of ['liveTts', 'liveStt', 'liveRealtime']) if (!cfg[k] || typeof cfg[k] !== 'object' || Array.isArray(cfg[k])) cfg[k] = { ...DEFAULTS[k] };
  cfg.liveBrains = [...new Set((Array.isArray(cfg.liveBrains) ? cfg.liveBrains : []).filter((b) => ENUMS.liveBrain.includes(b)))];
  if (!cfg.liveBrains.includes(cfg.liveBrain)) cfg.liveBrains.unshift(cfg.liveBrain);
  for (const k of ['wakeWords', 'endWords']) {
    cfg[k] = Array.isArray(cfg[k]) ? cfg[k].filter((w) => typeof w === 'string' && w.trim()).map((w) => w.toLowerCase()) : DEFAULTS[k];
    if (k === 'wakeWords' && !cfg[k].length) cfg[k] = DEFAULTS[k];
  }
  return cfg;
}

/** Persist one or more keys. Secrets are encrypted at rest. An assistant's settings go to that assistant. */
function save(patch) {
  const raw = readRaw();
  migrate(raw);
  if (patch.customAssistants) raw.customAssistants = patch.customAssistants;
  if (patch.assistant && exists(patch.assistant, raw)) raw.assistant = patch.assistant;
  const who = exists(raw.assistant, raw) ? raw.assistant : 'jarvis';
  const preset = assistantOf(who, raw).settings || {};
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'assistant' || k === 'customAssistants') continue;
    if (SCOPED.includes(k)) putScoped(raw, who, preset, k, v);
    else raw[k] = SECRET_KEYS.has(k) ? encrypt(v) : v;
  }
  writeRaw(raw);
}

/** Only real changes are kept: a value that matches the preset is the preset. */
function putScoped(raw, id, preset, k, v) {
  raw.assistantSettings = raw.assistantSettings || {};
  const mine = { ...(raw.assistantSettings[id] || {}), [k]: v };
  if (k in preset ? JSON.stringify(v) === JSON.stringify(preset[k]) : JSON.stringify(v) === JSON.stringify(DEFAULTS[k])) delete mine[k];
  raw.assistantSettings[id] = mine;
}

/**
 * One assistant's brain, model, worker and voice (SCOPED keys), from the Agents tab. Works for any
 * assistant, not only the one in use. Values that don't fit are dropped.
 */
function saveSettings(id, patch) {
  const raw = readRaw();
  migrate(raw);
  if (!exists(id, raw)) return;
  const preset = assistantOf(id, raw).settings || {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (!SCOPED.includes(k) || k === 'wakeWords') continue;
    let ok;
    if (ENUMS[k]) ok = ENUMS[k].includes(v) ? v : undefined;
    else if (RANGES[k]) { const n = Number(v); ok = Number.isFinite(n) ? Math.min(RANGES[k][1], Math.max(RANGES[k][0], n)) : undefined; }
    else ok = typeof v === 'string' && v.trim() && v.length <= 120 ? v.trim() : undefined;
    if (ok !== undefined) putScoped(raw, id, preset, k, ok);
  }
  writeRaw(raw);
}

/** Forget the user's changes to one assistant, so it is back to its preset. */
function resetAssistant(id) {
  const raw = readRaw();
  migrate(raw);
  if (raw.assistantSettings) delete raw.assistantSettings[id];
  writeRaw(raw);
}

/**
 * The user's own profile for one assistant (PROFILE: persona, skills, MCP servers, role, quick commands,
 * tools, colour, shared memory). A value of null or '' goes back to the default (the preset's).
 */
function saveProfile(id, fields) {
  const raw = readRaw();
  migrate(raw);
  raw.assistantSettings = raw.assistantSettings || {};
  const mine = { ...(raw.assistantSettings[id] || {}) };
  for (const k of PROFILE) {
    if (!(k in fields)) continue;
    if (fields[k] === null || fields[k] === '') delete mine[k]; else mine[k] = fields[k];
  }
  raw.assistantSettings[id] = mine;
  writeRaw(raw);
}

/** Add, change (def) or delete (null) one of the user's own assistants. */
function saveCustom(id, def) {
  const raw = readRaw();
  migrate(raw);
  raw.customAssistants = raw.customAssistants || {};
  if (def) raw.customAssistants[id] = def;
  else {
    delete raw.customAssistants[id];
    if (raw.assistantSettings) delete raw.assistantSettings[id];
    if (raw.assistant === id) raw.assistant = 'jarvis';
  }
  writeRaw(raw);
}

/** Directory holding scripts/, prompts/, models/, .venv/ (dev: repo root; packaged: walk up from the app). */
function findProjectRoot(start) {
  if (process.env.JARVIS_HOME) return process.env.JARVIS_HOME;
  let dir = start;
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, 'scripts', 'sessions.sh'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return start;
}

module.exports = {
  HOME, STATE_DIR, CONFIG_FILE, DEFAULTS, SECRET_KEYS,
  LOG_FILE: path.join(STATE_DIR, 'jarvis.log'),
  SESSION_FILE: path.join(STATE_DIR, 'brain-session.txt'),
  BRAIN_SESSIONS_FILE: path.join(STATE_DIR, 'brain-sessions.txt'),
  MEMORY_FILE: path.join(STATE_DIR, 'memory.md'),
  EVENTS_FILE: path.join(STATE_DIR, 'events.jsonl'),
  encrypt, decrypt, load, save, saveSettings, resetAssistant, saveProfile, saveCustom, sanitize, findProjectRoot,
};
