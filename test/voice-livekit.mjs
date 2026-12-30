// End to end, the LiveKit voice: a Jarvis copy (its own state folder) with the LiveKit engine, a Chrome
// window whose microphone plays a recorded question, then: load → refresh → Live is off and the mic muted
// → Live on → the agent hears it → a transcript → the brain is asked → the spoken reply plays to the end
// (nothing in the window cuts it off). Fails if any step is missing.
//
//   npm run test:voice      (needs Google Chrome, ./setup.sh's voice stack and Claude Code; no other Jarvis
//                            may be running, as LiveKit's agent uses a fixed port)
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const WAV = path.join(ROOT, 'test', 'fixtures', 'what-is-two-plus-three.wav');
const PORT = 8699;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-voice-'));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ onboarded: true, webPort: PORT, liveEngine: 'livekit', liveTalk: true, wakeOff: true,
  liveStt: { provider: 'whisper' }, liveTts: { provider: 'kokoro', voice: 'bm_lewis' }, brainProvider: 'claude-code', liveFrontline: 'claude-code', userName: 'Test' }));

let logText = '';
const srv = spawn(process.execPath, ['src/core/server.js', '--no-window'], { cwd: ROOT, env: { ...process.env, JARVIS_STATE_DIR: dir, JARVIS_TEST_MASTER_KEY: 'k'.repeat(32) } });
srv.stdout.on('data', (d) => { logText += d; }); srv.stderr.on('data', (d) => { logText += d; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (re, ms, from = 0) => { const end = Date.now() + ms; while (Date.now() < end) { const m = logText.slice(from).match(re); if (m) return m; await wait(250); } return null; };
const steps = [];
const step = (name, ok) => { steps.push([name, !!ok]); console.log(`${ok ? '✓' : '✗'} ${name}`); };

let browser;
try {
  step('the agent is ready', await until(/voice: agent ready/, 60000));
  const token = fs.readFileSync(path.join(dir, 'web-token'), 'utf8').trim();
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${WAV}`, '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/?t=${token}`);
  await until(/page: room: microphone/, 20000);
  let mark = logText.length;
  await page.reload();
  await wait(4000);
  step('after a refresh, Live is off', JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')).liveTalk === false);
  step('after a refresh, a fresh agent joins for the new window', await until(/a fresh agent for its microphone/, 15000, mark));
  step('after a refresh, the mic is muted', await until(/page: room: microphone muted/, 15000, mark));
  mark = logText.length;
  await page.evaluate(() => window.webkit.messageHandlers.jarvis.postMessage({ type: 'action', name: 'live:save', patch: { liveTalk: true } }));
  step('Live on turns the mic on', await until(/LiveKit microphone on/, 10000, mark));
  step('the agent hears the person', await until(/agent: state user \w+ -> speaking/, 45000, mark));
  const turn = await until(/listener: turn '([^']*)'/, 20000, mark);
  step(`a transcript (${turn ? turn[1] : 'none'})`, turn && /two|2/.test(turn[1]) && /three|3/.test(turn[1]));
  step('the brain is asked', await until(/brain: asked '[^']*(two|2)[^']*'/i, 20000, mark));
  step('the agent starts speaking', await until(/agent: state agent \w+ -> speaking/, 30000, mark));
  const done = await until(/agent: state agent speaking -> listening/, 30000, mark);
  step('the reply plays to the end, not cut off by the window', done && !/barge-in stopped/.test(logText.slice(mark)));
} catch (e) { step(`no error (${e.message})`, false); }
finally {
  if (browser) await browser.close().catch(() => {});
  srv.kill('SIGTERM'); await wait(3000); try { srv.kill('SIGKILL'); } catch {}
  fs.rmSync(dir, { recursive: true, force: true });
}
const failed = steps.filter(([, ok]) => !ok);
console.log(failed.length ? `FAILED: ${failed.map(([n]) => n).join('; ')}` : 'voice (LiveKit): all steps passed');
process.exit(failed.length ? 1 : 0);
