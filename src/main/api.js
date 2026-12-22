// Read-only Liongard API client. Runs in the Electron main process only; the renderer never sees the key.
// v1 = https://{instance}.app.liongard.com/api/v1, v2 = .../api/v2. Auth: X-ROAR-API-KEY = base64("AccessKey:AccessSecret").
// Request formats verified against a live Liongard instance (Oct 2026):
//  - v1 conditions[] use "/" paths, "=" for integers, "is" for booleans; page/pageSize and orderBy[] work.
//  - v2 /timelines/query rejects AnyOf and any Sorting, so environment-wide lookups use v1 /timeline instead.
//  - v2 /dataprints/evaluate requires Pagination even for object results.

const { AsyncLocalStorage } = require('node:async_hooks');
// Which page is being read right now, so a list Liongard cut short marks every page that uses it, not only the first.
const CUTS = new AsyncLocalStorage();   // → Set of cut lists for the current page
async function withCuts(fn) { const cuts = new Set(); const value = await CUTS.run(cuts, fn); return { value, cuts: [...cuts] }; }

const q = c => 'conditions[]=' + encodeURIComponent(JSON.stringify(c));
// Run fn over items with at most `limit` requests in flight.
async function pMap(items, limit, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}
const order = (path, dir = 'desc') => 'orderBy[]=' + encodeURIComponent(JSON.stringify({ path, order: dir }));

// Liongard may throttle above ~100 requests a minute per user: stay under 80, across every client object in this app.
// L16 (Compliance Reports local patch, see engine/PATCHES.md): the limit lives in PACE (exported, so tests can shorten
// the window; the app never raises the rate), and a client that must wait says so: `api.onPace({ waitMs, calls })` is
// called before each wait, and `api.stats` counts the waits. Behaviour is otherwise unchanged.
const PACE = { rate: 80, windowMs: 60000, sent: [] };
const sent = PACE.sent;
async function throttle(api) {
  for (;;) {
    const now = Date.now();
    while (sent.length && now - sent[0] > PACE.windowMs) sent.shift();
    if (sent.length < PACE.rate) { sent.push(now); return; }
    const waitMs = PACE.windowMs - (now - sent[0]) + 25;
    if (api) {
      const st = statsOf(api);
      st.throttleWaits++; st.throttleWaitMs += waitMs;
      if (typeof api.onPace === 'function') { try { api.onPace({ waitMs, calls: api.calls || 0 }); } catch { /* a progress hook never stops a pull */ } }
    }
    await new Promise(r => setTimeout(r, waitMs));
  }
}
// per-client counters, counts only (no paths, no data): retries, busy (429) and server-error answers, waits.
const statsOf = api => (api.stats = api.stats || { retries: 0, busy: 0, serverErrors: 0, retryWaitMs: 0, throttleWaits: 0, throttleWaitMs: 0, lastGoodRuns: 0, lastGoodSkipped: 0 });

// Totals since the app started, for "Copy details for support". Counts only.
const TOTALS = { calls: 0, retries: 0, busy: 0, serverErrors: 0, timeouts: 0, refused: 0, forbidden: 0, failed: 0 };
// What each API path is, in words, so "this key isn't allowed to read X" names the area to fix in Liongard.
const AREAS = [[/^\/v1\/environments/, 'the client list'], [/^\/v1\/launchpoints/, 'inspectors (launchpoints)'], [/^\/v1\/timeline/, 'inspection history'], [/^\/v2\/inventory\/device-profiles/, 'the device inventory'],
  [/^\/v2\/inventory\/identities/, 'the identity inventory'], [/^\/v2\/dataprints/, 'inspector data (dataprints)'], [/^\/v2\/metrics/, 'metrics'], [/^\/v1\/tasks/, 'alerts'], [/^\/v1\/detections/, 'change detections'], [/^\/v1\/inspectors/, 'the inspector catalogue']];
const areaOf = path => (AREAS.find(([re]) => re.test(String(path))) || [, 'this data'])[1];
// The path with every number replaced, so a fault log never holds a client, system or device ID.
const plainPath = path => String(path).split('?')[0].replace(/\/\d+/g, '/{id}');

// Redirects: Liongard answers every API path with a 301 to the same URL plus a trailing slash, so redirects must be
// followed, but fetch would resend the X-ROAR-API-KEY header to wherever one points (only Authorization is dropped on
// a cross-origin redirect). Each hop is fetched with redirect: 'manual' and followed by hand only when it stays https
// on the exact same host; anything else comes back as the 30x response, which _req refuses. At most 5 hops.
async function sameHostFetch(url, init) {
  const origin = new URL(url).origin;
  let current = url, opts = { ...init, redirect: 'manual' };
  for (let hop = 0; ; hop++) {
    const res = await fetch(current, opts);
    if (res.status < 300 || res.status >= 400 || res.status === 304) return res;
    const loc = res.headers && res.headers.get('location');
    let next = null;
    try { next = loc ? new URL(loc, current) : null; } catch {}
    if (!next || next.origin !== origin || next.protocol !== 'https:' || hop >= 5) return res;
    // 303, and 301/302 after a POST, become a GET without a body (as fetch does).
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && String(opts.method || 'GET').toUpperCase() === 'POST')) {
      opts = { ...opts, method: 'GET', body: undefined };
      const { 'Content-Type': _ct, ...headers } = opts.headers || {}; opts.headers = headers;
    }
    current = next.href;
  }
}

// The instance is the MSP's own Liongard name: "acme" in acme.app.liongard.com. People paste the address bar, so
// "https://acme.app.liongard.com/environment/1" (or "acme.app.liongard.com") becomes "acme" (first-run review F3,
// 14 Dec 2026). Only a host ending in .app.liongard.com is cut down; anything else is returned as typed (trimmed) and
// still has to pass the strict single-label check, so "acme.evil.com" or "evil.com/" are refused as before.
const INSTANCE_MSG = 'Instance should look like "yourcompany": the part before .app.liongard.com in your Liongard sign-in address.';
function normaliseInstance(v) {
  if (typeof v !== 'string') return v;
  const t = v.trim();
  const m = /^(?:https?:\/\/)?([^/?#\s]+?)\.app\.liongard\.com\.?(?::443)?(?:[/?#].*)?$/i.exec(t);
  return (m ? m[1] : t).toLowerCase();
}

// Set `api.stopped` to end a pull nobody is waiting for (the user switched client): requests not yet sent fail with this.
const STOPPED = 'Stopped: this collection was no longer needed.';
class LiongardApi {
  constructor({ instance, accessKey, accessSecret }) {
    instance = normaliseInstance(instance);
    if (typeof instance !== 'string' || !/^[a-z0-9-]{1,63}$/i.test(instance)) throw new Error(INSTANCE_MSG);
    this.instance = instance;
    this.base = `https://${instance}.app.liongard.com/api`;
    this.auth = Buffer.from(`${accessKey}:${accessSecret}`).toString('base64');
  }

  // Each call times out after 60 s. Busy (429) and server errors (5xx) or a dropped connection are retried up to
  // 3 times with growing, jittered waits, honouring Retry-After. A refused key fails straight away.
  // Identical requests within one client's life (one page load, or one Refresh all) are made once and shared.
  req(method, path, body) {
    this._memo = this._memo || new Map();
    const k = `${method} ${path} ${body ? JSON.stringify(body) : ''}`;
    if (!this._memo.has(k)) this._memo.set(k, this._req(method, path, body).catch(e => { this._memo.delete(k); throw e; }));
    return this._memo.get(k);
  }
  // Note a list that was cut off at a page limit, so the page can say "partial" instead of looking complete.
  cut(what) {
    (this.truncated = this.truncated || []).includes(what) || this.truncated.push(what);
    const page = CUTS.getStore(); if (page) page.add(what);
  }
  // A list read once and shared by several pages: each page that asks for it also gets its "cut short" mark.
  _shared(map, k, fn) {
    if (!map.has(k)) map.set(k, withCuts(fn).catch(e => { map.delete(k); throw e; }));
    return map.get(k).then(({ value, cuts }) => { for (const c of cuts) this.cut(c); return value; });
  }
  // A call that failed for good: counted, and passed to the app's fault log (no IDs, no answer text).
  _fault(kind, method, path, status, tries) {
    if (kind in TOTALS) TOTALS[kind]++; else TOTALS.failed++;
    if (typeof LiongardApi.onFault === 'function') { try { LiongardApi.onFault({ kind, method, path: plainPath(path), area: areaOf(path), status: status || null, tries }); } catch { /* the log never stops a pull */ } }
  }

  async _req(method, path, body) {
    let res;
    for (let attempt = 0; ; attempt++) {
      let retryAfter = 0;
      if (this.stopped) throw new Error(STOPPED);
      try {
        await throttle(this);
        if (this.stopped) throw new Error(STOPPED);   // the wait for a turn can be long
        this.calls = (this.calls || 0) + 1; TOTALS.calls++;
        res = await sameHostFetch(this.base + path, {
          method,
          headers: { 'X-ROAR-API-KEY': this.auth, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(60000),
        });
        if (res.status !== 429 && res.status < 500) break;
        if (res.status === 429) { statsOf(this).busy++; TOTALS.busy++; } else { statsOf(this).serverErrors++; TOTALS.serverErrors++; }   // L16
        retryAfter = (+res.headers.get('retry-after') || 0) * 1000;
        if (attempt >= 3) break;
      } catch (err) {
        if (this.stopped) throw new Error(STOPPED);
        if (attempt >= 3) this._fault(err.name === 'TimeoutError' ? 'timeouts' : 'failed', method, path, null, attempt + 1);
        if (attempt >= 3) throw new Error(`${method} ${path.split('?')[0]} failed: ${err.name === 'TimeoutError' ? 'Liongard took too long to answer' : 'could not reach Liongard'} (${err.message}).`);
      }
      const pause = Math.min(30000, Math.max(retryAfter, 1000 * 2 ** attempt + Math.random() * 500));
      { const st = statsOf(this); st.retries++; st.retryWaitMs += pause; TOTALS.retries++; }   // L16
      await new Promise(r => setTimeout(r, pause));
    }
    if (res.status >= 300 && res.status < 400) throw new Error(`${method} ${path.split('?')[0]} failed: Liongard answered with a redirect (${res.status}) away from ${this.instance}.app.liongard.com, which isn't followed so the key stays there. Check the instance.`);
    // 401: the key itself is refused. 403: the key works, but its Liongard user may not read this area. Compliance Reports
    // tells the two apart from the original wording (report/snapshot.js explain), so only clients that ask get this one.
    if (res.status === 401 || res.status === 403) this._fault(res.status === 401 ? 'refused' : 'forbidden', method, path, res.status, 1);
    if (res.status === 403 && this.nameArea) { const e = new Error(`The API key works, but it isn’t allowed to read ${areaOf(path)} (403). In Liongard, give the user who made the key access to it, or use another key.`); e.status = 403; throw e; }
    if (res.status === 401 || res.status === 403) throw new Error(`Liongard refused the API key (${res.status}). Check the key, secret and instance.`);
    if (!res.ok) this._fault('failed', method, path, res.status, res.status === 429 || res.status >= 500 ? 4 : 1);
    if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.json();
  }

  async environments() {
    const rows = await this.v1All('/v1/environments?fields[]=ID&fields[]=Name&fields[]=Visible', 500, 40);   // paged: MSPs can have thousands of clients
    return rows.filter(e => e.Visible !== false).map(e => ({ ID: e.ID, Name: e.Name })).sort((a, b) => a.Name.localeCompare(b.Name));
  }

  // All launchpoints in an environment, enabled and disabled.
  launchpoints(envId) {
    return this.v1All(`/v1/launchpoints?${q({ path: 'Environment/ID', op: '=', value: +envId })}`, 500, 20);
  }

  // The most recent run of every launchpoint in the environment, in one call.
  // Note: "Latest" marks the latest run, not the latest good dataprint. A failed latest run has no SystemDetail.
  async latestRuns(envId) {
    const url = `/v1/timeline?${q({ path: 'Environment/ID', op: '=', value: +envId })}&${q({ path: 'Latest', op: 'is', value: true })}` +
      '&fields[]=ID&fields[]=Launchpoint&fields[]=System&fields[]=SystemDetail&fields[]=Status&fields[]=FinishedAt&fields[]=CreatedOn&fields[]=ExitMessage&pageSize=1000';
    const rows = [];
    for (let page = 0; ; page++) {   // 1,000 launchpoints a page (v1 pages count from 0); large environments take several
      const batch = await this.req('GET', `${url}&page=${page}`);
      rows.push(...batch);
      if (batch.length < 1000) break;
      if (page >= 49) { this.cut(`latest runs (first ${rows.length})`); break; }
    }
    const byLp = new Map();
    for (const t of rows) {
      const lpId = t.Launchpoint && t.Launchpoint.ID;
      if (lpId) byLp.set(lpId, { status: t.Status, at: t.FinishedAt || t.CreatedOn, message: t.ExitMessage || '', systemId: t.System && t.System.ID,
        systemDetailId: t.SystemDetail && t.SystemDetail.ID || null });
    }
    return byLp;
  }

  // Newest run of one launchpoint that produced a dataprint (used when its latest run failed).
  async lastGoodRun(lpId) {
    const rows = await this.req('GET', `/v1/timeline?${q({ path: 'Launchpoint/ID', op: '=', value: +lpId })}&${order('CreatedOn')}` +
      '&fields[]=ID&fields[]=System&fields[]=SystemDetail&fields[]=FinishedAt&fields[]=CreatedOn&fields[]=Status&pageSize=50');
    const t = rows.find(r => r.SystemDetail && r.SystemDetail.ID);
    const sys = rows.find(r => r.System && r.System.ID);   // failed runs can still name the system
    return t ? { systemDetailId: t.SystemDetail.ID, at: t.FinishedAt || t.CreatedOn, systemId: (t.System && t.System.ID) || (sys && sys.System.ID) || null } : null;
  }

  // Launchpoints joined to their last attempt and last good dataprint. Cached for the life of this client.
  systems(envId) {   // the in-flight request is shared, so parts loading in parallel don't each pull launchpoints again
    this._sysP = this._sysP || new Map();
    return this._shared(this._sysP, envId, () => this._systems(envId));
  }
  async _systems(envId) {
    const [lps, runs] = await Promise.all([this.launchpoints(envId), this.latestRuns(envId)]);
    const rows = await pMap(lps, 6, async l => {
      const run = runs.get(l.ID);
      let good = run && run.systemDetailId ? { systemDetailId: run.systemDetailId, at: run.at, systemId: run.systemId } : null;
      // L16 (local patch): only look back when the launchpoint could have produced data. One whose record carries a
      // System field that is empty, and whose latest run names no system, has never produced a dataprint (a dataprint
      // always belongs to a system); one only found by discovery was never activated. The extra timeline call per
      // launchpoint can't find anything for them. A record with no System field at all is still looked up (unknown).
      if (!good && run && l.Enabled !== false) {
        const noSystem = Object.prototype.hasOwnProperty.call(l, 'System') && !(l.System && l.System.ID) && !run.systemId;
        const neverRead = noSystem || /discovered/i.test(l.Status || '');
        if (neverRead) statsOf(this).lastGoodSkipped++;
        else { statsOf(this).lastGoodRuns++; good = await this.lastGoodRun(l.ID); }   // latest run failed: find the last good one
      }
      return {
        lpId: l.ID, name: l.Alias, enabled: l.Enabled !== false, status: l.Status,
        inspectorId: l.Inspector && l.Inspector.ID, inspector: l.Inspector && l.Inspector.Alias, category: l.Inspector && l.Inspector.InspectorCategory,
        freq: { type: l.FreqType, interval: l.FreqInterval }, scheduled: !!l.NextScheduledFor && l.FreqType !== 'once',
        lastAttempt: run ? { status: run.status, at: run.at, message: run.message } : null,
        systemId: (l.System && l.System.ID) || (run && run.systemId) || (good && good.systemId) || null,
        systemDetailId: good ? good.systemDetailId : null, inspectedOn: good ? good.at : null,
      };
    });
    return rows;
  }

  // v2 Asset Inventory (Filters and Sorting are required; Page counts from 1 on v2).
  inventory(kind, envId) {   // memoised per client, so panels that share inventory don't fetch it twice
    this._inv = this._inv || new Map();
    const k = `${kind}:${envId}`;
    return this._shared(this._inv, k, () => this._inventory(kind, envId));
  }

  async _inventory(kind, envId) {
    const path = kind === 'devices' ? '/v2/inventory/device-profiles/query' : '/v2/inventory/identities/query';
    const key = kind === 'devices' ? 'DeviceProfiles' : 'Identities';
    const out = [];
    for (let page = 1; ; page++) {
      const r = await this.req('POST', path, { Environment: +envId, Filters: [], Sorting: [{ SortBy: 'ID', Direction: 'ASC' }], Pagination: { Page: page, PageSize: 200 } });
      const d = r.Data || {}; out.push(...(d[key] || []));
      if (!d.Pagination || !d.Pagination.HasMoreRows) break;
      if (page >= 99) { this.cut(kind === 'devices' ? `devices (first ${out.length})` : `identities (first ${out.length})`); break; }
    }
    return out;
  }

  // v1 list endpoints page from 0. Follows pages until a short page comes back, or a page brings nothing new
  // (an endpoint that ignores page/pageSize returns the same rows every time).
  async v1All(path, pageSize = 500, maxPages = 20) {
    const out = [], seen = new Set();
    for (let page = 0; ; page++) {
      const rows = await this.req('GET', `${path}${path.includes('?') ? '&' : '?'}page=${page}&pageSize=${pageSize}`);
      const fresh = rows.filter(r => !r || r.ID == null || !seen.has(r.ID));
      fresh.forEach(r => r && r.ID != null && seen.add(r.ID));
      out.push(...fresh);
      if (rows.length < pageSize || !fresh.length) break;
      if (page + 1 >= maxPages) { this.cut(`${path.split('?')[0].replace('/v1/', '')} (first ${out.length})`); break; }
    }
    return out;
  }

  // Change detections since a date (v1; v2 /detections has a different filter model).
  detections(envId, since) {
    const d = new Date(since), v = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')} 00:00:00`;
    return this.v1All(`/v1/detections?${q({ path: 'Environment/ID', op: '=', value: +envId })}&${q({ path: 'CreatedOn', op: '>=', value: v })}&${order('CreatedOn')}`);
  }

  // Alerts (v1 "tasks") for an environment.
  alerts(envId) {
    this._alerts = this._alerts || new Map();
    return this._shared(this._alerts, +envId, () => this.v1All(`/v1/tasks?${q({ path: 'Environment/ID', op: '=', value: +envId })}`));
  }

  // Liongard's inspector catalogue (every inspector type, used or not).
  inspectorCatalog() { return this.req('GET', '/v1/inspectors'); }

  // One metric's definition by exact name: the JMESPath query Liongard runs on the dataprint (newest inspector version).
  async metricQuery(name) {
    const f = encodeURIComponent(JSON.stringify({ FilterBy: 'Name', Op: 'matches_exactly', Value: name }));
    const r = await this.req('GET', `/v2/metrics?Page=1&PageSize=5&Filters[]=${f}`);
    const d = Array.isArray(r.Data) ? r.Data : (r.Data && r.Data.Data) || [];
    const m = d.find(x => x.Name === name) || d[0];
    const v = m && (m.MetricVersions || []).filter(x => x.Query).sort((a, b) => (b.InspectorVersionID || 0) - (a.InspectorVersionID || 0))[0];
    return v ? v.Query : null;
  }

  // Metric catalogue (Liongard's and the MSP's own): name and inspector only.
  async metricCatalog() {
    const out = [];
    for (let page = 1; page < 100; page++) {
      const r = await this.req('GET', `/v2/metrics?Page=${page}&PageSize=500`);
      const d = Array.isArray(r.Data) ? r.Data : (r.Data && r.Data.Data) || [];
      out.push(...d.map(m => ({ name: m.Name, inspectorId: m.InspectorID || (m.Inspector && (m.Inspector[0] || m.Inspector).ID), enabled: m.Enabled !== false })));
      if (d.length < 500) break;
    }
    return out;
  }

  // Every launchpoint in the instance, across all environments (used to discover the MSP's stack).
  allLaunchpoints() { return this.v1All('/v1/launchpoints', 500, 100); }

  // Latest run of every launchpoint in the instance, in pages.
  allLatestRuns() { return this.v1All(`/v1/timeline?${q({ path: 'Latest', op: 'is', value: true })}&fields[]=ID&fields[]=Launchpoint&fields[]=System&fields[]=SystemDetail&fields[]=Status&fields[]=FinishedAt&fields[]=CreatedOn&fields[]=Environment`, 1000, 50); }

  // Liongard metric values (pre-evaluated on each inspection) for a set of systems.
  // /v2/metrics/evaluate/systems caps PageSize at 250; 25 systems per request keeps each call quick.
  async metricValues(systemIds) {
    const ids = [...new Set(systemIds.filter(Boolean).map(Number))], batches = [];
    for (let i = 0; i < ids.length; i += 25) batches.push(ids.slice(i, i + 25));
    const out = await pMap(batches, 4, async b => {
      const rows = [];
      for (let page = 1; page < 200; page++) {
        const r = await this.req('POST', '/v2/metrics/evaluate/systems', { Systems: b, Pagination: { Page: page, PageSize: 250 } });
        rows.push(...(r.Data || []));
        if (!r.Pagination || !r.Pagination.HasMoreRows) break;
        if (page >= 199) { this.cut(`metric values (first ${rows.length} for some systems)`); break; }
      }
      return rows;
    });
    return out.flat();
  }

  // Run a JMESPath against a dataprint, following pagination for array results.
  async evaluate(systemDetailId, query) {
    let value, page = 1;
    for (;;) {
      const r = await this.req('POST', `/v2/dataprints/evaluate/${systemDetailId}`, { QueryPath: query, Pagination: { Page: page, PageSize: 500 } });
      const d = Array.isArray(r.Data) ? ((r.Data[0] && r.Data[0].Data) || r.Data[0] || {}) : (r.Data || {});
      const v = d.Value !== undefined ? d.Value : d;
      if (!Array.isArray(v)) return v;
      value = (value || []).concat(v);
      if (!d.Pagination || !d.Pagination.HasMoreRows) return value;
      if (page >= 200) { this.cut(`dataprint rows (first ${value.length})`); return value; }   // stop at 100,000 rows
      page++;
    }
  }
}

module.exports = { LiongardApi, pMap, PACE, TOTALS, areaOf, withCuts, normaliseInstance, INSTANCE_MSG };
