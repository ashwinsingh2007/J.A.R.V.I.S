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
  const ACCENTS = [
    { id: 'clay', label: 'Clay', hex: '#d97757', strong: '#b85432' },
    { id: 'cyan', label: 'Jarvis blue', hex: '#39c3ff', strong: '#1f8fcc' },
    { id: 'ocean', label: 'Ocean', hex: '#4e7fb0', strong: '#3a6690' },
    { id: 'forest', label: 'Forest', hex: '#5e9d4a', strong: '#4a7d39' },
    { id: 'violet', label: 'Violet', hex: '#8b6cf0', strong: '#6c4fd6' },
    { id: 'rose', label: 'Rose', hex: '#d45d8c', strong: '#b2446f' },
    { id: 'gold', label: 'Gold', hex: '#d0a52c', strong: '#a3831a' },
    { id: 'graphite', label: 'Graphite', hex: '#8a8983', strong: '#5c5b56' },
  ];
  const LOOKS = [
    { id: 'glass', label: 'Glass', hint: 'Frosted cards, soft light' },
    { id: 'minimal', label: 'Minimal', hint: 'Flat, quiet, square-ish' },
    { id: 'soft', label: 'Soft', hint: 'Round, cushioned shadows' },
    { id: 'bold', label: 'Bold', hint: 'Hard lines, strong type' },
  ];
  const MODES = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];
  const HUDS = [
    { id: 'original', label: 'Original', hint: 'Today’s Jarvis orb, in your accent', ready: true },
    { id: 'cloud', label: 'Particle cloud', hint: 'Living dust that ripples as you talk', ready: true },
    { id: 'fluid', label: 'Fluid orb', hint: 'Soft colour blobs, a thin ring' },
    { id: 'gyro', label: 'Gyro', hint: 'The orb inside spinning gimbals' },
    { id: 'saturn', label: 'Saturn', hint: 'A planet with one wide ring' },
    { id: 'nebula', label: 'Nebula', hint: 'A glowing gas cloud' },
    { id: 'lattice', label: 'Lattice', hint: 'A wire crystal' },
  ];
  const BRAINS = [
    { id: 'claude-code', label: 'Claude Code', mono: 'CC', harness: 'claude-code' },
    { id: 'gemini', label: 'Gemini CLI', mono: 'G', harness: 'gemini' },
    { id: 'codex', label: 'Codex', mono: 'Cx', harness: 'codex' },
    { id: 'opencode', label: 'OpenCode', mono: 'OC', harness: 'opencode' },
    { id: 'hermes', label: 'Hermes Agent', mono: 'H', harness: 'hermes' },
    { id: 'openclaw', label: 'OpenClaw', mono: 'OW', harness: 'openclaw' },
    { id: 'jarvis', label: 'Jarvis Agent', mono: 'J', soon: true, hint: 'Our own agent' },
    { id: 'mix', label: 'Mix brains', mono: '⁂', hint: 'A different brain per task' },
  ];
  const VOICES = [
    { id: 'kokoro', label: 'Kokoro', hint: 'Natural voice, on this computer' },
    { id: 'native', label: 'System voice', hint: platform === 'win32' ? 'Windows’ built-in voices' : 'macOS’s built-in voices' },
    { id: 'edge', label: 'Edge voices', hint: 'Online, many languages' },
    { id: 'elevenlabs', label: 'ElevenLabs', hint: 'Online, needs your key' },
  ];
  const STEPS = ['Welcome', 'Appearance', 'Brain', 'Voice & Listening', 'Permissions', 'Ready'];

  // ---------- state ----------
  const vals = { userName: '', themeMode: 'system', liveLook: 'glass', liveAccent: 'clay', liveHud: 'original', liveBrain: 'claude-code', ttsEngine: 'kokoro', requireEndWord: false, onboarded: false, voiceMuted: false };
  let loaded = false, claude = {}, harnesses = [], micPerm = '', jState = 'booting', sessions = [], approvals = [], history = [], turns = [];
  let step = 0, visited = new Set([0]);
  const orbs = {};   // canvas id -> LiveOrb

  const accent = () => ACCENTS.find((a) => a.id === vals.liveAccent) || ACCENTS[0];
  const isLight = () => vals.themeMode === 'light' || (vals.themeMode === 'system' && !matchMedia('(prefers-color-scheme: dark)').matches);
  function applyTheme() {
    html.dataset.mode = isLight() ? 'light' : 'dark';
    html.dataset.look = vals.liveLook;
    const a = accent();
    html.style.setProperty('--accent', a.hex);
    html.style.setProperty('--accent-strong', isLight() ? a.strong : a.hex);
    html.style.setProperty('--on-accent', a.id === 'gold' || (a.id === 'cyan' && !isLight()) ? '#141413' : '#ffffff');
    for (const o of Object.values(orbs)) { o.setAccent(a.hex); o.setLight(isLight()); o.setStyle(hudReady(vals.liveHud) ? vals.liveHud : 'original'); }
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  const hudReady = (id) => !!(HUDS.find((h) => h.id === id) || {}).ready;
  function save(patch) { Object.assign(vals, patch); applyTheme(); act('live:save', { patch }); }

  function orbOn(id, st) {
    const c = $(id); if (!c) return null;
    if (!orbs[id] || orbs[id].canvas !== c) {
      if (orbs[id]) orbs[id].dispose();
      orbs[id] = Object.assign(window.LiveOrb(c), { canvas: c });
    }
    const o = orbs[id];
    o.setAccent(accent().hex); o.setLight(isLight()); o.setStyle(hudReady(vals.liveHud) ? vals.liveHud : 'original');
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
      case 'fluid': return `<span style="width:60px;height:60px;border-radius:50%;position:relative;overflow:hidden;background:radial-gradient(circle at 30% 30%, color-mix(in srgb, ${c} 90%, #fff), transparent 55%),radial-gradient(circle at 70% 65%, color-mix(in srgb, ${c} 60%, #6040ff), transparent 60%),radial-gradient(circle at 40% 80%, color-mix(in srgb, ${c} 70%, #ff4080), transparent 55%), color-mix(in srgb, ${c} 30%, #000);filter:saturate(1.2);box-shadow:0 0 0 2px #0d0d0d,0 0 0 3px ${c}"></span>`;
      case 'gyro': return svg(`<g fill="none" stroke="${c}"><ellipse cx="50" cy="50" rx="38" ry="14" transform="rotate(25 50 50)" opacity=".8"/><ellipse cx="50" cy="50" rx="38" ry="14" transform="rotate(-35 50 50)" opacity=".6"/><ellipse cx="50" cy="50" rx="14" ry="38" opacity=".5"/></g><circle cx="50" cy="50" r="12" fill="${c}" opacity=".7"/>`);
      case 'saturn': return svg(`<circle cx="50" cy="50" r="20" fill="${c}" opacity=".75"/><ellipse cx="50" cy="52" rx="42" ry="11" fill="none" stroke="${c}" stroke-width="3" opacity=".8" transform="rotate(-14 50 50)"/>`);
      case 'nebula': return `<span style="width:70px;height:56px;border-radius:50%;background:radial-gradient(ellipse at 45% 50%, ${c}, transparent 60%),radial-gradient(ellipse at 65% 40%, color-mix(in srgb, ${c} 50%, #fff), transparent 45%);filter:blur(4px);opacity:.9"></span>`;
      case 'lattice': return svg(`<g fill="none" stroke="${c}" stroke-width="1.2" opacity=".85"><path d="M50 12L83 31v38L50 88 17 69V31z"/><path d="M50 12v76M17 31l66 38M83 31L17 69M50 50L17 31M50 50l33-19"/></g>`);
    }
    return '';
  }
  function lookArt(id) {
    const r = { glass: 7, minimal: 3, soft: 12, bold: 0 }[id], bw = id === 'bold' ? 2 : 1;
    const ink = 'var(--fg)', line = id === 'bold' ? 'var(--fg)' : 'var(--border)';
    const sh = id === 'bold' ? `2px 2px 0 ${ink}` : id === 'soft' ? '0 4px 10px rgba(0,0,0,.12)' : 'none';
    const card = (w, h, extra = '') => `<span style="display:block;width:${w};height:${h}px;border-radius:${r}px;border:${bw}px solid ${line};background:${id === 'glass' ? 'var(--card)' : 'var(--bg-raised)'};box-shadow:${sh};${extra}"></span>`;
    return `<span style="display:flex;gap:6px;width:100%;height:100%;padding:10px;background:var(--bg)">
      <span style="width:22%;border-radius:${r}px;background:var(--bg-sidebar);border:${bw}px solid ${line}"></span>
      <span style="flex:1;display:flex;flex-direction:column;gap:6px">${card('100%', 22)}${card('70%', 14)}<span style="display:block;width:38px;height:12px;border-radius:${Math.min(r, 6)}px;background:var(--accent);margin-top:auto"></span></span></span>`;
  }
  function harnessOf(b) {
    if (b.id === 'claude-code') return { installed: !!claude.installed, signedIn: !!claude.loggedIn, version: claude.version };
    return harnesses.find((h) => String(h.id || '').toLowerCase().includes(b.harness || '~')) || null;
  }
  function brainStatus(b) {
    if (b.soon) return 'Coming soon';
    if (b.id === 'mix') return 'A different brain per task';
    const h = harnessOf(b);
    if (!h) return loaded ? 'Not installed' : 'Checking…';
    if (!h.installed) return 'Not installed';
    if (h.signedIn === false) return 'Installed · sign in first';
    return 'Installed' + (h.version ? ' · ' + String(h.version).split(' ')[0] : '');
  }
  const brainLabel = () => (BRAINS.find((b) => b.id === vals.liveBrain) || BRAINS[0]).label;

  // ---------- shared panes (onboarding steps and settings) ----------
  function tile({ on, disabled, art, name, hint, chip, data }) {
    return `<button type="button" class="tile${on ? ' on' : ''}" ${disabled ? 'disabled' : ''} ${data}>
      ${art != null ? `<span class="art">${art}</span>` : ''}
      <span class="name">${esc(name)}${chip ? `<span class="chip${chip.grey ? ' grey' : ''}">${esc(chip.text)}</span>` : ''}${on ? '<span class="tick">✓</span>' : ''}</span>
      ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}</button>`;
  }
  const PANES = {
    appearance: () => `
      <div class="look-grid">
        <div>
          <section><div class="label">Design theme <span class="seg" style="margin-left:auto" id="mode-seg">${MODES.map(([v, l]) => `<button type="button" data-mode="${v}" class="${vals.themeMode === v ? 'on' : ''}">${l}</button>`).join('')}</span></div>
            <div class="tiles c4">${LOOKS.map((l) => tile({ on: vals.liveLook === l.id, art: lookArt(l.id), name: l.label, hint: l.hint, data: `data-look="${l.id}"` })).join('')}</div></section>
          <section><div class="label">Accent colour</div>
            <div class="swatches">${ACCENTS.map((a) => `<button type="button" class="swatch${vals.liveAccent === a.id ? ' on' : ''}" data-accent="${a.id}" aria-label="${a.label}" title="${a.label}"><i style="background:${a.hex}"></i></button>`).join('')}</div></section>
          <section><div class="label">HUD style</div>
            <div class="tiles c4">${HUDS.map((h) => tile({ on: vals.liveHud === h.id, disabled: !h.ready, art: `<span class="hud-art">${hudArt(h.id)}</span>`, name: h.label, hint: h.hint, chip: h.ready ? null : { text: 'SOON', grey: true }, data: `data-hud="${h.id}"` })).join('')}</div></section>
        </div>
        <div class="preview">
          <div class="frame">
            <div class="p-rail sidebar"><i></i><i></i><i></i></div>
            <div class="p-main content"><canvas id="preview-orb" aria-hidden="true"></canvas>
              <div class="p-line"><b>YOU</b><span>What’s running right now?</span></div>
              <div class="p-line j"><b>JARVIS</b><span style="font-family:var(--font-serif)">Two sessions. Signalyst is pushing; CareerTap is idle.</span></div>
              <div class="p-ask"><i></i></div></div>
            <div class="p-side side"><span class="p-card accent"></span><span class="p-card"></span><span class="p-card"></span></div>
          </div>
          <div class="state-row" id="preview-states">${['idle', 'listening', 'thinking', 'speaking', 'handoff'].map((s) => `<button type="button" data-st="${s}" class="${s === 'idle' ? 'on' : ''}">${s === 'handoff' ? 'Task handed off' : s[0].toUpperCase() + s.slice(1)}</button>`).join('')}</div>
          <div class="cap">Live preview. Colour comes from your accent; states only change how it moves.</div>
        </div>
      </div>`,
    brain: () => `<section><div class="tiles c4">${BRAINS.map((b) => {
      const h = harnessOf(b), ok = b.id === 'mix' || (h && h.installed);
      return tile({ on: vals.liveBrain === b.id, disabled: b.soon, art: `<span class="mono">${esc(b.mono)}</span>`, name: b.label, hint: brainStatus(b),
        chip: b.soon ? { text: 'SOON', grey: true } : b.id === 'claude-code' && ok ? { text: 'RECOMMENDED' } : null, data: `data-brain="${b.id}"` });
    }).join('')}</div></section>
      <p class="muted" style="margin-top:16px;font-size:12.5px">Logos are placeholders. Brains other than Claude Code run through Reactor; Mix brains picks one per task.</p>`,
    voice: () => `<section><div class="label">Jarvis’s voice</div><div class="tiles c4">${VOICES.map((v) => tile({ on: vals.ttsEngine === v.id, art: waveArt(v.id), name: v.label, hint: v.hint, data: `data-tts="${v.id}"` })).join('')}</div></section>`,
    listening: () => `<section><div class="label">When to answer</div><div class="tiles c2" style="max-width:560px">
      ${tile({ on: !vals.requireEndWord, art: earArt(false), name: 'When I pause', hint: 'Answer as soon as you stop talking', data: 'data-endword="0"' })}
      ${tile({ on: !!vals.requireEndWord, art: earArt(true), name: 'When I say “over”', hint: 'Wait for the end word, for long thoughts', data: 'data-endword="1"' })}</div></section>
      <section><div class="label">Wake word</div><div class="tiles c2" style="max-width:560px">${tile({ on: true, art: `<span style="font:600 22px var(--font-serif);color:var(--accent-strong)">“Jarvis”</span>`, name: 'Say “Jarvis, wake up”', hint: 'Speech is heard on this computer (Whisper)', data: 'data-noop' })}</div></section>`,
    permissions: () => `<section><div class="tiles c3" style="max-width:760px">
      ${tile({ on: micPerm === 'granted', art: micArt(), name: 'Microphone', hint: micPerm === 'granted' ? 'Allowed' : micPerm === 'denied' ? 'Blocked: allow it in System Settings → Privacy' : 'Needed to hear you', chip: micPerm === 'granted' ? null : { text: 'ALLOW' }, data: 'data-perm="mic"' })}
      ${tile({ on: !!claude.loggedIn, art: `<span class="mono">CC</span>`, name: 'Claude Code', hint: claude.loggedIn ? 'Signed in on this computer' : claude.installed ? 'Run “claude” once in a terminal to sign in' : 'Not installed', data: 'data-noop' })}</div></section>`,
    system: () => `<dl class="kv"><dt>Platform</dt><dd>${esc(platform)}</dd><dt>Claude Code</dt><dd>${esc(claude.version || 'not found')}</dd><dt>Settings file</dt><dd>~/.jarvis/config.json</dd><dt>Log</dt><dd>~/.jarvis/jarvis.log</dd></dl>
      <section style="margin-top:24px"><div class="label">Window</div><button class="btn soft" type="button" id="to-classic">Switch to the classic HUD</button>
      <button class="btn" type="button" id="redo-onboarding">Run setup again</button></section>`,
  };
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
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.mode) save({ themeMode: d.mode });
    else if (d.look) save({ liveLook: d.look });
    else if (d.accent) save({ liveAccent: d.accent });
    else if (d.hud) save({ liveHud: d.hud });
    else if (d.brain) save({ liveBrain: d.brain });
    else if (d.tts) save({ ttsEngine: d.tts });
    else if (d.endword) save({ requireEndWord: d.endword === '1' });
    else if (d.perm === 'mic') { act('live:mic'); return; }
    else if (d.st) { previewState(d.st); return; }
    else if (b.id === 'to-classic') { act('live:ui', { ui: 'classic' }); return; }
    else if (b.id === 'redo-onboarding') { vals.onboarded = false; step = 0; render(); return; }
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
    Appearance: () => `<h1>Make it yours</h1><p class="lead">Pick a design theme, an accent colour and how Jarvis looks while it listens and talks.</p>${PANES.appearance()}`,
    Brain: () => `<h1>Who does the work?</h1><p class="lead">Jarvis hands your requests to a brain. Pick one now; you can switch any time from the Talk screen.</p>${PANES.brain()}`,
    'Voice & Listening': () => `<h1>Voice and listening</h1><p class="lead">How Jarvis sounds, and when it answers.</p>${PANES.voice()}${PANES.listening()}`,
    Permissions: () => `<h1>Permissions</h1><p class="lead">Jarvis needs the microphone to hear you. Nothing is recorded or sent anywhere to listen.</p>${PANES.permissions()}`,
  };
  const HINTS = { Welcome: 'Everything here can be changed later in Settings.', Appearance: 'The preview on the right is live.', Brain: 'Claude Code is the best tested.', Permissions: 'You can allow it later too.' };

  function renderOnboarding() {
    const name = STEPS[step];
    $('ob-steps').innerHTML = STEPS.map((s, i) => {
      const done = visited.has(i) && i < step;
      return `<button type="button" data-step="${i}" class="${i === step ? 'on' : ''}${done ? ' done' : ''}" ${visited.has(i) ? '' : 'disabled'}><span class="n">${done ? '✓' : i + 1}</span>${esc(s)}</button>`;
    }).join('');
    const readyPage = name === 'Ready';
    $('onboarding').hidden = readyPage; $('ready').hidden = !readyPage;
    for (const id of ['welcome-orb', 'preview-orb']) orbOff(id);
    if (readyPage) { renderReady(); return; }
    orbOff('ready-orb');
    $('ob-body').innerHTML = `<div class="label" style="margin-bottom:12px">Step ${step + 1} of ${STEPS.length}${step ? ' · ' + esc(name) : ''}</div>` + STEP_BODY[name]();
    $('ob-hint').textContent = HINTS[name] || '';
    $('ob-back').hidden = step === 0;
    $('ob-next').textContent = step === 0 ? 'Let’s set it up →' : 'Continue →';
    if (name === 'Welcome') { orbOn('welcome-orb', 'idle'); const i = $('ob-name'); i.focus(); i.addEventListener('change', () => save({ userName: i.value.trim() })); }
    if (name === 'Appearance') { orbOn('preview-orb', 'idle'); previewState(previewSt); }
  }
  function renderReady() {
    $('ready-title').textContent = vals.userName ? `Ready, ${vals.userName}.` : 'Ready.';
    const look = LOOKS.find((l) => l.id === vals.liveLook), hud = HUDS.find((h) => h.id === vals.liveHud), v = VOICES.find((x) => x.id === vals.ttsEngine);
    $('ready-sum').innerHTML = [['Look', `${look ? look.label : ''} · ${accent().label}`], ['HUD', hud ? hud.label : ''], ['Brain', brainLabel()], ['Voice', v ? v.label : '']]
      .map(([k, x]) => `<div class="card"><div class="label">${k}</div><div style="font-weight:600;margin-top:2px">${esc(x)}</div></div>`).join('');
    orbOn('ready-orb', 'speaking');
    clearInterval(simTimer); simTimer = setInterval(() => { const o = orbs['ready-orb']; if (o) o.voice(0.2 + Math.random() * 0.5); }, 90);
  }
  function go(i) { step = Math.max(0, Math.min(STEPS.length - 1, i)); visited.add(step); clearInterval(simTimer); render(); }
  $('ob-steps').addEventListener('click', (e) => { const b = e.target.closest('button[data-step]'); if (b && !b.disabled) go(+b.dataset.step); });
  $('ob-next').addEventListener('click', () => { const i = $('ob-name'); if (i) save({ userName: i.value.trim() }); go(step + 1); });
  $('ob-back').addEventListener('click', () => go(step - 1));
  $('ready-back').addEventListener('click', () => go(step - 1));
  $('ready-go').addEventListener('click', () => { $('ready-go').disabled = true; $('ready-go').textContent = 'Starting…'; act('live:finish'); });
  $('ob-body').addEventListener('click', paneClick);

  // ---------- main window ----------
  let view = 'talk', setSection = 'voice';
  const SET_SECTIONS = [['voice', 'Voice'], ['listening', 'Listening'], ['brain', 'Brain'], ['appearance', 'Appearance'], ['permissions', 'Permissions'], ['system', 'System']];
  function showView(v) {
    view = v;
    document.querySelectorAll('.rail a[data-view]').forEach((a) => a.classList.toggle('on', a.dataset.view === v));
    for (const id of ['talk', 'sessions', 'history', 'settings']) $('v-' + id).hidden = id !== v;
    if (v === 'settings') renderSettings(); else orbOff('preview-orb');
  }
  document.querySelector('.rail').addEventListener('click', (e) => { const a = e.target.closest('a[data-view]'); if (!a) return; e.preventDefault(); showView(a.dataset.view); });
  $('brain-chip').addEventListener('click', () => { setSection = 'brain'; showView('settings'); });
  function renderSettings() {
    $('set-nav').innerHTML = SET_SECTIONS.map(([id, l]) => `<button type="button" data-sec="${id}" class="${id === setSection ? 'on' : ''}">${l}</button>`).join('');
    const title = SET_SECTIONS.find((s) => s[0] === setSection)[1];
    const lead = { voice: 'How Jarvis sounds.', listening: 'When Jarvis answers.', brain: 'Who does the work.', appearance: 'Design theme, accent colour and HUD style.', permissions: 'What Jarvis may use on this computer.', system: 'Versions and files.' }[setSection];
    orbOff('preview-orb');
    $('set-pane').innerHTML = `<h2>${title}</h2><p class="lead">${lead}</p>` + PANES[setSection]();
    if (setSection === 'appearance') { orbOn('preview-orb', 'idle'); previewState(previewSt); }
  }
  $('set-nav').addEventListener('click', (e) => { const b = e.target.closest('button[data-sec]'); if (b) { setSection = b.dataset.sec; renderSettings(); } });
  $('set-pane').addEventListener('click', paneClick);
  function rerenderPanes() {
    if (!vals.onboarded) {
      // Keep the preview orb: redraw only the controls around it.
      if (STEPS[step] === 'Appearance') { refreshAppearanceControls($('ob-body')); return; }
      renderOnboarding(); return;
    }
    if (view === 'settings') { if (setSection === 'appearance') refreshAppearanceControls($('set-pane')); else renderSettings(); }
    $('brain-name').textContent = brainLabel();
  }
  function refreshAppearanceControls(root) {
    const tmp = document.createElement('div'); tmp.innerHTML = PANES.appearance();
    const fresh = tmp.querySelector('.look-grid > div'), old = root.querySelector('.look-grid > div');
    if (fresh && old) old.replaceWith(fresh);
  }

  const STATUS = { booting: 'Starting…', idle: 'Say “Jarvis” to talk', listening: 'Listening…', thinking: 'Thinking…', speaking: 'Speaking…', muted: 'Microphone off', error: 'Something went wrong' };
  function setState(s) {
    jState = s || 'idle';
    const o = orbs.orb; if (o) o.setState(jState);
    $('status').innerHTML = esc(STATUS[jState] || '');
    const off = jState === 'muted';
    $('mic-btn').classList.toggle('off', off);
    $('mic-btn').setAttribute('aria-label', off ? 'Turn the microphone on' : 'Turn the microphone off');
  }
  $('mic-btn').addEventListener('click', () => act('mute'));
  $('ask').addEventListener('submit', (e) => {
    e.preventDefault();
    const i = $('ask-input'), t = i.value.trim(); if (!t) return;
    post({ type: 'text', text: t }); i.value = '';
    turns.push({ you: t, jarvis: '' }); renderConvo();
  });
  function renderConvo(partial) {
    const rows = [];
    for (const t of turns.slice(-4)) {
      if (t.you) rows.push(`<div class="row"><span class="who">YOU</span><span class="txt">${esc(t.you)}</span></div>`);
      if (t.jarvis) rows.push(`<div class="row j"><span class="who">JARVIS</span><span class="txt">${esc(t.jarvis)}</span></div>`);
    }
    if (partial) rows.push(`<div class="row"><span class="who">YOU</span><span class="txt partial">${esc(partial)}</span></div>`);
    const c = $('convo');
    c.innerHTML = rows.join('') || '<div class="empty">What you say and what Jarvis answers shows here.</div>';
    c.scrollTop = c.scrollHeight;
  }
  const unmd = (s) => String(s || '').replace(/\*\*|__|`/g, '').replace(/^#+\s*/gm, '');

  function renderSessions() {
    const working = sessions.filter((s) => s.status === 'working');
    const badge = $('n-sessions'); badge.hidden = !working.length; badge.textContent = working.length;
    $('run-label').textContent = working.length ? `Running now · ${working.length}` : 'Running now';
    const row = (s) => `<div class="run card"><span class="dot ${s.status === 'working' ? 'working' : 'idle'}"></span><div><div class="nm">${esc(s.name || 'session')}</div><div class="sub">${esc(s.status === 'working' ? (s.summary || s.task || 'Working') : 'Finished' + (s.ago ? ' · ' + s.ago : ''))}</div></div></div>`;
    const recent = [...working, ...sessions.filter((s) => s.status !== 'working')].slice(0, Math.max(3, working.length));
    $('running').innerHTML = recent.length ? recent.map(row).join('') : '<div class="empty-note">No sessions running.</div>';
    $('sess-list').innerHTML = sessions.length ? sessions.map((s) => `<div class="card run"><span class="dot ${s.status === 'working' ? 'working' : 'idle'}"></span><div><div class="nm">${esc(s.name || 'session')}</div><div class="sub">${esc([s.status, s.cwd, s.ago].filter(Boolean).join(' · '))}</div></div></div>`).join('') : '<div class="empty-note">No Claude Code sessions found on this computer.</div>';
    const o = orbs.orb; if (o) o.handoff(working.length > 0);
  }
  function renderApprovals() {
    $('needs-label').textContent = approvals.length ? `Needs you · ${approvals.length}` : 'Needs you';
    $('needs').innerHTML = approvals.length ? approvals.map((a, i) => `<div class="appr card"><div class="label" style="letter-spacing:.06em">${esc((a.agent || 'An agent') + (a.harness ? ' · ' + a.harness : ''))}</div><div class="t">${esc(a.title || 'Allow this?')}</div>${a.detail ? `<div class="d">${esc(a.detail)}</div>` : ''}<div class="acts"><button class="btn primary" type="button" data-i="${i}" data-allow="1">Allow</button><button class="btn soft" type="button" data-i="${i}" data-allow="0">Not now</button></div></div>`).join('') : '<div class="empty-note">Nothing waiting for you.</div>';
  }
  $('needs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]'); if (!b) return;
    const a = approvals[+b.dataset.i]; if (!a) return;
    act('reactor-approve', { id: a.id, job: a.job, allow: b.dataset.allow === '1' });
    approvals = approvals.filter((x) => x !== a); renderApprovals();
  });
  function renderHistory() {
    $('hist-list').innerHTML = history.length ? history.slice().reverse().map((h) => `<div class="card"><div class="faint" style="font-size:11.5px">${esc(h.t ? new Date(h.t).toLocaleString() : '')}</div><div style="margin-top:4px"><strong>You:</strong> ${esc(h.you)}</div><div style="margin-top:4px;font-family:var(--font-serif);color:var(--fg-doc)">${esc(unmd(h.jarvis))}</div></div>`).join('') : '<div class="empty-note">Nothing yet.</div>';
  }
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
    greet(); $('brain-name').textContent = brainLabel();
    renderSessions(); renderApprovals(); renderHistory(); renderConvo();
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
          Object.assign(vals, e.values || {}); claude = e.claude || {};
          if (first || wasOnboarded !== vals.onboarded) render(); else { applyTheme(); rerenderPanes(); }
          break;
        }
        case 'reactor': if (Array.isArray(e.harnesses)) { harnesses = e.harnesses; if (loaded) rerenderPanes(); } break;
        case 'live-perm': micPerm = e.mic || ''; rerenderPanes(); break;
        case 'state': setState(e.state); break;
        case 'transcript':
          if (e.final && e.text) { turns.push({ you: e.text, jarvis: '' }); renderConvo(); }
          else renderConvo(e.text || '');
          break;
        case 'reply': {
          if (!e.text) break;
          const t = turns[turns.length - 1];
          if (t && !t.jarvis) t.jarvis = unmd(e.text); else turns.push({ you: '', jarvis: unmd(e.text) });
          renderConvo();
          if (e.error) health(String(e.text).slice(0, 80), true);
          break;
        }
        case 'mic': if (orbs.orb) orbs.orb.mic(e.level); break;
        case 'voice': if (orbs.orb) orbs.orb.voice(e.level); break;
        case 'sessions': sessions = Array.isArray(e.data) ? e.data : []; renderSessions(); break;
        case 'approval':
          approvals = approvals.filter((a) => !(a.id === e.id && a.job === e.job));
          if (e.open) approvals.push(e);
          renderApprovals(); break;
        case 'history': history = Array.isArray(e.data) ? e.data : []; renderHistory(); break;
        case 'notice': if (e.text) health(e.text, true); break;
        case 'info': if (e.model) health('Mic, voice and brain ready'); break;
      }
    },
  };
  applyTheme();
  post({ type: 'ready' });
  act('live:get');
  act('live:mic-status');
})();
