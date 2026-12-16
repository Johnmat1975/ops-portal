// The QBR as a PDF: one 16:9 page per slide. Same safeguards as the compliance reports' printer (reports/report/pdf.js): a
// 0600 file in a fresh temp folder, loaded in a hidden, sandboxed window with JavaScript off and no navigation, then removed.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const CSS = path.join(__dirname, '../../renderer/qbr/slides.css');
const PAGE = { width: 13.333, height: 7.5 };   // inches: PowerPoint's widescreen page

const escT = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// vars come from slides.js vars(): checked hex colours and one of four fixed font stacks.
function html({ slides, vars, title }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>${escT(title)}</title>
<style>${fs.readFileSync(CSS, 'utf8')}
@page{size:${PAGE.width}in ${PAGE.height}in;margin:0}html,body{margin:0;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sl{width:${PAGE.width}in;height:${PAGE.height - 0.005}in;aspect-ratio:auto;break-after:page;break-inside:avoid}.sl:last-child{break-after:auto}</style></head>
<body style="${escT(vars)}">${slides.map(s => `<section class="sl">${s.h}</section>`).join('')}</body></html>`;
}

let tail = Promise.resolve();
function print(BrowserWindow, doc) { const job = tail.then(() => one(BrowserWindow, doc)); tail = job.catch(() => {}); return job; }
async function one(BrowserWindow, doc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lgqbr-')), file = path.join(dir, 'qbr.html');
  let win = null;
  try {
    fs.writeFileSync(file, html(doc), { mode: 0o600 });
    win = new BrowserWindow({ show: false, backgroundColor: '#ffffff', webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, webviewTag: false, spellcheck: false } });
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await win.loadFile(file);
    const pdf = Buffer.from(await win.webContents.printToPDF({ printBackground: true, pageSize: PAGE, margins: { top: 0, bottom: 0, left: 0, right: 0 }, preferCSSPageSize: true, generateTaggedPDF: true }));
    if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('The PDF couldn’t be made.');
    return pdf;
  } finally {
    if (win && !win.isDestroyed()) await new Promise(r => { win.once('closed', r); win.close(); });
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
module.exports = { html, print, PAGE };
