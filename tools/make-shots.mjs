// Takes the README and website screenshots from the HUD's demo mode.
// Writes docs/screenshots/{home,agents,mesh,memory,sessions,settings,connections}.png in one theme,
// and docs/screenshots/themes/<theme>.png (half size) for the theme gallery.
//
//   node tools/make-shots.mjs [theme]      (needs Google Chrome; macOS sips for the gallery)
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assistantsEvent } from './demo-data.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const THEME = process.argv[2] || 'jarvis';
const GALLERY = [['jarvis', 'dark'], ['glass', 'dark'], ['volt', 'dark'], ['stark', 'dark'], ['neon', 'dark'], ['aurora', 'dark'],
  ['paper', 'light'], ['clay', 'light'], ['brutalist', 'light'], ['neopop', 'dark'], ['swiss', 'light'], ['retro', 'dark']];
const W = 1440, H = 900;

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1, colorScheme: 'dark' });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

/** Opens the HUD in demo mode with Running now and the chat unfolded, and a busy moment on it. */
const open = async (theme = THEME, mode = 'dark') => {
  await page.goto(`file://${ROOT}/src/renderer/hud/index.html?demo=1&tour=1&theme=${theme}&mode=${mode}`);
  await page.evaluate(() => { localStorage.setItem('hud.runOpen', '1'); localStorage.setItem('hud.chatOpen', '1'); });
  await page.reload();
  await page.waitForTimeout(3500);
  await page.evaluate((agents) => {
    const h = window.hud;
    h.event(agents);
    h.event({ type: 'stats', brainModel: 'claude code sonnet', effort: 'medium', brainReady: true, tts: 'Kokoro', telegram: '@my_jarvis_bot', agents: ['Checking your Gmail for anything that needs a reply'] });
    h.event({ type: 'ext', skills: [], markets: [], mcp: [{ name: 'claude.ai Gmail', status: 'connected' }, { name: 'claude.ai Google Calendar', status: 'connected' }, { name: 'playwright', status: 'connected' }, { name: 'linear', status: 'needs auth' }] });
    h.event({ type: 'sessions', data: [
      { id: 'a', kind: 'claude', name: 'web-app', cwd: '~/Projects/web-app', status: 'working', ago: '12s', last: 'Running the test suite, 42 of 60 passed' },
      { id: 'b', kind: 'claude', name: 'api-server', cwd: '~/Projects/api', status: 'idle', ago: '4m', last: 'Build finished' }] });
    h.event({ type: 'state', state: 'speaking' });
    h.event({ type: 'tool', name: 'mcp__claude_ai_Gmail__search_threads', summary: 'is:unread newer_than:1d' });
    h.event({ type: 'transcript', text: 'what are my sessions doing', final: true });
    h.event({ type: 'reply', text: 'Two are busy, sir. The web app is running its tests and the API server is mid-build.' });
  }, assistantsEvent());
  await page.waitForTimeout(1200);
};
const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const view = async (v) => { await page.click(`#nav a[data-view="${v}"]`); await page.waitForTimeout(1200); };
const node = (label) => page.evaluate((l) => [...document.querySelectorAll('#crew .mate')].find((m) => m.textContent.includes(l)).dispatchEvent(new MouseEvent('click', { bubbles: true })), label);

await open();
await shot('home');
await page.click('#apps .app[data-app="mcp"]');
await page.waitForTimeout(600);
await shot('connections');
await open();
await node('MESH');
await page.waitForTimeout(1800);
await shot('mesh');
for (const v of ['agents', 'memory', 'sessions', 'settings']) { await open(); await view(v); await shot(v); }

const gallery = path.join(OUT, 'themes');
fs.mkdirSync(gallery, { recursive: true });
for (const [theme, mode] of GALLERY) {
  await page.emulateMedia({ colorScheme: mode });
  await open(theme, mode);
  const file = path.join(gallery, `${theme}.png`);
  await page.screenshot({ path: file });
  execFileSync('sips', ['-Z', String(W / 2), file], { stdio: 'ignore' });
}
await browser.close();
if (errors.length) { console.error('page errors:\n' + errors.join('\n')); process.exitCode = 1; }
console.log('screenshots in', OUT);
