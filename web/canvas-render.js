/* Draws canvas blocks (src/main/canvas.js has the schema) as DOM, in the theme's colours.
   CanvasRender.block(b, { compact, act }) -> HTMLElement. compact: the inline card in the thread;
   otherwise the full-size canvas. act(name, extra): posts an action to main (file cards). */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const fmt = (v) => (isNum(v) ? (Math.abs(v) >= 1000 ? v.toLocaleString() : String(Math.round(v * 100) / 100)) : esc(v));
  // Series colours: the accent, then lighter and darker mixes of it, so charts stay in the theme.
  const MIX = ['var(--accent)', 'color-mix(in srgb, var(--accent) 55%, var(--fg))', 'color-mix(in srgb, var(--accent) 45%, var(--bg))', 'color-mix(in srgb, var(--accent) 70%, #4e7fb0)', 'color-mix(in srgb, var(--accent) 30%, var(--fg-muted))', 'color-mix(in srgb, var(--accent) 60%, #5e9d4a)', 'color-mix(in srgb, var(--accent) 25%, var(--bg))', 'color-mix(in srgb, var(--accent) 80%, var(--fg))'];
  const colour = (i) => MIX[i % MIX.length];

  // ---------- markdown (a small, safe subset) ----------
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  }
  function markdown(text) {
    const out = []; let list = null;
    const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
    for (const raw of String(text || '').split('\n')) {
      const l = raw.trimEnd();
      let m;
      if (!l.trim()) { close(); continue; }
      if ((m = /^(#{1,4})\s+(.*)/.exec(l))) { close(); out.push(`<h${Math.min(4, m[1].length + 1)}>${inline(m[2])}</h${Math.min(4, m[1].length + 1)}>`); continue; }
      if ((m = /^\s*[-*•]\s+(.*)/.exec(l))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
      if ((m = /^\s*\d+[.)]\s+(.*)/.exec(l))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
      close(); out.push(`<p>${inline(l)}</p>`);
    }
    close();
    return out.join('');
  }

  // ---------- table: click a heading to sort ----------
  function table(b, compact) {
    const wrap = el('div', 'cv-table');
    let sortCol = -1, dir = 1;
    const limit = compact ? 6 : Infinity;
    function draw() {
      const rows = b.rows.slice();
      if (sortCol >= 0) rows.sort((x, y) => { const a = x[sortCol], c = y[sortCol]; return (isNum(a) && isNum(c) ? a - c : String(a).localeCompare(String(c), undefined, { numeric: true })) * dir; });
      const shown = rows.slice(0, limit);
      wrap.innerHTML = `<div class="cv-scroll"><table><thead><tr>${b.columns.map((c, i) => `<th data-i="${i}" class="${isNum(b.rows[0] && b.rows[0][i]) ? 'num' : ''}">${esc(c)}${i === sortCol ? (dir > 0 ? ' ↑' : ' ↓') : ''}</th>`).join('')}</tr></thead><tbody>${shown.map((r) => `<tr>${b.columns.map((_, i) => `<td class="${isNum(r[i]) ? 'num' : ''}">${fmt(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${rows.length > shown.length ? `<div class="cv-more">${rows.length - shown.length} more rows</div>` : ''}`;
    }
    wrap.addEventListener('click', (e) => { const th = e.target.closest('th'); if (!th) return; const i = +th.dataset.i; dir = sortCol === i ? -dir : 1; sortCol = i; draw(); });
    draw();
    return wrap;
  }

  // ---------- charts (SVG) ----------
  function chart(b, compact) {
    const W = 640, H = compact ? 220 : 320, P = { l: 44, r: 12, t: 12, b: 30 };
    const wrap = el('div', 'cv-chart');
    if (b.kind === 'pie') {
      const data = b.series[0].data.map((v) => Math.max(0, v || 0)), sum = data.reduce((a, c) => a + c, 0) || 1;
      const R = H / 2 - 10, cx = H / 2 + 10, cy = H / 2;
      let a0 = -Math.PI / 2, paths = '';
      data.forEach((v, i) => {
        const a1 = a0 + (v / sum) * Math.PI * 2, large = a1 - a0 > Math.PI ? 1 : 0;
        const p = data.length === 1 ? `<circle cx="${cx}" cy="${cy}" r="${R}" style="fill:${colour(0)}"/>` : `<path d="M${cx} ${cy} L${cx + R * Math.cos(a0)} ${cy + R * Math.sin(a0)} A${R} ${R} 0 ${large} 1 ${cx + R * Math.cos(a1)} ${cy + R * Math.sin(a1)} Z" style="fill:${colour(i)};stroke:var(--bg-raised);stroke-width:2"><title>${esc(b.labels[i] || '')}: ${fmt(v)}</title></path>`;
        paths += p; a0 = a1;
      });
      const legend = data.map((v, i) => `<li><i style="background:${colour(i)}"></i>${esc(b.labels[i] || `#${i + 1}`)} <span>${fmt(v)}${esc(b.unit)} · ${Math.round((v / sum) * 100)}%</span></li>`).join('');
      wrap.innerHTML = `<div class="cv-pie"><svg viewBox="0 0 ${H + 20} ${H}" height="${H}" role="img" aria-label="${esc(b.title || 'Pie chart')}">${paths}</svg><ul class="cv-legend">${legend}</ul></div>`;
      return wrap;
    }
    const all = b.series.flatMap((s) => s.data).filter(isNum);
    let lo = Math.min(0, ...all), hi = Math.max(...all);
    if (hi === lo) hi = lo + 1;
    const n = Math.max(b.labels.length, ...b.series.map((s) => s.data.length));
    const x = (i) => P.l + (n <= 1 ? (W - P.l - P.r) / 2 : (i * (W - P.l - P.r)) / (n - 1));
    const y = (v) => P.t + (1 - (v - lo) / (hi - lo)) * (H - P.t - P.b);
    let g = '';
    for (let k = 0; k <= 4; k++) { const v = lo + ((hi - lo) * k) / 4, yy = y(v); g += `<line x1="${P.l}" x2="${W - P.r}" y1="${yy}" y2="${yy}" class="grid"/><text x="${P.l - 6}" y="${yy + 4}" text-anchor="end">${fmt(v)}</text>`; }
    const step = Math.ceil(n / (compact ? 6 : 10));
    if (b.kind === 'bar') {
      const band = (W - P.l - P.r) / n, bw = Math.max(2, (band * 0.75) / b.series.length);
      b.labels.forEach((l, i) => { if (i % step === 0) g += `<text x="${P.l + band * i + band / 2}" y="${H - 10}" text-anchor="middle">${esc(l)}</text>`; });
      b.series.forEach((s, si) => s.data.forEach((v, i) => { if (!isNum(v)) return; const y0 = y(Math.max(0, lo)), yy = y(v); g += `<rect x="${P.l + band * i + band * 0.125 + si * bw}" y="${Math.min(yy, y0)}" width="${bw - 1}" height="${Math.abs(y0 - yy)}" rx="2" style="fill:${colour(si)}"><title>${esc(b.labels[i] || '')} ${esc(s.name)}: ${fmt(v)}${esc(b.unit)}</title></rect>`; }));
    } else {
      b.labels.forEach((l, i) => { if (i % step === 0) g += `<text x="${x(i)}" y="${H - 10}" text-anchor="middle">${esc(l)}</text>`; });
      b.series.forEach((s, si) => {
        const pts = s.data.map((v, i) => (isNum(v) ? `${x(i)},${y(v)}` : null)).filter(Boolean).join(' ');
        g += `<polyline points="${pts}" style="fill:none;stroke:${colour(si)};stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round"/>`;
        s.data.forEach((v, i) => { if (isNum(v) && n <= 40) g += `<circle cx="${x(i)}" cy="${y(v)}" r="3" style="fill:${colour(si)}"><title>${esc(b.labels[i] || '')} ${esc(s.name)}: ${fmt(v)}${esc(b.unit)}</title></circle>`; });
      });
    }
    const legend = b.series.length > 1 ? `<ul class="cv-legend row">${b.series.map((s, i) => `<li><i style="background:${colour(i)}"></i>${esc(s.name || `Series ${i + 1}`)}</li>`).join('')}</ul>` : '';
    wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="width:100%;height:${H}px" role="img" aria-label="${esc(b.title || 'Chart')}">${g}</svg>${legend}`;
    return wrap;
  }

  // ---------- the rest ----------
  const ICON = {
    open: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    folder: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    copy: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>',
  };
  function file(b, act) {
    const w = el('div', 'cv-file');
    w.innerHTML = `<div class="cv-file-head"><span class="cv-chip">${esc(b.kind || 'FILE')}</span><strong>${esc(b.title)}</strong></div>
      ${b.preview ? `<pre class="cv-file-pre">${esc(b.preview.split('\n').slice(0, 8).join('\n'))}</pre>` : ''}
      ${b.path ? `<div class="cv-file-acts"><span class="cv-path" title="${esc(b.path)}">${esc(b.path.split(/[\\/]/).pop())}</span><button type="button" class="btn soft sm" data-op="open">${ICON.open}Open</button><button type="button" class="btn soft sm" data-op="reveal">${ICON.folder}Show</button></div>` : ''}`;
    w.addEventListener('click', (e) => { const x = e.target.closest('button[data-op]'); if (x && act) act('live:file', { path: b.path, op: x.dataset.op }); });
    return w;
  }
  function code(b, compact) {
    const w = el('div', 'cv-code');
    const lines = b.code.split('\n'), shown = compact ? lines.slice(0, 12) : lines;
    w.innerHTML = `<div class="cv-code-head"><span>${esc(b.lang || 'code')}</span><button type="button" class="btn sm" data-copy>${ICON.copy}Copy</button></div><pre><code>${esc(shown.join('\n'))}${shown.length < lines.length ? `\n… ${lines.length - shown.length} more lines` : ''}</code></pre>`;
    w.querySelector('[data-copy]').addEventListener('click', (e) => { navigator.clipboard.writeText(b.code).catch(() => {}); e.currentTarget.lastChild.textContent = 'Copied'; });
    return w;
  }
  function widget(b, compact) {
    const f = document.createElement('iframe');
    f.className = 'cv-widget'; f.setAttribute('sandbox', 'allow-scripts'); f.src = 'widget.html';
    f.style.height = `${compact ? Math.min(b.height, 260) : b.height}px`; f.title = 'Widget';
    f.addEventListener('load', () => {
      const css = getComputedStyle(document.documentElement), v = (k) => css.getPropertyValue(k).trim();
      f.contentWindow.postMessage({ html: b.html, theme: { fg: v('--fg'), bg: v('--bg-raised'), muted: v('--fg-muted'), accent: v('--accent'), border: v('--border'), font: v('--font-sans') } }, '*');
    });
    return f;
  }

  function block(b, { compact = false, act } = {}) {
    switch (b.type) {
      case 'markdown': return el('div', 'cv-md' + (compact ? ' clamp' : ''), markdown(b.text));
      case 'table': return table(b, compact);
      case 'chart': return chart(b, compact);
      case 'image': return el('div', 'cv-images' + (b.images.length === 1 ? ' one' : ''), b.images.map((i) => `<figure><img src="${esc(i.src)}" alt="${esc(i.alt)}" loading="lazy">${i.alt && !compact ? `<figcaption>${esc(i.alt)}</figcaption>` : ''}</figure>`).join(''));
      case 'code': return code(b, compact);
      case 'links': return el('div', 'cv-links', b.items.map((l) => `<a class="cv-link" href="${esc(l.url)}" target="_blank" rel="noreferrer"><strong>${esc(l.title)}</strong>${l.description ? `<span>${esc(l.description)}</span>` : ''}<small>${esc(l.url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0])}</small></a>`).join(''));
      case 'status': return el('div', 'cv-status', b.items.map((s) => `<div class="cv-st"><span class="dot ${esc(s.status)}"></span><div><strong>${esc(s.name)}</strong>${s.detail ? `<span>${esc(s.detail)}</span>` : ''}</div><em>${esc(s.status)}</em></div>`).join(''));
      case 'file': return file(b, act);
      case 'html': return widget(b, compact);
    }
    return el('div');
  }
  /** A whole canvas: its title, then each block with its own small heading. */
  function canvas(c, opts = {}) {
    const root = el('div', 'cv' + (opts.compact ? ' compact' : ''));
    for (const b of c.blocks) {
      const sec = el('section', 'cv-block cv-' + b.type);
      if (b.title && !opts.compact && b.type !== 'file') sec.append(el('div', 'label cv-h', esc(b.title)));
      sec.append(block(b, opts));
      root.append(sec);
    }
    return root;
  }
  const summary = (c) => c.title || (c.blocks[0] && (c.blocks[0].title || { table: 'Table', chart: 'Chart', image: 'Images', code: 'Code', links: 'Links', status: 'Status', file: c.blocks[0].title, html: 'Widget', markdown: 'Notes' }[c.blocks[0].type])) || 'Canvas';

  window.CanvasRender = { block, canvas, markdown, summary };
})();
