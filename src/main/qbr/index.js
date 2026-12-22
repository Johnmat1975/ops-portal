// QBR builder IPC (0.12). Channels: qbr:state, qbr:start, qbr:save, qbr:discard, qbr:finish, qbr:reopen, qbr:open,
// qbr:setup, qbr:pdf, qbr:pptx, qbr:fullscreen. The page never sends slides or figures: it sends edits, and this process works the
// review out from them again (the same src/renderer/qbr/slides.js), so a PDF or a locked copy can't hold anything else.
//
// Storage: sealed files in the Compliance Reports store (AES-256-GCM): clients/<instance>/<envId>/qbr.json holds the draft
// and a light list of finished reviews; each finished review's locked copy is qbr/<id>.json beside it. So "Delete this client's report data" and removing the key delete
// them too. With no OS secure store nothing is saved. MSP-wide setup (look, rules, services, templates) holds no client
// data; it lives in qbr-setup.json with the MSP's other saved work and travels in Export and Import.
const crypto = require('node:crypto');
const Q = require('../../renderer/qbr/slides');
const E = require('./engine');
const PDF = require('./pdf');
const PPTX = require('./pptx');
const SETUP_FILE = 'qbr-setup.json';
const KEEP = 24;   // finished reviews kept per client: six years of quarters
const PARTS = ['identity', 'coverage', 'email', 'licences', 'lifecycle', 'actions', 'network', 'changes', 'ai', 'cyber'];

// host: { handle, settings, reports, loadPanel(id, opts), readCache(panel, envId), warrantyYears(envId) → host => years,
//         setStatuses(envId, instance, [{ key, status, count, title }]), readStore, writeStore, BrowserWindow, save(win, buffer, name, ext), now }
function register(host) {
  const { handle } = host;
  const now = () => host.now(), today = () => { const d = now(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };   // the MSP's own calendar day
  const setup = () => E.cleanSetup(host.readStore(SETUP_FILE, {}));
  // Every request names the client the page is showing; if another client has been picked since, nothing is read or saved.
  function ctx(p) {
    const s = host.settings(), envId = p && p.envId;
    if (!s.env) throw new Error('Pick a client on the portal page first.');
    if (envId != null && +envId !== +s.env.ID) throw new Error('You’ve switched client since opening this review, so nothing was changed. Open it again.');
    const r = host.reports(); if (!r) throw new Error('Encrypted storage couldn’t start, so reviews can’t be saved on this computer.');
    if (!/^[a-z0-9-]+$/i.test(s.instance || '')) throw new Error('Connect to Liongard first.');
    return { s, env: s.env, instance: s.instance, store: r.store, file: `clients/${s.instance}/${+s.env.ID}/qbr.json`, full: id => { if (!/^[\w-]{1,40}$/.test(id || '')) throw new Error('Bad request.'); return `clients/${s.instance}/${+s.env.ID}/qbr/${id}.json`; } };
  }
  const read = c => { const x = c.store.read(c.file, {}); return { v: 1, draft: x.draft || null, issued: Array.isArray(x.issued) ? x.issued : [], ...(x.dates ? { dates: x.dates } : {}) }; };
  const write = (c, x) => c.store.write(c.file, x);
  const brand = c => { const b = c.s.branding || {}; return { name: b.name || '', color: b.color || '', logo: b.logo || '', clientLogo: (b.clientLogos || {})[c.env.ID] || '' }; };

  // From what's cached on this computer only: opening the builder never calls Liongard (Refresh all does, on request).
  async function facts(c, issued) {
    const pin = { cachedOnly: true, ctx: { instance: c.instance, env: c.env } }, models = {};
    for (const id of PARTS) models[id] = await host.loadPanel(id, pin).catch(() => null);
    if (!models.actions) return null;
    const raw = host.readCache('lifecycle', c.env.ID, c.instance), ext = host.warrantyYears(c.env.ID);
    const devices = raw && raw.devices ? raw.devices.map(d => ({ ...d, warranty: ext(d) })) : [];
    return E.facts({ client: c.env.Name, today: today(), models, devices, stack: host.readCache('stack', c.env.ID, c.instance), prev: issued[0] || null, prices: E.priceMap(c.s, c.env.ID) });
  }
  const compose = (c, F, draft) => Q.compose({ facts: F, draft, setup: setup(), brand: brand(c), currency: ((c.s.defaults || {}).currency) || '', today: today() });
  const meta = r => ({ id: r.id, period: r.period, date: r.date, finishedAt: r.finishedAt, slides: r.n, decisions: r.acts.filter(a => a.out).map(a => a.out.s) });

  async function state(c) {
    const x = read(c), F = await facts(c, x.issued);
    return { envId: c.env.ID, client: c.env.Name, today: today(), facts: F, draft: x.draft, issued: x.issued.map(meta), setup: setup(), brand: brand(c), currency: ((c.s.defaults || {}).currency) || '', warnings: c.store.warnings.filter(w => w.includes('qbr.json')) };
  }
  // Approved, or agreed and shown: In progress. Declined: Risk accepted. One Action plan item can carry two parts; work going ahead wins.
  // An item with any part waiting for a quote stays open, whatever happens to the rest of it.
  // Declined work is an accepted risk: it carries who declined it and the day that ends, 12 months away at most.
  const ends = to => { const y = now(); y.setFullYear(y.getFullYear() + 1); const max = y.toISOString().slice(0, 10); return to && to > today() && to < max ? to : max; };
  const changes = acts => { const m = new Map(), hold = new Set(acts.filter(a => a.out && a.out.s === 'Quote first').flatMap(a => a.keys.map(k => k.key))); for (const a of acts) { const st = a.unseen ? null : !a.out || a.out.s === 'Approved' ? 'progress' : a.out.s === 'Declined' ? 'accepted' : null; if (st && !(st === 'accepted' && !a.whole)) for (const k of a.keys) if (!hold.has(k.key) && (!m.has(k.key) || st === 'progress')) m.set(k.key, { ...k, status: st, t: a.t, who: (a.out && a.out.who) || '', ...(st === 'accepted' ? { until: ends(a.out.to) } : {}) }); } return [...m.values()]; };
  handle('qbr:state', (_e, p) => state(ctx(p)));
  handle('qbr:start', async (_e, p) => {
    const c = ctx(p), x = read(c);
    if (!x.draft) { x.draft = E.newDraft({ id: `q-${crypto.randomUUID().slice(0, 8)}`, at: now().toISOString(), today: today(), setup: setup(), prev: x.issued[0] || null }); const D = x.dates || {}; if (D.next && D.next >= today()) x.draft.date = D.next; if ('renew' in D) x.draft.renew = D.renew; write(c, x); }
    return state(c);
  });
  handle('qbr:save', (_e, p) => {
    const c = ctx(p), x = read(c), d = E.cleanDraft(p && p.draft);
    if (!x.draft || x.draft.id !== d.id) throw new Error('This review is no longer a draft, so your change wasn’t saved. Open the QBR builder again.');
    if (d.date !== x.draft.date || d.renew !== x.draft.renew) x.dates = { ...(x.dates || {}), ...(d.date !== x.draft.date ? { next: d.date } : {}), ...(d.renew !== x.draft.renew ? { renew: d.renew } : {}) };   // the Reviews page shows the same dates
    x.draft = { ...d, createdAt: x.draft.createdAt, savedAt: now().toISOString() };
    write(c, x);
    return { savedAt: x.draft.savedAt };
  });
  // The next review and contract renewal dates, set from All clients › Reviews & maintenance for any client. Only what's sent
  // changes; an empty date clears it. A draft in progress takes the same dates.
  handle('qbr:dates', (_e, p) => {
    const s = host.settings(), id = p && p.envId, r = host.reports(), day = v => { if (v === '' || v == null) return ''; if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v || v < '2000-01-01' || v > '2100-01-01') throw new Error('Choose a real date.'); return v; };
    if (!Number.isInteger(+id) || +id <= 0 || +id > 1e9) throw new Error('Bad request.');
    if (!r) throw new Error('Encrypted storage couldn’t start, so dates can’t be saved on this computer.');
    if (!/^[a-z0-9-]+$/i.test(s.instance || '')) throw new Error('Connect to Liongard first.');
    const c = { store: r.store, file: `clients/${s.instance}/${+id}/qbr.json` }, x = read(c), d = { ...('next' in p ? { next: day(p.next) } : {}), ...('renew' in p ? { renew: day(p.renew) } : {}) };
    x.dates = { ...(x.dates || {}), ...d };
    if (x.draft) { if ('next' in d) x.draft.date = d.next; if ('renew' in d) x.draft.renew = d.renew; }
    write(c, x); return x.dates;
  });
  handle('qbr:discard', (_e, p) => { const c = ctx(p), x = read(c); x.draft = null; write(c, x); return { ok: true }; });

  // Finish: work the review out once more, check it, lock a copy, and update the Action plan with what was agreed.
  handle('qbr:finish', async (_e, p) => {
    const c = ctx(p), x = read(c);
    if (!x.draft) throw new Error('There’s no draft to finish.');
    const F = await facts(c, x.issued); if (!F) throw new Error('This client’s data isn’t on this computer any more. Refresh it, then finish the review.');
    const V = compose(c, F, x.draft);
    const stop = Q.blocked(V); if (stop) throw new Error(stop.m);
    const r = { id: x.draft.id, period: V.period, date: V.date, who: V.who, finishedAt: now().toISOString(), pulledOn: F.pulledOn, metrics: F.metrics, areas: Object.fromEntries(V.areas.map(a => [a.k, a.s])), heard: V.heard, priv: V.priv, renew: V.renew, goals: V.goals, keep: E.keepOf(x.draft.secs), own: E.ownOf(x.draft.secs), n: 0,
      acts: V.plan.map(a => ({ id: a.id, t: V.fill(a.t), o: a.o, d: a.d, c: Q.num(a.c), keys: a.keys || [], whole: Q.wholeItem(V, a), ...(a.eq ? { eq: a.eq } : {}), ...(a.ask ? { out: V.out[a.id] } : V.has('plan') ? {} : { unseen: true }) })) };
    const set = changes(r.acts);
    // First ask: what will change, so the page can list it and the MSP confirms. Nothing is written.
    if (p.dry) return { date: V.date, future: !!V.date && V.date > today(), changes: host.wouldSet(c.env.ID, c.instance, set) };
    const full = { id: r.id, period: r.period, date: r.date, finishedAt: r.finishedAt, pulledOn: r.pulledOn, vars: Q.vars(V), slides: Q.slides(V), talk: Q.talk(V).map(t => ({ ...t, p: t.p.map(q => ({ ...q, t: V.fill(q.t) })) })), recap: Q.recap(V), team: Q.team(V), draft: x.draft };
    r.n = full.slides.length;
    c.store.write(c.full(r.id), full);   // the locked copy first: the list never names a review that isn't there
    const all = [r, ...x.issued.filter(i => i.id !== r.id)], drop = all.slice(KEEP);
    x.issued = all.slice(0, KEEP); x.dates = { next: V.next || ((x.dates || {}).next > V.date ? x.dates.next : ''), renew: V.renew || (x.dates || {}).renew || '' }; x.draft = null;
    write(c, x);
    for (const d of drop) for (const f of [c.full(d.id), `${c.full(d.id)}.bak`]) c.store.remove(f);
    // Approved or agreed work moves to In progress; declined work becomes Risk accepted. Anything already in progress stays as it is.
    let done = [], problem = ''; try { done = host.setStatuses(c.env.ID, c.instance, set); } catch (err) { problem = String(err.message || err); }
    if (done.length) { r.set = done; write(c, x); }   // so Reopen can put them back
    return { id: r.id, updated: done.length, problem };
  });
  // Only the latest review can be reopened, and only when there's no newer draft. The statuses Finish set go back to open,
  // except any someone has changed since.
  handle('qbr:reopen', (_e, p) => {
    const c = ctx(p), x = read(c), r = x.issued[0];
    if (!r || r.id !== (p && p.id)) throw new Error('Only the latest review can be reopened.');
    if (x.draft) throw new Error('A newer review is in progress. Finish or discard it first.');
    x.draft = find(c, r.id).draft; x.issued = x.issued.slice(1); write(c, x);
    for (const f of [c.full(r.id), `${c.full(r.id)}.bak`]) c.store.remove(f);
    let undone = 0; try { undone = host.unsetStatuses(c.env.ID, c.instance, r.set || []); } catch {}
    return { ok: true, undone };
  });
  const find = (c, id) => { const r = c.store.read(c.full(id), {}); if (!r.id) throw new Error('That review isn’t on this computer.'); return r; };
  handle('qbr:open', (_e, p) => { const { draft, ...r } = find(ctx(p), p && p.id); return r; });

  handle('qbr:setup', (_e, p) => { const s = E.cleanSetup(p && p.setup); host.writeStore(SETUP_FILE, s); return s; });

  // The slides to save: a finished review's locked copy, or the draft worked out again here, once nothing serious is left out.
  async function doc(c, p) {
    if (p && p.id) { const r = find(c, p.id); return { slides: r.slides, vars: r.vars, talk: r.talk || [], period: r.period }; }
    const x = read(c); if (!x.draft) throw new Error('There’s no draft to save.');
    const F = await facts(c, x.issued); if (!F) throw new Error('This client’s data isn’t on this computer any more. Refresh it first.');
    const V = compose(c, F, x.draft);
    if (Q.open(V).length) throw new Error('Add back each serious item you left out, or record why, first.');
    return { slides: Q.slides(V), vars: Q.vars(V), talk: Q.talk(V).map(t => ({ ...t, p: t.p.map(q => ({ ...q, t: V.fill(q.t) })) })), period: V.period };
  }
  handle('qbr:pdf', async (e, p) => {
    const c = ctx(p), d = await doc(c, p), pdf = await PDF.print(host.BrowserWindow, { slides: d.slides, vars: d.vars, title: `${c.env.Name} ${d.period} review` });
    return host.save(e, pdf, `${c.env.Name}-QBR-${d.period}`, 'pdf', 'PDF');
  });
  // Talking points go in only when asked for, and the file name says so.
  handle('qbr:pptx', async (e, p) => {
    const c = ctx(p), d = await doc(c, p), notes = !!(p && p.notes === true), decks = await PPTX.measure(host.BrowserWindow, d);
    const file = PPTX.build(decks, { vars: d.vars, slides: d.slides, title: `${c.env.Name} ${d.period} review`, author: brand(c).name, notes: notes ? PPTX.noteLines(d.talk) : null });
    return host.save(e, file, `${c.env.Name}-QBR-${d.period}${notes ? '-presenter-copy' : ''}`, 'pptx', 'PowerPoint presentation');
  });
  handle('qbr:fullscreen', (e, p) => { const w = host.BrowserWindow.fromWebContents(e.sender); if (w) w.setFullScreen(!!(p && p.on)); return true; });
}
module.exports = { register, SETUP_FILE };
