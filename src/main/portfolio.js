// All clients (Command Centre): every client on this computer in one view, built only from each client's cached
// Overview (the same area states, open actions and renewals that client's own pages show). Pure functions, no Electron,
// no Liongard calls: main.js gathers each client's summary from caches and this module ranks, labels and compares them.
// Rules:
//   - a heatmap cell is exactly that client's Overview area state; nothing is re-scored here;
//   - never a false all-clear: Not covered, Couldn't read, Stale (shown as "Unverified" when it would read OK) and
//     Not loaded are all distinct from OK, and Not loaded clients never count as fine;
//   - no person, email or device names: only client names, area states, action titles and counts;
//   - deterministic: the same input in any order gives the same output (ties break on environment ID).
const { AREAS } = require('./panels/overview');

const AREA_KEYS = AREAS.map(a => a.key);
const STALE_DAYS = 7;
const VISIT_GAP_H = 8;   // a gap longer than this between opens starts a new visit (a new shift)
const TOP_QUEUE = 25;
const BAND = { critical: 0, high: 1, medium: 2, low: 3 };
// The one vocabulary used on screen, in the CSV, in the PDF and in screen-reader labels.
const LABEL = { act: 'Act now', review: 'Review', ok: 'OK', none: 'Not covered', unknown: 'Couldn’t read', unverified: 'Unverified', notLoaded: 'Not loaded', partial: 'Partly loaded' };

const ageDays = (iso, now) => { const t = Date.parse(iso); return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 864e5)) : null; };
const byNameThenId = (a, b) => String(a.name).localeCompare(String(b.name)) || (+a.envId - +b.envId);

// One cell per Overview area. A stale row keeps its severity (a week-old Critical is still a reason to act) but an
// OK it can no longer vouch for reads "Unverified". Precedence comes from Overview: Couldn't read > Not covered > OK.
function cellsFor(c, stale) {
  const by = new Map((c.areas || []).map(a => [a.key, a]));
  return AREAS.map(def => {
    const a = by.get(def.key);
    if (!a) return { key: def.key, t: def.t, page: def.page, state: 'unknown', label: LABEL.unknown, stale, critical: 0, high: 0, count: 0 };
    const state = stale && a.state === 'ok' ? 'unverified' : a.state;
    const n = a.state === 'act' ? (a.critical || 0) + (a.high || 0) : a.count || 0;
    const label = (state === 'act' || state === 'review') && n ? `${LABEL[state]} · ${n}` : LABEL[state] || LABEL.unknown;
    return { key: def.key, t: def.t, page: a.page || def.page, state, label, stale, critical: a.critical || 0, high: a.high || 0, count: a.count || 0, headline: a.headline || null, top: (a.top || []).slice(0, 3) };
  });
}

function rowFor(c, now, staleDays) {
  const loaded = c.status === 'loaded';
  const age = loaded ? ageDays(c.pulledOn, now) : null;
  const stale = loaded && (age == null || age > staleDays);
  const cells = loaded ? cellsFor(c, stale) : [];
  const n = s => cells.filter(x => x.state === s).length;
  return {
    envId: +c.envId, name: c.name || `Client ${c.envId}`, status: c.status, pulledOn: loaded ? c.pulledOn || null : null, ageDays: age, stale,
    act: n('act'), review: n('review'), unknown: n('unknown'), none: n('none'), ok: n('ok'), unverified: n('unverified'),
    critical: cells.reduce((s, x) => s + x.critical, 0), high: cells.reduce((s, x) => s + x.high, 0),
    missing: loaded ? (c.missing || []).slice() : [], cells,
  };
}

// Worst first: most Act-now areas, then critical, then high, then Review areas, then Couldn't-read areas. Staleness
// never moves a client down. Partly loaded and Not loaded clients come last, by name.
const STATUS_ORDER = { loaded: 0, partial: 1, 'not-loaded': 2 };
function rankRows(rows) {
  return rows.slice().sort((a, b) => (STATUS_ORDER[a.status] - STATUS_ORDER[b.status])
    || (a.status === 'loaded' ? (b.act - a.act) || (b.critical - a.critical) || (b.high - a.high) || (b.review - a.review) || (b.unknown - a.unknown) : 0)
    || byNameThenId(a, b));
}

// Fix first: open Critical and High actions across every loaded client. Every Critical ranks above every High; then
// the Action plan's own score; then fresher data; then name and ID. The same action open at several clients is one
// group ("Turn on MFA for admin accounts · 9 clients"), ranked by its worst member.
function buildQueue(clients, rowsById) {
  const groups = new Map();
  for (const c of clients) {
    if (c.status !== 'loaded') continue;
    const row = rowsById.get(+c.envId);
    for (const q of c.queue || []) {
      if (!(q.risk === 'critical' || q.risk === 'high')) continue;
      if (!['open', 'progress', 'ticketed'].includes(q.status || 'open')) continue;
      const m = { envId: +c.envId, name: row.name, key: q.key, title: q.title, search: q.search != null ? q.search : q.title, risk: q.risk, score: q.score || 0, count: q.count || 0, page: q.page, area: q.area, status: q.status || 'open', quickWin: !!q.quickWin, stale: row.stale, pulledOn: row.pulledOn };
      const g = groups.get(q.key) || { key: q.key, members: [] };
      g.members.push(m); groups.set(q.key, g);
    }
  }
  const memberOrder = (a, b) => (BAND[a.risk] - BAND[b.risk]) || (b.score - a.score) || String(b.pulledOn || '').localeCompare(String(a.pulledOn || '')) || byNameThenId(a, b);
  const list = [...groups.values()].map(g => {
    const members = g.members.sort(memberOrder), w = members[0];
    return { key: g.key, risk: w.risk, score: w.score, title: w.title, search: w.search, page: w.page, area: w.area, quickWin: members.some(m => m.quickWin), clients: members, n: members.length, stale: members.every(m => m.stale) };
  });
  list.sort((a, b) => memberOrder(a.clients[0], b.clients[0]) || a.key.localeCompare(b.key));
  return { total: list.length, critical: list.filter(g => g.risk === 'critical').reduce((s, g) => s + g.n, 0), high: list.filter(g => g.risk === 'high').reduce((s, g) => s + g.n, 0), groups: list.slice(0, TOP_QUEUE) };
}

// Coming due: each loaded client's lifecycle items expired in the last 30 days or due in the next 30, per type.
function buildDue(clients, rowsById, now) {
  const out = [];
  for (const c of clients) {
    if (c.status !== 'loaded') continue;
    const row = rowsById.get(+c.envId);
    for (const d of c.due || []) {
      // The Lifecycle page counts days from when its data was pulled; the board counts them from today.
      const t = Date.parse(`${String(d && d.first || '').slice(0, 10)}T00:00:00Z`);
      const days = Number.isFinite(t) ? Math.round((t - Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate())) / 864e5) : d && d.days;
      if (d && Number.isFinite(days) && days >= -30 && days <= 30) out.push({ envId: +c.envId, name: row.name, type: String(d.type), n: d.n || 0, first: d.first || null, days, stale: row.stale });
    }
  }
  return out.sort((a, b) => a.days - b.days || byNameThenId(a, b) || a.type.localeCompare(b.type));
}

// ---------- Since your last visit ----------
// A snapshot holds keys and states only (no names): per client, the data time, each area's state, each open
// action's risk and category, and the IDs of the changes shown.
function snapshot(clients, now) {
  const out = {};
  for (const c of clients) {
    if (c.status !== 'loaded') continue;
    // The IDs of the changes on the board at this visit, so "new since your last visit" means not seen before
    // (a change a later pull brings in is new even if Liongard dated it earlier). IDs only, no names.
    const seen = c.insight && Array.isArray(c.insight.drift) ? { drift: c.insight.drift.map(d => String(d.id)).slice(0, 5000) } : {};
    out[c.envId] = { ...seen, pulledOn: c.pulledOn || null, areas: Object.fromEntries((c.areas || []).map(a => [a.key, a.state])), open: Object.fromEntries((c.queue || []).filter(q => ['open', 'progress', 'ticketed'].includes(q.status || 'open')).map(q => [q.key, [q.risk, q.cat || '']])) };
  }
  return { at: new Date(now).toISOString(), clients: out };
}
const SEV_RANK = { act: 2, review: 1 };   // worse or better is about action needed; ok, none and unknown all rank 0
const areaName = k => (AREAS.find(a => a.key === k) || {}).t || k;
function diffSince(base, clients, rowsById) {
  if (!base || !base.at || !base.clients) return { first: true, baselineAt: null, changes: [], noNewData: [], unchanged: 0, newClients: [] };
  const changes = [], noNewData = [], newClients = [];
  let unchanged = 0;
  for (const c of clients) {
    if (c.status !== 'loaded') continue;
    const row = rowsById.get(+c.envId), b = base.clients[c.envId];
    if (!b) { newClients.push({ envId: +c.envId, name: row.name }); continue; }
    // No pull since the baseline: say so, never "no change".
    if (!c.pulledOn || (b.pulledOn && Date.parse(c.pulledOn) <= Date.parse(b.pulledOn))) { noNewData.push({ envId: +c.envId, name: row.name, pulledOn: c.pulledOn || null }); continue; }
    const now = Object.fromEntries((c.queue || []).filter(q => ['open', 'progress', 'ticketed'].includes(q.status || 'open')).map(q => [q.key, q]));
    const added = [], raised = [], resolved = [], worse = [], better = [];
    for (const [k, q] of Object.entries(now)) {
      const search = q.search != null ? q.search : q.title;
      if (!b.open[k]) added.push({ key: k, title: q.title, search, risk: q.risk, page: q.page });
      else if (BAND[q.risk] < BAND[b.open[k][0]]) raised.push({ key: k, title: q.title, search, risk: q.risk, from: b.open[k][0], page: q.page });
    }
    for (const [k, [risk, cat]] of Object.entries(b.open)) if (!now[k]) resolved.push({ key: k, risk, cat });
    for (const a of c.areas || []) {
      const was = b.areas[a.key]; if (!was || was === a.state) continue;
      const d = (SEV_RANK[a.state] || 0) - (SEV_RANK[was] || 0);
      const item = { key: a.key, t: areaName(a.key), from: was, to: a.state };
      if (d > 0) worse.push(item); else if (d < 0) better.push(item);
    }
    added.sort((x, y) => BAND[x.risk] - BAND[y.risk] || x.key.localeCompare(y.key));
    if (added.length || raised.length || resolved.length || worse.length || better.length) changes.push({ envId: +c.envId, name: row.name, added, raised, resolved, worse, better, bad: added.filter(x => BAND[x.risk] <= 1).length + raised.length + worse.length });
    else unchanged++;
  }
  changes.sort((a, b) => b.bad - a.bad || byNameThenId(a, b));
  noNewData.sort(byNameThenId); newClients.sort(byNameThenId);
  return { first: false, baselineAt: base.at, changes, noNewData, unchanged, newClients };
}

// The stored visit state for one instance: `last` is the snapshot from the most recent open; `base` is what this
// visit compares against (the last snapshot of the previous visit). Returns the next stored state.
function rollVisit(stored, snap, now) {
  const s = stored && typeof stored === 'object' ? stored : {};
  const last = s.last && s.last.at ? s.last : null;
  const newVisit = !last || now - Date.parse(last.at) > VISIT_GAP_H * 36e5;
  return { base: newVisit ? last : s.base || null, last: snap };
}

// What changed: a client's latest real (non-routine) changes from its cached Change pulse, as the detection's name,
// the inspector and whether it made things worse. Never the changed values or the system's name, which can name
// people or devices.
function changesFor(model, max = 30) {
  if (!model || !Array.isArray(model.feed)) return [];
  return model.feed.slice(0, max).map(d => ({ at: d.at, inspector: String(d.inspector || ''), name: String(d.name || '').slice(0, 160), tone: d.summary && d.summary.tone === 'risk' ? 'worse' : d.summary && d.summary.tone === 'better' ? 'better' : '' }))
    .filter(d => Number.isFinite(Date.parse(d.at)));
}
function buildFeed(clients, rowsById, max = 60) {
  const out = [];
  for (const c of clients) if (c.status === 'loaded') for (const d of c.changes || []) out.push({ envId: +c.envId, name: rowsById.get(+c.envId).name, at: d.at, inspector: d.inspector, change: d.name, tone: d.tone, stale: rowsById.get(+c.envId).stale });
  const T = { worse: 0, better: 2, '': 1 };
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)) || T[a.tone] - T[b.tone] || byNameThenId(a, b) || a.change.localeCompare(b.change)).slice(0, max);
}
// Risk Queue: every open action at every loaded client (all risks), ranked like Fix first, with how many clients share it.
function buildActions(clients, rowsById, since) {
  const fresh = new Map((since.changes || []).map(ch => [ch.envId, new Set([...ch.added, ...ch.raised].map(x => x.key))]));
  const list = [];
  for (const c of clients) {
    if (c.status !== 'loaded') continue;
    const row = rowsById.get(+c.envId);
    for (const q of c.queue || []) {
      if (!['open', 'progress', 'ticketed'].includes(q.status || 'open')) continue;
      list.push({ envId: +c.envId, name: row.name, key: q.key, title: q.title, search: q.search != null ? q.search : q.title, risk: q.risk, score: q.score || 0, count: q.count || 0, page: q.page, area: q.area, status: q.status || 'open', quickWin: !!q.quickWin, stale: row.stale, pulledOn: row.pulledOn, isNew: !!(fresh.get(+c.envId) && fresh.get(+c.envId).has(q.key)) });
    }
  }
  const shared = new Map(); for (const a of list) shared.set(a.key, (shared.get(a.key) || 0) + 1);
  for (const a of list) a.clients = shared.get(a.key);
  return list.sort((a, b) => (BAND[a.risk] - BAND[b.risk]) || (b.score - a.score) || String(b.pulledOn || '').localeCompare(String(a.pulledOn || '')) || byNameThenId(a, b) || a.key.localeCompare(b.key));
}
// Lifecycle forecast: dated items (expiries, renewals, warranties, OS support) per month for the next 12 months,
// counted from today. Counts only: no costs, because prices aren't in Liongard's data.
function buildForecast(clients, rowsById, now) {
  const d0 = new Date(now), y = d0.getUTCFullYear(), m0 = d0.getUTCMonth();
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(y, m0 + i, 1)); return { key: d.toISOString().slice(0, 7), n: 0, types: {} }; });
  const idx = new Map(months.map((m, i) => [m.key, i]));
  const items = new Map();
  for (const c of clients) {
    if (c.status !== 'loaded') continue;
    const row = rowsById.get(+c.envId);
    for (const d of c.dates || []) {
      const k = String(d.date || '').slice(0, 7), i = idx.get(k); if (i == null) continue;
      months[i].n++; months[i].types[d.type] = (months[i].types[d.type] || 0) + 1;
      const ik = `${c.envId}|${k}|${d.type}`;
      const it = items.get(ik) || { envId: +c.envId, name: row.name, month: k, type: String(d.type), n: 0, first: d.date, stale: row.stale };
      it.n++; if (String(d.date) < String(it.first)) it.first = d.date;
      items.set(ik, it);
    }
  }
  const quarters = [0, 3, 6, 9].map(i => ({ from: months[i].key, to: months[i + 2].key, n: months.slice(i, i + 3).reduce((s, m) => s + m.n, 0) }));
  return { months, quarters, items: [...items.values()].sort((a, b) => a.month.localeCompare(b.month) || String(a.first).localeCompare(String(b.first)) || byNameThenId(a, b) || a.type.localeCompare(b.type)) };
}

// The whole board. `clients`: [{ envId, name, status: 'loaded'|'partial'|'not-loaded', pulledOn, areas, queue, due, missing }].
function summarise({ clients, base = null, now = Date.now(), staleDays = STALE_DAYS }) {
  const list = (clients || []).filter(c => c && Number.isInteger(+c.envId) && +c.envId > 0);
  const rows = rankRows(list.map(c => rowFor(c, now, staleDays)));
  const rowsById = new Map(rows.map(r => [r.envId, r]));
  const loaded = rows.filter(r => r.status === 'loaded');
  const ages = loaded.map(r => r.pulledOn).filter(Boolean).sort();
  const since = diffSince(base, list, rowsById);
  // Trend per client since the last visit: areas that got worse (+) or better (-).
  for (const ch of since.changes) { const r = rowsById.get(ch.envId); if (r) r.trend = { worse: ch.worse.length + ch.added.filter(x => BAND[x.risk] <= 1).length + ch.raised.length, better: ch.better.length + ch.resolved.length }; }
  for (const r of rows) if (!r.trend) r.trend = null;
  const failing = loaded.map(r => ({ envId: r.envId, name: r.name, n: (((list.find(c => +c.envId === r.envId) || {}).queue || []).find(q => q.key === 'failing') || {}).count || 0 })).filter(x => x.n);
  return {
    rows, queue: buildQueue(list, rowsById), due: buildDue(list, rowsById, now), since,
    feed: buildFeed(list, rowsById), actions: buildActions(list, rowsById, since), forecast: buildForecast(list, rowsById, now),
    failing: { n: failing.reduce((t, x) => t + x.n, 0), clients: failing },
    newSerious: since.changes.reduce((t, ch) => t + ch.added.filter(x => BAND[x.risk] <= 1).length + ch.raised.length, 0),
    counts: {
      total: rows.length, loaded: loaded.length, partial: rows.filter(r => r.status === 'partial').length, notLoaded: rows.filter(r => r.status === 'not-loaded').length,
      stale: loaded.filter(r => r.stale).length, oldest: ages[0] || null, newest: ages[ages.length - 1] || null,
      actClients: loaded.filter(r => r.act).length, critical: loaded.reduce((s, r) => s + r.critical, 0), high: loaded.reduce((s, r) => s + r.high, 0),
      // "Looks fine" only counts loaded, fresh clients where every area is OK: Not covered, Couldn't read and stale never count.
      clear: loaded.filter(r => !r.stale && r.cells.every(c => c.state === 'ok')).length,
    },
    areas: AREAS.map(a => ({ key: a.key, t: a.t, page: a.page })), staleDays, labels: LABEL,
  };
}

module.exports = { summarise, changesFor, snapshot, rollVisit, diffSince, rankRows, AREA_KEYS, LABEL, STALE_DAYS, VISIT_GAP_H, TOP_QUEUE };
