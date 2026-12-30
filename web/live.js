/* Jarvis Live: onboarding, the talk window and its settings. Talk only: no assistant switcher,
   stats, memory, agents, skills, MCP, music or Telegram here (they stay in the classic HUD).
   Contract (same as the classic HUD): main calls window.hud.event(obj); the page posts to
   window.webkit.messageHandlers.jarvis (preload/hud.js). */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const html = document.documentElement;
  const post = (m) => { try { window.webkit.messageHandlers.jarvis.postMessage(m); } catch {} };
  const act = (name, extra = {}) => post({ type: 'action', name, ...extra });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const platform = new URLSearchParams(location.search).get('platform') || '';
  html.classList.add('os-' + (platform || 'web'));

  // ---------- choices ----------
  // MeetInk's themes, in its order, with preview colours [background, card, accent] (light, dark).
  const LOOKS = [
    { id: 'classic', label: 'Classic', hint: 'Warm ivory and clay', group: 'colour', light: ['#faf9f5', '#ffffff', '#d97757'], dark: ['#0a0a0a', '#1a1a1a', '#d97757'] },
    { id: 'liquid', label: 'Liquid Glass', hint: 'Clear frosted panes', group: 'colour', light: ['#dfe8f5', 'rgba(255,255,255,0.6)', '#0a84ff'], dark: ['#151a24', 'rgba(255,255,255,0.1)', '#3b9bff'] },
    { id: 'neon', label: 'Neon', hint: 'Glowing magenta and cyan', group: 'colour', light: ['#fbf8ff', '#ffffff', '#e011b8'], dark: ['#07060d', '#141024', '#ff2bd6'] },
    { id: 'midnight', label: 'Midnight', hint: 'Navy and indigo', group: 'colour', light: ['#f5f7fc', '#ffffff', '#5b6cf0'], dark: ['#070b18', '#121a33', '#7c8bff'] },
    { id: 'forest', label: 'Forest', hint: 'Sage and moss', group: 'colour', light: ['#f4f6f0', '#fbfcf8', '#2f9e6a'], dark: ['#0b110d', '#17211a', '#4cc38a'] },
    { id: 'paper', label: 'Paper', hint: 'Sepia page, no glass', group: 'colour', light: ['#f7f1e3', '#fbf7ec', '#a0522d'], dark: ['#1b1814', '#27221c', '#d98a5f'] },
    { id: 'sunset', label: 'Sunset', hint: 'Peach, rose and coral', group: 'colour', light: ['#fff7f2', '#ffffff', '#ff5e62'], dark: ['#140a0b', '#241416', '#ff7a6b'] },
    { id: 'jarvis', label: 'Jarvis', hint: 'The holographic blue of the first Jarvis', group: 'colour', light: ['#eef4fa', '#ffffff', '#0070c4'], dark: ['#02050c', '#07101f', '#39c3ff'] },
    { id: 'stark', label: 'Stark', hint: 'Gold and red, the workshop', group: 'colour', light: ['#fbf5ee', '#ffffff', '#b22218'], dark: ['#0b0504', '#170906', '#ffb240'] },
    { id: 'terminal', label: 'Terminal', hint: 'Green phosphor, scanlines, mono', group: 'colour', light: ['#f4f7ee', '#fbfdf7', '#007a2c'], dark: ['#010601', '#021005', '#33ff66'], shape: { radius: 4, font: 'Menlo, ui-monospace, monospace' } },
    { id: 'minimal', label: 'Minimal', hint: 'Black on white, nothing extra', group: 'style', light: ['#ffffff', '#ffffff', '#111111'], dark: ['#000000', '#000000', '#f5f5f5'], shape: { radius: 4, border: '1px solid #8884' } },
    { id: 'maximal', label: 'Maximal', hint: 'Rich gradients, big type', group: 'style', light: ['#fff4e6', '#ffffff', '#7c3aed'], dark: ['#12051f', '#22103a', '#c084fc'], shape: { radius: 18, shadow: '0 6px 0 #7c3aed55, 0 10px 24px #f59e0b44', font: 'Didot, serif' } },
    { id: 'brutalist', label: 'Brutalist', hint: 'Raw borders, hard shadows, mono', group: 'style', light: ['#f4f4f0', '#ffffff', '#ffde00'], dark: ['#0d0d0d', '#1a1a1a', '#ffde00'], shape: { radius: 0, border: '2px solid currentColor', shadow: '4px 4px 0 currentColor', font: 'ui-monospace, Menlo, monospace' } },
    { id: 'neopop', label: 'Neo-pop', hint: 'Bold blocks with 3D edges', group: 'style', light: ['#fffbea', '#ffffff', '#ff4d6d'], dark: ['#0f0f12', '#1c1c22', '#06d6a0'], shape: { radius: 6, border: '2px solid #111', shadow: '4px 4px 0 #111', font: '"Avenir Next", sans-serif' } },
    { id: 'neumorphic', label: 'Neumorphic', hint: 'Soft shapes pressed from one surface', group: 'style', light: ['#e6e9ef', '#e6e9ef', '#6c7ae0'], dark: ['#23262d', '#23262d', '#8b96ff'], shape: { radius: 14, shadow: '5px 5px 10px #0000002e, -5px -5px 10px #ffffff40' } },
    { id: 'clay', label: 'Claymorphic', hint: 'Puffy pastel clay', group: 'style', light: ['#f3eefc', '#ffffff', '#8b5cf6'], dark: ['#1b1626', '#2a2238', '#a78bfa'], shape: { radius: 20, shadow: 'inset -4px -4px 8px #00000014, inset 4px 4px 8px #ffffff80, 6px 8px 16px #8b5cf633', font: '"Avenir Next", sans-serif' } },
    { id: 'skeuo', label: 'Skeuomorphic', hint: 'Bevels, textures and depth', group: 'style', light: ['#e9e4da', '#fbf9f4', '#3b7ddd'], dark: ['#26231f', '#34302a', '#5b9cf5'], shape: { radius: 8, border: '1px solid #00000033', shadow: 'inset 0 1px 0 #ffffffaa, 0 2px 4px #00000040', font: '"Lucida Grande", sans-serif' } },
    { id: 'retro', label: 'Retro', hint: '90s desktop, bevelled grey', group: 'style', light: ['#008080', '#c0c0c0', '#000080'], dark: ['#1e1e2e', '#3a3a4a', '#4f8cff'], shape: { radius: 0, shadow: 'inset -2px -2px 0 #404040, inset 2px 2px 0 #ffffff', font: 'Geneva, Tahoma, sans-serif' } },
    { id: 'cyber', label: 'Cyberpunk', hint: 'Acid yellow, scanlines, terminal', group: 'style', light: ['#fdfd96', '#ffffff', '#00b3b3'], dark: ['#0a0a0f', '#12121c', '#fcee0a'], shape: { radius: 0, border: '1px solid #00f0ff', shadow: '0 0 8px #00f0ff66', font: 'ui-monospace, Menlo, monospace' } },
    { id: 'material', label: 'Material', hint: 'Tonal surfaces and elevation', group: 'style', light: ['#fef7ff', '#f3edf7', '#6750a4'], dark: ['#141218', '#211f26', '#d0bcff'], shape: { radius: 16, shadow: '0 1px 3px #0000004d, 0 4px 8px #00000026' } },
    { id: 'flat', label: 'Flat', hint: 'Solid colour, no depth', group: 'style', light: ['#ecf0f1', '#ffffff', '#2980b9'], dark: ['#2c3e50', '#34495e', '#3498db'], shape: { radius: 4 } },
    { id: 'swiss', label: 'Swiss', hint: 'Grid, Helvetica, signal red', group: 'style', light: ['#ffffff', '#ffffff', '#e30613'], dark: ['#0b0b0b', '#141414', '#ff2a2a'], shape: { radius: 0, border: '1px solid currentColor', font: '"Helvetica Neue", Helvetica, sans-serif' } },
  ];
  // Accent: the design theme's own, or one of MeetInk's theme accents (plus Jarvis blue).
  const ACCENTS = [
    { id: 'theme', label: 'Theme colour' },
    { id: 'clay', label: 'Clay', hex: '#d97757' }, { id: 'blue', label: 'Blue', hex: '#0a84ff' }, { id: 'magenta', label: 'Magenta', hex: '#e011b8' },
    { id: 'indigo', label: 'Indigo', hex: '#5b6cf0' }, { id: 'green', label: 'Green', hex: '#2f9e6a' }, { id: 'sienna', label: 'Sienna', hex: '#a0522d' },
    { id: 'coral', label: 'Coral', hex: '#ff5e62' }, { id: 'violet', label: 'Violet', hex: '#8b5cf6' }, { id: 'jarvis', label: 'Jarvis blue', hex: '#39c3ff' },
  ];
  const MODES = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];
  const HUDS = [
    { id: 'original', label: 'Original', hint: 'Today’s Jarvis orb, in your accent', ready: true },
    { id: 'cloud', label: 'Particle cloud', hint: 'Living dust that ripples as you talk', ready: true },
    { id: 'fluid', label: 'Fluid orb', hint: 'Glossy waves of light in coloured glass', ready: true },
    { id: 'glow', label: 'Glowing core', hint: 'A lit ring round a wire globe', ready: true },
    { id: 'core', label: 'Jarvis core', hint: 'Spinning segmented rings, a bright core', ready: true },
  ];
  // logo: a mark from MeetInk's assets (simple-icons, CC0; see THIRD_PARTY_LOGOS.md), drawn in its brand colour.
  // Background: the harness agents Jarvis hands work to (several, one default).
  const BRAINS = [
    { id: 'claude-code', label: 'Claude Code', logo: 'claude', brand: '#D97757', harness: 'claude-code', desc: 'Anthropic’s coding agent, in your terminal', fields: ['command'] },
    { id: 'codex', label: 'Codex', logo: 'openai', brand: 'var(--fg)', harness: 'codex', desc: 'OpenAI’s coding agent for the terminal', fields: ['command', 'openaiApiKey'] },
    { id: 'gemini', label: 'Gemini CLI', logo: 'gemini', brand: '#8E75B2', harness: 'gemini', desc: 'Google’s open-source terminal agent', fields: ['command', 'geminiApiKey'] },
    { id: 'opencode', label: 'OpenCode', logo: 'opencode', brand: 'var(--fg)', harness: 'opencode', desc: 'Open-source terminal coding agent, any model', fields: ['command', 'endpoint'] },
    { id: 'hermes', label: 'Hermes Agent', mono: 'H', harness: 'hermes', desc: 'Nous Research’s agent that learns your ways', fields: ['command', 'endpoint'] },
    { id: 'openclaw', label: 'OpenClaw', mono: 'OW', harness: 'openclaw', desc: 'Open-source personal assistant on your machine', fields: ['command', 'endpoint'] },
    { id: 'jarvis', label: 'Jarvis Agent', mono: 'J', soon: true, desc: 'Our own agent' },
    // Shown, not wired yet: DeskBridge, to reach sessions on your other computers.
    { id: 'deskbridge', label: 'DeskBridge', icon: 'bridge', soon: true, desc: 'Sessions on your other computers', fields: ['url', 'deskbridgeToken'] },
  ];
  // The Brain (cfg.liveFrontline): the one model that talks to you. Chrome's Gemini Nano, Ollama, or a fast API model.
  const FRONT = [
    { id: 'nano', label: 'Gemini Nano', mono: 'N', desc: 'Built into Chrome: free, private, runs on this computer.', fields: [], recommended: true },
    { id: 'ollama', label: 'Ollama', logo: 'ollama', brand: 'var(--fg)', desc: 'Local models. Private, no key.', fields: ['ollamaUrl', 'model'] },
    { id: 'claude-code', label: 'Claude Code', logo: 'claude', brand: '#D97757', harness: 'claude-code', defaultModel: 'haiku', desc: 'Slower but powerful. Uses your local Claude Code login, no API key.', fields: ['command'] },
    { id: 'gemini-cli', label: 'Gemini CLI', logo: 'gemini', brand: '#8E75B2', harness: 'gemini', defaultModel: 'flash', desc: 'Slower but powerful. Uses your local Gemini CLI login, no API key.', fields: ['command'] },
    { id: 'gemini', label: 'Gemini Flash', logo: 'gemini', brand: '#8E75B2', desc: 'Google’s fast model, by key. Has a free tier.', fields: ['geminiApiKey', 'model'] },
    { id: 'openrouter', label: 'OpenRouter', logo: 'openrouter', brand: 'var(--fg)', desc: 'One key, hundreds of models.', fields: ['openrouterApiKey', 'model'] },
    { id: 'groq', label: 'Groq', mono: 'GQ', desc: 'Open models on very fast hardware.', fields: ['groqApiKey', 'model'] },
    { id: 'anthropic', label: 'Anthropic API', logo: 'anthropic', brand: 'var(--fg)', desc: 'Claude models by key. Haiku is fast.', fields: ['anthropicApiKey', 'model'] },
    { id: 'openai', label: 'OpenAI API', logo: 'openai', brand: 'var(--fg)', desc: 'GPT models by key. Mini models are fast.', fields: ['openaiApiKey', 'model'] },
    { id: 'custom', label: 'OpenAI-compatible', icon: 'plug', desc: 'Any endpoint: a base URL and a key.', fields: ['customBaseUrl', 'customApiKey', 'model'] },
  ];
  const FIELD = {
    command: { label: 'CLI path or command', ph: 'e.g. /opt/homebrew/bin/gemini' },
    endpoint: { label: 'ACP / MCP endpoint (optional)', ph: 'http://127.0.0.1:…' },
    url: { label: 'DeskBridge URL', ph: 'http://127.0.0.1:8787' },
    geminiApiKey: { label: 'Gemini API key', ph: 'AIza…', secret: true },
    openaiApiKey: { label: 'OpenAI API key', ph: 'sk-…', secret: true },
    deskbridgeToken: { label: 'DeskBridge token', ph: 'Paste an access token', secret: true },
    anthropicApiKey: { label: 'Anthropic API key', ph: 'sk-ant-…', secret: true },
    groqApiKey: { label: 'Groq API key', ph: 'gsk_…', secret: true },
    openrouterApiKey: { label: 'OpenRouter API key', ph: 'sk-or-…', secret: true },
    customApiKey: { label: 'API key (if it needs one)', ph: 'key', secret: true },
    customBaseUrl: { label: 'Base URL', ph: 'https://host/v1' },
    ollamaUrl: { label: 'Ollama URL', ph: 'http://127.0.0.1:11434' },
    model: { label: 'Model', ph: 'Test to load the list, or type one' },
  };
  // Jarvis's voice (TTS) and listening (STT) providers (live-voice.js does the work).
  // Jarvis's voice (TTS) and listening (STT). The first of each is Chrome's own, free and preselected;
  // live-voice.js calls the providers that need a key.
  const TTS = [
    { id: 'chrome', label: 'Built-in', logo: 'googlechrome', brand: 'var(--fg)', desc: 'Free, no key. The voices of your computer and Chrome.', free: true },
    { id: 'kokoro-web', label: 'Kokoro in Chrome', logo: 'huggingface', brand: '#FFD21E', desc: 'A natural voice that runs in the window. Downloads once.', soon: true },
    { id: 'elevenlabs', label: 'ElevenLabs', logo: 'elevenlabs', brand: 'var(--fg)', desc: 'Most natural; your own cloned voices too', key: 'elevenLabsApiKey' },
    { id: 'openai', label: 'OpenAI', logo: 'openai', brand: 'var(--fg)', desc: 'Steerable voices in many languages', key: 'openaiApiKey' },
    { id: 'deepgram', label: 'Deepgram Aura', logo: 'deepgram', brand: 'var(--fg)', desc: 'Fast, clear English voices', key: 'deepgramApiKey' },
    { id: 'cartesia', label: 'Cartesia', mono: 'CA', desc: 'Very low delay, made for live voice', key: 'cartesiaApiKey' },
    { id: 'fish', label: 'Fish Audio', logo: 'fishaudio', brand: 'var(--fg)', desc: 'Expressive voices, a big library, clones', key: 'fishApiKey' },
    { id: 'google', label: 'Google Cloud TTS', logo: 'googlecloud', brand: '#4285F4', desc: 'Paid · 380+ voices in 50+ languages', key: 'googleCloudApiKey' },
    { id: 'azure', label: 'Azure Speech', logo: 'microsoftazure', brand: '#0078D4', desc: 'Paid · neural voices in 140+ languages', key: 'azureSpeechKey', region: true },
    { id: 'edge', label: 'Edge voices', mono: 'E', desc: 'Microsoft neural voices, free, online (needs setup.sh)' },
    { id: 'kokoro', label: 'Kokoro (local server)', mono: 'K', desc: 'Natural, on this computer (needs setup.sh)' },
  ];
  const STT = [
    { id: 'chrome', label: 'Built-in', logo: 'googlechrome', brand: 'var(--fg)', desc: 'Free, no key. Chrome’s speech recognition; needs internet.', free: true },
    { id: 'whisper-web', label: 'Whisper in Chrome', logo: 'huggingface', brand: '#FFD21E', desc: 'Runs in the window, offline, detects the language. Downloads once.', soon: true },
    { id: 'deepgram', label: 'Deepgram', logo: 'deepgram', brand: 'var(--fg)', desc: 'Fast and accurate · 30+ languages', key: 'deepgramApiKey' },
    { id: 'elevenlabs', label: 'ElevenLabs Scribe', logo: 'elevenlabs', brand: 'var(--fg)', desc: 'Very accurate, many languages', key: 'elevenLabsApiKey' },
    { id: 'openai', label: 'OpenAI Whisper', logo: 'openai', brand: 'var(--fg)', desc: 'OpenAI’s transcription API', key: 'openaiApiKey' },
    { id: 'groq', label: 'Groq Whisper', mono: 'GQ', desc: 'Whisper large-v3 turbo, very fast · free tier', key: 'groqApiKey' },
    { id: 'assemblyai', label: 'AssemblyAI', mono: 'AA', desc: 'Accurate, detects the language', key: 'assemblyaiApiKey' },
    { id: 'google', label: 'Google Cloud Speech', logo: 'googlecloud', brand: '#4285F4', desc: 'Paid · 125+ languages', key: 'googleCloudApiKey' },
    { id: 'whisper', label: 'Whisper (local server)', mono: 'W', desc: 'On this computer, private (needs setup.sh)' },
  ];
  // Ready-made voices: they hear, think and speak in one.
  const REALTIME = [
    { id: 'gemini-live', label: 'Gemini Live', logo: 'gemini', brand: '#8E75B2', desc: 'Google’s live voice. Fast, many languages.', key: 'geminiApiKey' },
    { id: 'openai-realtime', label: 'OpenAI Realtime', logo: 'openai', brand: 'var(--fg)', desc: 'ChatGPT’s voice mode, by API.', key: 'openaiApiKey' },
    { id: 'elevenlabs-agents', label: 'ElevenLabs Conversational', logo: 'elevenlabs', brand: 'var(--fg)', desc: 'Your ElevenLabs agent and voice.', key: 'elevenLabsApiKey', agent: true },
    { id: 'hume', label: 'Hume EVI', mono: 'Hu', desc: 'An empathic voice that hears tone.', key: 'humeApiKey' },
  ];
  // Languages: the ones Chrome's speech recognition knows (most providers take the same), named in the
  // person's own language, searchable. Hinglish is one of them; "Auto-detect" is for engines that can.
  const LANG_TAGS = 'af-ZA am-ET ar-AE ar-EG ar-SA az-AZ bg-BG bn-BD bn-IN bs-BA ca-ES cs-CZ cy-GB da-DK de-AT de-CH de-DE el-GR en-AU en-CA en-GB en-IE en-IN en-NZ en-PH en-SG en-US en-ZA es-AR es-CO es-ES es-MX es-US et-EE eu-ES fa-IR fi-FI fil-PH fr-BE fr-CA fr-CH fr-FR ga-IE gl-ES gu-IN he-IL hi-IN hr-HR hu-HU hy-AM id-ID is-IS it-IT ja-JP jv-ID ka-GE kk-KZ km-KH kn-IN ko-KR lo-LA lt-LT lv-LV mk-MK ml-IN mn-MN mr-IN ms-MY my-MM ne-NP nl-BE nl-NL no-NO pa-IN pl-PL pt-BR pt-PT ro-RO ru-RU si-LK sk-SK sl-SI sq-AL sr-RS sv-SE sw-KE sw-TZ ta-IN ta-LK te-IN th-TH tr-TR uk-UA ur-IN ur-PK uz-UZ vi-VN yue-HK zh-CN zh-HK zh-TW zu-ZA'.split(' ');
  const langName = (() => { let dn = null; try { dn = new Intl.DisplayNames([navigator.language, 'en'], { type: 'language' }); } catch {} return (t) => { if (t === 'hinglish') return 'Hinglish (Hindi + English)'; if (!t) return 'Auto-detect'; try { return dn ? dn.of(t) : t; } catch { return t; } }; })();
  const LANGS_ALL = [['hinglish', langName('hinglish')], ...LANG_TAGS.map((t) => [t, langName(t)])].sort((a, b) => a[1].localeCompare(b[1]));
  const defaultLang = () => (LANG_TAGS.find((t) => t.toLowerCase() === navigator.language.toLowerCase()) || LANG_TAGS.find((t) => t.startsWith(navigator.language.split('-')[0] + '-')) || 'en-US');
  /** A language dropdown: opens on the whole list, a search box filters it. Its button carries the tag. */
  function langBox(current, withAuto) {
    const opts = (withAuto ? [['', langName('')]] : []).concat(LANGS_ALL);
    return `<div class="lp" data-lp>
      <button type="button" class="lp-btn" data-lp-toggle data-value="${esc(current)}" aria-haspopup="listbox" aria-expanded="false"><span>${esc(langName(current))}</span><small>${esc(current && current !== 'hinglish' ? current : '')}</small><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
      <div class="lp-pop" hidden><input class="lp-q" type="search" placeholder="Search ${opts.length} languages…" aria-label="Search languages">
        <div class="lp-list" role="listbox">${opts.map(([t, n]) => `<button type="button" role="option" data-lp-pick="${esc(t)}" class="${t === current ? 'on' : ''}" aria-selected="${t === current}"><span>${esc(n)}</span><small>${esc(t && t !== 'hinglish' ? t : '')}</small></button>`).join('')}</div></div>
    </div>`;
  }
  const langOf = (el) => (el ? el.dataset.value || '' : '');
  const chromeTag = (t) => (t === 'hinglish' ? 'en-IN' : t || defaultLang());
  const vstate = { moreOpen: {}, modePicked: false, rtOpen: '', ttsOpen: '', sttOpen: '', voices: {}, msg: {}, filter: 'all', mics: [], heard: '', level: 0 };
  let connectOpen = '', brainTest = {};
  // Voice first: ready-made (one service hears, thinks and speaks) or your own setup; only your own setup
  // then asks for the engine, listening, the speech brain and the voice.
  const STEPS = ['Welcome', 'Voice mode', 'Voice engine', 'Listening', 'Speech brain', 'Voice', 'HUD', 'Harness agents', 'DeskBridge', 'Permissions', 'Theme', 'Ready'];
  // A ready-made voice hears, thinks and speaks in one: no Brain step, and no Listening or Voice screens.
  const skipped = (name) => vals.liveVoiceMode === 'ready' && ['Voice engine', 'Listening', 'Speech brain', 'Voice'].includes(name);
  // Voice & Listening has screens of its own, one at a time: the mode, then (own setup) listening, then voice.
  let sub = 0;
  const SUBS = ['Voice mode', 'Listening', 'Voice'];
  const subCount = () => (vals.liveVoiceMode === 'ready' ? 1 : 3);
  const activeSteps = () => STEPS.filter((n) => !skipped(n));

  // ---------- state ----------
  // Jarvis's own sessions (see 'Jarvis's own sessions' below): declared first, other parts read it early.
  const jss = { list: [], active: '', msgs: {}, ext: {}, others: [], othersAt: 0, folders: [], pending: {}, voice: false };
  const vals = { userName: '', themeMode: 'system', liveLook: 'classic', liveAccent: 'theme', liveHud: 'original', liveBrain: 'claude-code', liveBrains: ['claude-code'], liveFrontline: 'nano', liveFrontlineChosen: false, liveVoiceMode: 'own', ttsEngine: 'kokoro', requireEndWord: false, onboarded: false, voiceMuted: false };
  let loaded = false, sysInfo = {}, keysSaved = {}, keyHints = {}, liveKitInfo = {}, azureRegion = '', connect = {}, claude = {}, harnesses = [], micPerm = '', jState = 'booting', sessions = [], approvals = [], history = [], turns = [];
  let step = 0, visited = new Set([0]);
  const orbs = {};   // canvas id -> LiveOrb

  const accent = () => ACCENTS.find((a) => a.id === vals.liveAccent) || ACCENTS[0];
  const isLight = () => vals.themeMode === 'light' || (vals.themeMode === 'system' && !matchMedia('(prefers-color-scheme: dark)').matches);
  /** The accent in use: the chosen one, or the design theme's own (read back from its CSS). */
  const accentHex = () => accent().hex || getComputedStyle(html).getPropertyValue('--accent').trim() || '#d97757';
  function applyTheme() {
    html.dataset.mode = isLight() ? 'light' : 'dark';
    if (vals.liveLook === 'classic' || !LOOKS.some((l) => l.id === vals.liveLook)) delete html.dataset.look; else html.dataset.look = vals.liveLook;
    const a = accent();
    for (const k of ['--accent', '--accent-strong', '--on-accent']) html.style.removeProperty(k);
    if (a.hex) {
      html.style.setProperty('--accent', a.hex);
      html.style.setProperty('--accent-strong', isLight() ? `color-mix(in srgb, ${a.hex} 82%, #000)` : a.hex);
      html.style.setProperty('--on-accent', a.id === 'jarvis' && !isLight() ? '#141413' : '#ffffff');
    }
    for (const o of Object.values(orbs)) { o.setAccent(accentHex()); o.setLight(isLight()); o.setStyle(hudReady(vals.liveHud) ? vals.liveHud : 'original'); if (o.setStateTint) o.setStateTint(true); }
    hudState();
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  const hudReady = (id) => !!(HUDS.find((h) => h.id === id) || {}).ready;
  function save(patch) { Object.assign(vals, patch); applyTheme(); act('live:save', { patch }); wakeConfig(); }

  function orbOn(id, st) {
    const c = $(id); if (!c) return null;
    if (!orbs[id] || orbs[id].canvas !== c) {
      if (orbs[id]) orbs[id].dispose();
      orbs[id] = Object.assign(window.LiveOrb(c), { canvas: c });
    }
    const o = orbs[id];
    o.setAccent(accentHex()); o.setLight(isLight()); o.setStyle(hudReady(vals.liveHud) ? vals.liveHud : 'original'); if (o.setStateTint) o.setStateTint(true);
    if (st) o.setState(st);
    return o;
  }
  function orbOff(id) { if (orbs[id]) { orbs[id].dispose(); delete orbs[id]; } }

  // ---------- tile art ----------
  function hudArt(id) {
    const c = 'currentColor';
    const rnd = (n, f) => { let s = 7, out = ''; for (let i = 0; i < n; i++) { s = (s * 9301 + 49297) % 233280; const a = s / 233280; s = (s * 9301 + 49297) % 233280; const b = s / 233280; out += f(a, b, i); } return out; };
    const svg = (inner) => `<svg viewBox="0 0 100 100" width="74" height="74" aria-hidden="true">${inner}</svg>`;
    switch (id) {
      case 'original': return svg(`<g fill="none" stroke="${c}"><circle cx="50" cy="50" r="22" opacity=".5" stroke-dasharray="1 2"/><path d="M50 18a32 32 0 0 1 30 20M78 62a32 32 0 0 1-40 18M22 58a32 32 0 0 1 8-30" stroke-width="2"/><circle cx="50" cy="50" r="40" opacity=".35" stroke-dasharray="1 3"/><path d="M50 6v5M50 89v5M6 50h5M89 50h5" opacity=".8"/></g><circle cx="50" cy="50" r="7" fill="${c}" opacity=".9"/><circle cx="50" cy="50" r="3" fill="#fff"/>`);
      case 'cloud': return svg(rnd(170, (a, b) => { const r = 6 + Math.pow((a + b) / 2, 0.8) * 34, t = a * 6.283 * 7; return `<circle cx="${(50 + Math.cos(t) * r).toFixed(1)}" cy="${(50 + Math.sin(t) * r * 0.95).toFixed(1)}" r="${(0.5 + b).toFixed(2)}" fill="${c}" opacity="${(0.25 + (1 - r / 42) * 0.75).toFixed(2)}"/>`; }));
      case 'fluid': return svg(`<defs><clipPath id="fo"><circle cx="50" cy="50" r="34"/></clipPath></defs><circle cx="50" cy="50" r="34" fill="#050507"/><g clip-path="url(#fo)" fill="none" stroke-width="5" stroke-linecap="round"><path d="M14 52 C 28 30, 40 70, 52 48 S 76 36, 86 50" stroke="${c}" opacity=".9"/><path d="M14 48 C 30 64, 44 32, 58 52 S 78 60, 86 46" stroke="color-mix(in srgb, ${c} 55%, #fff)" opacity=".7"/><path d="M14 50 C 26 42, 46 58, 60 44 S 80 50, 86 52" stroke="color-mix(in srgb, ${c} 60%, #7b5cff)" opacity=".6"/></g><circle cx="50" cy="50" r="34" fill="none" stroke="${c}" stroke-opacity=".35"/>`);
      case 'gyro': return svg(`<g fill="none" stroke="${c}"><ellipse cx="50" cy="50" rx="38" ry="14" transform="rotate(25 50 50)" opacity=".8"/><ellipse cx="50" cy="50" rx="38" ry="14" transform="rotate(-35 50 50)" opacity=".6"/><ellipse cx="50" cy="50" rx="14" ry="38" opacity=".5"/></g><circle cx="50" cy="50" r="12" fill="${c}" opacity=".7"/>`);
      case 'saturn': return svg(`<circle cx="50" cy="50" r="20" fill="${c}" opacity=".75"/><ellipse cx="50" cy="52" rx="42" ry="11" fill="none" stroke="${c}" stroke-width="3" opacity=".8" transform="rotate(-14 50 50)"/>`);
      case 'nebula': return `<span style="width:70px;height:56px;border-radius:50%;background:radial-gradient(ellipse at 45% 50%, ${c}, transparent 60%),radial-gradient(ellipse at 65% 40%, color-mix(in srgb, ${c} 50%, #fff), transparent 45%);filter:blur(4px);opacity:.9"></span>`;
      case 'glow': return svg(`<circle cx="50" cy="50" r="36" fill="none" stroke="${c}" stroke-width="7" opacity=".9" style="filter:drop-shadow(0 0 4px ${c})"/><circle cx="50" cy="50" r="26" fill="none" stroke="${c}" stroke-width="2" stroke-dasharray="4 2" opacity=".7"/><circle cx="50" cy="50" r="45" fill="none" stroke="${c}" stroke-width="1.5" stroke-dasharray="1 2" opacity=".6"/><path d="M50 34L59 44L56 58H44L41 44Z" fill="none" stroke="${c}" stroke-width="1"/>`);
      case 'core': return svg(`<circle cx="50" cy="50" r="46" fill="none" stroke="${c}" stroke-width="2.5" stroke-dasharray="0.5 2" opacity=".7"/><circle cx="50" cy="50" r="40" fill="none" stroke="${c}" stroke-width="3" stroke-dasharray="16 5 6 5 30 8" opacity=".85"/><circle cx="50" cy="50" r="30" fill="none" stroke="${c}" stroke-width="4" stroke-dasharray="6 3" opacity=".4"/><circle cx="50" cy="50" r="18" fill="${c}" style="filter:drop-shadow(0 0 5px ${c})"/>`);
      case 'lattice': return svg(`<g fill="none" stroke="${c}" stroke-width="1.2" opacity=".85"><path d="M50 12L83 31v38L50 88 17 69V31z"/><path d="M50 12v76M17 31l66 38M83 31L17 69M50 50L17 31M50 50l33-19"/></g>`);
    }
    return '';
  }
  /** A theme card, as MeetInk's ThemePicker draws it: preview, name with a tick, hint. */
  function themeCard(l) {
    const on = vals.liveLook === l.id;
    return `<button type="button" class="theme${on ? ' on' : ''}" data-look="${l.id}" aria-pressed="${on}"><span class="theme-art">${lookArt(l)}</span>
      <span class="theme-name">${esc(l.label)}${on ? '<span>✓</span>' : ''}</span><span class="theme-hint">${esc(l.hint)}</span></button>`;
  }
  /** A theme card's art, as MeetInk draws it: a small window (sidebar, card, accent) in the theme. */
  function lookArt(look) {
    const dark = !isLight(), [bg, surface, acc] = dark ? look.dark : look.light, sh = look.shape, ink = dark ? '#ffffff' : '#111111';
    const piece = sh ? `border-radius:${sh.radius}px;${sh.border ? `border:${sh.border.replace('currentColor', ink)};` : ''}${sh.shadow ? `box-shadow:${sh.shadow.replaceAll('currentColor', ink)};` : ''}` : 'border-radius:6px;';
    const back = look.id === 'liquid' ? `linear-gradient(135deg, ${bg}, ${acc}55 60%, ${bg})` : (look.id === 'neon' || look.id === 'maximal') && dark ? `radial-gradient(circle at 20% 0%, ${acc}40, transparent 60%), ${bg}` : look.id === 'maximal' ? `radial-gradient(circle at 10% 0%, #ec489933, transparent 60%), radial-gradient(circle at 100% 0%, #f59e0b33, transparent 60%), ${bg}` : bg;
    return `<span style="position:absolute;inset:0;background:${back}">
      <span style="position:absolute;left:0;top:0;bottom:0;width:30%;background:${surface};border-right:1px solid ${acc}22;backdrop-filter:blur(6px)"></span>
      ${sh && sh.font ? `<span style="position:absolute;left:38%;top:7px;font:700 11px/1 ${sh.font};color:${ink}">Aa</span>` : `<span style="position:absolute;left:38%;right:8px;top:10px;height:8px;border-radius:99px;background:${dark ? '#ffffff30' : '#00000018'}"></span>`}
      <span style="position:absolute;left:38%;right:24px;top:26px;height:22px;background:${surface};${piece}"></span>
      <span style="position:absolute;left:38%;bottom:8px;height:12px;width:40px;border-radius:${sh ? Math.min(sh.radius, 6) : 99}px;background:${acc};${look.id === 'neon' ? `box-shadow:0 0 10px ${acc};` : ''}"></span></span>`;
  }
  function harnessOf(b) {
    if (b.id === 'claude-code') return { installed: !!claude.installed, signedIn: !!claude.loggedIn, version: claude.version };
    if (b.id === 'deskbridge') return brainTest.deskbridge ? { installed: brainTest.deskbridge.ok } : null;
    return harnesses.find((h) => String(h.id || '').toLowerCase().includes(b.harness || '~')) || null;
  }
  /** One line of connection status per brain: a test result beats detection. */
  function brainStatus(b, key = b.id) {
    if (b.soon) return { text: 'Coming soon', st: 'off' };
    const t = brainTest[key];
    if (t && t.busy) return { text: 'Testing…', st: 'busy' };
    if (t) return { text: t.message, st: t.ok ? (t.partial ? 'warn' : 'ok') : 'bad' };
    if (b.id === 'deskbridge') return { text: 'Not checked yet', st: 'off' };
    if (key.startsWith('front:') && !b.harness) {
      const f = connect[key] || {}, keyed = b.fields.some((x) => FIELD[x] && FIELD[x].secret && f[x] === '•saved');
      if (b.id === 'ollama') return { text: 'Local: test to list models', st: 'off' };
      if (b.id === 'custom') return f.customBaseUrl ? { text: f.customBaseUrl, st: 'warn' } : { text: 'Not set up', st: 'off' };
      return keyed ? { text: `Key saved${f.model ? ' · ' + f.model : ''}`, st: 'ok' } : { text: 'Needs a key', st: 'off' };
    }
    const h = harnessOf(b);
    if (!h) return { text: loaded ? 'Not found' : 'Checking…', st: 'off' };
    if (!h.installed) return { text: 'Not found: connect it by hand', st: 'bad' };
    if (h.signedIn === false) return { text: 'Installed · sign in first', st: 'warn' };
    return { text: 'Connected' + (h.version ? ' · ' + String(h.version).split(' ')[0] : ''), st: 'ok' };
  }
  /** The speech brain as people say it: "Gemini Flash", "Claude Code Haiku" (brain + model). */
  function speechBrainLabel() {
    const f = FRONT.find((b) => b.id === vals.liveFrontline); if (!f) return 'Not chosen';
    let m = String(modelOf(f) || '').split('/').pop().replace(/^(gemini|claude|gpt)-/i, (x) => (/gpt/i.test(x) ? 'GPT-' : '')).replace(/-latest$|-\d{8}$/i, '');
    m = m.split('-').map((w) => (/^\d/.test(w) || /^GPT$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ').replace(/^GPT /, 'GPT-');
    if (!m || f.label.toLowerCase().includes(m.toLowerCase())) return f.label;
    return `${f.label.replace(/ \(.*\)$/, '')} ${m}`;
  }
  const brainLabel = () => { const on = vals.liveBrains || [vals.liveBrain]; const d = (BRAINS.find((b) => b.id === vals.liveBrain) || BRAINS[0]).label; return on.length > 1 ? `${d} +${on.length - 1}` : d; };
  function brainMark(b, size = 28) {
    if (b.logo) return `<span class="logo-mark" style="width:${size}px;height:${size}px;background:${b.brand};-webkit-mask-image:url(logos/${b.logo}.svg);mask-image:url(logos/${b.logo}.svg)" role="img" aria-label="${esc(b.label)} logo"></span>`;
    if (b.icon === 'plug') return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="1.8" aria-hidden="true"><path d="M9 2v6M15 2v6M7 8h10v4a5 5 0 0 1-10 0zM12 17v5"/></svg>`;
    if (b.icon === 'bridge') return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="1.8" aria-hidden="true"><path d="M2 16h20M5 16V9M19 16V9M5 9c3 4 11 4 14 0M9 16v-4M15 16v-4"/></svg>`;
    return `<span class="mono">${esc(b.mono)}</span>`;
  }

  // ---------- shared panes (onboarding steps and settings) ----------
  function tile({ on, disabled, art, name, hint, chip, data }) {
    return `<button type="button" class="tile${on ? ' on' : ''}" ${disabled ? 'disabled' : ''} ${data}>
      ${art != null ? `<span class="art">${art}</span>` : ''}
      <span class="name">${esc(name)}${chip ? `<span class="chip${chip.grey ? ' grey' : ''}">${esc(chip.text)}</span>` : ''}${on ? '<span class="tick">✓</span>' : ''}</span>
      ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}</button>`;
  }
  const PANES = {
    // As MeetInk's Settings → General: sections with a title and a line, Appearance as a choice,
    // one theme grid (its colour themes, then its design styles), then the accent and the HUD.
    appearance: () => `
      <div class="look-grid">
        <div class="msecs">
          <section class="msec"><h2>Theme</h2><p class="desc">Colour themes change the palette. Design styles also reshape corners, borders, shadows and type. Each comes in light and dark.</p>
            <div class="msec-body"><div class="themes">${LOOKS.map((l) => themeCard(l)).join('')}</div></div></section>
          <section class="msec"><h2>Accent colour</h2><p class="desc">The theme’s own colour, or one you pick. The HUD is drawn in it.</p>
            <div class="msec-body"><div class="swatches">${ACCENTS.map((a) => `<button type="button" class="swatch${vals.liveAccent === a.id ? ' on' : ''}" data-accent="${a.id}" aria-label="${a.label}" title="${a.label}"><i style="background:${a.hex || 'conic-gradient(#d97757, #0a84ff, #2f9e6a, #e011b8, #d97757)'}"></i></button>`).join('')}<span class="muted" style="font-size:12px;align-self:center">${esc(accent().label)}</span></div></div></section>
          <section class="msec"><h2>Appearance</h2><p class="desc">Light or dark version of your theme. “System” switches with ${platform === 'win32' ? 'Windows' : 'macOS'}.</p>
            <div class="msec-body"><div class="choice c3">${[['system', 'System', platform === 'win32' ? 'Match Windows' : 'Match macOS'], ['light', 'Light', 'Always light'], ['dark', 'Dark', 'Always dark']].map(([v, l, h]) => `<button type="button" data-mode="${v}" aria-pressed="${vals.themeMode === v}" class="${vals.themeMode === v ? 'on' : ''}"><span class="cl">${l}${vals.themeMode === v ? '<span>✓</span>' : ''}</span><span class="ch">${h}</span></button>`).join('')}</div></div></section>
        </div>
        <div class="preview">
          <div class="frame">
            <div class="p-rail sidebar"><i></i><i></i><i></i></div>
            <div class="p-main content"><canvas id="theme-orb" aria-hidden="true"></canvas>
              <div class="p-line"><b>YOU</b><span>What’s running right now?</span></div>
              <div class="p-line j"><b>JARVIS</b><span style="font-family:var(--font-serif)">Two agents at work. The site is deploying; the app is idle.</span></div>
              <div class="p-ask"><i></i></div></div>
            <div class="p-side side"><span class="p-card accent"></span><span class="p-card"></span><span class="p-card"></span></div>
          </div>
          <div class="cap">Live preview of the theme and accent.</div>
        </div>
      </div>`,
    // The HUD: the orb's style, with a large live preview and its states.
    hud: () => `
      <div class="hud-grid">
        <div class="hud-stage card">
          <canvas id="preview-orb" aria-label="Preview of the HUD" role="img"></canvas>
          ${vals.hudChat !== false ? '<div class="hp-chat" aria-hidden="true"><p><b>You</b> What’s running right now?</p><p><b>Jarvis</b> Two agents at work: the site is deploying, the app is idle.</p></div>' : ''}
          <div class="state-row" id="preview-states">${['idle', 'listening', 'thinking', 'speaking', 'handoff'].map((st) => `<button type="button" data-st="${st}" class="${st === previewSt ? 'on' : ''}">${st === 'handoff' ? 'Task handed off' : st[0].toUpperCase() + st.slice(1)}</button>`).join('')}</div>
        </div>
        <div class="hud-tiles">${HUDS.map((h) => tile({ on: vals.liveHud === h.id, art: `<span class="hud-art">${hudArt(h.id)}</span>`, name: h.label, hint: h.hint, data: `data-hud="${h.id}"` })).join('')}</div>
        <div class="cap">Drawn in your accent colour; its state changes how it moves, never its colour.</div>
        <div class="hud-chat-opt"><span class="label">Conversation</span><span class="seg"><button type="button" data-hud-chat="1" class="${vals.hudChat !== false ? 'on' : ''}">Jarvis with chat</button><button type="button" data-hud-chat="0" class="${vals.hudChat === false ? 'on' : ''}">Jarvis without chat</button></span>
          <span class="faint">${vals.hudChat !== false ? 'The orb and the conversation as you talk.' : 'Just the orb; typing a message shows the chat again.'}</span></div>
      </div>`,
    // The Brain: the one model that hears you and answers out loud.
    frontline: () => {
      const front = FRONT.map((b) => {
        const key = 'front:' + b.id, st = brainStatus(b, key), chosen = vals.liveFrontline === b.id;
        if (b.id === 'nano') return nanoTile(b, key, st, chosen);
        if (b.id === 'ollama') return ollamaTile(b, key, chosen);
        return `<div class="brain${chosen ? ' on' : ''}" data-b="${key}">
          <button type="button" class="brain-main" data-front="${b.id}" aria-pressed="${chosen}">
            <span class="brain-top">${brainMark(b)}<span class="radio" aria-hidden="true"></span></span>
            <span class="name">${esc(b.label)}${b.recommended ? '<span class="chip">RECOMMENDED</span>' : ''}</span><span class="brain-desc">${esc(b.desc)}</span>
            <span class="brain-st ${st.st}"><i></i>${esc(st.text)}</span></button>
          <span class="brain-acts"><button type="button" class="link" data-connect="${key}">Set up…</button></span>
          ${chosen ? modelSum(b) : ''}
        </div>`;
      }).join('');
      return `<section class="msec"><h2>Speech brain</h2><p class="desc">The model Jarvis thinks and talks with. It answers quick things itself and hands real work to your agents.</p>
          <div class="msec-body"><div class="brains">${front}</div></div></section>`;
    },
    // Background agents: the harness agents that do the work (several, one default).
    agents: () => {
      const on = new Set(vals.liveBrains || [vals.liveBrain]);
      const back = BRAINS.filter((b) => !b.hidden).map((b) => {
        const st = brainStatus(b), enabled = on.has(b.id), def = vals.liveBrain === b.id;
        return `<div class="brain${enabled ? ' on' : ''}${b.soon ? ' soon' : ''}" data-b="${b.id}">
          <button type="button" class="brain-main" data-brain="${b.id}" ${b.soon ? 'disabled' : ''} aria-pressed="${enabled}">
            <span class="brain-top">${brainMark(b)}${b.soon ? '' : `<span class="check" aria-hidden="true">${enabled ? '✓' : ''}</span>`}</span>
            <span class="name">${esc(b.label)}${b.soon ? '<span class="chip grey">COMING SOON</span>' : ''}${def && enabled ? '<span class="chip">DEFAULT</span>' : ''}</span>
            <span class="brain-desc">${esc(b.desc)}</span>
            <span class="brain-st ${st.st}"><i></i>${esc(st.text)}</span></button>
          ${b.soon ? '' : `<span class="brain-acts">${enabled && !def ? `<button type="button" class="link" data-default="${b.id}">Make default</button>` : ''}<button type="button" class="link" data-connect="${b.id}" aria-expanded="${connectOpen === b.id}">${connectOpen === b.id ? 'Close' : 'Connect…'}</button></span>`}
        </div>`;
      }).join('');
      // Several on: they work directly; DeskBridge puts their sessions and approvals in one place.
      const many = BRAINS.filter((b) => !b.hidden && !b.soon && on.has(b.id)).length > 1;
      const note = !many ? '' : dbs.paired ? '<div class="db-note ok"><span>DeskBridge is connected: Jarvis can use these agents together and reach their sessions.</span></div>'
        : '<div class="db-note"><span><b>Works better with DeskBridge:</b> one place for every agent’s sessions, approvals and results. Without it, Jarvis still runs each agent directly: the default, or the one you name (“use Gemini for this”).</span><button type="button" class="btn primary sm" data-go-db>Connect DeskBridge</button></div>';
      return `<section class="msec"><h2>Harness agents</h2><p class="desc">Full agents with their own loop and tools, on this computer. Turn on several and mark a default; or name one to use it (“use Gemini for this”).</p>
          <div class="msec-body">${note}<div class="brains">${back}</div></div></section>`;
    },
    voice: () => {
      const t = vals.liveTts || {};
      // Settings › Voice in setup's order: ready-made or own; then (own) the engine, then the voice.
      if (vals.onboarded && view === 'settings' && setSection === 'voice') { const head = voiceModeHtml(); if ((vals.liveVoiceMode || 'own') === 'ready') return head; return head + engineHtml() + voiceTts(t); }
      return voiceTts(t);
    },
    voiceTtsUnused: () => '',
    _v: () => {
      const t = vals.liveTts || {};
      return `<section class="msec"><h2>Jarvis’s voice</h2><p class="desc">Who speaks the answers. Pick one, add its key if it needs one, then play the voices and choose.</p>
        <div class="msec-body"><div class="brains">${TTS.map((p) => providerTile(p, 'tts', (t.provider || 'chrome') === p.id)).join('')}</div>
        ${vstate.ttsOpen ? ttsPanel(TTS.find((p) => p.id === vstate.ttsOpen)) : ''}</div></section>`;
    },
    stt: () => {
      const t = vals.liveStt || {};
      return `<section class="msec"><h2>Speech recognition</h2><p class="desc">Who turns your speech into words. Test it with your mic: say something in your language.</p>
        <div class="msec-body">${providerGrid(STT, 'stt', t.provider || 'chrome', STT.map((x) => x.id))}</div></section>`;
    },
    listening: () => `${PANES.stt()}${vals.onboarded ? answerHtml() : ''}`,
    _answerUnused: () => `<section class="msec"><h2>When to answer</h2><div class="msec-body"><div class="tiles c2" style="max-width:560px">
      ${tile({ on: !vals.requireEndWord, art: earArt(false), name: 'When I pause', hint: 'Answer as soon as you stop talking', data: 'data-endword="0"' })}
      ${tile({ on: !!vals.requireEndWord, art: earArt(true), name: 'When I say “over”', hint: 'Wait for the end word, for long thoughts', data: 'data-endword="1"' })}</div></div></section>
      <section class="msec"><h2>Wake word</h2><p class="desc">Optional. The Mic and Live buttons in the input bar work without it.</p>
        <label class="switch-row"><input type="checkbox" id="wake-word" ${vals.wakeOff ? '' : 'checked'}><span><b>Start a conversation by saying “Jarvis”</b><br><span class="faint">Jarvis listens for its name in the background while the window is open.</span></span></label>
        ${micSensHtml()}</section>`,
    permissions: () => confirmHtml() + `<section style="margin-top:26px"><div class="label">This computer</div><div class="tiles c3" style="max-width:760px">
      ${tile({ on: micPerm === 'granted', art: micArt(), name: 'Microphone', hint: micPerm === 'granted' ? 'Allowed' : micPerm === 'denied' ? 'Blocked: click the icon left of the window title and allow the mic' : 'Needed to hear you', chip: micPerm === 'granted' ? null : { text: 'ALLOW' }, data: 'data-perm="mic"' })}
      ${tile({ on: !!claude.loggedIn, art: `<span class="mono">CC</span>`, name: 'Claude Code', hint: claude.loggedIn ? 'Signed in on this computer' : claude.installed ? 'Run “claude” once in a terminal to sign in' : 'Not installed', data: 'data-noop' })}</div></section>`,
    deskbridge: () => {
      const d = dbs, p = d.pairing;
      const st = !d.checked ? { st: 'busy', text: 'Looking for DeskBridge…' } : d.paired ? { st: 'ok', text: `Connected${d.version ? ' · DeskBridge ' + d.version : ''}` }
        : p ? { st: 'busy', text: 'Waiting for you to allow it in DeskBridge' } : d.found ? { st: d.old || d.off ? 'warn' : 'off', text: d.old ? 'DeskBridge is too old' : d.off ? 'Jarvis mode is off' : 'Not connected' } : { st: 'bad', text: 'DeskBridge isn’t running' };
      const code = p ? `<div class="db-code" aria-label="Pairing code">${esc(p.code.slice(0, 3))}<span></span>${esc(p.code.slice(3))}</div>
        <p class="desc">Open the DeskBridge dashboard. On <b>Jarvis on this computer</b>, check the code is the same and press <b>Allow</b>. <span class="faint" id="db-left"></span></p>
        <button class="btn" type="button" data-db="cancel">Cancel</button>` : '';
      const busy = d.setup && !d.setup.error && !d.setup.done;
      const install = !d.checked || d.found || p || busy ? '' : d.installed ? '<button class="btn primary" type="button" data-db-setup="start">Start DeskBridge</button>'
        : d.npm ? '<button class="btn primary" type="button" data-db-setup="install">Install &amp; start DeskBridge</button>' : '<a class="btn primary" href="https://nodejs.org/" target="_blank" rel="noreferrer">Get Node.js first ↗</a>';
      const acts = p || busy ? (busy ? `<span class="brain-st busy"><i></i>${esc(d.setup.step || 'Working…')}</span>` : '') : `${install}${d.found && !d.paired && !d.old && !d.off ? '<button class="btn primary" type="button" data-db="pair">Connect DeskBridge</button>' : ''}
        <button class="btn" type="button" data-db="status">Check again</button>
        ${d.paired || d.hasToken ? '<button class="btn" type="button" data-db="forget">Disconnect</button>' : ''}`;
      return `<section class="msec"><p class="desc">Connect DeskBridge so Jarvis can talk to Claude Code, Codex and Gemini CLI on this Mac: start tasks, check sessions and hear the results, all by voice. “What is the website session doing?” “Ask Codex to fix the footer.” Jarvis reads back what it will send and waits for your yes.</p>
        <div class="msec-body"><p class="brain-st ${st.st}" style="font-size:13px"><i></i>${esc(st.text)}</p>
        ${d.message && !d.paired && !p && !busy ? `<p class="faint">${esc(d.message)}</p>` : ''}${code}<div class="db-acts">${acts}</div>
        <div class="db-why"><div><b>Without DeskBridge</b><span>Jarvis talks to one agent at a time, directly (for example Claude Code), and can’t see the sessions you already have open.</span></div>
          <div><b>With DeskBridge</b><span>Jarvis reaches all your sessions and agents at once: Claude Code, Codex and Gemini CLI, with their approvals and results in one place.</span></div></div>
        <div class="db-how" aria-label="How DeskBridge works"><span class="db-node">Jarvis</span><span class="db-arrow">→</span><span class="db-node">DeskBridge<small>on this Mac · paired</small></span><span class="db-arrow">→</span><span class="db-node">Claude Code · Codex · Gemini CLI<small>your sessions</small></span></div>
        <ul class="db-points faint"><li>Sessions you open with <code>deskbridge claude</code> are live: Jarvis can message them, and you see it in that terminal.</li>
          <li>Codex and Gemini CLI sessions are read from their files; messages to them run as background jobs.</li>
          <li>Nothing leaves your Mac: Jarvis talks to DeskBridge on 127.0.0.1, and only in the folders you share in DeskBridge.</li></ul>
        <div class="db-guide"><div class="label">Open Claude Code through DeskBridge</div><p class="faint">In a terminal, start Claude Code with this instead of <code>claude</code> (any claude options work after it):</p>
          <div class="db-cmd"><code>deskbridge claude</code><button type="button" class="btn soft sm" data-copy="deskbridge claude">Copy</button></div></div>
        <p class="faint" style="margin-top:18px">Only on 127.0.0.1. The key DeskBridge gives stays encrypted on this computer and is used only by the Jarvis server. Disconnect forgets it here; remove Jarvis in the DeskBridge dashboard to revoke it there too.</p></div></section>`;
    },
    system: () => turnLogHtml() + `<dl class="kv"><dt>Platform</dt><dd>${esc(platform)}</dd><dt>Claude Code</dt><dd>${esc(claude.version || 'not found')}</dd><dt>Settings file</dt><dd>~/.jarvis/config.json</dd><dt>Log</dt><dd>~/.jarvis/jarvis.log</dd></dl>
      ${autostart.supported ? `<section style="margin-top:24px"><div class="label">Start at login</div>
        <label class="switch-row"><input type="checkbox" id="autostart" ${autostart.on ? 'checked' : ''}><span><b>Start Jarvis when I log in</b><br><span class="faint">Runs Jarvis in the background (a launchd agent) and brings it back if it stops. Turn it off here any time.</span></span></label>
        ${autostart.message ? `<p class="faint">${esc(autostart.message)}</p>` : ''}</section>` : ''}
      <section style="margin-top:24px"><div class="label">Window</div><button class="btn primary" type="button" id="restart">Restart Jarvis</button>
      <button class="btn" type="button" id="redo-onboarding">Run setup again</button></section>`,
  };
  // What Jarvis asks before acting: a level, and the guardrails it always confirms (system.md CONFIRMATIONS).
  const CONFIRM_LEVELS = [['risky', 'Only for guardrails', 'Jarvis just does reading, coding instructions and anything reversible, and asks before the guardrails below.'], ['always', 'Always', 'Jarvis reads back every action that changes something before doing it.'], ['never', 'Almost never', 'Jarvis acts at once. It still asks before payments, security settings and anything that can’t be undone.']];
  function confirmHtml() {
    const lvl = vals.confirmLevel || 'risky', g = Array.isArray(vals.guardrails) ? vals.guardrails : [];
    return `<section class="msec"><h2>Confirmations</h2><p class="desc">When Jarvis asks “Shall I go ahead?”. Typed requests are never read back; spoken ones only when they’re long or unclear.</p>
      <div class="msec-body"><div class="cf-levels" role="radiogroup" aria-label="Confirmations">${CONFIRM_LEVELS.map(([id, name, hint]) => `<label class="cf-level${lvl === id ? ' on' : ''}"><input type="radio" name="confirm-level" value="${id}" ${lvl === id ? 'checked' : ''}><span><b>${name}${id === 'risky' ? ' <span class="chip">RECOMMENDED</span>' : ''}</b><span class="faint">${hint}</span></span></label>`).join('')}</div>
      <div class="cf-guard${lvl === 'never' ? ' off' : ''}"><div class="label">Guardrails: Jarvis always asks before</div>
        <ul class="gr-list">${g.map((x, i) => `<li><span>${esc(x)}</span><button type="button" class="link" data-gr-del="${i}" aria-label="Remove ${esc(x)}">Remove</button></li>`).join('')}</ul>
        <form class="gr-add pill-form" id="gr-add" autocomplete="off"><div class="yt-field"><input id="gr-new" placeholder="Add a guardrail, e.g. running database migrations" maxlength="140"><button class="btn primary sm" type="submit">Add</button></div><button class="link" type="button" data-gr-reset>Reset to the defaults</button></form></div></div></section>`;
  }
  document.addEventListener('change', (e) => { if (e.target.name === 'confirm-level') save({ confirmLevel: e.target.value }); });
  document.addEventListener('submit', (e) => { if (e.target.id !== 'gr-add') return; e.preventDefault(); const v = $('gr-new').value.trim(); if (!v) return; save({ guardrails: [...(vals.guardrails || []), v].slice(0, 25) }); });
  document.addEventListener('click', (e) => {
    const d = e.target.closest('[data-gr-del]'); if (d) { const g = [...(vals.guardrails || [])]; g.splice(+d.dataset.grDel, 1); save({ guardrails: g }); return; }
    if (e.target.closest('[data-gr-reset]')) save({ guardrails: [] });   // empty = the defaults (config.js)
  });
  // Settings › System › Live log: every step of every turn as it happens (turnlog.js), like a terminal:
  // speech-to-text, brain, voice, fallbacks and errors (red, in full). Copy is a small extra.
  const tlog = { lines: [], asked: false, paused: false };
  const KIND = { turn: 'TURN', stt: 'STT ', brain: 'BRAIN', tts: 'TTS ', barge: 'BARGE', timing: 'TIME' };
  function tlLine(l) {
    const t = new Date(l.at), hh = t.toLocaleTimeString([], { hour12: false }) + '.' + String(t.getMilliseconds()).padStart(3, '0');
    return `<div class="tl-l ${esc(l.level || '')} k-${esc(l.kind)}${l.kind === 'turn' && l.phase === 'start' ? ' tl-start' : ''}"><span class="tl-t">${hh}</span><span class="tl-id">${esc((l.turn || '').slice(-4) || '····')}</span><span class="tl-k">${esc(KIND[l.kind] || l.kind)}</span><span class="tl-p">${esc(l.phase || '')}</span><span class="tl-m">${esc(l.msg)}</span></div>`;
  }
  function turnLogHtml() {
    if (!tlog.asked) { tlog.asked = true; act('live:turn-steps'); }
    return `<section class="msec"><h2>Live log</h2><p class="desc">Every step of every turn as it happens: what was heard and by whom, the brain, the voice and its characters, fallbacks and errors. Also saved per turn in ~/.jarvis/turns.jsonl; keys are never written.</p>
      <div class="msec-body"><div class="tl-term" id="tl-term" aria-live="off">${tlog.lines.map(tlLine).join('') || '<div class="tl-l faint">Waiting for the next turn…</div>'}</div>
      <div class="tl-bar"><button type="button" class="link" data-tl-pause>${tlog.paused ? 'Resume' : 'Pause'}</button><button type="button" class="link" data-tl-copy>Copy log</button><button type="button" class="link" data-tl-clear>Clear view</button></div></div></section>`;
  }
  function tlAppend(lines) {
    tlog.lines.push(...lines); if (tlog.lines.length > 400) tlog.lines.splice(0, tlog.lines.length - 400);
    const term = document.getElementById('tl-term'); if (!term || tlog.paused) return;
    const atBottom = term.scrollHeight - term.scrollTop - term.clientHeight < 40;
    if (term.firstElementChild && term.firstElementChild.classList.contains('faint')) term.innerHTML = '';
    term.insertAdjacentHTML('beforeend', lines.map(tlLine).join(''));
    while (term.children.length > 400) term.firstElementChild.remove();
    if (atBottom) term.scrollTop = term.scrollHeight;
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-tl-pause]')) { tlog.paused = !tlog.paused; renderSettings(); const t = document.getElementById('tl-term'); if (t) t.scrollTop = t.scrollHeight; }
    if (e.target.closest('[data-tl-clear]')) { tlog.lines = []; renderSettings(); }
    const c = e.target.closest('[data-tl-copy]');
    if (c) navigator.clipboard.writeText(tlog.lines.map((l) => `${l.at} ${l.turn || '-'} ${l.kind} ${l.phase} ${l.level ? '[' + l.level + '] ' : ''}${l.msg}`).join('\n')).then(() => { c.textContent = 'Copied'; setTimeout(() => { c.textContent = 'Copy log'; }, 1500); });
  });
  // Gemini Nano: what this Chrome can do, and the download (it needs a click to start).
  const nano = { state: '', progress: 0, error: '', startedAt: 0, stuck: false };
  let autostart = { supported: false, on: false, message: '' };
  let dbs = { checked: false, found: false, paired: false, pairing: null, message: '' }, dbTimer = 0;
  function dbTick() {
    clearInterval(dbTimer);
    if (!dbs.pairing) return;
    const show = () => { const el = $('db-left'); const s = Math.max(0, Math.round((dbs.pairing ? dbs.pairing.expiresAt - Date.now() : 0) / 1000)); if (el) el.textContent = `The code expires in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.`; if (!s || !dbs.pairing) clearInterval(dbTimer); };
    show(); dbTimer = setInterval(show, 1000);
  }
  const NANO_DISK_GB = 22;
  async function nanoCheck() { nano.state = window.Nano ? await window.Nano.availability() : 'no-api'; autoPickBrain(); rerenderPanes(); nanoBadge(); }
  /** Is this speech brain set up here (so it can be preselected)? */
  function frontReady(b) {
    if (b.id === 'nano') return nanoUsable();
    if (b.id === 'ollama') return oll.running && oll.models.length > 0;
    if (b.id === 'claude-code') return !!claude.loggedIn;
    if (b.harness) { const h = harnessOf(b); return !!(h && h.installed && h.signedIn !== false); }
    const f = connect['front:' + b.id] || {};
    return (b.fields || []).some((x) => FIELD[x] && FIELD[x].secret && f[x] === '•saved') || (b.id === 'custom' && !!f.customBaseUrl);
  }
  /** Until the person picks one, the speech brain is the first that works here (Nano only when it is ready). */
  function autoPickBrain() {
    if (vals.liveFrontlineChosen || !nano.state) return;
    const cur = FRONT.find((b) => b.id === vals.liveFrontline);
    if (cur && frontReady(cur)) return;
    const first = FRONT.find((b) => frontReady(b));
    if (first && first.id !== vals.liveFrontline) save({ liveFrontline: first.id });
  }
  // While it downloads: watch it (Chrome keeps downloading even if you move on), and call it stuck when
  // nothing has arrived after half a minute.
  let nanoWatch = null;
  function watchNano() {
    clearInterval(nanoWatch);
    nanoWatch = setInterval(async () => {
      const av = await window.Nano.availability();
      if (av === 'available') { nano.state = 'available'; nano.stuck = false; clearInterval(nanoWatch); }
      else if (!nano.progress && Date.now() - nano.startedAt > 30000) nano.stuck = true;
      rerenderPanes(); nanoBadge();
    }, 5000);
  }
  async function nanoDownload() {
    nano.state = 'downloading'; nano.progress = 0; nano.error = ''; nano.startedAt = Date.now(); nano.stuck = false; rerenderPanes(); watchNano();
    try {
      await window.Nano.download((p) => {
        nano.progress = p; nano.stuck = false;
        const bar = document.querySelector('.nano-bar i'); if (bar) bar.style.width = Math.round(p * 100) + '%';
        const t = document.querySelector('.nano-pct'); if (t) t.textContent = Math.round(p * 100) + '%';
        nanoBadge();
      });
      nano.state = 'available';
    } catch (e) { nano.error = String(e && e.message || e); nano.state = await window.Nano.availability(); }
    rerenderPanes(); nanoBadge();
  }
  /** Why Nano can't come down, when we can tell. */
  function nanoBlocker() {
    if (sysInfo.freeDiskGb != null && sysInfo.freeDiskGb < NANO_DISK_GB) return `Chrome needs ${NANO_DISK_GB} GB of free disk to download Gemini Nano, and this computer has ${sysInfo.freeDiskGb} GB free. Free up ${Math.ceil(NANO_DISK_GB - sysInfo.freeDiskGb)} GB or more, then download again. Meanwhile pick another brain.`;
    return '';
  }
  /** A small line under the activity panel while Nano downloads, wherever you are. */
  function nanoBadge() {
    const el = document.getElementById('bgtask'); if (!el) return;
    const on = nano.state === 'downloading' && !!nano.startedAt && !nanoBlocker();
    el.hidden = !on;
    if (on) el.innerHTML = nano.stuck ? `<i class="warn"></i>Gemini Nano download stuck at 0%` : `<i></i>Gemini Nano downloading · ${Math.round(nano.progress * 100)}%<span class="bt-bar"><b style="width:${Math.round(nano.progress * 100)}%"></b></span>`;
  }
  /** Gemini Nano's state in words: [text, dot]. Downloading shows only when this window started it. */
  function nanoStatus() {
    const s2 = nano.state, block = nanoBlocker(), started = !!nano.startedAt;
    if (s2 === 'available') return ['Ready on this computer', 'ok'];
    if (s2 === 'unavailable') return ['This computer can’t run it', 'bad'];
    if (s2 === 'no-api') return ['Turn on Chrome’s built-in AI', 'warn'];
    if (block && (s2 === 'downloadable' || s2 === 'downloading')) return [`Needs ${NANO_DISK_GB} GB free (you have ${sysInfo.freeDiskGb} GB)`, 'bad'];
    if (s2 === 'downloading' && started) return nano.stuck ? ['Stuck at 0%', 'bad'] : [`Downloading… ${Math.round(nano.progress * 100)}%`, 'busy'];
    if (s2 === 'downloading' || s2 === 'downloadable') return ['Needs a one-time download', 'warn'];
    return ['Checking…', 'off'];
  }
  const nanoUsable = () => nano.state === 'available';
  /** What the Nano modal shows: why, or the download and its progress. */
  function nanoBody() {
    const s2 = nano.state, block = nanoBlocker(), started = !!nano.startedAt;
    let body;
    if (s2 === 'available') body = '<p>Gemini Nano is on this computer. Jarvis talks with it, free and private.</p>';
    else if (s2 === 'unavailable') body = '<p>This computer can’t run Gemini Nano: it needs a GPU with more than 4 GB of memory, or 16 GB of RAM and 4 cores. Pick another speech brain.</p>';
    else if (s2 === 'no-api') body = '<p>Chrome’s built-in AI is off. In Chrome open <code>chrome://flags/#prompt-api-for-gemini-nano</code>, set it to Enabled, and restart Chrome. Or pick another speech brain.</p>';
    else if (block) body = `<p class="nano-warn">${esc(block)}</p><button type="button" class="btn soft sm" data-nano-dl>Try anyway</button>`;
    else if (started && s2 === 'downloading') body = nano.stuck ? `<p class="nano-warn">Stuck at 0%: Chrome hasn’t started the download. Open <code>chrome://on-device-internals</code> in a Chrome tab to see the model status, or pick another speech brain meanwhile.</p><button type="button" class="btn soft sm" data-nano-dl>Try again</button>`
      : `<div class="nano-acts"><span class="nano-bar"><i style="width:${Math.round(nano.progress * 100)}%"></i></span><span class="nano-pct">${Math.round(nano.progress * 100)}%</span></div><p class="faint">You can close this and carry on; it keeps downloading.</p>`;
    else body = '<p>Gemini Nano is built into Chrome: free, and nothing leaves this computer. It downloads once (a few GB) and Chrome keeps it.</p><button type="button" class="btn primary" data-nano-dl>Download Gemini Nano</button>';
    return `<div class="connect" data-panel="front:nano">${body}</div>`;
  }
  function nanoTile(b, key, st, chosen) {
    const [text, dot] = nanoStatus();
    return `<div class="brain${chosen ? ' on' : ''}" data-b="${key}">
      <button type="button" class="brain-main" data-front="${b.id}" aria-pressed="${chosen}">
        <span class="brain-top">${brainMark(b)}<span class="radio" aria-hidden="true"></span></span>
        <span class="name">${esc(b.label)}<span class="chip">RECOMMENDED</span></span><span class="brain-desc">${esc(b.desc)}</span>
        <span class="brain-st ${dot}"><i></i>${esc(nano.error || text)}</span></button>
      <span class="brain-acts"><button type="button" class="link" data-connect="front:nano">${nanoUsable() ? 'Details…' : 'Set up…'}</button></span>
    </div>`;
  }
  // Ollama: installed? running? models; start it; pull a small model with progress; test it.
  const oll = { checked: false, installed: false, running: false, models: [], pull: null, msg: null };
  const OLL_PICKS = [['llama3.2:3b', 'Llama 3.2 3B', '2.0 GB'], ['gemma3:4b', 'Gemma 3 4B', '3.3 GB'], ['qwen2.5:3b', 'Qwen 2.5 3B', '1.9 GB']];
  const OLL_DL = { darwin: 'https://ollama.com/download/mac', win32: 'https://ollama.com/download/windows', linux: 'https://ollama.com/download/linux' };
  function ollamaBody() {
    let body;
    if (!oll.checked) body = '<span class="faint" style="font-size:12px">Checking…</span>';
    else if (!oll.installed) body = `<a class="btn primary sm" href="${OLL_DL[platform] || 'https://ollama.com/download'}" target="_blank" rel="noreferrer">Download Ollama</a><button type="button" class="btn soft sm" data-oll="status">I installed it</button>`;
    else if (!oll.running) body = `<button type="button" class="btn primary sm" data-oll="start">Start Ollama</button><span class="faint" style="font-size:12px">It’s installed but not running.</span>`;
    else {
      const cur = vals.ollamaModel && oll.models.some((m) => m.name === vals.ollamaModel || m.name.startsWith(vals.ollamaModel + ':')) ? vals.ollamaModel : (oll.models[0] || {}).name;
      const pull = oll.pull;
      body = (oll.models.length ? `<label class="cf oll-model"><span class="label">Model</span><select data-oll-model>${oll.models.map((m) => `<option value="${esc(m.name)}" ${m.name === cur ? 'selected' : ''}>${esc(m.name)} · ${m.gb} GB</option>`).join('')}</select></label><button type="button" class="btn soft sm" data-oll="test">Test</button>` : '<span class="faint" style="font-size:12px">No models yet. Get a small one:</span>')
        + (pull ? `<span class="nano-bar"><i style="width:${pull.total ? Math.round(pull.completed / pull.total * 100) : 0}%"></i></span><span class="nano-pct">${esc(pull.model)} · ${pull.total ? Math.round(pull.completed / pull.total * 100) + '%' : esc(pull.status || 'starting')}</span>`
          : `<span class="oll-picks">${OLL_PICKS.filter(([id]) => !oll.models.some((m) => m.name === id)).map(([id, n, gb]) => `<button type="button" class="btn soft sm" data-oll="pull" data-model="${id}">Get ${n} · ${gb}</button>`).join('')}</span>`);
    }
    return `<div class="connect" data-panel="front:ollama"><div class="nano-acts">${body}</div>${oll.msg ? `<p class="connect-msg">${esc(oll.msg.message)}</p>` : ''}</div>`;
  }
  function ollamaTile(b, key, chosen) {
    return `<div class="brain${chosen ? ' on' : ''}" data-b="${key}">
      <button type="button" class="brain-main" data-front="${b.id}" aria-pressed="${chosen}">
        <span class="brain-top">${brainMark(b)}<span class="radio" aria-hidden="true"></span></span>
        <span class="name">${esc(b.label)}</span><span class="brain-desc">${esc(b.desc)}</span>
        <span class="brain-st ${oll.running ? 'ok' : oll.installed ? 'warn' : 'off'}"><i></i>${esc(!oll.checked ? 'Checking…' : !oll.installed ? 'Not installed' : !oll.running ? 'Installed, not running' : `Running · ${oll.models.length} model${oll.models.length === 1 ? '' : 's'}`)}</span></button>
      <span class="brain-acts"><button type="button" class="link" data-connect="front:ollama">Set up…</button></span>
      ${chosen ? modelSum(b) : ''}
    </div>`;
  }
  // Getting a key, for the Brain step (MeetInk's pattern): where to get it, the steps, then paste and Test.
  // OpenRouter connects in one click (OAuth with PKCE): the key comes back to Jarvis by itself.
  const KEYHELP = {
    gemini: { url: 'https://aistudio.google.com/apikey', label: 'Get a free key', steps: ['Open Google AI Studio and sign in with any Google account. No card needed.', 'Click <b>Create API key</b> (pick or create any project).', 'Copy the key (it starts with <code>AIza</code>), paste it below and press Test.'], note: 'On the free tier Google may use what you send to improve its models.' },
    openai: { url: 'https://platform.openai.com/api-keys', label: 'Get a key', steps: ['Open OpenAI’s API keys page and sign in.', 'Click <b>Create new secret key</b>.', 'Copy it (it starts with <code>sk-</code>), paste it below and press Test.'], note: 'Paid by use: add credit under Billing first.' },
    anthropic: { url: 'https://console.anthropic.com/settings/keys', label: 'Get a key', steps: ['Open the Anthropic Console and sign in.', 'Click <b>Create Key</b>.', 'Copy it (it starts with <code>sk-ant-</code>), paste it below and press Test.'], note: 'Paid by use: add credit under Billing first.' },
    groq: { url: 'https://console.groq.com/keys', label: 'Get a free key', steps: ['Open the Groq console and sign in.', 'Click <b>Create API Key</b>.', 'Copy it (it starts with <code>gsk_</code>), paste it below and press Test.'], note: 'Free tier with rate limits.' },
    openrouter: { url: 'https://openrouter.ai/settings/keys', label: 'Get a key', oauth: true, steps: ['Press <b>Connect OpenRouter</b>, sign in and approve: the key comes back here by itself.', 'Or open the keys page, create a key and paste it below.'], note: 'Many models; some are free.' },
  };
  function keyHelp(b) {
    const h = KEYHELP[b.id]; if (!h) return '';
    return `<div class="keyhelp">
      <div class="kh-acts">${h.oauth ? '<button type="button" class="btn primary sm" data-or-connect>Connect OpenRouter</button>' : ''}<a class="btn ${h.oauth ? 'soft' : 'primary'} sm" href="${h.url}" target="_blank" rel="noreferrer">${h.label} ↗</a></div>
      <ol>${h.steps.map((x) => `<li>${x}</li>`).join('')}</ol>${h.note ? `<p class="faint">${esc(h.note)}</p>` : ''}</div>`;
  }
  /** A saved key: "Key saved ••••1234 · Change · Remove" instead of an empty field. */
  function keySavedRow(k) {
    if (!keyHints[k]) return '';
    return `<span class="key-saved" data-ks="${k}"><span class="brain-st ok"><i></i>Key saved <span class="ks-last">••••${esc(keyHints[k])}</span></span><button type="button" class="link" data-key-change="${k}">Change</button><button type="button" class="link" data-key-remove="${k}">Remove</button></span>`;
  }
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-key-change]'), r = e.target.closest('[data-key-remove]');
    if (c) { const lab = c.closest('label, .cf'); const inp = lab && lab.querySelector('input[type=password]'); if (inp) { inp.hidden = false; inp.focus(); } c.closest('.key-saved').hidden = true; e.preventDefault(); }
    if (r) { e.preventDefault(); confirmBox('Remove this key?', '<p>Jarvis forgets the saved key here. You can paste it again any time.</p>', 'Remove').then((yes) => { if (yes) act('live:key-remove', { key: r.dataset.keyRemove }); }); }
  });
  function connectPanel(b, key = b.id) {
    const f = connect[key] || {}, t = brainTest[key];
    return `<div class="connect card" data-panel="${key}">${key.startsWith('front:') ? keyHelp(b) : ''}
      <div class="connect-fields">${(b.fields || []).map((k) => { const d = FIELD[k], saved = f[k] === '•saved';
        if (k === 'model') return '';
        return `<label class="cf"><span class="label">${esc(d.label)}</span>${d.secret ? keySavedRow(k) : ''}<input data-field="${k}" type="${d.secret ? 'password' : 'text'}" autocomplete="off" spellcheck="false" placeholder="${esc(d.ph)}" value="${d.secret ? '' : esc(f[k] || '')}" ${d.secret && keyHints[k] ? 'hidden' : ''}></label>`; }).join('')}</div>
      <div class="connect-acts"><button type="button" class="btn primary" data-test="${key}">Test connection</button><button type="button" class="btn soft" data-save="${key}">Save</button>
        <span class="connect-msg ${t ? (t.busy ? '' : t.ok ? 'ok' : 'bad') : ''}">${t ? esc(t.busy ? 'Testing…' : t.message) : 'Keys are stored in your keychain and never logged.'}</span></div>
      ${t && t.sessions && t.sessions.length ? `<div class="connect-sessions">${t.sessions.slice(0, 12).map((x) => `<span class="chip grey">${esc(typeof x === 'string' ? x : x.name || x.title || x.id || '')}</span>`).join('')}</div>` : ''}
      ${testedModels(b, key)}
    </div>`;
  }
  /** After a test that worked: the provider's own models, to pick from right here. */
  function testedModels(b, key) {
    const t = brainTest[key];
    if (!key.startsWith('front:') || !t || !t.ok || !(t.models || []).length) return '';
    return `<div class="connect-models"><div class="label">Model</div>${modelBody(b)}</div>`;
  }
  /** Nothing picked yet: a fast one from the list (its default, else one marked fast), saved at once. */
  function pickFast(b, key) {
    const t = brainTest[key], list = (t && t.models) || [];
    if (!list.length || (connect[key] || {}).model) return;
    const m = list.find((x) => x.id === b.defaultModel) || list.find((x) => /fast/i.test(x.note || '')) || list[0];
    connect[key] = { ...(connect[key] || {}), model: m.id };
    act('live:model', { id: key, model: m.id });
  }
  /** A test result: only that brain's status line and message change, so typed fields stay. */
  function brainNews(id) {
    const b = id.startsWith('front:') ? FRONT.find((x) => 'front:' + x.id === id) : BRAINS.find((x) => x.id === id); if (!b) return;
    const st = brainStatus(b, id), t = brainTest[id] || {};
    if (t.models) document.querySelectorAll(`[data-panel="${id}"] [data-field=model]`).forEach((el) => { const cur = el.value || (connect[id] || {}).model; el.outerHTML = modelField(id, cur); });
    document.querySelectorAll(`[data-b="${id}"] .brain-st`).forEach((el) => { el.className = 'brain-st ' + st.st; el.innerHTML = `<i></i>${esc(st.text)}`; });
    document.querySelectorAll(`[data-panel="${id}"] .connect-msg`).forEach((el) => { el.className = 'connect-msg ' + (t.busy ? '' : t.ok ? 'ok' : 'bad'); el.textContent = t.busy ? 'Testing…' : t.message || ''; });
    if (id.startsWith('front:') && t.ok && (t.models || []).length) {
      pickFast(b, id);
      document.querySelectorAll(`[data-panel="${id}"]`).forEach((p) => { const old = p.querySelector('.connect-models'); const html = testedModels(b, id); if (old) old.outerHTML = html; else p.insertAdjacentHTML('beforeend', html); });
    }
    if (t.sessions && t.sessions.length) document.querySelectorAll(`[data-panel="${id}"]`).forEach((p) => { let box = p.querySelector('.connect-sessions'); if (!box) { box = document.createElement('div'); box.className = 'connect-sessions'; p.append(box); } box.innerHTML = t.sessions.slice(0, 12).map((x) => `<span class="chip grey">${esc(typeof x === 'string' ? x : x.name || x.title || x.id || '')}</span>`).join(''); });
  }
  /** The model: a list once Test has loaded one (with notes), else a text field. */
  function modelField(key, current) {
    const t = brainTest[key], list = t && t.models;
    if (!list || !list.length) return `<input data-field="model" type="text" autocomplete="off" spellcheck="false" placeholder="${esc(FIELD.model.ph)}" value="${esc(current || '')}">`;
    const ids = list.map((m) => m.id);
    return `<select data-field="model">${current && !ids.includes(current) ? `<option value="${esc(current)}">${esc(current)}</option>` : ''}${list.map((m) => `<option value="${esc(m.id)}" ${m.id === current ? 'selected' : ''}>${esc(m.id)}${m.note ? ' — ' + esc(m.note) : ''}</option>`).join('')}</select>`;
  }
  function panelValues(id) {
    const out = {}, panel = document.querySelector(`[data-panel="${id}"]`);
    if (panel) panel.querySelectorAll('input[data-field], select[data-field]').forEach((i) => { if (i.value.trim()) out[i.dataset.field] = i.value.trim(); });
    return out;
  }
  function answerHtml() {
    return `<section class="msec"><h2>When to answer</h2><div class="msec-body"><div class="tiles c2" style="max-width:560px">
      ${tile({ on: !vals.requireEndWord, art: earArt(false), name: 'When I pause', hint: 'Answer as soon as you stop talking', data: 'data-endword="0"' })}
      ${tile({ on: !!vals.requireEndWord, art: earArt(true), name: 'When I say “over”', hint: 'Wait for the end word, for long thoughts', data: 'data-endword="1"' })}</div></div></section>`;
  }
  function voiceTts(t) {
    return `<section class="msec"><h2>Jarvis’s voice</h2><p class="desc">Who speaks the answers. Chrome’s voices are free; others need a key. Play the voices and choose.</p>
        <div class="msec-body">${providerGrid(TTS, 'tts', t.provider || 'chrome', TTS.map((x) => x.id))}</div></section>`;
  }
  /** The main providers in a fixed grid, the rest under "More providers" (open when one of them is chosen). */
  // ---------- the speech brain's model ----------
  /** The model this speech brain uses: the one picked, else its default. */
  function modelOf(b) {
    const picked = (connect['front:' + b.id] || {}).model;
    if (picked) return picked;
    if (b.defaultModel) return b.defaultModel;
    if (b.id === 'ollama') return vals.ollamaModel || '';
    if (b.id === 'gemini') return vals.geminiModel || 'gemini-flash-latest';
    if (b.id === 'anthropic') return vals.anthropicModel || '';
    if (b.id === 'openai') return vals.openaiModel || '';
    return '';
  }
  function modelSum(b) {
    const m = modelOf(b), note = ((brainTest['front:' + b.id] || {}).models || []).find((x) => x.id === m);
    return `<span class="sel-sum"><span>${m ? esc(m) + (note && note.note ? ` · <span class="faint">${esc(note.note)}</span>` : '') : 'No model picked yet'}</span><button type="button" class="link" data-model-change="${b.id}">Change model</button></span>`;
  }
  function modelList(b) {
    if (b.id === 'ollama') return oll.models.map((m) => ({ id: m.name, note: `${(m.size / 1e9 || 0).toFixed(1)} GB · local/private` }));
    return (brainTest['front:' + b.id] || {}).models || null;
  }
  function modelBody(b) {
    const key = 'front:' + b.id, t = brainTest[key] || {}, list = modelList(b), cur = modelOf(b);
    let rows;
    if (b.id === 'ollama' && !oll.running) rows = '<p class="faint">Ollama isn’t running. Set it up first (Set up… on its card).</p>';
    else if (!list && t.busy) rows = '<p class="faint">Loading the models…</p>';
    else if (!list) rows = `<p class="connect-msg bad">${esc(t.message || 'Couldn’t load the models.')}</p><button type="button" class="btn soft sm" data-connect="${key}">Set up…</button>`;
    else rows = `${list.length > 8 ? '<input class="m-q" data-msearch type="search" placeholder="Search models…" autocomplete="off" spellcheck="false">' : ''}
      <div class="m-list">${list.map((m) => `<button type="button" class="m-row${m.id === cur ? ' on' : ''}" data-pick-model="${esc(m.id)}"><span class="radio" aria-hidden="true"></span><span class="m-id">${esc(m.id)}</span>${m.note ? `<span class="m-note">${esc(m.note)}</span>` : ''}</button>`).join('') || '<p class="faint">No models yet.</p>'}</div>`;
    const pulls = b.id === 'ollama' && oll.running ? `<div class="oll-picks">${oll.pull ? `<span class="nano-bar"><i style="width:${oll.pull.total ? Math.round(oll.pull.completed / oll.pull.total * 100) : 0}%"></i></span><span class="nano-pct">${esc(oll.pull.model)}</span>` : OLL_PICKS.filter(([id]) => !oll.models.some((m) => m.name === id)).map(([id, n, gb]) => `<button type="button" class="btn soft sm" data-oll="pull" data-model="${id}">Get ${n} · ${gb}</button>`).join('')}</div>` : '';
    return `<div class="m-pick">${rows}${pulls}</div>`;
  }
  function openModels(id) {
    const b = FRONT.find((x) => x.id === id); if (!b) return;
    const key = 'front:' + id;
    if (id === 'ollama') { if (!oll.checked) act('live:ollama', { op: 'status' }); }
    else if (!(brainTest[key] || {}).models) { brainTest[key] = { busy: true }; act('live:brain-test', { id: key, values: { listOnly: true } }); }
    openModal('model', id);
  }
  // ---------- the settings modal ----------
  let modal = null;   // { kind: 'stt' | 'tts' | 'rt' | 'front' | 'agent', id }
  function modalFor(kind, id) {
    if (kind === 'stt') { const p = STT.find((x) => x.id === id); return p && { title: `${p.label} · Listening`, mark: brainMark(p), body: sttPanel(p) }; }
    if (kind === 'tts') { const p = TTS.find((x) => x.id === id); return p && { title: `${p.label} · Voice`, mark: brainMark(p), body: ttsPanel(p) }; }
    if (kind === 'rt') { const p = REALTIME.find((x) => x.id === id); return p && { title: `${p.label} · Ready-made voice`, mark: brainMark(p), body: rtPanel(p) }; }
    if (kind === 'front') { const b = FRONT.find((x) => x.id === id); return b && { title: `${b.label} · Speech brain`, mark: brainMark(b), body: id === 'nano' ? nanoBody() : id === 'ollama' ? ollamaBody() : connectPanel(b, 'front:' + b.id) }; }
    if (kind === 'model') { const b = FRONT.find((x) => x.id === id); return b && { title: `${b.label} · Model`, mark: brainMark(b), body: modelBody(b) }; }
    if (kind === 'agent') { const b = BRAINS.find((x) => x.id === id); return b && { title: `${b.label} · Harness agent`, mark: brainMark(b), body: connectPanel(b, b.id) }; }
    if (kind === 'newsess') return { title: 'New session', mark: '<span class="mono">+</span>', body: newSessForm() };
    return null;
  }
  function openModal(kind, id) { modal = { kind, id }; renderModal(); $('modal').hidden = false; setTimeout(() => { const f = $('modal-body').querySelector('input:not([type=range]), button'); if (f) f.focus(); }, 30); }
  function renderModal() {
    if (!modal) return;
    const m = modalFor(modal.kind, modal.id); if (!m) return closeModal();
    $('modal-title').textContent = m.title; $('modal-mark').innerHTML = m.mark;
    const keep = $('modal-body').querySelector('.voice-list'), top = keep ? keep.scrollTop : 0;
    $('modal-body').innerHTML = m.body;
    const vl = $('modal-body').querySelector('.voice-list'); if (vl) vl.scrollTop = top;
  }
  function closeModal() { modal = null; $('modal').hidden = true; $('modal-body').innerHTML = ''; stopPreview(); }
  $('modal-x').addEventListener('click', closeModal);
  $('modal-done').addEventListener('click', () => {
    // Done saves what was typed: keys, endpoints (Brain and agents), then closes.
    const panel = $('modal-body').querySelector('[data-panel]');
    if (panel) { const id = panel.dataset.panel, v = panelValues(id); if (Object.keys(v).length) act('live:brain-save', { id, values: v }); }
    const vp = $('modal-body').querySelector('[data-vpanel]');
    if (vp) { const v = vValues(vp); if (Object.keys(v).length) act('live:voice-save', { values: v }); }
    closeModal();
  });
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal')) closeModal(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && modal && !document.querySelector('.lp-pop:not([hidden])')) closeModal(); });
  function providerGrid(list, kind, current, main) {
    const top = list.filter((p) => main.includes(p.id)), more = list.filter((p) => !main.includes(p.id));
    const open = vstate.moreOpen[kind] || more.some((p) => p.id === current);
    return `<div class="brains">${top.map((p) => providerTile(p, kind, current === p.id)).join('')}</div>
      ${more.length ? `<details class="more-prov" data-more="${kind}" ${open ? 'open' : ''}><summary>More providers <span class="faint">· ${more.length}</span></summary><div class="brains">${more.map((p) => providerTile(p, kind, current === p.id)).join('')}</div></details>` : ''}`;
  }
  function providerTile(p, kind, chosen) {
    const keyed = !p.key || (keysSaved[p.key]);
    const st = p.soon ? { text: 'Coming soon', st: 'off' } : p.free ? { text: 'Free · no key', st: 'ok' } : !p.key ? { text: 'On this computer', st: 'ok' } : keyed ? { text: 'Key saved', st: 'ok' } : { text: 'Needs a key', st: 'off' };
    const open = ({ tts: vstate.ttsOpen, stt: vstate.sttOpen, rt: vstate.rtOpen })[kind] === p.id;
    const chip = p.free ? '<span class="chip">FREE</span>' : p.soon ? '<span class="chip grey">SOON</span>' : '';
    return `<div class="brain${chosen ? ' on' : ''}${p.soon ? ' soon' : ''}" data-b="${kind}:${p.id}">
      <button type="button" class="brain-main" data-prov="${kind}:${p.id}" aria-pressed="${chosen}" ${p.soon ? 'disabled' : ''}>
        <span class="brain-top">${brainMark(p)}<span class="radio" aria-hidden="true"></span></span>
        <span class="name">${esc(p.label)}${chip}</span><span class="brain-desc">${esc(p.desc)}</span>
        <span class="brain-st ${st.st}"><i></i>${esc(st.text)}</span></button>
      ${chosen && (kind === 'stt' || kind === 'tts') ? `<span class="sel-sum"><span>${esc(selSummary(kind, p))}</span><button type="button" class="link" data-change="${kind}:${p.id}">Change</button></span>` : ''}
    </div>`;
  }
  /** What the chosen provider is set to, in a line: language and mic, or voice and language. */
  function selSummary(kind, p) {
    if (kind === 'stt') {
      const t = vals.liveStt || {};
      const lang = t.lang || (p.id === 'chrome' ? defaultLang() : '');
      const mic = vstate.mics.find((d) => d.deviceId === (t.mic || '')) || vstate.mics.find((d) => d.deviceId === 'default');
      return `${langName(lang)} · ${mic && mic.label ? mic.label.replace(/^Default - /, '') : 'Default mic'}`;
    }
    const t = vals.liveTts || {};
    const v = (vstate.voices[p.id] || []).find((x) => x.id === t.voice);
    return v ? `${v.name} · ${langName(String(v.lang || '').split(/[,\s]/)[0]) || v.lang}` : t.voice ? t.voice : 'Default voice · press Change to pick one';
  }
  function rtPanel(p) {
    const m = vstate.msg['rt:' + p.id];
    return `<div class="connect card vpanel" data-vpanel="rt:${p.id}">
      <div class="connect-fields">${keyField(p)}${p.agent ? `<label class="cf"><span class="label">Agent ID</span><input data-vagent type="text" autocomplete="off" placeholder="From your ElevenLabs agent" value="${esc((vals.liveRealtime || {}).agent || '')}"></label>` : ''}</div>
      <div class="connect-acts"><button type="button" class="btn primary" data-rttest="${p.id}">Test and save</button>
        <span class="connect-msg ${m ? (m.ok ? 'ok' : 'bad') : ''}">${esc(m ? m.message : 'The key is stored in your keychain. Talking through it arrives in the next update; until then Jarvis uses your own setup.')}</span></div></div>`;
  }
  // Where each voice provider's key comes from: the page, one line of how-to, and what it costs.
  const VKEYHELP = {
    geminiApiKey: { url: 'https://aistudio.google.com/apikey', how: 'Sign in to Google AI Studio, click Create API key, copy it.', cost: 'Free tier, no card needed (with limits).' },
    openaiApiKey: { url: 'https://platform.openai.com/api-keys', how: 'Sign in, click Create new secret key, copy it.', cost: 'Paid by use: add credit under Billing first.' },
    elevenLabsApiKey: { url: 'https://elevenlabs.io/app/settings/api-keys', how: 'Sign in, open your profile → API keys, create one and copy it.', cost: 'Free plan with a small monthly allowance; paid plans for more.' },
    humeApiKey: { url: 'https://platform.hume.ai/settings/keys', how: 'Sign in to the Hume platform, open API keys, copy the API key.', cost: 'Paid by use; see Hume’s pricing page for any starting credit.' },
    deepgramApiKey: { url: 'https://console.deepgram.com/', how: 'Sign in to the Deepgram console, open API Keys, create one.', cost: 'Free credit to start, then paid by use.' },
    cartesiaApiKey: { url: 'https://play.cartesia.ai/keys', how: 'Sign in, open API keys, create one and copy it.', cost: 'Free tier with limited credits; paid plans for more.' },
    fishApiKey: { url: 'https://fish.audio/app/api-keys/', how: 'Sign in, open API keys, create one and copy it.', cost: 'API credit is billed separately from Fish Audio’s app plans; paid by use.' },
    googleCloudApiKey: { url: 'https://console.cloud.google.com/apis/credentials', how: 'Turn on the Text-to-Speech / Speech-to-Text API, then Create credentials → API key.', cost: 'Monthly free tier; needs a billing account.' },
    azureSpeechKey: { url: 'https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices', how: 'Create a Speech resource, then copy Key 1 and its region from Keys and Endpoint.', cost: 'Free tier (F0) with monthly limits.' },
    groqApiKey: { url: 'https://console.groq.com/keys', how: 'Sign in to the Groq console, click Create API Key, copy it.', cost: 'Free tier with rate limits; very fast.' },
    assemblyaiApiKey: { url: 'https://www.assemblyai.com/app/api-keys', how: 'Sign in, open API Keys, copy your key.', cost: 'Free credit to start, then paid by use.' },
  };
  function keyField(p) {
    if (!p.key) return '';
    const h = VKEYHELP[p.key];
    return `<label class="cf"><span class="label">${esc(p.label)} API key${h ? ` · <a href="${h.url}" target="_blank" rel="noreferrer">Get API key ↗</a>` : ''}</span>${keySavedRow(p.key)}<input data-vkey="${p.key}" type="password" autocomplete="off" placeholder="Paste your key" ${keyHints[p.key] ? 'hidden' : ''}>${h && !keyHints[p.key] ? `<span class="cf-hint">${esc(h.how)} <b>${esc(h.cost)}</b> Stored encrypted in your keychain, never shown again.</span>` : ''}</label>`
      + (p.region ? `<label class="cf"><span class="label">Azure region</span><input data-vregion type="text" autocomplete="off" placeholder="e.g. centralindia" value="${esc(azureRegion)}"></label>` : '');
  }
  // The local voice server (Kokoro, Whisper): its state and a Start button, in their panels.
  let lvState = { state: 'unknown', reason: '' };
  function localVoiceRow(p) {
    if (p.id !== 'kokoro' && p.id !== 'whisper') return '';
    if (lvState.state === 'unknown') { lvState.state = 'checking'; act('live:local-voice', { op: 'status' }); }
    const s = lvState.state, st = s === 'running' ? 'ok' : s === 'starting' || s === 'checking' ? 'busy' : s === 'failed' ? 'bad' : 'off';
    const txt = { running: 'The local voice is running', starting: 'Starting the local voice…', checking: 'Checking…', failed: 'The local voice didn’t start', off: 'The local voice isn’t running' }[s] || '';
    return `<div class="lv-row"><span class="brain-st ${st}"><i></i>${esc(txt)}</span>${s !== 'running' && s !== 'starting' ? '<button type="button" class="btn primary sm" data-lv-start>Start local voice</button>' : ''}${lvState.reason ? `<span class="faint">${esc(lvState.reason)}</span>` : ''}${s !== 'running' ? '<span class="faint">Until it runs, Chrome’s voice speaks.</span>' : ''}</div>`;
  }
  document.addEventListener('click', (e) => { if (e.target.closest('[data-lv-start]')) { lvState = { state: 'starting', reason: '' }; rerenderPanes(); act('live:local-voice', { op: 'start' }); } });
  function ttsPanel(p) {
    const t = vals.liveTts || {}, list = vstate.voices[p.id] || [], m = vstate.msg['tts:' + p.id];
    const q = (vstate.filterText || '').toLowerCase();
    const shown = list.filter((v) => !q || `${v.name} ${v.lang} ${langName(String(v.lang || '').split(/[,\s]/)[0])} ${v.note || ''}`.toLowerCase().includes(q));
    return `<div class="connect card vpanel voice-panel" data-vpanel="tts:${p.id}">${localVoiceRow(p)}
      <div class="connect-fields">${keyField(p)}<label class="cf"><span class="label">Speed · <b id="spd-v">${(t.provider === p.id ? t.speed : 1) || 1}×</b></span><input data-vspeed type="range" min="0.7" max="1.4" step="0.05" value="${(t.provider === p.id ? t.speed : 1) || 1}"></label></div>
      <div class="connect-acts"><button type="button" class="btn primary" data-vload="${p.id}">${list.length ? 'Reload voices' : 'Load voices'}</button>
        <input class="vfilter" data-vfilter-text type="search" placeholder="Filter by language or name…" value="${esc(vstate.filterText || '')}" aria-label="Filter voices">
        <span class="connect-msg ${m ? (m.ok ? 'ok' : 'bad') : ''}">${esc(m ? m.message : 'Play any voice; pick the one you like.')}</span></div>
      ${shown.length ? `<div class="voice-list">${shown.slice(0, 120).map((v) => { const on = t.provider === p.id && t.voice === v.id;
        return `<div class="voice-row${on ? ' on' : ''}" data-lang="${esc(langName(String(v.lang || '').split(/[,\s]/)[0]).toLowerCase())}"><button type="button" class="play${vstate.playing === `${p.id}|${v.id}` ? ' on' : ''}" data-vplay="${p.id}|${esc(v.id)}" aria-label="${vstate.playing === `${p.id}|${v.id}` ? 'Stop' : 'Play'} ${esc(v.name)}">${vstate.playing === `${p.id}|${v.id}` ? '■' : '▶'}</button><span class="vn">${esc(v.name)}</span><span class="vl">${esc(v.lang || '')}${v.note ? ' · ' + esc(v.note) : ''}</span><button type="button" class="btn ${on ? 'primary' : 'soft'} sm" data-vuse="${p.id}|${esc(v.id)}">${on ? 'Chosen' : 'Use'}</button></div>`; }).join('')}</div>` : ''}
    </div>`;
  }
  function sttPanel(p) {
    const t = vals.liveStt || {}, m = vstate.msg['stt:' + p.id];
    const lang = t.provider === p.id && t.lang !== undefined && (t.lang || p.id !== 'chrome') ? t.lang : p.id === 'chrome' ? defaultLang() : '';
    const mics = vstate.mics.length ? vstate.mics : [{ deviceId: '', label: 'System default' }];
    return `<div class="connect card vpanel" data-vpanel="stt:${p.id}">${localVoiceRow(p)}
      <div class="vp-grid">${keyField(p)}
        <div class="cf"><span class="label">Language</span>${langBox(lang, p.id !== 'chrome')}${p.id === 'chrome' ? '<span class="cf-hint">Chrome needs to be told the language you speak.</span>' : ''}</div>
        <label class="cf"><span class="label">Microphone</span><select data-vmic>${mics.map((d) => `<option value="${esc(d.deviceId)}" ${t.mic === d.deviceId ? 'selected' : ''}>${esc(d.label || 'Microphone')}</option>`).join('')}</select></label></div>
      <div class="vp-test"><button type="button" class="btn primary" data-vhear="${p.id}">Test the mic</button>${p.id === 'chrome' ? '' : '<span class="meter"><i></i></span>'}
        <span class="connect-msg ${m ? (m.ok ? 'ok' : 'bad') : ''}">${esc(m ? m.message : 'Press Test and say something.')}</span></div>
      ${vstate.heard ? `<div class="heard">“${esc(vstate.heard)}”</div>` : ''}
    </div>`;
  }
  function vValues(panel) {
    const out = {}; if (!panel) return out;
    panel.querySelectorAll('input[data-vkey]').forEach((i) => { if (i.value.trim()) out[i.dataset.vkey] = i.value.trim(); });
    const r = panel.querySelector('input[data-vregion]'); if (r && r.value.trim()) out.azureSpeechRegion = r.value.trim();
    return out;
  }
  async function listMics() {
    try { vstate.mics = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'); } catch { vstate.mics = []; }
  }
  /** Four seconds from the chosen mic, sent to the provider; the level shows while it records. */
  async function micTest(provider, panel) {
    const msgEl = panel.querySelector('.connect-msg'), meter = panel.querySelector('.meter i');
    const mic = (panel.querySelector('select[data-vmic]') || {}).value || '';
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: mic ? { deviceId: { exact: mic } } : true }); }
    catch (e) { msgEl.className = 'connect-msg bad'; msgEl.textContent = 'No microphone: allow it in Permissions.'; return; }
    await listMics();
    const ctx = new AudioContext(), an = ctx.createAnalyser(); ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize), rec = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' }), parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    msgEl.className = 'connect-msg'; msgEl.textContent = 'Listening… say something.';
    const tick = setInterval(() => { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); meter.style.width = Math.min(100, m / 1.28 * 1.5) + '%'; }, 60);
    rec.start();
    await new Promise((r) => setTimeout(r, 4000));
    rec.stop(); await new Promise((r) => { rec.onstop = r; });
    clearInterval(tick); meter.style.width = '0%'; stream.getTracks().forEach((t) => t.stop()); ctx.close();
    const b = await new Blob(parts, { type: 'audio/webm' }).arrayBuffer();
    let bin = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    msgEl.textContent = 'Turning it into words…';
    act('live:hear', { provider, audio: btoa(bin), lang: langOf(panel.querySelector('[data-lp] .lp-btn')), values: vValues(panel) });
  }
  // Chrome's own voices and speech recognition run here, with no key and no server.
  function chromeVoices() {
    return new Promise((res) => {
      const get = () => speechSynthesis.getVoices();
      if (get().length) return res(get());
      speechSynthesis.onvoiceschanged = () => res(get());
      setTimeout(() => res(get()), 1500);
    });
  }
  const SAMPLES = { hi: 'Namaste, main Jarvis hoon.', es: 'Hola, soy Jarvis.', fr: 'Bonjour, je suis Jarvis.', de: 'Hallo, ich bin Jarvis.', pt: 'Olá, eu sou o Jarvis.', ja: 'こんにちは、ジャービスです。', ar: 'مرحبًا، أنا جارفيس.', en: 'Hello, I’m Jarvis. How can I help?' };
  async function chromeListVoices() {
    const mine = navigator.language.split('-')[0];
    const list = (await chromeVoices()).map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang, note: v.localService ? 'on this computer' : 'online' }));
    list.sort((a, b) => (b.lang.startsWith(mine) - a.lang.startsWith(mine)) || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
    vstate.voices.chrome = list;
    // Built-in with no voice picked yet: the first in the person's language, so it says which.
    const tt = vals.liveTts || {};
    if ((tt.provider || 'chrome') === 'chrome' && !tt.voice && list[0]) { save({ liveTts: { ...tt, provider: 'chrome', voice: list[0].id } }); act('live:voice-save', { values: { tts: vals.liveTts } }); }
    vstate.msg['tts:chrome'] = { ok: list.length > 0, message: list.length ? `${list.length} voices` : 'No voices found in this browser.' };
    rerenderPanes();
  }
  // One preview at a time: ▶ plays, ■ stops; another voice, closing the modal or leaving the step stops it.
  let previewAudio = null;
  function stopPreview() {
    try { speechSynthesis.cancel(); } catch {}
    if (previewAudio) { previewAudio.pause(); previewAudio = null; }
    vstate.playing = null;
    document.querySelectorAll('button[data-vplay]').forEach((x) => { x.textContent = '▶'; x.classList.remove('on'); x.setAttribute('aria-label', x.getAttribute('aria-label').replace(/^Stop/, 'Play')); });
  }
  function markPlaying(key) {
    vstate.playing = key;
    document.querySelectorAll('button[data-vplay]').forEach((x) => { const on = x.dataset.vplay === key; x.textContent = on ? '■' : '▶'; x.classList.toggle('on', on); });
  }
  async function chromeSpeak(voiceId, speed) {
    const v = (await chromeVoices()).find((x) => x.voiceURI === voiceId);
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(SAMPLES[(v ? v.lang : 'en').split('-')[0]] || SAMPLES.en);
    if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = speed || 1;
    u.onend = () => { if (vstate.playing === `chrome|${voiceId}`) stopPreview(); };
    speechSynthesis.speak(u);
  }
  function chromeHear(panel) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const msgEl = panel.querySelector('.connect-msg');
    if (!SR) { msgEl.className = 'connect-msg bad'; msgEl.textContent = 'This browser has no built-in speech recognition. Use Chrome, or pick another option.'; return; }
    const r = new SR();
    r.lang = chromeTag(langOf(panel.querySelector('[data-lp] .lp-btn')));
    r.interimResults = true; r.continuous = true;
    let heard = '';
    let box = panel.querySelector('.heard'); if (!box) { box = document.createElement('div'); box.className = 'heard'; panel.append(box); }
    r.onresult = (e) => { heard = [...e.results].map((x) => x[0].transcript).join(' '); box.textContent = `“${heard}”`; };
    r.onerror = (e) => { msgEl.className = 'connect-msg bad'; msgEl.textContent = e.error === 'not-allowed' ? 'The mic is blocked for this window: allow it in Permissions.' : e.error === 'network' ? 'Chrome’s speech recognition needs the internet.' : `Speech recognition: ${e.error}`; };
    r.onend = () => { if (!msgEl.classList.contains('bad')) { msgEl.className = 'connect-msg ok'; msgEl.textContent = heard ? 'Heard you:' : 'Heard nothing. Check the mic, and try again.'; } vstate.heard = heard; };
    msgEl.className = 'connect-msg'; msgEl.textContent = `Listening in ${langName(r.lang)}… say something.`;
    r.start();
    setTimeout(() => { try { r.stop(); } catch {} }, 6000);
  }
  function voiceClick(e) {
    const b = e.target.closest('button'); if (!b) return false;
    const d = b.dataset, panel = b.closest('[data-vpanel]');
    if ('lpToggle' in d) { const pop = b.nextElementSibling; const open = pop.hidden; document.querySelectorAll('.lp-pop').forEach((x) => { x.hidden = true; }); pop.hidden = !open; b.setAttribute('aria-expanded', String(open)); if (open) { const r = b.getBoundingClientRect(); pop.classList.toggle('up', r.bottom + 340 > innerHeight && r.top > 360); const q = pop.querySelector('.lp-q'); q.value = ''; pop.querySelectorAll('[data-lp-pick]').forEach((x) => { x.hidden = false; }); q.focus(); const on = pop.querySelector('.on'); if (on) on.scrollIntoView({ block: 'center' }); } return 'keep'; }
    if (d.lpPick !== undefined) {
      const lp = b.closest('[data-lp]'), btn = lp.querySelector('.lp-btn');
      btn.dataset.value = d.lpPick; btn.querySelector('span').textContent = langName(d.lpPick); btn.querySelector('small').textContent = d.lpPick && d.lpPick !== 'hinglish' ? d.lpPick : '';
      lp.querySelectorAll('[data-lp-pick]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
      lp.querySelector('.lp-pop').hidden = true; btn.setAttribute('aria-expanded', 'false');
      // Choosing the language is saving it.
      if (panel && panel.dataset.vpanel.startsWith('stt:')) { save({ liveStt: { ...(vals.liveStt || {}), provider: panel.dataset.vpanel.slice(4), lang: d.lpPick } }); act('live:voice-save', { values: { stt: vals.liveStt } }); }
      return 'keep';
    }
    if (d.prov) {
      const [kind, id] = d.prov.split(':');
      if (kind === 'rt') { save({ liveRealtime: { ...(vals.liveRealtime || {}), provider: id } }); act('live:voice-save', { values: { realtime: vals.liveRealtime } }); openModal('rt', id); return true; }
      if (kind === 'tts') { save({ liveTts: { ...(vals.liveTts || {}), provider: id } }); openModal('tts', id); if (id === 'chrome' && !vstate.voices.chrome) chromeListVoices(); }
      else { vstate.heard = ''; save({ liveStt: { ...(vals.liveStt || {}), provider: id, lang: id === 'chrome' ? defaultLang() : '' } }); openModal('stt', id); listMics().then(rerenderPanes); }
      act('live:voice-save', { values: kind === 'tts' ? { tts: vals.liveTts } : { stt: vals.liveStt } });
      return true;
    }
    if (d.vopen) { const [kind, id] = d.vopen.split(':'); if (kind === 'rt') { vstate.rtOpen = vstate.rtOpen === id ? '' : id; return true; } if (kind === 'tts') vstate.ttsOpen = vstate.ttsOpen === id ? '' : id; else { vstate.sttOpen = vstate.sttOpen === id ? '' : id; listMics().then(rerenderPanes); } return true; }
    if (d.change) { const [kind, id] = d.change.split(':'); openModal(kind, id); return 'keep'; }
    if (d.vload === 'chrome') { chromeListVoices(); return 'keep'; }
    if (d.vload) { vstate.msg['tts:' + d.vload] = { ok: true, message: 'Loading voices…' }; act('live:voices', { provider: d.vload, values: vValues(panel) }); const vv = vValues(panel); if (Object.keys(vv).length) act('live:voice-save', { values: vv }); return true; }
    if (d.rttest) { const agent = (panel.querySelector('input[data-vagent]') || {}).value || ''; vstate.msg['rt:' + d.rttest] = { ok: true, message: 'Testing…' }; save({ liveRealtime: { provider: d.rttest, agent } }); act('live:voice-save', { values: { ...vValues(panel), realtime: { provider: d.rttest, agent } } }); act('live:realtime-test', { provider: d.rttest, values: vValues(panel) }); return true; }
    if (d.rtsave) { const agent = (panel.querySelector('input[data-vagent]') || {}).value || ''; save({ liveRealtime: { provider: d.rtsave, agent } }); act('live:voice-save', { values: { ...vValues(panel), realtime: { provider: d.rtsave, agent } } }); vstate.msg['rt:' + d.rtsave] = { ok: true, message: 'Saved.' }; return true; }
    if (d.vplay && vstate.playing === d.vplay) { stopPreview(); return 'keep'; }
    if (d.vplay) { stopPreview(); markPlaying(d.vplay); }
    if (d.vplay && d.vplay.startsWith('chrome|')) { chromeSpeak(d.vplay.slice(7), +(panel.querySelector('input[data-vspeed]') || {}).value || 1); return 'keep'; }
    if (d.vplay) { const [prov, voice] = d.vplay.split('|'); act('live:preview', { provider: prov, voice, speed: +(panel.querySelector('input[data-vspeed]') || {}).value || 1, values: vValues(panel) }); return 'keep'; }
    if (d.vuse) { const [prov, voice] = d.vuse.split('|'); const speed = +(panel.querySelector('input[data-vspeed]') || {}).value || 1; save({ liveTts: { provider: prov, voice, speed } }); act('live:voice-save', { values: { ...vValues(panel), tts: vals.liveTts } }); return true; }
    if (d.vhear === 'chrome') { chromeHear(panel); return 'keep'; }
    if (d.vhear) { micTest(d.vhear, panel); return 'keep'; }
    if (d.vsavestt) { save({ liveStt: { provider: d.vsavestt, lang: langOf(panel.querySelector('[data-lp] .lp-btn')), mic: panel.querySelector('select[data-vmic]').value } }); act('live:voice-save', { values: { ...vValues(panel), stt: vals.liveStt } }); vstate.msg['stt:' + d.vsavestt] = { ok: true, message: 'Saved.' }; return true; }
    return false;
  }
  /** The microphone is this window's own: Chrome asks once for the page and remembers. */
  async function micStatus() {
    try { const p = await navigator.permissions.query({ name: 'microphone' }); micPerm = p.state; p.onchange = () => { micPerm = p.state; rerenderPanes(); }; } catch { micPerm = ''; }
    rerenderPanes();
  }
  async function askMic() {
    try { const st = await navigator.mediaDevices.getUserMedia({ audio: true }); st.getTracks().forEach((t) => t.stop()); micPerm = 'granted'; }
    catch { micPerm = 'denied'; }
    rerenderPanes();
  }
  function waveArt(id) {
    const amp = { kokoro: 14, native: 9, edge: 11, elevenlabs: 16 }[id] || 10;
    let d = 'M4 40'; for (let x = 4; x <= 96; x += 4) d += ` L${x} ${(40 + Math.sin(x / 6 + amp) * amp * Math.sin(x / 31 * Math.PI)).toFixed(1)}`;
    return `<svg viewBox="0 0 100 80" width="110" height="70" aria-hidden="true"><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round"/></svg>`;
  }
  function earArt(endWord) {
    const bars = Array.from({ length: 14 }, (_, i) => { const h = i < 9 ? 8 + Math.abs(Math.sin(i * 1.7)) * 26 : 3; return `<rect x="${6 + i * 6}" y="${40 - h / 2}" width="3" height="${h}" rx="1.5" fill="var(--accent)" opacity="${i < 9 ? 0.9 : 0.35}"/>`; }).join('');
    return `<svg viewBox="0 0 100 80" width="110" height="70" aria-hidden="true">${bars}${endWord ? '<text x="70" y="45" font-size="13" font-weight="700" fill="var(--fg)">over</text>' : '<circle cx="84" cy="40" r="5" fill="var(--success)"/>'}</svg>`;
  }
  const micArt = () => `<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="1.6" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;

  // One click handler for every pane, wherever it is shown.
  function paneClick(e) {
    if (e.target.closest('#ns-form')) return;   // the New session form handles itself (submit)
    const v = voiceClick(e); if (v === 'keep') return; if (v) { rerenderPanes(); return; }
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    const d = b.dataset;
    if ('obSkip' in d) { go(step + 1); return; }
    if ('goDb' in d) { setSection = 'deskbridge'; if (view !== 'settings') showView('settings'); else renderSettings(); return; }
    if (d.copy) { navigator.clipboard.writeText(d.copy).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); }, () => { b.textContent = 'Select and copy'; }); return; }
    if (d.dbSetup) {
      const inst = d.dbSetup === 'install';
      confirmBox(inst ? 'Install and start DeskBridge?' : 'Start DeskBridge?', `<p>Jarvis will run on this Mac:</p><pre class="mono">${inst ? 'npm install -g deskbridge-cli\n' : ''}deskbridge install</pre><p class="faint">${inst ? 'That downloads DeskBridge from npm. ' : ''}<code>deskbridge install</code> starts DeskBridge now and at every login; <code>deskbridge uninstall</code> removes it. Then Jarvis asks to pair, and you press Allow in the DeskBridge dashboard.</p>`, inst ? 'Install and start' : 'Start').then((yes) => { if (yes) { dbs.setup = { step: 'Starting…' }; renderSettings(); act('live:deskbridge', { op: 'setup', kind: d.dbSetup }); } });
      return;
    }
    if (d.db) { b.disabled = true; if (d.db === 'pair') b.textContent = 'Asking DeskBridge…'; act('live:deskbridge', { op: d.db }); return; }
    if (d.mode) save({ themeMode: d.mode });
    else if (d.look) save({ liveLook: d.look });
    else if (d.accent) save({ liveAccent: d.accent });
    else if (d.hud) save({ liveHud: d.hud });
    else if (d.brain) {
      const on = new Set(vals.liveBrains || [vals.liveBrain]);
      if (on.has(d.brain) && on.size > 1) { on.delete(d.brain); } else on.add(d.brain);
      const patch = { liveBrains: [...on] };
      if (!on.has(vals.liveBrain)) patch.liveBrain = [...on][0];
      save(patch);
    }
    else if (d.modelChange) { openModels(d.modelChange); return; }
    else if (d.pickModel) {
      const id = modal && modal.id, key = 'front:' + id; if (!id) return;
      connect[key] = { ...(connect[key] || {}), model: d.pickModel };
      if (id === 'ollama') save({ ollamaModel: d.pickModel });
      act('live:model', { id: key, model: d.pickModel });
      if (modal.kind === 'front') {
        // In the set-up pop-up: only the list and the card's summary change, so a typed key stays.
        const b = FRONT.find((x) => x.id === id);
        document.querySelectorAll(`[data-panel="${key}"] .connect-models`).forEach((el) => { el.outerHTML = testedModels(b, key); });
        document.querySelectorAll(`[data-b="${key}"] .sel-sum`).forEach((el) => { el.outerHTML = modelSum(b); });
        return;
      }
      rerenderPanes(); return;
    }
    else if (d.hudChat !== undefined) { setChat(d.hudChat === '1'); }
    else if ('nanoDl' in d) { nanoDownload(); return; }
    else if ('orConnect' in d) { act('live:openrouter-connect'); brainTest['front:openrouter'] = { busy: true }; brainNews('front:openrouter'); return; }
    else if (d.oll) { oll.msg = d.oll === 'test' ? { message: 'Testing…' } : null; act('live:ollama', { op: d.oll, model: d.oll === 'test' ? (document.querySelector('select[data-oll-model]') || {}).value : d.model }); if (d.oll === 'pull') oll.pull = { model: d.model, completed: 0, total: 0, status: 'starting' }; }
    else if (d.vmode) { save({ liveVoiceMode: d.vmode }); }
    else if (d.front) { save({ liveFrontline: d.front, liveFrontlineChosen: true }); const fb = FRONT.find((x) => x.id === d.front); if (fb && !frontReady(fb)) openModal('front', fb.id); if (vals.onboarded) health('Restart Jarvis to use the new speech brain', true); }
    else if (d.default) save({ liveBrain: d.default });
    else if (d.connect) { openModal(d.connect.startsWith('front:') ? 'front' : 'agent', d.connect.replace(/^front:/, '')); return; }
    else if (d.test) { brainTest[d.test] = { busy: true }; act('live:brain-test', { id: d.test, values: panelValues(d.test) }); brainNews(d.test); return; }
    else if (d.save) { act('live:brain-save', { id: d.save, values: panelValues(d.save) }); brainTest[d.save] = { busy: true }; act('live:brain-test', { id: d.save, values: {} }); }
    else if (d.tts) save({ ttsEngine: d.tts });
    else if (d.endword) save({ requireEndWord: d.endword === '1' });
    else if (d.perm === 'mic') { askMic(); return; }
    else if (d.st) { previewState(d.st); return; }
    else if (b.id === 'restart') { act('live:restart'); return; }
    else if (b.id === 'redo-onboarding') { act('live:reset-setup'); vals.onboarded = false; step = 0; visited = new Set([0]); render(); return; }
    else return;
    rerenderPanes();
  }
  let simTimer = null, previewSt = 'idle';
  function previewState(st) {
    previewSt = st;
    document.querySelectorAll('#preview-states button').forEach((x) => x.classList.toggle('on', x.dataset.st === st));
    const o = orbs['preview-orb']; if (!o) return;
    o.handoff(st === 'handoff'); o.setState(st === 'handoff' ? 'idle' : st);
    clearInterval(simTimer);
    if (st === 'listening' || st === 'speaking') simTimer = setInterval(() => { const l = 0.25 + Math.abs(Math.sin(Date.now() / 180)) * 0.6 * Math.random(); st === 'listening' ? o.mic(l) : o.voice(l); }, 60);
  }

  // ---------- onboarding ----------
  const STEP_BODY = {
    Welcome: () => `<div style="display:flex;gap:40px;align-items:center;flex-wrap:wrap">
        <div style="flex:1;min-width:320px"><h1>Hi, I’m Jarvis.</h1><p class="lead">Talk to me and I’ll hand the work to the coding agents already on this computer, then tell you how it went. Let’s set me up: it takes a minute.</p>
        <div class="field"><label class="label" for="ob-name">What should I call you?</label><input id="ob-name" type="text" placeholder="Your name" value="${esc(vals.userName)}" maxlength="40" autocomplete="off"></div></div>
        <canvas id="welcome-orb" class="hero-orb" aria-hidden="true"></canvas></div>`,
    HUD: () => `<h1>How should Jarvis look?</h1><p class="lead">Pick the orb you’ll see while Jarvis listens, thinks and talks. The theme and colours are in Settings › Appearance.</p>${PANES.hud()}`,
    'Speech brain': () => `<h1>Speech brain</h1><p class="lead">The model Jarvis thinks and talks with. Gemini Nano is built into Chrome: free, and nothing leaves this computer.</p>${PANES.frontline()}`,
    'Voice engine': () => `<h1>Voice engine</h1><p class="lead">What runs listening and speaking. The voice, listening and brain you choose next work with either.</p>${engineHtml()}`,
    DeskBridge: () => `<h1>DeskBridge <span class="chip">RECOMMENDED</span></h1><p class="lead">One connection to all your AI coding agents. Optional: Jarvis works fully without it.</p>${PANES.deskbridge()}<p style="margin-top:14px"><button type="button" class="btn soft" data-ob-skip>Skip for now</button></p>`,
    'Harness agents': () => `<h1>Harness agents</h1><p class="lead">Full agents with their own loop and tools that do the real work. Jarvis hands them tasks and tells you how it went.</p>${PANES.agents()}`,
    Theme: () => `<h1>Pick a look</h1><p class="lead">Optional. The default is already set; skip this if you like it.</p>${PANES.appearance()}`,
    'Voice & Listening': () => `<div class="sub-ind" aria-label="Screen ${sub + 1} of ${subCount()}">${Array.from({ length: subCount() }, (_, i) => `<i class="${i === sub ? 'on' : i < sub ? 'done' : ''}"></i>`).join('')}<span>${sub + 1} / ${subCount()}</span></div>` + STEP_BODY[SUBS[Math.min(sub, subCount() - 1)]](),
    'Voice mode': () => `<h1>How should Jarvis talk?</h1><p class="lead">A ready-made voice does everything in one. Your own setup lets you pick how Jarvis hears and sounds, with free options built into Chrome.</p>${voiceModeHtml()}`,
    Listening: () => { if (!vstate.mics.length && !vstate.micsAsked) { vstate.micsAsked = true; listMics().then(rerenderPanes); } return `<h1>How should Jarvis hear you?</h1><p class="lead">Chrome’s own speech recognition is free. Others need a key.</p>${PANES.listening()}`; },
    Voice: () => { if (!vstate.voices.chrome && !vstate.chromeAsked) { vstate.chromeAsked = true; setTimeout(chromeListVoices, 0); } return `<h1>How should Jarvis sound?</h1><p class="lead">Chrome’s voices are free. Play any voice before you choose.</p>${voiceTts(vals.liveTts || {})}`; },
    Permissions: () => `<h1>Permissions</h1><p class="lead">Jarvis needs the microphone to hear you. Nothing is recorded or sent anywhere to listen.</p>${PANES.permissions()}`,
  };
  /** The voice step: first only the two choices; after one is picked, its details under a switch. */
  function voiceModeHtml() {
    const m = vals.liveVoiceMode || 'own', rt = vals.liveRealtime || {};
    const mark = (l) => `<span class="logo-mark" style="width:30px;height:30px;background:var(--fg);-webkit-mask-image:url(logos/${l}.svg);mask-image:url(logos/${l}.svg)"></span>`;
    const big = `<div class="vmode-big">
      <button type="button" class="vmode card${m === 'ready' ? ' on' : ''}" data-vmode="ready" aria-pressed="${m === 'ready'}"><span class="vm-art">${['gemini', 'openai', 'elevenlabs'].map(mark).join('')}</span>
        <strong>Ready-made voice</strong><span>Gemini Live, OpenAI Realtime, ElevenLabs or Hume hear, think and speak in one. Add a key and you’re done.</span></button>
      <button type="button" class="vmode card${m !== 'ready' ? ' on' : ''}" data-vmode="own" aria-pressed="${m !== 'ready'}"><span class="vm-art">${mark('googlechrome')}<span class="vm-plus">+</span>${mark('elevenlabs')}</span>
        <strong>Own setup</strong><span>Pick how Jarvis hears you and how it sounds, and which model it talks with. Chrome’s built-in options are free.</span></button>
    </div>`;
    if (m !== 'ready') return big;
    return big + `<section class="msec"><h2>Ready-made voice</h2><p class="desc">It still hands real work to your agents.</p>
      <div class="msec-body"><div class="brains">${REALTIME.map((p) => providerTile(p, 'rt', (rt.provider || 'gemini-live') === p.id)).join('')}</div></div></section>`;
  }
  const HINTS = { Welcome: 'Everything here can be changed later in Settings.', HUD: 'Try the states under the preview.', 'Speech brain': 'You can change it any time in Settings.', Theme: 'Optional: Continue keeps the default.', 'Harness agents': 'Claude Code is the best tested. Several can be on at once.', DeskBridge: 'You can connect it later in Settings, DeskBridge.', Permissions: 'You can allow it later too.' };

  function renderOnboarding() {
    const name = STEPS[step];
    const act2 = activeSteps();
    $('ob-steps').innerHTML = STEPS.map((s, i) => {
      if (skipped(s)) return `<button type="button" class="skip" disabled title="Part of the ready-made voice"><span class="n">–</span>${esc(s)}</button>`;
      const done = visited.has(i) && i < step;
      return `<button type="button" data-step="${i}" class="${i === step ? 'on' : ''}${done ? ' done' : ''}" ${visited.has(i) ? '' : 'disabled'}><span class="n">${done ? '✓' : act2.indexOf(s) + 1}</span>${esc(s)}</button>`;
    }).join('');
    const readyPage = name === 'Ready';
    $('onboarding').hidden = readyPage; $('ready').hidden = !readyPage;
    for (const id of ['welcome-orb', 'preview-orb', 'theme-orb']) orbOff(id);
    if (readyPage) { renderReady(); return; }
    orbOff('ready-orb');
    $('ob-body').classList.toggle('wide', name !== 'Welcome' && name !== 'Permissions');
    $('ob-body').innerHTML = `<div class="label" style="margin-bottom:12px">Step ${activeSteps().indexOf(name) + 1} of ${activeSteps().length}${step ? ' · ' + esc(name) : ''}</div>` + STEP_BODY[name]();
    $('ob-hint').textContent = HINTS[name] || '';
    $('ob-back').hidden = step === 0 && sub === 0;
    $('ob-next').textContent = step === 0 ? 'Let’s set it up →' : 'Continue →';
    if (name === 'Welcome') { orbOn('welcome-orb', 'idle'); const i = $('ob-name'); i.focus(); i.addEventListener('change', () => save({ userName: i.value.trim() })); }
    if (name === 'HUD') { orbOn('preview-orb', 'idle'); previewState(previewSt); }
    if (name === 'Theme') orbOn('theme-orb', 'idle');
    if (name === 'Speech brain') { if (!nano.state) nanoCheck(); if (!oll.checked) act('live:ollama', { op: 'status' }); }
    if (name === 'DeskBridge') { if (!dbs.asked) { dbs.asked = true; act('live:deskbridge', { op: 'status' }); } dbTick(); }
    $('ob-next').textContent = step === 0 ? 'Let’s set it up →' : name === 'Theme' ? 'Keep this look →' : 'Continue →';
  }
  function renderReady() {
    $('ready-title').textContent = vals.userName ? `Ready, ${vals.userName}.` : 'Ready.';
    const look = LOOKS.find((l) => l.id === vals.liveLook), hud = HUDS.find((h) => h.id === vals.liveHud), v = TTS.find((x) => x.id === (vals.liveTts || {}).provider), f = FRONT.find((x) => x.id === vals.liveFrontline);
    $('ready-sum').innerHTML = [['HUD', hud ? hud.label : ''], ['Speech brain', f ? f.label : ''], ['Harness agents', brainLabel()], ['Voice', v ? v.label : ''], ['Look', `${look ? look.label : ''} · ${accent().label}`]]
      .map(([k, x]) => `<div class="card"><div class="label">${k}</div><div style="font-weight:600;margin-top:2px">${esc(x)}</div></div>`).join('');
    orbOn('ready-orb', 'speaking');
    clearInterval(simTimer); simTimer = setInterval(() => { const o = orbs['ready-orb']; if (o) o.voice(0.2 + Math.random() * 0.5); }, 90);
  }
  function go(i) {
    // With a ready-made voice the frontline is part of it: its step is skipped.
    const dir = i >= step ? 1 : -1;
    while (i > 0 && i < STEPS.length - 1 && skipped(STEPS[i])) i += dir;
    const from = step; stopPreview();
    step = Math.max(0, Math.min(STEPS.length - 1, i)); visited.add(step); clearInterval(simTimer);
    // Into Voice & Listening going back: its last screen; going forward or from the list: its first.
    if (STEPS[step] === 'Voice & Listening' && step !== from) sub = step < from && dir < 0 ? subCount() - 1 : 0;
    render(); }
  $('ob-steps').addEventListener('click', (e) => { const b = e.target.closest('button[data-step]'); if (b && !b.disabled) go(+b.dataset.step); });
  $('ob-next').addEventListener('click', () => {
    const i = $('ob-name'); if (i) save({ userName: i.value.trim() });
    if (STEPS[step] === 'Voice & Listening' && sub < subCount() - 1) { sub++; render(); $('ob-body').parentElement.scrollTop = 0; return; }
    go(step + 1);
  });
  $('ob-back').addEventListener('click', () => {
    if (STEPS[step] === 'Voice & Listening' && sub > 0) { sub--; render(); return; }
    go(step - 1);
  });
  $('ready-back').addEventListener('click', () => go(step - 1));
  $('ready-go').addEventListener('click', () => { $('ready-go').disabled = true; $('ready-go').textContent = 'Starting…'; act('live:finish'); });
  $('ob-body').addEventListener('click', paneClick);
  $('modal-body').addEventListener('click', paneClick);
  document.addEventListener('click', (e) => { if (e.target.closest('[data-go-talk]')) showView('talk'); });
  document.addEventListener('click', (e) => { const g = e.target.closest('[data-go-db]'); if (g && !g.closest('#set-pane, #ob-body, #modal-body')) { setSection = 'deskbridge'; showView('settings'); } });
  document.addEventListener('click', (e) => { if (!e.target.closest('[data-lp]')) document.querySelectorAll('.lp-pop').forEach((x) => { x.hidden = true; }); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('.lp-pop').forEach((x) => { x.hidden = true; }); });
  document.addEventListener('toggle', (e) => { if (e.target.matches && e.target.matches('details.more-prov')) vstate.moreOpen[e.target.dataset.more] = e.target.open; }, true);
  document.addEventListener('change', (e) => {
    if (e.target.name === 'mic-sens' || e.target.id === 'mic-ns') { const t = vals.liveStt || {}; const sens = e.target.name === 'mic-sens' ? e.target.value : t.sens || 'high'; save({ liveStt: { ...t, sens, ns: sens === 'max' ? (e.target.id === 'mic-ns' ? e.target.checked : t.ns !== false) : true } }); act('live:voice-save', { values: { stt: vals.liveStt } }); rerenderPanes(); }
    if (e.target.id === 'mic-boost') { save({ liveStt: { ...(vals.liveStt || {}), gain: +e.target.value } }); act('live:voice-save', { values: { stt: vals.liveStt } }); }
    if (e.target.id === 'wake-word') save({ wakeOff: !e.target.checked });
    if (e.target.id === 'autostart') { autostart.message = e.target.checked ? 'Turning it on…' : 'Turning it off…'; act('live:autostart', { on: e.target.checked }); }
    if (e.target.matches('select[data-oll-model]')) save({ ollamaModel: e.target.value, liveFrontline: 'ollama' });
    if (e.target.matches('select[data-vmic]')) { save({ liveStt: { ...(vals.liveStt || {}), mic: e.target.value } }); act('live:voice-save', { values: { stt: vals.liveStt } }); }
  });
  document.addEventListener('input', (e) => {
    if (e.target.matches('input[data-msearch]')) { const q = e.target.value.trim().toLowerCase(); e.target.parentElement.querySelectorAll('.m-row').forEach((x) => { x.hidden = !!q && !x.textContent.toLowerCase().includes(q); }); }
    if (e.target.matches('.lp-q')) { const q = e.target.value.trim().toLowerCase(); e.target.parentElement.querySelectorAll('[data-lp-pick]').forEach((x) => { x.hidden = q && !x.textContent.toLowerCase().includes(q); }); return; }
    if (e.target.matches('input[data-vfilter-text]')) { vstate.filterText = e.target.value; const q = e.target.value.toLowerCase(); e.target.closest('[data-vpanel]').querySelectorAll('.voice-row').forEach((r) => { r.hidden = q && !r.textContent.toLowerCase().includes(q) && !(r.dataset.lang || '').includes(q); }); return; }
    if (e.target.matches('input[data-vspeed]')) { const l = document.getElementById('spd-v'); if (l) l.textContent = e.target.value + '×'; } });

  // ---------- System: this computer, live (read by the server every 3 s while the page shows) ----------
  let sys = null, sysTimer = null;
  const gb = (b) => (b / 1e9).toFixed(b >= 1e11 ? 0 : 1) + ' GB';
  const dur = (s) => { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`; };
  function ring(pct, tone) {
    const r = 34, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct || 0));
    return `<svg class="sys-ring ${tone || ''}" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="${r}" class="track"/><circle cx="42" cy="42" r="${r}" class="val" stroke-dasharray="${(c * p / 100).toFixed(1)} ${c.toFixed(1)}"/></svg>`;
  }
  function sysCard(title, big, sub, pct, tone) {
    return `<div class="sys-card card">${pct !== undefined ? `<div class="sys-dial">${ring(pct, tone)}<b>${pct === null ? '…' : Math.round(pct) + '%'}</b></div>` : ''}<div class="sys-txt"><div class="label">${esc(title)}</div><div class="sys-big">${esc(big)}</div><div class="sys-sub">${esc(sub)}</div></div></div>`;
  }
  function renderSys() {
    const g = $('sys-grid'); if (!g) return;
    if (!sys) { g.innerHTML = '<p class="faint">Reading this computer…</p>'; return; }
    const m = sys.mem, d = sys.disk, b = sys.battery, n = sys.net;
    const memPct = m ? m.used / m.total * 100 : null, diskPct = d ? (1 - d.free / d.total) * 100 : null;
    const tone = (p, warn, bad) => (p >= bad ? 'bad' : p >= warn ? 'warn' : '');
    g.innerHTML = [
      sysCard('CPU', sys.cpu === null ? 'Measuring…' : `${sys.cpu}% busy`, `${sys.cores} cores · load ${sys.load.toFixed(1)}`, sys.cpu, tone(sys.cpu, 70, 90)),
      sysCard('Memory', m ? `${gb(m.used)} used` : '—', m ? `${gb(m.total - m.used)} free of ${gb(m.total)}` : '', memPct, tone(memPct, 80, 92)),
      sysCard('Disk', d ? `${gb(d.free)} free` : '—', d ? `of ${gb(d.total)}` : '', diskPct, tone(diskPct, 85, 95)),
      b ? sysCard('Battery', `${b.pct}% · ${b.state}`, b.remaining ? `${b.remaining} ${b.state === 'charging' ? 'to full' : 'left'}` : b.ac ? 'On power adapter' : 'On battery', b.pct, b.pct <= 15 && b.state !== 'charging' ? 'bad' : b.pct <= 30 ? 'warn' : 'ok')
        : sysCard('Battery', 'No battery', 'Desktop computer'),
      sysCard('Network', n.online ? 'Online' : 'Offline', [n.wifi ? (n.wifi.name ? `Wi-Fi: ${n.wifi.name}` : 'Wi-Fi connected (macOS hides the name)') : 'Wired or no Wi-Fi', n.ip].filter(Boolean).join(' · ')),
      sysCard('Uptime', dur(sys.uptime), 'since the last restart'),
      sysCard('System', sys.os, sys.chip),
      sysCard('Machine', sys.model, sys.modelId),
    ].join('');
    $('sys-live').classList.toggle('off', !n);
  }
  // ---------- What's using my disk: the server scans; removing needs a click and a confirm ----------
  const disk = { list: null, cands: null, apps: null, started: false };
  /** Opening the page looks at the disk by itself (once per window; Look again does it anew). */
  function diskScan() { disk.started = true; act('disk:list', {}); disk.pending = 'candidates'; act('live:apps'); $('disk-msg').hidden = true; }
  /** The top of What to fix: low disk, and how much the list below could free. */
  function renderFixTop() {
    const el = $('disk-fix-top'); if (!el) return;
    const d = sys && sys.disk, free = d ? d.free / d.total : 1;
    const could = (disk.cands || []).filter((c) => c.action !== 'reveal' || c.id === 'trash').reduce((a, c) => a + (c.bytes || 0), 0);
    const items = [];
    if (d && (free < 0.1 || d.free < 20e9)) items.push(`<div class="fix-alert ${free < 0.05 ? 'bad' : 'warn'}"><b>Disk nearly full:</b> ${fmt(d.free)} free of ${fmt(d.total)} (${Math.round(free * 100)}%). macOS slows down and updates fail under about 10%.${could ? ` The items below could free about <b>${fmt(could)}</b>.` : ''}</div>`);
    if (sys && sys.mem && sys.mem.used / sys.mem.total > 0.85) items.push(`<div class="fix-alert warn"><b>Memory is tight:</b> ${fmt(sys.mem.used)} of ${fmt(sys.mem.total)} in use. Quitting a big app below helps.</div>`);
    el.innerHTML = items.join('');
  }
  function renderApps() {
    const el = $('disk-apps'); if (!el || !disk.apps) return;
    el.innerHTML = `<div class="dk-cand"><div class="dk-ch"><strong>Apps using the most memory</strong><button type="button" class="link" id="open-am">Open Activity Monitor</button></div>
      <p class="faint">Quit one you aren’t using to free memory (save your work first). Jarvis doesn’t quit apps for you.</p>
      <div class="dk-group">${disk.apps.map((a) => `<div class="dk-row sm"><span class="dk-path">${esc(a.name)}${a.procs > 1 ? ` <span class="faint">· ${a.procs} processes</span>` : ''}</span><span class="dk-size">${fmt(a.bytes)}</span><span class="dk-size">${a.cpu}% CPU</span></div>`).join('')}</div></div>`;
  }
  const fmt = (b) => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.round(b / 1e3) + ' KB';
  const short = (p) => String(p).replace(/^\/Users\/[^/]+/, '~');
  function confirmBox(title, html, yes) {
    return new Promise((resolve) => {
      const d = $('confirm'); $('cf-title').textContent = title; $('cf-body').innerHTML = html; $('cf-yes').textContent = yes;
      const done = (v) => { d.close(); $('cf-yes').onclick = $('cf-no').onclick = null; resolve(v); };
      $('cf-yes').onclick = () => done(true); $('cf-no').onclick = () => done(false); d.oncancel = () => done(false);
      d.showModal();
    });
  }
  function renderDisk() {
    const l = disk.list;
    if (l) {
      const max = l.items.length ? l.items[0].bytes : 1;
      $('disk-crumbs').innerHTML = (l.parent ? `<button type="button" class="link" data-dk-dir="${esc(l.parent)}">↑ Up</button> · ` : '') + `<span class="mono">${esc(short(l.dir))}</span>`;
      $('disk-list').innerHTML = l.items.map((x) => `<div class="dk-row"><button type="button" class="dk-name" ${x.dir ? `data-dk-dir="${esc(x.path)}"` : 'disabled'}>${x.dir ? '📁' : '📄'} ${esc(x.name)}</button><span class="dk-bar"><i style="width:${Math.max(2, x.bytes / max * 100)}%"></i></span><span class="dk-size">${fmt(x.bytes)}</span>${l.parent ? `<button type="button" class="link dk-act" data-dk-trash="${esc(x.path)}" data-dk-size="${x.bytes}">Move to Trash…</button>` : '<span></span>'}</div>`).join('') || '<p class="faint">Empty.</p>';
    }
    if (disk.cands) {
      $('disk-cands').innerHTML = disk.cands.map((c, i) => `<div class="dk-cand"><div class="dk-ch"><strong>${esc(c.label)}</strong><span class="dk-size">${c.sizeText || fmt(c.bytes)}</span></div>${c.note ? `<p class="faint">${esc(c.note)}</p>` : ''}
        ${c.group ? `<div class="dk-group">${c.group.map((g) => `<div class="dk-row sm"><span class="mono dk-path" title="${esc(g.path)}">${esc(short(g.path))}</span><span class="dk-size">${fmt(g.bytes)}</span><button type="button" class="link dk-act" data-dk-trash="${esc(g.path)}" data-dk-size="${g.bytes}">Move to Trash…</button></div>`).join('')}</div>`
          : c.action === 'trash' ? `<button type="button" class="btn soft sm" data-dk-trash="${esc(c.path)}" data-dk-size="${c.bytes}">Move to Trash…</button>`
          : c.action === 'cmd' ? `<button type="button" class="btn soft sm" data-dk-clean="${i}">Run <code>${esc(c.cmd)}</code>…</button>`
          : `<button type="button" class="btn soft sm" data-dk-reveal="${esc(c.path)}">Show in Finder</button>`}</div>`).join('') || '<p class="faint">Nothing big to clear. Nice.</p>';
    }
  }
  $('disk').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (b.id === 'disk-scan') { diskScan(); return; }
    if (b.id === 'open-am') { act('disk:activity'); return; }
    if (d.dkDir) { act('disk:list', { dir: d.dkDir }); return; }
    if (d.dkReveal) { act('disk:reveal', { path: d.dkReveal }); return; }
    if (d.dkTrash) {
      const ok = await confirmBox('Move to the Trash?', `<p><span class="mono">${esc(short(d.dkTrash))}</span></p><p><b>${fmt(+d.dkSize)}</b> goes to the Trash. It stays there until you empty the Trash, so you can still put it back.</p>`, 'Move to Trash');
      if (ok) act('disk:trash', { path: d.dkTrash });
      return;
    }
    if (d.dkClean !== undefined) {
      const c = disk.cands[+d.dkClean]; if (!c) return;
      const ok = await confirmBox(`Clean ${c.label}?`, `<p>Jarvis runs <code>${esc(c.cmd)}</code>${c.bytes ? `, which frees up to <b>${fmt(c.bytes)}</b>` : c.sizeText ? ` (it uses ${esc(c.sizeText)} now)` : ''}.</p><p>${esc(c.note || 'The tool removes only its own cached files; it downloads them again if it needs them.')}</p>`, 'Run it');
      if (ok) { act('disk:clean', { id: c.id }); $('disk-msg').hidden = false; $('disk-msg').textContent = `Running ${c.cmd}…`; }
    }
  });
  function diskEvent(e) {
    const prog = $('disk-prog');
    if (e.op === 'progress') { prog.hidden = false; prog.querySelector('i').style.width = `${Math.round(e.done / Math.max(1, e.total) * 100)}%`; prog.querySelector('.dk-pt').textContent = e.what === 'list' ? `Measuring folders… ${e.done}/${e.total}` : `Looking for things to clear… ${e.done}/${e.total}`; return; }
    if (e.op === 'list') { disk.list = e; prog.hidden = true; renderDisk(); if (disk.pending === 'candidates') { disk.pending = ''; act('disk:candidates'); } return; }
    if (e.op === 'candidates') { disk.cands = e.items; prog.hidden = true; renderDisk(); renderFixTop(); return; }
    if (e.op === 'error') { prog.hidden = true; $('disk-msg').hidden = false; $('disk-msg').textContent = e.message; return; }
    if (e.op === 'done') { $('disk-msg').hidden = false; $('disk-msg').className = 'dk-msg ' + (e.ok ? 'ok' : 'bad'); $('disk-msg').textContent = e.message; if (disk.list) act('disk:list', { dir: disk.list.dir }); act('live:sysinfo'); }
  }
  // ---------- The activity panel on the right: hide or show, remembered ----------
  function applyRight() {
    // Kept in the server's settings; an older choice in this browser counts until the first save.
    const hidden = vals.liveRightHidden != null ? !!vals.liveRightHidden : localStorage.getItem('jarvis-right-hidden') === '1';
    $('app').classList.toggle('right-hidden', hidden);
    const t = $('right-toggle'), lbl = hidden ? 'Show the activity panel' : 'Hide the activity panel';
    t.setAttribute('aria-label', lbl); t.title = lbl;
  }
  $('right-toggle').addEventListener('click', () => { const h = !$('app').classList.contains('right-hidden'); try { localStorage.setItem('jarvis-right-hidden', h ? '1' : '0'); } catch {} save({ liveRightHidden: h }); applyRight(); });
  applyRight();
  // ---------- main window ----------
  let view = 'home', setSection = 'voice';
  const SET_SECTIONS = [['voice', 'Voice'], ['listening', 'Listening'], ['frontline', 'Speech brain'], ['agents', 'Harness agents'], ['deskbridge', 'DeskBridge'], ['appearance', 'Appearance'], ['hud', 'HUD'], ['permissions', 'Permissions'], ['system', 'System']];
  // ---------- Jarvis's own sessions (jsessions.js): a list, a Talk view per session, + New session ----------
  const AGENT_LABEL = { 'claude-code': 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI' };
  const activeSess = () => jss.list.find((s) => s.id === jss.active) || (jss.ext[jss.active] ? { ...jss.ext[jss.active], id: jss.active, folder: jss.ext[jss.active].cwd, status: jss.pending[jss.active] ? 'working' : 'idle', ext: true } : null);
  function jsessSend(text) {
    const s = activeSess(); if (!s) { jsessOpen(''); post({ type: 'text', text }); return; }
    if (s.ext) {
      if (!s.canSend) { health(dbs.paired ? 'This session can’t be messaged from here.' : 'Connect DeskBridge to message this session from Jarvis.', true); return; }
      (jss.msgs[s.id] = jss.msgs[s.id] || []).push({ role: 'you', text, at: Date.now() });
      jss.pending[s.id] = true; renderThread();
      act('jsess:ext-send', { key: s.id, sid: s.sid, agent: s.agent, text }); return;
    }
    (jss.msgs[s.id] = jss.msgs[s.id] || []).push({ role: 'you', text, at: Date.now() });
    jss.pending[s.id] = true; setMode('chat', true); renderThread();
    act('jsess:send', { id: s.id, text });
  }
  /** Into a session's view ('' = back to Jarvis's own conversation). */
  function jsessOpen(id) {
    jss.active = id || ''; act('jsess:active', { id: jss.active });
    if (jss.active) { act('jsess:get', { id: jss.active }); if (view !== 'talk') showView('talk'); setMode('chat', true); }
    else if (!chatShown()) setMode('hud', true);   // back to Jarvis with the chat hidden: the orb, never a blank page
    renderSessChrome(); renderThread(); hudRead();
  }
  function renderSessChrome() {
    const s = activeSess();
    $('sess-name').textContent = s ? s.name : 'Jarvis';
    $('sess-back').hidden = !s;
    $('talk-title').textContent = s ? `${s.name} · ${AGENT_LABEL[s.agent] || s.agent}` : 'Talk to Jarvis';
    $('v-talk').classList.toggle('in-session', !!s);
    const pop = $('sess-pop');
    pop.innerHTML = `<button type="button" data-sopen="" class="${s ? '' : 'on'}"><b>Jarvis</b><span class="faint">Talk · the default conversation</span></button>`
      + jss.list.map((x) => `<button type="button" data-sopen="${esc(x.id)}" class="${x.id === jss.active ? 'on' : ''}"><b>${esc(x.name)}</b><span class="faint">${esc(AGENT_LABEL[x.agent] || x.agent)} · ${esc(x.status)}</span></button>`).join('')
      + `<button type="button" data-snew><b>+ New session</b></button>`;
  }
  function renderSessThread(t, atBottom) {
    const s = activeSess(), list = jss.msgs[jss.active] || [];
    const md = (x) => window.CanvasRender.markdown(x);
    t.innerHTML = (list.length ? list.map((m) => m.role === 'you' ? `<div class="msg you"><div class="bubble">${esc(m.text)}</div></div>` : `<div class="msg jarvis${m.error ? ' err' : ''}"><div class="bubble">${md(m.text)}</div></div>`).join('')
      : `<div class="thread-empty">${!s ? '' : s.ext ? (jss.msgs[s.id] ? `No recent messages to show from ${esc(s.name)}.` : 'Loading its conversation…') : `This is your ${esc(AGENT_LABEL[s.agent] || s.agent)} session in ${esc(tilde(s.folder))}. Tell it what to do.`}</div>`)
      + (jss.pending[jss.active] ? `<div class="msg jarvis"><div class="bubble faint">${s && s.status === 'waiting' ? 'Waiting for your answer…' : 'Working…'}</div></div>` : '')
      + (s && s.ext && !s.canSend ? `<p class="faint sess-ro">${dbs.paired ? 'Shown from its transcript.' : 'Shown from its transcript. Connect DeskBridge to message this session from Jarvis.'}</p>` : '');
    if (atBottom || list.length < 3) t.scrollTop = t.scrollHeight;
  }
  function jsessCard(s) {
    const st = s.status === 'working' ? 'working' : s.status === 'waiting' ? 'waiting' : 'idle';
    return `<article class="sc ${st} js" data-sid="${esc(s.id)}" data-card-open="${esc(s.id)}" tabindex="0" role="button">
      <div class="sc-top"><span class="dot ${st}"></span><b>${esc(s.name)}</b><span class="sc-agent">${esc(AGENT_LABEL[s.agent] || s.agent)}</span></div>
      <p class="sc-msg">${s.last ? esc(s.last.replace(/\s+/g, ' ').slice(0, 160)) : `<span class="faint">${s.error ? esc(s.error) : 'No messages yet'}</span>`}</p>
      <div class="sc-foot"><span>${{ working: 'Working', waiting: 'Needs you', idle: 'Idle' }[st]} · ${s.via === 'deskbridge' ? 'via DeskBridge' : 'run by Jarvis'}</span><span class="sc-path">${esc(shortDir(s.folder))}</span></div>
      <div class="sc-acts"><button type="button" class="btn primary sm" data-sopen="${esc(s.id)}">Open</button><button type="button" class="btn soft sm${s.keep ? ' on' : ''}" data-skeep="${esc(s.id)}" aria-pressed="${s.keep}">${s.keep ? 'Kept open' : 'Keep open'}</button><button type="button" class="btn soft sm" data-sclose="${esc(s.id)}">Close</button></div></article>`;
  }
  function otherCard(x) {
    return `<article class="sc idle" title="${esc(tilde(x.cwd))}" tabindex="0" role="button" data-ext="${esc(JSON.stringify({ name: x.name || shortDir(x.cwd), cwd: x.cwd, sid: x.id, agent: x.agent }))}"><div class="sc-top"><span class="dot ${x.live ? 'working' : 'idle'}"></span><b>${esc(x.name || shortDir(x.cwd) || 'session')}</b><span class="sc-agent">${esc(AGENT_LABEL[x.agent] || x.agent || 'Agent')}</span></div>
      <p class="sc-msg">${x.first ? esc(x.first) : '<span class="faint">No messages yet</span>'}</p>
      <div class="sc-foot"><span>${x.live ? 'Live' : 'Seen'}${x.lastActive ? ' · ' + esc(new Date(x.lastActive).toLocaleString([], { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' })) : ''}</span><span class="sc-path">${esc(shortDir(x.cwd))}</span></div></article>`;
  }
  function newSessForm() {
    const opts = jss.folders.map((f) => `<option value="${esc(f.short)}"></option>`).join('');
    return `<form class="ns-form" id="ns-form" autocomplete="off">
      <label class="cf"><span class="label">Agent</span><select name="agent">${Object.entries(AGENT_LABEL).map(([id, l]) => `<option value="${id}">${l}</option>`).join('')}</select></label>
      <label class="cf"><span class="label">Project folder</span><input name="folder" list="ns-folders" placeholder="~/Projects/personal/calai" required><datalist id="ns-folders">${opts}</datalist></label>
      <label class="cf"><span class="label">Name (optional)</span><input name="name" placeholder="The folder’s name"></label>
      <label class="switch-row"><input type="checkbox" name="keep"><span><b>Keep it open</b><br><span class="faint">Otherwise it closes after 30 idle minutes.</span></span></label>
      <label class="switch-row"><input type="checkbox" name="edits"><span><b>It can edit files</b><br><span class="faint">${dbs.paired ? 'Through DeskBridge it asks you before each change; DeskBridge’s “What tasks may do” setting applies.' : 'Without DeskBridge, Claude Code may then edit files in this folder without asking. Codex and Gemini CLI stay read-only.'}</span></span></label>
      <p class="faint">${dbs.paired ? 'Runs through DeskBridge: its questions come to you, by voice too.' : 'Run by Jarvis on this Mac. Connect DeskBridge to get approvals by voice.'}</p>
      <p class="connect-msg bad" id="ns-msg"></p>
      <div class="db-acts"><button class="btn primary" type="submit">Start session</button></div></form>`;
  }
  function openNewSess() { act('jsess:folders'); openModal('newsess', ''); }
  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'ns-form') return;
    e.preventDefault();
    const f = new FormData(e.target), folder = String(f.get('folder') || '').trim();
    if (!folder) return;
    jss.wantOpen = true;
    act('jsess:new', { agent: f.get('agent'), folder, title: String(f.get('name') || '').trim(), keep: !!f.get('keep'), edits: !!f.get('edits') });
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sopen],[data-skeep],[data-sclose],[data-snew],#sess-chip,#sess-back'); 
    if (!b) { if (!e.target.closest('.sess-switch')) $('sess-pop').hidden = true; return; }
    if (b.id === 'sess-chip') { const p = $('sess-pop'); p.hidden = !p.hidden; b.setAttribute('aria-expanded', String(!p.hidden)); renderSessChrome(); return; }
    if (b.id === 'sess-back') { jsessOpen(''); showView('sessions'); return; }
    $('sess-pop').hidden = true;
    if ('snew' in b.dataset) { openNewSess(); return; }
    if (b.dataset.sopen !== undefined) { jsessOpen(b.dataset.sopen); if (!b.dataset.sopen) showView('talk'); return; }
    if (b.dataset.skeep) { const s = jss.list.find((x) => x.id === b.dataset.skeep); act('jsess:keep', { id: b.dataset.skeep, keep: !(s && s.keep) }); return; }
    if (b.dataset.sclose) { if (jss.active === b.dataset.sclose) jsessOpen(''); act('jsess:close', { id: b.dataset.sclose }); }
  });
  // A card anywhere: a Jarvis session opens its view; another session opens a view of its conversation.
  function openExt(x) {
    if (x.talk) { jsessOpen(''); showView('talk'); return; }
    const key = 'ext:' + (x.sid || x.cwd);
    jss.ext[key] = { ...x, key };
    jss.active = key; act('jsess:active', { id: '' });
    act('jsess:ext', { key, cwd: x.cwd, sid: x.sid, agent: x.agent });
    if (view !== 'talk') showView('talk'); setMode('chat', true);
    renderSessChrome(); renderThread(); hudRead();
  }
  function cardClick(e) {
    if (e.target.closest('button, a, input, select')) return;
    const c = e.target.closest('[data-card-open], [data-ext]'); if (!c) return;
    if (c.dataset.cardOpen) { jsessOpen(c.dataset.cardOpen); return; }
    try { openExt(JSON.parse(c.dataset.ext)); } catch {}
  }
  document.addEventListener('click', cardClick);
  document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-card-open], [data-ext]')) { e.preventDefault(); cardClick(e); } });
  function jsessEvent(e) {
    if (e.type === 'jsession-ext') { jss.msgs[e.key] = e.messages || []; if (jss.ext[e.key]) jss.ext[e.key].canSend = e.canSend; delete jss.pending[e.key]; if (e.key === jss.active) renderThread(); return; }
    if (e.type === 'jsession-ext-reply') {
      delete jss.pending[e.key]; orbEvent(e.ok ? 'done' : 'error');
      const x = jss.ext[e.key]; if (x) act('jsess:ext', { key: e.key, cwd: x.cwd, sid: x.sid, agent: x.agent });
      (jss.msgs[e.key] = jss.msgs[e.key] || []).push({ role: 'agent', text: e.text, error: !e.ok });
      if (e.key === jss.active) { renderThread(); if (jss.voice) { jss.voice = false; const first = String(e.text || '').replace(/[*_#`>|]/g, '').split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').slice(0, 300); if (first) sayLocal(first); } }
      return;
    }
    if (e.type === 'jsessions') {
      jss.list = e.list || [];
      if (jss.active && !jss.active.startsWith('ext:') && !activeSess()) jsessOpen('');
      if (jss.active) { const s = activeSess(); if (s && s.status === 'idle' && jss.pending[s.id]) act('jsess:get', { id: s.id }); }
      renderSessChrome(); renderSessions(); hudRead();
      if (jss.active) renderThread();
    } else if (e.type === 'jsession') {
      if (e.closed) { delete jss.msgs[e.id]; return; }
      jss.msgs[e.id] = e.messages || []; if ((activeSess() || {}).status !== 'working') delete jss.pending[e.id];
      if (e.id === jss.active) renderThread();
    } else if (e.type === 'jsession-reply') {
      delete jss.pending[e.id]; orbEvent(e.ok ? 'done' : 'error');
      if (e.id === jss.active) {
        act('jsess:get', { id: e.id });
        if (jss.voice) { jss.voice = false; const first = String(e.text || '').replace(/```[\s\S]*?```/g, ' ').replace(/[*_#`>|]/g, '').split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').slice(0, 300); if (first) sayLocal(first); else setState('idle'); }
      } else health(`${e.name || 'A session'} answered${e.ok ? '' : ' with a problem'}. Open it in Sessions.`, !e.ok);
    } else if (e.type === 'jsession-open') {
      if (e.id || jss.wantOpen) { jss.wantOpen = false; closeModal(); jsessOpen(e.id); }
      else jsessOpen('');
    } else if (e.type === 'jsession-error') {
      const m = $('ns-msg'); if (m && modal && modal.kind === 'newsess') m.textContent = e.message; else health(e.message, true);
      delete jss.pending[e.id]; if (e.id === jss.active) renderThread();
    } else if (e.type === 'jsess-folders') {
      jss.folders = e.folders || []; const dl = document.getElementById('ns-folders'); if (dl) dl.innerHTML = jss.folders.map((f) => `<option value="${esc(f.short)}"></option>`).join('');
    } else if (e.type === 'jsess-others') { jss.others = e.list || []; jss.othersAt = Date.now(); renderSessions(); }
  }

  // ---------- The HUD around the orb: rings that turn and answer the voice, live readouts ----------
  // SVG layers rotated by CSS (each its own compositor layer, so it stays cheap); the mic level and the
  // state only set a CSS variable and an attribute. Readouts: time, this Mac, the network, the sessions.
  (function buildHud() {
    const el = $('hud-rings'); if (!el) return;
    const P = (r, a) => [Math.cos(a) * r, Math.sin(a) * r].map((v) => v.toFixed(2)).join(' ');
    const arc = (r, a0, a1) => `M ${P(r, a0)} A ${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${P(r, a1)}`;
    const ticks = (r, n, long, len) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, l = i % long ? len : len * 2.4; return `M ${P(r, a)} L ${P(r - l, a)}`; }).join(' ');
    const deg = Math.PI / 180;
    const svg = (cls, body) => `<svg class="hr ${cls}" viewBox="-100 -100 200 200">${body}</svg>`;
    // Smooth energy rings only: no tick marks, scales or sweep (that read as a radar).
    el.innerHTML = [
      svg('hr-a', `<circle r="95" class="thin"/>`),
      svg('hr-b', [[8, 118], [150, 250], [282, 338]].map(([a, b]) => `<path d="${arc(89, a * deg, b * deg)}" class="seg"/>`).join('')),
      svg('hr-c', `<circle r="82" class="lvl"/>`),
      svg('hr-d', [[30, 150], [210, 330]].map(([a, b]) => `<path d="${arc(75, a * deg, b * deg)}" class="seg soft"/>`).join('')),
    ].join('');
  })();
  let hudLvl = 0, hudTimer = 0;
  function hudLevel(v) { hudLvl = Math.max(v, hudLvl * 0.6); const h = $('hud'); if (h) h.style.setProperty('--lvl', hudLvl.toFixed(2)); }
  const HUD_STATE = { idle: 'STANDING BY', listening: 'LISTENING', thinking: 'THINKING', speaking: 'SPEAKING', muted: 'MIC OFF', error: 'ATTENTION', booting: 'STARTING' };
  function hudState() { const h = $('hud'); if (h) { h.dataset.state = jState; h.dataset.style = hudReady(vals.liveHud) ? vals.liveHud : 'original'; } hudRead(); }
  /** Something happened: every orb flashes the event's colour (orbs.js EVENT_COL). */
  function orbEvent(kind) { for (const o of Object.values(orbs)) if (o.event) o.event(kind); }
  function hudRead() {
    if (!$('hud') || view !== 'talk') return;
    const d = new Date(), pad = (n) => String(n).padStart(2, '0');
    const as = activeSess();
    $('hud-time').innerHTML = `<b>${pad(d.getHours())}:${pad(d.getMinutes())}<small>:${pad(d.getSeconds())}</small></b><span>${esc(d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).toUpperCase())}</span><span class="hs">${HUD_STATE[jState] || jState.toUpperCase()}</span>${as ? `<span class="hs2">SESSION · ${esc(as.name.toUpperCase())}</span>` : ''}`;
    const s = sys || {}, gb = (b) => (b / 1073741824).toFixed(1);
    const memPct = s.mem && s.mem.total ? Math.round((s.mem.used / s.mem.total) * 100) : null;
    const bar = (p) => `<i class="hb"><i style="width:${Math.max(2, Math.min(100, p || 0))}%"></i></i>`;
    $('hud-sys').innerHTML = `<span class="hk">SYSTEM</span><span>CPU <b>${s.cpu != null ? Math.round(s.cpu) + '%' : '··'}</b>${bar(s.cpu)}</span><span>MEM <b>${memPct != null ? memPct + '%' : '··'}</b>${bar(memPct)}</span>${s.mem ? `<span class="hd">${gb(s.mem.used)} / ${gb(s.mem.total)} GB</span>` : ''}`;
    const n = s.net || {}, bat = s.battery;
    $('hud-net').innerHTML = `<span class="hk">LINK</span><span>${n.online === false ? '<b class="warn">OFFLINE</b>' : '<b>ONLINE</b>'}${n.wifi && n.wifi.name ? ' · ' + esc(n.wifi.name) : ''}</span>${n.ip ? `<span class="hd">${esc(n.ip)}</span>` : ''}${bat ? `<span>PWR <b>${bat.pct}%</b>${bat.ac ? ' · AC' : ''}</span>` : ''}`;
    const working = sessions.filter((x) => x.status === 'working').length;
    // CURRENT: the session in front (or Jarvis) and what it's doing; a click opens Sessions.
    const cur = activeSess(), running = sessions.filter((x) => x.status === 'working').length + jss.list.filter((x) => x.status === 'working').length;
    const doing = cur ? ({ working: 'working', waiting: 'needs you', idle: 'idle' }[cur.status] || cur.status) : (HUD_STATE[jState] || jState).toLowerCase();
    $('hud-cur').innerHTML = `<span class="hk">CURRENT</span><span><b>${esc((cur ? cur.name : 'Jarvis').toUpperCase())}</b> · ${esc(doing)}</span><span class="hd">${running ? `<b>${running}</b> running` : 'nothing running'}${approvals.length ? ` · <b class="warn">${approvals.length} need you</b>` : ''}</span>`;
  }
  function hudOn(on) {
    clearInterval(hudTimer); hudTimer = 0;
    if (!on) return;
    hudRead(); act('live:sysinfo');
    let n = 0;
    hudTimer = setInterval(() => { hudRead(); if (++n % 4 === 0) act('live:sysinfo'); if (hudLvl > 0.01) hudLevel(0); }, 1000);
  }

  // ---------- Music: the server keeps the stations; this window plays them ----------
  const mu = { state: null, search: null, audio: null, base: 0.3 };
  // The YouTube playlist's player: one, made on first use and never removed (see #yt-host in index.html).
  const yt = { frame: null, ready: false, boot: null, cur: '', st: -1, index: 0, playing: false, want: false, gone: false, errors: 0, html: '', synced: false };
  function musicAudio() {
    if (mu.audio) return mu.audio;
    const a = mu.audio = new Audio();
    a.preload = 'none';
    a.addEventListener('playing', () => act('music:page', { ev: 'playing' }));
    a.addEventListener('ended', () => act('music:page', { ev: 'ended' }));
    a.addEventListener('error', () => { if (a.getAttribute('src')) act('music:page', { ev: 'error', message: (a.error && a.error.message) || 'could not play' }); });
    return a;
  }
  /** Quieter while Jarvis listens or talks, so it can hear you and you can hear it. */
  function musicDuck() {
    const v = Math.max(0, Math.min(1, mu.base * (jState === 'listening' || jState === 'speaking' || jState === 'thinking' ? 0.2 : 1)));
    if (mu.audio) mu.audio.volume = v;
    if (yt.ready) ytSend({ op: 'volume', volume: v * 100 });
  }
  function musicCmd(c) {
    const a = musicAudio();
    if (c.op === 'play' && /^\/music\/[sf]\?|^https:\/\//.test(String(c.url || ''))) {
      if (yt.playing) ytPause();   // one player at a time
      mu.base = +c.volume || mu.base; a.src = c.url; musicDuck();
      a.play().catch((e) => act('music:page', { ev: 'error', message: e.name === 'NotAllowedError' ? 'the window needs a click before it can play sound' : e.message }));
    } else if (c.op === 'stop') { a.pause(); a.removeAttribute('src'); a.load(); }
    else if (c.op === 'volume') { mu.base = +c.volume; musicDuck(); }
    else if (c.op === 'yt') ytDo(c.cmd, c.index);
  }

  // ---------- YouTube playlist: the official IFrame Player API (no downloading); the server keeps the list ----------
  // YouTube refuses embeds on a page at 127.0.0.1, so the player runs in yt.html on localhost (same server), in
  // a frame made once inside #yt-host and never removed, and this page drives it with postMessage.
  const ytList = () => (mu.state && mu.state.yt) || [];
  const ytOrigin = () => `http://localhost:${location.port}`;
  function ytSend(m) { if (yt.frame) yt.frame.contentWindow.postMessage({ jarvisYt: true, ...m }, ytOrigin()); }
  function ytPlayer() {
    if (yt.boot) return yt.boot;
    return yt.boot = new Promise((resolve, reject) => {
      yt.onReady = resolve;
      const f = yt.frame = document.createElement('iframe');
      f.id = 'yt-player'; f.title = 'YouTube player'; f.allow = 'autoplay; encrypted-media'; f.width = '200'; f.height = '113';
      f.src = ytOrigin() + '/yt.html';
      f.addEventListener('load', () => ytSend({ op: 'hello' }));
      $('yt-player').replaceWith(f);
      setTimeout(() => { if (!yt.ready) reject(new Error('The YouTube player did not load.')); }, 20000);
    }).catch((e) => { ytMsg(e.message); throw e; });
  }
  addEventListener('message', (e) => {
    const m = e.data;
    if (!yt.frame || e.source !== yt.frame.contentWindow || e.origin !== ytOrigin() || !m || !m.jarvisYt) return;
    if (m.ev === 'ready') {
      yt.ready = true; musicDuck();
      const first = ytList()[yt.index];
      if (first && !yt.cur) { yt.cur = first.id; ytSend({ op: 'cue', id: first.id }); }
      yt.onReady();
    } else if (m.ev === 'state') { if (m.id) yt.cur = m.id; yt.st = m.state; ytState(m.state); }
    else if (m.ev === 'error') ytError(m.code);
  });
  function ytReport(error) { act('music:yt-page', { playing: yt.playing, index: yt.index, ...(error ? { error } : {}) }); }
  function ytState(st) {
    { const h = document.getElementById('yt-host'); if (h) { const on = !yt.closed && (st === 1 || st === 2 || st === 3 || (st === 0 && yt.want)); h.classList.toggle('on', on); h.setAttribute('aria-hidden', String(!on)); ytPlace(); } }
    if (st === 0) { if (yt.want) ytNext(); return; }          // ended: the next song; after the last, the first again
    if (st === 1) yt.errors = 0;
    const playing = st === 1 || (st === 3 && yt.playing);    // buffering keeps "playing"
    if (playing !== yt.playing) { yt.playing = playing; ytReport(); renderYt(); }
  }
  const YT_ERR = { api: 'the YouTube player script did not load', 2: 'a bad video id', 5: 'the player failed', 100: 'the video was removed or is private', 101: 'the owner does not allow playing it here', 150: 'the owner does not allow playing it here', 153: 'YouTube refused the player setup' };
  function ytError(code) {
    const cur = ytList()[yt.index], why = YT_ERR[code] || `error ${code}`;
    ytMsg(`Couldn't play ${cur ? cur.title : 'that song'}: ${why}.`);
    yt.playing = false; ytReport(`${cur ? cur.id : '?'}: ${why}`); renderYt();
    if (yt.want && ++yt.errors < ytList().length) ytNext();  // skip it, but stop if nothing in the list plays
  }
  function ytGo(i) {
    const list = ytList();
    if (!list.length) return;
    yt.gone = false; yt.want = true;
    yt.index = ((i % list.length) + list.length) % list.length;
    renderYt(); ytReport();
    const id = list[yt.index].id;
    ytPlayer().then(() => { yt.cur = id; ytSend({ op: 'load', id }); }).catch(() => {});
  }
  function ytNext() { ytGo(yt.gone ? yt.index : yt.index + 1); }
  function ytPlay() {
    yt.closed = false;
    const list = ytList();
    if (!list.length) { ytMsg('The playlist is empty: paste a YouTube link above.'); return; }
    if (yt.gone || yt.index >= list.length) { ytGo(Math.min(yt.index, list.length - 1)); return; }
    yt.want = true;
    const id = list[yt.index].id;
    ytPlayer().then(() => { if (yt.cur === id && yt.st !== 0) ytSend({ op: 'play' }); else { yt.cur = id; ytSend({ op: 'load', id }); } }).catch(() => {});
  }
  function ytPause() { yt.want = false; if (yt.ready) ytSend({ op: 'pause' }); }
  /** On Music the player sits over the current song's card; on every other page it stays mounted but unseen.
   *  It is never moved in the DOM (that would reload it), only placed, so the music never stops. */
  function ytPlace() {
    const h = document.getElementById('yt-host'), slot = document.querySelector('#yt-list .yt-card.on .yt-thumb'); if (!h) return;
    const inline = view === 'music' && slot && slot.offsetParent && h.classList.contains('on');
    h.classList.toggle('inline', !!inline);
    h.classList.toggle('away', !inline);   // other pages: no player shown, the music keeps playing (the person's choice)
    if (inline) { const r = slot.getBoundingClientRect(); Object.assign(h.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', right: 'auto', bottom: 'auto' }); }
    else for (const k of ['left', 'top', 'width', 'height', 'right', 'bottom']) h.style[k] = '';
  }
  addEventListener('resize', () => ytPlace());
  document.addEventListener('scroll', () => { if (view === 'music') ytPlace(); }, true);
  document.addEventListener('click', (e) => {
    if (e.target.closest('#yt-close')) { ytPause(); yt.closed = true; const h = $('yt-host'); h.classList.remove('on', 'inline'); h.setAttribute('aria-hidden', 'true'); ytPlace(); renderYt(); }
    if (e.target.closest('#yt-open')) showView('music');
    const j = e.target.closest('[data-mu-jump]'); if (j) { const t = document.getElementById(j.dataset.muJump); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });
  function ytDo(cmd, index) {
    if (cmd === 'play') { if (Number.isInteger(index)) ytGo(index); else ytPlay(); }
    else if (cmd === 'pause') ytPause();
    else if (cmd === 'toggle') { if (yt.playing) ytPause(); else ytPlay(); }
    else if (cmd === 'next') ytNext();
    else if (cmd === 'prev') ytGo(yt.index - 1);
  }
  function ytMsg(text) { $('yt-msg').textContent = text; }
  function renderYt() {
    const list = ytList(), cur = list[yt.index];
    $('n-music').hidden = !((mu.state && mu.state.playing) || yt.playing);
    $('yt-toggle').textContent = yt.playing ? 'Pause' : 'Play';
    $('yt-now').textContent = cur ? cur.title : 'Your playlist';
    $('yt-sub').textContent = cur ? `${cur.artist} · ${yt.index + 1} of ${list.length}${yt.playing ? ' · playing' : ''}` : 'Empty: paste a YouTube link below.';
    // A grid of cards; the current song's thumbnail is where the player shows (ytPlace puts it over .yt-thumb).
    const html = list.map((v, i) => `<li class="yt-card${i === yt.index ? ' on' : ''}${i === yt.index && yt.playing ? ' playing' : ''}"><button type="button" class="yt-thumb" data-yt-play="${i}" aria-label="Play ${esc(v.title)}"><img src="https://i.ytimg.com/vi/${esc(v.id)}/mqdefault.jpg" alt="" loading="lazy" width="320" height="180"><span class="yt-badge" aria-hidden="true">${i === yt.index && yt.playing ? '<i class="eq"><b></b><b></b><b></b></i> Playing' : i === yt.index && yt.cur ? '❚❚ Paused' : '▶'}</span></button><div class="yt-meta"><button type="button" class="mu-pick" data-yt-play="${i}"><b>${esc(v.title)}</b><span class="faint">${esc(v.artist)}</span></button><button type="button" class="link mu-x" data-yt-remove="${esc(v.id)}" aria-label="Remove ${esc(v.title)}">✕</button></div></li>`).join('');
    if (html !== yt.html) { yt.html = html; $('yt-list').innerHTML = html; }
    requestAnimationFrame(() => ytPlace());
  }
  $('yt').addEventListener('click', (e) => {
    const b = e.target.closest('[data-yt]'), p = e.target.closest('[data-yt-play]'), r = e.target.closest('[data-yt-remove]');
    if (b) ytDo(b.dataset.yt);
    else if (p) ytGo(+p.dataset.ytPlay);
    else if (r) {
      const i = ytList().findIndex((v) => v.id === r.dataset.ytRemove);
      if (i < yt.index) yt.index--; else if (i === yt.index) yt.gone = true;   // the song after it is now at this index
      act('music:yt-remove', { id: r.dataset.ytRemove });
    }
  });
  $('yt-add').addEventListener('submit', (e) => { e.preventDefault(); const u = $('yt-url').value.trim(); if (u) act('music:yt-add', { url: u }); });
  const MU_GROUPS = [['favourite', 'Your stations'], ['instrumental', 'Calm, mostly instrumental'], ['popular', 'Popular near you'], ['world', 'Around the world']];
  function renderMusic() {
    const st = mu.state;
    if (st && !yt.synced) { yt.synced = true; yt.index = Math.min(st.ytIndex || 0, Math.max(0, ytList().length - 1)); }
    renderYt();
    if (view !== 'music') return;
    if (!st) { $('mu-now').innerHTML = '<p class="faint">Loading…</p>'; return; }
    if (ytList().length && !yt.boot) ytPlayer().catch(() => {});   // ready before Play is pressed
    $('mu-now').innerHTML = `<div class="mu-art${st.playing ? ' on' : ''}" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div class="mu-meta"><div class="label">${st.playing ? 'Now playing' : 'Ready'}</div><b>${esc(st.name || '')}</b><span class="faint">${esc(st.title || st.note || '')}</span></div>
      <div class="mu-ctl"><button type="button" class="btn soft sm" data-mu="prev" aria-label="Previous station">⏮</button>
        <button type="button" class="btn primary" data-mu="toggle">${st.playing ? 'Pause' : 'Play'}</button>
        <button type="button" class="btn soft sm" data-mu="next" aria-label="Next">⏭</button>
        <label class="mu-vol"><span class="faint">Volume</span><input type="range" min="0" max="100" step="5" value="${st.volume}" data-mu-vol aria-label="Music volume"></label></div>`;
    const by = (g) => (st.stations || []).filter((x) => x.group === g);
    $('mu-list').innerHTML = MU_GROUPS.map(([g, title]) => { const list = by(g); if (!list.length) return g === 'popular' || g === 'world' ? `<section class="mu-group"><div class="label">${title}</div><p class="faint">Loading the stations…</p></section>` : '';
      return `<section class="mu-group"><div class="label">${title}${g === 'popular' && st.country ? ` · ${esc(st.country)}` : ''}</div><div class="mu-grid">${list.map((x) => `<div class="mu-st${x.id === st.id ? ' on' : ''}${x.id === st.id && st.playing ? ' playing' : ''}"><button type="button" class="mu-pick" data-mu-play="${esc(x.id)}"><b>${esc(x.name)}</b><span class="faint">${esc(x.note || '')}</span></button>${g === 'favourite' ? `<button type="button" class="link mu-x" data-mu-forget="${esc(x.id)}" aria-label="Remove ${esc(x.name)}">✕</button>` : ''}</div>`).join('')}</div></section>`; }).join('');
    $('mu-credit').textContent = st.credit || '';
    renderMusicFind();
  }
  function renderMusicFind() { const s2 = mu.search; $('mu-find-msg').textContent = !s2 ? 'Or say: “Jarvis, play BBC Radio 1”.' : s2.busy ? `Looking for “${s2.query}”…` : s2.message || ''; }
  $('mu-now').addEventListener('click', (e) => { const b = e.target.closest('[data-mu]'); if (b) { musicAudio(); act('music:' + b.dataset.mu); } });
  $('mu-now').addEventListener('input', (e) => { if (e.target.matches('[data-mu-vol]')) { mu.base = +e.target.value / 100; musicDuck(); clearTimeout(mu.volT); mu.volT = setTimeout(() => act('music:volume', { volume: +e.target.value }), 250); } });
  $('mu-list').addEventListener('click', (e) => { const p = e.target.closest('[data-mu-play]'), f = e.target.closest('[data-mu-forget]'); musicAudio(); if (f) act('music:forget', { id: f.dataset.muForget }); else if (p) act('music:play', { id: p.dataset.muPlay }); });
  $('mu-find').addEventListener('submit', (e) => { e.preventDefault(); const q = $('mu-q').value.trim(); if (q) { musicAudio(); act('music:search', { query: q }); } });
  function showView(v) {
    stopPreview();
    view = v;
    document.querySelectorAll('.rail a[data-view]:not(.rail-logo)').forEach((a) => a.classList.toggle('on', a.dataset.view === v));
    for (const id of ['home', 'talk', 'sessions', 'history', 'system', 'music', 'settings']) $('v-' + id).hidden = id !== v;
    if (v === 'music') { act('music:get'); renderMusic(); }
    requestAnimationFrame(() => ytPlace());
    hudOn(v === 'talk');
    clearInterval(sysTimer); sysTimer = null;
    if (v === 'system') { renderSys(); act('live:sysinfo'); act('live:apps'); sysTimer = setInterval(() => act('live:sysinfo'), 3000); if (!disk.started) diskScan(); }
    // The activity panel belongs to Home and Talk; the other pages use the full width.
    $('app').dataset.view = v;
    if (v === 'home') renderHome();
    if (v === 'settings') renderSettings(); else { orbOff('preview-orb'); orbOff('theme-orb'); }
  }
  document.querySelector('.rail').addEventListener('click', (e) => { const a = e.target.closest('a[data-view]'); if (!a) return; e.preventDefault(); showView(a.dataset.view); });
  $('brain-chip').addEventListener('click', () => { setSection = 'agents'; showView('settings'); });
  function renderSettings() {
    $('set-nav').innerHTML = SET_SECTIONS.map(([id, l]) => `<button type="button" data-sec="${id}" class="${id === setSection ? 'on' : ''}">${l}</button>`).join('');
    const title = SET_SECTIONS.find((s) => s[0] === setSection)[1];
    const lead = { voice: 'How Jarvis sounds.', listening: 'How Jarvis hears you, and when it listens.', frontline: 'The model Jarvis thinks and talks with.', agents: 'Full agents with their own loop and tools that do the real work.', deskbridge: 'One connection to all your AI coding agents.', appearance: 'Theme, accent colour, light or dark.', hud: 'How Jarvis looks while it listens, thinks and talks.', permissions: 'What Jarvis may use on this computer.', system: 'Versions and files.' }[setSection];
    orbOff('preview-orb'); orbOff('theme-orb');
    $('set-pane').innerHTML = `<h2>${title}</h2><p class="lead">${lead}</p>` + PANES[setSection]();
    if (setSection === 'appearance') orbOn('theme-orb', 'idle');
    if (setSection === 'hud') { orbOn('preview-orb', 'idle'); previewState(previewSt); }
    if (setSection === 'frontline') { if (!nano.state) nanoCheck(); if (!oll.checked) act('live:ollama', { op: 'status' }); }
    if (setSection === 'deskbridge') { if (!dbs.asked) { dbs.asked = true; act('live:deskbridge', { op: 'status' }); } dbTick(); }
  }
  $('set-nav').addEventListener('click', (e) => { const b = e.target.closest('button[data-sec]'); if (b) { setSection = b.dataset.sec; renderSettings(); } });
  $('set-pane').addEventListener('click', paneClick);
  function rerenderPanes() {
    if (modal) renderModal();
    if (!vals.onboarded) {
      // Keep the preview orb: redraw only the controls around it.
      if (STEPS[step] === 'HUD') { refreshHudTiles($('ob-body')); return; }
      if (STEPS[step] === 'Theme') { refreshAppearanceControls($('ob-body')); return; }
      renderOnboarding(); return;
    }
    if (view === 'settings') { if (setSection === 'appearance') refreshAppearanceControls($('set-pane')); else if (setSection === 'hud') refreshHudTiles($('set-pane')); else renderSettings(); }
    $('brain-name').textContent = speechBrainLabel(); $('engine-name').textContent = vals.liveEngine === 'livekit' ? 'LiveKit Agents' : 'Custom';
  }
  function refreshHudTiles(root) {
    const tmp = document.createElement('div'); tmp.innerHTML = PANES.hud();
    const fresh = tmp.querySelector('.hud-tiles'), old = root.querySelector('.hud-tiles');
    if (fresh && old) old.replaceWith(fresh);
  }
  function refreshAppearanceControls(root) {
    const tmp = document.createElement('div'); tmp.innerHTML = PANES.appearance();
    const fresh = tmp.querySelector('.look-grid > .msecs'), old = root.querySelector('.look-grid > .msecs');
    if (fresh && old) old.replaceWith(fresh);
  }

  // ---------- Voice in the window (Listening: Built-in): wake word -> request -> reply read aloud ----------
  let voiceTurn = false, spokenUpTo = 0, lastReply = '', wakeState = { state: 'off' };
  // One spoken turn's timing (ms since epoch): end of speech, request sent, first words back, first audio.
  let tt = null;
  function timed(step) {
    if (!tt || tt[step]) return;
    tt[step] = Date.now();
    if (step !== 'audio') return;
    const from = tt.speechEnd || tt.posted, ms = (a, b) => (a && b ? b - a : null);
    const r = { total: ms(from, tt.audio), endpoint: ms(tt.speechEnd, tt.committed), early: !!tt.early, server: ms(tt.posted, tt.reply), speak: ms(tt.reply || tt.posted, tt.audio), local: !!tt.local };
    console.info('[timing] speech end → first audio', r.total, 'ms', r);
    act('live:timing', r);
    tt = null;
  }
  const voiceReady = () => !!vals.onboarded && vals.liveVoiceMode !== 'ready';
  /** The time and the date are answered in the window at once (English and Hinglish), not by the brain. */
  function quickAnswer(text) {
    const t = String(text).toLowerCase().replace(/[?.!,]/g, ' ').replace(/\s+/g, ' ').trim();
    const hing = /\b(kya|kitne|kitna|hai|hua|aaj|baje|batao|bata)\b/.test(t);
    const d = new Date();
    if (/^(what'?s|what is|what)? ?(the )?time( is it| now| is it now)?( please)?$|^(tell me|do you know) (the )?time$|^(time|samay) (kya|kitna) (hua|hai)( hai)?$|^kitne baje( hain| hai)?$|^(abhi )?time kya (hua|hai)$/.test(t)) {
      const s2 = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?(am|pm)/i, (m) => ' ' + m.trim().toUpperCase());
      return hing ? `Abhi ${s2} ho rahe hain.` : `It's ${s2}.`;
    }
    if (/^(what'?s|what is) (the |today'?s )?(date|day)( today)?$|^(what day is it|which day is it)( today)?$|^aaj (kya|kaunsi) (date|tareekh|tarikh) hai$|^aaj kaun ?sa din hai$|^date kya hai$/.test(t)) {
      const s2 = d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
      return hing ? `Aaj ${s2} hai.` : `It's ${s2}.`;
    }
    // Small talk that needs no thinking.
    if (/^(hi|hello|hey|namaste|namaskar)( there)?$/.test(t)) return hing || /namas/.test(t) ? 'Namaste! Boliye, kya karna hai?' : 'Hi! What can I do for you?';
    if (/^(how are you|how are you doing|how's it going)( today)?$/.test(t)) return 'All good, thanks. What can I do for you?';
    if (/^(kaise ho|kya haal hai|kaisa hai|aap kaise ho)$/.test(t)) return 'Main badhiya hoon. Boliye, kya karna hai?';
    if (/^(can you hear me|are you there|you there|are you listening)$/.test(t)) return 'Yes, I can hear you.';
    if (/^(sun rahe ho|sun raha hai|suno)$/.test(t)) return 'Haan, sun raha hoon.';
    return '';
  }
  // Far-field: how hard Jarvis listens (gain boost into a compressor, lower voice thresholds).
  const SENS = [['normal', 'Normal', 'Close to the Mac'], ['high', 'High', 'Across the room'], ['max', 'Max', 'Far away, quiet voice']];
  // The voice engine: Custom (the window hears and speaks), LiveKit Agents (on this Mac), Pipecat (coming).
  const ENGINES = [['custom', 'Custom', 'Jarvis’s own pipeline in this window. Light and quick to start.'], ['livekit', 'LiveKit Agents', 'LiveKit runs the conversation on this Mac: its turn detection and barge-in. It uses the listening, brain and voice you choose.'], ['pipecat', 'Pipecat', 'Another voice framework.']];
  function engineHtml() {
    const cur = vals.liveEngine || 'custom';
    return `<section class="msec"><h2>Voice engine</h2><p class="desc">What runs listening and speaking. Switching restarts Jarvis for a moment; your settings stay.</p>
      <div class="msec-body">${cur === 'livekit' && (liveKitInfo.sttNote || liveKitInfo.ttsNote) ? `<p class="faint lk-note">${[liveKitInfo.sttNote, liveKitInfo.ttsNote].filter(Boolean).map((x) => esc(x) + '.').join(' ')}</p>` : ''}<div class="cf-levels" role="radiogroup" aria-label="Voice engine">${ENGINES.map(([id, name, hint]) => { const soon = id === 'pipecat'; return `<label class="cf-level${cur === id ? ' on' : ''}${soon ? ' soon' : ''}"><input type="radio" name="voice-engine" value="${id}" ${cur === id ? 'checked' : ''} ${soon ? 'disabled' : ''}><span><b>${name}${soon ? ' <span class="chip grey">COMING SOON</span>' : id === 'custom' ? ' <span class="chip">DEFAULT</span>' : ''}</b><span class="faint">${hint}</span></span></label>`; }).join('')}</div></div></section>`;
  }
  document.addEventListener('change', (e) => {
    if (e.target.name !== 'voice-engine') return;
    const v = e.target.value;
    if (!vals.onboarded) { save({ liveEngine: v }); rerenderPanes(); return; }   // setup restarts Jarvis at its end anyway
    confirmBox(`Switch to ${v === 'livekit' ? 'LiveKit Agents' : 'Custom'}?`, `<p>Jarvis restarts for a moment and the window reconnects by itself. ${v === 'livekit' ? 'LiveKit starts on this Mac and uses your listening, brain and voice choices. Switch back here any time.' : 'Jarvis’s own pipeline takes over again, with the same choices.'}</p>`, 'Switch').then((yes) => { if (yes) { save({ liveEngine: v }); health('Switching the voice engine…', false); } else rerenderPanes(); });
  });
  function micSensHtml() {
    const t = vals.liveStt || {}, sens = t.sens || 'high';
    return `<div class="cf" style="margin-top:16px"><span class="label">Mic sensitivity</span>
      <div class="cf-levels sens">${SENS.map(([id, name, hint]) => `<label class="cf-level${sens === id ? ' on' : ''}"><input type="radio" name="mic-sens" value="${id}" ${sens === id ? 'checked' : ''}><span><b>${name}${id === 'high' ? ' <span class="chip">DEFAULT</span>' : ''}</b><span class="faint">${hint}</span></span></label>`).join('')}</div>
      <label class="switch-row" style="margin-top:10px${sens === 'max' ? '' : ';opacity:.5'}"><input type="checkbox" id="mic-ns" ${t.ns === false && sens === 'max' ? '' : 'checked'} ${sens === 'max' ? '' : 'disabled'}><span><b>Noise suppression</b><br><span class="faint">Turn off at Max only if a quiet room still cuts your voice. Echo cancellation always stays on, so Jarvis doesn’t hear itself.</span></span></label>
      <div class="mic-meter-row"><span class="faint">Mic level</span><span class="mic-meter" aria-hidden="true"><i id="mic-lvl"></i></span><span class="faint" id="mic-lvl-note">${wakeState.state === 'off' ? 'Turn on Live or the wake word to see it.' : 'Speak from where you sit.'}</span></div></div>`;
  }
  function wakeOn() { return voiceReady() && !vals.wakeOff && !vals.voiceMuted; }
  // One window listens: with two Jarvis windows open (the app and a tab), the one used last takes the mic
  // and the others step aside, so nothing is heard and sent twice.
  const micId = Math.random().toString(36).slice(2);
  let micYield = false;
  const micBus = 'BroadcastChannel' in window ? new BroadcastChannel('jarvis-mic') : null;
  const claimMic = () => { micYield = false; if (micBus) micBus.postMessage({ claim: micId }); wakeConfig(); };
  if (micBus) micBus.onmessage = (e) => { if (e.data && e.data.claim && e.data.claim !== micId && !micYield) { micYield = true; wakeConfig(); act('live:wake-log', { line: 'another Jarvis window took the mic; this one stops listening' }); } };
  addEventListener('focus', claimMic);
  addEventListener('pointerdown', () => { if (micYield) claimMic(); });
  setTimeout(() => { if (document.hasFocus()) claimMic(); }, 1500);
  function wakeConfig() {
    if (!window.Wake) return;
    const t = vals.liveStt || {};
    const lang = t.lang === 'hinglish' ? 'en-IN' : t.lang || navigator.language || 'en-GB';
    // A cloud speech-to-text with its key saved: Mic and Live use it (wake.js records each utterance).
    const sp = STT.find((x) => x.id === t.provider), ext = !!(sp && sp.key && keysSaved[sp.key] && !sttFallback);
    const sens = t.sens || 'high';
    const lk = vals.liveEngine === 'livekit' || micYield;   // LiveKit hears on the server, or another window has the mic
    const preview = vals.liveEngine === 'livekit' && !micYield && voiceReady() && (!!vals.liveTalk || wakeOn());   // LiveKit: Chrome shows the words live (display only), only while LiveKit listens
    Wake.configure({ preview, wake: !lk && wakeOn(), live: !lk && voiceReady() && !!vals.liveTalk, lang, gain: { normal: 1, high: 2, max: 3 }[sens] || +t.gain || 1, sens, ns: sens !== 'max' || t.ns !== false, ext });
    renderVoiceButtons();
  }
  // A cloud voice (ElevenLabs, OpenAI…) with the Custom engine: each sentence is made on the server as it
  // arrives and played here in order, through an audio element barge-in can turn down or stop. If the voice
  // fails, or takes over 1.5 s for a sentence, Chrome's voice says it instead (with a notice once).
  const cv = { q: [], el: null, n: 0, warned: false };
  function cloudSay(text) {
    const item = { id: 'v' + (++cv.n), text, data: null, failed: false, at: performance.now() };
    item.timer = setTimeout(() => { if (!item.data && !item.failed) cloudFallback(item, 'took over 1.5 s'); }, 1500);
    cv.q.push(item);
    act('live:say', { id: item.id, text });
  }
  function cloudFallback(it, why) {
    it.failed = true; it.chrome = true;
    act('live:note', { kind: 'tts', data: { fallback: `chrome: ${why}` } });
    if (!cv.warned) { cv.warned = true; health(`Your voice ${why}, so Chrome's voice is speaking for now. Check it in Settings › Voice.`, true); }
    act('live:wake-log', { line: `voice fallback to Chrome: ${why}` });
    cloudNext();
  }
  function cloudGot(e) {
    const it = cv.q.find((x) => x.id === e.id); if (!it) return;
    clearTimeout(it.timer);
    const ms = Math.round(performance.now() - it.at);
    act('live:wake-log', { line: `voice: sentence ready in ${ms} ms${e.ok ? '' : ' (failed: ' + String(e.message || '').slice(0, 80) + ')'}` });
    if (it.chrome) return;   // Chrome already said it
    if (!e.ok) { cloudFallback(it, `couldn't speak (${String(e.message || '').slice(0, 60)})`); return; }
    it.data = `data:${e.mime};base64,${e.data}`;
    cloudNext();
  }
  function cloudNext() {
    if (cv.el) return;
    while (cv.q.length && cv.q[0].failed) { const f = cv.q.shift(); if (f.chrome) chromeSay(f.text); }
    const it = cv.q[0]; if (!it || !it.data) { if (!cv.q.length && jState === 'speaking' && !(window.speechSynthesis && speechSynthesis.speaking)) { setState('idle'); if (window.Wake && !voiceTurn) Wake.converse(); } return; }
    cv.q.shift();
    const el = cv.el = new Audio(it.data);
    el.volume = bi.paused ? 0.15 : 1;
    el.onplaying = () => { timed('audio'); setState('speaking'); if (window.Wake) Wake.saying = it.text; };
    el.onended = el.onerror = () => { if (window.Wake && Wake.saying === it.text) Wake.saying = ''; cv.el = null; cloudNext(); };
    el.play().catch((err) => { act('live:wake-log', { line: `voice: playing failed (${err && err.name})` }); cv.el = null; chromeSay(it.text); cloudNext(); });
  }
  function cloudStop() { cv.q.forEach((x) => clearTimeout(x.timer)); cv.q = []; if (cv.el) { try { cv.el.pause(); } catch {} cv.el = null; } }
  addEventListener('jarvis-duck', (e) => { if (cv.el) cv.el.volume = Math.max(0, Math.min(1, +e.detail || 0)); });
  addEventListener('jarvis-tts-stop', cloudStop);
  window.__ttsCloud = { playing: () => !!cv.el || cv.q.length > 0 };
  // Nothing is said after a load or a reconnect until the person has done something here (spoken, clicked
  // or typed): history and replayed events render silently.
  let userActed = false;
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { userActed = true; }, { once: true, capture: true });
  /** Says a line with the chosen voice: Chrome's voices here, a cloud voice through the server. */
  function sayLocal(text) {
    const t = vals.liveTts || {};
    if (!text || vals.liveEngine === 'livekit' || !userActed) return;
    const tp = TTS.find((x) => x.id === t.provider);
    if (tp && ((tp.key && keysSaved[tp.key]) || tp.id === 'kokoro')) { cloudSay(text); return; }   // Kokoro: via its local server, Chrome meanwhile
    chromeSay(text);
  }
  /** Chrome's own voice (the Built-in choice, and the fallback for a cloud voice). */
  function chromeSay(text) {
    const t = vals.liveTts || {};
    if (!window.speechSynthesis || !text) return;
    act('live:note', { kind: 'tts', data: { provider: 'chrome', voice: (speechSynthesis.getVoices().find((x) => x.voiceURI === t.voice) || {}).name || 'Chrome default', chars: String(text).length } });
    if (speechSynthesis.paused && !bi.paused) { try { speechSynthesis.resume(); } catch {} }   // never left paused
    const u = new SpeechSynthesisUtterance(text);
    const v = (speechSynthesis.getVoices() || []).find((x) => x.voiceURI === t.voice);
    if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = +t.speed || 1;
    u.onstart = () => { timed('audio'); setState('speaking'); if (window.Wake) Wake.saying = text; };
    u.onend = () => { if (window.Wake && Wake.saying === text) Wake.saying = ''; if (!speechSynthesis.speaking && !speechSynthesis.pending) { setState('idle'); if (window.Wake && !voiceTurn) Wake.converse(); } };
    speechSynthesis.speak(u);
  }
  // The cloud speech-to-text failed (no key, limit, offline): Chrome's recognition until the next reload.
  let sttFallback = false; const uttAt = {};
  function uttHeard(e) {
    const ms = uttAt[e.utt] ? Math.round(performance.now() - uttAt[e.utt]) : null; delete uttAt[e.utt];
    const h = $('c-heard'); if (h) { h.classList.remove('sending'); h.textContent = ''; }
    if (!e.ok) {
      sttFallback = true; wakeConfig();
      health(`${(STT.find((x) => x.id === e.provider) || {}).label || 'Speech-to-text'} didn't work (${String(e.message || '').slice(0, 80)}). Using Chrome’s speech recognition for now.`, true);
      act('live:wake-log', { line: `cloud speech-to-text failed: ${String(e.message || '').slice(0, 120)}` }); return;
    }
    act('live:wake-log', { line: `transcribed in ${ms} ms: "${String(e.text).slice(0, 60)}"` });
    if (window.Wake) Wake.external(e.text);
  }
  // Never silent: no answer after 2.5 s → "One moment"; 10 s → still working; 30 s → it'll report back and
  // the screen stops saying Thinking. What Jarvis is doing shows under the orb meanwhile.
  const wd = { timers: [], doing: '' };
  function watchTurn(spoken) {
    watchDone();
    const say = (line) => { if (spoken && !(window.speechSynthesis && speechSynthesis.speaking)) sayLocal(line); };
    wd.timers.push(setTimeout(() => { $('status').textContent = wd.doing || 'Working on it…'; say('One moment.'); }, 2500));
    wd.timers.push(setTimeout(() => { $('status').textContent = wd.doing ? `Still ${wd.doing.charAt(0).toLowerCase()}${wd.doing.slice(1)}` : 'Still working on it…'; say('Still working on it.'); }, 10000));
    wd.timers.push(setTimeout(() => { say('That’s taking a while. I’ll tell you when it’s done.'); setState('idle'); voiceTurn = false; act('live:wake-log', { line: 'turn took over 30 s: told the person it will report back' }); }, 30000));
  }
  function watchDone() { wd.timers.forEach(clearTimeout); wd.timers = []; wd.doing = ''; }
  const DOING = [[/deskbridge/i, 'Asking DeskBridge…'], [/sessions\.sh|read\.sh/i, 'Checking your sessions…'], [/memory/i, 'Checking what I remember…'], [/remind/i, 'Setting it up…'], [/WebSearch|search/i, 'Searching…'], [/delegate|Agent|Task/i, 'Handing it to an agent…'], [/mac\.sh|system\.sh/i, 'Checking this Mac…']];
  function doingShow(e) {
    if (!wd.timers.length) return;
    const t = `${e.name || ''} ${e.summary || ''}`, hit = DOING.find(([re]) => re.test(t));
    wd.doing = hit ? hit[1] : 'Working on it…';
    if (jState === 'thinking') $('status').textContent = wd.doing;
  }
  // "Sending…" under the input bar while a spoken request goes out, until the answer starts.
  let sendingT = 0;
  function sendingShow(text) {
    const h = $('c-heard'); if (!h) return;
    h.textContent = `Sending: “${String(text).slice(0, 80)}”…`; h.classList.add('sending');
    clearTimeout(sendingT); sendingT = setTimeout(sendingDone, 15000);
    act('live:wake-log', { line: `sent: "${String(text).slice(0, 80)}"` });
  }
  function sendingDone() { clearTimeout(sendingT); const h = $('c-heard'); if (h && h.classList.contains('sending')) { h.classList.remove('sending'); h.textContent = ''; } }
  // ---------- Barge-in: duck on the first sound of the person's voice, stop if they go on ----------
  const bi = { paused: false, stopped: false, t0: 0, voiceAt: -1e9 };
  // Chrome's own voice plays outside the browser's echo cancellation, so the mic hears it: sound alone
  // never pauses or stops it (that made it stutter); words do (wake.js, with an echo check).
  const chromeTalking = () => { try { return !!(speechSynthesis.speaking || speechSynthesis.pending); } catch { return false; } };
  // LiveKit: its agent handles interruptions itself (with echo cancellation on the voice it plays); the
  // window's own detector heard that voice through the speakers and cut Jarvis off after a word or two.
  const lkVoice = () => vals.liveEngine === 'livekit';
  function bargeDuck(lvl, thr) {
    bi.t0 = performance.now(); bi.stopped = false;
    if (chromeTalking() || lkVoice()) return;
    dispatchEvent(new CustomEvent('jarvis-duck', { detail: 0.15 }));
    console.info(`[barge] voice at level ${lvl.toFixed(2)} (threshold ${thr.toFixed(2)}): Jarvis ducked in ${Math.round(performance.now() - bi.t0)} ms`);
  }
  function bargeResume(ms) {
    if (bi.paused) { try { speechSynthesis.resume(); } catch {} bi.paused = false; }
    dispatchEvent(new CustomEvent('jarvis-duck', { detail: 1 }));
    console.info(`[barge] ${Math.round(ms)} ms of sound, too short: Jarvis carries on`);
    act('live:timing', { barge: 'resumed', ms: Math.round(ms) });
  }
  function bargeStop(why) {
    if (bi.stopped && performance.now() - bi.t0 < 1500) return;
    const t = bi.t0 ? Math.round(performance.now() - bi.t0) : 0;
    bi.stopped = true; bi.paused = false;
    voiceTurn = false;
    // Chrome stays paused after a cancel: resume, or every later reply would be silent.
    try { speechSynthesis.cancel(); speechSynthesis.resume(); } catch {}
    dispatchEvent(new CustomEvent('jarvis-tts-stop'));
    dispatchEvent(new CustomEvent('jarvis-duck', { detail: 1 }));
    if (window.Wake) Wake.saying = '';
    act('live:interrupt');   // the rest of the reply and the server's voice stop too
    setState('listening');
    console.info(`[barge] stopped Jarvis (${why}) ${t} ms after the voice began`);
    act('live:timing', { barge: 'stopped', why, ms: t });
  }
  /** A spoken turn's reply. The server sends whole sentences (SentenceSplitter), so each one is read the
   *  moment it arrives. */
  function speakReply(text, end) {
    if (!voiceTurn) return;
    if (text != null) { if (text.length < spokenUpTo) spokenUpTo = 0; lastReply = text; }
    const fresh = lastReply.slice(spokenUpTo);
    const cut = fresh.length;
    if (cut > 0) {
      const say = fresh.slice(0, cut).replace(/```[\s\S]*?```/g, ' ').replace(/[*_#`>|]/g, '').trim();
      spokenUpTo += cut;
      if (say) sayLocal(say);
    }
    if (end) { voiceTurn = false; spokenUpTo = 0; lastReply = ''; if (window.Wake && !speechSynthesis.speaking && !speechSynthesis.pending) Wake.converse(); }
  }
  if (window.Wake) {
    // Speaking: Chrome's voice, the page's voice clip (sound.js) or the voice agent's (its level in the last 0.4 s).
    Wake.speaking = () => !!((window.__ttsCloud && window.__ttsCloud.playing()) || (window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending) && !bi.paused) || bi.paused || (window.__ttsSound && window.__ttsSound.playing()) || performance.now() - bi.voiceAt < 400);
    Wake.onWake = () => { userActed = true; try { speechSynthesis.cancel(); } catch {} setState('listening'); sayLocal('Yes?'); };
    // The person talks over Jarvis: it stops speaking now, and the rest of that answer stays on screen.
    Wake.onBargeIn = (why) => { if (lkVoice() && !chromeTalking()) return; bargeStop(why || 'words'); };
    // LiveKit engine: what he says, shown live as he speaks (Chrome's recognition, display only); LiveKit's
    // own transcript is the one Jarvis acts on and shows in the chat.
    let pvT = 0;
    Wake.onPreview = (text, final) => {
      const h = $('c-heard'); if (!h || !text) return;
      h.textContent = `You: ${String(text).slice(-160)}${final ? '' : '…'}`; h.classList.add('sending');
      if (final && String(text).trim().split(/\s+/).length >= 2) act('live:lk-preview');   // the server checks LiveKit heard it too
      clearTimeout(pvT); pvT = setTimeout(() => { h.classList.remove('sending'); h.textContent = ''; }, final ? 4000 : 6000);
    };
    // An utterance for the cloud speech-to-text: transcribed on the server, then taken as what was said.
    Wake.onUtterance = (b64) => {
      const t = vals.liveStt || {}, id = 'u' + Date.now();
      uttAt[id] = performance.now();
      const h = $('c-heard'); if (h) { h.textContent = 'Transcribing…'; h.classList.add('sending'); }
      act('live:hear', { provider: t.provider, audio: b64, lang: t.lang || '', utt: id });
    };
    // Speech events go to the server log too (rate-limited), so a missed request can be traced.
    let wl = 0; Wake.log = (line) => { if (wl++ < 200) act('live:wake-log', { line: String(line).slice(0, 200) }); };
    Wake.onVoiceStart = (lvl, thr) => bargeDuck(lvl, thr);
    Wake.onVoiceSustained = () => { if (!chromeTalking() && !lkVoice()) bargeStop('voice'); };
    Wake.onVoiceEnd = (ms, sustained) => { if (!sustained && !bi.stopped && !chromeTalking() && !lkVoice()) bargeResume(ms); };
    Wake.onEnd = () => { if (jState === 'listening') setState('idle'); };
    // Chrome's own end of speech, after we already took the words: how much the early end saved.
    Wake.onFinalLag = (ms) => act('live:timing', { chromeFinal: ms });
    // The Mic button: words appear in the box as they are heard; the message goes when he stops talking.
    Wake.onInterim = (text) => { $('ask-input').value = text; };
    Wake.onDictated = (text) => { $('ask-input').value = ''; if (text) { showView('talk'); post({ type: 'text', text, spoken: true }); } renderVoiceButtons(); };
    Wake.onCommand = (text) => {
      if (!String(text || '').replace(/[^\p{L}\p{N}]/gu, '')) return;   // "." or noise: nothing to send
      userActed = true;
      try { speechSynthesis.cancel(); } catch {}
      const quick = quickAnswer(text);
      tt = { ...(Wake.lastTurn || {}), posted: Date.now(), local: !!quick };
      if (quick) { addMsg({ role: 'you', text }); openId = null; addMsg({ role: 'jarvis', text: quick }); openId = null; renderThread(); sayLocal(quick); return; }
      // In a session's view: what is said goes to that session ("back to Jarvis" leaves it).
      sendingShow(text);
      { const sp = STT.find((x) => x.id === (vals.liveStt || {}).provider); if (!(sp && sp.key && keysSaved[sp.key] && !sttFallback)) act('live:note', { kind: 'stt', data: { provider: 'chrome', transcript: String(text).slice(0, 300), ...(sttFallback ? { fallback: 'chrome (the chosen speech-to-text failed earlier)' } : {}) } }); }
      if (jss.active && activeSess() && activeSess().ext && !activeSess().canSend) jsessOpen('');   // can't be messaged: Jarvis takes it
      if (jss.active && !/^(?:back to jarvis|go back|back to sessions|exit (?:the |this )?session|start (?:a )?new .*session .*|(?:keep|leave|close) (?:this|the) session.*)$/i.test(text.trim())) { jss.voice = true; jsessSend(text); setState('thinking'); return; }
      if (jss.active && /^(?:back to jarvis|go back|back to sessions|exit (?:the |this )?session)$/i.test(text.trim())) { jsessOpen(''); sayLocal('Back to Jarvis.'); return; }
      voiceTurn = true; spokenUpTo = 0; lastReply = '';
      post({ type: 'text', text, spoken: true }); watchTurn(true);
      setState('thinking');
    };
    Wake.onState = (w) => {
      const was = wakeState.state; wakeState = w;
      renderWakePill(w);
      if (w.state !== was) homeStatus();
      if (w.state !== was && w.state === 'error') health(w.error, true);
      renderVoiceButtons();
    };
  }
  /** Voice state lives in the input bar: the wake-word chip, the Live button's meter, the placeholder,
      and a quiet line under the bar with what was heard. Nothing floats over the page. */
  function renderWakePill(w) {
    const wk = $('wake-btn'); if (!wk) return;
    const wakeOn = !vals.wakeOff, st = w.state;
    wk.classList.toggle('on', wakeOn && (st === 'listening' || st === 'awake'));
    wk.classList.toggle('err', st === 'error');
    wk.setAttribute('aria-pressed', String(wakeOn));
    const tip = st === 'error' ? w.error : wakeOn ? 'Listening for “Jarvis”. Click to stop.' : 'Not listening for “Jarvis”. Click to turn it on.';
    wk.dataset.tip = tip; wk.setAttribute('aria-label', tip);
    if (w.level !== undefined) { const ml = document.getElementById('mic-lvl'); if (ml) ml.style.width = Math.round(Math.min(1, w.level * 1.6) * 100) + '%'; }
    if (w.level !== undefined) { const lvl = Math.min(1, w.level * 1.6).toFixed(2); $('live-btn').style.setProperty('--lvl', lvl); wk.style.setProperty('--lvl', lvl); hudLevel(+lvl); }
    const i = $('ask-input');
    if (document.activeElement !== i || !i.value) i.placeholder = voiceHint(w);
    const h = $('c-heard');
    if (h && !h.classList.contains('sending')) { const t = st === 'error' ? w.error : w.heard && st !== 'off' ? `Heard: “${w.heard.slice(-80)}”` : ''; if (h.textContent !== t) h.textContent = t; h.classList.toggle('bad', st === 'error'); }
    if (jState === 'idle') { const el = $('status'); if (el) el.textContent = idleText(); }
  }
  /** What to do now, in words that match what is really listening. */
  function voiceHint(w = wakeState) {
    if (w.state === 'error') return 'Voice is off: ' + (w.error || 'a problem with the mic');
    if (w.dictating || w.state === 'dictating') return 'Listening… stop talking to send';
    if (vals.liveTalk) return w.state === 'awake' ? 'Live: listening…' : 'Live: just talk, or type';
    if (w.state === 'awake') return 'Listening… no need to say “Jarvis”';
    if (w.state === 'listening') return 'Say “Jarvis”, or type a message…';
    return 'Type a message, or press Mic or Live to talk';
  }
  function idleText() {
    const w = wakeState;
    if (w.state === 'error') return 'Voice is off. ' + (w.error || '');
    if (vals.liveTalk) return 'Live: just talk';
    if (w.state === 'awake') return 'Listening…';
    if (w.state === 'listening') return 'Say “Jarvis” to talk';
    return 'Type, or press Live to talk';
  }
  $('wake-btn').addEventListener('click', () => save({ wakeOff: !vals.wakeOff }));

  const STATUS = { booting: 'Starting…', idle: 'Say “Jarvis” to talk', listening: 'Listening…', thinking: 'Thinking…', speaking: 'Speaking…', muted: 'Microphone off', error: 'Something went wrong' };
  function setState(s) {
    jState = s || 'idle';
    musicDuck(); hudState();
    for (const id of ['orb', 'mini-orb', 'panel-orb']) if (orbs[id]) orbs[id].setState(jState);
    $('status').innerHTML = esc(jState === 'idle' ? idleText() : STATUS[jState] || '');
    $('m-st').textContent = (STATUS[jState] || '').replace(/ —.*/, '');
    homeStatus(); if (orbs['home-orb']) orbs['home-orb'].setState(jState); renderWakePill(wakeState);
  }
  // The input bar's voice buttons: Mic (one message, like dictation) and Live (talk until it is turned off).
  function renderVoiceButtons() {
    const mic = $('mic-btn'), live = $('live-btn'); if (!mic || !live || !window.Wake) return;
    const d = Wake.dictating(), l = !!vals.liveTalk;
    mic.classList.toggle('on', d); mic.setAttribute('aria-pressed', String(d));
    mic.setAttribute('aria-label', d ? 'Stop and send' : 'Dictate one message'); mic.title = d ? 'Stop and send' : 'Dictate one message';
    live.classList.toggle('on', l); live.setAttribute('aria-pressed', String(l));
    live.setAttribute('aria-label', l ? 'Turn Live off' : 'Talk live'); live.title = l ? 'Live is on: just talk. Click to turn it off.' : 'Talk live: a conversation until you turn it off';
    $('ask-input').placeholder = voiceHint();
  }
  $('mic-btn').addEventListener('click', () => {
    if (!window.Wake) return;
    if (Wake.dictating()) { const t = $('ask-input').value.trim(); Wake.dictate(false); $('ask-input').value = ''; if (t) post({ type: 'text', text: t }); }
    else { try { speechSynthesis.cancel(); } catch {} $('ask-input').value = ''; Wake.dictate(true); }
    renderVoiceButtons();
  });
  $('live-btn').addEventListener('click', () => { save({ liveTalk: !vals.liveTalk }); if (!vals.liveTalk) { try { speechSynthesis.cancel(); } catch {} } });
  $('ask').addEventListener('submit', (e) => {
    e.preventDefault();
    const i = $('ask-input'), t = i.value.trim(); if (!t) return;
    if (!chatShown()) setChat(true);   // typing shows the chat again
    i.value = '';
    if (jss.active) { jsessSend(t); return; }
    post({ type: 'text', text: t }); watchTurn(false);
  });
  $('c-plus').addEventListener('click', () => act('live:pick'));

  // ---------- the thread: messages, inline cards, the canvas ----------
  // msgs: { id, role: 'you' | 'jarvis', text, cards: [canvas], kind?, appr?, at, reaction }. A Jarvis reply
  // streams into the open message; a new turn, a hand-off or a card that comes later starts a new one, so
  // Jarvis can send a few short messages in a row (progress, result, summary).
  const msgs = []; let openId = null, partial = '', mid = 0, canvases = [], cpCurrent = null, cpPinned = false;
  const now = () => Date.now();
  function addMsg(m) { const x = { id: 'm' + (++mid), at: now(), cards: [], ...m }; msgs.push(x); if (msgs.length > 200) msgs.shift(); return x; }
  function jarvisMsg() {
    let m = openId && msgs.find((x) => x.id === openId);
    if (!m) { m = addMsg({ role: 'jarvis', text: '' }); openId = m.id; }
    return m;
  }
  // Jarvis with or without chat (vals.hudChat): without, the Talk view stays the orb; typing shows the chat.
  const chatShown = () => vals.hudChat !== false;
  function setChat(on) {
    if (vals.hudChat !== on) save({ hudChat: on });
    setMode(on ? (msgs.length ? 'chat' : 'hud') : 'hud', true);
    renderChatToggle();
  }
  function renderChatToggle() {
    const b = $('chat-toggle'); if (!b) return;
    const on = chatShown();
    b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on);
    const lbl = on ? 'Hide chat (just the orb)' : 'Show chat'; b.setAttribute('aria-label', lbl); b.dataset.tip = lbl;
    $('v-talk').classList.toggle('no-chat', !on);
  }
  function setMode(mode, force) {
    if (mode === 'chat' && !force && !chatShown()) return;   // the person chose Jarvis without chat
    const v = $('v-talk'); if (v.dataset.mode === mode) return;
    v.dataset.mode = mode;
    if (mode === 'chat') { orbOn('mini-orb', jState); } else orbOff('mini-orb');
  }
  $('mascot').addEventListener('click', () => setChat(false));
  $('chat-toggle').addEventListener('click', () => setChat(!chatShown()));
  function cardHTML(c, i, m) {
    return `<div class="tcard"><div class="tcard-h"><strong>${esc(window.CanvasRender.summary(c))}</strong><button type="button" class="link" data-open="${m.id}:${i}">Open</button></div><div class="tcard-b" data-cv="${m.id}:${i}"></div></div>`;
  }
  const ICONS = {
    react: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M7 10v11H4V10zM7 10l4-7a2 2 0 0 1 3 2l-1 5h6a2 2 0 0 1 2 2.3l-1.4 7A2 2 0 0 1 17.6 21H7"/></svg>',
    reply: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 5 5v6"/></svg>',
    more: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
  };
  function msgHTML(m) {
    if (m.role === 'you') return `<div class="msg you" data-m="${m.id}"><div class="bubble">${esc(m.text)}</div>${hover(m)}</div>`;
    const appr = m.appr ? `<div class="tcard appr-card"><div class="label">${esc((m.appr.agent || 'An agent') + (m.appr.harness ? ' · ' + m.appr.harness : ''))} asks</div><div class="t">${esc(m.appr.title || 'Allow this?')}</div>${m.appr.detail ? `<div class="d">${esc(m.appr.detail)}</div>` : ''}${m.appr.done ? `<div class="faint">${m.appr.done}</div>` : `<div class="acts"><button class="btn primary sm" type="button" data-appr="${m.id}" data-allow="1">Allow</button><button class="btn soft sm" type="button" data-appr="${m.id}" data-allow="0">Not now</button></div>`}</div>` : '';
    return `<div class="msg jarvis" data-m="${m.id}">${m.text ? `<div class="bubble">${window.CanvasRender.markdown(m.text)}</div>` : ''}${m.cards.map((c, i) => cardHTML(c, i, m)).join('')}${appr}${m.text || m.cards.length ? hover(m) : ''}</div>`;
  }
  function hover(m) {
    return `<div class="hover-acts"><button type="button" data-react="${m.id}" class="${m.reaction ? 'on' : ''}" aria-label="Like">${ICONS.react}</button><button type="button" data-reply="${m.id}" aria-label="Reply">${ICONS.reply}</button><button type="button" data-more="${m.id}" aria-label="More">${ICONS.more}</button></div>`;
  }
  function renderThread() {
    const t = $('thread');
    const atBottom = t.scrollHeight - t.scrollTop - t.clientHeight < 80;
    if (jss.active) { renderSessThread(t, atBottom); return; }
    t.innerHTML = msgs.map(msgHTML).join('') + (partial ? `<div class="msg you partial"><div class="bubble">${esc(partial)}</div></div>` : '') || '<div class="thread-empty">What you ask, and what Jarvis answers, shows here.</div>';
    // Cards are drawn as DOM (tables sort, charts are SVG, widgets run sandboxed).
    t.querySelectorAll('[data-cv]').forEach((el) => {
      const [id, i] = el.dataset.cv.split(':'), m = msgs.find((x) => x.id === id);
      if (m && m.cards[+i]) el.append(window.CanvasRender.canvas(m.cards[+i], { compact: true, act }));
    });
    if (atBottom || msgs.length < 3) t.scrollTop = t.scrollHeight;
  }
  $('thread').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset, find = (id) => msgs.find((x) => x.id === id);
    if (d.open) { const [id, i] = d.open.split(':'); const m = find(id); if (m) openCanvas(m.cards[+i], true); }
    else if (d.react) { const m = find(d.react); if (m) { m.reaction = !m.reaction; renderThread(); } }
    else if (d.reply) { const m = find(d.reply); const i = $('ask-input'); i.value = `Re “${(m.text || window.CanvasRender.summary(m.cards[0] || { blocks: [] })).slice(0, 60)}”: `; i.focus(); }
    else if (d.more) { const m = find(d.more); if (!m) return; navigator.clipboard.writeText(m.text || '').catch(() => {}); if (m.cards[0]) openCanvas(m.cards[0], true); health(m.cards[0] ? 'Copied, and opened in the canvas' : 'Copied', false); }
    else if (d.appr) { const m = find(d.appr); if (!m || !m.appr) return; act('reactor-approve', { id: m.appr.id, job: m.appr.job, allow: d.allow === '1' }); m.appr.done = d.allow === '1' ? 'Allowed' : 'Refused'; approvals = approvals.filter((x) => !(x.id === m.appr.id && x.job === m.appr.job)); renderApprovals(); renderThread(); }
  });
  /** The canvas panel: a card full size. A pinned canvas stays until it is closed. */
  function openCanvas(c, user) {
    if (!c) return;
    if (cpPinned && !user && cpCurrent) return;
    cpCurrent = c;
    $('cp-title').textContent = window.CanvasRender.summary(c);
    $('cp-body').replaceChildren(window.CanvasRender.canvas(c, { act }));
    $('canvas-panel').hidden = false; $('v-talk').classList.add('has-canvas');
    orbOn('panel-orb', jState);
  }
  function closeCanvas() { $('canvas-panel').hidden = true; $('v-talk').classList.remove('has-canvas'); $('app').classList.remove('expanded'); orbOff('panel-orb'); cpPinned = false; $('cp-pin').setAttribute('aria-pressed', 'false'); }
  $('cp-close').addEventListener('click', closeCanvas);
  $('cp-expand').addEventListener('click', () => $('app').classList.toggle('expanded'));
  $('cp-pin').addEventListener('click', () => { cpPinned = !cpPinned; $('cp-pin').setAttribute('aria-pressed', String(cpPinned)); });
  function canvasCmd(cmd) {
    if (cmd === 'close') closeCanvas();
    else if (cmd === 'expand') { if ($('canvas-panel').hidden && cpCurrent) openCanvas(cpCurrent, true); $('app').classList.add('expanded'); }
    else if (cmd === 'shrink') $('app').classList.remove('expanded');
    else if (cmd === 'open') { const last = canvases[canvases.length - 1]; if (last) openCanvas(last, true); }
    else if (cmd === 'pin') { cpPinned = true; $('cp-pin').setAttribute('aria-pressed', 'true'); }
  }
  /** A canvas from the brain: a card on Jarvis's message; big ones open in the panel too. */
  function gotCanvas(c) {
    canvases.push(c); if (canvases.length > 80) canvases.shift();
    let m = openId && msgs.find((x) => x.id === openId);
    const last = [...msgs].reverse().find((x) => x.role === 'jarvis');
    if (!m && last && now() - last.at < 30000) m = last;
    if (!m) m = jarvisMsg();
    m.cards.push(c);
    setMode('chat'); renderThread();
    // Cards stay in the thread; a widget, or a canvas already open, shows full size as well.
    if (c.blocks.some((b) => b.type === 'html') || !$('canvas-panel').hidden) openCanvas(c, false);
    renderCanvasHistory();
  }
  const unmd = (s) => String(s || '').replace(/\*\*|__|`/g, '').replace(/^#+\s*/gm, '');

  /** An empty list that looks meant: an icon, a line, what to do. */
  function emptyState(kind, title, text, action = '') {
    const ic = { history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', sessions: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/>', canvas: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 15l5-5 4 4 3-3 6 6"/>' }[kind] || '';
    return `<div class="empty-state"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ic}</svg><strong>${esc(title)}</strong><span>${esc(text)}</span>${action}</div>`;
  }
  /** One session as a compact card (Home and Sessions): project, agent, status, when, last message. */
  const tilde = (p) => String(p || '').replace(/^\/Users\/[^/]+/, '~');
  const shortDir = (p) => { const t = tilde(p).split('/').filter(Boolean); return t.length > 2 ? '…/' + t.slice(-2).join('/') : tilde(p); };
  function sessCard(s) {
    const st = s.status === 'working' ? 'working' : s.status === 'idle' ? 'idle' : 'done';
    const stText = { working: 'Working', idle: 'Idle', done: 'Finished' }[st];
    const last = String(s.last || s.summary || s.task || '').replace(/\s+/g, ' ').trim();
    return `<article class="sc ${st}" title="${esc(tilde(s.cwd))}" tabindex="0" role="button" data-ext="${esc(JSON.stringify({ name: s.name, cwd: s.cwd, sid: s.kind === 'jarvis' ? '' : s.id, agent: 'claude-code', talk: s.kind === 'jarvis' }))}">
      <div class="sc-top"><span class="dot ${st}"></span><b>${esc(s.name || 'session')}</b><span class="sc-agent">${s.kind === 'jarvis' ? 'Jarvis' : esc(s.agent || 'Claude Code')}</span></div>
      <p class="sc-msg">${last ? esc(last.slice(0, 160)) : '<span class="faint">No messages yet</span>'}</p>
      <div class="sc-foot"><span>${stText}${s.ago ? ' · ' + esc(s.ago) : ''}</span><span class="sc-path">${esc(shortDir(s.cwd))}</span></div></article>`;
  }
  function renderSessDb() {
    const el = $('sess-db'); if (!el) return;
    el.innerHTML = dbs.paired ? '<span class="brain-st ok"><i></i>DeskBridge connected</span>'
      : `<span class="brain-st off"><i></i>DeskBridge not connected</span><button type="button" class="btn soft sm" data-go-db>Connect</button>`;
  }
  function renderSessions() {
    const working = sessions.filter((s) => s.status === 'working');
    const badge = $('n-sessions'); badge.hidden = !working.length; badge.textContent = working.length;
    $('run-label').textContent = working.length ? `Running now · ${working.length}` : 'Running now';
    // The right panel: Jarvis's own sessions, short (the full list is the Sessions page).
    const dot = (st) => `<span class="dot ${st === 'working' ? 'working' : st === 'waiting' ? 'waiting' : 'idle'}"></span>`;
    $('run-label').textContent = jss.list.length ? `Sessions · ${jss.list.length + 1}` : 'Sessions';
    $('running').innerHTML = `<button type="button" class="rs-row${jss.active ? '' : ' on'}" data-sopen="">${dot(jState === 'idle' ? 'idle' : 'working')}<b>Jarvis</b><span class="faint">Talk</span></button>`
      + jss.list.slice(0, 5).map((s) => `<button type="button" class="rs-row${s.id === jss.active ? ' on' : ''}" data-sopen="${esc(s.id)}">${dot(s.status)}<b>${esc(s.name)}</b><span class="faint">${esc({ working: 'Working', waiting: 'Needs you', idle: 'Idle' }[s.status] || s.status)}</span></button>`).join('')
      + (jss.list.length > 5 ? `<span class="faint rs-more">+${jss.list.length - 5} more</span>` : '');
    const talk = sessions.find((s) => s.kind === 'jarvis'), others = sessions.filter((s) => s.kind !== 'jarvis');
    const talkCard = `<article class="sc idle js" tabindex="0" role="button" data-ext='{"talk":true}'><div class="sc-top"><span class="dot ${jState === 'idle' ? 'idle' : 'working'}"></span><b>Jarvis</b><span class="sc-agent">Talk</span></div><p class="sc-msg">${talk && talk.last ? esc(String(talk.last).replace(/\s+/g, ' ').slice(0, 160)) : 'The default conversation, always warm.'}</p><div class="sc-foot"><span>Always on</span><span class="sc-path">${esc(speechBrainLabel())}</span></div><div class="sc-acts"><button type="button" class="btn primary sm" data-sopen="">Open</button></div></article>`;
    const newCard = '<button type="button" class="sc sc-new" data-snew><span>+ New session</span><small class="faint">Claude Code, Codex or Gemini CLI in a project</small></button>';
    // Already running: DeskBridge's list when connected (every agent, Claude Desktop too), else this Mac's Claude Code sessions.
    const ext = dbs.paired && jss.others.length ? jss.others.map(otherCard) : others.map(sessCard);
    if (view === 'sessions' && dbs.paired && Date.now() - jss.othersAt > 20000) { jss.othersAt = Date.now(); act('jsess:others'); }
    const group = (title, hint, cards, n) => `<section class="sess-group"><div class="hc-h"><span class="label">${title}</span><span class="hc-n">${n || ''}</span></div>${hint ? `<p class="faint sess-hint">${hint}</p>` : ''}<div class="sc-grid">${cards.join('')}</div></section>`;
    $('sess-list').innerHTML = group('Started by Jarvis', '', [talkCard, ...jss.list.map(jsessCard), newCard], jss.list.length + 1)
      + group('Already running', dbs.paired ? 'Every agent DeskBridge can see: Claude Code, Codex, Gemini CLI and Claude Desktop’s Code sessions.' : 'Claude Code sessions on this computer. Connect DeskBridge to see every agent.', ext.length ? ext : ['<p class="faint">None right now.</p>'], ext.length);
    renderSessDb();
    for (const id of ['orb', 'mini-orb', 'panel-orb']) if (orbs[id]) orbs[id].handoff(working.length > 0);
    if (view === 'home') renderHome();
  }
  function renderApprovals() {
    if (view === 'home') setTimeout(renderHome, 0);
    $('needs-label').textContent = approvals.length ? `Needs you · ${approvals.length}` : 'Needs you';
    $('needs').innerHTML = approvals.length ? approvals.map((a, i) => `<div class="appr card"><div class="label" style="letter-spacing:.06em">${esc((a.agent || 'An agent') + (a.harness ? ' · ' + a.harness : ''))}</div><div class="t">${esc(a.title || 'Allow this?')}</div>${a.detail ? `<div class="d">${esc(a.detail)}</div>` : ''}<div class="acts"><button class="btn primary" type="button" data-i="${i}" data-allow="1">Allow</button><button class="btn soft" type="button" data-i="${i}" data-allow="0">Not now</button></div></div>`).join('') : '<div class="empty-note">Nothing waiting for you.</div>';
  }
  $('needs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]'); if (!b) return;
    const a = approvals[+b.dataset.i]; if (!a) return;
    act('reactor-approve', { id: a.id, job: a.job, allow: b.dataset.allow === '1' });
    approvals = approvals.filter((x) => x !== a); renderApprovals();
  });
  let histTab = 'talk';
  document.getElementById('hist-tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-ht]'); if (!b) return; histTab = b.dataset.ht; document.querySelectorAll('#hist-tabs button').forEach((x) => x.classList.toggle('on', x === b)); renderHistory(); });
  function renderCanvasHistory() { if (histTab === 'canvas') renderHistory(); }
  $('hist-list').addEventListener('click', (e) => { const b = e.target.closest('button[data-hc]'); if (!b) return; const c = canvases.find((x) => x.id === b.dataset.hc); if (c) { showView('talk'); setMode('chat'); openCanvas(c, true); } });
  function renderHistory() {
    if (histTab === 'canvas') {
      $('hist-list').innerHTML = canvases.length ? canvases.slice().reverse().map((c) => `<div class="card hist-c"><div><strong>${esc(window.CanvasRender.summary(c))}</strong><div class="faint" style="font-size:11.5px">${esc([c.ask, c.at ? new Date(c.at).toLocaleString() : ''].filter(Boolean).join(' · '))}</div></div><button type="button" class="btn soft sm" data-hc="${esc(c.id)}">Open</button></div>`).join('') : '<div class="empty-note">No canvases yet. Ask for a table, a chart or a file.</div>';
      return;
    }
    $('hist-list').innerHTML = history.length ? history.slice().reverse().map((h) => `<div class="card"><div class="faint" style="font-size:11.5px">${esc(h.t ? new Date(h.t).toLocaleString() : '')}</div><div style="margin-top:4px"><strong>You:</strong> ${esc(h.you)}</div><div style="margin-top:4px;font-family:var(--font-serif);color:var(--fg-doc)">${esc(unmd(h.jarvis))}</div></div>`).join('') : emptyState('history', 'No conversations yet', 'What you ask Jarvis, by voice or typing, is kept here.', '<button type="button" class="btn soft sm" data-go-talk>Talk to Jarvis</button>');
  }
  /** Home: what needs you, what runs, recent results (canvases, finished sessions, last answers). */
  /** Home's status line: what Jarvis is doing, or how to start talking. */
  function homeStatus() {
    const el = $('hh-status'); if (!el) return;
    const w = wakeState.state;
    const text = jState === 'idle' || w === 'error' ? idleText() : STATUS[jState] || 'Ready';
    el.textContent = text;
    $('hh-dot').className = w === 'error' || jState === 'error' ? 'bad' : jState === 'thinking' || jState === 'speaking' || w === 'awake' ? 'busy' : jState === 'booting' ? 'off' : 'ok';
  }
  function renderHome() {
    if (!$('v-home')) return;
    const d = new Date();
    $('home-date').textContent = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    const h = d.getHours(), part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    $('home-greet').textContent = vals.userName ? `${part}, ${vals.userName}` : part;
    orbOn('home-orb', jState);
    homeStatus();
    const working0 = sessions.filter((x) => x.status === 'working');
    const lastYou = [...msgs].reverse().find((m) => m.role === 'you');
    const fb = FRONT.find((b) => b.id === vals.liveFrontline);
    $('hh-glance').innerHTML = [
      `<span class="chip grey">${working0.length ? `${working0.length} agent${working0.length === 1 ? '' : 's'} working` : 'No agents working'}</span>`,
      approvals.length ? `<span class="chip warn">${approvals.length} need${approvals.length === 1 ? 's' : ''} you</span>` : '',
      fb ? `<span class="chip grey">Speech brain: ${esc(speechBrainLabel())}</span>` : '',
      lastYou ? `<span class="chip grey hh-last" title="${esc(lastYou.text)}">Last: “${esc(lastYou.text.slice(0, 60))}${lastYou.text.length > 60 ? '…' : ''}”</span>` : '',
    ].join('');
    $('h-needs-n').textContent = approvals.length || '';
    $('h-needs-card').hidden = !approvals.length;
    $('h-needs').innerHTML = approvals.length ? approvals.map((a, i) => `<div class="h-row"><span class="dot warn"></span><div><strong>${esc(a.title || 'Allow this?')}</strong><span>${esc((a.agent || 'An agent') + (a.detail ? ' · ' + a.detail : ''))}</span></div><button class="btn primary sm" type="button" data-hi="${i}" data-allow="1">Allow</button><button class="btn soft sm" type="button" data-hi="${i}" data-allow="0">Not now</button></div>`).join('') : '<div class="empty-note">Nothing waiting for you.</div>';
    const working = sessions.filter((x) => x.status === 'working');
    $('h-run-n').textContent = working.length || '';
    $('h-run').innerHTML = working.length ? `<div class="sc-grid">${working.slice(0, 6).map(sessCard).join('')}</div>` : '<div class="empty-note">No agents working right now.</div>';
    const recent = [
      ...canvases.slice(-6).map((c) => ({ at: c.at || 0, html: `<button type="button" class="rc" data-hc="${esc(c.id)}"><span class="dot done"></span><b>${esc(window.CanvasRender.summary(c))}</b><span class="faint">${esc((c.ask || 'A canvas').slice(0, 90))}</span><small>${c.at ? esc(new Date(c.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) : ''}</small></button>` })),
      ...sessions.filter((x) => x.status !== 'working').slice(0, 6).map((x) => ({ at: (x.modified || 0) * 1000, html: `<div class="rc" tabindex="0" role="button" data-ext="${esc(JSON.stringify({ name: x.name, cwd: x.cwd, sid: x.kind === 'jarvis' ? '' : x.id, agent: 'claude-code', talk: x.kind === 'jarvis' }))}"><span class="dot idle"></span><b>${esc(x.name)}</b><span class="faint">${esc(String(x.last || 'Finished').replace(/\s+/g, ' ').slice(0, 90))}</span><small>Finished${x.ago ? ' · ' + esc(x.ago) : ''}</small></div>` })),
    ].sort((a, b) => b.at - a.at).slice(0, 6);
    $('h-recent').innerHTML = recent.length ? `<div class="rc-grid">${recent.map((r) => r.html).join('')}</div>` : '<div class="empty-note">Results from Jarvis and your agents show here.</div>';
  }
  // data-go anywhere (the HUD's CURRENT readout, the right panel's See all sessions…); Home has its own handler.
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (!b || b.closest('#v-home, #set-nav, .rail')) return; if (b.dataset.sec) setSection = b.dataset.sec; showView(b.dataset.go); });
  $('v-home').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.go) { if (d.sec) setSection = d.sec; showView(d.go); }
    else if (d.ask) { showView('talk'); post({ type: 'text', text: d.ask }); }
    else if ('newconv' in d) { act('new'); health('Started a new conversation', false); }
    else if (d.hi !== undefined) { const a = approvals[+d.hi]; if (a) { act('reactor-approve', { id: a.id, job: a.job, allow: d.allow === '1' }); approvals = approvals.filter((x) => x !== a); renderApprovals(); renderHome(); } }
    else if (d.hc) { const c = canvases.find((x) => x.id === d.hc); if (c) { showView('talk'); setMode('chat'); openCanvas(c, true); } }
  });
  function greet() {
    const h = new Date().getHours(), part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    $('greet').textContent = vals.userName ? `${part}, ${vals.userName}` : part;
  }
  let healthTimer = null;
  function health(text, warn) {
    const el = $('health'); el.classList.toggle('warn', !!warn); el.querySelector('span').textContent = text;
    clearTimeout(healthTimer);
    if (warn) healthTimer = setTimeout(() => health('Mic, voice and brain ready'), 8000);
  }

  // ---------- which screen ----------
  function render() {
    applyTheme();
    if (!vals.onboarded) {
      $('app').hidden = true; orbOff('orb');
      renderOnboarding();
      return;
    }
    $('onboarding').hidden = true; $('ready').hidden = true;
    for (const id of ['welcome-orb', 'ready-orb']) orbOff(id);
    clearInterval(simTimer);
    $('app').hidden = false;
    orbOn('orb', jState);
    if ($('v-talk').dataset.mode === 'chat') orbOn('mini-orb', jState);
    greet(); $('brain-name').textContent = speechBrainLabel(); $('engine-name').textContent = vals.liveEngine === 'livekit' ? 'LiveKit Agents' : 'Custom';
    renderSessions(); renderApprovals(); renderHistory(); renderThread();
    showView(view);
    if (view === 'settings') renderSettings();
  }

  // ---------- events from main ----------
  window.hud = {
    event(e) {
      if (!e || !e.type) return;
      switch (e.type) {
        case 'live': {
          const first = !loaded; loaded = true;
          const wasOnboarded = vals.onboarded;
          Object.assign(vals, e.values || {}); claude = e.claude || {}; connect = e.connect || {}; keysSaved = e.keys || {}; keyHints = e.keyHints || {}; liveKitInfo = e.liveKit || {}; azureRegion = e.azureSpeechRegion || ''; sysInfo = e.system || {};
          if (first || wasOnboarded !== vals.onboarded) render(); else { applyTheme(); rerenderPanes(); }
          wakeConfig(); renderChatToggle(); applyRight();
          if (first) { act('live:autostart'); act('live:deskbridge', { op: 'status' }); }
          break;
        }
        case 'reactor': if (Array.isArray(e.harnesses)) { harnesses = e.harnesses; if (loaded) rerenderPanes(); } break;
        case 'autostart': autostart = e; rerenderPanes(); break;
        case 'deskbridge': { const was = !!dbs.pairing; dbs = { ...e, checked: true, asked: true, hasToken: e.paired || /no longer knows/.test(e.message || '') }; renderSessDb(); if (!vals.onboarded && STEPS[step] === 'DeskBridge') renderOnboarding(); else if (view === 'settings' && (setSection === 'deskbridge' || setSection === 'agents')) renderSettings(); else if (was !== !!dbs.pairing) dbTick(); break; }
        case 'disk': diskEvent(e); break;
        case 'sysinfo': sys = e; if (view === 'system') { renderSys(); renderFixTop(); } if (view === 'talk') hudRead(); break;
        case 'apps': disk.apps = e.items || []; renderApps(); break;
        case 'live-brain': brainTest[e.id] = e; brainNews(e.id); if (modal && modal.kind === 'model') renderModal(); { const fb = FRONT.find((x) => 'front:' + x.id === e.id); if (fb && e.models) document.querySelectorAll(`[data-b="${e.id}"] .sel-sum`).forEach((el) => { el.outerHTML = modelSum(fb); }); } break;
        case 'live-restart': health('Restart Jarvis to use the new speech brain (Settings → System)', true); break;
        case 'live-voices': vstate.voices[e.provider] = e.voices || vstate.voices[e.provider] || []; vstate.msg['tts:' + e.provider] = { ok: e.ok, message: e.message }; rerenderPanes(); break;
        case 'live-preview': {
          if (vstate.playing !== `${e.provider}|${e.voice}`) break;   // stopped, or another voice started meanwhile
          if (e.ok) { previewAudio = new Audio(`data:${e.mime};base64,${e.data}`); previewAudio.onended = () => stopPreview(); previewAudio.play().catch(() => stopPreview()); } else { stopPreview(); vstate.msg['tts:' + e.provider] = { ok: false, message: e.message }; rerenderPanes(); }
          break;
        }
        case 'live-ollama':
          if (e.op === 'status') { Object.assign(oll, { checked: true, installed: e.installed, running: e.running, models: e.models || [], pull: null }); if (e.error) oll.msg = { message: e.error }; autoPickBrain(); }
          else if (e.op === 'pull') { if (e.error) { oll.pull = null; oll.msg = { message: e.error }; } else oll.pull = { model: e.model, completed: e.completed, total: e.total, status: e.status }; }
          else if (e.op === 'test') oll.msg = { message: e.message };
          else if (e.error) oll.msg = { message: e.error };
          rerenderPanes(); break;
        case 'live-openrouter': if (e.url) window.open(e.url, '_blank', 'noopener'); break;
        case 'live-realtime': vstate.msg['rt:' + e.provider] = { ok: e.ok, message: e.message }; rerenderPanes(); break;
        case 'live-say': cloudGot(e); break;
        case 'lk-say': if (vals.liveEngine === 'livekit' && e.text) { userActed = true; chromeSay(e.text); } break;
        case 'turn-steps': tlog.lines = (e.list || []).slice(-400); if (view === 'settings' && setSection === 'system') { renderSettings(); const t = document.getElementById('tl-term'); if (t) t.scrollTop = t.scrollHeight; } break;
        case 'turn-step': tlAppend([e]); break;
        case 'lk-user': { const h = $('c-heard'); if (h && vals.liveEngine === 'livekit' && e.on && !/^You:/.test(h.textContent)) { h.textContent = 'Listening…'; h.classList.add('sending'); } break; }
        case 'local-voice': lvState = e; rerenderPanes(); break;
        case 'live-heard': if (e.utt) { uttHeard(e); break; } vstate.heard = e.ok ? e.text : ''; vstate.msg['stt:' + e.provider] = { ok: e.ok, message: e.ok ? 'Heard you:' : e.message }; rerenderPanes(); break;
        case 'live-perm': micPerm = e.mic || ''; rerenderPanes(); break;
        case 'state': if (voiceTurn && e.state === 'idle') speakReply(null, true); if (e.state === 'idle') watchDone(); setState(e.state); break;
        case 'transcript':
          if (e.final && e.text) { partial = ''; openId = null; addMsg({ role: 'you', text: e.text }); setMode('chat'); }
          else partial = e.text || '';
          renderThread();
          break;
        case 'reply': {
          if (!e.text) { openId = null; break; }       // a new turn: the next words start a new message
          if (e.partial) { const m = jarvisMsg(); if (e.text.length > (m.text || '').length) { m.text = e.text; setMode('chat'); renderThread(); } break; }   // shown as it is written, never spoken
          const m = jarvisMsg(); m.error = !!e.error;
          if (!(m.text && m.text.length > e.text.length && m.text.startsWith(e.text))) m.text = e.text;   // never shorter than what is already shown
          if (voiceTurn) timed('reply');
          sendingDone(); watchDone();
          speakReply(e.text, false);
          setMode('chat'); renderThread();
          if (e.error) health(String(e.text).slice(0, 80), true);
          break;
        }
        case 'tool': if (/^(Agent|Task|delegate)$/.test(e.name)) { openId = null; orbEvent('task'); } doingShow(e); break;   // after a hand-off, the next words are a new message
        case 'canvas': gotCanvas(e); break;
        case 'canvases': canvases = Array.isArray(e.data) ? e.data : []; renderCanvasHistory(); break;
        case 'canvas-cmd': canvasCmd(e.cmd); break;
        case 'live-card': {
          orbEvent(e.kind === 'finished' ? 'done' : 'message');
          openId = null;
          gotCanvas({ id: 'card' + now(), title: e.kind === 'finished' ? `${e.name} finished` : e.name, at: now(), blocks: [{ type: 'status', items: [{ name: e.name, status: e.kind === 'finished' ? 'done' : 'waiting', detail: e.detail || '' }] }] });
          openId = null; break;
        }
        case 'live-picked': { const i = $('ask-input'); i.value = (i.value ? i.value + ' ' : '') + (e.paths || []).join(' '); i.focus(); break; }
        case 'mic': for (const id of ['orb', 'mini-orb', 'panel-orb']) if (orbs[id]) orbs[id].mic(e.level); hudLevel(Math.min(1, (+e.level || 0) * 1.6)); break;
        case 'voice': for (const id of ['orb', 'mini-orb', 'panel-orb']) if (orbs[id]) orbs[id].voice(e.level); hudLevel(Math.min(1, +e.level || 0)); if (+e.level > 0.04) bi.voiceAt = performance.now(); break;
        case 'sessions': sessions = Array.isArray(e.data) ? e.data : []; renderSessions(); break;
        case 'music': mu.state = e; renderMusic(); break;
        case 'jsessions': case 'jsession': case 'jsession-reply': case 'jsession-open': case 'jsession-error': case 'jsess-folders': case 'jsess-others': case 'jsession-ext': case 'jsession-ext-reply': jsessEvent(e); break;
        case 'music-cmd': musicCmd(e); break;
        case 'music-search': mu.search = e; renderMusicFind(); break;
        case 'music-yt': ytMsg(e.busy ? 'Checking the link with YouTube…' : e.message || ''); if (e.ok) $('yt-url').value = ''; break;
        case 'approval':
          approvals = approvals.filter((a) => !(a.id === e.id && a.job === e.job));
          if (e.open) {
            approvals.push(e);
            if (!msgs.some((m) => m.appr && m.appr.id === e.id && m.appr.job === e.job)) { openId = null; addMsg({ role: 'jarvis', text: '', appr: { ...e } }); openId = null; setMode('chat'); renderThread(); }
          }
          renderApprovals(); break;
        case 'history': history = Array.isArray(e.data) ? e.data : []; renderHistory(); break;
        case 'notice': if (e.text) health(e.text, true); orbEvent('notify'); break;
        case 'info': if (e.model) health('Mic, voice and brain ready'); break;
      }
    },
  };
  applyTheme();
  post({ type: 'ready' });
  act('live:get');
  micStatus();
  // ---------- Install as an app (own Dock icon) ----------
  let installEvt = null;
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); installEvt = e;
    if (localStorage.getItem('jarvis-install-no')) return;
    $('install-bar').hidden = false;
  });
  $('install-yes').addEventListener('click', async () => {
    $('install-bar').hidden = true; if (!installEvt) return;
    installEvt.prompt(); const r = await installEvt.userChoice.catch(() => ({})); installEvt = null;
    if (r.outcome === 'accepted') health('Jarvis is installed: it opens as its own app from now on', true);
  });
  $('install-no').addEventListener('click', () => { $('install-bar').hidden = true; localStorage.setItem('jarvis-install-no', '1'); });
  // ---------- The window's title bar takes the app's own background (theme, light or dark) ----------
  function syncTitleColor() {
    const el = document.getElementById('theme-color'); if (!el) return;
    // The page's real background as #rrggbb: themes define --bg with color-mix(), which the title bar can't use.
    const raw = getComputedStyle(document.body).backgroundColor || getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    const cv = syncTitleColor.cv || (syncTitleColor.cv = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }));
    const g = cv.getContext('2d', { willReadFrequently: true }); g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = raw; g.fillRect(0, 0, 1, 1);
    const [r, gg, b] = g.getImageData(0, 0, 1, 1).data, c = '#' + [r, gg, b].map((v) => v.toString(16).padStart(2, '0')).join('');
    if (el.content !== c) el.content = c;
  }
  new MutationObserver(() => requestAnimationFrame(syncTitleColor)).observe(document.documentElement, { attributes: true, subtree: false });
  new MutationObserver(() => requestAnimationFrame(syncTitleColor)).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-look', 'style'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTimeout(syncTitleColor, 50));
  setTimeout(syncTitleColor, 300);
})();
