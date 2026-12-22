// About the app: what the About screen shows, "Copy details for support", the release
// notes link and the third-party licences. Plus the app menu (macOS app menu and Help menu), whose About item opens
// the screen through the app:show event.
// Never returns or copies the access key, a client name or any report content: version, system, engine, packs and
// the instance host only.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const loader = require('../report/loader');
const VENDORED = require('../engine/VENDORED.json');

const PRODUCT = 'Liongard Ops Portal';   // unified app (0.11.0): Compliance Reports is part of the Ops Portal
const RELEASES = 'https://github.com/Johnmat1975/ops-portal/releases';
const ENGINE_DIR = path.join(__dirname, '../..');   // unified app: one engine, the Ops Portal's own (src/main)

// Every vendored engine file still matches the hash recorded in VENDORED.json (the same check as
//at run time). Computed once: the files can't change while the app runs.
let engineOk;
function engineIntact() {
  if (engineOk !== undefined) return engineOk;
  try {
    engineOk = Object.entries(VENDORED.files).every(([f, m]) =>
      crypto.createHash('sha256').update(fs.readFileSync(path.join(ENGINE_DIR, f))).digest('hex') === m.sha256);
  } catch { engineOk = false; }
  return engineOk;
}

function systemOf() {
  const ver = typeof process.getSystemVersion === 'function' ? process.getSystemVersion() : os.release();
  const name = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }[process.platform] || process.platform;
  return `${name} ${ver}`;
}

// A newer version, if the daily check found one: { on, checkedAt, available: '0.14.0' | null }.
const updateOf = ctx => { try { const { url, ...u } = ctx.host.update(); return u; } catch { return { on: false, checkedAt: null, available: null }; } };

// AboutView: everything the screen needs. packs come from the loaded pack set (name, version, review date).
function viewOf(ctx) {
  const s = ctx.settings();
  const synth = !!(ctx.api && ctx.api.synth && ctx.api.synth());
  const loaded = (ctx.packs || loader.loadDefault)();
  const packs = Object.values(loaded.packs)
    .map(p => ({ id: p.id, name: p.name, version: String(p.version || ''), reviewBy: p.reviewBy || null }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    product: PRODUCT,
    version: ctx.app.getVersion(),
    packaged: !!ctx.app.isPackaged,
    pilot: /^0\./.test(ctx.app.getVersion()),
    system: systemOf(),
    arch: process.arch,
    electron: process.versions.electron || null,
    engine: { opsPortalVersion: VENDORED.opsPortalVersion, commit: VENDORED.commit, intact: engineIntact() },
    packs,
    instance: synth ? 'synthetic data (development)' : (s.instance ? `${s.instance}.app.liongard.com` : null),
    releaseNotes: `${RELEASES}/tag/v${ctx.app.getVersion()}`,
    update: updateOf(ctx),
  };
}

// The text "Copy details for support" puts on the clipboard. Plain text, no client or report data.
// `more`: lines from the Ops Portal's own diagnostics (errors, data ages, retries), already free of names, IDs and keys.
function detailsText(v, more = []) {
  return [
    `${v.product} ${v.version}${v.pilot ? ' (pilot)' : ''}${v.packaged ? '' : ' (development build)'}`,
    `${v.system} · ${v.arch}${v.electron ? ` · Electron ${v.electron}` : ''}`,
    `Engine: Ops Portal ${v.engine.opsPortalVersion} (${v.engine.commit}), integrity ${v.engine.intact ? 'OK' : 'FAILED'}`,
    `Packs: ${v.packs.map(p => `${p.id} ${p.version}`).join(', ')}`,
    `Instance: ${v.instance || 'not connected'}`,
    ...more,
    '(No access key, client data or report content is included.)',
  ].join('\n');
}

// Electron's own licence files sit beside the app: Contents/Resources on macOS, the install folder on Windows.
function licenceFile(ctx) {
  const res = process.resourcesPath || '';
  for (const p of [path.join(res, 'LICENSES.chromium.html'), path.join(res, '..', 'LICENSES.chromium.html')]) {
    try { if (fs.statSync(p).isFile()) return p; } catch {}
  }
  return null;
}

function register(handle, ctx) {
  const electron = ctx.electron || (() => { try { return require('electron'); } catch { return {}; } })();
  handle('app:about', () => viewOf(ctx));
  handle('app:copyDetails', () => {
    let more = []; try { more = ctx.host.diagnostics(); } catch { /* the basics are still worth copying */ }
    const text = detailsText(viewOf(ctx), more);
    electron.clipboard.writeText(text);
    return { ok: true, text };
  });
  handle('app:open', async p => {
    const target = p && p.target;
    if (target === 'releaseNotes') { await electron.shell.openExternal(viewOf(ctx).releaseNotes); return { ok: true }; }
    if (target === 'update') { const u = ctx.host && ctx.host.update && ctx.host.update(); if (!u || !u.url) return { ok: false, message: 'You have the latest version.' }; await electron.shell.openExternal(u.url); return { ok: true }; }
    if (target === 'licences') {
      const f = licenceFile(ctx);
      if (!f) return { ok: false, message: 'The full licence list ships with the installed app; this development copy doesn’t have it.' };
      const err = await electron.shell.openPath(f);
      return err ? { ok: false, message: err } : { ok: true };
    }
    throw new Error('Unknown link.');
  });
}

// The app menu. macOS: the app menu carries "About Liongard Compliance Reports"; Windows and Linux: File, Edit, View
// and Help ▸ About. Reload and developer tools only in a development copy.
function menuTemplate({ isMac, packaged, showAbout, openReleaseNotes }) {
  const about = { label: `About ${PRODUCT}`, click: showAbout };
  const view = { label: 'View', submenu: [
    ...(packaged ? [] : [{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' }]),
    { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
  ] };
  const help = { role: 'help', submenu: [
    ...(isMac ? [] : [about, { type: 'separator' }]),
    { label: 'Release notes', click: openReleaseNotes },
  ] };
  if (isMac) {
    return [
      { label: PRODUCT, submenu: [about, { type: 'separator' }, { role: 'services' }, { type: 'separator' },
        { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
      { role: 'editMenu' }, view, { role: 'windowMenu' }, help,
    ];
  }
  return [{ label: 'File', submenu: [{ role: 'quit' }] }, { role: 'editMenu' }, view, help];
}

module.exports = { register, viewOf, detailsText, menuTemplate, engineIntact, PRODUCT, RELEASES };
