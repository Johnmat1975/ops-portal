// Compliance Reports inside the Ops Portal (unified app, 0.11.0).
// The Compliance Reports main-process code (./ipc, ./report, ./secure, ./store) runs unchanged, with one shared ctx
// built here instead of by its own main.js. What it shares with the Ops Portal:
//   - the API key: ctx.creds reads the Ops Portal's credentials.bin (one key for the whole app). Saving or clearing the
//     key goes through the Ops Portal's own handlers (host.saveKey / host.clearKey), so caches, instance and client stay
//     in step.
//   - the instance and the client: ctx.settings takes instance and env from the Ops Portal's settings; picking a
//     client on a Compliance screen picks it for the whole app (host.setEnv).
//   - the engine: report code requires the Ops Portal's own panels, stack and API client (src/main).
// What stays its own: report data (drafts, snapshots, issued versions, branding, exclusions) in <userData>/reports/,
// sealed with its own data key (reports/datakey.bin), and its IPC channels, registered as cr:<channel>.
const fs = require('node:fs');
const path = require('node:path');
const { createSettings } = require('./settings-store');
const { createStore } = require('./store');
const { LiongardApi } = require('../api');
const IPC = require('./ipc/handle');
const { createJobs } = require('./ipc/conn');
const { createCreds, createApiFactory } = require('./secure/creds');

const SUBDIR = 'reports';

// host: { app, ipcMain, safeStorage, qa, getWin(), hostSettings() → { instance, env }, setEnv(env),
//         credentials() → { accessKey, accessSecret } | null, saveKey({ instance, accessKey, accessSecret }) → { environments },
//         clearKey(), complianceMarks?({ instance, envId }) → that client's Compliance at a glance marks }
function start(host) {
  const { app, ipcMain, qa } = host;
  const dir = path.join(app.getPath('userData'), SUBDIR);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const store = createStore(dir);
  const vault = host.safeStorage;
  const SET = createSettings(store);
  const hooks = new Map();

  // The key is the Ops Portal's. has/get read it; save/clear are refused here: the Ops Portal's handlers own them.
  const own = createCreds({ safeStorage: vault, store });
  const creds = {
    FILE: own.FILE,
    available: own.available,
    get: () => { const c = host.credentials(); return c && typeof c.accessKey === 'string' && typeof c.accessSecret === 'string' ? c : null; },
    has: () => !!creds.get(),
    save: () => { throw new Error('Save the Liongard key in Settings.'); },
    clear: () => {},
    redact(text, extra) {
      let out = String(text);
      for (const c of [creds.get(), extra]) {
        if (!c) continue;
        const secrets = [Buffer.from(`${c.accessKey}:${c.accessSecret}`).toString('base64'), c.accessSecret, c.accessKey];
        for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join('[redacted]');
      }
      return out;
    },
  };

  // Instance and client come from the Ops Portal; everything else (retention, report language…) is the reports' own.
  const settings = () => {
    const mine = SET.settings(), h = host.hostSettings() || {};
    const env = h.env && Number.isInteger(h.env.ID) && h.env.ID > 0 ? { ID: h.env.ID, Name: typeof h.env.Name === 'string' ? h.env.Name : `Environment ${h.env.ID}` } : null;
    return { ...mine, instance: h.instance || '', env };
  };
  const saveSettings = patch => {
    const p = { ...(patch || {}) };
    if ('env' in p) { host.setEnv(p.env || null); delete p.env; }
    delete p.instance;
    if (Object.keys(p).length) SET.saveSettings(p);
    return settings();
  };

  const ctx = {
    app, store, qa, dir,
    now: () => new Date(),
    userFile: n => store.file(n),
    settings,
    saveSettings,
    sealPin: () => {},          // the client lives in the Ops Portal's settings, not sealed here
    creds,
    safeStorage: vault,
    jobs: createJobs(),
    host,
    on: (ev, fn) => { hooks.set(ev, [...(hooks.get(ev) || []), fn]); },
    emit: async (ev, arg) => { for (const fn of hooks.get(ev) || []) await fn(arg); },
    send: (ch, payload) => {
      const w = host.getWin();
      if (IPC.EVENTS.includes(ch) && w && !w.isDestroyed()) w.webContents.send(IPC.PREFIX + ch, payload);
    },
  };
  ctx.api = createApiFactory({ app, qa, creds, settings, LiongardApi });

  const handle = IPC.createHandle({ ipcMain, scrub: s => creds.redact(s) });
  const ipcDir = path.join(__dirname, 'ipc');
  for (const f of fs.readdirSync(ipcDir).filter(n => n.endsWith('.js')).sort()) {
    const mod = require(path.join(ipcDir, f));
    if (typeof mod.register === 'function') mod.register(wrapConn(handle, ctx), ctx);
  }
  IPC.fillGaps(handle);
  return ctx;
}

// conn:saveKey and conn:clearKey from a Compliance screen go through the Ops Portal's own handlers, so there is one
// key, one instance and one set of caches. The Compliance hooks (keyChanged, clearKey) run from there (see main.js).
function wrapConn(handle, ctx) {
  const h = (channel, fn) => {
    // One brand for the whole app: after the Brand screen saves, the Ops Portal's report branding follows.
    if (channel === 'brand:save' || channel === 'brand:pickLogo') {
      return handle(channel, async (payload, e) => {
        const out = await fn(payload, e);
        if (!(out && out.canceled)) { try { ctx.host.brandChanged && ctx.host.brandChanged(ctx.brand()); } catch {} }
        return out;
      });
    }
    // The key being tried is not stored yet, so the handler's scrub can't know it: redact it here (as conn.js did), so
    // an error that echoes it (a 400 body, say) never reaches the page.
    // Deleting a client's report data (or all of it) also removes the copy of its logo in Ops Portal branding.
    if (channel === 'data:deleteClient' || channel === 'data:deleteAll') {
      return handle(channel, async (payload, e) => {
        const out = await fn(payload, e);
        const envId = channel === 'data:deleteClient' && payload && Number.isInteger(payload.envId) ? payload.envId : null;
        try { ctx.host.clientDataDeleted && ctx.host.clientDataDeleted(envId); } catch {}
        return out;
      });
    }
    if (channel === 'conn:saveKey') return handle(channel, async payload => {
      try { return await ctx.host.saveKey(payload || {}); }
      catch (err) { throw new Error(ctx.creds.redact((err && err.message) || String(err), payload && typeof payload === 'object' ? payload : null)); }
    });
    if (channel === 'conn:clearKey') return handle(channel, async () => { await ctx.host.clearKey(); return { ok: true }; });
    return handle(channel, fn);
  };
  h.registered = handle.registered;
  return h;
}

// Called by the Ops Portal when its key is cleared: stop report pulls, purge report data the data key protects,
// then delete the data key, as Compliance Reports' own conn:clearKey did.
async function onClearKey(ctx) {
  if (!ctx) return;
  await ctx.jobs.halt(async () => {
    await ctx.emit('clearKey');
    ctx.store.remove('datakey.bin');
    try { ctx.saveSettings({ lastTest: null }); } catch {}
  });
}

// The other way: Ops Portal Settings › Report branding saved. Its text fields (name, colour, prepared by, disclaimer,
// page size) are written to the Compliance Reports brand, through the Brand screen's own checks. Logos stay where they
// were chosen: the Brand screen re-encodes its logos itself (secure/images.js) and the Ops Portal copies those.
function mirrorFromHost(ctx, b) {
  if (!ctx || !b) return;
  const BR = require('./ipc/brand');
  const patch = {};
  if (typeof b.name === 'string') patch.name = b.name;
  if ('color' in b) patch.color = b.color || null;
  if (b.preparedBy && typeof b.preparedBy === 'object') patch.preparedBy = { name: b.preparedBy.name || '', role: b.preparedBy.role || '' };
  if (typeof b.disclaimer === 'string') patch.disclaimer = b.disclaimer;
  if (b.pageAuto) patch.pageSize = null;   // the Brand screen's "automatic" (Letter for US and CA) stays automatic
  else if (b.pageSize === 'A4' || b.pageSize === 'Letter') patch.pageSize = b.pageSize;
  BR.handlers.save(patch, ctx);
}

async function onKeyChanged(ctx, { instanceChanged }) {
  if (ctx) await ctx.emit('keyChanged', { instanceChanged });
}

// One accepted-risk register: this client's risks accepted in a report, added to Compliance at a glance's own marks. The
// other direction is host.complianceMarks({ instance, envId }), read by ipc/report.js. No reports store: marks unchanged.
function marksForPage(ctx, pin, marks) { return ctx ? require('./ipc/report').marksForPage(ctx, pin, marks) : marks; }

module.exports = { marksForPage, start, onClearKey, onKeyChanged, mirrorFromHost, SUBDIR };
