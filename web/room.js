// The LiveKit room (the LiveKit voice, src/core/voice): this page sends the microphone, with the
// browser's echo cancellation, and plays the agent's voice, with level meters for the HUD.
// Driven by the server: lk-join, lk-leave, lk-mute, lk-input, lk-volume, lk-devices.
(() => {
  const LK = window.LivekitClient;
  if (!LK) { host.send('log', 'livekit-client did not load'); return; }
  const actx = new AudioContext();
  let room = null;
  let muted = false;
  let volume = 1;
  let inputId = '';
  let mic = null;        // { analyser, buf }
  let voice = null;      // { analyser, buf, el }
  let lastMic = -1, lastVoice = -1;

  const meter = (track) => {
    const analyser = actx.createAnalyser();
    analyser.fftSize = 512;
    actx.createMediaStreamSource(new MediaStream([track])).connect(analyser);
    return { analyser, buf: new Float32Array(analyser.fftSize) };
  };
  const level = (m) => {
    m.analyser.getFloatTimeDomainData(m.buf);
    let sum = 0;
    for (const s of m.buf) sum += s * s;
    const db = 20 * Math.log10(Math.sqrt(sum / m.buf.length) + 1e-6);
    return Math.round(Math.max(0, Math.min(1, (db + 50) / 50)) * 100) / 100;
  };
  setInterval(() => {
    if (mic) { const v = muted ? 0 : level(mic); if (v !== lastMic && (v > 0.02 || lastMic > 0.02)) host.send('lk-mic-level', v); lastMic = v; }
    if (voice) { const v = level(voice); if (v !== lastVoice && (v > 0.02 || lastVoice > 0.02)) host.send('lk-voice-level', v); lastVoice = v; }
  }, 40);

  const isAgent = (p) => p.kind === LK.ParticipantKind.AGENT || String(p.identity).startsWith('agent-');
  const reportAgent = () => host.send('lk-agent', !!room && [...room.remoteParticipants.values()].some(isAgent));

  async function listDevices() {
    try {
      const list = await LK.Room.getLocalDevices('audioinput', false);
      host.send('lk-devices', list.map((d) => ({ id: d.deviceId, name: d.label || 'Microphone', default: d.deviceId === (inputId || 'default') })));
    } catch (e) { host.send('log', `devices: ${e}`); }
  }

  async function micOn() {
    if (!room) return;
    try {
      await room.localParticipant.setMicrophoneEnabled(!muted, { deviceId: inputId || undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true });
      const pub = room.localParticipant.getTrackPublication(LK.Track.Source.Microphone);
      if (pub && pub.track && !mic) {
        mic = meter(pub.track.mediaStreamTrack);
        const st = pub.track.mediaStreamTrack;
        host.send('log', `mic: ${st.label || 'unnamed'} (${st.readyState}${st.muted ? ', muted' : ''})`);
      }
    } catch (e) { host.send('lk-mic-error', String(e && e.message || e)); }
  }

  async function join(url, token, input) {
    await leave();
    if (input) inputId = input;
    // Not awaited: Chrome holds resume() until the page is clicked, and the room mustn't wait for that.
    if (actx.state === 'suspended') actx.resume().catch(() => {});
    host.send('log', 'room: joining');
    const r = new LK.Room({ adaptiveStream: false, dynacast: false, disconnectOnPageLeave: true });
    room = r;
    r.on(LK.RoomEvent.ParticipantConnected, reportAgent)
      .on(LK.RoomEvent.ParticipantDisconnected, reportAgent)
      .on(LK.RoomEvent.TrackSubscribed, (track, _pub, p) => {
        if (track.kind !== 'audio' || !isAgent(p)) return;
        const el = track.attach();
        el.volume = volume;
        // Barge-in (live.js): the agent's voice turns down at once while the person talks.
        el.__duck = (v) => { el.volume = Math.max(0, Math.min(1, volume * v)); };
        addEventListener('jarvis-duck', (e) => el.__duck(+e.detail || 0));
        addEventListener('jarvis-tts-stop', () => { el.volume = 0; setTimeout(() => { el.volume = volume; }, 1500); });
        document.body.appendChild(el);
        el.play().then(() => host.send('log', `agent voice: playing (volume ${volume})`), (e) => host.send('log', `agent voice: can't play (${e})`));
        voice = { ...meter(track.mediaStreamTrack), el };
      })
      .on(LK.RoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach((el) => el.remove());
        if (voice && !document.body.contains(voice.el)) { voice = null; host.send('lk-voice-level', 0); }
      })
      .on(LK.RoomEvent.MediaDevicesChanged, listDevices)
      .on(LK.RoomEvent.MediaDevicesError, (e) => host.send('lk-mic-error', String(e && e.message || e)))
      .on(LK.RoomEvent.Disconnected, (reason) => {
        if (room !== r) return;
        room = null; mic = null; voice = null;
        host.send('log', `room disconnected (${reason})`);
        host.send('lk-state', 'disconnected');
        host.send('lk-agent', false);
      });
    try {
      await r.connect(url, token, { autoSubscribe: true });
    } catch (e) {
      if (room === r) room = null;
      host.send('lk-error', `connect: ${e && e.message || e}`);
      host.send('lk-state', 'disconnected');
      return;
    }
    host.send('lk-state', 'connected');
    host.send('log', 'room: connected');
    reportAgent();
    await micOn();
    host.send('log', `room: microphone ${muted ? 'muted' : 'on'}`);
    listDevices();
  }

  async function leave() {
    const r = room;
    room = null; mic = null; voice = null;
    if (r) await r.disconnect().catch(() => {});
  }

  // Chrome may block the agent's voice (or keep the audio context suspended) until the page is used:
  // the first click or key anywhere (Live included) resumes it, so replies never wait for a click on Chat.
  const unblock = () => {
    if (actx.state === 'suspended') actx.resume().catch(() => {});
    document.querySelectorAll('audio').forEach((el) => { if (el.paused && el.srcObject) el.play().then(() => host.send('log', 'agent voice: playing (after a click)'), () => {}); });
  };
  addEventListener('pointerdown', unblock, true); addEventListener('keydown', unblock, true);

  host.on(async (msg) => {
    switch (msg.type) {
      case 'lk-join': muted = !!msg.muted; join(msg.url, msg.token, msg.input); break;
      case 'lk-leave': leave(); break;
      case 'lk-mute':
        muted = !!msg.on;
        if (room) { if (muted) await room.localParticipant.setMicrophoneEnabled(false).catch(() => {}); else await micOn(); }
        break;
      case 'lk-input':
        inputId = msg.id || '';
        if (room) await room.switchActiveDevice('audioinput', inputId).catch((e) => host.send('lk-mic-error', String(e && e.message || e)));
        mic = null;
        { const pub = room && room.localParticipant.getTrackPublication(LK.Track.Source.Microphone); if (pub && pub.track) mic = meter(pub.track.mediaStreamTrack); }
        listDevices();
        break;
      case 'lk-volume':
        volume = Math.max(0, Math.min(1, Number(msg.v)));
        if (voice) voice.el.volume = volume;
        break;
      case 'lk-devices': listDevices(); break;
    }
  });
})();
