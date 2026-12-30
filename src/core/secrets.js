// Keys and tokens at rest: AES-256-GCM with a master key that the OS keeps.
//   macOS    the login Keychain (service "Jarvis", account "jarvis-master-key")
//   Windows  DPAPI, current user (the protected key in STATE_DIR/master-key.dpapi)
//   Linux    STATE_DIR/master-key, readable by the user only
// Values are stored as "enc2:<base64 iv|tag|ciphertext>". "enc:" values were Electron safeStorage's,
// which can't be read without Electron: they read as empty, and the key is entered again.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

let master = null, warned = false;

function stateDir() { return require('./config').STATE_DIR; }

function fromOs() {
  if (process.platform === 'darwin') {
    const args = ['-s', 'Jarvis', '-a', 'jarvis-master-key'];
    try { return Buffer.from(execFileSync('/usr/bin/security', ['find-generic-password', ...args, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(), 'hex'); } catch {}
    const k = crypto.randomBytes(32);
    execFileSync('/usr/bin/security', ['add-generic-password', ...args, '-w', k.toString('hex'), '-U'], { stdio: 'ignore' });
    return k;
  }
  if (process.platform === 'win32') {
    const file = path.join(stateDir(), 'master-key.dpapi');
    const ps = (script) => execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `Add-Type -AssemblyName System.Security; ${script}`], { encoding: 'utf8', windowsHide: true }).trim();
    if (fs.existsSync(file)) return Buffer.from(ps(`[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String('${fs.readFileSync(file, 'utf8').trim()}'), $null, 'CurrentUser'))`), 'base64');
    const k = crypto.randomBytes(32);
    fs.mkdirSync(stateDir(), { recursive: true });
    fs.writeFileSync(file, ps(`[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Convert]::FromBase64String('${k.toString('base64')}'), $null, 'CurrentUser'))`));
    return k;
  }
  const file = path.join(stateDir(), 'master-key');
  if (fs.existsSync(file)) return Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex');
  const k = crypto.randomBytes(32);
  fs.mkdirSync(stateDir(), { recursive: true });
  fs.writeFileSync(file, k.toString('hex'), { mode: 0o600 });
  return k;
}

function key() {
  if (master) return master;
  // Tests set their own key, so they never touch the real keychain.
  if (process.env.JARVIS_TEST_MASTER_KEY) return (master = crypto.createHash('sha256').update(process.env.JARVIS_TEST_MASTER_KEY).digest());
  master = fromOs();
  if (master.length !== 32) throw new Error('the master key is damaged');
  return master;
}

function encrypt(v) {
  if (!v) return v;
  try {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv);
    const ct = Buffer.concat([c.update(String(v), 'utf8'), c.final()]);
    return 'enc2:' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
  } catch { return ''; }   // never store a key in the clear
}

function decrypt(v) {
  if (typeof v !== 'string') return v;
  if (v.startsWith('enc:')) {
    if (!warned) { warned = true; try { require('./util').log('secrets: keys saved by the old Electron app can\'t be read; enter them again in Settings'); } catch {} }
    return '';
  }
  if (!v.startsWith('enc2:')) return v;
  try {
    const b = Buffer.from(v.slice(5), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch { return ''; }
}

module.exports = { encrypt, decrypt };
