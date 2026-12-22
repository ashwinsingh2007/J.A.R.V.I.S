// End of speech, end to end, on this Mac: the development app with the real speech sidecar and Apple's
// on-device recogniser, fed recordings instead of the microphone (jarvis-ears --feed), so nothing is
// played aloud. Runs once with "End of speech: Smart" and once with "Timer", and measures how long after
// the speech ends the command is sent and the reply starts. The assistant thinks with the fake ACP agent
// (it echoes), so no real model is used, and a throwaway state folder keeps your own setup untouched.
//
//   npm run ears && node test/turn-e2e.mjs [smart|timer|both]       TURN_CLIPS=dir adds more finished clips
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const FIX = path.join(ROOT, 'test/fixtures/turn');
const EARS = [path.join(ROOT, 'native/ears/.build/release/JarvisEars'), path.join(ROOT, 'resources/jarvis-ears')].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (name, v, detail = '') => { if (!v) failed++; console.log(`${v ? '  ✓' : '  ✗'} ${name}${detail ? ` (${detail})` : ''}`); };

// ---------- audio ----------

function readWav(file) {
  const b = fs.readFileSync(file);
  let o = 12;
  while (o < b.length) {
    const id = b.toString('ascii', o, o + 4), size = b.readUInt32LE(o + 4);
    if (id === 'data') return new Int16Array(b.buffer.slice(b.byteOffset + o + 8, b.byteOffset + o + 8 + size));
    o += 8 + size + (size & 1);
  }
  throw new Error(`no audio in ${file}`);
}
function writeWav(file, s) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + s.byteLength, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(s.byteLength, 40);
  fs.writeFileSync(file, Buffer.concat([h, Buffer.from(s.buffer, s.byteOffset, s.byteLength)]));
  return file;
}
const room = (sec) => Int16Array.from({ length: Math.round(sec * 16000) }, () => Math.round((Math.random() - 0.5) * 66));
const join = (...p) => { const o = new Int16Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
/** Seconds of quiet at the end of a clip (100 ms windows below the ears' sound threshold). */
function trailingQuiet(s) {
  let n = 0;
  for (let end = s.length; end > 0; end -= 1600) {
    const w = s.subarray(Math.max(0, end - 1600), end);
    let sum = 0; for (const v of w) sum += v * v;
    if (Math.sqrt(sum / w.length) / 32768 * 8 >= 0.02) break;
    n += w.length;
  }
  return n / 16000;
}

// ---------- the app ----------

async function launch(mode, state) {
  fs.writeFileSync(path.join(state, 'config.json'), JSON.stringify({
    onboarded: true, userName: 'Tester', assistant: 'jarvis', ttsEngine: 'native', voiceMuted: true, greetOnStart: false,
    speechLocale: 'en-US', appleSpeech: 'instant', endOfSpeech: mode, commandSilenceSeconds: 1.5,
    assistantSettings: { jarvis: { brainProvider: 'reactor', reactorAgent: 'friday' } },
  }));
  fs.writeFileSync(path.join(state, 'reactor.json'), JSON.stringify({ harnesses: { fake: { acp: [process.execPath, ROOT + '/src/reactor/testing/fakes/acp-agent.js'], label: 'Fake agent' } }, profiles: { q: { harness: 'fake', access: 'cli' } }, agents: { friday: { profile: 'q' } } }));
  const feed = path.join(state, 'feed.jsonl');
  fs.writeFileSync(feed, '');
  const app = await electron.launch({
    executablePath: ROOT + '/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron', args: [ROOT], cwd: ROOT, timeout: 30000,
    env: { ...process.env, JARVIS_STATE_DIR: state, JARVIS_TEST_MUTE: '1', JARVIS_EARS_BIN: EARS, JARVIS_EARS_FEED: feed, JARVIS_TEST_AUTOHIDE_MS: '600000', JARVIS_TEST_AWAKE: '1' },
  });
  // The test's window stays open (the mic only runs with the HUD) but can't be seen or clicked, so nobody
  // working on this Mac meanwhile mutes it or closes it by accident.
  const hide = () => app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) { w.setOpacity(0); w.setIgnoreMouseEvents(true); w.setFocusable(false); } }).catch(() => {});
  for (let i = 0; i < 20; i++) { await hide(); await sleep(250); }
  const logFile = path.join(state, 'jarvis.log');
  const log = () => { try { return fs.readFileSync(logFile, 'utf8'); } catch { return ''; } };
  const at = (line) => Number(/\+\s*(\d+)ms\]/.exec(line)[1]);
  return {
    app, log,
    mark: () => log().length,
    play: (file) => fs.appendFileSync(feed, JSON.stringify({ wav: file }) + '\n'),
    /** The first log line after `from` that matches, with its time (ms since the app started). */
    async wait(re, from, timeout = 15000) {
      const t = Date.now();
      while (Date.now() - t < timeout) {
        const line = log().slice(from).split('\n').find((l) => re.test(l));
        if (line) return { line, at: at(line) };
        await sleep(50);
      }
      return null;
    },
    lines: (re, from, to) => log().slice(from, to).split('\n').filter((l) => re.test(l)),
  };
}

async function run(mode, clips, pauses) {
  console.log(`\nEND OF SPEECH: ${mode.toUpperCase()}`);
  const state = fs.mkdtempSync(path.join(os.tmpdir(), `jarvis-turn-e2e-${mode}-`));
  const wake = path.join(state, 'wake.wav');
  execFileSync('say', ['-v', 'Daniel', '-o', wake, '--file-format=WAVE', '--data-format=LEI16@16000', 'Jarvis, wake up.']);
  const a = await launch(mode, state);
  const result = { mode, finished: [], pauses: [] };
  try {
    ok('the speech sidecar hears the feed', await a.wait(/ears: feed: hearing files/, 0, 20000));
    let m = a.mark();
    a.play(wake);
    ok('"Jarvis, wake up" wakes it', await a.wait(/listener: conversation mode on/, m, 15000));
    if (mode === 'smart') {
      const ready = await a.wait(/turn: smart end of speech ready|turn: .*(unavailable|failed)/, 0, 60000);
      ok('the end-of-speech model starts on waking', ready && /ready/.test(ready.line), ready && ready.line.replace(/^\[[^\]]*\]\s*/, ''));
      const dl = a.lines(/turn: (downloading|end-of-speech model downloaded)/, 0);
      if (dl.length) ok('the model was downloaded once and verified', dl.some((l) => /verified/.test(l)), dl.length + ' log lines');
    }
    await sleep(2500);

    for (const c of clips) {
      m = a.mark();
      a.play(c.file);
      const end = await a.wait(new RegExp(`feed: end ${path.basename(c.file).replace(/[.]/g, '\\.')}`), m, 30000);
      const cmd = await a.wait(/listener: command '/, m, 15000);
      const reply = cmd && await a.wait(/tts: muted, not saying|brain error/, a.log().indexOf(cmd.line), 15000);
      const speechEnd = end ? end.at - c.quiet * 1000 : NaN;
      const r = { clip: path.basename(c.file), said: cmd && /command '(.*)'/.exec(cmd.line)[1], command: cmd ? cmd.at - speechEnd : null, reply: reply ? reply.at - speechEnd : null,
        how: (a.lines(/listener: (finished|pause for thought|still a pause|smart end of speech failed)/, m)[0] || '').replace(/^\[[^\]]*\]\s*listener: /, '') };
      result.finished.push(r);
      console.log(`    ${r.clip}: command ${r.command} ms, reply ${r.reply} ms after the speech ended — "${r.said}" ${r.how ? `[${r.how}]` : ''}`);
      await sleep(2000);
    }
    for (const p of pauses) {
      m = a.mark();
      a.play(p.file);
      await a.wait(new RegExp(`feed: end ${path.basename(p.file).replace(/[.]/g, '\\.')}`), m, 40000);
      await sleep(4000);
      const sent = a.lines(/listener: command '/, m).map((l) => /command '(.*)'/.exec(l)[1]);
      result.pauses.push({ name: p.name, sent });
      console.log(`    ${p.name}: sent ${sent.length} command(s): ${sent.map((s) => `"${s}"`).join(', ')}`);
      await sleep(1500);
    }
  } finally {
    await a.app.close().catch(() => {});
  }
  return result;
}

const median = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

const which = process.argv[2] || 'both';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-turn-clips-'));
const clipFiles = [1, 2, 3].map((n) => path.join(FIX, `finished-${n}.wav`));
if (process.env.TURN_CLIPS) for (const f of fs.readdirSync(process.env.TURN_CLIPS).filter((f) => f.endsWith('.wav')).sort()) clipFiles.push(path.join(process.env.TURN_CLIPS, f));
// Each clip gets 2.5 s of a quiet room after it, so the timer has room to run out inside the clip.
const clips = clipFiles.map((f, i) => {
  const s = join(readWav(f), room(2.5));
  return { file: writeWav(path.join(work, `c${String(i).padStart(2, '0')}-${path.basename(f)}`), s), quiet: trailingQuiet(s) };
});
const pauses = [
  { name: 'unfinished-3 + 2.0 s pause + finished-3', file: writeWav(path.join(work, 'pause-a.wav'), join(readWav(`${FIX}/unfinished-3.wav`), room(2.0), readWav(`${FIX}/finished-3.wav`), room(2.5))), parts: 2 },
  { name: 'unfinished-1 + 1.8 s pause + finished-2', file: writeWav(path.join(work, 'pause-b.wav'), join(readWav(`${FIX}/unfinished-1.wav`), room(1.8), readWav(`${FIX}/finished-2.wav`), room(2.5))), parts: 2 },
];

if (!EARS) { console.log('No speech sidecar: run npm run ears first.'); process.exit(1); }
console.log(`Speech sidecar: ${path.relative(ROOT, EARS)}; ${clips.length} finished clips, ${pauses.length} with a pause for thought.`);
const results = [];
for (const mode of which === 'both' ? ['timer', 'smart'] : [which]) results.push(await run(mode, clips, pauses));

console.log('\nSUMMARY');
for (const r of results) {
  const cmds = r.finished.map((f) => f.command), replies = r.finished.map((f) => f.reply);
  console.log(`  ${r.mode.padEnd(5)}: command median ${median(cmds)} ms (min ${Math.min(...cmds.filter((x) => x != null))}, max ${Math.max(...cmds.filter((x) => x != null))}), reply median ${median(replies)} ms after the speech ended; ${r.finished.filter((f) => f.command == null).length} missed`);
  for (const p of r.pauses) console.log(`         ${p.name}: ${p.sent.length === 1 ? 'kept as one command' : `cut into ${p.sent.length}`}`);
}
const smart = results.find((r) => r.mode === 'smart'), timer = results.find((r) => r.mode === 'timer');
if (smart) {
  ok('smart: every finished clip was sent', smart.finished.every((f) => f.command != null));
  ok('smart: every pause for thought was kept as one command', smart.pauses.every((p) => p.sent.length === 1));
  // Nothing cut off: each command ends on the same word as the timer's, which waited long enough to hear it all.
  const last = (t) => (t || '').trim().split(/\s+/).pop();
  const cut = smart.finished.filter((f, i) => timer && timer.finished[i].said && last(f.said) !== last(timer.finished[i].said));
  ok('smart: the whole sentence was sent each time (nothing cut off)', !cut.length, cut.map((f) => `"${f.said}"`).join(', '));
}
if (smart && timer) {
  const saved = median(timer.finished.map((f) => f.command)) - median(smart.finished.map((f) => f.command));
  ok(`smart replies sooner than the timer (median ${saved} ms sooner)`, saved > 300);
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
