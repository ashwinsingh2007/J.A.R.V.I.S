// "Start Jarvis when I log in" (Settings › System): a launchd agent on macOS that starts the Jarvis
// server at login and brings it back if it crashes. Only the person's own switch in Settings turns it
// on or off; nothing here runs by itself. Logs go to ~/Library/Logs/Jarvis/server.log.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { paths } = require('./util');
const root = () => paths.root || path.resolve(__dirname, '..', '..');

const LABEL = 'com.jarvis.server';
const plistPath = () => path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const logDir = () => path.join(os.homedir(), 'Library', 'Logs', 'Jarvis');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const run = (args) => new Promise((resolve) => execFile('/bin/launchctl', args, { timeout: 10000 }, (err, out, e) => resolve({ ok: !err, text: String(e || out || (err && err.message) || '').trim() })));

function supported() { return process.platform === 'darwin'; }
function status() { return { supported: supported(), on: supported() && fs.existsSync(plistPath()), log: path.join(logDir(), 'server.log') }; }

/** A plain PATH for login time: node's folder, ~/.local/bin (claude), Homebrew and the system's. */
function cleanPath() {
  return [...new Set([path.dirname(process.execPath), path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'])].join(':');
}
/** The agent: node and server.js as they are now, the same PATH, no window at login. */
function plist() {
  const server = path.join(root(), 'src', 'core', 'server.js');
  const log = path.join(logDir(), 'server.log');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${esc(process.execPath)}</string><string>${esc(server)}</string><string>--no-window</string></array>
  <key>WorkingDirectory</key><string>${esc(root())}</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>${esc(cleanPath())}</string></dict>
  <key>RunAtLoad</key><true/>
  <!-- Back after a crash; not after a clean exit (another Jarvis already running, or a restart it handles itself). -->
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>AbandonProcessGroup</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>${esc(log)}</string>
  <key>StandardErrorPath</key><string>${esc(log)}</string>
</dict>
</plist>
`;
}

async function set(on) {
  if (!supported()) return { ...status(), message: 'Starting at login is set up on macOS only for now.' };
  const uid = process.getuid();
  if (on) {
    fs.mkdirSync(path.dirname(plistPath()), { recursive: true });
    fs.mkdirSync(logDir(), { recursive: true });
    fs.writeFileSync(plistPath(), plist());
    await run(['bootout', `gui/${uid}/${LABEL}`]);   // an older copy, if any
    // Loaded but not started now: Jarvis is already running; it starts by itself at the next login.
    const r = await run(['enable', `gui/${uid}/${LABEL}`]);
    return { ...status(), message: r.ok ? 'Jarvis will start when you log in.' : `Saved, but launchd said: ${r.text}` };
  }
  await run(['bootout', `gui/${uid}/${LABEL}`]);
  try { fs.unlinkSync(plistPath()); } catch {}
  return { ...status(), message: 'Jarvis won’t start at login any more.' };
}

module.exports = { status, set, plist, LABEL };
