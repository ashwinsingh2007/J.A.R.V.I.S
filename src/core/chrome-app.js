// Opens the Jarvis window: Google Chrome in app mode (its own window, no tabs or address bar), on macOS
// and Windows. Without Chrome: Microsoft Edge in app mode on Windows (no Gemini Nano there, so the
// frontline needs an API), else the default browser, where the page asks for Chrome.
//
// It uses the person's own Chrome profile, so Chrome's built-in AI (Gemini Nano), once downloaded,
// serves Jarvis too, and the mic permission for the page is kept.
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { log } = require('./util');

function candidates() {
  const env = process.env;
  if (process.platform === 'darwin') {
    const apps = ['/Applications', path.join(require('os').homedir(), 'Applications')];
    return [
      ...apps.map((a) => ({ kind: 'chrome', bin: path.join(a, 'Google Chrome.app/Contents/MacOS/Google Chrome') })),
      ...apps.map((a) => ({ kind: 'edge', bin: path.join(a, 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge') })),
    ];
  }
  if (process.platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    return [
      ...roots.map((r) => ({ kind: 'chrome', bin: path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe') })),
      ...roots.map((r) => ({ kind: 'edge', bin: path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe') })),
    ];
  }
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'].map((bin) => ({ kind: /chromium/.test(bin) ? 'chromium' : 'chrome', bin }));
}

/** The browser to use: { kind: 'chrome' | 'edge' | 'chromium', bin } or null. JARVIS_BROWSER overrides. */
function find() {
  if (process.env.JARVIS_BROWSER) return { kind: 'custom', bin: process.env.JARVIS_BROWSER };
  return candidates().find((c) => { try { return fs.statSync(c.bin).isFile(); } catch { return false; } }) || null;
}

/**
 * Jarvis installed as a Chrome app (from the page's Install offer) has its own Dock and taskbar icon.
 * Chrome names an installed app by its manifest id (here the start URL): the first 16 bytes of its
 * SHA-256, in hex, with 0-f written as a-p.
 */
function appId(port) {
  const hex = require('crypto').createHash('sha256').update(`http://127.0.0.1:${port}/`).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}
function chromeData() {
  const home = require('os').homedir();
  if (process.platform === 'darwin') return path.join(home, 'Library/Application Support/Google/Chrome');
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/User Data');
  return path.join(home, '.config/google-chrome');
}
/** The Chrome profile that has Jarvis installed as an app, or null. */
function installedProfile(id) {
  const root = chromeData();
  let dirs = [];
  try { dirs = fs.readdirSync(root).filter((d) => d === 'Default' || /^Profile \d+$/.test(d)); } catch { return null; }
  return dirs.find((d) => { try { return fs.statSync(path.join(root, d, 'Web Applications', 'Manifest Resources', id)).isDirectory(); } catch { return false; } }) || null;
}

function open(url) {
  if (process.env.JARVIS_NO_BROWSER) { log(`window: not opened (JARVIS_NO_BROWSER); ${url.replace(/t=[^&]+/, 't=…')}`); return null; }
  const b = find();
  if (!b) {
    log('window: no Chrome or Edge found; opening the default browser');
    const cmd = process.platform === 'darwin' ? ['/usr/bin/open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
    execFile(cmd[0], cmd[1], () => {});
    return { kind: 'default' };
  }
  log(`window: opening in ${b.kind} app mode`);
  const port = Number((url.match(/:(\d+)\//) || [])[1]);
  const id = b.kind === 'chrome' && port ? appId(port) : '';
  const profile = id ? installedProfile(id) : null;
  const args = profile
    // The installed app: its own window and Dock icon, opened at the URL with the token.
    ? [`--profile-directory=${profile}`, `--app-id=${id}`, `--app-launch-url-for-shortcuts-menu-item=${url}`, '--no-first-run', '--no-default-browser-check']
    : [`--app=${url}`, '--window-size=1280,860', '--no-first-run', '--no-default-browser-check'];
  if (profile) log(`window: opening the installed Jarvis app (${profile})`);
  const child = spawn(b.bin, args, { detached: true, stdio: 'ignore', windowsHide: false });
  child.on('error', (e) => log(`window: ${b.kind} failed to start: ${e.message}`));
  child.unref();
  return b;
}

module.exports = { find, open, candidates, appId, installedProfile };
