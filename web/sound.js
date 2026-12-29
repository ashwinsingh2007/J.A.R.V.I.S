/* Sounds the server asks for: a voice clip (the classic voice's speech) with a level meter, and the
   wake chime. The LiveKit voice plays through room.js instead. */
(function () {
  'use strict';
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser(); analyser.fftSize = 512;
  const gain = ctx.createGain(); analyser.connect(gain); gain.connect(ctx.destination);
  const samples = new Float32Array(analyser.fftSize);
  let source = null, meter = null;
  const setVolume = (v) => { if (Number.isFinite(+v)) gain.gain.value = Math.max(0, Math.min(1, +v)); };
  function stop(notify) {
    if (source) { source.onended = null; try { source.stop(); } catch {} source = null; }
    clearInterval(meter);
    if (notify) host.send('tts-ended');
  }
  async function play(b64) {
    stop(false);
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    let buf;
    try { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); buf = await ctx.decodeAudioData(u.buffer); }
    catch (e) { host.send('log', `decode failed: ${e}`); host.send('tts-ended'); return; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.connect(analyser);
    src.onended = () => { if (source === src) { source = null; clearInterval(meter); host.send('tts-level', 0); host.send('tts-ended'); } };
    source = src; src.start();
    meter = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0; for (const s of samples) sum += s * s;
      host.send('tts-level', Math.max(0, Math.min(1, (20 * Math.log10(Math.sqrt(sum / samples.length) + 1e-6) + 50) / 50)));
    }, 33);
  }
  function chime() {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const t = ctx.currentTime;
    for (const [f, d] of [[880, 0], [1320, 0.09]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.18, t + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.22);
      o.connect(g).connect(ctx.destination); o.start(t + d); o.stop(t + d + 0.25);
    }
  }
  // Chrome lets a page play sound only after the person has touched it once.
  addEventListener('pointerdown', () => { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); }, { once: true });
  host.on((m) => {
    switch (m.type) {
      case 'tts-play': setVolume(m.volume); play(m.data); break;
      case 'tts-volume': setVolume(m.v); break;
      case 'tts-stop': stop(false); break;
      case 'chime': chime(); break;
    }
  });
})();
