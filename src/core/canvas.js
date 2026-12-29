// The visual canvas: what Jarvis shows next to what it says.
//
// Any brain (Claude Code, an API model, a harness under Reactor or ACP) may put a fenced block in its
// reply, which is shown and never spoken:
//
//   ```jarvis-canvas
//   { "title": "Open jobs", "blocks": [ { "type": "table", "columns": ["Repo", "Jobs"], "rows": [["careertap", 18]] } ] }
//   ```
//
// Block types (everything else is dropped):
//   markdown { text }                       table { columns: [], rows: [[]] }
//   chart { kind: line|bar|pie, labels: [], series: [{ name, data: [] }] }
//   image { src, alt } or { images: [{ src, alt }] }   (https URL or a local file path)
//   code { lang, code }                     links { items: [{ title, url, description }] }
//   status { items: [{ name, status, detail }] }       (sessions or jobs; status: working|done|waiting|error)
//   file { path, title, preview, kind }     (a document Jarvis made or found: a preview card)
//   html { html, height }                   (a small widget, run in a sandbox with no network)
//
// A plain-text reply still gets a canvas: markdown tables and code are taken out of the speech as it
// streams (SentenceSplitter, brain/common.js), and tables, code and long lists in the finished text
// are drawn (detect).
const MAX = { blocks: 12, rows: 200, cols: 12, cell: 400, text: 20000, items: 40, html: 60000, points: 500 };

const str = (v, n = MAX.cell) => (v == null ? '' : String(v)).slice(0, n);
const num = (v) => { const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[, ]/g, '')); return Number.isFinite(n) ? n : null; };
const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);

/** One block, cleaned to the schema; null when it can't be drawn. */
function block(b) {
  if (!b || typeof b !== 'object') return null;
  switch (b.type) {
    case 'markdown': case 'text': { const text = str(b.text || b.markdown, MAX.text); return text.trim() ? { type: 'markdown', text } : null; }
    case 'table': {
      const columns = arr(b.columns, MAX.cols).map((c) => str(c, 80));
      const rows = arr(b.rows, MAX.rows).map((r) => (Array.isArray(r) ? r : columns.map((c) => (r && typeof r === 'object' ? r[c] : '')))
        .slice(0, MAX.cols).map((c) => (typeof c === 'number' ? c : str(c))));
      return columns.length && rows.length ? { type: 'table', columns, rows, title: str(b.title, 120) } : null;
    }
    case 'chart': {
      const kind = ['line', 'bar', 'pie'].includes(b.kind) ? b.kind : 'bar';
      const labels = arr(b.labels, MAX.points).map((l) => str(l, 60));
      let series = arr(b.series, 8).map((s) => ({ name: str(s && s.name, 60), data: arr(s && s.data, MAX.points).map(num) }));
      if (!series.length && Array.isArray(b.data)) series = [{ name: str(b.name, 60), data: arr(b.data, MAX.points).map(num) }];
      series = series.filter((s) => s.data.some((v) => v !== null));
      return series.length ? { type: 'chart', kind, labels, series, title: str(b.title, 120), unit: str(b.unit, 20) } : null;
    }
    case 'image': case 'images': {
      const list = (Array.isArray(b.images) ? b.images : [b]).slice(0, 12).map((i) => ({ src: imageSrc(i && (i.src || i.url || i.path)), alt: str(i && (i.alt || i.caption), 200) })).filter((i) => i.src);
      return list.length ? { type: 'image', images: list } : null;
    }
    case 'code': { const code = str(b.code, MAX.text); return code.trim() ? { type: 'code', lang: str(b.lang || b.language, 20), code } : null; }
    case 'links': {
      const items = arr(b.items || b.links, MAX.items).map((l) => ({ title: str(l && (l.title || l.url), 200), url: httpUrl(l && l.url), description: str(l && l.description, 300) })).filter((l) => l.url);
      return items.length ? { type: 'links', items } : null;
    }
    case 'status': {
      const items = arr(b.items, MAX.items).map((s) => ({ name: str(s && s.name, 80), status: ['working', 'done', 'waiting', 'error', 'idle'].includes(s && s.status) ? s.status : 'idle', detail: str(s && s.detail, 200) })).filter((s) => s.name);
      return items.length ? { type: 'status', items, title: str(b.title, 120) } : null;
    }
    case 'file': {
      const p = str(b.path, 1000);
      if (!p && !b.preview) return null;
      const name = p.split(/[\\/]/).pop();
      return { type: 'file', path: p, title: str(b.title || name, 200), preview: str(b.preview, 2000), kind: str(b.kind || (name.includes('.') ? name.split('.').pop() : ''), 12).toUpperCase() };
    }
    case 'html': { const html = str(b.html, MAX.html); return html.trim() ? { type: 'html', html, height: Math.max(80, Math.min(900, num(b.height) || 320)) } : null; }
  }
  return null;
}
function httpUrl(u) { const s = str(u, 2000); return /^https?:\/\//i.test(s) ? s : ''; }
function imageSrc(u) {
  const s = str(u, 2000);
  if (/^https:\/\//i.test(s)) return s;
  if (/^file:\/\//i.test(s)) return s;
  if (/^(\/|~\/|[A-Za-z]:[\\/])/.test(s) && /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(s)) return 'file://' + (s.startsWith('~/') ? require('os').homedir() + s.slice(1) : s).replace(/\\/g, '/').replace(/^([A-Za-z]:)/, '/$1');
  return '';
}

/** A canvas from a jarvis-canvas block's text, cleaned; null when it holds nothing drawable. */
function parse(raw) {
  let j;
  try { j = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
  if (Array.isArray(j)) j = { blocks: j };
  if (!j || typeof j !== 'object') return null;
  if (!Array.isArray(j.blocks) && j.type) j = { blocks: [j] };
  const blocks = arr(j.blocks, MAX.blocks).map(block).filter(Boolean);
  return blocks.length ? { title: str(j.title, 120), blocks } : null;
}

const TABLE_LINE = /^\s*\|.*\|\s*$/;
const SEP_LINE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
function tableOf(lines) {
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim().replace(/\*\*/g, ''));
  const body = lines.filter((l) => !SEP_LINE.test(l));
  if (body.length < 2) return null;
  const columns = cells(body[0]);
  const rows = body.slice(1).map((l) => { const c = cells(l); return columns.map((_, i) => { const v = c[i] || ''; const n = num(v); return n !== null && /^[\d,.\s%-]+$/.test(v) && !v.endsWith('%') ? n : v; }); });
  return block({ type: 'table', columns, rows });
}

/**
 * Blocks found in plain text: markdown tables, fenced code, and lists of 4 or more items. Used when
 * a brain answers without a jarvis-canvas block.
 */
function detect(text) {
  const out = [];
  const lines = String(text || '').split('\n');
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    const fence = /^\s*```\s*([\w+-]*)\s*$/.exec(l);
    if (fence) {
      const body = []; i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i++]);
      i++;
      if (fence[1] === 'jarvis-canvas') { const c = parse(body.join('\n')); if (c) out.push(...c.blocks); } else { const b = block({ type: 'code', lang: fence[1], code: body.join('\n') }); if (b) out.push(b); }
      continue;
    }
    if (TABLE_LINE.test(l)) {
      const t = []; while (i < lines.length && TABLE_LINE.test(lines[i])) t.push(lines[i++]);
      const b = tableOf(t); if (b) out.push(b);
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+\S/.test(l)) {
      const items = []; while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+\S/.test(lines[i])) items.push(lines[i++]);
      if (items.length >= 4) out.push({ type: 'markdown', text: items.join('\n') });
      continue;
    }
    i++;
  }
  return out.slice(0, MAX.blocks);
}

/** "close it", "bigger"…: canvas commands handled without the brain. Takes the cleaned words. */
function command(asked) {
  const t = String(asked || '').replace(/\b(the|it|this|that|canvas|panel|card|please|now|up)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(close|hide|dismiss|clear|close all)$/.test(t)) return 'close';
  if (/^(bigger|make bigger|larger|make larger|expand|full screen|fullscreen|maximi[sz]e|zoom in)$/.test(t)) return 'expand';
  if (/^(smaller|make smaller|shrink|minimi[sz]e|zoom out)$/.test(t)) return 'shrink';
  if (/^(show|open|show again|bring back)$/.test(t) && /\b(canvas|it|that)\b/.test(asked)) return 'open';
  if (/^(pin|keep|keep open)$/.test(t)) return 'pin';
  return null;
}

// Added to the brain's system prompt in the Live window.
const PROMPT = `## The canvas
You are shown in a window with a chat thread and a canvas. When an answer has detail worth seeing (numbers, a comparison, rows of data, a list of more than three items, code, a file you made, images, links, or the state of sessions and jobs), speak only the short gist in one or two sentences and put the detail in ONE fenced block like this, after the spoken words:
\`\`\`jarvis-canvas
{"title": "Short title", "blocks": [ ... ]}
\`\`\`
Block types: {"type":"markdown","text":"..."}; {"type":"table","columns":["A","B"],"rows":[["x",1]]}; {"type":"chart","kind":"line|bar|pie","labels":["Mon","Tue"],"series":[{"name":"Jobs","data":[3,5]}],"unit":""}; {"type":"image","images":[{"src":"https://... or /absolute/path.png","alt":"..."}]}; {"type":"code","lang":"js","code":"..."}; {"type":"links","items":[{"title":"...","url":"https://...","description":"..."}]}; {"type":"status","items":[{"name":"signalyst","status":"working|done|waiting|error","detail":"..."}]}; {"type":"file","path":"/absolute/path.md","title":"...","preview":"first lines"}; {"type":"html","html":"<small self-contained widget>","height":300}.
The block is shown, never spoken. Never read numbers or rows aloud that are in the block. "Make it a chart" means: the same data again as a chart block. Keep spoken words plain, with no markdown. For a simple spoken answer, use no block.`;

// Past canvases, for History in the Live window: the last 60, in STATE_DIR/canvases.json.
function file() { return require('path').join(require('./config').STATE_DIR, 'canvases.json'); }
function recent() { try { const j = JSON.parse(require('fs').readFileSync(file(), 'utf8')); return Array.isArray(j) ? j : []; } catch { return []; } }
function remember(c) {
  const fs = require('fs');
  const list = [...recent().filter((x) => x.id !== c.id), c].slice(-60);
  try { fs.writeFileSync(file(), JSON.stringify(list)); } catch {}
  return list;
}

module.exports = { recent, remember, parse, block, detect, command, tableOf, PROMPT, TABLE_LINE };
