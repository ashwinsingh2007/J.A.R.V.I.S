// The face: the HUD page (Three.js reactor). Main pushes events in with
// window.hud.event(...); the page posts messages back through the
// webkit.messageHandlers.jarvis shim in preload/hud.js.
//
// events: 'text' (typed command), 'action' (name, body), 'visible' (on: shown, not minimised and focused)
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const { BrowserWindow, ipcMain, screen } = require('electron');
const C = require('./config');
const { log } = require('./util');

const BOUNDS_FILE = path.join(C.STATE_DIR, 'window.json');

class HudWindow extends EventEmitter {
  /** hidden: started from the terminal; the page loads, but the window waits for show(). */
  constructor(theme = {}, { hidden = false, page = 'classic' } = {}) {
    super();
    this.ready = false;
    this.backlog = [];
    this.quitting = false;
    let bounds = { width: 1440, height: 900 };
    try {
      const b = JSON.parse(fs.readFileSync(BOUNDS_FILE, 'utf8'));
      // Only reuse saved bounds when they are still on a connected display.
      if (screen.getAllDisplays().some((d) => b.x >= d.bounds.x - 50 && b.x < d.bounds.x + d.bounds.width && b.y >= d.bounds.y - 50 && b.y < d.bounds.y + d.bounds.height)) bounds = b;
    } catch {}
    const live = page === 'live';
    // Jarvis Live: no title bar (a 48 px drag strip in the page), the desktop's frosted material behind it.
    const chrome = !live ? { backgroundColor: theme.background || '#03050d' }
      : process.platform === 'darwin'
        ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 }, vibrancy: 'under-window', visualEffectState: 'active', backgroundColor: '#00000000' }
        : { titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: theme.light ? '#141413' : '#f5f5f4', height: 48 }, backgroundMaterial: 'mica', backgroundColor: '#00000000' };
    this.win = new BrowserWindow({
      ...bounds,
      minWidth: live ? 900 : 1000, minHeight: live ? 600 : 650,
      title: live ? 'Jarvis' : 'J.A.R.V.I.S',
      ...chrome,
      show: false,
      // Throttled in the background (the default), so a hidden, minimised or covered HUD reports
      // document.hidden and stops drawing. Nothing that must keep running lives here: JARVIS's voice
      // and the music play in the audio window, and every timer that matters runs in main.
      webPreferences: { preload: path.join(__dirname, '..', 'preload', 'hud.js'), contextIsolation: true, sandbox: true, backgroundThrottling: true },
    });
    if (live) this.win.loadFile(path.join(__dirname, '..', 'renderer', 'live', 'index.html'), { query: { platform: process.platform } });
    else this.win.loadFile(path.join(__dirname, '..', 'renderer', 'hud', 'index.html'), { query: { theme: theme.theme || 'jarvis', mode: theme.mode || 'dark' } });
    if (!hidden) this.win.once('ready-to-show', () => this.win.show());
    // Tests: JARVIS_TEST_SHOTS = JSON [{ js, wait, file }]: run js in the page, wait ms, save a PNG.
    if (process.env.JARVIS_TEST_SHOTS) this.win.webContents.once('did-finish-load', async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      for (const s of JSON.parse(process.env.JARVIS_TEST_SHOTS)) {
        if (s.js) { const r = await this.win.webContents.executeJavaScript(s.js).catch((e) => `error: ${e.message}`); if (r !== undefined) log(`test shot: ${typeof r === 'string' ? r : JSON.stringify(r)}`); }
        await wait(s.wait || 1500);
        if (s.file) fs.writeFileSync(s.file, (await this.win.webContents.capturePage()).toPNG());
      }
      log('test shots: done');
    });
    this.win.webContents.on('did-start-loading', () => { this.ready = false; });
    // Links in the HUD open in the browser, never inside the app.
    this.win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) require('electron').shell.openExternal(url); return { action: 'deny' }; });
    this.win.webContents.on('will-navigate', (e) => e.preventDefault());
    const saveBounds = () => { if (!this.win.isFullScreen()) try { fs.writeFileSync(BOUNDS_FILE, JSON.stringify(this.win.getBounds())); } catch {} };
    this.win.on('resized', saveBounds);
    this.win.on('moved', saveBounds);
    // Closing the window keeps JARVIS running in the menu bar.
    this.win.on('close', (e) => { if (!this.quitting) { e.preventDefault(); this.win.hide(); } });
    // Whether the user is looking at the HUD, so what only feeds it can slow down while they aren't,
    // and the page itself stops drawing (in the background a window often still shows, partly covered).
    let was = null;
    const changed = () => setImmediate(() => {
      const on = this.visible;
      if (on === was) return;
      was = on;
      log(`hud: ${on ? 'awake' : 'asleep (in the background, minimised or hidden)'}`);
      this.send('window', { awake: on });
      this.emit('visible', on);
    });
    for (const ev of ['show', 'hide', 'minimize', 'restore', 'focus', 'blur']) this.win.on(ev, changed);

    ipcMain.on('hud', (e, msg) => {
      if (e.sender !== this.win.webContents || !msg || typeof msg.type !== 'string') return;
      if (msg.type === 'ready') {
        this.ready = true;
        for (const js of this.backlog) this.exec(js);
        this.backlog = [];
        this.send('window', { awake: this.visible });
      } else if (msg.type === 'text' && msg.text) {
        this.emit('text', String(msg.text));
      } else if (msg.type === 'action' && msg.name) {
        this.emit('action', String(msg.name), msg);
      }
    });
  }

  exec(js) { if (!this.win.isDestroyed()) this.win.webContents.executeJavaScript(js).catch(() => {}); }

  push(js) {
    if (this.ready) this.exec(js);
    else { this.backlog.push(js); if (this.backlog.length > 400) this.backlog.shift(); }
  }

  send(type, payload = {}) { this.push(`window.hud && window.hud.event(${JSON.stringify({ ...payload, type })});`); }
  sendRaw(type, data) { this.push(`window.hud && window.hud.event(${JSON.stringify({ type, data })});`); }

  /** Whether the user is looking at the HUD: shown, not minimised, and the focused window.
   *  JARVIS_TEST_AWAKE ignores focus, for tests driving a window in the background. */
  get visible() {
    return !this.win.isDestroyed() && this.win.isVisible() && !this.win.isMinimized() && (this.win.isFocused() || !!process.env.JARVIS_TEST_AWAKE);
  }

  show() { if (this.win.isMinimized()) this.win.restore(); this.win.show(); this.win.focus(); }
  toggleFullScreen() { this.show(); this.win.setFullScreen(!this.win.isFullScreen()); }
  destroy() { this.quitting = true; if (!this.win.isDestroyed()) this.win.destroy(); }
}

module.exports = HudWindow;
