// Shared by every page: theme toggle, header title, small helpers.
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Theme: the stored choice is applied before first paint; the Light / System / Dark switch lives in chrome.js.
// 'system' (or nothing stored) follows the operating system.
try { const t = localStorage.getItem('lg-portal-theme'); if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t); } catch {}
try { if (localStorage.getItem('lg-density') === 'compact') document.body.classList.add('compact'); } catch {}

// a11y 24: JavaScript scrolling honours reduced motion too (CSS scroll-behavior doesn't cover scrollIntoView).
const SMOOTH = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'; } catch { return 'auto'; } };
const fmtDate = (iso, year) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }); };

async function paintHeader() {
  let s = await window.portal.settings();
  // One-time move (0.5): report branding and seat prices used to live in browser storage; the app keeps them now,
  // so they survive a reinstall and go into Settings › Export. Browser copies are removed only once saved.
  try {
    const b = JSON.parse(localStorage.getItem('qbr-brand') || 'null'), pk = `prices:${s.instance}`, pr = JSON.parse(localStorage.getItem(pk) || 'null');
    const patch = {};
    if (b && !s.branding) patch.branding = { name: b.name || '', logo: b.logo || null };
    if (pr && !s.prices) patch.prices = pr;
    if (Object.keys(patch).length) { await window.portal.updateSettings(patch); s = await window.portal.settings(); }
    if (b) localStorage.removeItem('qbr-brand');
    if (pr) localStorage.removeItem(pk);
  } catch {}
  const name = (s.env && s.env.Name) || 'Liongard';
  NAV_ENV = s.env ? s.env.Name : null;   // the side menu's "This client" heading
  $('portalTitle').textContent = `${name} portal`;
  document.title = document.title.replace(/^[^·]*·/, `${name} ·`);
  if (typeof chromeSettings === 'function') { try { chromeSettings(s); } catch (err) { console.error('chrome', err); } }   // top bar: switcher, ribbon, present
  return s;
}

// A summary line starting with MSP_HINT is a setup prompt for the MSP ("Tell the app your MSP's domains", "Add seat
// prices"): shown on screen, never in a client report.
const MSP_HINT = '\u0001msp:';
const SEV_VAR = { ok: 'var(--ok-ink)', warn: 'var(--warn-ink)', bad: 'var(--crit)', info: 'var(--none)', none: 'var(--none)' };   // neutral counts in Liongard's slate grey
// Calm workbench: a tile's severity shows once, as its 3px left edge (.sev-*), and is said in words
// for screen readers. The tile sits in a .kpi-c holder that carries the hide id, so the "Hide for this client"
// button is the tile's sibling, never a button inside a button.
const KPI_SEV = { bad: ['sev-bad', 'needs action'], warn: ['sev-warn', 'to review'], ok: ['sev-ok', 'fine'], none: ['sev-none', 'not covered'] };
// sev 'none' = not covered (no tool of that kind): neutral slate with a dashed frame, never amber.
// print: false keeps a tile on screen but out of client reports.
// Captions are cut between words, never through one; the full text is the tooltip, and what prints.
const cutWords = (t, n = 56) => { t = String(t ?? ''); if (t.length <= n) return t; const i = t.lastIndexOf(' ', n - 1); return i < n / 3 ? t : `${t.slice(0, i).replace(/[\s,;:.·(&]+$/, '')}…`; };
// pv, ps: what a client sees instead (PDF and Present), when that differs from the screen.
const kpiStrip = list => list.map(x => { const sv = x.v === '—' ? null : KPI_SEV[x.sev], s = cutWords(x.s), ps = x.ps != null ? x.ps : s !== String(x.s ?? '') ? x.s : null;
  return `<div class="kpi-c${x.print === false ? ' no-print msp' : ''}" data-hide-id="kpi:${esc(x.k)}" data-hide-label="${esc(x.k)}"><div class="kpi${sv ? ` ${sv[0]}` : ''}${x.v === '—' ? ' no-evidence' : ''}${x.sev === 'none' && x.v !== '—' ? ' dashed' : ''}" data-k="${esc(x.k)}" data-s="${esc(x.s)}" style="--sev:${SEV_VAR[x.sev] || SEV_VAR.info}"><span class="k">${esc(x.k)}</span><span class="v"${x.pv != null ? ` data-print-text="${esc(x.pv)}"` : ''}>${esc(x.v)}</span><span class="s"${ps != null ? ` data-print-text="${esc(ps)}"` : ''} title="${esc(x.s)}">${esc(s)}</span>${sv ? `<span class="sr-only">, ${sv[1]}</span>` : ''}</div></div>`; }).join('');

// ---------- Status band ----------
// Every per-client page opens with one band, always visible and never inside a tab: a status pill and a one-sentence
// verdict, the number tiles, "Do first" (the top fixes, each with a way to it) and "About this data" (what isn't covered,
// what couldn't be read, how old the data is). It replaces the old "In short" box + KPI strip, whose sentences repeated
// the tiles. The verdict, Do first and About this data are screen only: like "In short" before them they never go in a
// PDF or HTML report (the MSP's rule, 11 Dec 2026); the tiles print, each by its own print flag.
// Page models still give `summary` lines; bandParts sorts them into verdict / fixes / facts / notes. Only a line that says
// what to do ("1. …", "Turn on…") or a fix the page passes is something "to do first"; any other line is a fact.
const BAND_NOTE = /^(Not covered|Couldn[’']t|Not included because|Not available|No evidence for|Monitoring gap|This is evidence|API spend is reported|Hardware support:|Client profile not set|Security-relevant changes,|\d+ of \d+ devices haven[’']t been reviewed)/i;
const BAND_ACT = /^(\d+\.\s|(Add|Agree|Ask|Delete|Enforce|Get|Assign|Block|Bring|Buy|Check|Close|Confirm|Connect|Cut|Decide|Disable|Enable|Enrol|Finish|Fix|Give|Install|Investigate|Lock|Make|Move|Publish|Put|Quote|Reclaim|Remove|Renew|Replace|Reset|Restore|Review|Revoke|Rotate|Set|Stop|Take|Turn|Update|Upgrade)\s)/;
const BAND_TONE = { act: ['c-crit', 'Act now'], review: ['c-warn', 'Review'], ok: ['c-ok', 'All clear'], none: ['c-nc', 'Not covered'] };
const kpiIsZero = v => v === 0 || v === '0' || /^0(\s|%|$)/.test(String(v ?? ''));
// The page's state from its tiles: any non-zero "bad" tile = Act now; else any non-zero "warn" = Review; all "ok" = All clear.
function bandTone(kpis) {
  const ks = (kpis || []).filter(k => k && k.v !== '—' && k.v != null);
  if (ks.some(k => k.sev === 'bad' && !kpiIsZero(k.v))) return 'act';
  if (ks.some(k => k.sev === 'warn' && !kpiIsZero(k.v))) return 'review';
  if (ks.length && ks.some(k => k.sev === 'ok') && (kpis || []).every(k => k.v !== '—')) return 'ok';
  return '';
}
// Summary lines → { verdict, title, rest, fixes: [{ t, why }], notes: [{ t, msp }] }. The verdict is the first plain line,
// cut to its first sentence with the bracketed lists taken out ("4 areas need action now, 2 to review."); the full line
// stays in its tooltip.
function bandParts(lines, opts = {}) {
  const all = (lines || []).filter(Boolean).map(String);
  const notes = [], plain = [];
  for (const l of all) {
    if (l.startsWith(MSP_HINT)) notes.push({ t: l.slice(MSP_HINT.length), msp: true });
    else if (BAND_NOTE.test(l)) notes.push({ t: l });
    else plain.push(l);
  }
  if (opts.verdict && opts.drop) plain.shift();
  let verdict = opts.verdict || '', title = '', rest = '';
  if (!verdict && plain.length && !/^\d+\.\s/.test(plain[0])) {
    title = plain.shift();
    const s = title.replace(/\s*\([^)]*\)/g, '').replace(/;\s*/g, ', ').replace(/\s+([.,])/g, '$1');
    const m = /^(.+?[.!?])\s+(?=[A-Z0-9‘“])(.+)$/.exec(s);
    verdict = m ? m[1] : s; rest = m ? m[2] : '';
    // A long verdict that is a count and then a list ("5 items have expired: …") keeps the count; the list goes below.
    const c = verdict.length > 90 ? verdict.indexOf(': ') : -1;
    if (c > 10) { rest = [verdict.slice(c + 2), rest].filter(Boolean).join(' '); verdict = `${verdict.slice(0, c)}.`; }
  }
  // "1. Turn on MFA for 2 admin accounts. Admin accounts without MFA are…" → the fix, then why (muted, one line).
  const split = t => { t = t.replace(/^\d+\.\s*/, ''); const i = t.search(/\.\s+(?=[A-Z‘“])/); return i > 0 && i < 140 ? [t.slice(0, i), t.slice(i + 1).trim()] : [t.replace(/\.$/, ''), '']; };
  const fixes = (opts.fixes || plain.filter(l => BAND_ACT.test(l)).map(l => { const [t, why] = split(l); return { t, why }; })).slice(0, opts.max || 5);
  return { verdict, title, rest, fixes, facts: plain.filter(l => !BAND_ACT.test(l)), notes: [...(opts.notes || []), ...notes] };
}
// The sentence a page opens with, from its own tiles, for pages whose summary starts with a plain count. { t, ct, drop }:
// ct is the client's version (their counts, as on the tiles in Present and print); drop: the summary's first line says the
// same thing. Null leaves the page's own first line in place.
const BAND_HEAD = (() => {
  const tile = (m, k) => (m.kpis || []).find(x => x.k === k) || {}, num = (m, k, c) => { const x = tile(m, k), v = c && x.pv != null ? x.pv : x.v; return /^\d+$/.test(String(v)) ? +v : null; };
  const n = (c, one, many) => `${c} ${c === 1 ? one : many}`, join = l => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0] || '');
  const low = t => String(t).replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase());
  return {
    inspectors: m => { const f = num(m, 'Failing'), l = num(m, 'Due or stale'), all = num(m, 'Systems monitored'); if (f == null || l == null || !all) return null;
      return { t: f || l ? `${join([f && n(f, 'inspector is failing', 'inspectors are failing'), l && `${l} ${l === 1 ? 'is' : 'are'} late`].filter(Boolean))}, so pages built on ${f + l === 1 ? 'it' : 'them'} may be out of date.` : `All ${all} inspectors are returning data on time.` }; },
    maintenance: m => { const say = c => { const a = num(m, 'Need action', c), r = num(m, 'To review', c), g = num(m, 'Monitoring gaps') || 0; if (a == null || r == null) return null;
        return a || r ? `${join([a && n(a, 'check needs action', 'checks need action'), r && `${r} ${r === 1 ? 'needs' : 'need'} a look`].filter(Boolean))} this month.` : g && !c ? `Nothing found this month, but ${n(g, 'check', 'checks')} couldn’t be made.` : 'Nothing to fix in the checks made this month.'; }; const t = say(false); return t ? { t, ct: say(true), drop: true } : null; },
    network: m => { const all = num(m, 'Network devices'), bad = num(m, 'With issues'), mfa = num(m, 'Network admins without MFA'), fw = num(m, 'Models with firmware drift'); if (!all || bad == null) return null;
      const l = [bad && `${bad} of ${n(all, 'network device', 'network devices')} ${bad === 1 ? 'has' : 'have'} a problem`, mfa && `${n(mfa, 'network admin account has', 'network admin accounts have')} no MFA`, !bad && !mfa && fw && `${n(fw, 'model runs', 'models run')} mixed firmware`].filter(Boolean); return l.length ? { t: `${join(l)}.` } : null; },
    email: m => { const all = num(m, 'Domains'), bad = num(m, 'Can be spoofed'), cert = num(m, 'Certificates due'); if (!all || bad == null) return null;
      const l = [bad && `${bad} of ${n(all, 'domain', 'domains')} can be used to send fake email`, cert && `${n(cert, 'certificate needs', 'certificates need')} renewing`].filter(Boolean); return l.length ? { t: `${join(l)}.` } : null; },
    compliance: m => { const bad = num(m, 'Checks failing'), all = /\/\s*(\d+)/.exec(String(tile(m, 'Checks passing').v)), f = m.firstFix && (m.firstFix.t || m.firstFix.title || m.firstFix.name || m.firstFix); if (!bad || !all) return null;
      return { t: `${bad} of ${all[1]} technical checks fail${typeof f === 'string' && f ? `. Start here: ${low(f).replace(/\.$/, '')}` : ''}.`, drop: true }; },
    lookup: m => { const l = [['Accounts', 'account', 'accounts'], ['Devices', 'device', 'devices'], ['Domains', 'domain', 'domains']].map(([k, a, b]) => num(m, k) && n(num(m, k), a, b)).filter(Boolean); return l.length ? { t: `Search ${join(l)}.` } : null; },
  };
})();
const bandHead = (m, opts) => { const f = !opts.verdict && m && !opts.lines && typeof document !== 'undefined' && document.body && BAND_HEAD[document.body.dataset.page], h = f ? f(m) : null; return h && h.t ? { ...opts, verdict: h.t, verdictC: h.ct, drop: h.drop } : opts; };
// Parts of the page that couldn't be read this time, so the last good copy is shown (m.partial: [{ part, why, since }]).
function bandPartial(list) {
  const l = (Array.isArray(list) ? list : []).filter(x => x && x.part); if (!l.length) return '';
  const old = l.filter(x => x.since), none = l.filter(x => !x.since), nm = x => `${x.part}${x.since ? ` (${fmtDate(x.since, true)})` : ''}`;
  const t = [old.length ? `Some data is from an earlier pull: ${old.map(nm).join(', ')}.` : '', none.length ? `Couldn’t read this time: ${none.map(nm).join(', ')}.` : ''].filter(Boolean).join(' ');
  // A client sees it too, in their words: some figures are older than the date on the page.
  const ct = [old.length ? `Some figures are from an earlier check: ${old.map(nm).join(', ')}.` : '', none.length ? `Not assessed this time: ${none.map(nm).join(', ')}.` : ''].filter(Boolean).join(' ');
  return `<p class="sb-partial" data-print-text="${esc(ct)}" title="${esc(l.map(x => `${x.part}: ${x.why || 'couldn’t be read'}`).join('\n'))}"><span class="sr-only">Warning: </span>${esc(t)}</p>`;
}
// "Data as at 13 October 2026": under the title in Present and in print, and on a report's cover.
const dataAsAt = iso => { const d = new Date(iso || ''); return isNaN(d) ? '' : `Data as at ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`; };
// A fix's way in: another page (pageA), a tab on this page (opened in place), or nothing.
function bandGo(f, links) {
  let to = f.page || f.tab || f.anchor ? f : null;
  if (!to && links) { const hit = links.find(([re]) => re.test(`${f.t} ${f.why || ''}`)); if (hit) to = typeof hit[1] === 'string' ? (hit[1].startsWith('tab:') ? { tab: hit[1].slice(4) } : { page: hit[1] }) : hit[1]; }
  if (!to) return '';
  if (to.anchor) return `<a class="sb-go no-print" href="#${esc(to.anchor)}">${esc(to.label || 'Show')} →</a>`;
  if (to.tab) return `<button type="button" class="linkbtn sb-go" data-tab="${esc(to.tab)}">${esc(to.label || 'Show')} →</button>`;
  return typeof pageA === 'function' ? `<span class="sb-go no-print">${pageA(to.page, to.q || '', `${esc(to.label || (typeof PAGE_LABEL !== 'undefined' && PAGE_LABEL[to.page]) || 'Open')} →`)}</span>` : '';
}
const bandAge = pulledOn => {
  if (!pulledOn) return null;
  const h = (Date.now() - new Date(pulledOn)) / 36e5;
  if (isNaN(h)) return null;
  // Daily inspectors make data up to a day old normal, so only warn after 24 hours. The chip in the bar always shows the age.
  return h < 24 ? { t: `Pulled ${fmtWhen(pulledOn)}.` }
    : { t: `Data is ${h < 48 ? `${Math.round(h)} hours` : agoText(Math.round(h / 24)).replace(/ ago$/, '')} old (pulled ${fmtWhen(pulledOn)}).`, warn: true, refresh: true };
};
// The first thing on the page: why it has this status, then the first thing to do about it.
function bandTop(p, tone, opts = {}, m = null) {
  const pill = BAND_TONE[tone];
  if (!p.verdict && !pill) return '';
  const step = (f, cls) => `<p class="sb-next${cls}"><b>First:</b> <span${f.ct ? ` data-print-text="${esc(f.ct)}"` : ''}>${esc(f.t)}</span> ${bandGo(f, opts.links)}</p>`;
  const f0 = p.fixes[0], f1 = f0 && f0.noPrint ? p.fixes.find(f => !f.noPrint) : null, here = typeof document !== 'undefined' && document.body ? document.body.dataset.page : '';
  // Nothing on this page names a fix: the Action plan has the steps.
  const next = f0 ? step(f0, f0.noPrint ? ' msp' : '') + (f1 ? step(f1, ' present-only') : '')
    : (tone === 'act' || tone === 'review') && !['actions', 'overview'].includes(here) && typeof pageA === 'function' ? `<p class="sb-next msp"><b>First:</b> <span class="sb-go">${pageA('actions', '', 'open the fixes for this in the Action plan →')}</span></p>` : '';
  return `<div class="sb-top no-print">${pill ? `<span class="chip sb-pill ${pill[0]}">${pill[1]}</span>${typeof helpBtn === 'function' ? helpBtn(tone, 'sb-help') : ''}` : ''}<p class="sb-v"${opts.verdictC ? ` data-print-text="${esc(opts.verdictC)}"` : ''}${p.title && p.title !== p.verdict ? ` title="${esc(p.title)}"` : ''}>${esc(p.verdict)}</p>${opts.rest || p.rest ? `<p class="sb-rest" title="${esc(opts.rest || p.rest)}"${opts.restC ? ` data-print-text="${esc(opts.restC)}"` : ''}>${esc(opts.rest || p.rest)}</p>` : ''}${next}</div>`;
}
function bandBoxes(p, opts, m, tone) {
  const age = bandAge(m && m.pulledOn);
  const notes = [...p.notes, ...(age ? [age] : [])];
  const fixes = p.fixes.map(f => `<li class="${f.sev ? `sb-${f.sev}` : ''}${f.noPrint ? ' no-print msp' : ''}"><span class="sb-n" aria-hidden="true"></span><span class="sb-ft"><b${f.ct ? ` data-print-text="${esc(f.ct)}"` : ''}>${esc(f.t)}</b>${f.sev ? `<span class="sr-only"> (${f.sev === 'bad' ? 'critical or high' : 'to review'})</span>` : ''}${f.why || f.msp ? `<span class="sb-why" title="${esc([f.why, f.msp].filter(Boolean).join(' · '))}">${esc(f.why || '')}${f.msp ? `<span class="msp">${f.why ? ' · ' : ''}${esc(f.msp)}</span>` : ''}</span>` : ''}${opts.decorate ? opts.decorate(f) || '' : ''}</span>${bandGo(f, opts.links)}</li>`).join('');
  // With nothing to do, the box says so only when everything on the page was checked; otherwise it isn't there at all.
  const facts = p.facts.length ? `<div class="sb-box sb-facts"><h2 class="sb-h">Also on this page</h2><ul class="sb-notes">${p.facts.map(t => `<li><span>${esc(t)}</span></li>`).join('')}</ul></div>` : '';
  const doFirst = (fixes ? `<div class="sb-box sb-do"><h2 class="sb-h">Do first</h2><ol class="sb-fixes">${fixes}</ol>${opts.doFoot || ''}</div>` : tone === 'ok' ? `<div class="sb-box sb-do"><h2 class="sb-h">Do first</h2><p class="sub">${esc(opts.noFixes || 'Nothing to fix first.')}</p></div>` : '') + facts;
  const about = `<div class="sb-box sb-about"><h2 class="sb-h">About this data</h2><ul class="sb-notes">${notes.map(n => `<li class="${n.warn ? 'sb-warn' : ''}${n.msp ? ' msp' : ''}">${n.warn ? '<span class="sr-only">Warning: </span>' : ''}<span>${esc(n.t)}${n.refresh ? ' <button type="button" class="linkbtn sb-refresh">Refresh all</button>' : ''}</span></li>`).join('')}</ul></div>`;
  return { doFirst, about, nFix: p.fixes.length, nFact: p.facts.length, nNote: notes.length, warn: notes.some(n => n.warn) };
}
function bandMore(p, opts, m, tone) {
  const b = bandBoxes(p, opts, m, tone);
  if (opts.hub) return `<div class="sb-boxes no-print">${b.doFirst}${b.about}</div>`;
  if (!b.nFix && !b.nFact && !b.nNote) return '';
  // Work pages: Do first and About this data fold into one line, so the work starts high on the page.
  // The first fix is already in the line above, so this one only says how many there are.
  return `<details class="sb-fold no-print${b.nFix || b.nFact ? '' : ' msp'}"${opts.open ? ' open' : ''}><summary><span class="sb-sum">${`<b>${b.nFix ? `${b.nFix} to do first` : tone === 'ok' ? 'Nothing to fix first' : b.nFact ? 'More about this page' : 'About this data'}</b><span class="sb-first"></span>`}<em${b.warn ? ' class="sb-em-warn"' : ''}>${b.nNote} note${b.nNote === 1 ? '' : 's'} about this data</em></span></summary><div class="sb-boxes">${b.doFirst}${b.about}</div></details>`;
}
// m: the page model (summary, kpis, pulledOn). opts: kpis (tile HTML instead of kpiStrip(m.kpis)), tone, verdict, fixes,
// notes, links ([regex, 'tab:<id>' | '<page>' | {page,q,label}]), hub (Do first and About open, as on Overview),
// ribbon (Overview's health strip), lines (summary lines when they aren't m.summary).
function statusBand(m, opts = {}) {
  opts = bandHead(m, opts);
  const p = bandParts(opts.lines || (m && m.summary), opts);
  const tone = opts.tone != null ? opts.tone : bandTone(m && m.kpis);
  const kpis = opts.kpis != null ? opts.kpis : kpiStrip((m && m.kpis) || []);
  return `<section class="sband${opts.hub ? ' hub' : ''}" data-band aria-label="Status of this page">
    <div class="sb-head">${bandTop(p, tone, opts, m)}${bandPartial(m && m.partial)}</div>
    ${opts.ribbon ? '<nav id="ribbon" class="sb-ribbon no-print" aria-label="Client health by area"></nav>' : ''}
    ${kpis ? `<div class="kpis sb-kpis">${kpis}</div>` : ''}
    <div class="sb-more">${bandMore(p, opts, m, tone)}</div>
  </section>`;
}
// Repaint the verdict and the boxes once a view has worked its lines out after drawing (Licences prices seats first).
function paintBand(band, m, opts = {}) {
  if (!band) return;
  opts = bandHead(m, opts);
  const p = bandParts(opts.lines || (m && m.summary), opts);
  const tone = opts.tone != null ? opts.tone : bandTone(m && m.kpis);
  const head = band.querySelector('.sb-head'), more = band.querySelector('.sb-more');
  if (head) head.innerHTML = bandTop(p, tone, opts, m) + bandPartial(m && m.partial);
  if (more) { const was = more.querySelector('details.sb-fold'); more.innerHTML = bandMore(p, { ...opts, open: !!(was && was.open) }, m, tone); }
}
// Band links: a fix on this page opens its tab; "Refresh all" is the header's button.
if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('.sband [data-tab], .sband .sb-refresh'); if (!t) return;
  if (t.classList.contains('sb-refresh')) { const r = document.getElementById('refreshBtn'); if (r && !r.disabled) r.click(); return; }
  const body = document.getElementById('panelBody'), id = t.dataset.tab;
  if (body && body._showSection) { body._showSection(id); const bar = body.querySelector('.ptabs'); const tab = bar && bar.querySelector(`[data-to="sec-${CSS.escape(id)}"]`); if (tab) tab.focus(); if (bar) bar.scrollIntoView({ behavior: SMOOTH(), block: 'start' }); }
  else { const sec = document.getElementById(`sec-${id}`); if (sec) sec.scrollIntoView({ behavior: SMOOTH(), block: 'start' }); }
});
// Money in the MSP's currency, or in the currency the source bills in (Anthropic:
// USD). With no currency set, a plain number: never a guessed symbol.
const fmtMoney = (v, cur) => {
  const n = +v; if (!Number.isFinite(n)) return '–';
  if (cur && /^[A-Z]{3}$/.test(cur)) { try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n); } catch {} }
  return n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
// A seat price as typed: "12.50", "12,50", "1 234,50", "1,234.50", "€18". A number, or null if it isn't one.
// Keep in step with parsePrice in src/main/validate.js.
function parsePrice(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  let s = String(v ?? '').replace(/[\s\u00a0£€$]/g, '');
  if (!s) return null;
  s = s.replace(/,(?=\d{1,2}$)/, '.');
  s = s.replace(/[.,](?=\d{3}(\D|$))/g, '');
  return /^\d+(\.\d{1,4})?$/.test(s) ? +s : null;
}
// What the MSP sells a seat for: this client's own price (settings.clientPrices), else the MSP's list, else null (unknown).
// Keep in step with priceMap in src/main/qbr/engine.js.
function sellPrice(s, envId, product) {
  const own = (o, k) => (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null), mine = parsePrice(own(own(s && s.clientPrices, String(envId)), product));
  return mine != null ? mine : parsePrice(own(s && s.prices, product));
}
const mspCurrency = () => ((typeof SETTINGS !== 'undefined' && SETTINGS && SETTINGS.defaults) || {}).currency || '';
const cleanErr = e => String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// Standalone snapshot: inline the CSS and any page images, drop the scripts and buttons. The top bar has no logo image
// any more (the "Powered by" mark is text), so nothing here may assume one exists.
async function exportPage() {
  const css = [...document.styleSheets].map(s => { try { return [...s.cssRules].map(r => r.cssText).join('\n'); } catch { return ''; } }).join('\n');
  const doc = document.documentElement.cloneNode(true);
  doc.querySelectorAll('script, link[rel=stylesheet], meta[http-equiv], #themeSw, #presentBtn, #swKbd, .shell-search, .shell-powered, .page-acts, #cmdk, #drawer, .nav-open-btn, .skip, .no-print').forEach(n => n.remove());
  // Images that point at app files (not data: URIs) won't load from a saved file: inline them, or drop them if they can't be.
  doc.querySelectorAll('img[src]:not([src^="data:"])').forEach(n => {
    const live = [...document.images].find(i => i.getAttribute('src') === n.getAttribute('src') && i.complete && i.naturalWidth);
    if (!live) { n.remove(); return; }
    try { const c = document.createElement('canvas'); c.width = live.naturalWidth; c.height = live.naturalHeight; c.getContext('2d').drawImage(live, 0, 0); n.setAttribute('src', c.toDataURL('image/png')); } catch { n.remove(); }
  });
  const head = doc.querySelector('head');
  // The saved file never runs anything: no scripts, no remote loads, only its own styles and embedded images.
  if (head) {
    head.insertAdjacentHTML('afterbegin', `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'">`);
    head.insertAdjacentHTML('beforeend', `<style>${css}</style>`);
  }
  doc.querySelectorAll('a.back').forEach(a => a.remove());
  const saved = await window.portal.exportHtml('<!doctype html>\n' + doc.outerHTML);
  if (saved) $('statusLine').textContent = `Saved to ${saved}`;
  return saved;
}

// ---------- Risk chips ----------
// One scale wherever Critical / High / Medium / Low appear: Critical solid red, High red tint, Medium amber, Low grey.
const RISK_CHIP = {
  critical: ['r-critical', 'Critical'],
  high: ['r-high', 'High'],
  medium: ['r-medium', 'Medium'],
  low: ['r-low', 'Low'],
};
const riskKey = r => { const k = String(r ?? '').trim().toLowerCase(); return RISK_CHIP[k] ? k : k === 'info' || k === 'informational' || k === 'none' ? 'low' : ''; };
const riskChip = (r, label) => { const k = riskKey(r); return k ? `<span class="chip ${RISK_CHIP[k][0]}">${esc(label != null ? label : RISK_CHIP[k][1])}</span>` : `<span class="chip c-none">${esc(label != null ? label : r || 'Unknown')}</span>`; };

// Section every page gets for the client's inspectors it has no detailed rules for, built from Liongard's metrics.
const SEV_CHIP = { bad: 'c-crit', warn: 'c-warn' };
function moreSection(more, ctx) {
  if (!more) return '';
  if (more.error) return `<div class="card flag warn more msp"><h3>Other inspectors</h3><p>Couldn’t read Liongard metrics for this client: ${esc(more.error)}</p></div>`;
  const has = more.findings.length || more.expiries.length || more.drift.length || (more.facts || []).length;
  const head = `<h3>${esc(more.title)}</h3><p class="sub">${more.tools.length ? `Read from Liongard’s metrics for ${more.tools.map(esc).join(', ')}.` : 'This client has no other inspectors that feed this page.'}${more.blind.length ? ` <b class="msp">${more.blind.length} of them aren’t returning fresh data</b><span class="msp"> (${more.blind.slice(0, 4).map(esc).join(', ')}), so problems there won’t show.</span>` : ''}</p>`;
  if (!has) return `<div class="card more">${head}${more.tools.length ? '<p>Nothing to report from these inspectors.</p>' : ''}</div>`;
  const findings = more.findings.length ? `<div class="tw"><table><thead><tr><th>Severity</th><th>What Liongard reports</th><th class="c">Value</th><th>Where</th></tr></thead><tbody>${more.findings.map(f => `<tr><td><span class="chip ${SEV_CHIP[f.sev]}">${f.sev === 'bad' ? 'Problem' : 'Review'}</span></td><td class="wrap">${esc(f.label)}${f.list && f.list.length ? `<details><summary class="sub">Show ${f.list.length}</summary><div class="sub">${f.list.map(x => esc(typeof x === 'string' ? x : JSON.stringify(x))).join('<br>')}</div></details>` : +f.value > 0 && f.metric && f.systemDetailId ? `<div><button type="button" class="linkbtn mi-look no-print" data-m="${esc(f.metric)}" data-sd="${esc(f.systemDetailId)}" data-t="${esc(f.label)}" data-s="${esc(`${f.system} · ${f.inspector}`)}">Show which ones →</button></div>` : ''}</td><td class="c mono">${esc(f.value)}</td><td class="wrap">${toolIcon(f.inspector)}${ctx && f.systemId ? lgA(LG.system(ctx, f.systemId, f.systemDetailId), esc(f.system), 'Open this system in Liongard') : esc(f.system)}<div class="sub" style="margin:0">${esc(f.inspector)}</div></td></tr>`).join('')}</tbody></table></div>` : '';
  const exp = more.expiries.length ? `<h4>Renewal dates</h4><div class="tw"><table><thead><tr><th>Date</th><th class="c">Days</th><th>What</th><th>Where</th></tr></thead><tbody>${more.expiries.map(e => `<tr><td class="num">${fmtDate(e.date, true)}</td><td class="c mono"><span class="chip ${e.days < 0 ? 'c-crit' : e.days <= 90 ? 'c-warn' : 'c-none'}">${e.days < 0 ? `${agoText(-e.days)}` : `${e.days}`}</span></td><td class="wrap">${esc(e.label)}</td><td class="wrap">${toolIcon(e.inspector)}${esc(e.system)}<div class="sub" style="margin:0">${esc(e.inspector)}</div></td></tr>`).join('')}</tbody></table></div>` : '';
  const drift = more.drift.length ? `<h4>Version drift</h4><ul class="plain">${more.drift.map(d => `<li><span><b>${esc(d.inspector)}: ${esc(d.label)}</b> differs across devices. ${d.values.map(v => `${esc(v.value)} on ${v.systems.map(esc).join(', ')}`).join('; ')}.</span></li>`).join('')}</ul>` : '';
  const facts = (more.facts || []).length ? `<h4>Key values</h4><div class="two even">${more.facts.map(x => `<div class="card"><b>${esc(x.system)}</b><span class="sub" style="margin:0">${esc(x.inspector)}</span><div class="kv">${x.rows.map(r => `<span>${esc(r.n)}</span><span class="mono">${esc(r.v)}</span>`).join('')}</div></div>`).join('')}</div>` : '';
  return `<div class="card more">${head}${findings}${exp}${drift}${facts}</div>`;
}

// ---------- Times ----------
// Shown in UTC (Liongard's own timestamps) or this computer's time zone; the choice is remembered on this machine.
const tzPref = () => { try { return localStorage.getItem('tz') || 'utc'; } catch { return 'utc'; } };
function fmtWhen(iso) {
  const d = new Date(iso); if (isNaN(d)) return '';
  const local = tzPref() === 'local';
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...(local ? {} : { timeZone: 'UTC' }) }) + (local ? '' : ' UTC');
}

// ---------- Links ----------
// Into Liongard (formats confirmed in the Liongard UI, Oct 2026) and between pages of this app.
const LG = {
  base: ctx => `https://${ctx.instance}.app.liongard.com`,
  system: (ctx, sysId, sdId, tab) => sysId && sdId ? `${LG.base(ctx)}/environment/${ctx.envId}/dataprint/${sysId}/${sdId}${tab ? `?tab=${tab}` : ''}` : null,
  launchpoint: (ctx, inspectorId, lpId) => inspectorId && lpId ? `${LG.base(ctx)}/admin/inspector/${inspectorId}/launchpoint/${lpId}` : null,
  device: (ctx, id) => id ? `${LG.base(ctx)}/environment/${ctx.envId}?tab=cyber-asset-inventory&view=devices&sourceTab=Inventory&expandedDeviceViewQuery=${encodeURIComponent(id)}` : null,
  identity: (ctx, id) => id ? `${LG.base(ctx)}/environment/${ctx.envId}?tab=cyber-asset-inventory&view=identities-and-accounts&sourceTab=Inventory&expandedIdentityViewQuery=${encodeURIComponent(id)}` : null,
  alert: (ctx, id) => id ? `${LG.base(ctx)}/environment/${ctx.envId}?tab=overview&view=alerts&alertId=${encodeURIComponent(id)}` : null,
  alerts: ctx => `${LG.base(ctx)}/environment/${ctx.envId}?tab=overview&view=alerts`,
};
const EXT_ICON = '<svg class="ext" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const lgA = (url, label, what = 'Open in Liongard') => url ? `<a class="lg" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(what)}">${label}${EXT_ICON}</a>` : label;
// Arrow links ("Wallboard →", "↗") only move between pages: Present hides them (.xp-go). Links whose label is content stay, inert.
const pageA = (id, q, label, what) => `<a class="xp${/(→|↗)\s*$/.test(String(label)) ? ' xp-go' : ''}" href="panel.html?id=${id}${q ? `&q=${encodeURIComponent(q)}` : ''}" title="${esc(what || 'Open in this app')}">${label}</a>`;
// The best Liongard link for a reference object ({systemId, systemDetailId, deviceId, identityId, alertId, lpId, inspectorId}).
function lgFor(ctx, r, tab) {
  return LG.device(ctx, r.deviceId) || LG.identity(ctx, r.identityId) || LG.alert(ctx, r.alertId) || LG.system(ctx, r.systemId, r.systemDetailId, tab) || LG.launchpoint(ctx, r.inspectorId, r.lpId);
}

// ---------- CSV ----------
// Names, hostnames and DNS records come from the client's tenant: a cell that starts like a formula (= + - @) is
// prefixed with ' so Excel shows it as text instead of running it. Plain numbers (-5, +3%) are left alone.
const csvCell = v => {
  let s = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (/^[=+\-@\t\r]/.test(s) && !/^[-+]?\d[\d,]*(\.\d+)?%?$/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
function tableCsv(table) {
  // Exports what the filters show, including rows only paged out of view (tr.paged); never the "Show more" row or a
  // group heading inside the table (tr.csv-skip), whose label is already a column.
  return [...table.rows].filter(r => !r.classList.contains('more-row') && !r.classList.contains('csv-skip') && (!r.closest('tr.detail') && (r.offsetParent !== null || r.classList.contains('paged')) || r.parentElement.tagName === 'THEAD'))
    .map(r => [...r.cells].map(c => csvCell(c.dataset.csv ?? (c.innerText || c.textContent.trim()))).join(',')).join('\n');   // a column hidden by the Columns menu has no innerText: its text still exports
}
// Adds a "CSV" button above every table on the page.
function addCsvButtons(root, baseName) {
  root.querySelectorAll('.tw:not(.no-csv) > table').forEach((t, i) => {
    const tw = t.parentElement; if (tw.previousElementSibling && tw.previousElementSibling.classList.contains('csvbar')) return;
    const h = (tw.closest('.card') && tw.closest('.card').querySelector('h3')) || [...root.querySelectorAll('h3')].filter(x => x.compareDocumentPosition(tw) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
    const label = (h ? h.textContent : `table-${i + 1}`).trim();
    tw.insertAdjacentHTML('beforebegin', `<div class="csvbar"><button type="button" class="btn ghost sm" data-csv-i="${i}">CSV</button></div>`);
    // Table standard: the row count ("53 devices") joins the CSV button's row, right above the table.
    const bar = tw.previousElementSibling, cnt = bar.previousElementSibling;
    if (cnt && cnt.matches('p.sub[id]') && /Count$/.test(cnt.id)) bar.prepend(cnt);
    tw.previousElementSibling.querySelector('button').addEventListener('click', async () => {
      const saved = await window.portal.exportCsv({ name: `${baseName}-${label}`.replace(/[^\w-]+/g, '-').slice(0, 80), csv: tableCsv(t) });
      if (saved) $('statusLine').textContent = `Saved ${saved}`;
    });
  });
}

// ---------- Table standard ----------
// Columns menu: a table with data-cols-off="6 7 8" starts with those columns hidden and gets a "Columns (7 of 10)" menu
// beside its CSV button; the choice is remembered on this computer per page and table. Hidden cells keep their text, so
// the CSV still has every column (tableCsv), and the full PDF prints them all.
const colKey = t => `lg-cols:${(document.body && document.body.dataset.page) || ''}:${t.id}`;
function addColumnMenus(root) {
  root.querySelectorAll('table[data-cols-off][id]').forEach(t => {
    const tw = t.closest('.tw'), bar = tw && tw.previousElementSibling;
    if (!bar || !bar.classList.contains('csvbar') || bar.querySelector('.colmenu')) return;
    let off; try { off = JSON.parse(localStorage.getItem(colKey(t)) || 'null'); } catch { off = null; }
    if (!Array.isArray(off)) off = t.dataset.colsOff.split(/\s+/).filter(Boolean).map(Number);
    const apply = () => { t.dataset.off = off.map(n => `c${n}`).join(' '); paint(); };
    const d = document.createElement('details'); d.className = 'colmenu no-print';
    const names = () => [...((t.tHead && t.tHead.rows[0] && t.tHead.rows[0].cells) || [])].map(c => c.textContent.trim());
    const paint = () => { const n = names().length; d.querySelector('summary').textContent = `Columns (${n - off.filter(x => x <= n).length} of ${n})`; };
    d.innerHTML = '<summary class="btn ghost sm" aria-label="Choose columns"></summary><div class="cm-list" role="group" aria-label="Columns to show"></div>';
    d.addEventListener('toggle', () => { if (!d.open) return; d.querySelector('.cm-list').innerHTML = names().map((h, i) => `<label><input type="checkbox" data-c="${i + 1}"${off.includes(i + 1) ? '' : ' checked'}${i === 0 ? ' disabled' : ''}> ${esc(h || `Column ${i + 1}`)}</label>`).join(''); });
    d.addEventListener('change', e => { const c = +e.target.dataset.c; if (!c) return; off = e.target.checked ? off.filter(x => x !== c) : [...off, c]; try { localStorage.setItem(colKey(t), JSON.stringify(off)); } catch {} apply(); });
    document.addEventListener('click', e => { if (d.open && !d.contains(e.target)) d.open = false; });
    bar.insertBefore(d, bar.querySelector('button[data-csv-i]'));
    apply();
  });
}
// Numbers and dates right-aligned: a column whose filled body cells are all numbers, money, percentages or short dates
// gets .r on its header and cells. Runs again whenever a table is redrawn (filters, Show more).
const NUMISH = /^[-−+]?[£$€]?\s?\d[\d,. ]*(%|\s?(d|days?))?$|^\d{1,2} [A-Z][a-z]{2,4}( \d{4})?$|^[-–—]$/;
function alignNumCols(root) {
  root.querySelectorAll('.tw > table').forEach(t => {
    const head = t.tHead && t.tHead.rows[0]; if (!head) return;
    const body = [...t.tBodies].flatMap(b => [...b.rows]).filter(r => r.cells.length === head.cells.length);
    if (!body.length) return;
    [...head.cells].forEach((th, i) => {
      const vals = body.map(r => r.cells[i]).filter(c => c && c.textContent.trim());
      const num = vals.length && vals.every(c => NUMISH.test(c.textContent.trim())) && vals.some(c => /\d/.test(c.textContent));
      if (!num || th.classList.contains('r')) return;
      th.classList.add('r'); body.forEach(r => r.cells[i] && r.cells[i].classList.add('r'));
    });
    // One-line tables: a cell cut short shows its full text on hover.
    if (t.classList.contains('t1')) body.forEach(r => [...r.cells].forEach(c => { if (!c.title && c.scrollWidth > c.clientWidth + 1) c.title = c.textContent.replace(/\s+/g, ' ').trim(); }));
  });
}
function watchTables(root) {
  if (!root || root._tblObs || typeof MutationObserver === 'undefined') return;
  let q = 0;
  root._tblObs = new MutationObserver(() => { if (q) return; q = requestAnimationFrame(() => { q = 0; alignNumCols(root); }); });
  root._tblObs.observe(root, { childList: true, subtree: true });
}

// Text colour that reads on a brand colour: whichever of near-black or white has the higher contrast (WCAG luminance).
function inkOn(hex) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return (L + 0.05) / 0.05 > 1.05 / (L + 0.05) ? '#111111' : '#ffffff';
}
// ---------- PDF ----------
// mode 'full' prints everything (details opened); 'exec' prints the summary only (anything marked .tech is left out).
async function exportPdf(mode, title, kicker) {
  const body = document.body, opened = [];
  document.querySelectorAll('details:not([open])').forEach(d => { if (mode === 'full' && !d.closest('.no-print') && !d.classList.contains('screen-only')) { d.open = true; opened.push(d); } });
  const hidden = [];
  if (mode === 'full') document.querySelectorAll('tr.detail[hidden]:not(.screen-only)').forEach(r => { r.hidden = false; hidden.push(r); });   // .screen-only: too long to print (offered as CSV)
  const theme = document.documentElement.getAttribute('data-theme');
  document.documentElement.setAttribute('data-theme', 'light');   // reports always print light
  const htmlBg = document.documentElement.style.background; document.documentElement.style.background = '#fff';
  body.classList.add('printing', mode === 'exec' ? 'print-exec' : mode === 'review' ? 'print-review' : 'print-full');
  // Executive summary: a section whose tables are all left out prints nothing, not a heading over an empty space.
  const skipped = [];
  if (mode === 'exec') document.querySelectorAll('.psec').forEach(sec => {
    const b = sec.querySelector('.psec-body');
    const shows = b && [...b.children].some(c => !(c.matches('p.sub') || c.classList.contains('sr-only')) && getComputedStyle(c).display !== 'none');
    if (!shows) { sec.classList.add('print-skip'); skipped.push(sec); }
  });
  const cover = document.getElementById('printCover');
  // the MSP's own logo (Settings › Your MSP) on every cover, and the Liongard text mark.
  let brand = null; try { brand = ((await window.portal.settings()) || {}).branding || null; } catch {}
  const logo = brand && typeof brand.logo === 'string' && /^data:image\/(png|jpeg|svg\+xml|webp);/.test(brand.logo) ? brand.logo : '';
  // Report branding (as in Compliance Reports): the MSP's colour on the cover rule and kicker, who prepared it, the
  // client's own logo beside the MSP's, and the MSP's disclaimer at the end of the report.
  const envId = (typeof SETTINGS !== 'undefined' && SETTINGS && SETTINGS.env && SETTINGS.env.ID) || '';
  const okImg = v => typeof v === 'string' && /^data:image\/(png|jpeg|svg\+xml|webp);/.test(v);
  const clientLogo = brand && brand.clientLogos && okImg(brand.clientLogos[envId]) ? brand.clientLogos[envId] : '';
  const color = brand && /^#[0-9a-f]{6}$/i.test(brand.color || '') ? brand.color : '';
  const pb = brand && brand.preparedBy && brand.preparedBy.name ? `${brand.preparedBy.name}${brand.preparedBy.role ? `, ${brand.preparedBy.role}` : ''}` : '';
  if (cover) {
    cover.classList.toggle('has-logo', !!(logo || clientLogo));
    if (color) { cover.style.setProperty('--brand', color); cover.style.setProperty('--brand-ink', inkOn(color)); } else { cover.style.removeProperty('--brand'); cover.style.removeProperty('--brand-ink'); }
    cover.classList.toggle('branded', !!color);
    cover.innerHTML = `<div class="pc-k">${esc(kicker || (mode === 'exec' ? 'Executive summary' : mode === 'review' ? 'For client sign-off' : 'Technical report'))}</div><h1>${esc(title)}</h1><p>${esc(document.getElementById('portalTitle').textContent.replace(/ portal$/, ''))} · prepared ${brand && brand.name ? `by ${esc(brand.name)} ` : ''}${fmtDate(new Date().toISOString(), true)} · ${esc(dataAsAt(document.body.dataset.pulled) || $('statusLine').textContent)}</p>${mode === 'review' && document.querySelector('.sb-partial') ? `<p class="pc-partial">${esc(document.querySelector('.sb-partial').dataset.printText)}</p>` : ''}${pb ? `<p class="pc-pb">Prepared by ${esc(pb)}</p>` : ''}${logo || clientLogo ? `<div class="pc-logos">${clientLogo ? `<img class="pc-logo pc-client" src="${esc(clientLogo)}" alt="Client logo">` : ''}${logo ? `<img class="pc-logo" src="${esc(logo)}" alt="${esc((brand && brand.name) || 'Logo')}">` : ''}</div>` : ''}<p class="pc-by">Powered by Liongard’s <em>Data Lake</em></p>`;
  }
  // Client wording: an element with data-print-text prints that text instead ("Couldn't read" → "Not assessed").
  const swapped = [...document.querySelectorAll('[data-print-text]')].map(el => { const html = el.innerHTML; el.textContent = el.dataset.printText; return [el, html]; });
  let disc = null;
  if (brand && brand.disclaimer) {
    // review-only too: "For client sign-off" PDFs hide every #panelBody child that isn't, and
    // those are the documents that most need the MSP's wording. .print-disclaimer shows it in every other mode.
    disc = document.createElement('div'); disc.className = 'print-disclaimer review-only';
    disc.innerHTML = `<h4>${esc(brand.name ? `About this report from ${brand.name}` : 'About this report')}</h4>${String(brand.disclaimer).split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}`;
    (document.getElementById('panelBody') || document.querySelector('main') || document.body).appendChild(disc);
  }
  try {
    const env = (document.getElementById('portalTitle').textContent || '').replace(/ portal$/, '');
    const saved = await window.portal.exportPdf({ name: `${env}-${title}${mode === 'review' ? '' : `-${mode === 'exec' ? 'summary' : 'report'}`}`, landscape: mode !== 'exec' });   // full reports have wide tables
    if (saved) $('statusLine').textContent = `Saved ${saved}`;
  } finally {
    body.classList.remove('printing', 'print-exec', 'print-full', 'print-review');
    if (theme) document.documentElement.setAttribute('data-theme', theme); else document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.background = htmlBg;
    opened.forEach(d => { d.open = false; }); hidden.forEach(r => { r.hidden = true; });
    skipped.forEach(sec => sec.classList.remove('print-skip'));
    if (disc) disc.remove();
    swapped.forEach(([el, html]) => { el.innerHTML = html; });
  }
}

// ---------- Data age ----------
// "40 days ago", but "6.8 years ago" once it's past a year (QA: "2466 days ago" was hard to read).
const agoText = d => d >= 365 ? `${(d / 365).toFixed(1).replace(/\.0$/, '')} year${d < 383 ? '' : 's'} ago` : `${d} day${d === 1 ? '' : 's'} ago`;

// ---------- Tool icons (as in Liongard's Asset Inventory) ----------
// Each inspector's icon, fetched once by the main process and handed over as data: URIs. toolIcon("SentinelOne") gives the
// small icon; names that are a little different from the inspector's ("CrowdStrike" → "CrowdStrike EDR") still match.
let TOOL_ICONS = {};
const iconsLoaded = (window.portal && window.portal.icons ? window.portal.icons() : Promise.resolve({})).then(m => { TOOL_ICONS = m || {}; }).catch(() => {});
// Names that aren't an inspector: Defender is reported by the Windows agent (Windows Security Center), so it shows that icon.
const ICON_ALIAS = { 'microsoft defender': 'windows workstation', 'defender': 'windows workstation', 'windows security center': 'windows workstation', 'liongard inventory': '', 'm365': 'microsoft 365', 'office 365': 'microsoft 365', 'intune': 'microsoft 365' };
function toolIconSrc(name) {
  let n = String(name || '').toLowerCase().replace(/\s*\(.*\)\s*$/, '').trim();
  if (!n) return '';
  if (n in ICON_ALIAS) n = ICON_ALIAS[n];
  if (!n) return '';
  if (TOOL_ICONS[n]) return TOOL_ICONS[n];
  // "CrowdStrike" → "crowdstrike edr"; "Datto RMM agent" → "datto rmm": the longest alias that one name starts with.
  const keys = Object.keys(TOOL_ICONS);
  const k = keys.filter(a => a.startsWith(n + ' ') || n.startsWith(a + ' ')).sort((a, b) => b.length - a.length)[0];
  return k ? TOOL_ICONS[k] : '';
}
const toolIcon = name => { const src = toolIconSrc(name); return src ? `<img class="ti" src="${src}" alt="" aria-hidden="true" title="${esc(name)}">` : ''; };
// Icon + name, e.g. in "Protection" cells: toolName("SentinelOne") → [icon] SentinelOne
const toolName = (name, label) => `<span class="tn">${toolIcon(name)}${label != null ? label : esc(name)}</span>`;

// ---------- Pages and the side menu: shell.js (Shell), loaded before this file ----------
// The page list, icons and the menu moved to shell.js so the Compliance reports
// section can draw the same shell. The old names stay as aliases for the launcher, panel.js and chrome.js.
const { ICONS, svg, GROUPS, NAV_GROUPS, CC_NAV, pageHref } = Shell;
let NAV_ENV = null;
// The side menu, drawn by Shell.nav with this page's state: "This client" opens the client picker (pick here, not in
// the top bar) when there's a key and the page isn't presenting; status dots come from chrome.js decorateNav.
function paintNav(current, ready = true) {
  return Shell.nav(current, {
    ready, env: NAV_ENV,
    pickClient: h => { if (typeof openCmd === 'function' && typeof CH !== 'undefined' && CH.s && CH.s.hasKey && !chPresenting()) { openCmd('clients', h); return true; } return false; },
    decorate: () => { if (typeof decorateNav === 'function') decorateNav(); },   // status dots and the Action plan count, from cached models only
  });
}
// The footer line ("Powered by Liongard's Data Lake") on every Ops page.
if (typeof document !== 'undefined' && document.body) Shell.footer();

// ---------- Modal focus (a11y 6, 12): the page behind a drawer or the command bar is inert, and closing it puts focus
// back on whatever opened it. A drawer that replaces another (Compliance drill-down crumbs) keeps the first invoker.
let MODAL = null;
function modalOn(root) {
  if (!root || typeof document === 'undefined') return;
  const from = MODAL ? MODAL.from : document.activeElement;
  modalOff(false);
  const off = [...document.body.children].filter(n => n !== root && !n.contains(root) && n.tagName !== 'SCRIPT' && !n.inert);
  off.forEach(n => { n.inert = true; });
  MODAL = { root, from, off };
}
function modalOff(restore = true) {
  if (!MODAL) return false;
  MODAL.off.forEach(n => { n.inert = false; });
  const f = MODAL.from; MODAL = null;
  if (restore && f && f.isConnected && f !== document.body && typeof f.focus === 'function') { f.focus(); return true; }
  return false;
}

// ---------- KPI pop-out: the rows behind a number ----------
// Views give kpiItems: { 'KPI label': (m, ctx) => [{ t, d, url, page, q, sev }] }. Tiles with items become clickable.
function wireKpis(view, m, ctx) {
  const map = view.kpiItems || {};
  document.querySelectorAll('.kpi[data-k]').forEach(el => {
    const key = Object.keys(map).find(k => el.dataset.k === k || el.dataset.k.startsWith(k));   // labels like "Spend (14 days reported)" match by prefix
    const fn = key && map[key]; if (!fn) return;
    el.classList.add('clickable'); el.tabIndex = 0; el.setAttribute('role', 'button'); el.title = 'Show what\u2019s behind this number';
    const go = () => { let items = []; try { items = fn(m, ctx) || []; } catch (err) { console.error(err); } openDrawer(el.dataset.k, el.dataset.s, items, m); };
    el.addEventListener('click', go); el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
}
function openDrawer(title, sub, items, m) {
  closeDrawer();
  const d = document.createElement('div'); d.id = 'drawer'; d.className = 'no-print';
  d.innerHTML = `<div class="dr-back"></div><aside class="dr" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="dr-h"><div><h3>${esc(title)}</h3><p class="sub" style="margin:2px 0 0">${esc(sub || '')}</p></div><button type="button" class="btn ghost sm" id="drClose" aria-label="Close">Close</button></div>
    <div class="dr-tools"><input id="drQ" placeholder="Search ${items.length} item${items.length === 1 ? '' : 's'}" autocomplete="off" aria-label="Search"><button type="button" class="btn ghost sm" id="drCsv">CSV</button></div>
    <ul class="plain dr-list" id="drList"></ul></aside>`;
  document.body.append(d);
  modalOn(d);
  const draw = q => {
    const rows = items.filter(i => !q || `${i.t} ${i.d || ''}`.toLowerCase().includes(q));
    $('drList').innerHTML = rows.map(i => `<li class="${i.sev ? `dr-${i.sev}` : ''}"><div><b>${i.url ? lgA(i.url, esc(i.t)) : esc(i.t)}</b>${i.page ? ` ${pageA(i.page, i.q || i.t, '↗', 'Open in this app')}` : ''}${i.d ? `<div class="sub" style="margin:2px 0 0">${esc(i.d)}</div>` : ''}</div></li>`).join('')
      || `<li class="sub">${items.length ? 'Nothing matches.' : 'Nothing behind this number.'}</li>`;
  };
  draw('');
  $('drQ').addEventListener('input', e => draw(e.target.value.trim().toLowerCase()));
  $('drClose').addEventListener('click', closeDrawer); d.querySelector('.dr-back').addEventListener('click', closeDrawer);
  $('drCsv').addEventListener('click', async () => {
    const csv = ['Item,Detail', ...items.map(i => [i.t, i.d || ''].map(csvCell).join(','))].join('\n');
    const saved = await window.portal.exportCsv({ name: `${(m && m.environment && m.environment.Name) || 'portal'}-${title}`.replace(/[^\w-]+/g, '-').slice(0, 80), csv });
    if (saved) $('statusLine').textContent = `Saved ${saved}`;
  });
  setTimeout(() => $('drQ').focus(), 30);
}
// Open one client's page from a cross-client view (All clients). pageA() and the status buttons act on the client
// that's currently selected, so this makes the client current first, then goes to the page; `from=cc` puts
// "All clients" in that page's breadcrumb. The client must be one in this instance's list.
const CLIENT_PAGES = /^[a-z-]{2,20}$/;
async function openClientPage(env, page, q) {
  if (!env || !Number.isInteger(+env.ID) || +env.ID <= 0 || !CLIENT_PAGES.test(String(page || ''))) return;
  await window.portal.selectEnvironment({ ID: +env.ID, Name: String(env.Name || '') });   // the page's top bar then adds it to recent clients
  location.href = `panel.html?id=${page}&from=cc${q ? `&q=${encodeURIComponent(q)}` : ''}`;
}
function closeDrawer() { const d = document.getElementById('drawer'); if (d) { d.remove(); modalOff(); } }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });

// ---------- Pop-out tiles (details.pt) ----------
// One open at a time; the pop-out flips to the left near the window's right edge; Esc or a click elsewhere closes it.
document.addEventListener('toggle', e => {
  const d = e.target;
  if (!(d instanceof HTMLDetailsElement) || !d.classList.contains('pt') || !d.open || document.body.classList.contains('printing')) return;
  document.querySelectorAll('details.pt[open]').forEach(o => { if (o !== d) o.open = false; });
  const pop = d.querySelector('.pt-pop'); if (!pop) return;
  pop.classList.remove('flip');
  if (pop.getBoundingClientRect().right > window.innerWidth - 16) pop.classList.add('flip');
}, true);
document.addEventListener('click', e => {
  if (document.body.classList.contains('printing') || e.target.closest('details.pt')) return;
  document.querySelectorAll('details.pt[open]').forEach(o => { o.open = false; });
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const open = document.querySelector('details.pt[open]');
  if (open) { open.open = false; open.querySelector('summary').focus(); }
});

// "Show which ones" on a metric that only reports a number: Liongard's own query for it, run without the count, lists the items.
document.addEventListener('click', async e => {
  const b = e.target.closest('.mi-look'); if (!b) return;
  const label = b.textContent; b.disabled = true; b.textContent = 'Asking Liongard…';
  try {
    const r = await window.portal.metricItems({ metric: b.dataset.m, systemDetailId: +b.dataset.sd });
    openDrawer(b.dataset.t, r.error ? b.dataset.s : `${b.dataset.s} · from Liongard query ${r.query}`,
      r.error ? [{ t: 'Not available', d: r.error, sev: 'info' }] : r.items.map(t => ({ t })), null);
  } catch (err) { openDrawer(b.dataset.t, b.dataset.s, [{ t: 'Couldn’t read this from Liongard', d: cleanErr(err), sev: 'info' }], null); }
  finally { b.disabled = false; b.textContent = label; }
});

// ---------- Long pages: one tab per section ----------
// Every top-level heading (an <h3> directly in the page body) becomes a section, and a row of tabs shows one section at
// a time instead of a long scroll. There is no Summary tab: the status band and any warning
// cards stay above the tabs, always visible, and the first tab is the work itself. A page opened from the menu starts on
// its first tab; ?tab=<id> picks another, and a redraw on the same page (Refresh, time zone) keeps the tab you were on.
// PDFs and Present print every section in order.
const OPEN_TAB = {};   // this page's open tab, for this visit only
const STAYS_ON_TOP = n => n.nodeType === 1 && (n.matches('[data-band], .flag, .review-only, .keep-top'));
function sectionize(root, pageId) {
  const all = [...root.children].filter(el => el.tagName === 'H3');
  // <h3 data-tab="Posture"> names its tab; <h3 data-with> joins the tab before it and keeps its heading there. Links to a
  // joined section ("tab:over-time") still work: they open its tab and scroll to it.
  const heads = all.filter((h, i) => !i || !h.hasAttribute('data-with'));
  if (heads.length < 2) return;
  // Anything else above the first heading (a cross-reference line, a month label) opens the first tab.
  const lead = [];
  for (let n = root.firstChild; n && n !== heads[0]; n = n.nextSibling) if (!STAYS_ON_TOP(n)) lead.push(n);
  const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'section';
  const secs = heads.map(h => {
    const sec = document.createElement('section'); sec.className = `psec${h.classList.contains('msp') ? ' msp' : ''}`; sec.dataset.id = slug(h.textContent);   // an internal section stays internal in Present
    sec.id = `sec-${sec.dataset.id}`;
    const body = document.createElement('div'); body.className = 'psec-body';
    h.before(sec);
    let n = h.nextSibling;
    // Print-only blocks (.review-only) stay at the top level: print-review hides everything else at that level.
    while (n && !(n.nodeType === 1 && n.tagName === 'H3' && heads.includes(n))) { const next = n.nextSibling; if (!(n.nodeType === 1 && n.classList.contains('review-only'))) body.append(n); n = next; }
    h.style.marginTop = '';
    h.classList.add('psec-h');
    // The tab names the section on screen; the heading stays for print, and on screen when it holds its own controls.
    if (h.querySelector('a,button,input,select')) h.classList.add('psec-h-ctl');
    sec.setAttribute('role', 'tabpanel'); sec.setAttribute('aria-labelledby', `${sec.id}-tab`); sec.tabIndex = 0;
    sec.append(h, body);
    return sec;
  });
  if (lead.length) secs[0].querySelector('.psec-body').prepend(...lead);
  const joined = new Map();   // slug → [section id, heading]
  for (const h of all) if (!heads.includes(h)) { const sec = h.closest('.psec'); if (sec) { h.classList.add('psec-sub'); h.setAttribute('role', 'heading'); h.setAttribute('aria-level', '2'); joined.set(slug(h.textContent), [sec.dataset.id, h]); } }
  const bar = document.createElement('div'); bar.className = 'ptabs no-print'; bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', 'Sections of this page');
  bar.innerHTML = secs.map(s => `<button type="button" role="tab" class="ptab" id="${s.id}-tab" aria-controls="${s.id}" data-to="${s.id}">${esc(s.querySelector('.psec-h').dataset.tab || s.querySelector('.psec-h').textContent.trim())}</button>`).join('');
  secs[0].before(bar);
  const tabs = [...bar.children];
  const show = (id, focus) => {
    const sub = joined.get(id); if (sub) { show(sub[0], focus); sub[1].scrollIntoView({ behavior: SMOOTH(), block: 'start' }); return; }
    const i = Math.max(0, secs.findIndex(s => s.dataset.id === id));
    secs.forEach((s, j) => s.classList.toggle('off', j !== i));
    tabs.forEach((t, j) => { t.setAttribute('aria-selected', String(j === i)); t.tabIndex = j === i ? 0 : -1; });
    if (focus) tabs[i].focus();
    OPEN_TAB[pageId] = secs[i].dataset.id;
    if (bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: 'start' });   // a new tab starts at its top
  };
  show(OPEN_TAB[pageId] || new URLSearchParams(location.search).get('tab') || secs[0].dataset.id);
  bar.addEventListener('click', e => { const t = e.target.closest('[data-to]'); if (t) show(t.dataset.to.slice(4)); });
  bar.addEventListener('keydown', e => {
    const i = tabs.indexOf(document.activeElement); if (i < 0) return;
    const n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key]; if (n == null) return;
    e.preventDefault(); show(secs[(n + tabs.length) % tabs.length].dataset.id, true);
  });
  root._showSection = show;
}
// Something on the page points at an element in another tab (a chart click, a ?q= search box): open that tab first.
function showSectionOf(el) {
  const sec = el && el.closest('.psec'), root = sec && sec.parentElement;
  if (sec && sec.classList.contains('off') && root && root._showSection) root._showSection(sec.dataset.id);
}

// ---------- Remediation list (Compliance drill-down items), shown on Compliance and the Action plan ----------
// Each item is one person, device, domain or firewall to fix. Status is the MSP's; `state` adds what Liongard's data says.
const REM_STATE = { open: ['bad', 'Still found'], progress: ['bad', 'Still found'], awaiting: ['warn', 'Awaiting next pull'], verified: ['ok', 'Verified fixed'], fixed: ['ok', 'No longer found'], reopened: ['bad', 'Reopened: still found'] };
const REM_WHY = { open: 'Liongard’s latest data still finds this', progress: 'Liongard’s latest data still finds this', awaiting: 'Waiting for the next data pull to confirm', verified: 'Marked done, and Liongard no longer finds it', fixed: 'Liongard no longer finds it (nobody marked it done)', reopened: 'Marked done, but Liongard’s newer data still finds it' };
function remTableHtml(list, ctx) {
  if (!list.length) return '<p class="sub">Nothing on the remediation list yet. On Compliance at a glance, click a heat map cell, a radar area or a matrix row, then use “+ Remediation list” on the people, devices or network gear that need fixing.</p>';
  return `<div class="tw"><table class="rem-t"><thead><tr><th>Item</th><th>Problem</th><th>Severity</th><th>Owner</th><th>Due</th><th>Status</th><th>Liongard says</th></tr></thead><tbody>${list.map(r => {
    const st = REM_STATE[r.state] || REM_STATE[r.status] || REM_STATE.open;
    const over = r.due && r.status !== 'done' && r.due < new Date().toISOString().slice(0, 10);
    return `<tr data-rid="${esc(r.id)}">
    <td class="wrap"><span class="cp-kind">${esc(r.kind)}</span> <b>${r.link && ctx ? lgA(lgFor(ctx, r.link), esc(r.t)) : esc(r.t)}</b>${r.d ? `<div class="sub" style="margin:0" title="${esc(r.d)}">${esc(r.d.length > 110 ? `${r.d.slice(0, 108)}…` : r.d)}</div>` : ''}</td>
    <td class="wrap">${esc(r.checkName || r.check)}</td>
    <td data-csv="${esc(r.sev)}"><span class="present-only">${esc(r.sev)}</span><select class="msp" data-rf="sev" aria-label="Severity">${['Critical', 'High', 'Medium', 'Low'].map(s => `<option${s === r.sev ? ' selected' : ''}>${s}</option>`).join('')}</select></td>
    <td data-csv="${esc(r.owner || '')}"><span class="present-only">${esc(r.owner || '')}</span><input class="msp" data-rf="owner" type="text" value="${esc(r.owner || '')}" placeholder="Name" maxlength="80" aria-label="Owner"></td>
    <td data-csv="${esc(r.due || '')}"><span class="present-only">${esc(r.due ? fmtDate(r.due, true) : '')}</span><input class="msp" data-rf="due" type="date" value="${esc(r.due || '')}" aria-label="Due date">${over ? '<div class="sub cp-stale" style="margin:0">Overdue</div>' : ''}</td>
    <td data-csv="${esc({ open: 'Open', progress: 'In progress', done: 'Done' }[r.status])}"><span class="present-only">${esc({ open: 'Open', progress: 'In progress', done: 'Done' }[r.status] || '')}</span><select class="msp" data-rf="status" aria-label="Status">${[['open', 'Open'], ['progress', 'In progress'], ['done', 'Done']].map(([k, l]) => `<option value="${k}"${k === r.status ? ' selected' : ''}>${l}</option>`).join('')}</select></td>
    <td data-csv="${esc(st[1])}"><span class="cp-tag t-${st[0]}" title="${esc(REM_WHY[r.state] || '')}">${esc(st[1])}</span>${r.seenAt ? `<div class="sub" style="margin:2px 0 0">${esc(fmtDate(r.seenAt, true))}</div>` : ''}<div class="no-print"><button type="button" class="linkish" data-rdel>Remove</button></div></td></tr>`; }).join('')}</tbody></table></div>`;
}
// Saves each change straight away; `after` runs once a change is saved (for example to redraw counts).
function wireRemTable(root, after) {
  const save = async (tr, patch) => {
    try { await window.portal.updateRemediation({ id: tr.dataset.rid, ...patch }); if (after) after(); }
    catch (err) { $('statusLine').textContent = `Couldn’t save: ${cleanErr(err)}`; }
  };
  root.addEventListener('change', e => { const el = e.target.closest('[data-rf]'); if (el) save(el.closest('tr'), { [el.dataset.rf]: el.value }); });
  root.addEventListener('click', e => { const b = e.target.closest('[data-rdel]'); if (b) save(b.closest('tr'), { remove: true }); });
}

// ---------- Hide tiles and areas per client ----------
// Any element with data-hide-id gets a small "Hide for this client" button (MSP only, never printed). Hidden ones are left
// off the screen, the PDF and the HTML snapshot for this client only; a line at the foot of the page brings them back.
// Saved on this computer, per Liongard instance and client.
const hideKey = ctx => `lg-hidden:${(ctx && ctx.instance) || ''}|${(ctx && ctx.envId) || ''}`;
const hiddenFor = ctx => { try { const v = JSON.parse(localStorage.getItem(hideKey(ctx)) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 500) : []; } catch { return []; } };
const setHidden = (ctx, list) => { try { localStorage.setItem(hideKey(ctx), JSON.stringify([...new Set(list)].slice(0, 500))); } catch {} };
function wireHide(root, ctx) {
  if (!root) return;
  const els = [...root.querySelectorAll('[data-hide-id]')];
  if (!els.length) return;
  const paint = () => {
    const hid = new Set(hiddenFor(ctx));
    els.forEach(el => el.classList.toggle('user-hidden', hid.has(el.dataset.hideId)));
    const n = els.filter(el => hid.has(el.dataset.hideId));
    let bar = root.querySelector('.hidden-bar');
    if (!n.length) { if (bar) bar.remove(); return; }
    if (!bar) { bar = document.createElement('p'); bar.className = 'hidden-bar sub msp no-print'; root.appendChild(bar); }
    bar.innerHTML = `Hidden for this client: ${n.map(el => esc(el.dataset.hideLabel || el.dataset.hideId)).join(', ')}. <button type="button" class="linkbtn">Show them again</button>`;
    bar.querySelector('button').addEventListener('click', () => { const ids = new Set(els.map(el => el.dataset.hideId)); setHidden(ctx, hiddenFor(ctx).filter(x => !ids.has(x))); paint(); });
  };
  for (const el of els) {
    // Inside a <details>, only the <summary> shows when it's closed, so the button goes there.
    const host = el.tagName === 'DETAILS' ? el.querySelector(':scope > summary') || el : el;
    if (host.querySelector(':scope > .hide-x')) continue;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'hide-x msp no-print'; b.textContent = '×';
    b.title = `Hide ${el.dataset.hideLabel || 'this'} for this client (on screen and in reports)`; b.setAttribute('aria-label', b.title);
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); setHidden(ctx, [...hiddenFor(ctx), el.dataset.hideId]); paint(); });
    b.addEventListener('keydown', e => e.stopPropagation());
    host.prepend(b);
  }
  paint();
}
