// What the LiveKit agent hears, in the shape the orchestrator and Wake expect from the classic Ears.
// The agent finds the end of each turn itself (VAD and LiveKit's turn detector), so instead of a
// running transcript there are whole turns.
//
// events: 'ready', 'turn' (text: a finished turn), 'heard' (text: one stretch of speech in a turn),
//         'user' ('speaking' | 'listening' | 'away'), 'level' (0..1), 'devices' (list), 'error' (msg)
const EventEmitter = require('events');
const fs = require('fs');
const { log } = require('../util');
const { STT_MODEL } = require('./stack');

class LiveKitEars extends EventEmitter {
  constructor(cfg, stack, audio) {
    super();
    this.cfg = cfg;
    this.stack = stack;
    this.audio = audio;
    this.devices = [];
    this.isMuted = false;
    this.isSuspended = false;
    stack.on('event', (ev) => {
      switch (ev.type) {
        case 'ready': this.readyIfAll(); break;
        case 'turn': this.emit('turn', String(ev.text || '')); break;
        case 'heard': this.emit('heard', String(ev.text || '')); break;
        case 'user': this.emit('user', ev.state); break;
      }
    });
    stack.on('error', (msg) => this.emit('error', msg));
    stack.on('speech', () => this.readyIfAll());
    audio.on('lk-mic-level', (v) => this.emit('level', v));
    audio.on('lk-devices', (list) => { this.devices = list || []; this.emit('devices', this.devices); });
    audio.on('lk-mic-error', (msg) => { log(`ears: mic ${msg}`); this.emit('error', /denied|permission|notallowed/i.test(msg) ? `JARVIS can't use the microphone (${msg}). Allow it in System Settings, Privacy & Security, Microphone.` : `Microphone: ${msg}`); });
  }

  /** Ready once the agent is in the room and Speaches has its models loaded, so the first words aren't lost. */
  readyIfAll() { if (this.stack.agentReady && this.stack.speechOk) this.emit('ready'); }

  get engineLabel() { return `livekit · whisper ${STT_MODEL.split('/').pop().replace('faster-whisper-', '')}`; }

  start() { this.stack.start().catch((e) => { log(`voice: start failed ${e.stack || e}`); this.emit('error', `The voice didn't start: ${e.message}`); }); }
  stop() { this.stack.stop(); }
  restart() {}                       // the language is English for now; nothing to restart
  reset() {}
  armed() {}
  echo() {}                          // the browser's echo cancellation is always on

  applyMic() { const on = !!(this.isMuted || this.isSuspended); this.stack.micMuted = on; this.audio.send({ type: 'lk-mute', on }); }
  mute(on) { this.isMuted = on; this.applyMic(); }
  suspend() { this.isSuspended = true; this.applyMic(); this.setAwake(false); }
  resume() { this.isSuspended = false; this.applyMic(); }
  listDevices() { this.audio.send({ type: 'lk-devices' }); }
  setInput(id) { this.stack.inputId = id; this.audio.send({ type: 'lk-input', id }); }
  setAwake(on) { this.stack.setAwake(on); }

  /** A whole file (a Telegram voice note), on the voice's Whisper. */
  async transcribeFile(file) {
    try { return await this.stack.transcribe(new Blob([fs.readFileSync(file)], { type: 'audio/wav' })); } catch (e) { log(`ears: file transcription failed (${e.message})`); return ''; }
  }
}

module.exports = { LiveKitEars };
