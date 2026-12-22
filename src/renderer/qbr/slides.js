// QBR builder: the one place that turns a client's facts and the MSP's edits into the review. Pure (no DOM, clock or I/O).
// The page (live preview, Present) and the main process (PDF, the locked copy) both run this file, so every output shows
// the same figures.
//
//   compose(input) → V        facts (from Liongard, src/main/qbr/engine.js) + draft (what the MSP typed or chose) + setup
//                             (MSP-wide look, planning rules, services) → the review: findings, actions, sections
//   slides(V) → [{ key, sid, title, h }]     the client's slides, as HTML with every value escaped
//   left(V) / open(V)         High items left out of the review; those with no reason recorded yet
//   recap(V), team(V)         the client's recap text; what happens next, for the MSP only
//
// The draft never copies generated text: it holds edits by key, so a refresh updates everything the MSP hasn't touched.
(function (root, make) { const m = make(); if (typeof module === 'object' && module.exports) module.exports = m; else root.Qbr = m; })(typeof self !== 'undefined' ? self : this, function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAY = 864e5;
  const pl = (n, one, many) => `${n} ${n === 1 ? one : many || `${one}s`}`;
  const iso = d => new Date(d).toISOString().slice(0, 10);
  const fmt = (d, o) => { const x = d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`) : null; return !x || isNaN(x) ? '' : x.toLocaleDateString('en-GB', { timeZone: 'UTC', ...o }); };
  const day = d => fmt(d, { day: 'numeric', month: 'short' }) || 'To agree';
  const long = d => fmt(d, { day: 'numeric', month: 'long', year: 'numeric' });
  // No currency set in Settings: a plain number, never a guessed symbol (the app's rule for prices).
  function money(v, cur) {
    const n = Number(v) || 0, frac = Number.isInteger(n) ? 0 : 2;
    if (/^[A-Z]{3}$/.test(cur || '')) { try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: cur, minimumFractionDigits: frac, maximumFractionDigits: frac }).format(n); } catch {} }
    return n.toLocaleString('en-GB', { minimumFractionDigits: frac, maximumFractionDigits: frac });
  }
  const num = v => (v === '' || v == null || !Number.isFinite(+v) ? null : Math.max(0, +v));

  // ---------- Equipment: age from the purchase date, else estimated from the warranty, else unknown ----------
  const TYPES = ['Laptops', 'Desktops', 'Servers', 'Firewalls', 'Switches', 'Access points'];
  const RULES = { Laptops: { y: 5, w: 3, c: null }, Desktops: { y: 5, w: 3, c: null }, Servers: { y: 6, w: 5, c: null }, Firewalls: { y: 6, w: 5, c: null }, Switches: { y: 7, w: 5, c: null }, 'Access points': { y: 6, w: 5, c: null } };
  const ONE = { Laptops: 'laptop', Desktops: 'desktop', Servers: 'server', Firewalls: 'firewall', Switches: 'switch', 'Access points': 'access point' };
  function equipment(equip, rules, today) {
    const t = Date.parse(today), yr = 365.25 * DAY;
    return TYPES.map(k => {
      const r = { ...RULES[k], ...((rules || {})[k] || {}) }, list = (equip || {})[k] || [];
      let est = 0, unknown = 0, due = 0, eol = 0;
      for (const d of list) {
        const from = d.p ? Date.parse(d.p) : d.w ? Date.parse(d.w) - r.w * yr : null;
        if (!d.p && d.w) est++;
        if (from == null) unknown++;
        const old = from != null && (t - from) / yr >= r.y, ending = !!d.e && Date.parse(d.e) <= t + 365 * DAY;   // vendor support ending overrides age
        if (ending) eol++;
        if (old || ending) due++;
      }
      return { k, n: list.length, est, unknown, due, eol, rule: r };
    });
  }

  // ---------- Compose ----------
  // Blank wording falls back to the suggested wording, so a finding can't be emptied. Rewording is remembered beside the original.
  const words = (o, e) => { const t = String(e.t ?? '').trim() ? e.t : o.t, b = String(e.b ?? '').trim() ? e.b : o.b; return { t, b, was: o.t, edited: (t !== o.t || b !== o.b) && !o.own }; };
  // A reason has to say something: at least two different words.
  const reason = t => { const w = String(t || '').match(/[\p{L}\p{N}]{2,}/gu) || []; return new Set(w.map(x => x.toLowerCase())).size >= 2 && w.join('').length >= 8; };
  const US = 'msp', THEM = 'client', BOTH = 'both';
  const SEVS = ['High', 'Medium', 'Low'];
  // ---------- Scorecard areas ----------
  // The state comes from everything the data found, shown or hidden, so hiding a finding never turns an area green. The line
  // beside it uses only findings the client sees.
  const AREAS = [['people', 'Sign-in and accounts', 'mfa', 'privmfa privmfa-part mfa mfa-part leavers stale bypass netmfa dark chg'], ['device', 'Computers and servers', 'edr', 'threats edr edr-basic avoff unmanaged unmanaged-check patch encrypt hostfw eos-srv eos-ws eos-ver eos-soon leaverdevices'], ['email', 'Email and domains', 'dom', 'spoof reglock fwd'], ['backup', 'Backup', 'bak', 'nobackup bkfail bkstale bkwarn'], ['net', 'Network', '', 'net netha'], ['renew', 'Equipment and renewals', 'war', 'equip expired renewsoon lic']].map(([k, t, m, ids]) => ({ k, t, m, ids: ids.split(' ') }));
  const STATE = { act: 'Act now', work: 'Improve', clear: 'Nothing raised', blind: 'Not checked' };
  function areasOf(V) {
    const W = V.facts.wide || { areas: {} }, P = (V.facts.prev || {}).areas || {}, bak = (((W.services || {}).list || []).find(j => j.k === 'backup') || { l: [] }).l;
    return AREAS.map(a => {
      const its = V.items.filter(i => !(i.now && V.cleared(i.id)) && i.g === 'risk' && !i.internal && !i.own && a.ids.includes(i.id.replace(/^closed:/, ''))), see = its.filter(i => i.on), m = (V.facts.metrics || []).find(x => x.k === a.m && x.of), short = a.k === 'backup' && m && m.v < m.of;
      const s = its.some(i => i.sev === 'High') ? 'act' : its.length || short ? 'work' : W.areas[a.k] ? 'clear' : 'blind', was = P[a.k], R = { act: 0, work: 1, clear: 2 };
      const line = see.length ? V.fill(see[0].t) + (see.length > 1 ? `, and ${see.length - 1} more` : '') : its.length ? 'Improvements our team is tracking' : short ? `${m.v} of ${m.of} ${m.label}` : s === 'clear' ? 'Nothing to raise from what we check' : a.k === 'backup' ? (bak.length ? `${bak.slice(0, 2).join(' and ')} in place, but we can’t see what it covers` : 'We can’t see a backup product, so please confirm yours') : 'We don’t hold data on this yet';
      return { k: a.k, t: a.t, s, line, n: its.length, was, move: was in R && s in R ? (R[s] > R[was] ? 'Better' : R[s] < R[was] ? 'Worse' : 'Same') : '' };
    });
  }
  // What a finding could mean for the business, by kind. Shown beside it on the risks slide.
  const MEANS = Object.entries({ 'Could let someone in': 'threats privmfa privmfa-part mfa mfa-part dark edr edr-basic avoff unmanaged unmanaged-check patch hostfw leavers stale bypass netmfa eos-srv eos-ws eos-ver eos-soon chg', 'Could expose information': 'fwd encrypt leaverdevices', 'Could stop work': 'nobackup bkfail bkstale bkwarn netha net equip expired', 'Could harm your name': 'spoof reglock', 'Could cost money': 'renewsoon lic' }).reduce((o, [t, ids]) => { for (const i of ids.split(' ')) o[i] = t; return o; }, {});

  // When equipment reaches its planning age or loses vendor support: now, then each of the next three years.
  function outlook(equip, rules, today) {
    const t = Date.parse(today), yr = 365.25 * DAY, B = [0, 1, 2, 3].map(() => ({ n: 0, c: 0, open: 0, by: {} })); let unknown = 0, later = 0, total = 0;
    for (const k of TYPES) { const r = { ...RULES[k], ...((rules || {})[k] || {}) };
      for (const d of (equip || {})[k] || []) { total++;
        const from = d.p ? Date.parse(d.p) : d.w ? Date.parse(d.w) - r.w * yr : null, ends = [from == null ? null : from + r.y * yr, d.e ? Date.parse(d.e) : null].filter(x => x != null);
        if (!ends.length) { unknown++; continue; }
        const y = (Math.min(...ends) - t) / yr, i = y <= 0 ? 0 : Math.ceil(y); if (i > 3) { later++; continue; }
        const b = B[i]; b.n++; b.by[k] = (b.by[k] || 0) + 1; if (r.c == null) b.open++; else b.c += r.c; } }
    return { B, unknown, later, total };
  }

  // Urgent findings get an outcome before the meeting, in words the client will see.
  const DEALT = ['Cleared', 'Contained', 'Being worked on'];
  // A plain first draft of the summary, from the facts. It only says what the data shows. skip: findings cleared since.
  function summary(F, skip = new Set()) {
    const hv = n => (n === 1 ? 'has' : 'have'), risks = F.items.filter(i => i.g === 'risk' && i.on && !i.internal && !skip.has(i.id)), high = risks.filter(i => i.sev === 'High'), ups = F.items.filter(i => i.id.startsWith('up:') || (i.id.startsWith('won:') && !i.cf));
    const m = k => F.metrics.find(x => x.k === k && x.of), a = m('mfa'), e = m('edr'), low = t => t.charAt(0).toLowerCase() + t.slice(1);
    const facts = [a && `${a.v} of ${a.of} accounts have a second sign-in step in every system we check${a.some ? ` (${a.some} have it in at least one)` : ''}`, e && `${e.v} of ${e.of} managed devices have our standard threat protection${e.more ? ` (${e.more})` : ''}`].filter(Boolean);
    return [
      F.prev ? (ups.length ? `Since our last review, ${pl(ups.length, 'area')} ${hv(ups.length)} improved.` : 'This review compares today with our last one.') : `This review sets the starting point for {{client}}’s technology.`,
      facts.length ? `As at ${long(F.pulledOn) || 'the last check'}, ${facts.join(' and ')}.` : '',
      (F.wide || {}).well && F.wide.well.length ? `On the plus side, ${low(F.wide.well[0])}.` : '',
      high.length ? `${high.length === 1 ? 'One issue needs' : `${high.length} issues need`} attention soon, starting with this: ${low(high[0].t)}.` : risks.length ? 'Nothing urgent stands out, but there are improvements to plan.' : '',
    ].filter(Boolean).join(' ');
  }

  function compose({ facts, draft, setup, brand, currency, today }) {
    const F = facts || {}, D = draft || {}, set = setup || {}, B = brand || {};
    const ed = D.edits || {}, own = D.own || {};
    const client = F.client || 'This client', msp = B.name || 'Your MSP';
    const V = { client, msp, brand: B, currency: currency || '', facts: F, setup: set, today, prices: D.prices !== false, period: D.period || '', date: D.date || '', who: D.who || '', out: D.out || {}, done: null };
    V.fill = x => String(x ?? '').replaceAll('{{client}}', client).replaceAll('{{company}}', msp);
    V.money = v => money(v, V.currency);
    V.ownerName = o => (o === US ? msp : o === THEM ? client : 'Shared');
    V.equip = equipment(F.equip, set.rules, today);
    const dueAll = V.equip.filter(e => e.due), dueN = dueAll.reduce((n, e) => n + e.due, 0);

    const items = [...(F.items || [])];
    if (dueN) {
      const est = V.equip.reduce((n, e) => n + e.est, 0), unk = V.equip.reduce((n, e) => n + e.unknown, 0);
      const sev = dueAll.some(e => e.eol && e.k === 'Firewalls') ? 'High' : 'Medium';
      items.push({ id: 'equip', g: 'risk', sev, on: sev === 'High' || items.filter(i => i.g === 'risk' && i.on !== false && !i.internal).length < FOCUS,
        t: `${pl(dueN, 'device')} should be replaced or planned for`, b: 'Older equipment fails more often, runs slower and may stop getting security fixes.',
        src: 'Lifecycle & renewals', page: 'lifecycle',
        ev: `${dueAll.map(e => `${e.k}: ${e.due} of ${e.n}${e.eol ? ` (${e.eol} losing vendor support)` : ''}`).join('; ')}. ${est ? `${pl(est, 'age')} estimated from the warranty date. ` : ''}${unk ? `${pl(unk, 'device')} with no date, so not counted. ` : ''}Planning ages are set under For every client.` });
    }
    // An outcome holds only for the findings it was recorded against. Different ones, or newer data that still finds something
    // marked cleared, ask again: otherwise a refresh would tell the client that new, unchecked threats were dealt with.
    V.deal = Object.fromEntries(Object.entries(D.urgent || {}).map(([id, u]) => { const i = items.find(x => x.id === id), other = !i || (u.sig || '') !== (i.sig || ''), newer = u.s === 'Cleared' && String(F.pulledOn || '') > String(u.on || ''); return [id, u.s && (other || newer) ? { ...u, s: '', was: u.s } : u]; }));
    V.cleared = id => (V.deal[id] || {}).s === 'Cleared' && reason((V.deal[id] || {}).note);
    V.items = [...items, ...(own.items || []).map(i => ({ ...i, own: true, ...(i.g === 'win' ? { cf: true } : {}), src: 'You', ev: 'Added by you, not from Liongard data.' }))]
      .map(i => { const e = (ed.items || {})[i.id] || {}; return { on: true, ...i, ...e, ...words(i, e) }; })
      .sort((a, b) => SEVS.indexOf(a.sev) - SEVS.indexOf(b.sev));

    const meet = D.date || today, plus = n => iso(Date.parse(meet) + n * DAY);
    const gen = (F.acts || []).map(a => ({ o: US, c: null, ask: false, ...a, d: a.now ? iso(Date.parse(today) + 2 * DAY) : plus(a.days || 30), by: a.ask ? D.date || '' : '' }));
    for (const e of dueAll) gen.push({ id: `eq:${e.k}`, eq: e.k, qty: e.due, on: false, r: e.eol ? 'High' : 'Medium', t: `Replace ${pl(e.due, ONE[e.k], e.k.toLowerCase())}`, src: 'Lifecycle & renewals', page: 'lifecycle', o: BOTH, d: plus(75), by: D.date || '', wait: 'It carries on ageing, with a higher chance of failing.', ask: true, c: e.rule.c == null ? null : e.rule.c * e.due, soft: true });
    V.acts = [...gen, ...(own.acts || []).map(a => ({ o: BOTH, c: null, r: 'Medium', src: 'You', own: true, ask: true, by: D.date || '', on: true, d: '', ...a }))]
      .map(a => { const e = (ed.acts || {})[a.id] || {}; return { ...a, ...e, ...words(a, e) }; });
    V.plan = V.acts.filter(a => a.on && !(a.now && V.cleared(a.id))).map((a, i) => ({ a, i })).sort((x, y) => (x.a.d || '9').localeCompare(y.a.d || '9') || x.i - y.i).map(x => x.a);   // soonest first
    V.asks = V.plan.filter(a => a.ask);
    // A decision made before the price changed no longer answers the question: the name and note stay, the choice is asked again.
    V.out = Object.fromEntries(Object.entries(V.out).map(([id, o]) => { const a = V.asks.find(x => x.id === id); return [id, a && o.s === 'Quote first' && num(a.c) != null ? { ...o, s: '', again: true } : o]; }));
    V.last = (F.last || []).map(l => ({ ...l, auto: l.s, s: (D.last || {})[l.id] || l.s, why: (D.lastWhy || {})[l.id] }));
    V.sumEdited = D.sum != null && D.sum !== '';
    V.sum = D.sum != null && D.sum !== '' ? D.sum : V.fill(F.metrics ? summary({ ...F, items }, new Set(items.filter(i => i.now && V.cleared(i.id)).map(i => i.id))) : '');
    const svc = D.svc || {};
    V.services = (set.services || []).map(s => { const x = svc[s.id] || {}; return { ...s, on: !!x.on, q: num(x.q) ?? (s.u === 'device' ? F.counts?.devices || 0 : s.u === 'person' ? F.counts?.people || 0 : 1) }; });
    V.secs = D.secs || defaultSecs();
    V.notes = D.notes || {}; V.ctx = D.ctx || {}; V.heard = String(D.heard || '').trim(); V.priv = String(D.priv || '').trim(); V.next = D.next || ''; V.renew = D.renew || '';
    V.urgent = V.items.filter(i => i.g === 'risk' && i.now && !i.shut && !i.internal);
    V.goals = String((((V.secs.find(x => x.t === 'goal' && x.on) || {}).v) || {}).rows || '').trim();
    V.areas = areasOf(V); V.outlook = outlook(F.equip, set.rules, today);
    V.why = D.why || {}; V.agreed = String(D.agreed || '');
    V.ageDays = F.pulledOn ? Math.max(0, Math.round((Date.parse(today) - Date.parse(String(F.pulledOn).slice(0, 10))) / DAY)) : null;
    V.has = t => V.secs.some(x => x.t === t && x.on);
    return V;
  }
  // Cleared items go last: they're worth telling the client, but they no longer need attention.
  const shown = (V, g) => [0, 1].flatMap(z => seen(V, g).filter(i => !!(i.now && V.cleared(i.id)) === !!z));
  const seen = (V, g) => V.items.filter(i => i.g === g && i.on && !i.internal && (!i.cf || i.ok) && String(i.t || '').trim());
  // A blank cost on something the client must approve reads "To be quoted". A blank on our own work reads "To confirm", so it
  // never looks free; only a typed 0 says "Included".
  const costText = (V, a) => { const c = num(a.c); return c == null ? (a.ask ? 'To be quoted' : 'To confirm') : c > 0 ? V.money(c) : 'Included'; };
  const sum = list => list.reduce((n, a) => n + (num(a.c) || 0), 0);
  const toQuote = list => list.filter(a => a.ask && num(a.c) == null).length;
  const monthly = s => (num(s.c) == null ? null : Math.max(num(s.q) || 0, num(s.m) || 0) * num(s.c));

  // ---------- High items left out ----------
  // Besides single items: a whole section switched off or removed while it holds something that matters, and old data.
  // Each needs adding back, or a reason, before the review can be presented, exported or finished.
  const OLD = 14;   // days
  function gaps(V) {
    const out = [], add = (id, t, w, fix) => out.push({ kind: 'why', x: { id, why: V.why[id] }, t, w, fix }), name = t => `“${LIB[t].n}”`;
    const hi = shown(V, 'risk').filter(i => i.must || i.sev === 'High').length, plan = V.plan.filter(a => a.must || a.r === 'High').length;
    if (!V.has('risk') && hi) add('risk', `${name('risk')} isn’t in the review`, `It holds ${pl(hi, 'serious risk')} the client wouldn’t see`, 'Add it back');
    if (!V.has('plan') && plan) add('plan', `${name('plan')} isn’t in the review`, `It holds ${pl(plan, 'important action')} the client wouldn’t see`, 'Add it back');
    if (!V.has('dec') && V.asks.length) add('dec', `${name('dec')} isn’t in the review`, `${pl(V.asks.length, 'action needs', 'actions need')} the client’s approval`, 'Add it back');
    if ((V.facts.missing || []).length) add('unread', `Couldn’t read: ${V.facts.missing.join(', ')}`, 'Problems there are missing from this review', 'Refresh all');
    if (V.ageDays == null || V.ageDays > OLD) add('age', V.ageDays == null ? 'The age of this data is unknown' : `This data is ${V.ageDays} days old`, 'Things may have changed since', 'Refresh all');
    return out;
  }
  // A risk and its action left out together need one reason, not two.
  const left = V => { const L = parts(V), both = new Set(L.filter(q => q.kind === 'items').map(q => q.x.id)), acts = new Set(L.filter(q => q.kind === 'acts').map(q => q.x.id)); return L.filter(q => !(q.kind === 'acts' && both.has(q.x.id))).map(q => (q.kind === 'items' && acts.has(q.x.id) ? { ...q, w: 'is hidden from the client and not in the plan', both: true } : q)); };
  const parts = V => [
    ...V.acts.filter(a => (a.must || a.r === 'High') && !a.on && !a.soft && !a.own).map(x => ({ kind: 'acts', x, t: x.t, w: 'is not in the plan' })),
    ...V.items.filter(i => i.g === 'risk' && (i.must || i.sev === 'High') && !i.on && !i.internal && !i.own).map(x => ({ kind: 'items', x, t: x.t, w: x.shut ? `is marked “${x.shut}” on the Action plan, but the data still finds it` : 'is hidden from the client' })),
    // Last time's action called finished while the data still finds the problem.
    ...(V.has('last') ? V.last.filter(l => l.found && ['Done', 'No longer needed'].includes(l.s)).map(l => ({ kind: 'last', x: { id: l.id, why: l.why }, t: l.t, w: `You set this to “${l.s}” for last time’s review, but the data still finds it`, fix: `Use “${l.auto}”` })) : []),
    // Rewording a serious risk or its action: shown beside the original, so it can't be softened by accident.
    ...V.items.filter(i => i.g === 'risk' && (i.must || i.sev === 'High') && i.on && i.edited && !i.internal).map(x => ({ kind: 'rw', of: 'items', x: { id: x.id, why: x.rw }, t: x.t, w: `You changed the wording. Liongard’s data says: “${x.was}”`, fix: 'Use original wording' })),
    ...V.acts.filter(a => (a.must || a.r === 'High') && a.on && a.edited && !a.own).map(x => ({ kind: 'rwa', of: 'acts', x: { id: x.id, why: x.rw }, t: x.t, w: `You changed this action. It was: “${x.was}”`, fix: 'Use original wording' })),
    ...V.urgent.map(i => { const d = V.deal[i.id] || {}; return { kind: 'urgent', x: { id: i.id, why: d.s ? d.note : '' }, t: i.t, s: d.s || '', note: d.note || '', w: d.was ? `You marked this “${d.was}”, but newer data still finds it${d.was === 'Cleared' ? '' : ', or the details have changed'}. Check again, then say where it stands now` : 'This can’t wait for the meeting. Deal with it and tell the client now, so they don’t find out in the review' }; }),
    ...gaps(V),
  ];
  const open = V => left(V).filter(q => !reason(q.x.why));

  // ---------- Slides ----------
  const tb = (head, rows, cls = '') => `<table${cls ? ` class="${cls}"` : ''}><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map((c, i) => `<td>${i ? c : `<b>${c}</b>`}</td>`).join('')}</tr>`).join('')}</table>`;
  // Fill slides by the room each entry needs (a line count estimated from its length), so nothing is cut off.
  function pack(list, weight, max) {
    const out = []; let cur = [], w = 0;
    for (const x of list) { const n = weight(x); if (cur.length && w + n > max) { out.push(cur); cur = []; w = 0; } cur.push(x); w += n; }
    if (cur.length) out.push(cur);
    // A last slide with an entry or two reads as a leftover: share the last two slides' entries out evenly.
    if (out.length > 1 && out[out.length - 1].length < 3) { const a = out[out.length - 2], z = out[out.length - 1], left = () => z.reduce((n, x) => n + weight(x), 0); while (a.length - z.length >= 2 && left() + weight(a[a.length - 1]) <= max) z.unshift(a.pop()); }
    return out;
  }
  const rows = (s, per) => Math.max(1, Math.ceil(String(s || '').length / per));
  const lines = x => String(x || '').split('\n').map(l => l.trim()).filter(Boolean);
  const conf = (V, x) => (String(x || '').trim() ? esc(V.fill(x)) : 'To confirm');
  // Once cleared, only what it was and what was done: "needs to be looked at" would contradict it.
  const findings = V => i => (i.now && V.cleared(i.id) ? `<li><b><i class="sev done">Cleared: </i>${esc(V.fill(i.short || i.t))}</b><span>${esc(V.fill(V.deal[i.id].note.trim().replace(/\.$/, '')))}.</span></li>` : finding(V)(i));
  const finding = V => i => `<li><b>${i.g === 'risk' ? (i.now && V.cleared(i.id) ? '<i class="sev done">Cleared: </i>' : `<i class="sev">${esc(i.sev)}: </i>`) : ''}${esc(V.fill(i.t))}</b><span>${i.g === 'risk' && MEANS[i.id] ? `<u>${MEANS[i.id]}.</u> ` : ''}${esc(V.fill(i.b))}${i.g === 'risk' ? nextStep(V, i) : ''}</span></li>`;
  // The plan's own words about this finding, so every risk on the slide says what happens next. Nothing is promised that isn't in the plan.
  const nextStep = (V, i) => { const u = i.now && V.deal[i.id]; if (u && u.s && reason(u.note)) return ` <em>${u.s === 'Cleared' ? '' : `${esc(u.s)}: `}${esc(V.fill(u.note.trim().replace(/\.$/, '')))}.</em>`; const a = V.plan.find(x => x.id === i.id); return !a || !V.has('plan') ? '' : a.ask && V.has('dec') ? ' <em>For you to decide.</em>' : a.d ? ` <em>In the plan, by ${day(a.d)}.</em>` : ' <em>In the plan.</em>'; };
  const topOf = x => +(/\d+/.exec((x.v || {}).top || '') || [Infinity])[0];
  const list = (V, g) => pages(V, g, shown(V, g));
  const pages = (V, g, L) => pack(L, i => rows(i.t, 58) * 1.25 + rows(i.b + (g === 'risk' ? ' '.repeat(50) : ''), 92) + 0.8, g === 'risk' ? 16.3 : 15).map(q => `<ul${g === 'risk' ? ' class="rk"' : ''}>${q.map(findings(V)).join('')}</ul>`);
  const pct = m => (m.of ? Math.round((m.v / m.of) * 100) : 0);
  const any = v => Object.values(v || {}).some(x => String(x ?? '').trim());

  // Which findings sit behind each common security question, so the slide can say whether a gap is in the plan.
  const ASKS = { mfa: ['mfa', 'mfa-part', 'privmfa', 'privmfa-part'], adm: ['privmfa', 'privmfa-part'], edr: ['edr', 'edr-basic', 'avoff', 'unmanaged', 'unmanaged-check'], bak: ['nobackup', 'bkfail', 'bkstale', 'bkwarn'], upd: ['patch'], os: ['eos-ws', 'eos-srv', 'eos-ver'], enc: ['encrypt'], lea: ['leavers'], dom: ['spoof'] };
  const LAYOUTS = ['Text', 'Bullet points', 'Table', 'Big numbers', 'Two columns'];
  // Questions about the business, not the technology. Data only adds context; every one can be edited.
  const questions = V => { const ai = (V.facts.wide || {}).ai; return [V.goals ? 'Have your goals changed since we last spoke?' : 'What are your main goals for the next 12 months?', 'What brings in most of your income, and what could stop it?', 'Are you expecting changes in staff, offices or suppliers?', 'Has a customer, insurer or regulator asked how you protect their information?', ai ? `${ai.n} ${ai.n === 1 ? 'person has' : 'people have'} a ${ai.t || 'company AI'} account. Would a simple policy on AI use help?` : 'Are your staff using AI tools, and would a simple policy help?']; };

  // Sections. n: default title, d: what it's for, f: [key, label, kind, default, example], need: why it isn't shown yet,
  // many: can be added more than once, r(V, section) → slide bodies.
  // A client with few systems connected would see a list of gaps that are really ours to fill in, so they start hidden.
  const showGaps = V => (((V.facts.wide || {}).services || {}).list || []).filter(j => !j.l.length).length < 3;
  const SHORT = V => V.items.filter(i => ['eos-ws', 'eos-srv'].includes(i.id.replace(/^closed:/, ''))).reduce((n, i) => n + (i.n || 0), 0);
  const LIB = {
    sum: { n: 'Where you stand', d: 'Summary and key figures', f: [['fig', 'Key figures (up to four)', 'figs', null]],
      r: (V, x) => { const all = figures(V), pick = x.v.fig || firstFigs(V); return [`<p class="sum${V.fill(V.sum).length > 290 ? ' sm' : ''}">${esc(V.fill(V.sum))}</p><div class="k">${all.filter(f => pick.includes(f.k)).slice(0, 4).map(f => `<div><b>${esc(f.text)}</b>${esc(f.label)}</div>`).join('')}</div>`]; } },
    work: { n: 'What we did for you this quarter', d: 'The value of your service: requests, response and projects', need: 'Not shown until you fill it in. It’s what the client is paying for', f: [['req', 'Requests we dealt with', 'text', '', '148'], ['fast', 'Answered within our agreed time', 'text', '', '97%'], ['sat', 'Satisfaction', 'text', '', '4.8 out of 5'], ['proj', 'Finished for you. One per line', 'area', '', 'Moved the Dublin office to the new firewall'], ['prev', 'Problems we prevented. One per line', 'area', '', 'Blocked a fake invoice email sent to accounts']],
      r: (V, x) => { const v = x.v, K = [['req', 'requests dealt with'], ['fast', 'answered within our agreed time'], ['sat', 'satisfaction']].filter(([k]) => String(v[k] || '').trim()), A = lines(v.proj), B = lines(v.prev); if (!K.length && !A.length && !B.length) return [];
        const col = (h, l) => (l.length ? `<div><h5>${h}</h5><ul class="dot">${l.map(t => `<li>${esc(V.fill(t.replace(/^[-•*]\s+/, '')))}</li>`).join('')}</ul></div>` : ''), top = K.length ? `<div class="k n${K.length}">${K.map(([k, l]) => `<div><b>${esc(v[k])}</b>${l}</div>`).join('')}</div>` : '';
        const n = K.length ? 5 : 8, out = []; for (let i = 0; i === 0 || i < Math.max(A.length, B.length); i += n) { const a = A.slice(i, i + n), b = B.slice(i, i + n); out.push((i ? '' : top) + (a.length || b.length ? `<div class="two wk">${col('Finished for you', a)}${col('Problems we prevented', b)}</div>` : '')); } return out; } },
    scope: { n: 'Your technology at a glance', d: 'What’s in use, with the detail behind each number', need: 'No counts to show yet', f: [['hide', 'Leave these out of the slide', 'hide', null], ['more', 'Add your own. One per line: number | what | detail', 'area', '', '2 | Offices | Dublin and Cork']],
      r: (V, x) => { const hide = new Set(x.v.hide || []), L = [...((V.facts.wide || {}).glance || []).filter(g => !hide.has(g.t)).map(g => [g.v, g.t, g.d]), ...lines(x.v.more).map(l => l.split('|').concat('', '').slice(0, 3).map(c => V.fill(c.trim())))];
        return pack(L, q => 1 + (Math.max(rows(q[1], 26), rows(q[2], 74)) - 1) * 0.65, 9.1).map(p => `<table class="glance"><tr><th colspan="2">What’s in use</th><th>Detail</th></tr>${p.map(q => `<tr><td><b>${esc(q[0])}</b></td><td><b>${esc(q[1])}</b></td><td>${esc(q[2])}</td></tr>`).join('')}</table>`); } },
    serv: { n: 'The services you have in place', d: 'Every service we can see, by the job it does', need: 'No services seen yet. Add your own below', f: [['gaps', 'Show jobs where we can’t see a service', 'bool', null], ['hide', 'Leave these out of the slide', 'hide', null], ['more', 'Add services we can’t see. One per line: job | service', 'area', '', 'Phones | Hosted phone system, 24 handsets']],
      r: (V, x) => { const hide = new Set(x.v.hide || []), S = ((V.facts.wide || {}).services || {}).list || [], J = S.map(q => ({ t: q.t, l: q.l.filter(n => !hide.has(n)), none: !q.l.length })).filter(q => q.l.length || (q.none && (x.v.gaps ?? showGaps(V))));
        for (const l of lines(x.v.more)) { const [t, ...n] = l.split('|').map(c => c.trim()), name = n.join(', '); if (!t || !name) continue; const at = J.find(q => q.t.toLowerCase() === t.toLowerCase()); if (at) { at.l.push(name); at.none = false; } else J.push({ t, l: [name] }); }
        if (!J.some(q => q.l.length)) return [];
        const say = q => (q.none ? null : q.l.length > 9 ? `${q.l.slice(0, 8).join(', ')} and ${q.l.length - 8} more` : q.l.join(', '));
        return pack(J, q => 1 + (Math.max(rows(q.t, 34), rows(say(q), 60)) - 1) * 0.63, 8.4).map(q => tb(['What it’s for', 'What’s in place'], q.map(j => [esc(V.fill(j.t)), j.none ? '<i class="st blind">None that we can see. Please confirm</i>' : esc(V.fill(say(j)))]), 'serv')); } },
    well: { n: 'What’s running well, and what isn’t', d: 'Both sides of the picture, side by side', need: 'Nothing to compare yet', r: V => { const W = V.facts.wide || {}, up = [...shown(V, 'win').map(i => V.fill(i.t)), ...(W.well || [])], mid = W.mid || [], R = shown(V, 'risk').filter(i => !(i.now && V.cleared(i.id))), cut = (l, max) => { const o = []; let w = 0; for (const t of l) { w += rows(t, 43) + 0.55; if (o.length && w > max) break; o.push(t); } return o; };
      if (!up.length && !mid.length && !R.length) return []; const ul = (c, l) => `<ul class="${c}">${l.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`, more = (all, l) => (all > l.length ? `<p class="fine">And ${all - l.length} more</p>` : '');
      const a = cut(up, mid.length ? 7 : 12.6), m = cut(mid, 12.2 - a.reduce((n, t) => n + rows(t, 43) + 0.55, 0) - (a.length ? 2.4 : 0)), b = cut(R.map(i => V.fill(i.t)), 12.6);
      const left = `${a.length || !m.length ? `<h5>Running well</h5>${a.length ? ul('ok', a) + more(up.length, a) : '<p>Nothing is complete enough to list here yet.</p>'}` : ''}${m.length ? `<h5 class="mid">Mostly there</h5>${ul('mid', m) + more(mid.length, m)}` : ''}`;
      return [`<div class="two wl"><div class="ok">${left}</div><div class="no"><h5>Needs work</h5>${b.length ? ul('no', b) + more(R.length, b) : '<p>Nothing to raise from what we check.</p>'}</div></div>`]; } },
    patch: { n: 'Patching and updates', d: 'Which devices are up to date, and what’s failing', need: 'Liongard has no current update data for this client. Type figures from your RMM to show it', f: [['rows', 'Add figures from your RMM. One per line: what | result | source', 'area', '', 'Devices patched within 14 days | 94% | RMM report, 1 December']],
      r: (V, x) => { const P = (V.facts.wide || {}).patch || { kinds: [], tools: [] }, mine = lines(x.v.rows).map(l => l.split('|').concat('', '').slice(0, 3).map(c => esc(V.fill(c.trim())))), K = P.known ? P.kinds : []; if (!K.length && !P.tools.length && !mine.length) return [];
        const seg = (n, all, c) => (n ? `<i class="${c}" style="width:${((n / all) * 100).toFixed(2)}%"></i>` : ''), w = (n, t) => (n ? [`${n} ${t}`] : []);
        const bars = K.length ? `<div class="pbar">${K.map(k => `<b>${k.t}</b><div>${seg(k.ok, k.all, 'g')}${seg(k.wait, k.all, 'w')}${seg(k.dark, k.all, 'd')}</div><span>${[...w(k.ok, 'with no updates waiting'), ...w(k.wait, 'with updates waiting'), ...w(k.dark, 'not known')].join(', ')}</span>`).join('')}</div>` : '';
        const T = [...mine, ...P.tools.map(t => [esc(t.t), `<i class="st ${t.v ? 'work' : 'clear'}">${t.v}${t.of ? ` of ${t.of}` : ' reported'}</i>`, esc(t.src)])], note = K.length ? `<p class="fine">Waiting updates can include optional ones.${K.some(k => k.dark) ? ' “Not known” means nothing we can read reports on that device.' : ''}</p>` : '';
        const tbl = q => tb(['What we check', 'Result', 'From'], q, 'snug ptch'), n = [9, 7, 5][K.length], first = T.slice(0, n); return [bars + (first.length ? tbl(first) : '') + note, ...pack(T.slice(n), () => 1, 9).map(tbl)]; } },
    score: { n: 'Your scorecard', d: 'Each area at a glance, with the trend', need: 'Nothing to score yet', r: V => { const tr = V.areas.some(a => a.move), long = V.areas.filter(a => rows(a.line, tr ? 46 : 60) > 1).length > 2, line = a => (long ? a.line.replace(/, and \d+ more$/, '') : a.line); return [tb(['Area', 'Today', ...(tr ? ['Since last time'] : []), 'What we see'], V.areas.map(a => [esc(a.t), `<i class="st ${a.s}">${STATE[a.s]}</i>`, ...(tr ? [a.move || '–'] : []), esc(line(a))]), `score${tr ? ' tr' : ''}`) + (V.areas.some(a => a.s === 'blind') || (V.facts.blind || []).length ? `<p class="fine">${V.areas.some(a => a.s === 'blind') ? '“Not checked” means we hold too little data, so it isn’t a good or bad result. ' : ''}${(V.facts.blind || []).length ? `No data held on: ${esc(V.facts.blind.join(', '))}.` : ''}</p>` : '')]; } },
    goal: { n: 'Your goals, and how we’re helping', d: 'What the business wants this year', need: 'Not shown until you add a goal', f: [['rows', 'One per line: goal | how technology helps | status', 'area', '', 'Open a second office in spring | Internet, Wi-Fi and 12 new laptops | On track']],
      r: (V, x) => pack(lines(x.v.rows), l => Math.max(rows(l.split('|')[0], 34), rows(l.split('|')[1], 40)) + 0.8, 11).map(q => tb(['Goal', 'How technology helps', 'Status'], q.map(l => l.split('|').concat('', '').slice(0, 3).map(c => esc(V.fill(c.trim())))), 'goal')) },
    good: { n: 'What’s in good shape', d: 'Strengths the data shows today', need: 'No figure is complete enough to call a strength yet', r: V => pack((V.facts.wide || {}).fine || [], i => rows(i.t, 58) * 1.25 + rows(i.b, 92) + 0.8, 15).map(q => `<ul class="ok">${q.map(i => `<li><b>${esc(i.t)}</b><span>${esc(i.b)}</span></li>`).join('')}</ul>`) },
    ins: { n: 'Questions an insurer or customer may ask', d: 'Common security questions, answered from the data', need: 'No data to answer from', f: [['hide', 'Leave these questions out', 'hide', null]], r: (V, x) => { const hide = new Set(x.v.hide || []), B = ((V.facts.wide || {}).basics || []).filter(b => !hide.has(b.q)), L = { yes: ['clear', 'In place'], clear: ['clear', 'No gap found'], no: ['act', 'Not yet'], ask: ['blind', 'To confirm'] };
      const planned = b => b.s === 'no' && V.has('plan') && V.plan.some(a => (ASKS[b.k] || []).includes(a.id)), say = b => b.d + (b.s === 'no' ? (planned(b) ? '. In the plan' : '. We’ll agree a date with you') : '');
      const room = B.reduce((n, b) => n + 1 + (Math.max(rows(b.q, 42), rows(say(b), 54)) - 1) * 0.71, 0) <= 10.6, half = Math.ceil(B.length / 2); return B.some(b => b.s !== 'ask') ? (room ? [B] : [B.slice(0, half), B.slice(half)]).map(B => tb(['Question', 'Today', 'What we see'], B.map(b => [esc(b.q), `<i class="st ${L[b.s][0]}">${L[b.s][1]}</i>`, esc(say(b))]), 'ins') + '<p class="fine">A guide from the data we hold, not advice on a policy. Check every answer with us before signing a form.</p>') : []; } },
    out: { n: 'Equipment: the next three years', d: 'What will need replacing, and when', need: 'No equipment with a purchase or warranty date', r: V => { const O = V.outlook, all = [...O.B.map((b, i) => ({ ...b, t: ['Due now', 'Within 12 months', 'In year 2', 'In year 3'][i] })), ...(O.unknown ? [{ n: O.unknown, t: 'No date held', dark: 1, by: {} }] : [])], max = Math.max(...O.B.map(b => b.n)); if (!max) return []; const $ = V.prices && O.B.some(b => b.c), top = max, old = SHORT(V);
      return [`<div class="cols c${all.length}">${all.map(b => `<div><em>${b.n || '–'}</em><i${b.dark ? ' class="d"' : ''} style="height:${b.n && !b.dark ? Math.max(1.2, (b.n / top) * 13).toFixed(1) : 0.3}cqw"></i><b>${b.t}</b>${$ ? `<strong>${b.dark ? '–' : b.n ? (b.c ? V.money(b.c) + (b.open ? ' plus quotes' : '') : 'To be quoted') : '–'}</strong>` : ''}<span>${b.dark ? 'Not in this picture yet' : Object.entries(b.by).map(([k, n]) => pl(n, ONE[k], k.toLowerCase())).join(', ') || (O.unknown ? 'None that we can date' : 'Nothing due')}</span></div>`).join('')}</div><p class="fine">${[`This covers the ${O.total - O.unknown} of ${pl(O.total, 'equipment record')} with a date`, old ? `${pl(old, 'computer or server', 'computers and servers')} on unsupported software ${old === 1 ? 'is' : 'are'} a separate decision` : '', O.later ? `${O.later} due after year 3` : ''].filter(Boolean).join('. ')}. Planning ages, not failure dates.${$ ? ' Costs are estimates at today’s prices.' : ''}</p>`]; } },
    lics: { n: 'Your licences and subscriptions', d: 'Each one, with how many are paid for and used', need: 'No licence data for this client', f: [['who', 'List who has each licence', 'bool', false], ['ours', 'Include the tools we run for them', 'bool', false], ['hide', 'Leave these out of the slide', 'hide', null], ['more', 'Add any we can’t see. One per line: licence | from | paid for | in use', 'area', '', 'Adobe Creative Cloud | Adobe | 5 | 4']],
      r: (V, x) => { const hide = new Set(x.v.hide || []), P = ((V.facts.wide || {}).paid || []).filter(p => !hide.has(p.p) && (x.v.ours || !p.ours)), gap = P.some(p => p.buy == null), mine = lines(x.v.more).map(l => { const [a, b, c, d] = l.split('|').concat('', '', '').map(t => t.trim()), n = num(c), u = num(d); return [esc(V.fill(a)), esc(b), esc(c) || 'Not known', esc(d) || '–', n != null && u != null && n >= u ? `${n - u}` : '–']; });
        const L = [...P.map(p => [esc(p.p) + (p.renews ? `<small>Renews ${esc(p.renews)}</small>` : '') + (x.v.who && (p.who || []).length ? `<small>Held by ${esc(p.who.slice(0, 6).join(', '))}${p.use > Math.min(6, p.who.length) ? ` and ${p.use - Math.min(6, p.who.length)} more` : ''}</small>` : ''), esc(p.from), p.buy ?? 'Not known', `${p.use}`, p.buy == null ? '–' : p.mixed ? '<b>To check</b>' : p.buy > p.use ? `<b>${p.buy - p.use}</b>` : p.buy < p.use ? '<b>To check</b>' : '0']), ...mine];
        const need = t => { const [a, ...b] = t.split('<small>').map(c => c.replace(/<[^>]+>/g, '')); return 1 + (rows(a, 40) - 1) * 0.65 + b.reduce((n, c) => n + rows(c, 52) * 0.55, 0); }; return pack(L, q => need(q[0]), gap ? 7.8 : 8.6).map((q, i, a) => tb(['Licence', 'From', 'Paid for', 'In use', 'Spare'], q, 'lics') + (gap && i === a.length - 1 ? '<p class="fine">“Not known” means the supplier doesn’t share how many were bought.</p>' : '')); } },
    cost: { n: 'Licences you pay for and don’t use', d: 'What could be cut, and what it would save', need: 'No spare or unused paid licences found', r: V => { const L = (V.facts.wide || {}).seats || [], $ = V.prices && L.some(s => s.cut && s.price != null), v = (s, x) => (!s.cut ? '–' : s.price == null ? 'Not priced' : V.money(s.cut * s.price * x));
      const S = seatSaving(V), pages = pack(L, s => Math.max(rows(s.p, $ ? 31 : 34), rows(seatAdvice(s), $ ? 30 : 48)) * 0.75 + 0.5, $ ? 7.6 : 9.4);
      return pages.map((q, i) => tb(['Licence', 'Paid for', 'In use', 'Spare', 'What we suggest', ...($ ? ['A month', 'A year'] : [])], q.map(s => [esc(s.p), s.buy, s.use, s.spare, esc(seatAdvice(s)), ...($ ? [v(s, 1), `<b>${v(s, 12)}</b>`] : [])]), `cost${$ ? ' pr' : ''}`)
        + (i < pages.length - 1 ? '' : `${$ ? `<p class="tot"><b>${V.money(S.year)} a year</b>saved by these cuts from renewal, ${V.money(S.month)} a month${S.open ? `, plus ${S.open} not priced yet` : ''}.</p>` : '<p class="fine">Cuts take effect at renewal, once the contract allows it.</p>'}`)); } },
    last: { n: 'What changed since last review', d: 'Progress, and what was agreed last time', need: 'Starts with your second review for this client', f: [['bars', 'Show progress against last time', 'bool', true], ['acts', 'Show last time’s actions', 'bool', true]],
      r: (V, x) => { const P = V.facts.prev; if (!P) return []; const b = x.v.bars === false ? [] : (V.facts.metrics || []).filter(m => m.of).map(m => ({ m, o: (P.metrics || []).find(o => o.k === m.k && o.of) })).filter(q => q.o).slice(0, 5), acts = x.v.acts === false ? [] : V.last;
        const bars = b.length ? `<div class="ba">${b.map(({ m, o }) => `<b>${esc(m.title)}</b><div><i class="o" style="width:${pct(o)}%"></i><i style="width:${pct(m)}%"></i></div><em>${o.v} of ${o.of} → <b>${m.v} of ${m.of}</b></em>`).join('')}</div>` : '';
        const table = q => `<table class="tight"><tr><th>What we agreed last time</th><th>Status</th></tr>${q.map(l => `<tr><td>${esc(l.t)}</td><td><b>${esc(l.s)}</b></td></tr>`).join('')}</table>`;
        const first = acts.slice(0, bars ? Math.max(2, 9 - b.length * 1.5 | 0) : 10), rest = acts.slice(first.length);
        return bars || first.length ? [bars + (first.length ? table(first) : ''), ...pack(rest, () => 1, 10).map(table)] : []; } },
    win: { n: 'What went well', d: 'Improvements, from the Review step', need: 'Nothing confirmed yet', r: V => list(V, 'win') },
    risk: { n: 'What needs your attention', d: 'Risks, from the Review step', need: 'No risks to show', f: [['top', 'Show in the main review', 'pick', 'All', ['All', 'Top 3', 'Top 5']]], r: (V, x) => { const n = topOf(x), A = shown(V, 'risk'), p = pages(V, 'risk', A.slice(0, n)); if (A.length > n && p.length) p[p.length - 1] += `<p class="fine">${pl(A.length - n, 'more is', 'more are')} in the appendix.</p>`; return p; }, rest: (V, x) => pages(V, 'risk', shown(V, 'risk').slice(topOf(x))) },
    plan: { n: 'Your next 90 days', d: 'Actions from the Plan step', need: 'No actions in the plan yet', r: V => { const $ = V.prices && V.plan.some(a => a.ask || num(a.c) != null); return pack(V.plan, a => Math.max(rows(a.t, $ ? 64 : 76), rows(V.ownerName(a.o), 16)) * 0.6 + 0.5, 7.7).map(q => tb(['Action', 'Who', 'By', ...($ ? ['Budget'] : [])], q.map(a => [esc(V.fill(a.t)), esc(V.ownerName(a.o)), day(a.d), ...($ ? [costText(V, a)] : [])]), 'plan')); } },
    dec: { n: 'Decisions we need from you', d: 'Actions the client must approve', need: 'Nothing needs the client’s approval', r: V => { const item = a => (a.id !== 'renewsoon' ? '' : a.names && a.names.length && a.names.length <= 6 ? a.names.join(', ') : a.names && a.names.length ? `${a.names.slice(0, 4).join(', ')} and ${a.names.length - 4} more` : '');
      const q = pack(V.asks, a => rows(a.t, 58) * 1.25 + 1.8 + (item(a) ? rows(item(a), 92) : 0) + (a.wait ? 1 : 0), V.prices && sum(V.asks) ? 12 : 16), T = sum(V.asks), n = toQuote(V.asks);
      const when = a => { const o = V.out[a.id] || {}, open = num(a.c) == null && V.prices; if (o.s) return o.s === 'Quote first' && o.who ? `${o.who} agreed in principle, subject to a quote` : `${said(o.s)}${o.who ? ` by ${o.who}` : ''}`; return open ? `Can we quote for this${a.by ? `, by ${day(a.by)}` : ''}? No work starts until you accept the price` : `${a.by ? `Please decide by ${day(a.by)}` : 'To decide at the meeting'}${V.prices ? `. ${num(a.c) > 0 ? `Estimated ${V.money(a.c)}` : 'Included in your service'}` : ''}`; };
      return q.map((p, i) => `<ul>${p.map(a => `<li><b>${esc(V.fill(a.t))}</b>${item(a) ? `<span>${esc(item(a))}</span>` : ''}<span>${esc(when(a))}.${a.wait ? ` <u>If it waits:</u> ${esc(a.wait.charAt(0).toLowerCase() + a.wait.slice(1))}` : ''}</span></li>`).join('')}</ul>${V.prices && T && i === q.length - 1 ? `<p class="tot"><b>${V.money(T)}</b>Estimated total for these decisions${n ? `, plus ${n} to be quoted` : ''}. This is not a quote.</p>` : ''}`); } },
    road: { n: 'Equipment replacement plan', d: 'What’s due, using your planning rules', need: 'No equipment with a purchase or warranty date', r: V => { const R = V.equip.filter(e => e.n); if (!R.some(e => e.n > e.unknown)) return [];
      const P = V.prices, cell = (n, c) => (!n ? '–' : P ? (c == null ? `${n}, to be quoted` : V.money(c)) : n), act = k => V.plan.find(a => a.eq === k);
      const body = R.map(e => { const a = act(e.k), later = a ? 0 : e.due; return { e, a, later, lc: e.rule.c == null ? null : e.rule.c * later }; });
      const tot = f => body.reduce((n, b) => n + f(b), 0), part = (has, c) => { const q = body.filter(has), known = q.filter(b => c(b) != null); return !q.length ? '–' : P ? (known.length ? V.money(known.reduce((n, b) => n + c(b), 0)) + (known.length < q.length ? ' plus quotes' : '') : 'To be quoted') : null; };
      return [tb(['Equipment', 'In use', 'Age unknown', 'Due', 'In this plan', 'Next 12 months'], [...body.map(b => [b.e.k, b.e.n, b.e.unknown || '–', b.e.due || '–', cell(b.a ? b.a.qty : 0, b.a ? num(b.a.c) : null), cell(b.later, b.lc)]),
        ['Total', tot(b => b.e.n), tot(b => b.e.unknown) || '–', tot(b => b.e.due) || '–', part(b => b.a, b => num(b.a.c)) ?? (tot(b => (b.a ? b.a.qty : 0)) || '–'), part(b => b.later, b => b.lc) ?? (tot(b => b.later) || '–')]], 'snug')
        + `<p class="fine">Where no purchase date is recorded, age is estimated from the warranty.${R.some(e => e.eol) ? ` Due includes ${pl(R.reduce((n, e) => n + e.eol, 0), 'device')} losing vendor support.` : ''}</p>`]; } },
    renew: { n: 'Renewals', d: 'What’s overdue, then what’s coming up, by date', need: 'Nothing is overdue or renews in the next 12 months', r: V => { const L = [...(V.facts.overdue || []).map(x => ({ ...x, late: true })), ...(V.facts.renewals || [])], P = pack(L, q => Math.max(rows(q.what, 34), rows(q.asset, 27)) + 0.8, 10.8), S = P.slice(0, 4), rest = L.length - S.reduce((n, q) => n + q.length, 0);
      const part = (q, h, when) => (q.length ? tb([h, 'Where', when], q.map(x => [esc(x.what), esc(x.asset), fmt(x.date, { day: 'numeric', month: 'short', year: 'numeric' })]), 'dates') : '');
      return S.map((q, i) => part(q.filter(x => x.late), 'Past its end date: shall we quote?', 'Ended') + part(q.filter(x => !x.late), 'Coming up', 'Ends') + (rest && i === S.length - 1 ? `<p class="fine">And ${rest} more later in the year.</p>` : '')); } },
    recs: { n: 'Recommended services', d: 'Chosen from your service list', need: 'Tick a service to recommend it', r: V => pack(V.services.filter(s => s.on), s => 2 + rows(`${s.w} ${s.v}`, 92), 12).map(q => `<ul>${q.map(s => { const m = monthly(s); return `<li><b>${esc(s.n)}${V.prices ? (m == null ? ', price to be quoted' : `, ${V.money(m)} a month`) : ''}</b><span>${[s.w, s.v].filter(Boolean).map(t => esc(String(t).replace(/\.$/, ''))).join('. ')}.</span></li>`; }).join('')}</ul>${V.prices ? '<p class="fine">Estimates only. Your proposal confirms the final price.</p>' : ''}`) },
    talk: { n: 'Your plans for the year ahead', d: 'Questions to ask the client', need: 'Add a question', f: [['rows', 'One question per line', 'area', null]], r: (V, x) => pack(lines(x.v.rows == null ? questions(V).join('\n') : x.v.rows), l => rows(V.fill(l), 60) * 1.4 + 1, 15).map(q => `<ol class="ask">${q.map(l => `<li>${esc(V.fill(l))}</li>`).join('')}</ol>`) },
    meas: { n: 'Measures for next time', d: 'How you’ll both judge progress', need: 'Add a measure', f: [['rows', 'One per line: measure | now | target', 'area', null, 'People with sign-in protection | 58 of 62 | 62 of 62']],
      r: (V, x) => { const L = lines(x.v.rows == null ? (V.facts.metrics || []).filter(m => m.of && m.v < m.of).slice(0, 5).map(m => `${m.title} | ${m.v} of ${m.of} | ${m.of} of ${m.of}`).join('\n') : x.v.rows); return pack(L, () => 1, 7).map(q => tb(['Measure', 'Now', 'Target'], q.map(l => l.split('|').concat('', '').slice(0, 3).map(c => conf(V, c))))); } },
    val: { n: 'What our security work did', d: 'Threat counts, with their source', need: 'Not shown until you add the period and source', f: [['txt', 'In plain words', 'area', '', 'Say what was monitored and what was done'], ['det', 'Threats detected', 'num', ''], ['res', 'Threats resolved', 'num', ''], ['per', 'Period', 'text', '', 'October to December 2026'], ['src', 'Source', 'text', '', 'Endpoint protection console']],
      r: (V, x) => { const v = x.v, has = k => String(v[k] ?? '').trim() !== ''; if (!has('per') || !has('src') || !(has('txt') || has('det') || has('res'))) return []; return [`<p class="sum">${esc(V.fill(v.txt))}</p><div class="k">${[['det', 'threats detected'], ['res', 'threats resolved']].filter(([k]) => has(k)).map(([k, l]) => `<div><b>${esc(v[k])}</b>${l}</div>`).join('')}</div><p class="fine">${esc(v.per)}. Source: ${esc(v.src)}</p>`]; } },
    back: { n: 'Backup services', d: 'Backups Liongard can’t see, entered by you', need: 'Not shown until you fill it in', f: [['pro', 'Provider', 'text', '', 'Cloud backup'], ['sco', 'What is protected', 'text', '', 'Microsoft 365 mail and files'], ['las', 'Last successful backup', 'text', '', '15 December 2026'], ['tes', 'Last restore test', 'text', '', 'Date and result'], ['ret', 'How long copies are kept', 'text', '', 'One year']],
      r: (V, x) => (any(x.v) ? [tb(['Backup', 'Detail'], [['Provider', conf(V, x.v.pro)], ['Protects', conf(V, x.v.sco)], ['Last successful backup', conf(V, x.v.las)], ['Last restore test', conf(V, x.v.tes)], ['Copies kept for', conf(V, x.v.ret)]])] : []) },
    agr: { n: 'Your service agreement', d: 'Start date, scope and value', need: 'Not shown until you fill it in', f: [['sta', 'Start date', 'date', ''], ['sco', 'What is included', 'area', '', 'Service desk, device management and quarterly reviews'], ['val', 'Monthly value (hidden when budgets are hidden)', 'num', '']],
      r: (V, x) => (any(x.v) ? [tb(['Agreement', 'Detail'], [['Started', x.v.sta ? fmt(x.v.sta, { month: 'long', year: 'numeric' }) : 'To confirm'], ['Includes', conf(V, x.v.sco)], ...(V.prices && num(x.v.val) != null ? [['Monthly value', V.money(x.v.val)]] : [])])] : []) },
    proj: { n: 'Projects and services', d: 'Work under way and its status', need: 'Not shown until you fill it in', f: [['rows', 'One per line: project | status', 'area', '', 'New starter process | Live']],
      r: (V, x) => pack(lines(x.v.rows), () => 1, 7).map(q => tb(['Project', 'Status'], q.map(l => l.split('|').concat('').slice(0, 2).map(c => conf(V, c))))) },
    head: { n: 'Section header', d: 'A divider between parts of the review', many: 1, full: 1, f: [['txt', 'Line under the header (optional)', 'text', '', 'Where we are today']],
      r: (V, x) => [`<div class="si head"><h4>${esc(V.fill(x.title))}</h4>${String(x.v.txt || '').trim() ? `<p>${esc(V.fill(x.v.txt))}</p>` : ''}</div>`] },
    text: { n: 'Your own section', d: 'Text, bullets, a table, numbers or two columns', many: 1, need: 'Not shown until you add content', f: [['lay', 'Layout', 'pick', 'Text', LAYOUTS], ['body', 'Content. {{client}} fills in the client’s name', 'area', ''], ['body2', 'Second column', 'area', '', '', ['Two columns']]],
      r: (V, x) => { const lay = x.v.lay || 'Text', raw = V.fill(x.v.body || ''), L = lines(raw), R = lines(V.fill(x.v.body2 || '')), cells = l => l.split('|').map(c => esc(c.trim()));
        if (lay === 'Bullet points') return pack(L, l => rows(l, 80) * 1.2 + 0.6, 13).map(q => `<ul class="dot">${q.map(l => `<li>${esc(l.replace(/^[-•*]\s+/, ''))}</li>`).join('')}</ul>`);
        if (lay === 'Table') { if (L.length < 2) return []; const H = cells(L[0]).slice(0, 6), w = Math.floor(96 / H.length); return pack(L.slice(1), l => Math.max(...l.split('|').map(c => rows(c.trim(), w))) + 0.8, 11).map(q => tb(H, q.map(l => { const c = cells(l); return H.map((_h, n) => c[n] || ''); }))); }
        if (lay === 'Big numbers') return pack(L, () => 1, 4).map(q => `<div class="k">${q.map(l => { const [a, ...b] = cells(l); return `<div><b>${a}</b>${b.join(' ')}</div>`; }).join('')}</div>`);
        if (lay === 'Two columns') { const col = l => `<div>${l.map((t, n) => (n ? `<p>${esc(t)}</p>` : `<h5>${esc(t)}</h5>`)).join('')}</div>`; return L.length || R.length ? [`<div class="two">${col(L)}${col(R)}</div>`] : []; }
        const T = []; for (const l of raw.split('\n')) { let w = ''; for (const t of l.split(' ')) { if ((`${w} ${t}`).length > 560 && w) { T.push(w); w = t; } else w += (w ? ' ' : '') + t; } T.push(w); } return T.some(l => l.trim()) ? pack(T, l => rows(l, 82), 10).filter(q => q.some(l => l.trim())).map(q => `<p class="txt">${esc(q.join('\n'))}</p>`) : []; } },
    img: { n: 'Picture slide', d: 'Upload a PNG or JPEG', many: 1, need: 'Not shown until you add a picture', f: [['src', 'Picture', 'image', '']], r: (V, x) => (x.v.src ? [`<img class="pic" src="${esc(x.v.src)}" alt="${esc(x.title)}">`] : []) },
  };
  // What to do about one licence's unused seats, in a few words.
  const seatAdvice = s => { const t = [s.cut ? `Cut ${s.cut} at renewal` : '', s.need ? `${s.cut ? 'keep' : 'Give'} ${s.need} ${s.cut ? 'for' : 'to'} people without one` : '', s.idle ? `${s.cut || s.need ? 'check' : 'Check'} ${s.idle} not being used` : ''].filter(Boolean); return t.join(', ') || 'Check who needs it'; };
  const seatSaving = V => { const L = ((V.facts.wide || {}).seats || []).filter(s => s.cut), k = L.filter(s => s.price != null), month = k.reduce((n, s) => n + s.cut * s.price, 0); return { month, year: month * 12, open: L.length - k.length }; };
  // Lines the client will see without a price, by where to add one. Nothing when prices are hidden.
  function noPrice(V) {
    if (!V.prices) return []; const on = t => V.secs.some(x => x.t === t && x.on), out = [];
    const pn = on('plan') ? V.plan.filter(a => !a.ask && num(a.c) == null).length : 0;   // shown as "To confirm"
    const d = on('dec') ? toQuote(V.asks) : 0, l = on('cost') ? seatSaving(V).open : 0, r = on('recs') ? V.services.filter(s => s.on && num(s.c) == null).length : 0;
    if (d) out.push({ k: 'dec', n: d, t: pl(d, 'decision') }); if (pn) out.push({ k: 'plan', n: pn, t: pl(pn, 'plan line') }); if (l) out.push({ k: 'cost', n: l, t: pl(l, 'licence saving') }); if (r) out.push({ k: 'recs', n: r, t: pl(r, 'recommended service') });
    return out;
  }
  // Services for a job no tool does. re: finds the MSP's own service for it; n, w, v, u: a starting point when there isn't one.
  const GAPS = {
    edr: { why: 'Liongard sees no threat protection on this client’s devices', re: /threat|\bedr\b|\bmdr\b|endpoint|antivirus|detection/i, n: 'Managed threat response', w: 'A team watches every device around the clock', v: 'A person responds when something looks wrong, day or night', u: 'device' },
    backup: { why: 'Liongard sees no backup tool for this client', re: /back-?up|recovery/i, n: 'Backup and recovery', w: 'Copies of your servers and files, kept apart from the originals', v: 'You can get data back after a failure, a mistake or ransomware', u: 'device' },
    filter: { why: 'Liongard sees no email filtering tool for this client', re: /e-?mail.*(filter|secur|protect)|spam|phish/i, n: 'Email filtering', w: 'Stops fake and harmful email before it arrives', v: 'Fewer risky messages for your staff to judge', u: 'person' },
    training: { why: 'Liongard sees no security training tool for this client', re: /training|awareness/i, n: 'Security awareness training', w: 'Short lessons and practice emails', v: 'Your staff spot scams sooner', u: 'person' },
  };
  const FOCUS = 5;   // findings an executive review starts with, besides every High one
  const CORE = ['sum', 'goal', 'work', 'scope', 'serv', 'lics', 'cost', 'score', 'well', 'last', 'win', 'risk', 'patch', 'ins', 'out', 'plan', 'dec', 'talk'];
  // Ready-made templates. The first is what a new review uses unless the MSP picks another default.
  const DETAIL = ['scope', 'serv', 'lics', 'cost', 'patch', 'ins', 'road', 'renew'];   // what "Move the detail to an appendix" moves
  const app = t => [t, { app: true }];
  const FULL = 'b-full', FIRST = 'b-app';   // used when the MSP hasn't chosen a default: the short one for a first review, then the full one
  const BUILT = [{ id: 'b-full', n: 'Full executive review', d: 'Everything in the main review. 60 minutes or more for a busy client', secs: CORE },
    { id: 'b-app', n: 'Executive review with appendix', d: 'About 12 slides: the top five risks and the decisions up front, with the detail at the back. 45 minutes', secs: ['sum', 'goal', 'work', 'score', 'well', 'last', 'win', ['risk', { v: { top: 'Top 5' } }], 'out', 'cost', 'plan', 'dec', 'talk', app('scope'), app('serv'), app('lics'), app('patch'), app('ins'), app('renew')] },
    { id: 'b-short', n: 'Short review', d: 'What we did, risks, plan and decisions. About 30 minutes', secs: ['sum', 'work', 'last', 'win', 'risk', 'plan', 'dec'] },
    { id: 'b-small', n: 'Small client', d: 'For a client with few systems connected. About 30 minutes', secs: ['sum', 'goal', 'work', 'scope', 'risk', 'plan', 'dec', 'talk'] },
    { id: 'b-sec', n: 'Security review', d: 'Scorecard, risks, common security questions and measures', secs: ['sum', 'score', 'well', 'last', 'win', 'risk', 'patch', 'ins', 'plan', 'dec', 'meas'] },
    { id: 'b-bud', n: 'Budget and renewals', d: 'Equipment, licences, renewals and what to spend', secs: ['sum', 'goal', 'work', 'risk', 'out', 'road', 'lics', 'cost', 'renew', 'recs', 'plan', 'dec', 'talk'] }];
  const figures = V => [...(V.facts.metrics || []).map(m => ({ k: m.k, text: m.of ? `${m.v} of ${m.of}` : String(m.v), label: (m.k === 'mfa' && m.some ? 'accounts with a second sign-in step everywhere' : m.label) + (m.more ? ` (${m.more.replace(' more to confirm as managed', ' to confirm')})` : '') + (m.some ? ` (${m.some} in at least one system)` : ''), thin: m.thin })), { k: 'risks', text: String(shown(V, 'risk').filter(i => !(i.now && V.cleared(i.id))).length), label: 'risks to discuss' }];
  const firstFigs = V => figures(V).filter(f => !f.thin).slice(0, 4).map(f => f.k);
  const newSec = (t, id, on = true) => ({ id, t, on, title: LIB[t].n, v: Object.fromEntries((LIB[t].f || []).filter(f => f[3] != null).map(f => [f[0], f[3]])) });
  const entry = e => (Array.isArray(e) ? { t: e[0], ...e[1] } : { t: e });   // a built-in template's section: its type, and anything set differently
  const defaultSecs = (list = CORE) => list.map(entry).map((e, i) => { const n = newSec(e.t, `s${i + 1}`); return { ...n, ...(e.app ? { app: true } : {}), v: { ...n.v, ...(e.v || {}) } }; });

  // The MSP's own context for one slide, kept by section and page ("s3:0"). Beside the figures, never in place of them.
  const ctxOf = (V, id, pg) => { const c = V.ctx[`${id}:${pg}`]; return c && String(c.t || '').trim() ? { t: esc(V.fill(c.t.trim())), own: c.own } : null; };
  function slides(V) {
    if (V.done) return V.done;
    const cc = ctxOf(V, 'cover', 0);
    const b = V.brand, L = V.setup.look || {}, photo = L.cover === 'Photo' && L.photo, out = [];
    out.push({ key: 'cover', pg: 0, title: 'Cover', h: `<div class="si cover${L.cover === 'Light' ? ' light' : ''}"${photo ? ` style="color:#fff;background-image:linear-gradient(#0009,#0009),url(${esc(L.photo)})"` : ''}><div class="lg">${b.logo ? `<img src="${esc(b.logo)}" alt="${esc(V.msp)}">` : `<span>${esc(V.msp)}</span>`}${b.clientLogo ? `<img src="${esc(b.clientLogo)}" alt="${esc(V.client)}">` : ''}</div><h4>${esc(V.client)}</h4><p>Quarterly business review${V.period ? `, ${esc(V.period)}` : ''}</p><p>${[V.date ? long(V.date) : '', `Prepared by ${esc(V.msp)}`, V.facts.pulledOn ? `Data as at ${long(V.facts.pulledOn)}` : ''].filter(Boolean).join(' · ')}</p>${cc ? `<p class="cx">${cc.t}</p>` : ''}</div>` });
    // Only a slide of Liongard's figures carries their date. What the MSP typed has its own period.
    const DATED = new Set(['plan', 'dec', 'sum', 'scope', 'serv', 'score', 'well', 'last', 'win', 'good', 'risk', 'patch', 'ins', 'out', 'road', 'lics', 'cost', 'renew', 'meas']);
    const asAt = V.facts.pulledOn ? ` · Data as at ${long(V.facts.pulledOn)}` : '', foot = L.foot || '{{company}} for {{client}}';
    // The appendix: sections the MSP moved there, and any risks beyond the top few, after a divider. Same slides, same checks.
    const on = V.secs.filter(x => x.on && LIB[x.t]), body = (x, hs, from, name) => hs.map((h, n) => ({ x, h, i: from + n, t: V.fill(name || x.title || LIB[x.t].n) + (n ? ' (continued)' : '') })), all = x => body(x, LIB[x.t].r(V, x), 0);
    const main = on.filter(x => !x.app).flatMap(all), back = [...on.filter(x => LIB[x.t].rest && !x.app).flatMap(x => body(x, LIB[x.t].rest(V, x), 100, 'More that needs attention')), ...on.filter(x => x.app).flatMap(x => [...all(x), ...(LIB[x.t].rest ? body(x, LIB[x.t].rest(V, x), 100, 'More that needs attention') : [])])];
    [...main, ...(back.length ? [null] : []), ...back].forEach(q => {
      if (!q) { out.push({ key: 'appx', pg: 0, title: 'Appendix', h: '<div class="si head"><h4>Appendix</h4><p>The detail behind this review</p></div>' }); return; }
      const { x, h, i, t } = q;
      const c = ctxOf(V, x.id, i);
      if (LIB[x.t].full) { out.push({ key: x.t, sid: x.id, pg: i, title: t, h: c ? h.replace(/<\/div>$/, () => `<p class="cx">${c.t}</p></div>`) : h }); return; }
      const page = (key, title, inner, more = '') => out.push({ key, sid: x.id, pg: i, title, h: `<div class="si"><h4>${esc(title)}</h4>${more === 'own' ? '' : !i && String(x.sub || '').trim() ? `<p class="subl">${esc(V.fill(x.sub))}</p>` : ''}<div class="b">${inner}</div>${more && more !== 'own' ? `<aside class="cx">${more}</aside>` : ''}<footer><span>${b.logo ? `<img src="${esc(b.logo)}" alt="">` : ''}${esc(V.fill(foot))}${esc(DATED.has(key) ? asAt : key === 'work' && V.period ? ` · ${V.period}` : '')}</span><span>${out.length + 1}</span></footer></div>` });
      page(x.t, t, h, c && !c.own ? c.t : '');
      if (c && c.own) page('ctx', `${t}: more`, `<p class="txt">${c.t}</p>`, 'own');
    });
    return out;
  }

  // ---------- Talking points: for the presenter only, never on a slide, in the PDF or in the recap ----------
  // Each comes from the figures and evidence behind the slide. k: Say, Ask, If asked, Watch.
  const who = i => { const m = /Affects: (.+?)\.?$/.exec(i.ev || ''); return m ? m[1] : ''; };
  const POINTS = {
    cover: V => [['Say', `Start with what they’ll leave with: ${V.asks.length ? `${pl(V.asks.length, 'decision')} and ` : ''}an agreed plan for the next 90 days.`], ['Ask', 'What would make this hour worthwhile for you?'], V.facts.prev && V.facts.prev.heard && ['Say', `Last time they told you: ${V.facts.prev.heard.replace(/\s+/g, ' ').slice(0, 300)}`], V.facts.prev && V.facts.prev.priv && ['Watch', `Your private note from last time: ${V.facts.prev.priv.replace(/\s+/g, ' ').slice(0, 300)}`], V.renew && ['Watch', `Their contract renews on ${long(V.renew)}.`]],
    work: () => [['Say', 'This is what their fee paid for. Pick one example and tell the story behind it.'], ['Ask', 'Is there anything you expected from us this quarter that you didn’t get?']],
    sum: V => [['Say', 'Give the one-minute version in your own words, then stop.'], ['Ask', 'Does this match how it feels day to day?'], shown(V, 'risk').length > 3 && ['Watch', 'Don’t go through the risks here. They have their own slide.']],
    goal: () => [['Say', 'Start from their goals. Link each later slide back to one of these.'], ['Ask', 'Is this still the right list, and which one matters most?']],
    scope: V => [['Say', 'This is what we can see today. It’s what your support covers or could cover.'], ['Ask', 'Does anything look wrong, such as people who’ve left or equipment you no longer have?'], ((V.facts.wide || {}).glance || []).some(s => /confirmed as managed|No device management/.test(s.d)) && ['If asked', 'Devices outside our management tools may be personal, old or new. Checking them is in the plan if you’ve ticked it.']],
    serv: V => { const L = ((V.facts.wide || {}).services || {}).list || [], none = L.filter(j => !j.l.length), many = L.filter(j => ['management', 'security', 'backup'].includes(j.k) && j.l.length > 2); return [['Say', 'This is everything we can see working for you. Pick one they’ll recognise and say what it does for their staff.'], ['Ask', 'Is anything missing, such as a service another supplier looks after?'], ...none.map(j => ['Watch', `${j.t}: nothing seen. Find out what they use before the meeting, or ask.`]), ...many.map(j => ['Watch', `${j.t}: ${j.l.slice(0, 6).join(', ')}. Be ready to explain why there’s more than one.`])]; },
    lics: V => { const P = (V.facts.wide || {}).paid || [], sp = P.filter(p => p.buy > p.use && !p.mixed), ov = P.filter(p => p.buy != null && p.buy < p.use); return [['Say', sp.length ? `${pl(sp.reduce((n, p) => n + p.buy - p.use, 0), 'spare licence')} today. Start with ${sp[0].p}.` : 'Nothing spare that we can see, so they’re using what they pay for.'], ov.length && ['Watch', `More in use than paid for: ${ov.map(p => p.p).join(', ')}. Check before the meeting.`], ['Ask', 'Are you expecting starters or leavers in the next six months?'], ['Ask', 'Do you pay for any other software we should have on this list?'], ...P.filter(p => p.mixed && !p.ours).map(p => ['Watch', `${p.p}: the total mixes licence types, so don’t call the rest spare. Check it in the portal.`]), ['Watch', 'Spare doesn’t always mean savings. Check the renewal date and minimum term first.']]; },
    well: V => { const a = ((V.facts.wide || {}).well || []).length; return [['Say', a ? 'Start on the left. Say what keeps it that way, such as monitoring or their team’s habits.' : 'Be straightforward that there isn’t much on the left yet, and that the plan is how it fills up.'], ['Say', 'Then the right. Name the two that matter most. The details come later.'], ['Ask', 'Does this match what your staff tell you?'], ['If asked', 'A line on each side can be about the same thing: most of it is done, and the rest still needs work.']]; },
    patch: V => { const P = (V.facts.wide || {}).patch || { kinds: [], tools: [] }, dark = P.kinds.reduce((n, k) => n + k.dark, 0), wait = P.kinds.reduce((n, k) => n + k.wait, 0), bad = P.tools.filter(t => t.v); return [['Say', 'Updates close the gaps attackers already know about, so this is one of the cheapest ways to cut risk.'], P.known && wait && ['If asked', `${pl(wait, 'device has', 'devices have')} updates waiting. Some may be drivers or optional, so check which are security updates before the meeting.`], P.known && dark && ['Watch', `${pl(dark, 'device', 'devices')} can’t be checked. Find out why first: they may be missing from the RMM, or it may not share this.`], ...bad.slice(0, 3).map(t => ['If asked', `${t.t}: ${t.v}${t.of ? ` of ${t.of}` : ''} (${t.src}). Know why, and when it’ll be fixed.`]), ['Ask', 'When can computers restart without getting in the way? Updates often wait for that.']]; },
    score: V => { const a = V.areas.filter(x => x.s === 'act'), b = V.areas.filter(x => x.s === 'blind'), w = V.areas.filter(x => x.move === 'Worse'), up = V.areas.filter(x => x.move === 'Better'), L = l => l.map(x => x.t.toLowerCase()).join(', '); return [up.length && ['Say', `Better since last time: ${L(up)}.`], a.length ? ['Say', `${pl(a.length, 'area needs', 'areas need')} action now: ${L(a)}. The plan covers the important items.`] : ['Say', 'No area needs urgent action today.'], w.length && ['If asked', `Worse since last time: ${L(w)}. Say what changed and what you’re doing about it.`], b.length && ['Watch', `Not checked: ${L(b)}. Say so plainly. It isn’t a pass.`], ['If asked', 'An area is “Act now” when at least one serious finding is open in it. One fix can be enough to change it.']]; },
    last: V => { const n = s => V.last.filter(l => l.s === s).length, slow = V.last.filter(l => ['Not started', 'In progress'].includes(l.s)); return [['Say', `${n('Done')} of ${V.last.length} finished. Say what each one changed for them, not what you did.`], slow.length && ['If asked', `Not finished: ${slow.slice(0, 3).map(l => V.fill(l.t)).join('; ')}. Give the real reason and a new date.`], ['Ask', 'Have you noticed a difference?']]; },
    win: () => [['Say', 'Credit their team where they helped.'], ['Ask', 'Is there anything here you’d like us to do more of?']],
    good: () => [['Say', 'These are the parts they don’t need to worry about today. Keep it brief.'], ['If asked', 'These come from today’s data. They can change, so we keep checking.']],
    risk: V => { const R = shown(V, 'risk'), h = R.filter(i => i.must || i.sev === 'High'); return [['Say', `Take the top ${Math.min(3, R.length)} only, and say what each could mean for their business.`], ...h.slice(0, 4).filter(who).map(i => ['If asked', `${V.fill(i.t)}. Who or what: ${who(i)}.`]), ['If asked', '“We’re too small to be a target.” Most attacks are automatic and look for any easy way in, not for a company name.'], ['Ask', 'Which of these would hurt you most if it happened next week?']]; },
    ins: V => { const B = (V.facts.wide || {}).basics || [], q = B.filter(b => b.s === 'ask'), g = B.filter(b => b.s === 'no'); return [['Ask', 'When does your cyber insurance renew, and who fills in the form?'], ['Say', g.length ? `${pl(g.length, 'answer is', 'answers are')} “not yet” today. The plan shows which we’re fixing.` : 'Nothing here is a clear “no” today, but some answers still need confirming.'], q.length && ['Watch', `To confirm before the meeting if you can: ${q.map(b => b.q.replace(/\?$/, '').toLowerCase()).join('; ')}.`], ['If asked', 'A wrong answer on a form can affect a claim. If it isn’t true for everyone and everything, don’t answer “yes”.'], ['Watch', 'Don’t advise on their policy. Point them to their broker.']]; },
    out: V => [['Say', 'This is so nothing comes as a surprise. Spreading it out keeps each year’s spend steadier.'], V.outlook.B[0].n && ['Ask', `${pl(V.outlook.B[0].n, 'item is', 'items are')} due now. Replace together, or in stages?`], V.outlook.unknown && ['Watch', `${pl(V.outlook.unknown, 'item has', 'items have')} no purchase or warranty date, so the real figure may be higher.`], ['Ask', 'When do you set next year’s budget?']],
    road: () => [['Ask', 'Is it acceptable for this equipment to go out of support, or should we plan for it?'], ['Watch', 'Don’t read the table out. Pick the one line that matters.']],
    cost: V => [['Say', `${pl(((V.facts.wide || {}).seats || []).reduce((n, s) => n + s.spare, 0), 'spare seat')} across ${pl(((V.facts.wide || {}).seats || []).filter(s => s.spare).length, 'licence')}. Showing where they can spend less earns trust for the rest.`], ['Ask', 'Are you expecting new starters who’d use these?'], ((V.facts.wide || {}).seats || []).some(s => s.idle) && ['Watch', 'Some seats are assigned but not used. The Licences page lists who, so check before the meeting, and don’t name anyone.'], ['Watch', 'Check the renewal date and minimum term before promising a saving.']],
    renew: V => [(V.facts.overdue || []).length && ['Say', `Start with the ${pl(V.facts.overdue.length, 'item')} already past ${V.facts.overdue.length === 1 ? 'its' : 'their'} date. Ask which they’d like a quote for.`], ['Say', 'Only mention the ones that need a decision or a budget.'], ['Ask', 'Are there any of these you no longer need?']],
    recs: () => [['Say', 'Link each one to a risk or goal they’ve already agreed with.'], ['Ask', 'Would this solve the problem we just talked about?'], ['If asked', 'If it’s a no, ask what would need to change, and record it.']],
    plan: V => { const t = V.plan.filter(a => a.o !== 'msp'); return [['Say', 'Read out who does what. Agree or change each date now.'], t.length && ['Ask', `${pl(t.length, 'action needs', 'actions need')} something from them. Who on their side owns it?`], ['Ask', 'Is there anything here that clashes with a busy period for you?']]; },
    dec: V => [['Say', 'Take one at a time. Say what it is, what it costs and what happens if it waits (it’s on the slide). Then stop talking.'], ...V.asks.filter(a => (a.names || []).length && a.id !== 'renewsoon').slice(0, 4).map(a => ['If asked', `${V.fill(a.t)}. Which ones: ${a.names.slice(0, 8).join(', ')}${a.names.length > 8 ? ` and ${a.names.length - 8} more` : ''}.`]), V.prices && toQuote(V.asks) && ['Watch', `${pl(toQuote(V.asks), 'decision has', 'decisions have')} no price yet. Ask for a yes to quoting, not to the work. Bring a rough range if you can.`], ['If asked', '“Can it wait?” Agree who accepts the risk until then, and a date to ask again.'], ['Ask', 'Who else needs to agree to this?']],
    talk: V => [V.facts.prev && V.facts.prev.heard && ['Say', `Last time they told you: ${V.facts.prev.heard.replace(/\s+/g, ' ').slice(0, 300)}`], ['Say', 'Ask one, then listen. This is where the next project comes from.'], ['Ask', 'Follow up with: what’s getting in the way of that today?'], ['Watch', 'Write down what they say. The Finish step keeps it for the recap and the next review.']],
    meas: () => [['Ask', 'If we hit these, would you say the quarter went well?']],
    val: () => [['Say', 'Explain one real example from the period, without naming anyone.']],
    back: () => [['Ask', 'How long could you work without these files?'], ['Watch', 'If you can’t show a tested restore, say when you’ll do one.']],
    agr: () => [['Ask', 'Does this still cover what you need from us?']],
    proj: () => [['Say', 'Say what’s next for each, and what you need from them.']],
  };
  const points = (V, key) => (POINTS[key] ? POINTS[key](V).filter(Boolean).map(([k, t]) => ({ k, t })) : []);
  // One entry per slide. A continued slide shares its section's points, so they're given once.
  const talk = V => { const seen = new Set(); return slides(V).map(s => { const id = s.sid || s.key, again = seen.has(id); seen.add(id); return { id, title: s.title, again, p: again ? [] : points(V, s.key), note: again ? '' : V.notes[id] || '' }; }); };

  // ---------- Look ----------
  const FONTS = { Modern: '-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif', Classic: 'Georgia,"Times New Roman",serif', Clean: '"Helvetica Neue",Arial,sans-serif', Friendly: '"Trebuchet MS",Verdana,sans-serif' };
  const HEX = /^#[0-9a-f]{6}$/i;
  const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  function dark(h) { let n = 0; while (contrast(h, '#ffffff') < 4.5 && n++ < 60) h = `#${[1, 3, 5].map(i => Math.round(parseInt(h.slice(i, i + 2), 16) * 0.93).toString(16).padStart(2, '0')).join('')}`; return h; }
  const mainColour = V => (HEX.test(V.brand.color || '') ? V.brand.color.toLowerCase() : '#0b1f3a');
  function vars(V) {
    const L = V.setup.look || {}, p = mainColour(V), a = HEX.test(L.accent || '') ? L.accent : '#e8a900';
    return `--bp:${p};--ba:${a};--bi:${dark(p)};--bo:${contrast(p, '#ffffff') >= 4.5 ? '#ffffff' : '#14202e'};--bf:${FONTS[L.font] || FONTS.Modern}`;
  }

  // ---------- After the meeting ----------
  const DECISIONS = ['Approved', 'Quote first', 'Declined', 'Deferred'];
  const said = s => ({ 'Quote first': 'Agreed in principle, subject to a quote' }[s] || s);
  // With no price there's nothing to approve yet: the client can ask for a quote. A typed 0 means it's included.
  const choices = a => (num(a.c) == null ? DECISIONS.filter(d => d !== 'Approved') : DECISIONS.filter(d => d !== 'Quote first'));
  const unpriced = V => V.asks.find(a => (V.out[a.id] || {}).s === 'Approved' && num(a.c) == null) || null;
  const undecided = V => V.asks.find(a => { const o = V.out[a.id] || {}; return !DECISIONS.includes(o.s) || !String(o.who || '').trim(); }) || null;
  // Ready to paste into an email. Prices appear only if they were shown; nothing unpriced is ever called "going ahead".
  function recap(V) {
    const cost = a => (V.prices && num(a.c) != null ? (num(a.c) > 0 ? `, estimated ${V.money(a.c)}` : ', included in your service') : '');
    const L = [`${V.client}${V.period ? `, ${V.period}` : ''} review`, '', 'Hi,', '', `Thanks for your time${V.date ? ` on ${long(V.date)}` : ''}. Here’s what we agreed, what happens next and what we need from you.`];
    if (V.heard) L.push('', 'What you told us', ...lines(V.heard).map(l => `• ${l.replace(/^[-•*]\s+/, '')}`));
    const quote = V.asks.filter(a => (V.out[a.id] || {}).s === 'Quote first'), rest = V.asks.filter(a => !quote.includes(a));
    if (rest.length) { L.push('', 'Decisions'); for (const a of rest) { const o = V.out[a.id] || {}; L.push(`• ${V.fill(a.t)}: ${o.s ? `${o.s}${o.who ? ` (${o.who})` : ''}${o.s === 'Approved' ? cost(a) : ''}${o.s === 'Deferred' && o.to ? `, to revisit ${long(o.to)}` : ''}${o.note ? `. ${o.note}` : ''}` : 'not recorded yet'}`); } }
    if (quote.length) { L.push('', 'We’ll send you a quote for'); for (const a of quote) { const o = V.out[a.id] || {}; L.push(`• ${V.fill(a.t)}${o.who ? ` (agreed in principle by ${o.who})` : ''}${o.note ? `. ${o.note}` : ''}`); } L.push('No work starts on these until you accept the price.'); }
    const go = V.plan.filter(a => (a.ask ? (V.out[a.id] || {}).s === 'Approved' && num(a.c) != null : V.has('plan')));   // work the client never saw, or has no price for, isn't "going ahead"
    if (go.length) { L.push('', `Going ahead${V.agreed.trim() ? `, agreed by ${V.agreed.trim()}` : ''}`); for (const a of go) L.push(`• ${V.fill(a.t)}: ${V.ownerName(a.o)}${a.d ? `, by ${long(a.d)}` : ''}${cost(a)}`); }
    if (V.next) L.push('', `Our next review is on ${long(V.next)}.`);
    L.push('', 'Please reply if I’ve missed anything.', '', V.msp);
    return L.join('\n');
  }
  // What still stops a review being finished, in the order someone would fix it. null when it's ready.
  function blocked(V) {
    if (!V.date) return { at: 'date', m: 'Set the meeting date first.' };
    const u = undecided(V); if (u) return { at: 'ask', id: u.id, who: !!(V.out[u.id] || {}).s, m: (V.out[u.id] || {}).s ? 'Add who decided first.' : 'Record every decision, and who made it, first.' };
    const np = unpriced(V); if (np) return { at: 'price', id: np.id, m: `Add a price for “${V.fill(np.t)}”, or record it as “Quote first”.` };
    if (V.has('plan') && V.plan.some(a => !a.ask) && !V.agreed.trim()) return { at: 'agreed', m: 'Add who agreed the plan first.' };
    if (open(V).length) return { at: 'gate', m: 'Add back each serious item you left out, or record why, first.' };
    return null;
  }
  // Declining closes an Action plan item only when the client declined the whole of it: not a check, and not one half of a split item.
  const wholeItem = (V, a) => { const k = (a.keys || []).map(x => x.key); return k.length > 0 && a.id !== 'unmanaged-check' && !V.acts.some(b => b.id !== a.id && (b.keys || []).some(x => k.includes(x.key))); };
  const team = V => [
    ...V.plan.map(a => { const o = a.ask ? V.out[a.id] || {} : { s: V.has('plan') ? 'Agreed' : 'Not shown' }; return { t: V.fill(a.t), s: { Approved: 'In progress', Agreed: 'In progress', Declined: wholeItem(V, a) ? `Risk accepted${o.who ? ` by ${o.who}` : ''}` : `Declined${o.who ? ` by ${o.who}` : ''}. Stays open on the Action plan`, Deferred: 'Carried to the next review', 'Quote first': 'Quote to send. Stays open on the Action plan', 'Not shown': 'No change: the client didn’t see this' }[o.s] || 'Waiting for a decision' }; }),
    ...left(V).map(q => ({ t: V.fill(q.t), s: `Left out of the review. Reason: ${q.x.why || 'none recorded'}` })),
  ];

  return { FULL, FIRST, GAPS, seatAdvice, seatSaving, noPrice, DEALT, summary, firstFigs, DETAIL, ASKS, choices, unpriced, said, entry, showGaps, fmt, points, talk, questions, outlook, areasOf, AREAS, STATE, MEANS, LAYOUTS, BUILT, lines, esc, FOCUS, OLD, blocked, reason, wholeItem, TYPES, RULES, ONE, LIB, CORE, FONTS, DECISIONS, SEVS, HEX, compose, equipment, slides, shown, figures, newSec, defaultSecs, left, open, costText, sum, toQuote, monthly, undecided, recap, team, vars, dark, contrast, mainColour, money, num, day, long, pl };
});
