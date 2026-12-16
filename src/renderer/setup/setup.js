// Setup / onboarding wizard. Reads detection results from the main process,
// checks Claude Code, lets the user choose models, ears and voice, saves to ~/.jarvis/config.json.
const $ = (id) => document.getElementById(id);
const FIRST = new URLSearchParams(location.search).get('first') === '1';
// After the first run the same screens are the Settings window: free navigation and a Save button.
const SECTION = new URLSearchParams(location.search).get('section') || '';
const STEPS = ['welcome', 'look', 'brain', 'ears', 'voice', 'access', 'extras', 'finish'];
const TEXT = ['userName', 'honorific', 'assistant', 'model', 'effort', 'agentModel', 'speechLocale', 'appleSpeech', 'kokoroVoice', 'elevenLabsVoiceId', 'elevenLabsModel', 'edgeVoice', 'nativeVoice', 'radioCountry'];
const NUM = ['commandSilenceSeconds', 'kokoroSpeed', 'telegramChatId'];
const BOOL = ['requireEndWord', 'telegramVoiceReplies'];
const SECRET = ['elevenLabsApiKey', 'telegramToken'];

let info = null;
let step = 0;
let furthest = 0;   // first run: steps up to here can be revisited by clicking
const choice = { sttEngine: 'apple', ttsEngine: 'kokoro', theme: 'jarvis', themeMode: 'dark' };

function status(el, text, cls) {
  if (!el) return;
  el.textContent = text;
  el.classList.remove('ok', 'warn', 'bad');
  if (cls) el.classList.add(cls);
}

function show(i) {
  step = Math.max(0, Math.min(STEPS.length - 1, i));
  furthest = Math.max(furthest, step);
  document.querySelectorAll('section').forEach((s) => s.classList.toggle('on', s.dataset.step === STEPS[step]));
  document.querySelectorAll('#steps li').forEach((li, n) => { li.classList.toggle('on', n === step); li.classList.toggle('done', FIRST && n < furthest && n !== step); li.classList.toggle('locked', FIRST && n > furthest); });
  document.querySelector('.scroll').scrollTop = 0;
  $('back').disabled = step === 0;
  $('next').textContent = !FIRST ? 'Save' : step === STEPS.length - 1 ? 'Start JARVIS' : 'Next';
  if (STEPS[step] === 'finish') renderSummary();
  if (STEPS[step] === 'access') refreshPerms();
  else if (STEPS[step] !== 'finish') status($('saved'), '');
  updateNext();
}

// ---------- permissions ----------

let perms = {};
let notified = false;
const PERM_TEXT = { allowed: ['✓ allowed', 'ok'], 'not-asked': ['not yet', 'warn'], denied: ['✗ not allowed', 'bad'], unknown: ['—', ''], absent: ['not installed', ''], 'no-helper': ['speech helper not built', 'bad'] };

function renderPerms() {
  document.querySelectorAll('#perms li').forEach((li) => {
    const k = li.dataset.perm;
    const st = k === 'notifications' ? (notified ? 'allowed' : 'not-asked') : perms[k] || 'unknown';
    const [label, cls] = k === 'notifications' && notified ? ['✓ test sent', 'ok'] : PERM_TEXT[st] || PERM_TEXT.unknown;
    status(li.querySelector('.chip'), label, cls);
    const btn = li.querySelector('button');
    btn.hidden = st === 'allowed' || st === 'absent' || st === 'no-helper';
    btn.textContent = st === 'denied' ? 'Open Settings' : k === 'notifications' ? 'Send a test' : 'Allow';
    li.classList.toggle('done', st === 'allowed');
  });
  const missing = ['mic', 'speech'].filter((k) => perms[k] && perms[k] !== 'allowed');
  const noHelper = missing.some((k) => perms[k] === 'no-helper');
  const why = noHelper
    ? 'JARVIS cannot ask for the microphone or speech recognition yet, because its speech helper is not built. To fix it, update to macOS 14 or later, run xcode-select --install, then run ./setup.sh and ./build.sh again.'
    : 'JARVIS cannot hear you until the microphone and speech recognition are allowed.';
  if (STEPS[step] === 'access') status($('saved'), missing.length ? why : '', missing.length ? 'bad' : '');
}

async function refreshPerms() {
  perms = (await window.setup.permissions('state')) || {};
  renderPerms();
}

/** The Brain step only lets you on once Claude Code works. */
function updateNext() {
  const why = STEPS[step] === 'brain' ? brainProblem() : null;
  $('next').disabled = !!why;
  status($('brain-msg'), why || '', why ? '' : 'ok');
}

/** Why Claude Code can't be used yet, or null when it's ready. */
function brainProblem() {
  const f = info.found;
  if (!f.claude.path) return 'JARVIS can\'t find Claude Code on this Mac. Install it, or see the note under Claude Code if it is installed.';
  if (!f.claude.loggedIn) return 'Claude Code needs you to sign in once: run claude in Terminal.';
  return null;
}

function select(group, attr, value) {
  choice[group] = value;
  document.querySelectorAll(`[data-${attr}]`).forEach((c) => c.classList.toggle('on', c.dataset[attr] === value));
  if (attr === 'stt') {
    document.querySelectorAll('[data-for-stt]').forEach((g) => g.classList.toggle('show', g.dataset.forStt === value));
  } else if (attr === 'tts') {
    document.querySelectorAll('[data-for-tts]').forEach((g) => g.classList.toggle('show', g.dataset.forTts === value));
  }
}

function pickTheme(theme, mode) {
  if (theme) choice.theme = theme;
  if (mode) choice.themeMode = mode;
  const r = window.jarvisTheme.apply(choice.theme, choice.themeMode);
  document.querySelectorAll('[data-theme-pick]').forEach((t) => {
    t.classList.toggle('on', t.dataset.themePick === choice.theme);
    const pv = t.querySelector('.pv');
    pv.dataset.theme = t.dataset.themePick;
    pv.dataset.mode = r.mode;
  });
  document.querySelectorAll('[data-mode-pick]').forEach((b) => b.classList.toggle('on', b.dataset.modePick === choice.themeMode));
}

function renderDetection() {
  const f = info.found;
  const cc = $('cc-status');
  if (!f.claude.path) { status(cc, '— not installed', ''); $('cc-help').innerHTML = 'JARVIS can\'t find Claude Code. To install it, run <code>npm install -g @anthropic-ai/claude-code</code> in Terminal, then <code>claude</code> once to sign in with your Claude plan or an Anthropic Console account, and reopen Setup. If it is already installed, run <code>which claude</code> in Terminal and add that folder to PATH in <code>~/.zprofile</code> (<code>~/.zshrc</code> isn\'t read by apps), then reopen JARVIS.'; }
  else if (!f.claude.loggedIn) { status(cc, '! not signed in', 'warn'); $('cc-help').innerHTML = 'Run <code>claude</code> in Terminal once and sign in with your Claude plan or an Anthropic Console account, then reopen Setup.'; }
  else { status(cc, `✓ ready · ${f.claude.version.replace(/\s*\(Claude Code\)/i, '')}`, 'ok'); $('cc-help').textContent = 'Runs without permission prompts and hands long tasks to background agents. It asks before anything that sends, posts, deletes or pays.'; }
  $('cc-fields').hidden = !(f.claude.path && f.claude.loggedIn);
  const i = info.installed;
  status($('kokoro-status'), i.kokoro ? '✓ installed' : '! run ./setup.sh', i.kokoro ? 'ok' : 'warn');
  $('kokoro-help').innerHTML = i.kokoro ? '' : 'Kokoro needs Python and a 330 MB model. Run <code>./setup.sh</code> in the JARVIS folder, or pick another voice.';
  status($('edge-status'), i.edge ? '✓ installed' : '! run ./setup.sh', i.edge ? 'ok' : 'warn');
  status($('hooks-status'), i.hooks ? '✓ installed' : '', 'ok');
  if (i.hooks) $('install-hooks').textContent = 'Reinstall hooks';
  $('iterm-note').textContent = i.iterm ? '' : 'Session control drives iTerm2. Install it from iterm2.com to use it.';
  const nv = $('nativeVoice');
  nv.innerHTML = '';
  for (const v of info.sayVoices.length ? info.sayVoices : ['Daniel', 'Samantha']) nv.add(new Option(v, v));
}

function load() {
  const c = info.cfg;
  for (const k of [...TEXT, ...NUM]) if ($(k) && c[k] !== undefined && c[k] !== null) $(k).value = c[k] || (k === 'telegramChatId' ? '' : c[k]);
  for (const k of BOOL) $(k).checked = !!c[k];
  for (const k of SECRET) {
    const stored = c[`has_${k}`] ? '✓ stored — leave empty to keep' : '';
    $(`${k}-stored`).textContent = stored;
    if (k === 'elevenLabsApiKey') $('elevenLabsApiKey-stored2').textContent = stored;
  }
  // Saved "Daniel" matches "Daniel (English (UK))"; otherwise prefer a British voice.
  const nv = $('nativeVoice');
  const opts = [...nv.options].map((o) => o.value);
  nv.value = opts.find((v) => v === c.nativeVoice) || opts.find((v) => v.startsWith(c.nativeVoice || 'Daniel')) || opts.find((v) => /UK/.test(v)) || opts[0] || '';
  select('sttEngine', 'stt', c.sttEngine === 'elevenlabs' ? 'elevenlabs' : 'apple');
  select('ttsEngine', 'tts', c.ttsEngine || 'kokoro');
  pickTheme(c.theme || 'jarvis', c.themeMode || 'dark');
}

function gather() {
  const p = { ...choice };
  for (const k of TEXT) if ($(k)) p[k] = $(k).value.trim();
  for (const k of NUM) { const v = parseFloat($(k).value); p[k] = isNaN(v) ? (k === 'telegramChatId' ? 0 : undefined) : v; if (p[k] === undefined) delete p[k]; }
  for (const k of BOOL) p[k] = $(k).checked;
  p.elevenLabsApiKey = ($('elevenLabsApiKey').value || $('elevenLabsApiKey2').value).trim();
  p.telegramToken = $('telegramToken').value.trim();
  if (!p.honorific) p.honorific = 'sir';
  return p;
}

function renderSummary() {
  const p = gather();
  const rows = [
    ['Name', p.userName ? `${p.userName} (“${p.honorific}”)` : `“${p.honorific}”`],
    ['Look', `${choice.theme[0].toUpperCase() + choice.theme.slice(1)} · ${choice.themeMode === 'system' ? 'match macOS' : choice.themeMode}`],
    ['Brain', `Claude Code · ${p.model}`],
    ['Worker', `background agents · ${p.agentModel}`],
    ['Listening', p.sttEngine === 'elevenlabs' ? 'ElevenLabs Scribe (awake), on-device (asleep)' : 'On-device (Apple)'],
    ['Voice', { kokoro: `Kokoro · ${p.kokoroVoice}`, elevenlabs: 'ElevenLabs', edge: `Edge · ${p.edgeVoice}`, native: `macOS · ${p.nativeVoice}` }[p.ttsEngine]],
    ['Telegram', p.telegramToken || info.cfg.has_telegramToken ? 'configured' : 'off'],
  ];
  $('summary').innerHTML = rows.map(([a, b]) => `<li><span>${a}</span><b></b></li>`).join('');
  [...$('summary').querySelectorAll('b')].forEach((el, i) => { el.textContent = rows[i][1]; });
}

/** Problems that would stop the chosen setup from working. */
function problem() {
  const p = gather();
  const why = brainProblem();
  if (why) return why;
  const needs11 = p.sttEngine === 'elevenlabs' || p.ttsEngine === 'elevenlabs';
  if (needs11 && !p.elevenLabsApiKey && !info.cfg.has_elevenLabsApiKey) return 'Enter an ElevenLabs API key.';
  return null;
}

/** Save, and treat any secret just typed as stored from now on. */
/** Another assistant: keep the name typed so far, then show that assistant's own model and voice settings. */
async function pickAssistant() {
  await window.setup.save({ userName: $('userName').value.trim(), honorific: $('honorific').value || 'sir', assistant: $('assistant').value });
  info = await window.setup.get();
  load();
}

async function saveAndRemember() {
  const p = gather();
  await window.setup.save(p);
  for (const k of SECRET) if (p[k]) info.cfg[`has_${k}`] = true;
}

/** Settings window: save, apply what can change live, and offer a restart for the rest. */
async function saveSettings() {
  const err = problem();
  if (err && (STEPS[step] === 'brain' || STEPS[step] === 'finish')) { status($('saved'), err, 'bad'); return; }
  await saveAndRemember();
  const r = await window.setup.apply();
  $('restart').hidden = !r.restart;
  status($('saved'), r.restart ? 'Saved. Restart JARVIS to use the new settings.' : 'Saved and applied.', 'ok');
}

async function next() {
  if (!FIRST) return saveSettings();
  if (STEPS[step] === 'finish') {
    const err = problem();
    if (err) { status($('saved'), err, 'bad'); return; }
    await saveAndRemember();
    status($('saved'), FIRST ? 'Starting…' : 'Saved. Restarting…', 'ok');
    await window.setup.finish();
    return;
  }
  await saveAndRemember();
  show(step + 1);
}

async function test(kind) {
  const map = {
    elevenlabs: ['elevenLabsApiKey', 'el-status'], elevenlabs2: ['elevenLabsApiKey2', 'el2-status'], telegram: ['telegramToken', 'tg-status'],
  };
  const [field, statusId] = map[kind];
  const out = $(statusId);
  status(out, 'testing…');
  const r = await window.setup.test(kind === 'elevenlabs2' ? 'elevenlabs' : kind, $(field).value.trim());
  if (!r.ok) { status(out, `✗ ${r.msg || 'failed'}`, 'bad'); updateNext(); return; }
  if (kind === 'telegram') status(out, `✓ ${r.msg}`, 'ok');
  else {
    status(out, `✓ ${r.voices.length} voices`, 'ok');
    const sel = $('elevenLabsVoiceId');
    const keep = sel.value;
    sel.innerHTML = '';
    for (const v of r.voices) sel.add(new Option(v.name, v.id));
    sel.value = r.voices.some((v) => v.id === keep) ? keep : (r.voices[0] || {}).id;
  }
  updateNext();
}

function bind() {
  $('assistant').addEventListener('change', pickAssistant);
  document.querySelectorAll('[data-stt]').forEach((c) => c.addEventListener('click', () => select('sttEngine', 'stt', c.dataset.stt)));
  document.querySelectorAll('[data-tts]').forEach((c) => c.addEventListener('click', () => { select('ttsEngine', 'tts', c.dataset.tts); status($('voice-result'), ''); }));
  document.querySelectorAll('[data-test]').forEach((b) => b.addEventListener('click', () => test(b.dataset.test)));
  document.querySelectorAll('[data-theme-pick]').forEach((t) => t.addEventListener('click', () => { pickTheme(t.dataset.themePick); window.setup.save({ theme: choice.theme }); }));
  document.querySelectorAll('[data-mode-pick]').forEach((b) => b.addEventListener('click', () => { pickTheme(null, b.dataset.modePick); window.setup.save({ themeMode: choice.themeMode }); }));
  // Picked in the HUD while this window is open.
  window.setup.onTheme((t) => pickTheme(t.theme, t.mode));
  window.jarvisTheme.onChange(() => document.querySelectorAll('.pv').forEach((pv) => { pv.dataset.mode = window.jarvisTheme.current().mode; }));
  document.querySelectorAll('#steps li').forEach((li, i) => li.addEventListener('click', async () => { if (!FIRST || i <= furthest) { await saveAndRemember(); show(i); } }));
  document.querySelectorAll('a[data-href]').forEach((a) => a.addEventListener('click', () => window.setup.open(a.dataset.href)));
  // One ElevenLabs key, two fields.
  $('elevenLabsApiKey').addEventListener('input', () => { $('elevenLabsApiKey2').value = $('elevenLabsApiKey').value; });
  $('elevenLabsApiKey2').addEventListener('input', () => { $('elevenLabsApiKey').value = $('elevenLabsApiKey2').value; });
  document.querySelectorAll('#perms li').forEach((li) => li.querySelector('button').addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true; b.textContent = 'Asking…';
    if (li.dataset.perm === 'notifications') notified = true;
    perms = (await window.setup.permissions('ask', li.dataset.perm)) || perms;
    b.disabled = false;
    renderPerms();
  }));
  // Back from System Settings: show what changed.
  window.addEventListener('focus', () => { if (STEPS[step] === 'access') refreshPerms(); });
  $('back').addEventListener('click', () => show(step - 1));
  $('restart').addEventListener('click', async () => { status($('saved'), 'Restarting…', 'ok'); await window.setup.finish(); });
  window.setup.onGoto((s) => { const i = STEPS.indexOf(s); if (i >= 0) show(i); });
  $('next').addEventListener('click', next);
  $('test-voice').addEventListener('click', async () => {
    status($('voice-result'), 'speaking…');
    const engine = await window.setup.testVoice(gather());
    status($('voice-result'), engine === choice.ttsEngine ? `✓ ${engine}` : `fell back to ${engine}`, engine === choice.ttsEngine ? 'ok' : 'warn');
  });
  $('install-hooks').addEventListener('click', async () => {
    status($('hooks-status'), 'installing…');
    const r = await window.setup.installHooks();
    status($('hooks-status'), r.ok ? '✓ installed' : `✗ ${r.msg}`, r.ok ? 'ok' : 'bad');
  });
}

(async () => {
  info = await window.setup.get();
  renderDetection();
  load();
  bind();
  if (!FIRST) {
    document.body.classList.add('settings');
    $('logo-sub').textContent = 'SETTINGS';
    document.querySelector('#steps li[data-step="finish"] b').textContent = 'Summary';
    document.querySelector('#steps li[data-step="welcome"] b').textContent = 'You';
  }
  show(Math.max(0, STEPS.indexOf(SECTION)));
})();
