/* Chrome's built-in Gemini Nano (the Prompt API), for Jarvis's frontline. The server's Nano brain
   (src/core/brain/nano-brain.js) sends each turn here; the reply streams back as deltas.
   window.Nano is also what onboarding uses: availability, and the download with its progress. */
(function () {
  'use strict';
  const listeners = window.__nanoListeners();
  const LM = () => window.LanguageModel || (window.ai && window.ai.languageModel) || null;
  const OPTS = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };

  /** 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'no-api' */
  async function availability() {
    const lm = LM();
    if (!lm) return 'no-api';
    try { return await (lm.availability ? lm.availability(OPTS) : lm.capabilities().then((c) => (c.available === 'readily' ? 'available' : c.available === 'after-download' ? 'downloadable' : 'unavailable'))); }
    catch { return 'unavailable'; }
  }
  /** Starts the download (must follow a click). onProgress(0..1). Resolves when the model is ready. */
  async function download(onProgress) {
    const lm = LM(); if (!lm) throw new Error('This Chrome has no built-in AI.');
    const s = await lm.create({ ...OPTS, monitor(m) { m.addEventListener('downloadprogress', (e) => onProgress && onProgress(e.total ? e.loaded / e.total : e.loaded)); } });
    s.destroy && s.destroy();
  }

  let session = null, sys = '', ctl = null;
  async function ensure(system) {
    if (session && sys === system) return session;
    if (session && session.destroy) session.destroy();
    sys = system;
    session = await LM().create({ ...OPTS, initialPrompts: [{ role: 'system', content: system }] });
    return session;
  }
  async function ask(m) {
    const reply = (op, text) => window.__nanoSend({ op, id: m.id, text });
    if (!LM()) return window.__nanoSend({ op: 'error', id: m.id, unavailable: true, text: 'This Chrome has no built-in AI. Pick another brain in Settings.' });
    const av = await availability();
    if (av !== 'available') return window.__nanoSend({ op: 'error', id: m.id, unavailable: true, text: av === 'unavailable' ? 'This computer can’t run Gemini Nano. Pick another brain in Settings.' : 'Gemini Nano isn’t downloaded yet. Finish the download in Settings, Brain.' });
    try {
      const s = await ensure(m.system);
      ctl = new AbortController();
      let prev = '';
      for await (const chunk of s.promptStreaming(m.prompt, { signal: ctl.signal })) {
        // Newer Chrome streams pieces; older streamed the whole text so far.
        const delta = chunk.startsWith(prev) && prev ? chunk.slice(prev.length) : chunk;
        prev = chunk.startsWith(prev) ? chunk : prev + chunk;
        if (delta) reply('delta', delta);
      }
      reply('done');
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      // A full context: start over with a fresh session and say so.
      if (/quota|context|too large/i.test(String(e && e.message))) { session = null; }
      reply('error', `Gemini Nano: ${e && e.message || e}`);
    }
  }
  listeners.push((m) => {
    if (m.op === 'ask') ask(m);
    else if (m.op === 'cancel') { if (ctl) ctl.abort(); }
    else if (m.op === 'reset') { if (session && session.destroy) session.destroy(); session = null; }
  });
  window.Nano = { availability, download };
})();
