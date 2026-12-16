// The QBR as a PowerPoint file people can edit: real titles, text, tables, shapes and pictures, not images of slides.
// Written from scratch (a .pptx is a zip of XML), so the app needs no third-party library.
//
//   measure(BrowserWindow, doc)  lays the same slide HTML out in a hidden, sandboxed window and reads back where everything is
//   build(decks, opts)           turns that into the file. Pure, so it's tested without a window.
//
// Speaker notes are opt-in: talking points are for the presenter, and a file sent to the client must not carry them by accident.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const CSS = path.join(__dirname, '../../renderer/qbr/slides.css');
const W = 1280, H = 720, EMU = 9525;   // CSS pixels to PowerPoint's units: 1280 px is its 13.333 inch widescreen page

// ---------- Zip ----------
const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = b => { let c = 0xffffffff; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {
  const parts = [], dir = []; let at = 0;
  for (const [name, body] of files) {
    const raw = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8'), data = zlib.deflateRawSync(raw), n = Buffer.from(name), h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(0x21, 8);   // a fixed date: the same review gives the same file
    h.writeUInt32LE(crc(raw), 10); h.writeUInt32LE(data.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(n.length, 22); h.writeUInt16LE(0, 24);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), h, n, data);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10);
    dir.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, tail, n);
    at += 30 + n.length + data.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(18);
  e.writeUInt16LE(files.length, 4); e.writeUInt16LE(files.length, 6); e.writeUInt32LE(d.length, 8); e.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, d, Buffer.from('PK\x05\x06', 'latin1'), e]);
}

// ---------- Layout, read back from the page ----------
// Fonts every copy of PowerPoint has, so the slide looks the same on the client's computer. Measured in these fonts too.
const FONT = [[/georgia/i, 'Georgia'], [/trebuchet/i, 'Trebuchet MS'], [/^/, 'Arial']];
const fontOf = vars => { const bf = (/--bf:([^;]*)/.exec(vars) || [])[1] || ''; return FONT.find(([re]) => re.test(bf.split(',')[0]))[1]; };

// Runs inside the hidden page. Returns one list of things to draw per slide, in pixels.
async function read() {
  const out = [], hex = c => { const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(c || ''); return m && +(m[4] ?? 1) > 0.02 ? { c: [1, 2, 3].map(i => Math.round(+m[i]).toString(16).padStart(2, '0')).join('').toUpperCase(), a: +(m[4] ?? 1) } : null; };
  const px = v => parseFloat(v) || 0, block = d => /^(block|flex|grid|list-item|table)/.test(d);
  const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
  const safe = async src => { if (/^data:image\/(png|jpeg);base64,/.test(src)) return src; const i = await load(src); if (!i || !i.naturalWidth) return null; const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/png'); };
  for (const sl of document.querySelectorAll('.sl')) {
    const root = sl.querySelector('.si'), O = sl.getBoundingClientRect(), list = [];
    // The stand-in font can run a little wider. Shrink the body until it fits, as little as needed.
    const b = root.querySelector('.b'); if (b) for (let z = (b.currentCSSZoom || 1), n = 0; b.scrollHeight - b.clientHeight > 2 && n < 8; n++) { z *= 0.965; b.style.zoom = z; }
    const rect = e => { const r = e.getBoundingClientRect(); return { x: r.left - O.left, y: r.top - O.top, w: r.width, h: r.height }; };
    const paras = el => {
      const P = []; let cur = null; const open = st => { const s = getComputedStyle(st), z = st.currentCSSZoom || 1; cur = { runs: [], align: /^(center|right|end)$/.test(s.textAlign) ? (s.textAlign === 'center' ? 'ctr' : 'r') : 'l', lh: (px(s.lineHeight) || px(s.fontSize) * 1.25) * z }; P.push(cur); };
      const put = (t, host, k = 1) => { const s = getComputedStyle(host), z = host.currentCSSZoom || 1; if (!cur) open(host); cur.lh = Math.max(cur.lh, 0); cur.runs.push({ t, c: (hex(s.color) || { c: '14202E' }).c, b: +s.fontWeight >= 600, s: px(s.fontSize) * z * k }); };
      const go = n => {
        if (n.nodeType === 3) { const s = getComputedStyle(n.parentElement), keep = /pre/.test(s.whiteSpace); const parts = keep ? n.data.split('\n') : [n.data.replace(/\s+/g, ' ')]; parts.forEach((t, i) => { if (i) { cur = null; open(n.parentElement); } if (t && (t.trim() || (cur && cur.runs.length))) put(t, n.parentElement); }); return; }
        if (n.nodeType !== 1 || n.tagName === 'IMG') return; const s = getComputedStyle(n); if (s.display === 'none') return;
        if (n.tagName === 'BR') { cur = null; return; }
        const bl = block(s.display); if (bl) { cur = null; open(n); }
        if (n.classList.contains('st')) put(n.classList.contains('blind') ? '○ ' : '● ', n, 1.7);   // the status dot is drawn by CSS
        n.childNodes.forEach(go); if (bl) cur = null;
      };
      open(el); if (el.classList.contains('st')) put(el.classList.contains('blind') ? '○ ' : '● ', el, 1.7); el.childNodes.forEach(go);
      for (const p of P) { if (p.runs.length) { p.runs[0].t = p.runs[0].t.replace(/^\s+/, ''); const l = p.runs[p.runs.length - 1]; l.t = l.t.replace(/\s+$/, ''); p.runs = p.runs.filter(r => r.t); } }
      while (P.length && !P[0].runs.length) P.shift(); while (P.length && !P[P.length - 1].runs.length) P.pop();
      return P;
    };
    const edges = (el, r) => { const s = getComputedStyle(el), z = el.currentCSSZoom || 1; for (const [k, f] of [['Top', w => ({ ...r, h: w })], ['Bottom', w => ({ ...r, y: r.y + r.h - w, h: w })], ['Left', w => ({ ...r, w })], ['Right', w => ({ ...r, x: r.x + r.w - w, w })]]) { const w = px(s[`border${k}Width`]) * z, c = hex(s[`border${k}Color`]); if (w > 0.3 && c && s[`border${k}Style`] !== 'none') list.push({ k: 'box', ...f(w), c: c.c, a: c.a, round: 0 }); } };
    const text = (el, role) => {
      const P = paras(el); if (!P.length) return; const s = getComputedStyle(el), z = el.currentCSSZoom || 1, r = rect(el), l = px(s.paddingLeft) * z + px(s.borderLeftWidth) * z, t = px(s.paddingTop) * z + px(s.borderTopWidth) * z, rr = px(s.paddingRight) * z;
      let bullet = null; if (el.tagName === 'LI') { const a = getComputedStyle(el, '::after'), bf = getComputedStyle(el, '::before'); const ch = /^"(.+)"$/.exec(a.content); if (el.closest('ol')) bullet = { n: [...el.parentElement.children].indexOf(el) + 1 + (+el.parentElement.dataset.from || 0), c: (hex(bf.color) || {}).c }; else if (ch) bullet = { ch: ch[1], c: (hex(a.color) || {}).c }; else if (a.content === '""') bullet = { ch: '■', c: (hex(a.backgroundColor) || {}).c, sz: 60 }; }
      const tight = /^(flex|grid)/.test(getComputedStyle(el.parentElement).display) && el.parentElement.tagName !== 'UL' && el.parentElement.tagName !== 'OL' && r.h < P[0].lh * 1.6;
      list.push({ k: 'text', role, x: r.x + (bullet ? 0 : l), y: r.y + t, w: r.w - (bullet ? 0 : l) - rr, h: r.h - t - px(s.paddingBottom) * z, P, ind: bullet ? l : 0, bullet, nowrap: tight });
    };
    const table = el => {
      const rows = [...el.rows], wide = rows.find(r => [...r.cells].every(c => c.colSpan === 1)) || rows[0], R = rect(el);
      list.push({ k: 'table', ...R, cols: [...wide.cells].map(c => rect(c).w), rows: rows.map(r => ({ h: rect(r).h, cells: [...r.cells].map(c => { const s = getComputedStyle(c), z = c.currentCSSZoom || 1, bc = hex(s.borderBottomColor), bw = px(s.borderBottomWidth) * z; return { P: paras(c), span: c.colSpan, head: c.tagName === 'TH', t: px(s.paddingTop) * z, b: px(s.paddingBottom) * z, r: px(s.paddingRight) * z, line: bw > 0.3 && bc && s.borderBottomStyle !== 'none' ? { c: bc.c, w: bw } : null, mid: s.verticalAlign === 'baseline' }; }) })) });
    };
    const walk = async el => {
      const s = getComputedStyle(el); if (s.display === 'none') return; const r = rect(el), z = el.currentCSSZoom || 1;
      if (el.tagName === 'TABLE') { table(el); return; }
      if (el.tagName === 'IMG') {
        const src = await safe(el.src), p = px(s.paddingTop) * z, bg = hex(s.backgroundColor); if (!src || !el.naturalWidth) return; if (bg) list.push({ k: 'box', ...r, c: bg.c, a: bg.a, round: px(s.borderRadius) * z });
        const w = r.w - 2 * p, h = r.h - 2 * p, f = Math.min(w / el.naturalWidth, h / el.naturalHeight), iw = el.naturalWidth * f, ih = el.naturalHeight * f; list.push({ k: 'pic', src, alt: el.alt || '', x: r.x + p + (w - iw) / 2, y: r.y + p + (h - ih) / 2, w: iw, h: ih }); return;
      }
      if (el !== root) { const bg = hex(s.backgroundColor) || (/gradient/.test(s.backgroundImage) ? { c: 'C9D4E3', a: 1 } : null); if (bg && r.w > 0.5 && r.h > 0.5) list.push({ k: 'box', ...r, c: bg.c, a: bg.a, round: px(s.borderRadius) * z }); }
      edges(el, r);
      const kids = [...el.children], own = [...el.childNodes].some(n => n.nodeType === 3 && n.data.trim()), flat = kids.every(k => !block(getComputedStyle(k).display));
      const group = el.tagName === 'LI' || (el.parentElement.classList.contains('k') && el.tagName === 'DIV');   // a heading and its line stay together in one text box
      if ((own || flat || group) && el.textContent.trim()) { for (const i of el.querySelectorAll('img')) await walk(i); if (el.tagName === 'SPAN' && el.querySelector('img')) { const i = rect(el.querySelector('img')), n = list.length; text(el); const t = list[n]; if (t) { const d = i.x + i.w + 13 - t.x; t.x += d; t.w -= d; } } else text(el, el.tagName === 'H4' ? 'title' : ''); return; }
      for (const k of kids) await walk(k);
    };
    const rs = getComputedStyle(root), bg = hex(rs.backgroundColor) || { c: 'FFFFFF' }, photo = /url\("?(data:[^")]+)"?\)/.exec(rs.backgroundImage);
    if (photo) { const src = await safe(photo[1]), i = src && await load(src); if (i) { const f = Math.max(O.width / i.naturalWidth, O.height / i.naturalHeight); list.push({ k: 'pic', back: 1, src, alt: '', x: 0, y: 0, w: O.width, h: O.height, crop: [(1 - O.width / f / i.naturalWidth) / 2, (1 - O.height / f / i.naturalHeight) / 2] }, { k: 'box', x: 0, y: 0, w: O.width, h: O.height, c: '000000', a: 0.6, round: 0 }); } }
    await walk(root); out.push({ bg: bg.c, list });
  }
  return out;
}

const escT = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const page = ({ slides, vars }, font) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>QBR</title><style>${fs.readFileSync(CSS, 'utf8')}
html,body{margin:0;background:#fff}.sl{width:${W}px;height:${H}px;aspect-ratio:auto}</style></head><body style="${escT(vars.replace(/--bf:[^;]*/, `--bf:"${font}"`))}">${slides.map(s => `<section class="sl">${s.h}</section>`).join('')}</body></html>`;

// The page's own scripts are blocked by its policy. Only read, above, runs, in a world of its own.
let tail = Promise.resolve();
function measure(BrowserWindow, doc) { const job = tail.then(() => one(BrowserWindow, doc)); tail = job.catch(() => {}); return job; }
async function one(BrowserWindow, doc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lgqbr-')), file = path.join(dir, 'qbr.html'); let win = null;
  try {
    fs.writeFileSync(file, page(doc, fontOf(doc.vars)), { mode: 0o600 });
    win = new BrowserWindow({ show: false, width: W, height: H, useContentSize: true, backgroundColor: '#ffffff', webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false } });
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await win.loadFile(file);
    const out = await win.webContents.executeJavaScriptInIsolatedWorld(1001, [{ code: `(${read})()` }]);
    if (!Array.isArray(out) || out.length !== doc.slides.length) throw new Error('The PowerPoint file couldn’t be made.');
    return out;
  } finally {
    if (win && !win.isDestroyed()) await new Promise(r => { win.once('closed', r); win.close(); });
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- The file ----------
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const x = s => escT(String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, ''));
const e = v => Math.round(v * EMU), pt = v => Math.round(v * 75);   // text sizes are hundredths of a point
const rels = list => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, to]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${to}"/>`).join('')}</Relationships>`;
const one6 = v => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.slice(1).toUpperCase() : null);

function build(decks, { vars = '', title = 'Quarterly business review', author = '', slides = [], notes = null } = {}) {
  const v = k => one6((new RegExp(`--${k}:([^;]+)`).exec(vars) || [])[1]), main = v('bi') || '0B1F3A', accent = v('ba') || 'E8A900', font = fontOf(vars);
  // The brand colours are theme colours, so Design > Variants > Colours in PowerPoint recolours the whole deck.
  const ink = (c, a = 1) => { const al = a < 1 ? `<a:alpha val="${Math.round(a * 100000)}"/>` : '', s = c === main ? 'accent1' : c === accent ? 'accent2' : ''; return `<a:solidFill>${s ? `<a:schemeClr val="${s}">${al}</a:schemeClr>` : `<a:srgbClr val="${c}">${al}</a:srgbClr>`}</a:solidFill>`; };
  const run = r => { const pr = `lang="en-GB" sz="${Math.max(100, pt(r.s))}" b="${r.b ? 1 : 0}" dirty="0"`; return `<a:r><a:rPr ${pr}>${ink(r.c)}<a:latin typeface="+mn-lt"/></a:rPr><a:t>${x(r.t)}</a:t></a:r>`; };
  const para = (p, o = {}) => { const b = o.bullet; return `<a:p><a:pPr algn="${p.align}"${o.ind ? ` marL="${e(o.ind)}" indent="${b ? -e(o.ind) : 0}"` : ' marL="0" indent="0"'}><a:lnSpc><a:spcPts val="${pt(p.lh)}"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef>${b ? `${b.c ? `<a:buClr><a:srgbClr val="${b.c}"/></a:buClr>` : ''}${b.sz ? `<a:buSzPct val="${b.sz * 1000}"/>` : ''}<a:buFont typeface="${b.ch === '✓' ? 'Segoe UI Symbol' : 'Arial'}"/>${b.n ? `<a:buAutoNum type="arabicPlain"${b.n > 1 ? ` startAt="${b.n}"` : ''}/>` : `<a:buChar char="${x(b.ch)}"/>`}` : '<a:buNone/>'}</a:pPr>${p.runs.map(run).join('')}${p.runs.length ? '' : '<a:endParaRPr lang="en-GB"/>'}</a:p>`; };
  const media = new Map(), files = [], types = [];
  const addMedia = src => { const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(src); if (!m) return null; if (!media.has(src)) { const n = `image${media.size + 1}.${m[1] === 'png' ? 'png' : 'jpg'}`; media.set(src, n); files.push([`ppt/media/${n}`, Buffer.from(m[2], 'base64')]); } return media.get(src); };
  const xf = (o, tag = 'a') => `<${tag}:xfrm><a:off x="${e(o.x)}" y="${e(o.y)}"/><a:ext cx="${Math.max(1, e(o.w))}" cy="${Math.max(1, e(o.h))}"/></${tag}:xfrm>`;

  decks.forEach((d, i) => {
    let id = 2, body = ''; const R = [['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']], pics = new Map(); let titled = false;
    for (const o of d.list) {
      const n = id++;
      if (o.k === 'box') body += `<p:sp><p:nvSpPr><p:cNvPr id="${n}" name="Shape ${n}"><a:extLst><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst></p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(o)}<a:prstGeom prst="${o.round > 1 ? 'roundRect' : 'rect'}"><a:avLst>${o.round > 1 ? `<a:gd name="adj" fmla="val ${Math.min(50000, Math.round((o.round / Math.min(o.w, o.h)) * 100000))}"/>` : ''}</a:avLst></a:prstGeom>${ink(o.c, o.a)}<a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;
      else if (o.k === 'pic') {
        const f = addMedia(o.src); if (!f) continue; if (!pics.has(f)) { const r = `rId${R.length + 1}`; pics.set(f, r); R.push([r, 'image', `../media/${f}`]); }
        const c = o.crop ? `<a:srcRect l="${Math.round(o.crop[0] * 1e5)}" t="${Math.round(o.crop[1] * 1e5)}" r="${Math.round(o.crop[0] * 1e5)}" b="${Math.round(o.crop[1] * 1e5)}"/>` : '';
        body += `<p:pic><p:nvPicPr><p:cNvPr id="${n}" name="Picture ${n}" descr="${x(o.alt)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${pics.get(f)}"/>${c}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xf(o)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
      } else if (o.k === 'text') {
        const t = o.role === 'title' && !titled; if (t) titled = true;
        const w = o.nowrap ? o.w : Math.min(o.w * 1.015, W - o.x);   // a hair of slack, so rounding never adds a line
        body += `<p:sp><p:nvSpPr><p:cNvPr id="${n}" name="${t ? 'Title' : `Text ${n}`}"/><p:cNvSpPr${t ? '><a:spLocks noGrp="1"/></p:cNvSpPr>' : ' txBox="1"/>'}<p:nvPr>${t ? '<p:ph type="title"/>' : ''}</p:nvPr></p:nvSpPr><p:spPr>${xf({ ...o, w })}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="${o.nowrap ? 'none' : 'square'}" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>${o.P.map((p, j) => para(p, { ind: o.ind, bullet: j ? null : o.bullet })).join('')}</p:txBody></p:sp>`;
      } else if (o.k === 'table') {
        const ln = (k, l) => (l ? `<a:${k} w="${Math.max(3175, e(l.w))}">${ink(l.c)}</a:${k}>` : `<a:${k} w="0"><a:noFill/></a:${k}>`);
        body += `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${n}" name="Table ${n}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${xf(o, 'p')}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${o.cols.map(c => `<a:gridCol w="${e(c)}"/>`).join('')}</a:tblGrid>${o.rows.map((r, ri) => { const up = ri && o.rows[ri - 1].cells.some(c => c.span > 1) ? o.rows[ri - 1].cells[0].line : null; return `<a:tr h="${e(r.h)}">${r.cells.map(c => `<a:tc${c.span > 1 ? ` gridSpan="${c.span}"` : ''}><a:txBody><a:bodyPr/><a:lstStyle/>${c.P.length ? c.P.map(p => para(p)).join('') : '<a:p><a:endParaRPr lang="en-GB" sz="1000"/></a:p>'}</a:txBody><a:tcPr marL="0" marR="${e(c.r * 0.3)}" marT="${e(c.t)}" marB="${e(c.b)}" anchor="${c.mid ? 'ctr' : 't'}">${ln('lnL')}${ln('lnR')}${ln('lnT', up)}${ln('lnB', c.line)}<a:noFill/></a:tcPr></a:tc>${'<a:tc hMerge="1"><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-GB"/></a:p></a:txBody>'.concat(`<a:tcPr>${ln('lnL')}${ln('lnR')}${ln('lnT')}${ln('lnB', c.line)}<a:noFill/></a:tcPr></a:tc>`).repeat(Math.max(0, c.span - 1))}`).join('')}</a:tr>`; }).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
      }
    }
    if (notes) {
      R.push([`rId${R.length + 1}`, 'notesSlide', `../notesSlides/notesSlide${i + 1}.xml`]);
      const L = notes[i] && notes[i].length ? notes[i] : [''];
      files.push([`ppt/notesSlides/notesSlide${i + 1}.xml`, `${XML}<p:notes ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${L.map(t => `<a:p>${t ? `<a:r><a:rPr lang="en-GB" dirty="0"/><a:t>${x(t)}</a:t></a:r>` : '<a:endParaRPr lang="en-GB"/>'}</a:p>`).join('')}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`],
        [`ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`, rels([['rId1', 'notesMaster', '../notesMasters/notesMaster1.xml'], ['rId2', 'slide', `../slides/slide${i + 1}.xml`]])]);
      types.push([`/ppt/notesSlides/notesSlide${i + 1}.xml`, 'presentationml.notesSlide']);
    }
    files.push([`ppt/slides/slide${i + 1}.xml`, `${XML}<p:sld ${NS}><p:cSld name="${x((slides[i] || {}).title)}"><p:bg><p:bgPr>${ink(d.bg)}<a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`], [`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels(R)]);
    types.push([`/ppt/slides/slide${i + 1}.xml`, 'presentationml.slide']);
  });

  const theme = `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="QBR"><a:themeElements><a:clrScheme name="QBR"><a:dk1><a:srgbClr val="14202E"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="F3F6FA"/></a:lt2>${[main, accent, '1D6B3A', 'A3261F', '8A5A00', '5B6B82'].map((c, i) => `<a:accent${i + 1}><a:srgbClr val="${c}"/></a:accent${i + 1}>`).join('')}<a:hlink><a:srgbClr val="${main}"/></a:hlink><a:folHlink><a:srgbClr val="5B6B82"/></a:folHlink></a:clrScheme><a:fontScheme name="QBR">${['major', 'minor'].map(k => `<a:${k}Font><a:latin typeface="${font}"/><a:ea typeface=""/><a:cs typeface=""/></a:${k}Font>`).join('')}</a:fontScheme><a:fmtScheme name="QBR"><a:fillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${'<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
  const tree = inner => `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:spTree>`, MAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
  const ph = (n, name, type, o, prompt) => `<p:sp><p:nvSpPr><p:cNvPr id="${n}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${type}/></p:nvPr></p:nvSpPr><p:spPr>${xf(o)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="en-GB"/><a:t>${prompt}</a:t></a:r></a:p></p:txBody></p:sp>`;
  const T = { x: 64, y: 57.6, w: 1152, h: 60 }, B = { x: 64, y: 148, w: 1152, h: 480 }, lvl = (s, c, b) => `<a:lvl1pPr algn="l"><a:buNone/><a:defRPr sz="${s}" b="${b}"><a:solidFill><a:schemeClr val="${c}"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr>`;
  files.push(['ppt/theme/theme1.xml', theme],
    ['ppt/slideMasters/slideMaster1.xml', `${XML}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${tree(ph(2, 'Title', 'type="title"', T, 'Title') + ph(3, 'Text', 'type="body" idx="1"', B, 'Text'))}</p:cSld>${MAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${lvl(2950, 'accent1', 1)}</p:titleStyle><p:bodyStyle>${lvl(1700, 'tx1', 0)}</p:bodyStyle><p:otherStyle>${lvl(1400, 'tx1', 0)}</p:otherStyle></p:txStyles></p:sldMaster>`],
    ['ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'slideLayout', '../slideLayouts/slideLayout2.xml'], ['rId3', 'theme', '../theme/theme1.xml']])]);
  // Title only: what the review's slides use. Title and text: for slides people add themselves.
  [['Title only', 'titleOnly', ph(2, 'Title', 'type="title"', T, 'Title')], ['Title and text', 'obj', ph(2, 'Title', 'type="title"', T, 'Title') + ph(3, 'Text', 'idx="1"', B, 'Text')]].forEach(([name, type, inner], i) => files.push([`ppt/slideLayouts/slideLayout${i + 1}.xml`, `${XML}<p:sldLayout ${NS} type="${type}" preserve="1"><p:cSld name="${name}">${tree(inner)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`], [`ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`, rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']])]));
  const PR = [['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ['rId2', 'theme', 'theme/theme1.xml'], ...decks.map((_, i) => [`rId${i + 10}`, 'slide', `slides/slide${i + 1}.xml`])];
  if (notes) {
    PR.push(['rId3', 'notesMaster', 'notesMasters/notesMaster1.xml']); types.push(['/ppt/notesMasters/notesMaster1.xml', 'presentationml.notesMaster'], ['/ppt/theme/theme2.xml', 'theme']);
    files.push(['ppt/theme/theme2.xml', theme], ['ppt/notesMasters/_rels/notesMaster1.xml.rels', rels([['rId1', 'theme', '../theme/theme2.xml']])],
      ['ppt/notesMasters/notesMaster1.xml', `${XML}<p:notesMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${tree(`<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="1"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-GB"/><a:t>Notes</a:t></a:r></a:p></p:txBody></p:sp>`)}</p:cSld>${MAP}<p:notesStyle>${lvl(1200, 'tx1', 0)}</p:notesStyle></p:notesMaster>`]);
  }
  files.push(['ppt/presentation.xml', `${XML}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${notes ? '<p:notesMasterIdLst><p:notesMasterId r:id="rId3"/></p:notesMasterIdLst>' : ''}<p:sldIdLst>${decks.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 10}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`], ['ppt/_rels/presentation.xml.rels', rels(PR)],
    ['docProps/core.xml', `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${x(title)}</dc:title><dc:creator>${x(author)}</dc:creator></cp:coreProperties>`]);
  const ct = `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>${[['/ppt/presentation.xml', 'presentationml.presentation.main'], ['/ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster'], ['/ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout'], ['/ppt/slideLayouts/slideLayout2.xml', 'presentationml.slideLayout'], ['/ppt/theme/theme1.xml', 'theme'], ...types].map(([p, t]) => `<Override PartName="${p}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
  return zip([['[Content_Types].xml', ct], ['_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`], ...files]);
}
// Talking points as speaker notes, one list of lines per slide.
const noteLines = t => (t || []).map(s => [...(s.p || []).map(p => `${p.k}: ${p.t}`), ...(s.note ? ['', `Your notes: ${s.note}`] : [])]);
module.exports = { build, measure, zip, noteLines, fontOf, page };
