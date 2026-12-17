// Electron main process: owns the API key, talks to Liongard, runs the reconciliation rules.
// The renderer only ever receives the computed page model.
const VALIDATE = require('./validate');
const { app, BrowserWindow, ipcMain, safeStorage, shell, dialog, session, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { LiongardApi, normaliseInstance } = require('./api');
const PANELS = require('./panels');
const LIFECYCLE = require('./panels/lifecycle');
const STACK = require('./stack');
const ICONS = require('./icons');
// Compliance Reports, built into this app (0.11.0): its own screens and report data, sharing this key, instance and client.
const REPORTS = require('./reports/boot');
const OPS_PROFILE = require('./reports/ops-profile');   // one client profile (the Compliance reports one)
let reports = null;   // its ctx, once started (app ready)
let mainWin = null;

// Dev runs (npm start) keep their original settings folder; installed copies use "Liongard Ops Portal".
if (!app.isPackaged) app.setName('liongard-ops-portal');

const userFile = n => path.join(app.getPath('userData'), n);
// Write to a temp file and rename, so a crash mid-write never leaves a half-written file.
// Owner-only file mode: settings and caches hold client names, people and devices; credentials.bin holds the encrypted key.
const writeFileSafe = (f, data) => { const t = userFile(`${f}.tmp`); fs.writeFileSync(t, data, { mode: 0o600 }); fs.renameSync(t, userFile(f)); };
// Caches can always be pulled again, so one that can't be read is simply treated as missing.
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(userFile(f), 'utf8')); } catch { return d; } };
const writeJson = (f, v) => writeFileSafe(f, JSON.stringify(v, null, 2));
// The MSP's own work (settings, statuses, marks, remediation, score history) can't be pulled again from Liongard.
// A missing file starts empty. A file that can't be parsed is set aside as <name>.corrupt-<time> (never overwritten),
// and the last good copy (<name>.bak, kept on every save) is used instead. Any other read error stops the save.
const STORES = ['settings.json', 'action-status.json', 'compliance-status.json', 'compliance-history.json', 'remediation.json', 'drift-ack.json', 'warranty-ext.json'];
const storeWarnings = [];
function readStore(f, d = {}) {
  let text;
  try { text = fs.readFileSync(userFile(f), 'utf8'); } catch (err) {
    if (err.code === 'ENOENT') return d;
    throw new Error(`Couldn't read your saved ${f} (${err.code || err.message}), so nothing was changed.`);
  }
  try { return JSON.parse(text); } catch {
    const aside = `${f}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    try { fs.renameSync(userFile(f), userFile(aside)); } catch { throw new Error(`Your saved ${f} is damaged and couldn't be set aside, so nothing was changed.`); }
    let back = null;
    try { back = JSON.parse(fs.readFileSync(userFile(`${f}.bak`), 'utf8')); } catch {}
    storeWarnings.push(`${f} was damaged. It was kept as ${aside}${back ? ' and the last good copy was restored' : '; nothing could be restored'}.`);
    if (back) writeFileSafe(f, JSON.stringify(back, null, 2));
    return back || d;
  }
}
function writeStore(f, v) {
  try { fs.copyFileSync(userFile(f), userFile(`${f}.bak`)); fs.chmodSync(userFile(`${f}.bak`), 0o600); } catch {}
  writeJson(f, v);
}
// The app's own pages: only they may call the main process, and only they may load in the window.
const OWN = require('node:url').pathToFileURL(path.join(__dirname, '../renderer')).href + '/';
const handle = (channel, fn) => ipcMain.handle(channel, (e, ...args) => {
  if (!e.senderFrame || e.senderFrame.parent || !e.senderFrame.url.startsWith(OWN)) throw new Error('Blocked: request did not come from the portal.');
  return fn(e, ...args);
});
// QA hooks (PORTAL_SNAPSHOT, PORTAL_EVAL, PORTAL_PDF…) only work in development, never in an installed copy.
const qa = n => (app.isPackaged ? undefined : process.env[n]);

let settings = { instance: '', env: null };   // nothing is shown until a key is saved and an environment chosen

function credentials() {
  try {
    const buf = fs.readFileSync(userFile('credentials.bin'));
    return JSON.parse(safeStorage.decryptString(buf));
  } catch { return null; }
}
function api() {
  const c = credentials();
  if (!c) throw new Error('No API key saved yet. Open Settings and add a Liongard access key.');
  return new LiongardApi({ instance: settings.instance, ...c });
}
// Bump when a collector's output shape changes, so caches from older builds are pulled again.
// v2 (0.4): caches without a version are treated as stale (they could lack keys newer pages expect, e.g. Cyber's alerts).
const CACHE_V = 3;   // v3: Identity also carries device links (People & devices)
// Caches are per instance, because environment IDs repeat across Liongard instances.
const cacheName = (panel, envId, instance = settings.instance) => `cache-${instance}-${panel}-${envId}.json`;
function readCache(panel, envId, instance = settings.instance) {
  const raw = readJson(cacheName(panel, envId, instance), null);
  // Never show another instance's data, and re-pull a cache written by an older build (or with no version) whose shape may differ.
  return raw && raw.instance === instance && raw.v === CACHE_V ? raw : null;
}
// Cached pages hold client people, emails and devices: any not refreshed for 30 days (7 or 90, set in Settings) is deleted at startup.
const CACHE_CHOICES = [7, 30, 90];
const cacheDays = () => CACHE_CHOICES.includes(settings.cacheDays) ? settings.cacheDays : 30;
// Old cache files from earlier builds (no instance in the name) are never read again: delete them, and lock down the rest.
function tidyCaches() {
  for (const f of fs.readdirSync(app.getPath('userData'))) {
    if (!/^cache-.*\.json$/.test(f)) continue;
    let old = /^cache-[a-z]+-\d+\.json$/.test(f);
    try { old = old || Date.now() - fs.statSync(userFile(f)).mtimeMs > cacheDays() * 864e5; } catch {}
    if (old) { try { fs.unlinkSync(userFile(f)); } catch {} continue; }
    try { fs.chmodSync(userFile(f), 0o600); } catch {}
  }
  for (const f of [...STORES, 'instance-profile.json', 'credentials.bin', 'icons.json', 'shift.json', 'standard.json', 'standard-history.json', 'drift-ack.json', 'warranty-ext.json', 'qbr-setup.json']) { try { fs.chmodSync(userFile(f), 0o600); } catch {} }
}
// Remove every cached page (on a new instance or key, when the key is cleared, or on request).
function clearCaches() {
  let n = 0;
  for (const f of fs.readdirSync(app.getPath('userData'))) if (/^cache-.*\.json$/.test(f)) { try { fs.unlinkSync(userFile(f)); n++; } catch {} }
  try { fs.unlinkSync(userFile('shift.json')); } catch {}   // All clients' "since your last visit" compares cached data, so it goes too
  return n;
}

handle('settings:get', () => ({ ...settings, hasKey: !!credentials(), ready: !!credentials() && !!settings.env, encryption: safeStorage.isEncryptionAvailable(), warnings: storeWarnings, cacheDays: cacheDays(), version: app.getVersion() }));

// A key, secret and instance as typed: plain strings of a sane length, no control characters (checked before anything is sent).
const KEY_RE = /^[\x21-\x7e]{1,512}$/;
// Shared with Compliance Reports (reports/boot.js host.saveKey): one key, one instance, one place that stores it.
async function saveKey({ instance, accessKey, accessSecret } = {}) {
  instance = normaliseInstance(instance);   // a pasted sign-in address ("https://acme.app.liongard.com/") is stored as "acme"
  if (!KEY_RE.test(typeof accessKey === 'string' ? accessKey : '') || !KEY_RE.test(typeof accessSecret === 'string' ? accessSecret : '')) throw new Error('Enter the access key and secret exactly as Liongard shows them.');
  if (refreshing && refreshing.auto) await stopAuto();   // a background collection never blocks saving a key
  if (inFlight || (reports && (reports.jobs.running() || reports.jobs.isHalted()))) throw new Error('A pull from Liongard is still running. Wait for it to finish, then save the key.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure key storage (macOS Keychain or Windows DPAPI) is not available, so the key was not saved.');
  const test = new LiongardApi({ instance, accessKey, accessSecret });
  let envs;
  try { envs = await test.environments(); }           // proves the key works before storing it
  catch (err) {   // an error body can echo what was sent: never hand the key or secret back to the page
    let m = String((err && err.message) || err);
    for (const x of [Buffer.from(`${accessKey}:${accessSecret}`).toString('base64'), accessSecret, accessKey]) if (x && x.length >= 4) m = m.split(x).join('[redacted]');
    throw new Error(m);
  }
  const old = credentials();
  const instanceChanged = instance !== settings.instance, keyChanged = !old || old.accessKey !== accessKey;
  writeFileSafe('credentials.bin', safeStorage.encryptString(JSON.stringify({ accessKey, accessSecret })));
  if (instance !== settings.instance) { clearCaches(); settings = { ...settings, env: null }; }   // a different instance: forget the old client and its data
  else if (!old || old.accessKey !== accessKey) clearCaches();   // a different key may see different clients: pull again with it
  settings = { ...settings, instance, lastTest: { at: new Date().toISOString(), environments: envs.length } };
  writeStore('settings.json', settings);
  try { fs.unlinkSync(userFile('instance-profile.json')); } catch {}   // a new key may see a different instance
  if (reports && (instanceChanged || keyChanged)) { try { await REPORTS.onKeyChanged(reports, { instanceChanged }); } catch {} }
  return { environments: envs.length };
}
handle('settings:saveKey', (_e, c) => saveKey(c));

// Clearing the key or the caches first stops every pull (Fetch all clients, Refresh all, a page loading) and waits for
// the call in progress to land, so nothing is written back to disk after the purge.
let pullsHalted = false;
async function haltPulls() {
  pullsHalted = true;
  if (fetchAll) fetchAll.stop = true;
  if (refreshing && refreshing.auto) await stopAuto();
  for (let i = 0; inFlight && i < 1200; i++) await new Promise(r => setTimeout(r, 50));   // at most a minute: one API call's worth
}
// Client logos copied from the Brand screen (sealed there) go when that client's report data is deleted, or all of them.
function dropClientLogos(envId) {
  const b = settings.branding; if (!b || !b.clientLogos) return;
  const next = envId == null ? {} : Object.fromEntries(Object.entries(b.clientLogos).filter(([k]) => k !== String(envId)));
  settings = { ...settings, branding: { ...b, clientLogos: next } };
  writeStore('settings.json', settings);
}
// Shared with Compliance Reports (host.clearKey): its report data is purged and its data key deleted first.
async function clearKey() {
  await haltPulls();
  try {
  if (reports) await REPORTS.onClearKey(reports);
  dropClientLogos(null);   // client logos are client data: they go with the report data
  try { fs.unlinkSync(userFile('credentials.bin')); } catch {}
  try { fs.unlinkSync(userFile('instance-profile.json')); } catch {}
  clearCaches();
  settings = { ...settings, env: null };
  writeStore('settings.json', settings);
  } finally { pullsHalted = false; }
}
handle('settings:clearKey', () => clearKey());

// Settings › Clear cached client data: every page pulled from Liongard is deleted (the key and the MSP's own work stay).
handle('cache:clear', async () => { await haltPulls(); try { return { removed: clearCaches() }; } finally { pullsHalted = false; } });


handle('envs:list', async () => api().environments());

// One client for the whole app: the Ops Portal pages and Compliance Reports (host.setEnv) both pick it here.
function setEnv(env) { settings = { ...settings, env: env == null ? null : VALIDATE.envChoice(env) }; writeStore('settings.json', settings); return settings.env; }
handle('env:select', (_e, env) => { const picked = setEnv(env); collectMissing(); return picked; });   // a client with no data here starts collecting straight away

// Which inspectors this MSP uses, discovered from the instance when the app connects and refreshed daily.
const discovering = new Map();   // per instance, so a key saved for another instance never gets this one's profile
async function instanceProfile(refresh) {
  const instance = settings.instance;
  const cached = readJson('instance-profile.json', null);
  if (!refresh && cached && cached.instance === instance && cached.v === STACK.PROFILE_V && Date.now() - new Date(cached.pulledOn) < 864e5) return cached;
  if (!discovering.has(instance)) discovering.set(instance, STACK.discoverInstance(api()).then(p => {
    p = { ...p, instance };
    if (instance === settings.instance) { writeJson('instance-profile.json', p); ICONS.ensureIcons(userFile('icons.json'), p.icons || []).catch(() => {}); }
    return p;
  }).finally(() => discovering.delete(instance)));
  return discovering.get(instance);
}
// Inspector icons for the pages ({ "lower-case alias": data URI }). Fetched once from Liongard's image host, then kept locally.
let iconsReady = null;
handle('icons:get', async () => {
  const have = ICONS.iconMap(userFile('icons.json'));
  if (Object.keys(have).length || !credentials()) return have;
  // First run (or an older profile without icon URLs): read the catalogue once and fetch the icons.
  iconsReady = iconsReady || (async () => {
    const prof = readJson('instance-profile.json', null);
    const list = prof && prof.icons ? prof.icons : (await api().inspectorCatalog()).map(i => ({ alias: i.Alias, url: i.Icon || i.Logo })).filter(x => x.alias && x.url);
    await ICONS.ensureIcons(userFile('icons.json'), list);
  })().catch(() => {}).finally(() => { iconsReady = null; });
  await Promise.race([iconsReady, new Promise(r => setTimeout(r, 150))]);   // never hold a page up for icons: a blocked image host could take minutes. The rest show on the next page.
  return ICONS.iconMap(userFile('icons.json'));
});

handle('stack:profile', async (_e, { refresh } = {}) => {
  if (!credentials()) return null;
  const p = await instanceProfile(refresh);
  return { pulledOn: p.pulledOn, environments: p.environments, catalogue: p.catalogue, metricCatalogue: p.metricCatalogue,
    inUse: p.inUse.map(({ envs, ...i }) => ({ ...i, envCount: envs.length })), notUsed: p.notUsed.length,
    env: settings.env ? STACK.pageFeeds(p, settings.env.ID) : null };
});

// Pages built from other pages' data: which part of their input is which page. They share one copy, so the numbers agree.
const PARTS = {
  cyber: { chg: 'changes', id: 'identity', cov: 'coverage', insp: 'inspectors', mail: 'email', net: 'network' },
  compliance: { cov: 'coverage', id: 'identity', mail: 'email', net: 'network', insp: 'inspectors', lic: 'licences' },
  wallboard: { insp: 'inspectors', mail: 'email' },
  lookup: { id: 'identity', cov: 'coverage', mail: 'email', ai: 'ai' },
  licences: { cov: 'coverage', id: 'identity' },
  actions: { cy: 'cyber', id: 'identity', cov: 'coverage', mail: 'email', net: 'network', insp: 'inspectors', lic: 'licences', life: 'lifecycle' },
  overview: { cy: 'cyber', id: 'identity', cov: 'coverage', mail: 'email', net: 'network', insp: 'inspectors', lic: 'licences', life: 'lifecycle' },
  maintenance: { cy: 'cyber', id: 'identity', cov: 'coverage', mail: 'email', net: 'network', insp: 'inspectors', lic: 'licences', life: 'lifecycle' },
};

// Load one page: from cache, or from Liongard when refreshing. `batch` (Refresh all) shares one API client and one
// timestamp across pages, and lets composite pages reuse parts already pulled in the same batch instead of pulling them again.
// Every load is pinned to the instance and client it started with (`ctx`), so switching client or key mid-pull
// can never cache or record one client's data under another.
let inFlight = 0;
async function loadPanel(id, opts = {}) {
  // The same page asked for twice while it's being collected (clicked away and back, or the background collection got
  // there first) waits for the one already running, instead of starting it again.
  const run = opts.batch && opts.batch.pages, k = `${id}|${opts.refresh ? 1 : 0}`;
  if (run && run.has(k)) return run.get(k);
  inFlight++;
  const p = loadPanelPinned(id, opts).finally(() => { inFlight--; if (run) run.delete(k); });
  if (run) run.set(k, p);
  return p;
}
// Is everything this page needs already on this computer? (Then opening it makes no Liongard calls.)
function onDisk(id, { env, instance }) {
  const cached = part => readCache(part, env.ID, instance), panel = PANELS[id], feed = STACK.FEEDS[id], parts = Object.values(PARTS[id] || {});
  if ((id === 'stack' || panel.usesStack || (feed && !feed.none)) && !cached('stack')) return false;
  return id === 'stack' || !!cached(id) || !!(panel.partsOnly && parts.length && parts.every(cached));
}
// Opening a page. Data already here is shown at once. If it isn't, the page joins this client's one shared collection
// (started now if need be), so its requests are made once however many pages are opened while it runs.
async function openPanel(id, { refresh } = {}) {
  const ctx = { instance: settings.instance, env: settings.env };
  if (refresh || !PANELS[id] || !credentials() || !ctx.env || pullsHalted || onDisk(id, ctx)) return loadPanel(id, { refresh });
  collectMissing();
  const key = statusKey(ctx), batch = sessions.get(key) || newSession(ctx);
  batch.users++;
  try { return await loadPanel(id, { batch }); } finally { batch.users--; endSession(key, batch); }
}
async function loadPanelPinned(id, { refresh, batch, cachedOnly, ctx: pin } = {}) {
  const panel = PANELS[id];
  if (!panel) throw new Error(`Unknown panel "${id}".`);
  if (!credentials()) throw new Error('Connect to Liongard first: open the portal page and enter your API key.');
  // `pin` (cached-only reads of another client, for the switcher's last-known state) never reaches Liongard.
  if (pin && !cachedOnly) throw new Error('Bad request.');
  if (pullsHalted && !cachedOnly) throw new Error('Cached data is being cleared. Try again in a moment.');
  const ctx = (batch && batch.ctx) || pin || { instance: settings.instance, env: settings.env };
  const { env, instance } = ctx;
  if (!env) throw new Error('Pick an environment on the portal page first.');
  const key = statusKey(ctx);
  const client = (batch && batch.client) || api();   // one client per load, so pages and the stack share memoised API calls
  const stamp = () => (batch && batch.pulledOn) || new Date().toISOString();
  const meta = () => ({ source: 'api', pulledOn: stamp(), instance, v: CACHE_V });
  const cache = (part, raw) => writeJson(cacheName(part, env.ID, instance), raw);
  const cached = part => readCache(part, env.ID, instance);
  // Cached only (launcher badges, the side menu and the health ribbon): never call Liongard. If this page, its parts or
  // the stack it reads aren't all on this computer, say so with null instead of pulling them.
  if (cachedOnly) {
    const parts0 = PARTS[id] || {};
    const feed0 = STACK.FEEDS[id];
    const needStack = id === 'stack' || panel.usesStack || (feed0 && !feed0.none);
    const have = id === 'stack' || cached(id) || (panel.partsOnly && Object.values(parts0).length && Object.values(parts0).every(p => cached(p)));
    if (!have || (needStack && !cached('stack'))) return null;
    refresh = false;
  }
  // Lists Liongard cut off at a page limit during this load, kept in the cache so "Partial data" survives Refresh all.
  const cutBefore = (client.truncated || []).length;
  const cutNow = () => (client.truncated || []).slice(cutBefore);
  // The stack (every inspector's Liongard metrics) is pulled at most once per load.
  let stackRaw = null;
  const getStack = async () => {
    if (stackRaw) return stackRaw;
    if (batch && batch.stack) return (stackRaw = batch.stack);
    stackRaw = !refresh && cached('stack');
    if (!stackRaw) { const from = (client.truncated || []).length; stackRaw = { ...(await STACK.collectEnv(client, env)), ...meta() }; if (client.stopped) throw new Error('Stopped: another client was picked.'); stackRaw.truncated = (client.truncated || []).slice(from); cache('stack', stackRaw); }
    if (batch) batch.stack = stackRaw;
    return stackRaw;
  };
  if (id === 'stack') { const st = await getStack(); return { ...panel.compute(st), instance, envId: env.ID, truncated: st.truncated || [] }; }
  const parts = PARTS[id] || {};
  let raw = !refresh && cached(id);
  // A page built only from other pages (partsOnly) is assembled from their caches when they're all there: no new pull.
  if (!raw && !refresh && panel.partsOnly) {
    const got = Object.entries(parts).map(([k, part]) => [k, cached(part)]);
    if (got.every(([, c]) => c)) raw = { environment: env, ...Object.fromEntries(got), source: 'cache', pulledOn: got.map(([, c]) => c.pulledOn).sort()[0], instance, v: CACHE_V };
  }
  if (!raw) {
    // In a batch, a composite page's parts that were already pulled are reused rather than pulled again.
    const fresh = batch ? Object.fromEntries(Object.entries(parts).map(([k, part]) => [k, batch.raws[part]]).filter(([, v]) => v)) : {};
    const collected = await panel.collect(client, env, fresh);   // composite collectors skip the parts in `fresh`
    if (client.stopped) throw new Error('Stopped: another client was picked.');   // never keep a half-read page
    raw = { ...collected, ...fresh, ...meta() };
    raw.truncated = [...new Set([...cutNow(), ...Object.values(fresh).flatMap(f => f.truncated || [])])];
    cache(id, raw);
    if (batch) batch.raws[id] = raw;
    // A page built from other pages refreshes them too, so they show the same data.
    for (const [k, part] of Object.entries(parts)) if (raw[k] && !raw[k].error && !fresh[k]) {
      const partRaw = { ...raw[k], environment: env, ...meta(), truncated: raw.truncated };
      cache(part, partRaw); if (batch) batch.raws[part] = partRaw;
    }
  } else {
    // ..and reads their latest data, so a refresh on Identity shows on Cyber security straight away.
    for (const [k, part] of Object.entries(parts)) { const c = cached(part); if (c && !(c.pulledOn < raw.pulledOn)) raw = { ...raw, [k]: c }; }   // never swap in older data
  }
  // Stack coverage shows when each agent last checked in: those times come from the tools' device lists that Identity reads.
  if (id === 'actions' || id === 'overview' || id === 'maintenance') raw = { ...raw, statuses: readStore('action-status.json')[key] || {}, remediation: readStore('remediation.json')[key] || {} };
  // Compliance: the client's profile (which frameworks apply), the MSP's marks and answers, and the saved score history.
  // one client profile. The Compliance reports profile is the source; the page's own record only adds its view settings
  // (target, frameworks added or taken out). A legacy record with answers is migrated on this first read (reports/ops-profile.js).
  const cprof = id === 'compliance' ? complianceProfileFor(instance, env) : null;
  if (id === 'compliance') raw = { ...raw, profile: cprof.profile, marks: readStore('compliance-status.json')[key] || {}, history: readStore('compliance-history.json')[key] || [], remediation: readStore('remediation.json')[key] || {} };
  // Warranty extensions the MSP set: this client's and the MSP-wide default, for the Lifecycle page and the pages built on it.
  if (id === 'lifecycle') raw = { ...raw, warrantyExt: warrantyExtFor(instance, env.ID) };
  if ((id === 'actions' || id === 'overview' || id === 'maintenance') && raw.life && !raw.life.error) raw = { ...raw, life: { ...raw.life, warrantyExt: warrantyExtFor(instance, env.ID) } };
  if (id === 'coverage') { const idc = cached('identity'); if (idc && Array.isArray(idc.links)) raw = { ...raw, checkins: idc.links.map(l => ({ host: l.host, source: l.source, seen: l.seen })) }; }
  // The client's coverage policy (what workstations and servers must have), set on the Stack coverage page.
  if (settings.msp) raw = { ...raw, msp: settings.msp };   // the MSP's own domains and account names, set on the Identity page
  // One rule for "stale" on every page (Settings › Defaults): devices not seen, accounts not signed in.
  const D = settings.defaults || {};
  raw = { ...raw, asOf: new Date().toISOString(), thresholds: { device: D.staleDevice || 45, account: D.staleAccount || 90 } };
  // A client with no compliance profile of its own starts from the MSP's default region and target.
  if (id === 'compliance' && !raw.profile && (D.region || D.target)) raw = { ...raw, profile: { industry: '', region: D.region || '', cards: false, insurance: false, iso: false, extra: [], hidden: [], target: D.target || 8, fromDefaults: true } };
  // The client's own policy, or the MSP's default (marked, so it only asks for tools the client actually runs).
  const pol = (settings.coveragePolicy || {})[env.ID] || (D.coveragePolicy && { ...D.coveragePolicy, fromDefault: true });
  if (pol) raw = { ...raw, policy: id === 'coverage' ? pol : raw.policy, coveragePolicy: pol };
  // Pages that read every inspector's metric findings get them alongside their own data (computed once, used twice).
  const feed = STACK.FEEDS[id];
  let stackEnv = null, stackErr = null;
  if (panel.usesStack || (feed && !feed.none)) { try { stackEnv = STACK.computeEnv({ ...(await getStack()), asOf: raw.asOf }); } catch (err) { stackErr = String(err.message || err); } }
  const model = { ...panel.compute(panel.usesStack && stackEnv ? { ...raw, stack: stackEnv } : raw), instance, envId: env.ID,
    truncated: [...new Set([...(raw.truncated || []), ...cutNow()])], warnings: storeWarnings.slice() };
  if (cprof) model.profileStore = cprof.store;   // 'reports': the page edits the profile on the Compliance reports Profile screen
  // Save this pull's scores for the trend: one snapshot per data pull (recomputing the same pull replaces it), 120 at most.
  if (!cachedOnly && id === 'compliance' && model.snapshot && model.snapshot.at) {
    const all = readStore('compliance-history.json');
    all[key] = [...(all[key] || []).filter(h => h.at !== model.snapshot.at), model.snapshot].sort((a, b) => a.at.localeCompare(b.at)).slice(-120);
    writeStore('compliance-history.json', all);
  }
  // Record what this pull says about each remediation item, so the Action plan can show it without recomputing Compliance.
  if (!cachedOnly && id === 'compliance' && model.remediation && model.remediation.length) {
    const all = readStore('remediation.json'), mine = all[key] || {};
    let changed = false;
    for (const r of model.remediation) if (mine[r.id] && (mine[r.id].state !== r.state || mine[r.id].seenAt !== model.pulledOn)) { mine[r.id] = { ...mine[r.id], state: r.state, seenAt: model.pulledOn }; changed = true; }
    if (changed) { all[key] = mine; writeStore('remediation.json', all); }
  }
  // Every page also gets what the client's other inspectors report, through Liongard's metrics.
  if (feed && !feed.none) model.more = stackEnv ? STACK.feedFor(id, stackEnv) : { error: stackErr || 'No metric data' };
  return model;
}

handle('panel:load', (_e, { id, refresh } = {}) => openPanel(id, { refresh }));
// A page's model from what's already cached on this computer, or null. Never calls Liongard (launcher badges, ribbon).
handle('panel:cached', (_e, { id, envId } = {}) => {
  if (!PANELS[id] || !credentials()) return null;
  if (envId == null) return settings.env ? loadPanel(id, { cachedOnly: true }) : null;
  // Another client's last-known state: only the Overview, only from this computer's caches.
  if (id !== 'overview' || !Number.isInteger(+envId) || +envId <= 0 || +envId > 1e9) throw new Error('Bad request.');
  return clientState(+envId);
});
// Each page's own verdict (Act now, Review…) for the side menu, worked out by the rule the page's status band uses
// (shared.js bandTone), so no dot never means "fine" when the page itself says Act now. From caches only, and remembered
// until one of them, a saved status or the day changes.
const pageTone = m => {
  const zero = v => v === 0 || v === '0' || /^0(\s|%|$)/.test(String(v ?? '')), ks = ((m && m.kpis) || []).filter(k => k && k.v !== '—' && k.v != null);
  return ks.some(k => k.sev === 'bad' && !zero(k.v)) ? 'act' : ks.some(k => k.sev === 'warn' && !zero(k.v)) ? 'review' : '';
};
const TONE_PAGES = ['overview', 'maintenance', 'changes', 'inspectors', 'identity', 'coverage', 'email', 'cyber', 'compliance', 'licences', 'lifecycle', 'ai', 'network', 'stack'];
let toneMemo = { k: '', v: null };
handle('panel:tones', async () => {
  if (!settings.env || !credentials()) return {};
  const ctx = { instance: settings.instance, env: settings.env };
  const k = JSON.stringify([ctx.instance, ctx.env.ID, TONE_PAGES.concat('stack').map(p => mtime(cacheName(p, ctx.env.ID, ctx.instance))), mtime('action-status.json'), mtime(WARRANTY_FILE), settings.defaults || null, settings.msp || null, (settings.coveragePolicy || {})[ctx.env.ID] || null, new Date().toISOString().slice(0, 10)]);
  if (toneMemo.k === k) return toneMemo.v;
  const v = {};
  for (const id of TONE_PAGES) { const m = await loadPanel(id, { cachedOnly: true, ctx }).catch(() => null), t = pageTone(m); if (t) v[id] = t; await new Promise(r => setImmediate(r)); }   // let other requests through between pages
  toneMemo = { k, v };
  return v;
});
// A small summary of a client's cached Overview, recomputed only when something it depends on changes: that client's
// caches, the saved statuses and remediation list, the MSP settings that feed its rules (stale thresholds, MSP
// accounts, the client's coverage policy) or the app version. Never calls Liongard.
// status: 'loaded' (a usable Overview), 'partial' (some cache files, but not enough to build the Overview: open the
// client and Refresh all) or 'not-loaded' (nothing on this computer). No person, email or device names in it.
const PORTFOLIO = require('./portfolio');
const SUMMARY_PARTS = ['overview', 'stack', 'cyber', 'identity', 'coverage', 'email', 'network', 'inspectors', 'lifecycle', 'licences', 'changes'];
const stateMemo = new Map();
const mtime = f => { try { return fs.statSync(userFile(f)).mtimeMs; } catch { return 0; } };
async function clientSummary(envId) {
  const instance = settings.instance;
  const files = SUMMARY_PARTS.map(p => mtime(cacheName(p, envId, instance)));
  // Not settings.json's own time: choosing a client rewrites it, which would drop every client's memo on each switch.
  const deps = JSON.stringify({ d: settings.defaults || null, m: settings.msp || null, p: (settings.coveragePolicy || {})[envId] || null });
  // Our standard's rules, and the day (the 30-day change window moves with it).
  const sig = [...files, mtime('action-status.json'), mtime('remediation.json'), mtime(STANDARD_FILE), mtime(WARRANTY_FILE), new Date().toISOString().slice(0, 10), app.getVersion(), CACHE_V, deps].join('|');
  const k = `${instance}|${envId}`, hit = stateMemo.get(k);
  if (hit && hit.sig === sig) return hit.v;
  let v = { envId, name: '', status: 'not-loaded', pulledOn: null, areas: [], queue: [], due: [], missing: [] };
  if (files.some(Boolean)) {
    const known = settings.env && +settings.env.ID === envId ? settings.env : { ID: envId, Name: '' };
    const m = await loadPanel('overview', { cachedOnly: true, ctx: { instance, env: known } }).catch(() => null);
    v = m ? { envId, name: (m.environment && m.environment.Name) || known.Name || '', status: 'loaded', pulledOn: m.pulledOn || null,
      areas: (m.areas || []).map(a => ({ key: a.key, t: a.t, page: a.page, state: a.state, critical: a.critical, high: a.high, count: a.count, headline: (a.board && a.board.headline) || null, top: (a.board && a.board.top) || [] })),
      queue: m.queue || [], due: m.due || [], dates: m.dates || [], missing: m.missing || [],
      changes: PORTFOLIO.changesFor(await loadPanel('changes', { cachedOnly: true, ctx: { instance, env: known } }).catch(() => null)),
      insight: await clientInsight(instance, known) }
      : { ...v, status: 'partial' };
  }
  stateMemo.set(k, { sig, v });
  return v;
}
// Changes you didn't make, Doesn't add up and Our standard for one client, from its caches only (no names in it).
const INSIGHT = require('./insight');
const STANDARD_FILE = 'standard.json', HISTORY_FILE = 'standard-history.json', ACK_FILE = 'drift-ack.json';
const standardRules = () => INSIGHT.standardRules(readStore(STANDARD_FILE, {}));
// The saved standard, cleaned: known rules only, targets clamped. Used by the editor and by Import.
function cleanStandard(rules) {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) throw new Error('Bad request.');
  const out = {};
  for (const r of INSIGHT.RULES) { const x = rules[r.id]; if (!x || typeof x !== 'object') continue;
    const t = +x.target; out[r.id] = { on: x.on !== false, ...(Number.isFinite(t) ? { target: Math.max(0, Math.min(r.pct ? 100 : 1000, Math.round(t))) } : {}) }; }
  return { rules: out };
}
// "Ours: expected" marks, kept like the other saved work: {"<instance>|<client>": {"<change id>": {at}}}, so they're
// backed up (.bak), recovered if damaged, and travel in Export and Import. Older files ({instance: {client: [ids]}})
// are converted the first time they're read.
function readAcks() {
  const all = readStore(ACK_FILE, {});
  const old = Object.entries(all).filter(([k, v]) => !k.includes('|') && v && typeof v === 'object' && !Array.isArray(v));
  if (!old.length) return all;
  const out = Object.fromEntries(Object.entries(all).filter(([k]) => k.includes('|')));
  for (const [inst, byEnv] of old) for (const [env, ids] of Object.entries(byEnv)) if (Array.isArray(ids) && /^\d+$/.test(env))
    out[`${inst}|${env}`] = { ...Object.fromEntries(ids.map(String).filter(id => /^[\w-]{1,40}$/.test(id)).map(id => [id, { at: null }])), ...(out[`${inst}|${env}`] || {}) };
  writeStore(ACK_FILE, out);
  return out;
}
// The board's view: {client: [change ids]} for one instance.
const acksFor = instance => Object.fromEntries(Object.entries(readAcks()).filter(([k]) => k.startsWith(`${instance}|`)).map(([k, v]) => [k.slice(instance.length + 1), Object.keys(v || {})]));
async function insightModels(instance, env) {
  const get = id => loadPanel(id, { cachedOnly: true, ctx: { instance, env } }).catch(() => null);
  const [id, cov, cy, em, insp] = [await get('identity'), await get('coverage'), await get('cyber'), await get('email'), await get('inspectors')];
  return { id, cov, cy, em, insp };
}
async function clientInsight(instance, env) {
  const models = await insightModels(instance, env);
  return { drift: INSIGHT.drift(readCache('changes', env.ID, instance)) || [], mismatch: INSIGHT.mismatches(models), standard: INSIGHT.standard(models, standardRules()) };
}

// The client switcher's last-known state (the shape it has always had), from the same summary.
async function clientState(envId) {
  const v = await clientSummary(envId);
  if (v.status !== 'loaded') return null;
  const by = s => v.areas.filter(a => a.state === s).map(a => a.t);
  return { envId, name: v.name, pulledOn: v.pulledOn, act: by('act').length, review: by('review').length, unknown: by('unknown').length, none: by('none').length, actAreas: by('act'), reviewAreas: by('review') };
}

// ---------- All clients (Command Centre) ----------
// Every client with data on this computer, plus the clients the renderer already knows from the switcher's list (so
// the ones never pulled show as Not loaded). Built from caches only: this handler never calls Liongard.
// "Since your last visit" keeps keys and states only (no names) in shift.json, per instance.
const SHIFT_FILE = 'shift.json';
function cachedEnvIds(instance) {
  const pre = `cache-${instance}-`, ids = new Set();
  for (const f of fs.readdirSync(app.getPath('userData'))) {
    if (!f.startsWith(pre)) continue;
    const m = /^([a-z]+)-(\d+)\.json$/.exec(f.slice(pre.length));
    if (m && SUMMARY_PARTS.includes(m[1])) ids.add(+m[2]);
  }
  return ids;
}
// `peek` (the front page's card counts): the same board, but it doesn't count as a visit or add a trend point.
handle('portfolio:summary', async (e, { envs, peek } = {}) => {
  if (!credentials()) throw new Error('Connect to Liongard first: open the portal page and enter your API key.');
  const instance = settings.instance;
  // The client list the renderer holds (IDs and names from Liongard's environment list). Checked, never trusted for paths.
  const names = new Map();
  if (envs != null) {
    if (!Array.isArray(envs) || envs.length > 5000) throw new Error('Bad request.');
    for (const x of envs) { const id = +(x && x.ID); if (Number.isInteger(id) && id > 0 && id <= 1e9) names.set(id, String((x && x.Name) || '').slice(0, 200)); }
  }
  const ids = [...new Set([...names.keys(), ...cachedEnvIds(instance)])].sort((a, b) => a - b);
  const clients = [];
  for (let i = 0; i < ids.length; i++) {
    if (instance !== settings.instance) throw new Error('The Liongard instance changed while the board was loading. Open it again.');
    try { e.sender.send('portfolio:progress', { n: i, of: ids.length }); } catch {}
    const s = await clientSummary(ids[i]);
    clients.push({ ...s, name: names.get(ids[i]) || s.name || `Client ${ids[i]}` });
    await new Promise(setImmediate);   // keep the window responsive on a large instance
  }
  const now = Date.now();
  const all = readJson(SHIFT_FILE, {});
  const next = PORTFOLIO.rollVisit(all[instance], PORTFOLIO.snapshot(clients, now), now);
  const out = PORTFOLIO.summarise({ clients, base: next.base, now });
  // Keep only clients still on this computer, so a deleted cache doesn't linger in the comparison.
  const keep = new Set(clients.filter(c => c.status === 'loaded').map(c => String(c.envId)));
  if (next.base && next.base.clients) next.base = { ...next.base, clients: Object.fromEntries(Object.entries(next.base.clients).filter(([k]) => keep.has(k))) };
  if (!peek) try { writeJson(SHIFT_FILE, { ...all, [instance]: next }); } catch {}
  // Our standard's trend: one score per client per dataprint day, kept on this computer (scores only, no names).
  const histAll = readJson(HISTORY_FILE, {});
  let hist = histAll[instance] || {};
  for (const c of clients) if (c.status === 'loaded' && c.insight && c.pulledOn) hist = INSIGHT.rollHistory(hist, c.envId, String(c.pulledOn).slice(0, 10), c.insight.standard.score);
  if (!peek) try { writeJson(HISTORY_FILE, { ...histAll, [instance]: hist }); } catch {}
  const staleById = new Map(out.rows.map(r => [r.envId, r.stale]));
  const seen = next.base && next.base.clients ? Object.fromEntries(Object.entries(next.base.clients).filter(([, v]) => v && Array.isArray(v.drift)).map(([k, v]) => [k, v.drift])) : {};
  const insight = INSIGHT.board({ clients: clients.map(c => ({ ...c, stale: !!staleById.get(+c.envId) })), since: out.since && out.since.baselineAt, seen,
    acks: acksFor(instance), history: hist, rules: standardRules(), now });
  for (const c of clients) delete c.insight;
  return { instance, ...out, insight };
});
// "Mark all as seen": what's on the board now becomes the comparison point.
handle('portfolio:seen', () => {
  const instance = settings.instance, all = readJson(SHIFT_FILE, {}), mine = all[instance];
  if (!mine || !mine.last) return null;
  const at = new Date().toISOString();
  writeJson(SHIFT_FILE, { ...all, [instance]: { base: { ...mine.last, at }, last: { ...mine.last, at } } });
  return at;
});

// One client's names behind a board item, read on demand: the rows of a mismatch, or one change in full.
const validEnv = x => { const id = +x; if (!Number.isInteger(id) || id <= 0 || id > 1e9) throw new Error('Bad request.'); return id; };
handle('insight:detail', async (_e, { envId, kind, id } = {}) => {
  if (!credentials()) throw new Error('Connect to Liongard first: open the portal page and enter your API key.');
  const instance = settings.instance, env = { ID: validEnv(envId), Name: '' };
  if (kind === 'change') return INSIGHT.driftDetail(readCache('changes', env.ID, instance), String(id).slice(0, 40));
  if (!INSIGHT.MISMATCH.some(m => m.key === kind)) throw new Error('Bad request.');
  const { id: idm, cov } = await insightModels(instance, env);
  if (!idm && !cov) return null;
  return INSIGHT.mismatchDetail(kind, { id: idm || { rows: [], groups: [] }, cov: cov || { rows: [], align: [] } }).slice(0, 500);
});
// "Ours: expected": a change the MSP made on purpose, kept per instance and client (change IDs only).
handle('insight:ack', (_e, { envId, id, on } = {}) => {
  const env = String(validEnv(envId)), key = String(id).slice(0, 40);
  if (!/^[\w-]{1,40}$/.test(key)) throw new Error('Bad request.');
  const all = readAcks(), k = `${settings.instance}|${env}`, mine = { ...(all[k] || {}) };
  if (on) mine[key] = { at: new Date().toISOString() }; else delete mine[key];
  const ids = Object.keys(mine);
  all[k] = Object.fromEntries(ids.slice(-2000).map(i => [i, mine[i]]));
  writeStore(ACK_FILE, all);
  return Object.keys(all[k]);
});
// Warranty extensions (many MSPs sell 2 or 3 extra years): an MSP-wide default under "<instance>|0", and per client
// { '*': {years} } for all its devices or { 'h:<host>': {years} } for one device. 0 years means "no extension here".
const WARRANTY_FILE = 'warranty-ext.json';
function warrantyExtFor(instance, envId) {
  const all = readStore(WARRANTY_FILE, {}), msp = (all[`${instance}|0`] || {})['*'];
  return { ...(all[`${instance}|${envId}`] || {}), ...(msp ? { msp } : {}) };
}
handle('warranty:get', () => {
  const all = readStore(WARRANTY_FILE, {}), pre = `${settings.instance}|`, y = v => (v && Number.isInteger(v.years) ? v.years : null);
  const clients = {};
  for (const [k, v] of Object.entries(all)) if (k.startsWith(pre) && k !== `${pre}0` && v && y(v['*']) != null) clients[k.slice(pre.length)] = y(v['*']);
  return { msp: y((all[`${pre}0`] || {})['*']), clients, max: LIFECYCLE.EXT_MAX };
});
// envId 0 (or null) is the MSP default. hosts: set those devices only. years null removes the setting (back to the default).
handle('warranty:set', (_e, { envId, hosts, years } = {}) => {
  const env = envId == null || +envId === 0 ? 0 : validEnv(envId);
  if (years != null && !(Number.isInteger(years) && years >= 0 && years <= LIFECYCLE.EXT_MAX)) throw new Error('Choose 0 to 5 years.');
  if (hosts != null && (!Array.isArray(hosts) || !env || hosts.length > 500 || hosts.some(h => typeof h !== 'string' || !h.trim() || h.length > 255))) throw new Error('Bad request.');
  const all = readStore(WARRANTY_FILE, {}), k = `${settings.instance}|${env}`, mine = { ...(all[k] || {}) };
  for (const id of hosts ? hosts.map(LIFECYCLE.hostKey) : ['*']) { if (years == null) delete mine[id]; else mine[id] = { years, at: new Date().toISOString() }; }
  if (Object.keys(mine).length) all[k] = mine; else delete all[k];
  writeStore(WARRANTY_FILE, all);
  if (!env) stateMemo.clear();   // the default touches every client
  return true;
});
// Our standard: which rules are on, and each percentage rule's target.
handle('standard:get', () => standardRules());
handle('standard:set', (_e, { rules } = {}) => {
  writeStore(STANDARD_FILE, cleanStandard(rules));
  stateMemo.clear();
  return standardRules();
});

// Action plan statuses (done, in progress, accepted risk…), kept on this computer per instance and client.
const ACTION_STATUS = ['open', 'progress', 'ticketed', 'done', 'accepted', 'na'];
// A PSA ticket number: free text, kept short and plain so it can't carry markup or paths.
const TICKET_RE = /^[A-Za-z0-9#._\/ -]{0,40}$/;
const statusKey = (ctx = settings) => `${ctx.instance}|${ctx.env && ctx.env.ID}`;
handle('actions:setStatus', (_e, { key, status, count, title, ticket } = {}) => {
  if (!settings.env || typeof key !== 'string' || key.length > 200 || !ACTION_STATUS.includes(status)) throw new Error('Bad request.');
  if (ticket != null && (typeof ticket !== 'string' || !TICKET_RE.test(ticket.trim()))) throw new Error('A ticket number can have letters, numbers, spaces and # . _ / - (40 at most).');
  const store = readStore('action-status.json');
  const mine = store[statusKey()] || (store[statusKey()] = {});
  if (status === 'open') delete mine[key];
  else mine[key] = { status, at: new Date().toISOString(), count: Number.isFinite(+count) ? +count : null, title: String(title || '').slice(0, 200), ...(status === 'ticketed' && ticket ? { ticket: ticket.trim() } : {}) };
  writeStore('action-status.json', store);
  return mine[key] || { status: 'open' };
});

// Compliance marks (done, attested, exception) and answers to the policy questions, per instance and client.
// Keys: a check ("mfa"), a policy question ("q:riskAssess"), or a framework control ("c:CE:A7.R4", "c:HIPAA:164.308(a)(1)(ii)(A)").
// Controls take an attestation, the MSP's own evidence ("recorded", with a result) or an accepted risk; each with who,
// the evidence reference and an expiry, shown under Record evidence on Compliance at a glance, apart from Liongard's results.
const MARK_STATES = ['done', 'attested', 'recorded', 'exception', 'yes', 'partly', 'no', 'clear'];
const RECORD_RESULTS = ['met', 'partly', 'notmet', 'na'];
handle('compliance:mark', (_e, { key, state, note, by, until, ref, result } = {}) => {
  const ctl = typeof key === 'string' && /^c:[A-Z0-9]{2,6}:[A-Za-z0-9.()\- ]{1,40}$/.test(key);
  if (!settings.env || typeof key !== 'string' || !(ctl || /^(q:)?[A-Za-z0-9]{1,40}$/.test(key)) || !MARK_STATES.includes(state)) throw new Error('Bad request.');
  if (state === 'recorded' && (!ctl || !RECORD_RESULTS.includes(result))) throw new Error('Choose a result.');
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new Error('Bad date.');
  const store = readStore('compliance-status.json');
  const mine = store[statusKey()] || (store[statusKey()] = {});
  if (state === 'clear') delete mine[key];
  else mine[key] = { state, at: new Date().toISOString(), note: String(note || '').slice(0, ctl ? 1000 : 300), by: String(by || '').slice(0, 120), until: until || null,
    ...(ctl ? { ref: String(ref || '').slice(0, 200), result: state === 'recorded' ? result : null } : {}) };
  writeStore('compliance-status.json', store);
  return mine[key] || null;
});
// Remediation list: items added from the Compliance drill-down (a person, device, domain, firewall…), with severity,
// owner, due date and status. Kept per instance and client; Compliance checks each one against every data pull.
const REM_STATUS = ['open', 'progress', 'done'], REM_SEV = ['Critical', 'High', 'Medium', 'Low'];
const remId = (check, t) => `${check}|${t}`.slice(0, 300);
handle('remediation:add', (_e, items = []) => {
  if (!settings.env || !Array.isArray(items) || items.length > 500) throw new Error('Bad request.');
  const all = readStore('remediation.json'), mine = all[statusKey()] || (all[statusKey()] = {});
  const str = (v, n) => String(v ?? '').slice(0, n);
  const link = l => l && typeof l === 'object' ? Object.fromEntries(['identityId', 'deviceId', 'systemId', 'systemDetailId', 'lpId', 'inspectorId'].filter(k => l[k] != null).map(k => [k, str(l[k], 120)])) : null;
  for (const i of items) {
    if (!i || !/^[A-Za-z0-9]{1,40}$/.test(i.check || '') || !i.t) continue;
    const id = remId(i.check, str(i.t, 200));
    if (!mine[id]) mine[id] = { check: i.check, checkName: str(i.checkName, 120), kind: str(i.kind, 20), t: str(i.t, 200), d: str(i.d, 300), tool: str(i.tool, 80), link: link(i.link), sev: REM_SEV.includes(i.sev) ? i.sev : 'Medium', owner: '', due: null, status: 'open', at: new Date().toISOString(), doneAt: null };
  }
  writeStore('remediation.json', all);
  return Object.keys(mine).length;
});
handle('remediation:update', (_e, { id, sev, owner, due, status, remove } = {}) => {
  if (!settings.env || typeof id !== 'string' || id.length > 300) throw new Error('Bad request.');
  const all = readStore('remediation.json'), mine = all[statusKey()] || {};
  const r = mine[id]; if (!r) throw new Error('That item is no longer on the list.');
  if (remove) delete mine[id];
  else {
    if (sev !== undefined) { if (!REM_SEV.includes(sev)) throw new Error('Bad severity.'); r.sev = sev; }
    if (owner !== undefined) r.owner = String(owner).slice(0, 80);
    if (due !== undefined) { if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Error('Bad date.'); r.due = due || null; }
    if (status !== undefined) { if (!REM_STATUS.includes(status)) throw new Error('Bad status.'); if (status === 'done' && r.status !== 'done') r.doneAt = new Date().toISOString(); if (status !== 'done') r.doneAt = null; r.status = status; }
  }
  all[statusKey()] = mine; writeStore('remediation.json', all);
  return mine[id] || null;
});
// One client's compliance profile, checked (used by the page and by Import, so a backup file can't carry anything else).
function cleanProfile(p, name) {
  const keys = a => [...new Set((Array.isArray(a) ? a : []).map(String).filter(k => /^[A-Z0-9]{2,6}$/.test(k)))];
  return { industry: String(p.industry || '').slice(0, 40), region: String(p.region || '').slice(0, 40), cards: !!p.cards, insurance: !!p.insurance, iso: !!p.iso, fci: !!p.fci, soc2: !!p.soc2, extra: keys(p.extra), hidden: keys(p.hidden), target: Math.min(10, Math.max(1, Math.round((+p.target || 8) * 2) / 2)), name: String(name ?? '').slice(0, 200) };
}
// the client profile Compliance at a glance uses, from the Compliance reports profile when that store is usable
// (store 'reports'), else this app's own record as before (store 'local'). A migration's view settings are saved here.
function complianceProfileFor(instance, env) {
  const legacy = (settings.complianceProfile || {})[env.ID] || null;
  let r;
  try { r = OPS_PROFILE.resolve(reports, { instance, envId: env.ID }, legacy); } catch { r = { store: 'local', profile: legacy }; }
  if (r.overlay) {
    const all = { ...(settings.complianceProfile || {}) };
    all[env.ID] = cleanProfile(r.overlay, (legacy && legacy.name) || env.Name);
    settings = { ...settings, complianceProfile: all };
    writeStore('settings.json', settings);
  }
  return r;
}
handle('compliance:profile', (_e, p) => {
  if (!settings.env) return null;
  const all = { ...(settings.complianceProfile || {}) };
  // With the reports store in use, only the page's view settings are kept here: the answers live in the reports profile.
  const viaReports = OPS_PROFILE.ready(reports) && OPS_PROFILE.resolve(reports, { instance: settings.instance, envId: settings.env.ID }, null).store === 'reports';
  if (p) all[settings.env.ID] = cleanProfile(viaReports ? OPS_PROFILE.overlayOf(p) : p, settings.env.Name);
  else delete all[settings.env.ID];
  settings = { ...settings, complianceProfile: all };
  writeStore('settings.json', settings);
  return all[settings.env.ID] || null;
});

// Refresh all: every page for this client in one pass, one timestamp, one API client (repeat calls are memoised),
// parts pulled once. Pages are done in an order that lets composite pages reuse what's already been pulled.
const REFRESH_ORDER = ['identity', 'coverage', 'email', 'network', 'inspectors', 'changes', 'licences', 'lifecycle', 'ai', 'cyber', 'compliance', 'actions', 'overview', 'maintenance', 'wallboard', 'lookup', 'stack', 'register'];
let refreshing = null, fetchAll = null;
// One shared collection per client: one API client (so a request is made once, whichever page needs it first), one
// timestamp, and the pages being collected now. Kept while something is using it.
const sessions = new Map();   // statusKey → session
function newSession(ctx) { const b = { client: api(), pulledOn: new Date().toISOString(), raws: {}, stack: null, ctx, pages: new Map(), users: 0, job: false }; sessions.set(statusKey(ctx), b); return b; }
function endSession(key, b) { if (!b.users && !b.job && sessions.get(key) === b) sessions.delete(key); }
const GIVE_UP_PAGES = 3;   // this many pages in a row with nothing back (key refused, Liongard down): stop and say so
// Where the collection has got to, for the loading card and the top bar on every page. Names and counts only.
const tellPull = x => { try { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('client:pull', x); } catch {} };
const pullState = j => j && { envId: j.envId, name: j.name, id: j.id, n: j.done.length + j.failed.length, of: j.of, auto: j.auto, startedAt: j.startedAt, calls: j.batch.client.calls || 0, waitUntil: j.waitUntil > Date.now() ? j.waitUntil : null, ready: j.done.slice(), now: Date.now() };
handle('client:pullStatus', () => pullState(refreshing));
// One client's Refresh all, pinned to `ctx` (so switching client mid-pull can't file one client's data under another).
// auto: the first collection for a client, which only gets the pages that aren't on this computer yet.
function refreshClient(ctx, onPage = () => {}, { auto = false } = {}) {
  const key = statusKey(ctx), shared = auto && sessions.get(key), batch = shared || newSession(ctx);
  const done = [], failed = [], order = REFRESH_ORDER.filter(x => PANELS[x] && !(auto && onDisk(x, ctx)));
  const job = { key, name: (ctx.env && ctx.env.Name) || 'another client', envId: ctx.env && ctx.env.ID, auto, stop: false, batch, done, failed, of: order.length, id: order[0], startedAt: Date.now(), waitUntil: 0 };
  batch.job = true;
  batch.client.onPace = ({ waitMs }) => { job.waitUntil = Date.now() + waitMs; };
  const beat = setInterval(() => tellPull(pullState(job)), 1000);   // a steady sign of life, even in a long page
  if (beat.unref) beat.unref();
  const p = (async () => {
    let inARow = 0, gaveUp = '';
    for (const id of order) {
      const why = pullsHalted ? 'Stopped: cached data was cleared.' : job.stop ? 'Stopped: another client was picked.' : gaveUp;
      if (why) { failed.push({ id, error: why }); continue; }
      job.id = id; onPage({ id, n: done.length + failed.length, of: order.length }); tellPull(pullState(job));
      try { await loadPanel(id, { refresh: !auto, batch }); done.push(id); inARow = 0; }
      catch (err) { const error = String(err.message || err); failed.push({ id, error }); if (++inARow >= GIVE_UP_PAGES && !done.length || /refused the API key/.test(error)) gaveUp = error; }
    }
    return { pulledOn: batch.pulledOn, done, failed, calls: batch.client.calls || null, ms: Date.now() - job.startedAt };
  })();
  job.p = p.finally(() => {
    clearInterval(beat); batch.job = false; batch.client.onPace = null; endSession(key, batch); if (refreshing === job) refreshing = null;
    tellPull({ ...pullState(job), end: true, stopped: job.stop, error: !done.length && failed.length ? failed[0].error : null, failed: failed.map(f => f.id) });
    if (job.stop) setImmediate(collectMissing);   // the client picked meanwhile gets its turn
  });
  refreshing = job;
  return job.p;
}
// Collect whatever the picked client has no data for yet, in the background. Does nothing when it's all here, or while
// Refresh all or Fetch all clients is running. A background collection for a client you've left is stopped for this one.
function collectMissing() {
  const ctx = { instance: settings.instance, env: settings.env };
  if (!ctx.env || pullsHalted || fetchAll || !credentials()) return;
  if (refreshing) { if (refreshing.auto && refreshing.key !== statusKey(ctx)) stopAuto(); return; }
  if (REFRESH_ORDER.some(x => PANELS[x] && !onDisk(x, ctx))) refreshClient(ctx, undefined, { auto: true }).catch(() => {});
}
// Stop a background collection (never a Refresh all someone asked for) and wait until it has ended.
async function stopAuto() { const j = refreshing; if (!j || !j.auto) return; j.stop = true; j.batch.client.stopped = true; sessions.delete(j.key); await j.p.catch(() => {}); }
handle('client:refreshAll', async e => {
  const ctx = { instance: settings.instance, env: settings.env };
  if (fetchAll) throw new Error('Fetch all clients is running. Wait for it to finish, or stop it on All clients.');
  if (refreshing && refreshing.key !== statusKey(ctx)) await stopAuto();
  if (refreshing) {
    if (refreshing.key === statusKey(ctx)) return refreshing.p;
    throw new Error(`Still refreshing ${refreshing.name}. Try again when it finishes.`);
  }
  const r = await refreshClient(ctx, p => { try { e.sender.send('client:progress', p); } catch {} });
  // For Settings › Connection: how much of Liongard's API the last Refresh all used.
  settings = { ...settings, lastRefresh: { at: r.pulledOn, calls: r.calls, ms: r.ms, client: ctx.env && ctx.env.Name } };
  try { writeStore('settings.json', settings); } catch {}
  return r;
});

// Fetch all clients: Refresh all for every client in Liongard's list, one client at a time (gentle on the API),
// read-only. Stop finishes the client in progress and ends there. Progress carries client names only, no people or devices.
const FETCH_GIVE_UP = 3;   // this many clients in a row with nothing pulled (key revoked, Liongard down): stop rather than hammer
handle('portfolio:fetchAll', async e => {
  if (!credentials()) throw new Error('Connect to Liongard first: open the portal page and enter your API key.');
  if (fetchAll) throw new Error('Fetch all clients is already running.');
  if (refreshing && !refreshing.auto) throw new Error(`Still refreshing ${refreshing.name}. Try again when it finishes.`);
  const hadAuto = refreshing;
  const instance = settings.instance, run = fetchAll = { stop: false }, t0 = Date.now();
  const send = x => { x = { ...x, stopping: run.stop }; run.last = x; try { e.sender.send('portfolio:fetch', x); } catch {} };   // the window keeps getting these if its page changes
  try {
    if (hadAuto) await stopAuto();
    const envs = (await api().environments()).map(VALIDATE.envChoice);
    const out = { of: envs.length, done: 0, partial: [], failed: [], calls: 0, stopped: false, gaveUp: false };
    let inARow = 0;
    for (let i = 0; i < envs.length; i++) {
      if (run.stop) { out.stopped = true; break; }
      if (instance !== settings.instance) throw new Error('The Liongard instance changed, so Fetch all clients stopped.');
      const env = envs[i];
      send({ n: i, of: envs.length, name: env.Name });
      const r = await refreshClient({ instance, env }, p => send({ n: i, of: envs.length, name: env.Name, page: p.id, pn: p.n, pof: p.of }));
      out.calls += r.calls || 0;
      if (!r.done.length) { out.failed.push({ ID: env.ID, Name: env.Name, error: (r.failed[0] && r.failed[0].error) || 'Nothing pulled' }); inARow++; }
      else { out.done++; inARow = 0; if (r.failed.length) out.partial.push({ ID: env.ID, Name: env.Name, pages: r.failed.map(f => f.id) }); }
      if (inARow >= FETCH_GIVE_UP) { out.gaveUp = true; break; }
    }
    out.ms = Date.now() - t0;
    settings = { ...settings, lastFetchAll: { at: new Date(t0).toISOString(), ms: out.ms, calls: out.calls, clients: out.done, of: out.of } };
    try { writeStore('settings.json', settings); } catch {}
    fetchAll = null;
    send({ end: true, result: out });
    return out;
  } catch (err) {
    fetchAll = null;
    send({ end: true, error: String(err.message || err) });
    throw err;
  } finally { fetchAll = null; }
});
handle('portfolio:fetchStop', () => { if (!fetchAll) return false; fetchAll.stop = true; return true; });
// For an All clients page opened while a fetch runs: where it's got to (null when nothing is running).
handle('portfolio:fetchStatus', () => fetchAll ? { ...(fetchAll.last || {}), stopping: fetchAll.stop } : null);

// "Which devices?" for a metric that only reports a count: run Liongard's own query for that metric without its
// length(...) wrapper on the system's dataprint, so the items behind the number come back. Read-only, on demand.
// Name each item by the most telling field, then add a few useful details (status, last seen, OS…), not internal IDs.
const NAME_KEYS = ['hostname', 'host_name', 'computername', 'computer_name', 'devicename', 'device_name', 'machinename', 'displayname', 'display_name', 'name', 'username', 'user_name', 'upn', 'userprincipalname', 'email', 'mail', 'description', 'client_code', 'id'];
const DETAIL = /status|online|health|last.?(seen|check|login|logon|sign|contact|audit|reboot)|^os$|operating.?system|os.?name|site|user|version|state|type|ip/i;
// Epoch timestamps (Datto's lastSeen is milliseconds) read as dates.
const when = (k, v) => typeof v === 'number' && /last|seen|date|time|on$/i.test(k) && (v > 1e12 || (v > 1e9 && v < 1e10)) ? new Date(v > 1e12 ? v : v * 1000).toISOString().slice(0, 10) : v;
const itemNames = rows => rows.map(x => {
  if (x == null || typeof x !== 'object') return String(x);
  const keys = Object.keys(x), lc = new Map(keys.map(k => [k.toLowerCase(), k]));
  const k = NAME_KEYS.map(n => lc.get(n)).find(kk => kk && x[kk] != null && x[kk] !== '') || keys[0];
  const extra = keys.filter(kk => kk !== k && DETAIL.test(kk) && !/(id|uid|guid)$/i.test(kk) && x[kk] != null && x[kk] !== '' && typeof x[kk] !== 'object').slice(0, 3).map(kk => `${kk}: ${when(kk, x[kk])}`).join(' · ');
  return extra ? `${x[k]} (${extra})` : String(x[k]);
});
handle('metric:items', async (_e, { metric, systemDetailId } = {}) => {
  if (typeof metric !== 'string' || metric.length > 300 || !Number.isInteger(+systemDetailId)) throw new Error('Bad request.');
  const client = api();
  const query = await client.metricQuery(metric);
  if (!query) return { error: 'Liongard didn’t return a definition for this metric.' };
  const q = query.trim();
  const inner = (/^length\(\s*([\s\S]+)\s*\)$/.exec(q) || /^([\s\S]+?)\s*\|\s*length\(\s*@\s*\)$/.exec(q) || [])[1];
  if (!inner) return { error: 'This number is a calculation Liongard doesn’t break down into items.', query: q };
  const v = await client.evaluate(+systemDetailId, inner);
  const rows = Array.isArray(v) ? v.flat() : v == null ? [] : [v];
  return { items: itemNames(rows.filter(x => x != null && x !== '')).slice(0, 500), query: inner };
});

// A suggested file name for a save dialog: one plain name (no folders, no characters Windows or macOS refuse), never a path.
// Client names come from Liongard, so "../" or "/" in one must not pick the folder the dialog opens in.
const safeName = (v, fallback) => (String(v ?? '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/\s+/g, '-').replace(/-{2,}/g, '-').replace(/^[.\-]+/, '').slice(0, 120) || fallback);
// PDF of the current page (the renderer switches to its print layout first).
handle('export:pdf', async (e, { name, landscape } = {}) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const filePath = qa('PORTAL_PDF') || (await dialog.showSaveDialog(win, { defaultPath: `${safeName(name, 'ops-portal')}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] })).filePath;   // PORTAL_PDF: QA only
  if (!filePath) return null;
  win.setBackgroundColor('#ffffff');   // the window's dark backdrop otherwise shows in the page margins
  const br = settings.branding || {};
  const escF = t => String(t || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const by = br.name ? `${escF(br.name)} &middot; ` : '';
  const pdf = await e.sender.printToPDF({ printBackground: true, pageSize: br.pageSize === 'Letter' ? 'Letter' : 'A4', landscape: !!landscape, margins: { top: 0.5, bottom: 0.6, left: 0.45, right: 0.45 },
    displayHeaderFooter: true, headerTemplate: '<span></span>',
    footerTemplate: `<div style="font:9px Arial;color:#667;width:100%;padding:0 36px;display:flex;justify-content:space-between"><span class="title"></span><span>${by}Powered by Liongard&rsquo;s Data Lake</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>` });
  win.setBackgroundColor('#0c1722');
  fs.writeFileSync(filePath, pdf);
  return filePath;
});

// CSV of one table.
// Exports are checked before the save dialog: text only, and no bigger than any page could produce (5 MB).
const EXPORT_MAX = 5e6;
const exportText = v => { if (typeof v !== 'string' || v.length > EXPORT_MAX) throw new Error('That export is too large or not text, so it wasn’t saved.'); return v; };
handle('export:csv', async (e, { name, csv } = {}) => {
  exportText(csv);
  const { filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { defaultPath: `${safeName(name, 'table')}.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }] });
  if (filePath) fs.writeFileSync(filePath, '\ufeff' + csv);   // BOM so Excel reads UTF-8
  return filePath || null;
});

// The Action plan as a file for a SharePoint list: this client, or every client whose pages are on this computer. Reads
// saved pages only, so it never calls Liongard; the file goes where the user saves it and nowhere else.
const ACTION_EXPORT = require('./action-export');
handle('export:actions', async (e, { all, done, names } = {}) => {
  if (!credentials() || (!all && !settings.env)) throw new Error('Pick a client first.');
  const instance = settings.instance, list = all ? [...cachedEnvIds(instance)].sort((a, b) => a - b).map(ID => ({ ID, Name: ['actions', 'identity', 'overview', 'coverage'].map(p => ((readCache(p, ID, instance) || {}).environment || {}).Name).find(Boolean) || '' })) : [settings.env], opts = { done: !!done, names: !!names };
  let rows = [], clients = 0, skipped = 0;
  for (const env of list) {
    const m = await loadPanel('actions', { cachedOnly: true, ctx: { instance, env } }).catch(() => null);
    if (!m) { skipped++; continue; }
    const r = ACTION_EXPORT.rows(m, opts); if (r.length) { clients++; rows = rows.concat(r); }
    await new Promise(setImmediate);
  }
  if (!all && skipped) throw new Error('This client’s data is still being collected. Try again when the Action plan has loaded.');
  if (!rows.length) return { rows: 0, clients: 0, skipped, path: null };
  const name = all ? 'All-clients' : settings.env.Name, { filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { defaultPath: `${safeName(`Actions-for-SharePoint-${name}-${new Date().toISOString().slice(0, 10)}`, 'actions')}.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }] });
  if (filePath) fs.writeFileSync(filePath, '\ufeff' + exportText(ACTION_EXPORT.csv(rows)));
  return { rows: rows.length, clients, skipped, path: filePath ? path.basename(filePath) : null };
});

// The MSP's own domains and account names (also used by Import).
function cleanMsp(msp) {
  const clean = a => [...new Set((Array.isArray(a) ? a : []).map(x => String(x).trim().slice(0, 200)).filter(Boolean))].slice(0, 20);
  return { domains: clean(msp.domains).map(d => d.replace(/^@/, '').toLowerCase()), names: clean(msp.names) };
}
handle('msp:set', (_e, msp) => {
  settings = { ...settings, msp: msp ? cleanMsp(msp) : undefined };
  writeStore('settings.json', settings);
  return settings.msp || null;
});

// What a client's workstations and servers must have: known categories only (also used by Import).
const cleanPolicy = (policy, name) => {
  const list = a => [...new Set((Array.isArray(a) ? a : []).filter(x => CATS.includes(x)))];
  return { workstation: list(policy.workstation), server: list(policy.server), name: String(name ?? '').slice(0, 200) };
};
handle('coverage:policy', (_e, policy) => {
  if (!settings.env) return null;
  const all = { ...(settings.coveragePolicy || {}) };
  if (policy) all[settings.env.ID] = cleanPolicy(policy, settings.env.Name); else delete all[settings.env.ID];
  settings = { ...settings, coveragePolicy: all };
  writeStore('settings.json', settings);
  return all[settings.env.ID] || null;
});

// QBR builder: reads the cached pages, keeps each client's reviews sealed with the report data, MSP-wide setup in qbr-setup.json.
const QBR = require('./qbr');
QBR.register({
  handle, BrowserWindow, readStore, writeStore, readCache, loadPanel,
  settings: () => settings, reports: () => reports, now: () => new Date(),
  // A device's warranty end with the MSP's extensions (Lifecycle's own rule).
  warrantyYears: envId => { const years = LIFECYCLE.warrantyYears(warrantyExtFor(settings.instance, envId)); return d => { const t = d.warranty ? new Date(d.warranty) : null; if (!t || isNaN(t) || t.getUTCFullYear() < 2000) return null; const base = t.toISOString().slice(0, 10), y = years(d.host); return y ? LIFECYCLE.addYears(base, y) : base; }; },
  // What the client agreed, recorded on the Action plan. Only open items change: a status someone set by hand stays.
  setStatuses: (envId, instance, list) => {
    const all = readStore('action-status.json'), key = `${instance}|${envId}`, mine = all[key] || (all[key] = {});
    const done = [], at = new Date().toISOString();
    for (const x of list) if (!mine[x.key]) { mine[x.key] = { status: x.status, at, count: Number.isFinite(+x.count) ? +x.count : null, title: String(x.title || '').slice(0, 200) }; done.push({ key: x.key, at }); }
    if (done.length) writeStore('action-status.json', all);
    return done;
  },
  wouldSet: (envId, instance, list) => { const mine = readStore('action-status.json')[`${instance}|${envId}`] || {}; return list.filter(x => !mine[x.key]).map(x => ({ title: x.title, status: x.status })); },
  unsetStatuses: (envId, instance, list) => {
    const all = readStore('action-status.json'), mine = all[`${instance}|${envId}`] || {}; let n = 0;
    for (const x of list) if (mine[x.key] && mine[x.key].at === x.at) { delete mine[x.key]; n++; }   // untouched since Finish
    if (n) writeStore('action-status.json', all);
    return n;
  },
  save: async (e, data, name, ext, label) => {
    const filePath = qa('PORTAL_PDF') || (await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { defaultPath: `${safeName(name, 'qbr')}.${ext}`, filters: [{ name: label, extensions: [ext] }] })).filePath;
    if (filePath) fs.writeFileSync(filePath, data);
    return filePath || null;
  },
});

// Any other text file (for example a calendar of renewals). Only these plain-text types can be saved.
const EXPORT_TYPES = ['ics', 'txt', 'md', 'json'];
handle('export:file', async (e, { name, ext, content, label } = {}) => {
  ext = String(ext || '').toLowerCase();
  if (!EXPORT_TYPES.includes(ext)) throw new Error('Unsupported file type.');
  exportText(content);
  const { filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { defaultPath: `${safeName(name, 'export')}.${ext}`, filters: [{ name: String(label || ext.toUpperCase()).slice(0, 40), extensions: [ext] }] });
  if (filePath) fs.writeFileSync(filePath, content);
  return filePath || null;
});

handle('export:html', async (e, html) => {
  exportText(html);
  const { filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), {
    defaultPath: `ops-portal-${safeName(settings.env && settings.env.Name, 'liongard')}.html`,
    filters: [{ name: 'HTML', extensions: ['html'] }],
  });
  if (filePath) fs.writeFileSync(filePath, html);
  return filePath || null;
});

// ---------- Settings page ----------
const CATS = ['rmm', 'edr', 'control', 'backup', 'agent'];
const REGIONS = ['United Kingdom', 'European Union', 'United States', 'Australia', 'South Africa', 'Other'];
// The MSP's currency for prices it enters (seat prices), shown on every page that shows money.
const CURRENCIES = ['GBP', 'EUR', 'USD', 'AUD', 'NZD', 'CAD', 'ZAR', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'SGD', 'INR', 'JPY'];
const clean = (v, n) => String(v ?? '').trim().slice(0, n);
// The settings the Settings page can change. Anything else in the patch is ignored; every value is checked.
const SETTERS = {
  branding: b => {
    if (!b) return undefined;
    const logo = typeof b.logo === 'string' && /^data:image\/(png|jpeg|svg\+xml|webp);base64,[A-Za-z0-9+/=]+$/.test(b.logo) && b.logo.length <= 500000 ? b.logo : null;
    if (b.logo && !logo) throw new Error('The logo must be a PNG, JPEG, SVG or WebP image under about 350 KB.');
    // Report branding, as in Compliance Reports: brand colour, who prepared it, a disclaimer, page size, and a logo per client.
    const color = typeof b.color === 'string' && /^#[0-9a-f]{6}$/i.test(b.color.trim()) ? b.color.trim().toLowerCase() : null;
    if (b.color && !color) throw new Error('The brand colour must be a hex colour such as #1f4e79.');
    const pb = b.preparedBy && typeof b.preparedBy === 'object' ? b.preparedBy : {};
    const disclaimer = String(b.disclaimer ?? '').replace(/\r\n?/g, '\n').trim();
    if (disclaimer.length > 2000) throw new Error('The disclaimer is too long (at most 2,000 characters).');   // same limit as the Brand screen
    const IMG_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
    const clientLogos = {};
    for (const [id, v] of Object.entries(b.clientLogos && typeof b.clientLogos === 'object' ? b.clientLogos : {}).slice(0, 500)) {
      if (!/^\d{1,10}$/.test(id) || v == null) continue;
      if (typeof v !== 'string' || !IMG_RE.test(v) || v.length > 300000) throw new Error('A client logo must be a PNG, JPEG or WebP image under about 200 KB.');
      clientLogos[id] = v;
    }
    return { name: clean(b.name, 120), logo, color, preparedBy: { name: clean(pb.name, 120), role: clean(pb.role, 120) }, disclaimer,
      pageSize: b.pageSize === 'Letter' ? 'Letter' : 'A4', clientLogos };
  },
  prices: p => VALIDATE.priceList(p),   // decimal commas read correctly; bad entries rejected, never silently dropped
  cacheDays: d => { if (!CACHE_CHOICES.includes(+d)) throw new Error('Choose 7, 30 or 90 days.'); return +d; },
  defaults: d => {
    if (!d) return undefined;
    const days = (v, lo, hi) => v == null || v === '' ? undefined : Math.min(hi, Math.max(lo, Math.round(+v) || lo));
    const list = a => [...new Set((a || []).filter(x => CATS.includes(x)))];
    return {
      target: d.target == null || d.target === '' ? undefined : Math.min(10, Math.max(1, Math.round(+d.target * 2) / 2)),
      region: REGIONS.includes(d.region) ? d.region : undefined,
      currency: CURRENCIES.includes(d.currency) ? d.currency : undefined,
      staleDevice: days(d.staleDevice, 7, 365), staleAccount: days(d.staleAccount, 14, 730),
      coveragePolicy: d.coveragePolicy ? { workstation: list(d.coveragePolicy.workstation), server: list(d.coveragePolicy.server) } : undefined,
    };
  },
};
handle('settings:update', (_e, patch = {}) => {
  if (!patch || typeof patch !== 'object') throw new Error('Bad request.');
  const next = { ...settings };
  for (const [k, fn] of Object.entries(SETTERS)) if (k in patch) { const v = fn(patch[k]); if (v === undefined) delete next[k]; else next[k] = v; }
  settings = next;
  writeStore('settings.json', settings);
  if ('cacheDays' in patch) tidyCaches();   // a shorter period applies straight away
  if ('branding' in patch && reports && settings.branding) { try { REPORTS.mirrorFromHost(reports, settings.branding); } catch {} }   // one brand for the whole app
  return { ok: true };
});
// Test connection: the saved key against the instance, without changing anything.
handle('settings:testKey', async () => {
  const envs = await api().environments();
  settings = { ...settings, lastTest: { at: new Date().toISOString(), environments: envs.length } };
  writeStore('settings.json', settings);
  return settings.lastTest;
});
// What's kept on this computer: cached pages (and for how many clients) and the MSP's own saved work.
handle('app:info', () => {
  const dir = app.getPath('userData');
  let pages = 0, bytes = 0, oldest = null; const clients = new Set(), overviews = new Set();
  for (const f of fs.readdirSync(dir)) {
    const m = /^cache-(.+)-([a-z]+)-(\d+)\.json$/.exec(f); if (!m) continue;
    try { const st = fs.statSync(path.join(dir, f)); pages++; bytes += st.size; clients.add(`${m[1]}|${m[3]}`); if (!oldest || st.mtimeMs < oldest) oldest = st.mtimeMs; } catch {}
    if (m[1] === settings.instance && ['overview', 'cyber', 'stack'].includes(m[2])) overviews.add(+m[3]);
  }
  const changed = f => { try { return fs.statSync(userFile(f)).mtime.toISOString(); } catch { return null; } };
  const count = (f, per) => { let all = {}; try { all = readStore(f); } catch {} const keys = Object.keys(all); return { clients: keys.length, items: keys.reduce((n, k) => n + per(all[k]), 0), changed: changed(f) }; };
  const size = v => Array.isArray(v) ? v.length : Object.keys(v || {}).length;
  return {
    version: app.getVersion(), cache: { pages, clients: clients.size, bytes, oldest: oldest && new Date(oldest).toISOString(), days: cacheDays(), envIds: [...overviews].slice(0, 500) },
    stores: [
      { what: 'Action plan statuses', ...count('action-status.json', size) },
      { what: 'Remediation lists', ...count('remediation.json', size) },
      { what: 'Compliance marks and answers', ...count('compliance-status.json', size) },
      { what: 'Compliance score history (snapshots)', ...count('compliance-history.json', size) },
    ],
    warnings: storeWarnings,
  };
});
// Export and import of the MSP's own work (never the key or cached client data), for a backup, a new computer or a colleague.
const EXPORT_KIND = 'liongard-ops-portal-backup';
const EXPORT_SETTINGS = ['msp', 'coveragePolicy', 'complianceProfile', 'branding', 'prices', 'defaults', 'cacheDays'];
handle('data:export', async e => {
  readAcks();   // an older acks file is converted first, so the backup has one format
  const out = { kind: EXPORT_KIND, version: 1, app: app.getVersion(), exportedAt: new Date().toISOString(), instance: settings.instance,
    settings: Object.fromEntries(EXPORT_SETTINGS.filter(k => settings[k] != null).map(k => [k, settings[k]])),
    stores: Object.fromEntries(STORES.filter(f => f !== 'settings.json').map(f => [f, readStore(f)])),
    standard: readStore(STANDARD_FILE, null), qbrSetup: readStore(QBR.SETUP_FILE, null) };   // the QBR look, rules, services and templates; never a client's reviews
  const { filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { defaultPath: `ops-portal-backup-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'Ops Portal backup', extensions: ['json'] }] });
  if (!filePath) return null;
  fs.writeFileSync(filePath, JSON.stringify(out, null, 2), { mode: 0o600 });
  return filePath;
});
// Import is two steps: read and summarise what would change, then apply only after the user confirms.
let pendingImport = null;
handle('data:import', async e => {
  const { filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { properties: ['openFile'], filters: [{ name: 'Ops Portal backup', extensions: ['json'] }] });
  if (!filePaths || !filePaths[0]) return null;
  if (fs.statSync(filePaths[0]).size > 20e6) throw new Error('That file is too large to be an Ops Portal backup.');
  let data; try { data = JSON.parse(fs.readFileSync(filePaths[0], 'utf8')); } catch { throw new Error('That file isn’t valid JSON.'); }
  if (!data || data.kind !== EXPORT_KIND || typeof data.stores !== 'object') throw new Error('That file isn’t an Ops Portal backup.');
  readAcks();
  const summary = [];
  for (const f of STORES.filter(x => x !== 'settings.json')) {
    const inc = data.stores[f]; if (!inc || typeof inc !== 'object' || Array.isArray(inc)) continue;
    const have = readStore(f); let added = 0, replaced = 0;
    for (const [k, v] of Object.entries(inc)) {
      if (!/^[a-z0-9-]*\|\d+$/i.test(k) || v == null || typeof v !== 'object') continue;
      const items = Array.isArray(v) ? v : Object.keys(v);
      const mine = have[k] || (Array.isArray(v) ? [] : {});
      if (Array.isArray(v)) added += v.filter(h => !(mine || []).some(x => x.at === h.at)).length;
      else for (const id of items) mine[id] ? replaced++ : added++;
    }
    summary.push({ what: f, added, replaced });
  }
  if (data.standard && data.standard.rules && typeof data.standard.rules === 'object') summary.push({ what: 'Our standard', added: 0, replaced: 1 });
  if (data.qbrSetup && typeof data.qbrSetup === 'object' && !Array.isArray(data.qbrSetup)) summary.push({ what: 'QBR setup', added: 0, replaced: 1 });
  const st = data.settings || {};
  pendingImport = { data, at: Date.now() };
  return { file: path.basename(filePaths[0]), exportedAt: data.exportedAt, instance: data.instance, otherInstance: !!data.instance && data.instance !== settings.instance, summary,
    settings: EXPORT_SETTINGS.filter(k => st[k] != null) };
});
handle('data:importApply', () => {
  if (!pendingImport || Date.now() - pendingImport.at > 10 * 60e3) throw new Error('Choose the file again: the import timed out.');
  const { data } = pendingImport; pendingImport = null;
  for (const f of STORES.filter(x => x !== 'settings.json')) {
    const inc = data.stores[f]; if (!inc || typeof inc !== 'object' || Array.isArray(inc)) continue;
    const have = readStore(f);
    for (const [k, v] of Object.entries(inc)) {
      if (!/^[a-z0-9-]*\|\d+$/i.test(k) || v == null || typeof v !== 'object') continue;
      if (Array.isArray(v)) { const mine = Array.isArray(have[k]) ? have[k] : []; have[k] = [...mine, ...v.filter(h => h && typeof h.at === 'string' && !mine.some(x => x.at === h.at))].sort((a, b) => a.at.localeCompare(b.at)).slice(-120); }
      else have[k] = { ...(have[k] || {}), ...v };   // the imported item wins where both have it
    }
    writeStore(f, have);
  }
  // Our standard: the imported one replaces this computer's (it's one MSP-wide baseline), cleaned like the editor's.
  if (data.standard && data.standard.rules && typeof data.standard.rules === 'object') { try { writeStore(STANDARD_FILE, cleanStandard(data.standard.rules)); stateMemo.clear(); } catch {} }
  if (data.qbrSetup && typeof data.qbrSetup === 'object' && !Array.isArray(data.qbrSetup)) { try { writeStore(QBR.SETUP_FILE, require('./qbr/engine').cleanSetup(data.qbrSetup)); } catch {} }
  // Settings: per-client maps merge; MSP-wide values (branding, prices, defaults) fill in only what isn't set here.
  const st = data.settings || {}, next = { ...settings };
  // Every imported value goes through the same checks as the page that sets it: client IDs only, known fields only.
  const CLEAN = { coveragePolicy: cleanPolicy, complianceProfile: cleanProfile };
  for (const k of Object.keys(CLEAN)) if (st[k] && typeof st[k] === 'object' && !Array.isArray(st[k])) {
    const got = Object.entries(st[k]).filter(([id, v]) => /^\d{1,10}$/.test(id) && +id > 0 && v && typeof v === 'object' && !Array.isArray(v)).map(([id, v]) => [id, CLEAN[k](v, v.name)]);
    next[k] = { ...(next[k] || {}), ...Object.fromEntries(got) };
  }
  if (st.msp && typeof st.msp === 'object' && !next.msp) next.msp = cleanMsp(st.msp);
  for (const k of ['branding', 'prices', 'defaults', 'cacheDays']) if (st[k] != null && next[k] == null) { try { const v = SETTERS[k](st[k]); if (v !== undefined) next[k] = v; } catch {} }
  settings = next; writeStore('settings.json', settings);
  return { ok: true };
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1320, height: 900, minWidth: 420, backgroundColor: '#0c1722', title: 'Liongard Ops Portal',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, navigateOnDragDrop: false, spellcheck: false },
  });
  // Only local pages inside the app; Liongard links open in the default browser (app 'web-contents-created' below).
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
  return win;
}
// Only Liongard, its docs and MITRE ATT&CK open outside the app.
const REPORT_LINKS = require('./reports/ipc/validate');
function openExternal(url) { if (REPORT_LINKS.externalUrl(url)) return shell.openExternal(url); if (/^https:\/\/([a-z0-9-]+\.app\.liongard\.com|docs\.liongard\.com|attack\.mitre\.org)\//i.test(url)) shell.openExternal(url); }

// One copy at a time, so an old window never keeps running stale code. QA snapshots run separately.
if (!qa('PORTAL_SNAPSHOT') && !app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });

// Every web contents (the window and Compliance Reports' print windows): no pop-ups, no navigation off the app's own
// pages, no webviews (from Compliance Reports' main.js).
app.enableSandbox();
app.on('web-contents-created', (_e, wc) => {
  wc.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  const stay = (ev, url) => { if (!String(url).startsWith(OWN)) { ev.preventDefault(); openExternal(url); } };
  wc.on('will-navigate', stay);
  wc.on('will-redirect', stay);
  wc.on('will-attach-webview', ev => ev.preventDefault());
});

app.whenReady().then(() => {
  try { settings = { ...settings, ...readStore('settings.json') }; } catch (err) { storeWarnings.push(err.message); }
  tidyCaches();
  delete settings.demo;
  // The pages need no camera, microphone, location, notifications…: refuse every permission except writing to the clipboard (Copy buttons).
  const allow = p => p === 'clipboard-sanitized-write';
  session.defaultSession.setPermissionRequestHandler((_wc, p, cb) => cb(allow(p)));
  session.defaultSession.setPermissionCheckHandler((_wc, p) => allow(p));
  if (session.defaultSession.setDevicePermissionHandler) session.defaultSession.setDevicePermissionHandler(() => false);
  // Main fetches from Liongard with Node; the pages never touch the network themselves (from Compliance Reports).
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_d, cb) => cb({ cancel: true }));
  try {
    reports = REPORTS.start({
      app, ipcMain, safeStorage, qa,
      getWin: () => mainWin,
      hostSettings: () => settings,
      setEnv,
      credentials,
      saveKey,
      clearKey,
      clientDataDeleted: envId => dropClientLogos(envId),
      // The Brand screen saved: Ops Portal report branding takes the same name, colour, sign-off, disclaimer, page size
      // and logos (the MSP logo, and this client's logo), so every report from the app carries one brand.
      brandChanged: b => {
        if (!b) return;
        const cur = settings.branding || {};
        const next = { ...cur, name: b.name || '', color: b.color ? b.color.toLowerCase() : null, disclaimer: b.disclaimer || '',
          preparedBy: b.preparedBy ? { name: b.preparedBy.name || '', role: b.preparedBy.role || '' } : { name: '', role: '' },
          pageSize: b.pageSize || cur.pageSize || 'A4', clientLogos: { ...(cur.clientLogos || {}) } };
        if (b.logo && b.logo.src) next.logo = b.logo.src; else if (b.logo === null) next.logo = null;
        const id = settings.env && settings.env.ID;
        if (id) { if (b.clientLogo && b.clientLogo.src) next.clientLogos[String(id)] = b.clientLogo.src; else delete next.clientLogos[String(id)]; }
        let clean;
        try { clean = SETTERS.branding(next); }
        catch {   // a logo the Ops Portal's rules refuse: keep its old logos, still take the name, colour and the rest
          clean = SETTERS.branding({ ...next, logo: cur.logo || null, clientLogos: cur.clientLogos || {} });
        }
        if (!b.pageSize) clean.pageAuto = true; else delete clean.pageAuto;   // Brand screen "automatic": don't push A4 back
        settings = { ...settings, branding: clean };
        writeStore('settings.json', settings);
      },
    });
    // App menu with About (from Compliance Reports): it opens the About screen, which covers the whole app.
    const ABOUT = require('./reports/ipc/about');
    Menu.setApplicationMenu(Menu.buildFromTemplate(ABOUT.menuTemplate({
      isMac: process.platform === 'darwin', packaged: app.isPackaged,
      showAbout: () => { const w = mainWin; if (!w || w.isDestroyed()) return; if (w.isMinimized()) w.restore(); w.focus();
        w.loadFile(path.join(__dirname, '../renderer/about.html')); },   // one About page for the whole app (about.html)
      openReleaseNotes: () => shell.openExternal(ABOUT.viewOf(reports).releaseNotes),
    })));
    // First start of the unified app: an MSP that set its report branding in the Ops Portal gets the same on its
    // compliance reports, unless the Brand screen already has one.
    try { if (settings.branding && !fs.existsSync(path.join(reports.dir, 'branding.json'))) REPORTS.mirrorFromHost(reports, settings.branding); } catch {}
  } catch (err) { storeWarnings.push(`Compliance Reports could not start: ${err.message}`); }
  const win = createWindow();
  mainWin = win;
  // Headless screenshot for QA: PORTAL_SNAPSHOT=/path/out.png PORTAL_PAGE=licences.html npx electron .
  if (qa('PORTAL_SNAPSHOT')) {
    if (process.env.PORTAL_SIZE) { const [w, h] = process.env.PORTAL_SIZE.split('x').map(Number); win.setContentSize(w, h); }   // QA: e.g. 1920x1080
    if (process.env.PORTAL_PAGE) { const [f, qs] = process.env.PORTAL_PAGE.split('?'); win.loadFile(path.join(__dirname, '../renderer', f), qs ? { search: qs } : {}); }
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      for (let i = 0; i < 120; i++) {   // wait up to 60 s for a live pull to finish
        if (!(await win.webContents.executeJavaScript('!!document.querySelector(".loading") || document.body.innerText.includes("Finding which inspectors")'))) break;
        await new Promise(r => setTimeout(r, 500));
      }
      const sc = process.env.PORTAL_SCROLL;
      if (sc) await win.webContents.executeJavaScript(/^\d+$/.test(sc) ? `document.querySelectorAll("#licBody h3, #panelBody h3, #panelBody .search")[${+sc}]?.scrollIntoView()` : `document.querySelector(${JSON.stringify(sc)})?.scrollIntoView()`);
      await new Promise(r => setTimeout(r, 300));
      if (process.env.PORTAL_EVAL) console.log('EVAL', JSON.stringify(await win.webContents.executeJavaScript(process.env.PORTAL_EVAL)));   // QA only
      if (process.env.PORTAL_EVAL) await new Promise(r => setTimeout(r, 500));   // let the page paint what the QA step opened
      if (process.env.PORTAL_PDF) { const mode = JSON.stringify(process.env.PORTAL_PDF_MODE || 'full'); await win.webContents.executeJavaScript(`(x => exportPdf(${mode}, (x || {}).title || VIEW.title, (x || {}).kicker))((VIEW.exports || []).find(e => e.mode === ${mode}))`); }
      fs.writeFileSync(process.env.PORTAL_SNAPSHOT, (await win.webContents.capturePage()).toPNG());
      app.quit();
    }, 1500));
  }
});
app.on('window-all-closed', () => app.quit());
