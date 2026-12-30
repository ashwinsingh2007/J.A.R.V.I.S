/* The wake word and what follows it, in the window (Listening: Built-in). Chrome's own speech
   recognition runs continuously on one mic stream that stays open: echo cancellation, noise
   suppression and auto gain on, plus an optional boost (a Web Audio gain) for speaking from across the
   room. Where Chrome can take a track (recognition.start(track)) it hears the boosted stream; else it
   opens the mic itself and the boost only moves the meter.

   "Jarvis", "hey Jarvis", "Jarvis wake up" and what speech recognition makes of the name (jervis,
   jarvish, travis, जार्विस…) wake it. Words after the name in the same breath are the request; with
   none, the next thing said within 8 seconds is. live.js sends the request to the brain.

   window.Wake: configure({ on, lang, gain }), onWake(), onCommand(text), onState({ state, level, error }). */
(function () {
  'use strict';
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const NAME = '(?:jarvis|jarvi[sz]h?|jarwis|jervis|jarves|jarvice|jarbis|jaarvis|javis|charvis|travis|garvis|jarvees|जार्विस|जारविस|जार्वीस)';
  const WAKE = new RegExp(`(?:^|\\b|\\s)(?:(?:hey|hi|hello|ok|okay|oye|arre)\\s+)?${NAME}(?:\\s*,)?(?:\\s+(?:wake\\s*up|uth\\s*jao|are\\s+you\\s+there|you\\s+there))?[\\s,.!?]*`, 'i');

  const W = { log() {}, onPreview() {}, onUtterance() {}, onWake() {}, onCommand() {}, onState() {}, onBargeIn() {}, onEnd() {}, onInterim() {}, onDictated() {}, onFinalLag() {}, onVoiceStart() {}, onVoiceSustained() {}, onVoiceEnd() {}, speaking: () => false, saying: '' };
  // Barge-in at the audio level, while Jarvis talks: a voice louder than Jarvis's own echo in the mic
  // (its floor is learnt while it talks) starts it; 350 ms of it is "sustained"; 250 ms of quiet ends it.
  const VAD = { on: false, since: 0, last: 0, floor: 0.03, sustained: false, talkStart: 0, MIN: 0.11, HANG: 250, SUSTAIN: 350, LEARN: 450 };
  function vadStep(lvl) {
    const now = performance.now();
    if (!W.speaking()) { if (VAD.on) { VAD.on = false; W.onVoiceEnd(now - VAD.since, VAD.sustained); } VAD.floor = 0.03; VAD.talkStart = 0; return; }
    // The first moments of each reply only learn how loud Jarvis's own voice is in the mic.
    if (!VAD.talkStart) VAD.talkStart = now;
    if (now - VAD.talkStart < VAD.LEARN) { VAD.floor = Math.max(VAD.floor * 0.8 + Math.min(lvl, 0.4) * 0.2, 0.03); return; }
    const thr = Math.max(VAD.MIN * sensK(), VAD.floor * 2.4 + 0.035);
    if (lvl > thr) {
      VAD.last = now;
      if (!VAD.on) { VAD.on = true; VAD.since = now; VAD.sustained = false; W.onVoiceStart(lvl, thr); }
      else if (!VAD.sustained && now - VAD.since >= VAD.SUSTAIN) { VAD.sustained = true; W.onVoiceSustained(now - VAD.since); }
    } else {
      if (!VAD.on) VAD.floor = VAD.floor * 0.95 + Math.min(lvl, 0.4) * 0.05;   // Jarvis's own voice in the mic
      else if (now - VAD.last > VAD.HANG) { VAD.on = false; W.onVoiceEnd(VAD.last - VAD.since, VAD.sustained); }
    }
  }
  let cfg = { wake: false, live: false, lang: '', gain: 1, ext: false, sens: 'high', ns: true };
  // Far-field: lower voice thresholds at High and Max (with the gain boost and compressor in openMic).
  const sensK = () => ({ normal: 1, high: 0.75, max: 0.55 }[cfg.sens] || 0.75);
  // A cloud speech-to-text (Groq, Deepgram…): Mic and Live record each utterance here (voice detection plus
  // 0.4 s from before it began) and live.js has it transcribed; the wake word stays on Chrome's recognition.
  const extOn = () => !!cfg.ext && (cfg.live || dictating);
  // preview: words shown live while another engine (LiveKit) does the real listening; nothing is sent from here.
  const useSR = () => cfg.preview || (!extOn() && (cfg.wake || cfg.live || dictating));
  let dictating = false;   // the Mic button: one message, then back to what it was
  let micNs = true;
  let stream = null, ctx = null, gainNode = null, analyser = null, dest = null, rec = null, running = false;
  let state = 'off', error = '', awaitUntil = 0, restarts = 0, levelTimer = null, lastHeard = '', hadError = false, bargedIn = false;
  // Conversation: after a request Jarvis keeps listening without the name, while it answers and for
  // CONVERSE_MS after; silence or "that's all" / "stop" ends it.
  const CONVERSE_MS = 18000;
  const STOP = /^(?:that'?s (?:all|it)|that is all|stop(?: it)?|bas(?: karo)?|ok(?:ay)? thanks?|thanks?(?: you)?|never ?mind|go to sleep|sleep|chup|ruko|bye)[.!]?$/i;
  let convUntil = 0;
  // Fast end of turn: Chrome's final result comes 1-2 s after the person stops. When the words in progress
  // haven't changed for ENDPOINT_MS, they are taken as said; Chrome's final for them is then skipped,
  // unless the person went on (then the longer request goes as a new one).
  const ENDPOINT_MS = 700;
  let recGen = 0, pending = null, endTimer = 0;
  const committed = new Map();   // "gen:index" -> { words, acted }
  W.lastTurn = null;             // { speechEnd, committed, early }: for the latency log
  const inConversation = () => convUntil > Date.now();
  function command(text) { awaitUntil = 0; convUntil = Infinity; set('awake'); W.onCommand(text); }
  function endConversation() { convUntil = 0; awaitUntil = 0; if (state === 'awake') set(cfg.live ? 'live' : 'listening'); }
  setInterval(() => { if (!cfg.live && state === 'awake' && !inConversation() && awaitUntil < Date.now()) { convUntil = 0; awaitUntil = 0; set('listening'); W.onEnd(); } }, 500);

  // What Jarvis is saying right now (live.js sets it): words heard that are only that are its own voice.
  const norm = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
  function isEcho(t) {
    const n = norm(t); if (!W.saying || !n || WAKE.test(t)) return false;
    const say = norm(W.saying); if (say.includes(n)) return true;
    // Most of the words are Jarvis's own (recognition rarely hears its voice word for word).
    const ws = n.split(' ').filter(Boolean), own = new Set(say.split(' '));
    return ws.length > 0 && ws.filter((w) => own.has(w)).length / ws.length >= 0.6;
  }
  const emit = (extra = {}) => W.onState({ state, error, heard: lastHeard, live: cfg.live, dictating, ...extra });
  const set = (s, err = '') => { state = s; error = err; emit(); };

  // ---------- utterances for a cloud speech-to-text ----------
  const U = { pre: [], cur: null, loud: 0, quiet: 0, voiced: 0, floor: 0.02 };
  function uttStep(block, rate) {
    if (!extOn() || W.speaking()) { U.cur = null; U.pre = []; U.loud = 0; return; }
    const copy = new Float32Array(block);
    let sum = 0; for (let i = 0; i < copy.length; i++) sum += copy[i] * copy[i];
    const lvl = Math.min(1, Math.sqrt(sum / copy.length) * 4), blockMs = (copy.length / rate) * 1000;
    const thr = Math.max(0.07 * sensK(), U.floor * 3);
    if (!U.cur) {
      U.pre.push(copy); while (U.pre.length * blockMs > 450) U.pre.shift();
      if (lvl > thr) { if (++U.loud * blockMs >= 160) { U.cur = [...U.pre]; U.quiet = 0; U.voiced = U.loud * blockMs; set('awake'); emit({ capturing: true }); } }
      else { U.loud = 0; U.floor = U.floor * 0.95 + lvl * 0.05; }
      return;
    }
    U.cur.push(copy);
    U.quiet = lvl < thr * 0.7 ? U.quiet + blockMs : 0;
    if (lvl >= thr * 0.7) U.voiced += blockMs;
    const len = U.cur.length * blockMs;
    if (U.quiet >= (dictating ? 1000 : 600) || len > 30000) {
      const parts = U.cur; U.cur = null; U.pre = []; U.loud = 0;
      if (U.voiced < 300) return;   // too short to be words (a knock, a cough): not sent
      W.lastTurn = { speechEnd: Date.now() - U.quiet, committed: Date.now(), early: false };
      W.onUtterance(wav16k(parts, rate));
    }
  }
  /** Samples -> 16 kHz mono 16-bit WAV, base64. */
  function wav16k(parts, rate) {
    const total = parts.reduce((a, p) => a + p.length, 0), step = rate / 16000, n = Math.floor(total / step);
    const all = new Float32Array(total); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const str = (at, s) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const x = Math.max(-1, Math.min(1, all[Math.floor(i * step)])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
    let bin = ''; const bytes = new Uint8Array(buf); for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  /** What was said, taken: a request, a stop, the name alone, or a dictation. True when it was acted on. */
  function finish(alts, early, speechEnd) {
    bargedIn = false;
    const said = alts[0];
    const talking = cfg.live || dictating || inConversation() || awaitUntil > Date.now();
    W.lastTurn = { speechEnd, committed: Date.now(), early };
    if (dictating) { dictating = false; W.onDictated(said); apply(); return true; }
    if (talking && STOP.test(said.replace(WAKE, '').trim())) { if (cfg.live) { W.onBargeIn(); return true; } endConversation(); W.onEnd(); return true; }
    const hit = alts.find((t) => WAKE.test(t));
    if (hit) {
      // The request around the name: after it ("Jarvis, open calai"), before it ("are you slow, Jarvis?"), or both.
      const at = hit.search(WAKE), before = hit.slice(0, at).replace(/[\s,.!?]+$/, '').trim();
      const rest = [before, hit.slice(at).replace(WAKE, '').trim()].filter(Boolean).join(' ').trim();
      if (rest && !/^(please|sir|yaar|ji)$/i.test(rest)) { command(rest); return true; }
      W.log(`name only ("${said}"): waiting for the request`);
      W.onWake(); awaitUntil = Date.now() + 8000; set('awake'); return false;
    }
    if (talking) { command(said); return true; }
    W.log(`not taken (not in a conversation): "${said.slice(0, 60)}"`);
    return false;
  }
  /** A transcript from the cloud speech-to-text: taken like Chrome's final words. */
  W.external = (text) => { const t = String(text || '').trim(); if (!t || t === '(heard nothing)' || !t.replace(/[^\p{L}\p{N}]/gu, '')) { if (state === 'awake' && !inConversation()) set(cfg.live ? 'live' : 'listening'); return; } lastHeard = t; finish([t], false, Date.now() - 1); emit(); };

  /** The mic, once: kept open while listening is on. */
  async function openMic() {
    if (stream && stream.active) return true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: cfg.ns !== false, autoGainControl: true, channelCount: 1 } });
      micNs = cfg.ns !== false;
    } catch (e) {
      set('error', e.name === 'NotAllowedError' ? 'The mic is blocked for Jarvis. Allow it in Settings › Permissions.' : e.name === 'NotFoundError' ? 'No microphone found.' : `The mic didn’t open (${e.name}).`);
      return false;
    }
    ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    gainNode = ctx.createGain(); gainNode.gain.value = cfg.gain || 1;
    analyser = ctx.createAnalyser(); analyser.fftSize = 512;
    dest = ctx.createMediaStreamDestination();
    // Gain boost, then a compressor so a near or loud voice doesn't clip; everything reads after it.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -24; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.25;
    src.connect(gainNode); gainNode.connect(comp); comp.connect(analyser); comp.connect(dest);
    const tap = comp;
    // Utterance capture for a cloud speech-to-text (silent output; it only reads the samples).
    try {
      const proc = ctx.createScriptProcessor(4096, 1, 1), mute = ctx.createGain(); mute.gain.value = 0;
      tap.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
      proc.onaudioprocess = (e) => uttStep(e.inputBuffer.getChannelData(0), ctx.sampleRate);
    } catch (e) { console.warn('[wake] no utterance capture:', e.message); }
    const buf = new Uint8Array(analyser.fftSize);
    let ticks = 0;
    clearInterval(levelTimer);
    levelTimer = setInterval(() => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0; for (const v of buf) { const x = (v - 128) / 128; sum += x * x; }
      const lvl = Math.min(1, Math.sqrt(sum / buf.length) * 4);
      vadStep(lvl);
      if (++ticks % 2 === 0) emit({ level: lvl });
    }, 40);
    return true;
  }
  function closeMic() {
    clearInterval(levelTimer); levelTimer = null;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (ctx) ctx.close().catch(() => {});
    stream = ctx = gainNode = analyser = dest = null;
  }

  function startRec() {
    if (!running || rec || !useSR()) return;
    rec = new SR();
    const gen = ++recGen; committed.clear(); pending = null; clearTimeout(endTimer);
    rec.lang = cfg.lang || navigator.language || 'en-GB';
    rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 3;
    rec.onstart = () => { console.info('[wake] listening in', rec.lang); W.log(`recognition started (${rec.lang})`); restarts = 0; if (state !== 'awake') set(cfg.live ? 'live' : dictating ? 'dictating' : 'listening'); };
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const alts = [...r].map((a) => a.transcript.trim()).filter(Boolean);
        if (!alts.length || isEcho(alts[0])) continue;   // its own voice, heard back
        lastHeard = alts[0];
        const talking = cfg.live || dictating || inConversation() || awaitUntil > Date.now();
        // Barge-in: the person speaks while Jarvis talks (two words, or the name) -> Jarvis stops at once.
        // Words while Jarvis talks stop it, unless they are its own voice heard back (echo).
        if (W.speaking() && !bargedIn && (WAKE.test(alts[0]) || (alts[0].trim().split(/\s+/).length >= 2 && !isEcho(alts[0])))) { bargedIn = true; W.onBargeIn('words'); }
        const key = `${gen}:${i}`;
        if (cfg.preview) { W.onPreview(alts[0], r.isFinal); continue; }   // shown only
        if (!r.isFinal) {
          if (dictating) W.onInterim(alts[0]);
          if (!talking && alts.some((t) => WAKE.test(t))) { awaitUntil = Date.now() + 8000; set('awake'); W.onWake(); }
          // Words that would be acted on: wait ENDPOINT_MS for more, then take them.
          if (!committed.has(key) && (talking || alts.some((t) => WAKE.test(t)))) {
            if (!pending || pending.key !== key || pending.text !== alts[0]) pending = { key, alts, text: alts[0], at: Date.now() };
            clearTimeout(endTimer);
            // The name alone ("Jarvis…"): people pause after it, so wait longer before taking it.
            const nameOnly = WAKE.test(alts[0]) && !alts[0].replace(WAKE, '').trim();
            endTimer = setTimeout(() => { const p = pending; pending = null; if (p && !committed.has(p.key) && running) { committed.set(p.key, { words: p.text.split(/\s+/).length, at: p.at, acted: finish(p.alts, true, p.at) }); } }, nameOnly ? 1600 : ENDPOINT_MS);
          }
          emit(); continue;
        }
        if (pending && pending.key === key) { clearTimeout(endTimer); pending = null; }
        const early = committed.get(key);
        if (early && early.at && !early.lagged) { early.lagged = true; W.onFinalLag(Date.now() - early.at); }
        if (early) {
          // Already taken: only a longer request (the person went on) goes again.
          const more = alts[0].split(/\s+/).length - early.words;
          if (!(early.acted ? more >= 3 : more >= 1)) { bargedIn = false; continue; }
        }
        committed.set(key, { words: alts[0].split(/\s+/).length, acted: true });
        finish(alts, false, Date.now());
      }
    };
    rec.onerror = (e) => {
      console.warn('[wake] recognition error:', e.error, e.message || '');
      if (e.error !== 'no-speech' && e.error !== 'aborted') W.log(`recognition error: ${e.error}`);
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      hadError = true;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { running = false; set('error', 'The mic is blocked for Jarvis. Allow it in Settings › Permissions.'); return; }
      if (e.error === 'network') set('error', 'Chrome’s speech service can’t be reached (offline?). Retrying…');
      else if (e.error === 'language-not-supported') { running = false; set('error', `Chrome can’t listen in ${rec.lang}. Pick another language in Settings › Listening.`); }
    };
    // Chrome ends a session after a while or a silence: start again (with a short back-off after errors).
    // No deaf gap: straight back after a normal end; a short back-off only after errors.
    rec.onend = () => { rec = null; if (!running || !useSR()) return; setTimeout(startRec, hadError ? Math.min(5000, 250 * 2 ** restarts++) : 0); hadError = false; };
    try {
      const track = dest && dest.stream.getAudioTracks()[0];
      try { if (track) rec.start(track); else rec.start(); } catch { rec.start(); }
    } catch (e) { rec = null; setTimeout(startRec, 1000); }
  }

  async function start() {
    if (running) return;
    if (!SR) { set('error', 'This browser has no built-in speech recognition. Use Chrome.'); return; }
    running = true; set('starting');
    if (!(await openMic())) { running = false; return; }
    if (!running) return;
    startRec();
    // A silent failure is never "Starting…" for ever.
    setTimeout(() => { if (running && state === 'starting') set('error', 'Listening didn’t start. Check the mic in Settings › Permissions, then turn listening off and on.'); }, 8000);
  }
  function stop() {
    running = false; awaitUntil = 0;
    if (rec) { try { rec.abort(); } catch {} rec = null; }
    closeMic(); set('off');
  }

  /** Runs while something needs it: the wake word, Live, or a Mic dictation. */
  function apply() {
    if (gainNode) gainNode.gain.value = cfg.gain || 1;
    const need = cfg.wake || cfg.live || dictating || cfg.preview;
    if (!need) { if (running) stop(); return; }
    if (!running) { start(); return; }
    if (!useSR() && rec) { try { rec.stop(); } catch {} }
    else if (useSR() && !rec) startRec();
    if (state !== 'awake' && state !== 'error' && state !== 'starting') set(cfg.live ? 'live' : dictating ? 'dictating' : 'listening');
  }
  W.configure = (c) => {
    const was = { ...cfg };
    cfg = { ...cfg, ...c };
    // Noise suppression changed: the mic opens again with it (recognition restarts on its own).
    if (stream && micNs !== (cfg.ns !== false)) { closeMic(); openMic().then(() => { if (rec) { try { rec.stop(); } catch {} } }); }
    if (!cfg.live && was.live) endConversation();
    if (running && was.lang !== cfg.lang && rec) { try { rec.stop(); } catch {} }   // onend starts it again in the new language
    apply();
  };
  /** The Mic button: listen for one message (on), or stop listening (off). */
  W.dictate = (on) => { dictating = !!on; apply(); emit(); };
  W.dictating = () => dictating;
  W.state = () => ({ state, error });
  /** Jarvis answered: keep listening for a follow-up, without the name, for a while. */
  W.converse = (ms = CONVERSE_MS) => { if (running && convUntil) { convUntil = Date.now() + ms; set('awake'); } };
  W.hold = () => { if (running && convUntil) convUntil = Infinity; };
  W.end = endConversation;
  W.WAKE = WAKE;
  window.Wake = W;
})();
