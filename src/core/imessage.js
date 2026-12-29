// Talk to JARVIS from your iPhone over iMessage. Polls the Messages database on this Mac
// (~/Library/Messages/chat.db, opened read-only) for new texts in the one-to-one chat with the
// user's own handles, and answers through the Messages app. Reading chat.db needs Full Disk Access.
//
// Security: only one-to-one chats with a handle in imessageHandles reach the brain. Every other
// sender, and every group chat, is ignored. With no handles set, nothing is read at all.
//
// The cleanest setup is a separate Apple ID for the Mac, which the user texts from their phone.
// When the Mac and the phone share an Apple ID, the user's texts land in their chat with themselves,
// some marked "sent by me", and so do JARVIS's own replies. Every reply therefore ends with an
// invisible marker and is remembered, and neither is ever read back as a command: no reply loops.
const fs = require('fs');
const os = require('os');
const path = require('path');
const EventEmitter = require('events');
const { log, run, which } = require('./util');

const DB = path.join(os.homedir(), 'Library', 'Messages', 'chat.db');
const POLL_MS = 3000;
const RETRY_MS = 60000;          // chat.db unreadable (no Full Disk Access): look again this often, quietly
const MARKER = '⁣';         // INVISIBLE SEPARATOR at the end of every reply: JARVIS wrote this
const ECHO_MS = 10 * 60000;      // a reply that comes back this long after it went out is still JARVIS's
const DUPLICATE_MS = 30000;      // the same text twice this quickly: one text seen as sent and as received
const ONE_TO_ONE = 45;           // chat.style of a chat with one person (43 is a group)

// New texts since a ROWID. Tapbacks, edits and group events (associated_message_type, item_type) are left out.
const NEW_ROWS = (after) => `SELECT m.ROWID AS id, m.is_from_me AS fromMe, m.text AS text, hex(m.attributedBody) AS body,
  h.id AS sender, c.chat_identifier AS chat, c.style AS style
  FROM message m JOIN chat_message_join j ON j.message_id = m.ROWID JOIN chat c ON c.ROWID = j.chat_id
  LEFT JOIN handle h ON h.ROWID = m.handle_id
  WHERE m.ROWID > ${after} AND m.associated_message_type = 0 AND m.item_type = 0 ORDER BY m.ROWID LIMIT 50;`;

// Sends argv[2] to argv[1] through the first iMessage account. The text is passed as an argument,
// never put into the script, so nothing in it can run as AppleScript or shell.
const SEND_SCRIPT = `on run argv
  tell application "Messages"
    set acct to missing value
    repeat with a in accounts
      try
        if service type of a is iMessage and enabled of a then
          set acct to contents of a
          exit repeat
        end if
      end try
    end repeat
    if acct is missing value then error "no iMessage account is signed in"
    send (item 2 of argv) to participant (item 1 of argv) of acct
  end tell
end run`;

// The handles of the iMessage accounts signed in on this Mac, one per line ("E:me@icloud.com").
const ACCOUNTS_SCRIPT = `tell application "Messages"
  set out to ""
  repeat with a in accounts
    try
      if service type of a is iMessage and enabled of a then set out to out & description of a & linefeed
    end try
  end repeat
  return out
end tell`;

/** "+1 (604) 999-3478", "16049993478" and "6049993478" are one number; emails ignore case. */
function sameHandle(a, b) {
  const x = String(a || '').trim().toLowerCase(), y = String(b || '').trim().toLowerCase();
  if (!x || !y) return false;
  if (x.includes('@') || y.includes('@')) return x === y;
  const dx = x.replace(/\D/g, ''), dy = y.replace(/\D/g, '');
  if (dx.length < 7 || dy.length < 7) return false;
  const [short, long] = dx.length <= dy.length ? [dx, dy] : [dy, dx];
  return short === long || (short.length >= 10 && long.endsWith(short));
}

/**
 * The text of a message whose `text` column is empty (newer macOS keeps it only in attributedBody,
 * an archived NSAttributedString). The string follows the NSString class name: a '+' tag, its
 * length (one byte, or 0x81 and two bytes, or 0x82 and four, little-endian), then UTF-8.
 */
function textFromBody(buf) {
  try {
    if (!buf || !buf.length) return '';
    const at = buf.indexOf('NSString');
    if (at < 0) return '';
    let i = buf.indexOf(0x2b, at + 8);
    if (i < 0 || i > at + 20) return '';
    i++;
    let len = buf[i++];
    if (len === 0x81) { len = buf.readUInt16LE(i); i += 2; } else if (len === 0x82) { len = buf.readUInt32LE(i); i += 4; }
    if (!(len > 0) || i + len > buf.length) return '';
    return buf.toString('utf8', i, i + len);
  } catch { return ''; }
}

const norm = (t) => String(t || '').replace(/[⁣￼]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Whether a new row from chat.db is the user talking to JARVIS: the text, or '' to ignore it.
 * sameAppleId: the Mac signs in to iMessage as the user, so their texts can be marked "sent by me".
 */
function fromUser(row, { handles, sameAppleId }) {
  if (!row || Number(row.style) !== ONE_TO_ONE) return '';
  if (!handles.some((h) => sameHandle(h, row.chat))) return '';
  if (Number(row.fromMe)) { if (!sameAppleId) return ''; } else if (!handles.some((h) => sameHandle(h, row.sender))) return '';
  const raw = row.text || textFromBody(row.body ? Buffer.from(String(row.body), 'hex') : null);
  if (String(raw).includes(MARKER)) return '';     // one of JARVIS's own replies
  return String(raw).replace(/￼/g, '').trim();
}

/** osascript's arguments to send a reply: the script, then the handle and the text as plain data. */
function sendArgs(handle, text) {
  return ['-e', SEND_SCRIPT, String(handle), String(text).trim().slice(0, 4000) + MARKER];
}

class IMessage extends EventEmitter {
  constructor(cfg, orch, { db = DB, sqlite = which('sqlite3') || '/usr/bin/sqlite3' } = {}) {
    super();
    this.cfg = cfg;
    this.orch = orch;
    this.db = db;
    this.sqlite = sqlite;
    this.handles = (cfg.imessageHandles || []).filter(Boolean);
    this.sameAppleId = false;
    this.last = -1;
    this.sent = [];        // [normalised text, time] of recent replies, to know them when they come back
    this.seen = [];        // [normalised text, time] of recent texts taken, to take each only once
    this.queue = [];
    this.dispatching = false;
    this.status = 'off';
    this.blocked = false;
  }

  async start() {
    if (!this.handles.length || this.running) return;
    this.running = true;
    this.orch.on('imessage-reply', (chat, text) => this.reply(chat, text));
    const r = await run('/usr/bin/osascript', ['-e', ACCOUNTS_SCRIPT], { timeout: 20000 });
    const mine = r.out.split('\n').map((l) => l.trim().replace(/^[A-Z]:/, '')).filter(Boolean);
    this.sameAppleId = mine.some((m) => this.handles.some((h) => sameHandle(h, m)));
    log(`imessage: signed in as ${mine.length ? mine.join(', ') : 'unknown'}${this.sameAppleId ? ' (the user\'s own Apple ID, self-chat mode)' : ''}; answering ${this.handles.length} handle(s)`);
    this.loop();
  }

  setStatus(s) { if (s !== this.status) { this.status = s; this.emit('status', s); } }

  async loop() {
    while (this.running) {
      await this.check();
      await new Promise((r) => { this.timer = setTimeout(r, this.blocked ? RETRY_MS : POLL_MS); });
    }
  }

  /** chat.db unchanged since the last look: nothing to read (saves starting sqlite every 3 s). */
  changed() {
    let stamp = '';
    for (const f of [this.db, this.db + '-wal']) { try { stamp += fs.statSync(f).mtimeMs; } catch {} }
    if (stamp && stamp === this.stamp && !this.blocked) return false;
    this.stamp = stamp;
    return true;
  }

  async query(sql) {
    const r = await run(this.sqlite, ['-readonly', '-json', this.db, sql], { timeout: 15000 });
    if (r.code !== 0) {
      const denied = /authori[sz]ation denied|not permitted/i.test(r.err);
      if (!this.blocked) log(denied ? `imessage: cannot read ${this.db}. Give JARVIS Full Disk Access (System Settings, Privacy & Security, Full Disk Access), then restart it.` : `imessage: reading messages failed: ${r.err.trim().slice(0, 160)}`);
      this.blocked = true;
      this.setStatus(denied ? 'needs Full Disk Access' : 'cannot read messages');
      return null;
    }
    if (this.blocked) log('imessage: reading messages again');
    this.blocked = false;
    this.setStatus('on');
    try { return r.out.trim() ? JSON.parse(r.out) : []; } catch { return []; }
  }

  /** One look at chat.db: anything new from the user becomes a turn. */
  async check() {
    if (!this.changed()) return;
    if (this.last < 0) {
      // Start from now: texts from before JARVIS started are not replayed.
      const rows = await this.query('SELECT IFNULL(MAX(ROWID), 0) AS id FROM message;');
      if (rows) this.last = Number(rows[0] && rows[0].id) || 0;
      return;
    }
    const rows = await this.query(NEW_ROWS(Math.floor(this.last)));
    for (const row of rows || []) {
      this.last = Math.max(this.last, Number(row.id) || 0);
      const text = fromUser(row, this);
      if (!text) continue;
      if (this.isEcho(text)) { log('imessage: skipped one of my own replies'); continue; }
      if (this.isDuplicate(text)) continue;
      log(`imessage: text '${text.slice(0, 80)}'`);
      this.enqueue(row.chat, text);
    }
  }

  /** A reply JARVIS sent, seen again in the self-chat. Each sent reply is matched once. */
  isEcho(text) {
    const now = Date.now(), t = norm(text);
    this.sent = this.sent.filter(([, at]) => now - at < ECHO_MS);
    const i = this.sent.findIndex(([s]) => s === t);
    if (i < 0) return false;
    this.sent.splice(i, 1);
    return true;
  }

  isDuplicate(text) {
    const now = Date.now(), t = norm(text);
    this.seen = this.seen.filter(([, at]) => now - at < DUPLICATE_MS);
    if (this.seen.some(([s]) => s === t)) return true;
    this.seen.push([t, now]);
    return false;
  }

  enqueue(chat, text) { this.queue.push([chat, text]); this.dispatch(); }

  // Waits for JARVIS to be free, checking every half second, but only while messages are waiting.
  dispatch() {
    if (this.queue.length && !this.ticker) this.ticker = setInterval(() => this.dispatch(), 500);
    else if (!this.queue.length && this.ticker) { clearInterval(this.ticker); this.ticker = null; }
    // A turn that was cancelled never answers; don't let it hold the queue for ever.
    if (this.dispatching && Date.now() - this.dispatchedAt > 180000) this.dispatching = false;
    if (this.dispatching || !this.queue.length || !this.orch.isIdle) return;
    const [chat, text] = this.queue.shift();
    this.dispatching = true;
    this.dispatchedAt = Date.now();
    this.orch.handle(text, { kind: 'imessage', chat });
  }

  reply(chat, text) {
    this.dispatching = false;
    const t = String(text || '').trim();
    if (t) this.send(chat, t);
  }

  async send(handle, text) {
    if (!this.handles.some((h) => sameHandle(h, handle))) { log('imessage: not sending to a handle that is not the user\'s'); return false; }
    const args = sendArgs(handle, text);
    this.sent.push([norm(args[3]), Date.now()]);
    if (this.sent.length > 30) this.sent.shift();
    const r = await run('/usr/bin/osascript', args, { timeout: 30000 });
    if (r.code !== 0) log(`imessage: send failed: ${r.err.trim().slice(0, 160)}`);
    return r.code === 0;
  }

  stop() { this.running = false; clearTimeout(this.timer); clearInterval(this.ticker); this.ticker = null; }
}

module.exports = IMessage;
module.exports.sameHandle = sameHandle;
module.exports.textFromBody = textFromBody;
module.exports.fromUser = fromUser;
module.exports.sendArgs = sendArgs;
module.exports.MARKER = MARKER;
module.exports.SEND_SCRIPT = SEND_SCRIPT;
