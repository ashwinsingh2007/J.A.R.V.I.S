// The Music view's YouTube player, in its own small page at http://localhost:<port>/yt.html. YouTube won't
// play embeds on a page at 127.0.0.1 (where the Jarvis window runs), so the window loads this page in a
// hidden frame and drives the official IFrame Player API here with postMessage. Nothing is downloaded:
// YouTube's own player plays the video. Only the Jarvis window (this server, either address) may drive it.
(() => {
  const homes = [`http://127.0.0.1:${location.port}`, `http://localhost:${location.port}`];
  let home = null, player = null, ready = false, queued = [];

  const tell = (m) => { if (home) parent.postMessage({ jarvisYt: true, ...m }, home); };
  const videoId = () => { try { return (player.getVideoData() || {}).video_id || ''; } catch { return ''; } };

  function run(m) {
    if (m.op === 'hello') { if (ready) tell({ ev: 'ready' }); return; }
    if (!ready) { queued.push(m); return; }
    if (m.op === 'load' && m.id) player.loadVideoById(String(m.id));
    else if (m.op === 'cue' && m.id) player.cueVideoById(String(m.id));
    else if (m.op === 'play') player.playVideo();
    else if (m.op === 'pause') player.pauseVideo();
    else if (m.op === 'volume') player.setVolume(Math.max(0, Math.min(100, Math.round(+m.volume || 0))));
  }

  addEventListener('message', (e) => {
    if (e.source !== parent || !homes.includes(e.origin) || !e.data || !e.data.jarvisYt) return;
    home = e.origin;
    run(e.data);
  });

  window.onYouTubeIframeAPIReady = () => {
    player = new YT.Player('p', {
      width: '100%', height: '100%',   // fills the visible mini-player (YouTube asks for at least 200×200)
      playerVars: { playsinline: 1, rel: 0, origin: location.origin },
      events: {
        onReady: () => { ready = true; tell({ ev: 'ready' }); const q = queued; queued = []; q.forEach(run); },
        onStateChange: (e) => tell({ ev: 'state', state: e.data, id: videoId() }),
        onError: (e) => tell({ ev: 'error', code: e.data, id: videoId() }),
      },
    });
  };
  const sc = document.createElement('script');
  sc.src = 'https://www.youtube.com/iframe_api';
  sc.onerror = () => tell({ ev: 'error', code: 'api' });
  document.head.appendChild(sc);
})();
