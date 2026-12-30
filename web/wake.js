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

  const W = { log() {}, onWake() {}, onCommand() {}, onState() {}, onBargeIn() {}, onEnd() {}, onInterim() {}, onDictated() {}, onFinalLag() {}, onVoiceStart() {}, onVoiceSustained() {}, onVoiceEnd() {}, speaking: () => false, saying: '' };
  // Barge-in at the audio level, while Jarvis talks: a voice louder than Jarvis's own echo in the mic
  // (its floor is learnt while it talks) starts it; 350 ms of it is "sustained"; 250 ms of quiet ends it.
  const VAD = { on: false, since: 0, last: 0, floor: 0.03, sustained: false, talkStart: 0, MIN: 0.11, HANG: 250, SUSTAIN: 350, LEARN: 450 };
  function vadStep(lvl) {
    const now = performance.now();
    if (!W.speaking()) { if (VAD.on) { VAD.on = false; W.onVoiceEnd(now - VAD.since, VAD.sustained); } VAD.floor = 0.03; VAD.talkStart = 0; return; }
    // The first moments of each reply only learn how loud Jarvis's own voice is in the mic.
    if (!VAD.talkStart) VAD.talkStart = now;
    if (now - VAD.talkStart < VAD.LEARN) { VAD.floor = Math.max(VAD.floor * 0.8 + Math.min(lvl, 0.4) * 0.2, 0.03); return; }
    const thr = Math.max(VAD.MIN, VAD.floor * 2.4 + 0.035);
    if (lvl > thr) {
      VAD.last = now;
      if (!VAD.on) { VAD.on = true; VAD.since = now; VAD.sustained = false; W.onVoiceStart(lvl, thr); }
      else if (!VAD.sustained && now - VAD.since >= VAD.SUSTAIN) { VAD.sustained = true; W.onVoiceSustained(now - VAD.since); }
    } else {
      if (!VAD.on) VAD.floor = VAD.floor * 0.95 + Math.min(lvl, 0.4) * 0.05;   // Jarvis's own voice in the mic
      else if (now - VAD.last > VAD.HANG) { VAD.on = false; W.onVoiceEnd(VAD.last - VAD.since, VAD.sustained); }
    }
  }
  let cfg = { wake: false, live: false, lang: '', gain: 1 };
  let dictating = false;   // the Mic button: one message, then back to what it was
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
  function isEcho(t) { const n = norm(t); return !!(W.saying && n && norm(W.saying).includes(n) && !WAKE.test(t)); }
  const emit = (extra = {}) => W.onState({ state, error, heard: lastHeard, live: cfg.live, dictating, ...extra });
  const set = (s, err = '') => { state = s; error = err; emit(); };

  /** The mic, once: kept open while listening is on. */
  async function openMic() {
    if (stream && stream.active) return true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) {
      set('error', e.name === 'NotAllowedError' ? 'The mic is blocked for Jarvis. Allow it in Settings › Permissions.' : e.name === 'NotFoundError' ? 'No microphone found.' : `The mic didn’t open (${e.name}).`);
      return false;
    }
    ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    gainNode = ctx.createGain(); gainNode.gain.value = cfg.gain || 1;
    analyser = ctx.createAnalyser(); analyser.fftSize = 512;
    dest = ctx.createMediaStreamDestination();
    src.connect(gainNode); gainNode.connect(analyser); gainNode.connect(dest);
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
    if (!running || rec) return;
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
        if (W.speaking() && !bargedIn && (WAKE.test(alts[0]) || alts[0].replace(/[^\p{L}\p{N}]/gu, '').length >= 2)) { bargedIn = true; W.onBargeIn('words'); }
        const key = `${gen}:${i}`;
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
        const rest = hit.slice(hit.search(WAKE)).replace(WAKE, '').trim();
        if (rest && !/^(please|sir|yaar|ji)$/i.test(rest)) { command(rest); return true; }
        W.log(`name only ("${said}"): waiting for the request`);
        W.onWake(); awaitUntil = Date.now() + 8000; set('awake'); return false;
      }
      if (talking) { command(said); return true; }
      W.log(`not taken (not in a conversation): "${said.slice(0, 60)}"`);
      return false;
    }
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
    rec.onend = () => { rec = null; if (!running) return; setTimeout(startRec, hadError ? Math.min(5000, 250 * 2 ** restarts++) : 0); hadError = false; };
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
    const need = cfg.wake || cfg.live || dictating;
    if (!need) { if (running) stop(); return; }
    if (!running) { start(); return; }
    if (state !== 'awake' && state !== 'error' && state !== 'starting') set(cfg.live ? 'live' : dictating ? 'dictating' : 'listening');
  }
  W.configure = (c) => {
    const was = { ...cfg };
    cfg = { ...cfg, ...c };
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
