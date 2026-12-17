// The app with an assistant on a Reactor agent, end to end: runs the development build (no ./build.sh needed)
// with a throwaway state folder, muted audio and the fake microphone, so it never touches your own setup.
// The agent runs on the fake ACP harness. Checks a typed turn, an approval card answered with a typed "yes",
// a casual "okay…" that must not approve, and Settings › Harnesses.
//
//   npm run test:reactor-app
import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..');
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-reactor-app-'));
let failed = 0;
fs.writeFileSync(path.join(state, 'config.json'), JSON.stringify({ onboarded: true, userName: 'Tester', assistant: 'jarvis', ttsEngine: 'native', voiceMuted: true,
  assistantSettings: { jarvis: { brainProvider: 'reactor', reactorAgent: 'friday' } } }));
fs.writeFileSync(path.join(state, 'reactor.json'), JSON.stringify({ harnesses: { fake: { acp: [process.execPath, ROOT + '/src/reactor/testing/fakes/acp-agent.js'], label: 'Fake agent' } }, profiles: { q: { harness: 'fake', access: 'cli' } }, agents: { friday: { profile: 'q' } } }));
const app = await electron.launch({ executablePath: ROOT + '/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron', args: [ROOT], cwd: ROOT,
  env: { ...process.env, JARVIS_STATE_DIR: state, JARVIS_TEST_MUTE: '1', JARVIS_EARS_BIN: ROOT + '/test/fake-ears.js', JARVIS_FAKE_EARS_LOG: path.join(state, 'ears.jsonl'), JARVIS_TEST_AUTOHIDE_MS: '600000', JARVIS_TEST_AWAKE: '1' }, timeout: 30000 });
const ok = (name, v) => { if (!v) failed++; console.log(`${v ? '✓' : '✗'} ${name}`); };
try {
  let hud = null;
  for (let i = 0; i < 40 && !hud; i++) { for (const w of app.windows()) if ((await w.url()).includes('hud')) hud = w; if (!hud) await new Promise((r) => setTimeout(r, 500)); }
  ok('the HUD opened', !!hud);
  await hud.waitForTimeout(4000);
  const brainLine = await hud.textContent('#agent-line').catch(() => '');
  ok(`the agent card shows the brain (${brainLine.trim()})`, /reactor|friday/i.test(brainLine));
  await hud.fill('#ask-input', 'ping'); await hud.press('#ask-input', 'Enter');
  await hud.waitForFunction(() => /pong/.test(document.body.innerText), null, { timeout: 15000 }).then(() => ok('a typed turn is answered by the harness agent ("pong")', true), () => ok('a typed turn is answered', false));
  await hud.fill('#ask-input', 'tool'); await hud.press('#ask-input', 'Enter');
  await hud.waitForSelector('#approval:not([hidden])', { timeout: 15000 }).then(() => ok('the approval card appears', true), () => ok('the approval card appears', false));
  ok(`it says who asks and what (${(await hud.textContent('#approval')).replace(/\s+/g, ' ').trim().slice(0, 80)})`, /Friday/.test(await hud.textContent('#appr-who')) && /notes\.txt/.test(await hud.textContent('#appr-title')));
  // A new request isn't an answer: it interrupts the turn (as any new request does), and nothing is approved.
  await hud.fill('#ask-input', "okay, what's the weather?"); await hud.press('#ask-input', 'Enter');
  await hud.waitForTimeout(1500);
  ok('"okay, what\'s the weather?" approves nothing', !/approval: allowed/.test(fs.readFileSync(path.join(state, 'jarvis.log'), 'utf8')));
  await hud.fill('#ask-input', 'tool'); await hud.press('#ask-input', 'Enter');
  await hud.waitForSelector('#approval:not([hidden])', { timeout: 15000 }).then(() => ok('asked again, the card is back', true), () => ok('asked again, the card is back', false));
  await hud.fill('#ask-input', 'yes'); await hud.press('#ask-input', 'Enter');
  await hud.waitForFunction(() => /\ballowed\b/.test(document.querySelector('#reply')?.innerText || document.body.innerText), null, { timeout: 15000 }).then(() => ok('a typed "yes" approves it and the turn finishes ("allowed")', true), () => ok('typed yes approves', false));
  ok('the card is gone', await hud.evaluate(() => document.getElementById('approval').hidden));
  await hud.click('#nav a[data-view="settings"]'); await hud.waitForTimeout(700);
  await hud.click('#setnav [data-section="harnesses"]');
  await hud.waitForFunction(() => document.querySelectorAll('#rx-harnesses li').length >= 9, null, { timeout: 20000 }).then(() => ok('Settings › Harnesses lists the harnesses (8 built-in + the fake)', true), () => ok('harnesses listed', false));
  ok(`it lists the agent (${(await hud.textContent('#rx-agents')).trim().slice(0, 50)})`, /Friday/.test(await hud.textContent('#rx-agents')));
  const log = fs.readFileSync(path.join(state, 'jarvis.log'), 'utf8');
  ok('no errors in the log', !/uncaught|TypeError|ReferenceError/i.test(log));
} finally { await app.close(); fs.rmSync(state, { recursive: true, force: true }); }
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exitCode = failed ? 1 : 0;
