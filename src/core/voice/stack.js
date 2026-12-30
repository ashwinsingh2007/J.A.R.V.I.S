// The LiveKit voice: starts and watches the pieces, and is JARVIS's end of the channel to the agent.
//
//   livekit-server   resources/livekit-server, on 127.0.0.1 with fresh keys each start
//   Speaches         voice/speaches: Whisper (speech to text) and Kokoro (the voice), on cfg.speechPort
//   the agent        voice/agent.py (LiveKit Agents): VAD, turn detection, interruptions
//   the room         the hidden audio window joins it: it sends the mic and plays the agent's voice
//
// The agent tells JARVIS what it heard over a local HTTP channel (POST /voice/event) and JARVIS
// tells it what to say (GET /voice/events, server-sent events). Both need a token made each start.
//
// events: 'event' (from the agent: turn, heard, user, agent, said, ready), 'agent' (in the room or not),
//         'error' (msg)
const fs = require('fs');
const path = require('path');
const http = require('http');
const net = require('net');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const EventEmitter = require('events');
const { log, paths } = require('../util');
const C = require('../config');

// The voice's processes, so a JARVIS that was killed (and couldn't stop them) has them stopped next start.
const PIDS_FILE = path.join(C.STATE_DIR, 'voice-pids.json');
// The voice processes' temp files (ONNX runtimes and model loaders write there): one folder of Jarvis's own,
// emptied when the voice starts and after it stops, so nothing piles up in the system temp folder.
const TMP_DIR = path.join(C.STATE_DIR, 'voice-tmp');
function clearTmp() {
  let n = 0, bytes = 0;
  try { for (const f of fs.readdirSync(TMP_DIR)) { const p = path.join(TMP_DIR, f); try { bytes += fs.statSync(p).size; } catch {} fs.rmSync(p, { recursive: true, force: true }); n++; } } catch {}
  try { fs.mkdirSync(TMP_DIR, { recursive: true, mode: 0o700 }); } catch {}
  if (n) log(`voice: cleared ${n} temp file${n === 1 ? '' : 's'} (${(bytes / 1048576).toFixed(0)} MB)`);
}

const ROOM = 'jarvis';
const AGENT = 'jarvis-voice';
const STT_MODEL = 'Systran/faster-whisper-tiny.en';
const TTS_MODEL = 'speaches-ai/Kokoro-82M-v1.0-ONNX';

const where = () => ({
  server: path.join(paths.root, 'resources', 'livekit-server'),
  agentPython: path.join(paths.root, 'voice', '.venv', 'bin', 'python'),
  agent: path.join(paths.root, 'voice', 'agent.py'),
  speachesPython: path.join(paths.root, 'voice', 'speaches', '.venv', 'bin', 'python'),
  speaches: path.join(paths.root, 'voice', 'speaches'),
});

/** What is missing for the LiveKit voice, or '' when it can run. */
function missing() {
  const w = where();
  if (process.platform !== 'darwin') return 'macOS (for now)';
  if (!fs.existsSync(w.server)) return 'the LiveKit server (resources/livekit-server)';
  if (!fs.existsSync(w.agentPython)) return 'the voice agent (voice/.venv)';
  if (!fs.existsSync(w.speachesPython)) return 'Speaches (voice/speaches)';
  return '';
}

/** "Jarvis, Friday. Wake up, Jarvis.": the names Whisper should expect. */
function sttPrompt(words) {
  const names = [...new Set((words || ['jarvis']).map((w) => String(w).replace(/\b\w/g, (c) => c.toUpperCase())))].slice(0, 6);
  return `${names.join(', ')}. Wake up, ${names[0] || 'Jarvis'}.`;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

/** A LiveKit access token: a JWT signed with the server's secret. */
function token(key, secret, identity, video, ttl = 24 * 3600) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const data = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: key, sub: identity, nbf: now - 5, exp: now + ttl, video })}`;
  return `${data}.${crypto.createHmac('sha256', secret).update(data).digest('base64url')}`;
}

class VoiceStack extends EventEmitter {
  constructor(cfg, audio) {
    super();
    this.cfg = cfg;
    this.audio = audio;
    this.procs = {};          // name -> child process
    this.client = null;       // the agent's event stream
    this.agentInRoom = false;
    this.agentReady = false;
    this.workerUp = false;
    this.stopping = true;
    this.awake = false;
    this.voice = null;
    audio.on('lk-agent', (here) => this.onAgentInRoom(!!here));
    audio.on('lk-state', (s) => {
      log(`voice: room ${s}`);
      if (s === 'connected') {
        // A window that rejoins (a refresh, a reconnect) is a new participant, and the agent already in the
        // room never links to its microphone: send that agent away, and a fresh one is dispatched for it.
        // (Once per rejoin: a page that joins twice in a row gets one fresh agent, after the second join.)
        if (this.pageJoinedBefore) { clearTimeout(this.refreshTimer); this.refreshTimer = setTimeout(() => this.refreshAgent().catch((e) => log(`voice: couldn't refresh the agent: ${e.message}`)), 2500); }
        this.pageJoinedBefore = true;
        this.dispatchSoon(500);
      }
      if (s === 'disconnected' && !this.stopping) setTimeout(() => this.join(), 2000);
    });
    audio.on('lk-error', (msg) => { log(`voice: room error ${msg}`); this.emit('error', msg); });
  }

  get speechUrl() { return `http://127.0.0.1:${this.cfg.speechPort}/v1`; }
  get running() { return !this.stopping; }

  /** Stops what an earlier JARVIS left running: only processes whose command line is one of ours. */
  killStale() {
    let old = {};
    try { old = JSON.parse(fs.readFileSync(PIDS_FILE, 'utf8')); } catch { return; }
    for (const [name, pid] of Object.entries(old)) {
      try {
        const cmd = execFileSync('/bin/ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' });
        if (!cmd.includes(paths.root)) continue;
        log(`voice: stopping the ${name} an earlier JARVIS left running (pid ${pid})`);
        const sig = name === 'server' ? 'SIGKILL' : 'SIGTERM';
        try { process.kill(-pid, sig); } catch { process.kill(pid, sig); }
      } catch {}
    }
    try { fs.rmSync(PIDS_FILE); } catch {}
  }

  savePids() {
    const pids = Object.fromEntries(Object.entries(this.procs).map(([n, p]) => [n, p.pid]));
    try { fs.writeFileSync(PIDS_FILE, JSON.stringify(pids)); } catch {}
  }

  async start() {
    if (!this.stopping) return;
    this.stopping = false;
    this.killStale();
    clearTmp();
    const t0 = Date.now();
    this.key = `jarvis${crypto.randomBytes(6).toString('hex')}`;
    this.secret = crypto.randomBytes(24).toString('base64url');
    this.controlToken = crypto.randomBytes(24).toString('base64url');
    const [port, tcp, udp] = [await freePort(), await freePort(), await freePort()];
    this.url = `ws://127.0.0.1:${port}`;
    await this.listen();
    this.startServer(port, tcp, udp);
    if (!this.skipSpeaches) await this.startSpeaches();
    this.startAgent();
    this.join();
    this.speechOk = false;
    if (this.skipSpeaches) { this.speechOk = true; log('voice: listening and voice are cloud services; the local Whisper/Kokoro stays off'); }
    else this.speechReady().then((ok) => {
      log(`voice: speech ${ok ? 'ready' : 'NOT ready'} after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      this.speechOk = ok;
      if (ok) this.emit('speech');
      else this.emit('error', "The voice's speech service (Speaches) didn't start. See ~/.jarvis/jarvis.log.");
    });
  }

  // ---------- the processes ----------

  spawnLogged(name, cmd, args, opts, onLine) {
    const env = { ...(opts.env || process.env), TMPDIR: TMP_DIR + path.sep, TMP: TMP_DIR, TEMP: TMP_DIR };
    const p = spawn(cmd, args, { ...opts, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.procs[name] = p;
    this.savePids();
    let buf = '';
    const read = (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) onLine(line);
      }
    };
    p.stdout.setEncoding('utf8').on('data', read);
    p.stderr.setEncoding('utf8').on('data', read);
    p.on('exit', (code, sig) => {
      if (this.procs[name] === p) delete this.procs[name];
      if (this.stopping) return;
      log(`voice: ${name} exited (${code ?? sig}), restarting in 2 s`);
      setTimeout(() => { if (!this.stopping) this.restart(name); }, 2000);
    });
    return p;
  }

  /** Restarts the agent (stuck: see agent-watch.js). SIGKILL: on SIGTERM LiveKit's worker drains its job
   *  and doesn't exit. Its exit restarts it, and it is dispatched to the room again. */
  restartAgent() {
    const p = this.procs.agent;
    if (p && p.exitCode == null) { try { process.kill(-p.pid, 'SIGKILL'); } catch { try { p.kill('SIGKILL'); } catch {} } }
    else this.startAgent();
  }

  /** Sends the agents in the room away (any participant but the page); a fresh one is then dispatched. */
  async refreshAgent() {
    const r = await this.api('RoomService', 'ListParticipants', { room: ROOM });
    const agents = (r.participants || []).filter((x) => x.identity && x.identity !== 'jarvis-user');
    for (const a of agents) await this.api('RoomService', 'RemoveParticipant', { room: ROOM, identity: a.identity });
    if (agents.length) { log(`voice: the window rejoined: a fresh agent for its microphone`); this.agentInRoom = false; this.agentReady = false; this.dispatchSoon(800); }
  }

  restart(name) {
    if (name === 'server') { this.stopAll(); this.stopping = true; this.start(); return; }
    if (name === 'speaches') this.startSpeaches();
    if (name === 'agent') this.startAgent();
  }

  startServer(port, tcp, udp) {
    const w = where();
    const config = `port: ${port}\nrtc:\n  tcp_port: ${tcp}\n  udp_port: ${udp}\n  use_external_ip: false\nlogging:\n  level: warn\n`;
    this.spawnLogged('server', w.server, ['--bind', '127.0.0.1', '--node-ip', '127.0.0.1'],
      { env: { ...process.env, LIVEKIT_KEYS: `${this.key}: ${this.secret}`, LIVEKIT_CONFIG: config } },
      (line) => log(`livekit: ${line.slice(0, 200)}`));
  }

  /** Speaches takes about 10 s to load its models, so one left running by an earlier JARVIS is used as is. */
  async startSpeaches() {
    const own = this.procs.speaches; if (own && own.exitCode == null && !own.killed) return;   // already starting
    if (await this.health()) { log(`voice: Speaches already running on port ${this.cfg.speechPort}`); return; }
    const w = where();
    this.spawnLogged('speaches', w.speachesPython, ['-m', 'uvicorn', '--factory', '--host', '127.0.0.1', '--port', String(this.cfg.speechPort), 'speaches.main:create_app'], {
      cwd: w.speaches,
      env: {
        ...process.env,
        ENABLE_UI: 'false',            // its web UI also calls gradio.app at start
        GRADIO_ANALYTICS_ENABLED: 'False',
        LOG_LEVEL: 'warning',
        STT_MODEL_TTL: '-1',           // keep the models loaded
        TTS_MODEL_TTL: '-1',
        WHISPER__COMPUTE_TYPE: 'int8',
        PRELOAD_MODELS: JSON.stringify([STT_MODEL, TTS_MODEL]),
      },
    }, (line) => {
      // Speaches logs a harmless error on every transcription (its issue #585) and macOS chatter; the rest is kept.
      if (/GET \/health|Unexpected streaming transcription|Context leak|CoreMLExecutionProvider|model-index|Fetching \d+ files|"POST \/v1\/audio/.test(line)) return;
      log(`speaches: ${line.slice(0, 200)}`);
    });
  }

  async health() {
    try { return (await fetch(`http://127.0.0.1:${this.cfg.speechPort}/health`, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; }
  }

  /** Waits for Speaches, then says one word so Kokoro and Whisper are warm before the first real turn. */
  async speechReady() {
    // A Kokoro voice only (a saved Chrome or ElevenLabs voice name would fail every warm-up).
    const v = /^[abefhijpz][fm]_[a-z]+$/.test(String(this.cfg.kokoroVoice || '')) ? this.cfg.kokoroVoice : 'bm_george';
    let up = 0;
    for (let i = 0; i < 240 && !this.stopping; i++) {
      if (await this.health()) {
        if (++up > 20) { log('voice: Speaches answers but the warm-up keeps failing; going on without it'); return true; }
        try {
          const r = await fetch(`${this.speechUrl}/audio/speech`, {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ model: TTS_MODEL, voice: v, input: 'Ready.', response_format: 'wav' }),
            signal: AbortSignal.timeout(60000),
          });
          if (r.ok) {
            const wav = Buffer.from(await r.arrayBuffer());
            await this.transcribe(new Blob([wav], { type: 'audio/wav' })).catch(() => '');
            return true;
          }
        } catch {}
      }
      await new Promise((res) => setTimeout(res, 1000));
    }
    return false;
  }

  /** Speech to text for a whole file (Telegram voice notes), on the same Whisper. */
  async transcribe(blob) {
    const form = new FormData();
    form.append('file', blob, 'audio.wav');
    form.append('model', STT_MODEL);
    form.append('language', 'en');
    const r = await fetch(`${this.speechUrl}/audio/transcriptions`, { method: 'POST', body: form, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 160)}`);
    return String((await r.json()).text || '').trim();
  }

  startAgent() {
    const w = where();
    this.workerUp = false;
    this.agentReady = false;
    this.spawnLogged('agent', w.agentPython, [w.agent, 'start', '--log-level', 'info'], {
      cwd: path.dirname(w.agent),
      env: {
        ...process.env,
        LIVEKIT_URL: this.url, LIVEKIT_API_KEY: this.key, LIVEKIT_API_SECRET: this.secret,
        JARVIS_CONTROL_URL: `http://127.0.0.1:${this.controlPort}`, JARVIS_CONTROL_TOKEN: this.controlToken,
        // Speech through Jarvis's own proxy when the server set one (it routes to the saved choices).
        JARVIS_SPEECH_URL: this.proxyUrl || this.speechUrl, JARVIS_SPEECH_KEY: this.proxyKey || 'local', JARVIS_STT_MODEL: STT_MODEL, JARVIS_TTS_MODEL: TTS_MODEL,
        JARVIS_VOICE: this.cfg.kokoroVoice || 'bm_george', JARVIS_VOICE_SPEED: String(this.cfg.kokoroSpeed || 1),
        JARVIS_AGENT_NAME: AGENT,
        JARVIS_STT_PROMPT: sttPrompt(this.cfg.wakeWords),
        JARVIS_PARENT_PID: String(process.pid),
      },
    }, (line) => {
      // The agent logs JSON lines; libwebrtc's own chatter is left out.
      let msg = line, level = '';
      try { const o = JSON.parse(line); msg = String(o.message || ''); level = String(o.level || ''); } catch {}
      // The person talking (LiveKit's voice detection): the window shows Listening… meanwhile.
      const us = /^state user (\w+) -> (\w+)/.exec(msg); if (us) this.emit('user-speaking', us[2] === 'speaking');
      // The turn log: LiveKit's own speech timings.
      const sm = /^timing stt_metrics .*'duration': ([\d.]+)/.exec(msg); if (sm) require('../turnlog').note('stt', { ms: Math.round(+sm[1] * 1000) });
      const tm = /^timing tts_metrics .*'ttfb': ([\d.]+)/.exec(msg); if (tm) require('../turnlog').note('tts', { firstAudioMs: Math.round(+tm[1] * 1000) });
      if (/registered worker/.test(msg)) { this.workerUp = true; log('voice: agent worker registered'); this.dispatchSoon(0); }
      if (/libwebrtc|metrics_collected is deprecated|^timing vad_metrics|did not provide a request ID|multiple segments in a single instance/.test(msg)) return;
      if (/^(timing|turn:|state |say )/.test(msg) || /ERROR|WARNING|CRITICAL/.test(level) || (!level && /Traceback|Error/.test(msg))) log(`agent: ${level && level !== 'INFO' ? `${level} ` : ''}${msg.slice(0, 300)}`);
    });
  }

  // ---------- the room ----------

  join() {
    if (this.stopping) return;
    const t = token(this.key, this.secret, 'jarvis-user', { roomJoin: true, room: ROOM, canPublish: true, canSubscribe: true, canPublishData: true });
    // muted: the mic's current state, so a window that joins (or reloads) never opens it on its own.
    this.audio.send({ type: 'lk-join', url: this.url, token: t, input: this.inputId || '', muted: !!this.micMuted });
  }

  onAgentInRoom(here) {
    if (here === this.agentInRoom) return;
    this.agentInRoom = here;
    log(`voice: agent ${here ? 'joined' : 'left'} the room`);
    if (!here) { this.agentReady = false; this.dispatchSoon(1000); }
    this.emit('agent', here);
  }

  /** Sends the agent to the room, again every 8 s until it is there: a dispatch made before its worker
   *  has registered with the server is lost. */
  dispatchSoon(ms) {
    clearTimeout(this.dispatchTimer);
    this.dispatchTimer = setTimeout(() => this.dispatch(), ms);
  }

  /** The server's API (Twirp, JSON), as the room's admin. */
  async api(service, method, body) {
    const admin = token(this.key, this.secret, 'jarvis-admin', { roomAdmin: true, roomList: true, room: ROOM }, 600);
    const r = await fetch(`${this.url.replace('ws', 'http')}/twirp/livekit.${service}/${method}`, {
      method: 'POST', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) throw new Error(`${method} ${r.status} ${(await r.text()).slice(0, 120)}`);
    return r.json();
  }

  async agentThere() {
    try {
      const { participants = [] } = await this.api('RoomService', 'ListParticipants', { room: ROOM });
      return participants.some((p) => p.kind === 'AGENT' || p.kind === 4 || String(p.identity).startsWith('agent-'));
    } catch { return false; }   // no room yet
  }

  async dispatch() {
    if (this.stopping || this.agentInRoom) return;
    if (this.workerUp && !(await this.agentThere())) {
      try {
        await this.api('AgentDispatchService', 'CreateDispatch', { agent_name: AGENT, room: ROOM });
        log('voice: dispatch sent');
      } catch (e) { log(`voice: dispatch failed (${e.message})`); }
    }
    if (!this.agentInRoom) this.dispatchSoon(8000);
  }

  // ---------- the channel to the agent ----------

  listen() {
    return new Promise((resolve) => {
      if (this.http) { resolve(); return; }
      this.http = http.createServer((req, res) => this.route(req, res));
      this.http.listen(0, '127.0.0.1', () => { this.controlPort = this.http.address().port; resolve(); });
    });
  }

  route(req, res) {
    const auth = req.headers.authorization || '';
    const ok = auth.length === this.controlToken.length + 7
      && crypto.timingSafeEqual(Buffer.from(auth), Buffer.from(`Bearer ${this.controlToken}`));
    if (!ok) { res.writeHead(401).end(); return; }
    if (req.method === 'GET' && req.url === '/voice/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(': hello\n\n');
      if (this.client) this.client.end();
      this.client = res;
      req.on('close', () => { if (this.client === res) this.client = null; });
      this.send({ type: 'awake', on: this.awake });
      if (this.voice) this.send(this.voice);
      return;
    }
    if (req.method === 'POST' && req.url === '/voice/event') {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (d) => { body += d; if (body.length > 1e6) req.destroy(); });
      req.on('end', () => {
        res.writeHead(204).end();
        let ev;
        try { ev = JSON.parse(body); } catch { return; }
        if (ev.type === 'ready') { this.agentReady = true; log('voice: agent ready'); }
        this.emit('event', ev);
      });
      return;
    }
    res.writeHead(404).end();
  }

  /** To the agent. False when it isn't connected (what was to be said is then dropped). */
  send(msg) {
    if (!this.client) return false;
    this.client.write(`data: ${JSON.stringify(msg)}\n\n`);
    return true;
  }

  setAwake(on) { this.awake = on; this.send({ type: 'awake', on }); }
  setVoice(voice, speed) { this.voice = { type: 'voice', voice, speed }; this.send(this.voice); }

  // ---------- stopping ----------

  stopAll() {
    for (const [name, p] of Object.entries(this.procs)) {
      // The LiveKit server drains its rooms on SIGTERM, which can take minutes; it keeps nothing worth saving.
      const sig = name === 'server' ? 'SIGKILL' : 'SIGTERM';
      try { process.kill(-p.pid, sig); } catch { try { p.kill(sig); } catch {} }
      delete this.procs[name];
    }
    try { fs.rmSync(PIDS_FILE); } catch {}
    setTimeout(clearTmp, 4000).unref();   // after the processes have exited
  }

  stop() {
    if (this.stopping) return;
    this.stopping = true;
    clearTimeout(this.dispatchTimer);
    this.audio.send({ type: 'lk-leave' });
    if (this.client) { this.client.end(); this.client = null; }
    this.stopAll();
    this.agentInRoom = false;
    this.agentReady = false;
  }
}

module.exports = { VoiceStack, missing, token, sttPrompt, STT_MODEL, TTS_MODEL };
