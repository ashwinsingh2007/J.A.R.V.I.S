/* The page's line to the Jarvis server: one WebSocket to 127.0.0.1, opened with the token from the
   URL (the launcher puts it there; it is kept for this tab only). Messages:
     server -> page  { ch: 'hud', e }      HUD events, to window.hud.event (live.js)
                     { ch: 'audio', m }    voice and sound, to host listeners (room.js, sound.js)
     page -> server  { ch: 'hud', m }      what live.js posts (text, actions, ready)
                     { ch: 'audio', m }    what room.js and sound.js report
   It reconnects on its own if the server restarts. */
(function () {
  'use strict';
  const q = new URLSearchParams(location.search);
  if (q.get('t')) { sessionStorage.setItem('jarvis-token', q.get('t')); try { localStorage.setItem('jarvis-token', q.get('t')); } catch {} history.replaceState(null, '', location.pathname + (q.get('platform') ? `?platform=${q.get('platform')}` : '')); }
  // The installed app opens at / from the Dock: it keeps the token from its first launch.
  const meta = document.querySelector('meta[name=jarvis-token]');
  const token = (meta && meta.content) || sessionStorage.getItem('jarvis-token') || (() => { try { return localStorage.getItem('jarvis-token'); } catch { return ''; } })() || '';
  const audioListeners = [];
  let lastJoin = null;
  let ws = null, queue = [], tries = 0, opened = false;
  function connect() {
    ws = new WebSocket(`ws://${location.host}/ws?t=${encodeURIComponent(token)}`);
    ws.onopen = () => { tries = 0; opened = true; document.documentElement.classList.remove('no-server'); const q2 = queue; queue = []; q2.forEach((m) => ws.send(m)); document.documentElement.classList.remove('offline'); };
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.ch === 'hud' && window.hud) window.hud.event(msg.e);
      else if (msg.ch === 'audio') { if (msg.m && msg.m.type === 'lk-join') lastJoin = msg.m; if (msg.m && msg.m.type === 'lk-mute' && lastJoin) lastJoin = { ...lastJoin, muted: !!msg.m.on }; if (msg.m && msg.m.type === 'lk-leave') lastJoin = null; audioListeners.forEach((fn) => { try { fn(msg.m); } catch (e) { console.error(e); } }); }
      else if (msg.ch === 'nano' && window.nanoHost) window.__nanoListeners().forEach((fn) => { try { fn(msg.m); } catch (e) { console.error(e); } });
      else if (msg.ch === 'reload') location.reload();
      else if (msg.ch === 'hello') { if (window.__build && window.__build !== msg.build) location.reload(); window.__build = msg.build; }
    };
    ws.onclose = (ev) => {
      document.documentElement.classList.add('offline');
      if (ev.code === 4001) { document.body.innerHTML = '<p style="font:15px system-ui;padding:40px">This window lost its key. Open Jarvis again from the launcher.</p>'; return; }
      setTimeout(connect, Math.min(5000, 300 * 2 ** tries++));
    };
  }
  const send = (o) => { const s = JSON.stringify(o); if (ws && ws.readyState === 1) ws.send(s); else queue.push(s); };
  // What live.js was written against (it posts to webkit.messageHandlers.jarvis).
  window.webkit = { messageHandlers: { jarvis: { postMessage: (m) => send({ ch: 'hud', m }) } } };
  // What room.js and sound.js use.
  // The room's join can arrive before room.js listens (scripts still loading): a new listener gets it then.
  window.host = { send: (type, v) => send({ ch: 'audio', m: { type, v } }), on: (fn) => { audioListeners.push(fn); if (lastJoin) setTimeout(() => { try { fn(lastJoin); } catch (e) { console.error(e); } }, 0); } };
  // Gemini Nano (nano.js): turns from the server, replies back.
  const nanoListeners = [];
  window.__nanoListeners = () => nanoListeners;
  window.__nanoSend = (m) => send({ ch: 'nano', m });
  window.nanoHost = { on: (fn) => nanoListeners.push(fn) };
  connect();
  // Never a silent 'Starting…': after 8 s without the server, say so (and keep trying).
  setTimeout(() => {
    if (opened) return;
    document.documentElement.classList.add('no-server');
    const bar = document.createElement('div');
    bar.className = 'no-server-bar';
    bar.innerHTML = '<i class="ns-dot"></i><span><b>Waiting for Jarvis…</b> This window connects by itself as soon as Jarvis is running.</span>';
    setTimeout(() => { if (!opened) bar.querySelector('span').innerHTML = '<b>Waiting for Jarvis…</b> It isn’t running yet. Start it with <code>npm start</code> in the Jarvis folder; this window connects by itself.'; }, 22000);
    const put = () => { document.body.append(bar); const t = setInterval(() => { if (opened) { bar.remove(); clearInterval(t); } }, 1000); };
    if (document.body) put(); else addEventListener('DOMContentLoaded', put);
  }, 8000);
  // Jarvis is made for Chrome (and Edge): its built-in speech and AI live there.
  if (!/Chrome\/|Edg\//.test(navigator.userAgent) || /OPR\//.test(navigator.userAgent)) addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div');
    bar.className = 'needs-chrome';
    bar.innerHTML = 'Jarvis needs Google Chrome for its voice and built-in AI. <a href="https://www.google.com/chrome/" target="_blank" rel="noreferrer">Download Chrome</a>, then open Jarvis again.';
    document.body.prepend(bar);
  });
})();
