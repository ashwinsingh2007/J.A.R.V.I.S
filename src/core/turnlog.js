// One record per conversation turn of what ACTUALLY ran (not what the settings say): the speech-to-text
// used (and any fallback), the brain and its timings, the voice used with its characters (to match a
// provider's credits), barge-ins, and speech end → first audio. STATE_DIR/turns.jsonl, last 2000 kept.
// Each part adds itself where it runs (turnlog.note); secrets are redacted before anything is written.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./config');

const FILE = () => path.join(C.STATE_DIR, 'turns.jsonl');
const SECRET = /\b(sk-[A-Za-z0-9_-]{12,}|sk-ant-[A-Za-z0-9_-]{12,}|gsk_[A-Za-z0-9]{12,}|AIza[0-9A-Za-z_-]{20,}|dbj_[A-Za-z0-9_-]{8,}|xi-[A-Za-z0-9]{12,})\b/g;
const redact = (v) => (typeof v === 'string' ? v.replace(SECRET, '[redacted]') : v);

let cur = null, pendingStt = null, timer = null;
// Every step as it happens, for the live log in Settings › System (last 400 kept for a viewer that opens later).
const EventEmitter = require('events');
const bus = new EventEmitter();
const ring = [];
const fmt = (v) => (typeof v === 'number' ? (/Ms$/.test(String(v)) ? v : v) : v);
function step(kind, phase, msg, level = '') {
  const line = { at: new Date().toISOString(), turn: cur ? cur.id : '', kind, phase, msg: redact(String(msg || '')).slice(0, 2000), level };
  ring.push(line); if (ring.length > 400) ring.shift();
  bus.emit('step', line);
}
/** Turns a note's data into a readable line: provider, ms, chars, transcript…, and its level. */
function describe(kind, data) {
  const parts = [];
  const ms = (k, label) => { if (data[k] != null) parts.push(`${label || k.replace(/Ms$/, '')} ${Math.round(data[k])} ms`); };
  if (data.provider) parts.push(String(data.provider));
  if (data.brain) parts.push(String(data.brain));
  if (data.voice) parts.push(`voice ${String(data.voice).slice(0, 40)}`);
  ms('ms', 'took'); ms('firstTokenMs', 'first token'); ms('totalMs', 'total'); ms('firstAudioMs', 'first audio'); ms('sentenceMs', 'sentence ready');
  ms('speechEndToFirstAudioMs', 'speech end → first audio'); ms('endpointMs', 'end of speech'); ms('firstWordsMs', 'first words');
  if (data.chars) parts.push(`${data.chars} chars`);
  if (data.what) parts.push(`${data.what}${data.why ? ' (' + data.why + ')' : ''}${data.ms != null ? ' after ' + data.ms + ' ms' : ''}`);
  if (data.transcript) parts.push(`"${String(data.transcript).slice(0, 160)}"`);
  if (data.fallback) parts.push(`fallback → ${data.fallback}`);
  if (data.error) parts.push(`ERROR ${data.error}`);
  return { msg: parts.join(' · '), level: data.error ? 'error' : data.fallback ? 'warn' : '' };
}

function engine() { return C.load().liveEngine === 'livekit' ? 'LiveKit' : 'Custom'; }

/** A turn starts (the brain is asked). text: what the person said or typed; source: voice | typed | … */
function begin(text, source = '') {
  finish();
  cur = { id: 't' + crypto.randomBytes(4).toString('hex'), at: new Date().toISOString(), engine: engine(), source, text: String(text).slice(0, 400),
    stt: pendingStt && Date.now() - pendingStt.atMs < 15000 ? strip(pendingStt) : null, brain: {}, tts: { chars: 0, sentences: 0 }, barge: [], timing: {} };
  pendingStt = null;
  clearTimeout(timer); timer = setTimeout(finish, 90000);
  step('turn', 'start', `${cur.engine} · ${source || 'turn'} · "${cur.text.slice(0, 160)}"`);
  if (cur.stt) step('stt', 'done', describe('stt', cur.stt).msg, describe('stt', cur.stt).level);
  return cur.id;
}
const strip = (o) => { const { atMs, ...rest } = o; return rest; };

/** Something that ran, for the current turn: kind = stt | brain | tts | barge | timing. */
function note(kind, data = {}) {
  if (kind !== 'brain' || data.firstTokenMs != null || data.totalMs != null || data.error) { const d = describe(kind, data); if (d.msg) step(kind, data.firstTokenMs != null && data.totalMs == null ? 'first token' : data.firstAudioMs != null ? 'first audio' : data.totalMs != null ? 'end' : 'note', d.msg, d.level); }
  else if (data.brain) step('brain', 'start', String(data.brain));
  if (kind === 'stt' && !cur) { pendingStt = { ...data, atMs: Date.now() }; return; }   // heard before the turn starts
  if (kind === 'stt' && cur && cur.stt && Date.now() - Date.parse(cur.at) > 2000) { pendingStt = { ...data, atMs: Date.now() }; return; }
  if (!cur) return;
  if (kind === 'stt') cur.stt = { ...(cur.stt || {}), ...data };
  else if (kind === 'brain') Object.assign(cur.brain, data);
  else if (kind === 'tts') {
    const t = cur.tts;
    if (data.chars) { t.chars += data.chars; t.sentences += 1; }
    for (const [k, v] of Object.entries(data)) if (k !== 'chars' && v != null && (t[k] == null || k === 'fallback' || k === 'provider' || k === 'voice')) t[k] = v;
    if (data.firstAudioMs != null && t.firstAudioMs == null) t.firstAudioMs = data.firstAudioMs;
  } else if (kind === 'barge') cur.barge.push({ ...data, at: new Date().toISOString().slice(11, 23) });
  else if (kind === 'timing') Object.assign(cur.timing, data);
}

function finish() {
  clearTimeout(timer);
  if (!cur) return;
  const rec = JSON.parse(JSON.stringify(cur), (k, v) => redact(v));
  step('turn', 'end', `${rec.tts && rec.tts.chars ? rec.tts.chars + ' chars spoken · ' : ''}${rec.timing && rec.timing.speechEndToFirstAudioMs != null ? 'speech end → first audio ' + rec.timing.speechEndToFirstAudioMs + ' ms' : 'done'}`);
  cur = null;
  try {
    fs.appendFileSync(FILE(), JSON.stringify(rec) + '\n');
    const st = fs.statSync(FILE());
    if (st.size > 3e6) { const lines = fs.readFileSync(FILE(), 'utf8').trim().split('\n').slice(-2000); fs.writeFileSync(FILE(), lines.join('\n') + '\n'); }
  } catch {}
}

/** The last n turns, newest last (the current one included, marked open). */
function last(n = 20) {
  let lines = [];
  try { lines = fs.readFileSync(FILE(), 'utf8').trim().split('\n').filter(Boolean).slice(-n); } catch {}
  const out = lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  if (cur) out.push({ ...JSON.parse(JSON.stringify(cur), (k, v) => redact(v)), open: true });
  return out.slice(-n);
}

module.exports = { begin, note, finish, last, redact, step, bus, steps: () => ring.slice() };
