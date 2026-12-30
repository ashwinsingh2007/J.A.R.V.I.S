// Background music, played by the Jarvis window (an <audio> element in the page). Stations:
//   instrumental – built-in calm radio streams + local "Office Lounge" tracks
//   popular      – most-voted stations for a country from radio-browser.info
//   favourite    – stations found by voice search ("play radio mirchi"), kept in config
//   YouTube      – the user's own playlist (cfg.ytPlaylist). The page plays it with the official
//                  YouTube IFrame Player API; this only keeps the list and checks links via oEmbed.
// Radio streams go through a tiny proxy on 127.0.0.1 that strips the ICY
// metadata and reports the song title; the same proxy serves the local tracks. The window turns the
// music down while Jarvis listens or speaks. The page reports back: playing, error, ended.
//
// events: 'change' (playing, station, title), 'stations'
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const C = require('./config');
const { log, paths } = require('./util');

const BUILT_IN = [
  { id: 'lofi', name: 'Lofi Beats', note: 'chill lo-fi instrumentals · radio', stream: 'https://stream.laut.fm/lofi' },
  { id: 'ambient', name: 'Ambient Sleeping Pill', note: 'soft ambient, no beats · radio', stream: 'https://radio.stereoscenic.com/asp-h' },
  { id: 'chillhop', name: 'Chillhop', note: 'instrumental hip-hop, café feel · radio', stream: 'https://streams.fluxfm.de/Chillhop/mp3-128/streams.fluxfm.de/' },
  { id: 'smoothjazz', name: 'Smooth Jazz', note: 'mostly instrumental jazz · radio', stream: 'https://smoothjazz.cdnstream1.com/2585_128.mp3' },
  { id: 'swissjazz', name: 'Radio Swiss Jazz', note: 'calm jazz, few vocals · radio', stream: 'https://stream.srg-ssr.ch/m/rsj/mp3_128' },
  { id: 'classical', name: 'Radio Swiss Classic', note: 'light classical · radio', stream: 'https://stream.srg-ssr.ch/m/rsc_de/mp3_128' },
  { id: 'lounge', name: 'Office Lounge', note: 'light jazz-pop instrumentals · on this Mac', stream: null },
].map((s) => ({ ...s, group: 'instrumental' }));

const CREDIT = 'Office Lounge music by Kevin MacLeod (incompetech.com), licensed under CC BY 4.0. Radio directory: radio-browser.info.';
const RB = 'https://de1.api.radio-browser.info/json/stations';

class Music extends EventEmitter {
  /** page: { send(cmd) } — tells the window to play, stop or change the volume. */
  constructor(cfg, page) {
    super();
    this.cfg = cfg;
    this.page = page;
    this.favourites = (cfg.radioFavourites || []).map((d) => ({ id: d.id, name: d.name, note: d.note || 'radio', stream: d.url, group: 'favourite' }));
    this.popular = [];
    this.stations = [];
    this.index = 0;
    this.playing = false;
    this.nowPlaying = '';
    this.baseVolume = cfg.musicVolume;
    this.playlist = [];
    this.track = 0;
    this.yt = (cfg.ytPlaylist || []).filter((v) => v && YT_ID.test(v.id));
    // The first shipped list (five AC/DC songs) saved unchanged: the new one, one song per artist.
    const OLD = 'eBlZbFQHtZc,pAgnJDJN4VA,v2AC41dglnM,l482T0yNkeo,Lo2qQmj0_h4,etAIpkdhU9Q,o1tj2zJ2Wvg,1w7OgIMMRc4,rY0WxgSXdEE,0UIB9Y4OFPs,lDK9QqIzhwk,btPJPFnesV4,CD-E-LDc384,y8OtzJtp-EM,tMDFv5m18Pw';
    if (this.yt.map((v) => v.id).join(',') === OLD) { this.yt = C.DEFAULTS.ytPlaylist.map((v) => ({ ...v })); C.save({ ytPlaylist: this.yt }); }
    this.ytPlaying = false;   // what the page last reported
    this.ytIndex = 0;
    this.ytActive = false;    // the playlist, not the radio, was played last: voice pause/next go to it
    this.rebuild();
    this.restore(cfg.musicStation);
    this.proxy = new IcyProxy((title) => {
      if (!this.playing || !title || title === this.nowPlaying) return;
      this.nowPlaying = title;
      this.emit('change');
    });
  }

  get current() { return this.stations[Math.min(this.index, this.stations.length - 1)]; }
  static get credit() { return CREDIT; }

  /** What the window reported: 'playing', 'error' (with a message) or 'ended'. */
  fromPage(ev, msg) {
    if (ev === 'playing') { log(`music: audio started (${this.current.name})`); this.ytActive = false; this.settle(true); }
    if (ev === 'error') { log(`music: ${this.current.name} error ${String(msg || '').slice(0, 120)}`); this.settle(false); if (!this.pendingResult && this.playing && !this.searching) { this.playing = false; this.emit('change'); } }
    if (ev === 'ended') this.advanceTrack();
  }
  settle(ok) { if (this.pendingResult) { const r = this.pendingResult; this.pendingResult = null; clearTimeout(this.watchdog); r(ok); } }

  toggle() { this.playing ? this.stop() : this.play(); }

  play(i, onResult) {
    this.ytActive = false;
    if (i !== undefined) this.index = ((i % this.stations.length) + this.stations.length) % this.stations.length;
    const st = this.current;
    this.nowPlaying = '';
    if (st.stream) {
      this.start(/\.m3u8(\?|$)/i.test(st.stream) ? st.stream : this.proxy.url(st.stream), st, onResult);
    } else {
      let files = [];
      try { files = fs.readdirSync(paths.music).filter((f) => f.toLowerCase().endsWith('.mp3')); } catch {}
      if (!files.length) { log(`music: no tracks in ${paths.music}`); onResult && onResult(false); return; }
      this.playlist = files.sort(() => Math.random() - 0.5).map((f) => path.join(paths.music, f));
      this.track = 0;
      this.start(this.proxy.fileUrl(this.playlist[0]), st, onResult);
      this.nowPlaying = path.basename(this.playlist[0], '.mp3');
    }
    this.playing = true;
    C.save({ musicStation: st.id });
    log(`music: playing ${st.name}`);
    this.emit('change');
  }

  start(url, st, onResult) {
    clearTimeout(this.watchdog);
    this.pendingResult = null;
    if (onResult) {
      this.pendingResult = onResult;
      // No audio within 10 s counts as a failure (no window open counts too).
      this.watchdog = setTimeout(() => {
        if (this.pendingResult === onResult) { this.pendingResult = null; log(`music: ${st.name} did not start`); onResult(false); }
      }, 10000);
    }
    this.page.send({ op: 'play', url, volume: this.baseVolume, name: st.name });
  }

  next() { this.play(this.index + 1); }
  prev() { this.play(this.index - 1); }
  nextTrack() { if (!this.current.stream && this.playing) this.advanceTrack(); else this.next(); }

  advanceTrack() {
    if (this.current.stream || !this.playlist.length || !this.playing) return;
    this.track = (this.track + 1) % this.playlist.length;
    this.page.send({ op: 'play', url: this.proxy.fileUrl(this.playlist[this.track]), volume: this.baseVolume, name: this.current.name });
    this.nowPlaying = path.basename(this.playlist[this.track], '.mp3');
    this.emit('change');
  }

  stop() {
    clearTimeout(this.watchdog);
    this.page.send({ op: 'stop' });
    this.playing = false;
    this.nowPlaying = '';
    this.emit('change');
  }

  select(id) { const i = this.stations.findIndex((s) => s.id === id); if (i >= 0) this.play(i); }
  restore(id) { const i = this.stations.findIndex((s) => s.id === id); if (i >= 0) this.index = i; }
  setVolume(v) { this.baseVolume = Math.max(0, Math.min(1, v)); this.page.send({ op: 'volume', volume: this.baseVolume }); C.save({ musicVolume: this.baseVolume }); this.emit('change'); }

  /** Takes a station out of the favourites. */
  forget(id) {
    this.favourites = this.favourites.filter((s) => s.id !== id);
    C.save({ radioFavourites: this.favourites.map((s) => ({ id: s.id, name: s.name, url: s.stream, note: s.note })) });
    this.rebuild();
  }

  /** What the window shows. */
  state() {
    const st = this.current;
    return { playing: this.playing, id: st.id, name: st.name, note: st.note, title: this.nowPlaying, volume: Math.round(this.baseVolume * 100), country: this.cfg.radioCountry,
      stations: this.stations.map(({ id, name, note, group }) => ({ id, name, note, group })), credit: CREDIT,
      yt: this.yt, ytPlaying: this.ytPlaying, ytIndex: this.ytIndex };
  }

  // ---------- the YouTube playlist (played by the page's YouTube player) ----------

  /** Tells the page's YouTube player what to do: play (optionally from index), pause, next, prev. */
  ytCmd(cmd, index) {
    if (!this.yt.length) return false;
    if (cmd === 'play' && this.playing) this.stop();   // one player at a time
    this.ytActive = true;
    this.page.send({ op: 'yt', cmd, ...(index !== undefined ? { index } : {}) });
    return true;
  }

  /** What the page's YouTube player reported. */
  ytFromPage(msg = {}) {
    const i = Number(msg.index);
    if (Number.isInteger(i) && i >= 0 && i < this.yt.length) this.ytIndex = i;
    const was = this.ytPlaying;
    this.ytPlaying = !!msg.playing;
    if (this.ytPlaying) { this.ytActive = true; if (this.playing) this.stop(); }
    if (msg.error) log(`music: youtube ${String(msg.error).slice(0, 120)}`);
    if (was !== this.ytPlaying || msg.index !== undefined) this.emit('change');
  }

  /** A pasted YouTube link → checked with oEmbed, then kept. Returns a message for the window. */
  async ytAdd(link) {
    const id = ytId(link);
    if (!id) return { ok: false, message: 'That doesn\'t look like a YouTube link.' };
    if (this.yt.some((v) => v.id === id)) return { ok: false, message: 'That song is already in the playlist.' };
    const v = await ytLookup(id);
    if (!v.ok) return { ok: false, message: v.status === 404 || v.status === 400 ? 'YouTube has no video at that link.' : v.status === 401 || v.status === 403 ? 'That video can\'t be played outside YouTube.' : 'Couldn\'t reach YouTube to check that link.' };
    this.yt = [...this.yt, { id, title: v.title, artist: v.artist }];
    this.saveYt();
    return { ok: true, message: `Added ${v.title}.` };
  }

  ytRemove(id) {
    const i = this.yt.findIndex((v) => v.id === id);
    if (i < 0) return;
    this.yt = this.yt.filter((v) => v.id !== id);
    if (this.ytIndex > i || this.ytIndex >= this.yt.length) this.ytIndex = Math.max(0, this.ytIndex - 1);
    this.saveYt();
  }

  saveYt() { C.save({ ytPlaylist: this.yt }); this.emit('change'); }

  // ---------- radio directory ----------

  async loadDirectory() {
    // More than shown, as the Hindi film-song stations are left out of the list.
    const found = (await rbFetch(`${RB}/search?countrycode=${encodeURIComponent(this.cfg.radioCountry)}&order=votes&reverse=true&limit=60&hidebroken=true`)).filter((f) => !hindiSongs(f)).slice(0, 15);
    this.popular = found.map((f) => ({ id: f.id, name: f.name, note: `${f.country} · radio`, stream: f.url, group: 'popular' }));
    // Stations from other countries too: the most-voted worldwide (Hindi film-song stations left out).
    const world = (await rbFetch(`${RB}/search?order=votes&reverse=true&limit=80&hidebroken=true`).catch(() => []))
      .filter((f) => !hindiSongs(f) && f.country !== this.cfg.radioCountry).slice(0, 18);
    this.world = world.map((f) => ({ id: f.id, name: f.name, note: `${f.country} · radio`, stream: f.url, group: 'world' }));
    this.rebuild();
  }

  /** "play radio mirchi" → search, try matches until one plays, remember it. */
  async playSearch(query) {
    const q = encodeURIComponent(query);
    this.searching = true;
    try {
      let found = await rbFetch(`${RB}/search?name=${q}&countrycode=${encodeURIComponent(this.cfg.radioCountry)}&order=votes&reverse=true&limit=8&hidebroken=true`);
      if (!found.length) found = await rbFetch(`${RB}/search?name=${q}&order=votes&reverse=true&limit=8&hidebroken=true`);
      for (const f of found.slice(0, 6)) {
        const st = { id: f.id, name: f.name, note: `${f.country} · radio`, stream: f.url, group: 'favourite' };
        if (!this.stations.some((s) => s.id === st.id)) this.stations.unshift(st);
        this.index = this.stations.findIndex((s) => s.id === st.id);
        const ok = await new Promise((r) => this.play(undefined, r));
        if (ok) {
          if (!this.favourites.some((s) => s.id === st.id)) {
            this.favourites = [st, ...this.favourites].slice(0, 12);
            C.save({ radioFavourites: this.favourites.map((s) => ({ id: s.id, name: s.name, url: s.stream, note: s.note })) });
          }
          this.rebuild();
          return f.name;
        }
        this.stations = this.stations.filter((s) => s.id !== st.id || this.favourites.some((x) => x.id === st.id));
      }
      this.stop();
      return null;
    } finally { this.searching = false; }
  }

  rebuild() {
    const keep = this.stations.length ? this.current.id : null;
    const seen = new Set();
    this.stations = [...this.favourites, ...BUILT_IN, ...this.popular, ...(this.world || [])].filter((s) => !seen.has(s.id) && seen.add(s.id));
    const i = keep ? this.stations.findIndex((s) => s.id === keep) : -1;
    this.index = i >= 0 ? i : 0;
    this.emit('change');
  }
}

async function rbFetch(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'JARVIS-voice/0.2' }, signal: AbortSignal.timeout(10000) });
    const arr = await r.json();
    return arr.map((s) => ({
      id: 'rb-' + (s.stationuuid || Math.random().toString(36).slice(2)),
      name: String(s.name || '').trim(), url: s.url_resolved || s.url, country: s.countrycode || '',
      language: String(s.language || '').toLowerCase(), tags: String(s.tags || '').toLowerCase(),
    })).filter((s) => s.name && s.url);
  } catch (e) {
    log(`music: radio-browser failed ${e.message}`);
    return [];
  }
}

/** A Hindi songs station (radio-browser's language, tags or name): kept out of "Popular near you". */
function hindiSongs(s) {
  return /\bhindi\b/.test(s.language || '') || /\b(hindi|bollywood)\b/.test(s.tags || '')
    || /\b(hindi|bollywood|bolly\w*|filmy|kishor\w*|mukesh|rafi|lata|kumar sanu|goldy|mixify|mirchi\w*|vividh bhar\w*)\b|^hitsof|bollywood/i.test(s.name || '');
}

// ---------- YouTube links ----------

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/** The video id from a watch?v=, youtu.be/, shorts/, embed/ or live/ link (or a bare id). */
function ytId(link) {
  const s = String(link || '').trim();
  if (YT_ID.test(s)) return s;
  let u;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const m = /^\/(?:shorts|embed|live|v)\/([^/?#]+)/.exec(u.pathname);
    id = m ? m[1] : u.pathname === '/watch' ? u.searchParams.get('v') : null;
  }
  return id && YT_ID.test(id) ? id : null;
}

/** "AC/DC - Back In Black (Official Video)" by acdcVEVO → { title: 'Back In Black', artist: 'AC/DC' }. */
function ytNames(title, author) {
  const flat = (x) => String(x || '').toLowerCase().replace(/vevo$|official|- topic$|[^a-z0-9]/g, '');
  const channel = String(author || '').replace(/\s*-\s*Topic$/, '').replace(/VEVO$/, '').trim();
  let artist = channel, t = String(title || '').trim();
  const m = /^(.+?)\s*(?: - | – |: )\s*(.+)$/.exec(t);
  if (m && flat(m[1]) && flat(author).includes(flat(m[1]))) { artist = m[1].trim(); t = m[2].trim(); }
  t = t.replace(/\s*[([][^)\]]*\b(official|video|audio|remaster\w*|hd|4k|lyrics?|visuali[sz]er)\b[^)\]]*[)\]]/gi, '').replace(/^"(.+)"$/, '$1').trim();
  return { title: t || String(title || ''), artist };
}

/** oEmbed: 200 means the video exists and may be embedded; 401/403/404 mean it can't be played here. */
async function ytLookup(id) {
  try {
    const r = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}&format=json`, { headers: { 'User-Agent': 'JARVIS-voice/0.2' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return { ok: false, status: r.status };
    const j = await r.json();
    return { ok: true, ...ytNames(j.title, j.author_name) };
  } catch (e) {
    log(`music: oEmbed failed ${e.message}`);
    return { ok: false, status: 0 };
  }
}

/** Local-only stream proxy: strips ICY metadata, reports "Artist - Song". */
class IcyProxy {
  constructor(onTitle) {
    this.onTitle = onTitle;
    this.port = 0;
    // Random per run, so no other local process or web page can use the proxy.
    this.key = require('crypto').randomBytes(12).toString('hex');
    // Served by the Jarvis server itself (/music/s and /music/f), so the page plays it as its own.
    this.files = new Map();   // name -> path, the local tracks it may serve
  }

  url(stream) { return `/music/s?u=${encodeURIComponent(stream)}&k=${this.key}&n=${Date.now()}`; }
  fileUrl(file) { const name = path.basename(file); this.files.set(name, file); return `/music/f?name=${encodeURIComponent(name)}&k=${this.key}`; }

  async handle(req, res) {
    const q = new URL(req.url, 'http://127.0.0.1').searchParams;
    const u = q.get('u');
    if (q.get('k') !== this.key) { res.writeHead(403); res.end(); return; }
    if (req.url.startsWith('/music/f?')) return this.file(req, res, this.files.get(q.get('name') || ''));
    if (!u || !/^https?:\/\//.test(u)) { res.writeHead(400); res.end(); return; }
    const abort = new AbortController();
    req.on('close', () => abort.abort());
    try {
      const up = await fetch(u, { headers: { 'Icy-MetaData': '1', 'User-Agent': 'JARVIS-voice/0.2' }, signal: abort.signal });
      if (!up.ok || !up.body) { res.writeHead(up.status || 502); res.end(); return; }
      res.writeHead(200, { 'Content-Type': up.headers.get('content-type') || 'audio/mpeg', 'Cache-Control': 'no-cache' });
      const metaint = parseInt(up.headers.get('icy-metaint') || '0', 10);
      let toMeta = metaint, metaLen = -1, meta = [];
      for await (const chunk of up.body) {
        if (!metaint) { res.write(chunk); continue; }
        let buf = Buffer.from(chunk);
        while (buf.length) {
          if (metaLen < 0 && toMeta > 0) {
            const n = Math.min(toMeta, buf.length);
            res.write(buf.subarray(0, n));
            buf = buf.subarray(n);
            toMeta -= n;
          } else if (metaLen < 0) {
            metaLen = buf[0] * 16;
            buf = buf.subarray(1);
            meta = [];
            if (metaLen === 0) { metaLen = -1; toMeta = metaint; }
          } else {
            const n = Math.min(metaLen, buf.length);
            meta.push(buf.subarray(0, n));
            buf = buf.subarray(n);
            metaLen -= n;
            if (metaLen === 0) {
              const m = /StreamTitle='(.*?)';/.exec(Buffer.concat(meta).toString('utf8'));
              if (m && m[1].trim()) this.onTitle(m[1].trim());
              metaLen = -1;
              toMeta = metaint;
            }
          }
        }
      }
      res.end();
    } catch (e) {
      if (!abort.signal.aborted) log(`music: proxy ${e.message}`);
      try { res.end(); } catch {}
    }
  }
}

IcyProxy.prototype.file = function (req, res, file) {
  if (!file) { res.writeHead(404); res.end(); return; }
  let size = 0;
  try { size = fs.statSync(file).size; } catch { res.writeHead(404); res.end(); return; }
  // Ranges, so the page can seek and Chrome is happy to play it.
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  const a = m && m[1] ? +m[1] : 0, b = m && m[2] ? +m[2] : size - 1;
  res.writeHead(m ? 206 : 200, { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1, ...(m ? { 'Content-Range': `bytes ${a}-${b}/${size}` } : {}) });
  fs.createReadStream(file, { start: a, end: b }).pipe(res);
};

module.exports = Music;
Object.assign(Music, { ytId, ytNames, hindiSongs });
