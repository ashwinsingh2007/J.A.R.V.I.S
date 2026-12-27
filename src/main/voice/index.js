// The LiveKit voice (cfg.voiceEngine 'livekit'): its ears, its speaker and the stack under them, or
// null when it can't run here yet, and JARVIS uses the classic Swift ears and speaker instead.
const { log } = require('../util');
const { VoiceStack, missing } = require('./stack');
const { LiveKitEars } = require('./ears');
const { LiveKitSpeaker } = require('./speaker');

function create(cfg, audio) {
  if (cfg.voiceEngine !== 'livekit') return null;
  const why = missing();
  if (why) { log(`voice: LiveKit voice needs ${why}; using the classic voice (run ./setup.sh)`); return null; }
  const stack = new VoiceStack(cfg, audio);
  log('voice: LiveKit (Whisper, turn detector, Kokoro)');
  return { stack, ears: new LiveKitEars(cfg, stack, audio), speaker: new LiveKitSpeaker(cfg, stack, audio) };
}

module.exports = { create, missing };
