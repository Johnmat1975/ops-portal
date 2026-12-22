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
const { equipOf } = require('./qbr/engine');
const { equipment } = require('../renderer/qbr/slides');

const AREA_KEYS = AREAS.map(a => a.key);
const STALE_DAYS = 7;
const VISIT_GAP_H = 8;   // a gap longer than this between opens starts a new visit (a new shift)
const TOP_QUEUE = 25;
const BAND = { critical: 0, high: 1, medium: 2, low: 3 };
// The one vocabulary used on screen, in the CSV, in the PDF and in screen-reader labels.
const LABEL = { act: 'Act now', review: 'Review', ok: 'Looks fine', none: 'Not covered', unknown: 'Couldn’t read', unverified: 'Unverified', notLoaded: 'Not loaded', partial: 'Partly loaded' };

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

// ---------- What each client's Lifecycle, Licences and Coverage pages add (main.js clientSummary) ----------
// Dated items by product, never by device: "Latitude 5420, 12 devices", not the PCs' names. Certificates and domains
// carry the domain, which is what gets renewed. Dates, counts and product names only.
const inParens = t => { const m = /^[^(]*\((.*)\)$/.exec(t.trim()); return m ? m[1] : ''; };
function renewItem(r) {
  const what = String(r.what || ''), src = String(r.source || ''), plain = what.replace(/ \(extended \d+ years?\)/, '');
  let item = what;
  if (src === 'Device inventory') item = inParens(plain) || 'Model not recorded';
  else if (r.type === 'OS support') item = what.replace(/ end of support.*$/, '');
  else if ((r.type === 'Certificate' || r.type === 'Domain') && /^(TLS|Internet Domain)/.test(src)) item = String(r.asset || what);
  else if (/ dataprint$/.test(src)) { const tool = src.replace(/ dataprint$/, ''); if (!plain.toLowerCase().includes(tool.split(' ').pop().toLowerCase())) item = `${tool}: ${plain}`; }
  else item = plain;
  const dev = /^(\d+) devices?\b/.exec(r.note || ''), seats = /^(\d+) seats?\b/.exec(r.note || '');
  const device = src === 'Device inventory' || r.type === 'OS support' || r.type === 'Warranty';
  return { date: r.date, type: String(r.type), item: item.length > 120 ? `${item.slice(0, 118).replace(/[\s,]+\S*$/, '')}…` : item, n: (r.hosts || []).length || (dev ? +dev[1] : 1), unit: device ? 'device' : 'item', ...(seats ? { seats: +seats[1] } : {}) };
}
// `devices`: the client's Lifecycle devices with extended warranty dates (as the QBR builder uses). A part that wasn't
// read is null, so the board says "Not checked" rather than 0.
function clientExtras({ life, lic, cov, id, devices, now = Date.now() } = {}) {
  const ok = m => m && !m.error;
  const rows = ok(life) && Array.isArray(life.rows) ? life.rows.filter(r => r.date && r.days <= 400) : null;
  const subs = ok(lic) && Array.isArray(lic.subs) ? lic.subs : null;
  return {
    renew: rows ? rows.slice(0, 800).map(renewItem) : null,
    opp: {
      // Free products and "includes…" notes aren't spare: the QBR builder leaves them out the same way.
      seats: subs ? subs.filter(x => Number.isFinite(x.buy) && Number.isFinite(x.use) && x.buy > x.use && x.sev !== 'none' && !/\bfree\b/i.test(x.product) && !/purchased includes/i.test(x.note || '')).map(x => ({ p: String(x.product).slice(0, 120), n: x.buy - x.use })) : null,
      equip: Array.isArray(devices) ? equipOf(devices, new Date(now).toISOString().slice(0, 10)) : null,
      endpoints: ok(cov) && Array.isArray(cov.rows) ? cov.rows.filter(x => !x.stale && (x.kind === 'Server' || x.kind === 'Workstation')).length || null : null,
      people: ok(id) && Array.isArray(id.rows) ? id.rows.filter(x => x.enabled && x.kind === 'Person').length || null : null,
    },
  };
}
const dayStart = now => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
const daysTo = (iso, now) => Math.round((Date.parse(`${String(iso || '').slice(0, 10)}T00:00:00Z`) - dayStart(now)) / 864e5);
// A client's dated items, by product where its summary has them, otherwise by type only.
const datedItems = c => (Array.isArray(c.renew) ? c.renew : (c.dates || []).map(d => ({ date: d.date, type: String(d.type), item: String(d.type), n: 1, unit: 'item' })));

// Coming due: each loaded client's lifecycle items expired in the last 30 days or due in the next 30, per product.
function buildDue(clients, rowsById, now) {
  const out = [];
  for (const c of clients) {
    if (c.status !== 'loaded') continue;
    const row = rowsById.get(+c.envId);
    if (Array.isArray(c.renew)) {
      for (const g of groupItems(c.renew.map(x => ({ ...x, days: daysTo(x.date, now) })).filter(x => x.days >= -30 && x.days <= 30), x => `${x.type}|${x.item}`)) out.push({ envId: +c.envId, name: row.name, type: g.type, item: g.item, unit: g.unit, n: g.n, first: g.first, days: daysTo(g.first, now), stale: row.stale });
      continue;
    }
    for (const d of c.due || []) {
      // The Lifecycle page counts days from when its data was pulled; the board counts them from today.
      const t = Date.parse(`${String(d && d.first || '').slice(0, 10)}T00:00:00Z`);
      const days = Number.isFinite(t) ? Math.round((t - Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate())) / 864e5) : d && d.days;
      if (d && Number.isFinite(days) && days >= -30 && days <= 30) out.push({ envId: +c.envId, name: row.name, type: String(d.type), n: d.n || 0, first: d.first || null, days, stale: row.stale });
    }
  }
  return out.sort((a, b) => a.days - b.days || byNameThenId(a, b) || a.type.localeCompare(b.type));
}

// Items with the same key as one line: how many, and the earliest date.
function groupItems(list, keyOf) {
  const by = new Map();
  for (const x of list) { const k = keyOf(x), g = by.get(k) || by.set(k, { ...x, n: 0, first: x.date }).get(k); g.n += x.n; if (x.seats) g.seats = Math.max(g.seats || 0, x.seats); if (String(x.date) < String(g.first)) g.first = x.date; }
  return [...by.values()];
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
      list.push({ envId: +c.envId, name: row.name, key: q.key, title: q.title, search: q.search != null ? q.search : q.title, risk: q.risk, score: q.score || 0, count: q.count || 0, page: q.page, area: q.area, status: q.status || 'open', quickWin: !!q.quickWin, stale: row.stale, pulledOn: row.pulledOn,
        team: q.owner || '', assignee: q.assignee || '', ticket: q.ticket || '', by: q.by || '', isNew: !!(fresh.get(+c.envId) && fresh.get(+c.envId).has(q.key)) });
    }
  }
  const shared = new Map(); for (const a of list) shared.set(a.key, (shared.get(a.key) || 0) + 1);
  for (const a of list) a.clients = shared.get(a.key);
  return list.sort((a, b) => (BAND[a.risk] - BAND[b.risk]) || (b.score - a.score) || String(b.pulledOn || '').localeCompare(String(a.pulledOn || '')) || byNameThenId(a, b) || a.key.localeCompare(b.key));
}
// Lifecycle forecast: dated items (expiries, renewals, warranties, OS support) per month for the next 12 months,
// counted from today, by product with how many. What has already lapsed is listed apart ("Overdue: quote now"), however
// old, as far back as the Lifecycle page goes (two years; OS support has no limit). No costs: see opportunities().
function buildForecast(clients, rowsById, now) {
  const d0 = new Date(now), y = d0.getUTCFullYear(), m0 = d0.getUTCMonth();
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(y, m0 + i, 1)); return { key: d.toISOString().slice(0, 7), n: 0, types: {} }; });
  const idx = new Map(months.map((m, i) => [m.key, i]));
  const items = [], overdue = [];
  for (const c of clients) {
    if (c.status !== 'loaded') continue;
    const row = rowsById.get(+c.envId), of = { envId: +c.envId, name: row.name, stale: row.stale };
    const all = datedItems(c).map(x => ({ ...x, days: daysTo(x.date, now) })).filter(x => Number.isFinite(x.days));
    for (const g of groupItems(all.filter(x => x.days < 0), x => `${x.type}|${x.item}`)) overdue.push({ ...of, type: g.type, item: g.item, unit: g.unit, n: g.n, ...(g.seats ? { seats: g.seats } : {}), first: g.first, days: daysTo(g.first, now) });
    const ahead = all.filter(x => x.days >= 0 && idx.has(String(x.date).slice(0, 7)));
    for (const x of ahead) { const m = months[idx.get(String(x.date).slice(0, 7))]; m.n += x.n; m.types[x.type] = (m.types[x.type] || 0) + x.n; }
    for (const g of groupItems(ahead, x => `${String(x.date).slice(0, 7)}|${x.type}|${x.item}`)) items.push({ ...of, month: String(g.first).slice(0, 7), type: g.type, item: g.item, unit: g.unit, n: g.n, ...(g.seats ? { seats: g.seats } : {}), first: g.first });
  }
  const quarters = [0, 3, 6, 9].map(i => ({ from: months[i].key, to: months[i + 2].key, n: months.slice(i, i + 3).reduce((s, m) => s + m.n, 0) }));
  const last = (a, b) => byNameThenId(a, b) || a.type.localeCompare(b.type) || a.item.localeCompare(b.item);
  return { months, quarters, items: items.sort((a, b) => a.month.localeCompare(b.month) || String(a.first).localeCompare(String(b.first)) || last(a, b)),
    overdue: overdue.sort((a, b) => b.days - a.days || last(a, b)) };
}

// ---------- Opportunities ----------
// What there is to talk to each client about: renewals due in 90 days, renewals already lapsed, equipment due for
// replacement (the QBR builder's planning rules), unsupported operating systems, spare seats and services nobody sees.
// Money appears only where the MSP has set a price (this client's own, else its general one); everything else is "to be
// quoted". One-off and monthly money are never added together, and spare seats are money the client already spends, so
// they're kept apart from both.
const SERVICE_OF = { threats: ['Threat protection', /threat|detection|\bmdr\b/i], backup: ['Backup', /backup/i], email: ['Email security', /e-?mail filter|e-?mail security/i], devices: ['Device protection and management', /endpoint|\bedr\b|device management/i], network: ['Network and firewall management', /firewall|network/i], identity: ['Sign-in protection', /\bmfa\b|sign-?in|identity/i] };
const num = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
function priceFor(pricing, envId, product) {
  const own = ((pricing.clientPrices || {})[envId] || {})[product];
  return num(own) ?? num((pricing.prices || {})[product]);
}
function opportunity(c, row, pricing, now) {
  const o = c.opp || {}, today = new Date(now).toISOString().slice(0, 10), lines = [];
  const add = (k, t, n, m = {}) => { if (n) lines.push({ k, t, n, once: m.once ?? null, month: m.month ?? null }); };
  const dated = Array.isArray(c.renew) ? c.renew.map(x => ({ ...x, days: daysTo(x.date, now) })) : null;
  const sale = x => x.type !== 'OS support' && x.type !== 'End of life', sum = l => l.reduce((s, x) => s + x.n, 0);
  if (dated) {
    add('overdue', 'Overdue renewals', sum(dated.filter(x => sale(x) && x.days < 0)));
    add('soon', 'Renewals due in 90 days', sum(dated.filter(x => sale(x) && x.days >= 0 && x.days <= 90)));
    add('os', 'Devices on an unsupported operating system', sum(dated.filter(x => x.type === 'OS support' && x.days < 0)));
  }
  const kit = o.equip ? equipment(o.equip, (pricing.setup || {}).rules, today) : null;
  for (const e of kit || []) add('hw', `${e.k} due for replacement`, e.due, { once: num(e.rule.c) != null && e.rule.c > 0 ? e.due * e.rule.c : null });
  for (const x of o.seats || []) { const p = priceFor(pricing, c.envId, x.p); add('spare', `Spare ${x.p} seats`, x.n, { month: p != null ? Math.round(p * x.n * 100) / 100 : null }); }
  const none = (c.areas || []).filter(a => a.state === 'none' && SERVICE_OF[a.key]);
  for (const a of none) {
    const [t, re] = SERVICE_OF[a.key], svc = ((pricing.setup || {}).services || []).find(x => re.test(x.n)), m = svc && num(svc.m), q = !svc ? null : svc.u === 'device' ? o.endpoints : svc.u === 'person' ? o.people : 1;
    add('missing', t, 1, { month: m != null && m > 0 && q ? Math.round(m * q * 100) / 100 : null });
  }
  const n = k => sum(lines.filter(l => l.k === k)), tot = (f, l) => { const v = l.map(x => x[f]).filter(x => x != null); return v.length ? Math.round(v.reduce((s, x) => s + x, 0) * 100) / 100 : null; };
  return { envId: +c.envId, name: row.name, stale: row.stale, pulledOn: row.pulledOn, lines,
    overdue: dated ? n('overdue') : null, soon: dated ? n('soon') : null, os: dated ? n('os') : null, hw: kit ? n('hw') : null, noDate: kit ? kit.reduce((s, e) => s + e.unknown, 0) : null, spare: o.seats ? n('spare') : null, missing: n('missing'),
    once: tot('once', lines), month: tot('month', lines.filter(l => l.k !== 'spare')), spareMonth: tot('month', lines.filter(l => l.k === 'spare')),
    toQuote: lines.filter(l => l.once == null && l.month == null).length };
}
function opportunities(clients, rowsById, pricing, now) {
  const rows = clients.filter(c => c.status === 'loaded').map(c => opportunity(c, rowsById.get(+c.envId), pricing || {}, now));
  const add = f => { const v = rows.map(r => r[f]).filter(x => x != null); return v.length ? Math.round(v.reduce((s, x) => s + x, 0) * 100) / 100 : null; };
  rows.sort((a, b) => ((b.once || 0) + 12 * (b.month || 0)) - ((a.once || 0) + 12 * (a.month || 0)) || b.lines.length - a.lines.length || byNameThenId(a, b));
  return { rows, currency: (pricing && pricing.currency) || '', total: Object.fromEntries(['overdue', 'soon', 'os', 'hw', 'noDate', 'spare', 'missing', 'once', 'month', 'spareMonth', 'toQuote'].map(k => [k, add(k)])) };
}

// ---------- Reviews & maintenance ----------
// One row per client from what's saved on this computer: the QBR builder's reviews and the Monthly maintenance ticks.
// clients: [{ envId, name, qbr: { draft, issued, next } | null, maint: { "<YYYY-MM>|done|<section>:<check>": { v } }, checks: [check ids] | null }]
//   qbr.dates: { next, renew } set by hand on the Reviews page or in the builder; a date there (or cleared there) wins.
//   qbr null: the encrypted store couldn't be read. `next`: the next review date agreed in the last finished review.
const REVIEW_EVERY = 92;   // a quarter: with no date agreed, the next review is due this long after the last one
const isoDay = v => { const t = String(v || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(t) && Number.isFinite(Date.parse(t)) ? t : null; };
const localDay = now => { const d = new Date(now), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };   // the MSP's own calendar, as the QBR builder does
// The notes store's maintenance entries (views/maintenance.js), as { month: [check ids ticked] }.
const ticksByMonth = notes => { const out = {}; for (const [k, x] of Object.entries(notes || {})) { const [mo, what, ...id] = k.split('|'); if (what === 'done' && /^\d{4}-\d{2}$/.test(mo) && x && x.v) (out[mo] || (out[mo] = [])).push(id.join('|')); } return out; };
function reviewRows({ clients, now = Date.now() }) {
  const today = localDay(now), month = today.slice(0, 7), t0 = Date.parse(today), left = d => Math.round((Date.parse(d) - t0) / 864e5);
  const before = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
  const rows = (clients || []).filter(c => Number.isInteger(+c.envId) && +c.envId > 0).map(c => {
    const q = c.qbr, last = q ? (q.issued || [])[0] || null : null, draft = q ? q.draft || null : null;
    const lastOn = last ? isoDay(last.date) || isoDay(last.finishedAt) : null;
    // A date in the draft is the meeting being prepared; then what the last review agreed; then a quarter after it.
    const set = (q && q.dates) || {}, own = (k, other) => (Object.prototype.hasOwnProperty.call(set, k) ? isoDay(set[k]) : other);
    const agreed = (draft && isoDay(draft.date)) || own('next', (q && isoDay(q.next)) || null);
    const nextOn = agreed && (!lastOn || agreed > lastOn) ? agreed : lastOn ? new Date(Date.parse(lastOn) + REVIEW_EVERY * 864e5).toISOString().slice(0, 10) : null;
    const booked = !!nextOn && nextOn === agreed, renew = own('renew', (draft && isoDay(draft.renew)) || (last && isoDay(last.renew)) || null);
    const store = ticksByMonth(c.maint), checks = Array.isArray(c.checks) ? c.checks : null;
    const done = (store[month] || []).filter(k => !checks || checks.includes(k)).length, of = checks ? checks.length : null;
    const lastMonth = Object.keys(store).filter(k => k <= month).sort().pop() || null;
    const m = done && of && done >= of ? 'done' : done ? 'part' : 'none';
    // Overdue only where it has been done before and last month was missed too: a client that was never started isn't late.
    const late = m === 'none' && !!lastMonth && lastMonth < before;
    const overdue = [nextOn && left(nextOn) < 0 ? 'review' : '', renew && left(renew) < 0 ? 'renewal' : '', late ? 'maintenance' : ''].filter(Boolean);
    return { envId: +c.envId, name: c.name || `Client ${c.envId}`, unread: !q, last: lastOn, period: last ? String(last.period || '') : '', next: nextOn, nextDays: nextOn ? left(nextOn) : null, booked, drafting: !!draft,
      renew, renewDays: renew ? left(renew) : null, maint: m, done, of, lastMonth, overdue };
  });
  rows.sort((a, b) => b.overdue.length - a.overdue.length || (a.nextDays ?? 1e6) - (b.nextDays ?? 1e6) || (a.renewDays ?? 1e6) - (b.renewDays ?? 1e6) || byNameThenId(a, b));
  const n = f => rows.filter(f).length;
  return { month, today, rows, counts: { clients: rows.length, overdue: n(r => r.overdue.length), reviewsOverdue: n(r => r.overdue.includes('review')), never: n(r => !r.unread && !r.last), renew90: n(r => r.renewDays != null && r.renewDays >= 0 && r.renewDays <= 90), noRenew: n(r => !r.renew), done: n(r => r.maint === 'done'), part: n(r => r.maint === 'part'), none: n(r => r.maint === 'none') } };
}

// The whole board. `clients`: [{ envId, name, status: 'loaded'|'partial'|'not-loaded', pulledOn, areas, queue, due, missing }].
function summarise({ clients, base = null, now = Date.now(), staleDays = STALE_DAYS, pricing = null }) {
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
    feed: buildFeed(list, rowsById), actions: buildActions(list, rowsById, since), forecast: buildForecast(list, rowsById, now), opportunities: opportunities(list, rowsById, pricing, now),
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

module.exports = { summarise, clientExtras, opportunities, reviewRows, changesFor, snapshot, rollVisit, diffSince, rankRows, AREA_KEYS, LABEL, STALE_DAYS, VISIT_GAP_H, TOP_QUEUE };
