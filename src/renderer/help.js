// Help where it's needed: a "?" beside a term that affects what someone does or says to a client, and the QBR builder's
// short tour. Help opens on click, tap or keyboard (never on hover alone), one at a time, and Esc closes it. None of it
// shows while presenting, or reaches a PDF, a saved page or a PowerPoint: everything here is .no-print and hidden in Present.
'use strict';
(function (root, make) { const m = make(root); if (typeof module === 'object' && module.exports) module.exports = m; else Object.assign(root, { Help: m, helpBtn: m.btn }); })(typeof window !== 'undefined' ? window : globalThis, function (root) {
  const e = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // One plain definition per term, used everywhere. Each must match the rule in the code that decides it.
  const TERMS = {
    // Page verdicts (shared.js bandTone) and area states (panels/overview.js)
    act: ['Act now', 'At least one red figure on this page. It usually means something open is critical or high. The Action plan has the fix steps.'],
    review: ['Review', 'Nothing red, but at least one amber figure. Worth looking at, not urgent.'],
    ok: ['All clear', 'Every figure this page checks is fine. It only covers what Liongard can read for this client.'],
    none: ['Not covered', 'No tool of this kind is connected for this client, so nothing was checked. It isn’t a pass.'],
    unread: ['Couldn’t read', 'Liongard has a source for this, but reading it failed. Treat it as unknown. Refresh all may fix it.'],
    managed: ['Managed', 'At least one RMM, MDM, EDR or Liongard agent reports this device. Microsoft Defender on its own doesn’t count.'],
    notseen: ['Not seen', 'The client has this kind of tool, but it doesn’t list this device or doesn’t share its device list. It may be fine: check in the tool itself.'],
    noevidence: ['No evidence', 'Nothing Liongard reads can show this either way. It counts as neither a pass nor a fail.'],
    partial: ['Partial', 'Some of the items checked pass and some don’t, or Liongard can only test part of the control.'],
    // QBR builder
    notchecked: ['Not checked', 'There’s too little data to judge this area. Say so plainly: it isn’t good news or bad news.'],
    raised: ['Nothing raised', 'This area was checked and nothing was found. It covers only what Liongard can see.'],
    improve: ['Improve', 'Something needs work here, but nothing rated High.'],
    confirmed: ['To confirm as managed', 'Devices Liongard has seen that no RMM, MDM, EDR or agent is confirmed to report. Some may be personal, old or already replaced.'],
    notyet: ['Not yet', 'At least one record shows a gap. On an insurance form, the honest answer is no until every record passes.'],
    nogap: ['No gap found', 'Liongard looked and found nothing wrong. That isn’t proof, so check before anyone signs a form.'],
    toconfirm: ['To confirm', 'The data can’t answer this. Find out before the meeting, or say you’ll come back to them.'],
    mostly: ['Mostly there', 'Seven to nine in ten are done. The rest appears under Needs work.'],
    notknown: ['Not known', 'Nothing Liongard can read reports this. It isn’t zero.'],
    severity: ['High, Medium and Low', 'High needs attention soon, and can’t be left out without a reason. The rating starts from the Action plan.'],
    evidence: ['Evidence', 'The records behind a finding: what was found and who or what it affects. It’s for your team and never goes on a slide.'],
    ask: ['Client must approve', 'Tick this for anything that costs money or changes how they work. It moves to the Decisions slide and needs a recorded answer.'],
    budget: ['Budget', 'Blank means there’s no price yet, so the client can ask for a quote but can’t approve it. Enter 0 if it’s included in their service.'],
    gate: ['Why you can’t present yet', 'Each of these could mislead the client or catch you out. Fix it, or record a reason. Reasons are for your team only.'],
    quote: ['Quote first', 'They agree in principle and want a price. Nothing starts, and the item stays open until they approve the cost.'],
    appendix: ['Appendix', 'Detail that comes after the main review, behind its own divider. It’s there if they ask, and it’s in the PDF and PowerPoint too.'],
    goals: ['Why goals matter', 'They open the review with the client’s business instead of problems, and carry on to the next review.'],
    // Compliance reports: the status words, in the exact sentences printed in every report's status legend (Appendix B).
    r_pass: ['PASS', 'Liongard tested this control and every check behind it passed.'],
    r_part: ['IN PART', 'Some checks passed, or Liongard can only test part of this control (on what was tested).'],
    r_fail: ['FAIL', 'At least one check behind this control failed.'],
    r_risk: ['RISK ACCEPTED', 'The control fails; the client accepted the risk until a date. It still counts as a fail.'],
    r_att: ['ATTESTED', 'The client states the control is in place. Not a technical pass; expires after 12 months.'],
    r_await: ['AWAITING ATTESTATION', 'Liongard cannot test this control and no current attestation is recorded.'],
    r_notTested: ['NOT ASSESSED', 'Liongard has no test for this control. A statement or evidence from another source (for example, a Certification Body test) closes it. Never a pass.'],
    r_none: ['NO EVIDENCE', 'Liongard could test this control but had no data for it. Never a pass.'],
    r_aging: ['AGING', 'Modifier: the evidence is 31 to 90 days old.'],
    r_stale: ['STALE', 'Modifier: the evidence is over 90 days old or was never collected.'],
    tiers: ['Recommended, Likely required…', 'How strongly the client’s profile points to a framework, each with its reason. It’s a starting point, not legal advice: confirm what applies with the client.'],
    fwpart: ['Liongard tests part of…', 'How many of this framework’s controls Liongard can evidence with this client’s tools. The rest need the client’s input. No framework is fully tested.'],
    pull: ['Evidence pull', 'One read of this client’s data from Liongard, kept exactly as it was read. A later pull never changes a report you’ve already issued.'],
    preflight: ['Pre-flight checks', 'What has to be fixed before you can issue, and what to check first. Anything Liongard couldn’t read needs your confirmation.'],
    edition: ['Client or technical', 'The client report shows counts only. The technical appendix names people and devices, so only send it to someone who needs the names.'],
    issue: ['Issuing a version', 'Freezes the evidence, your text, the brand and the files. It can’t be edited afterwards, and the DRAFT watermark comes off.'],
    correction: ['Correction', 'How you change an issued report. It starts a new version with your reason on the cover, and the old version stays as it was.'],
    hash: ['SHA-256 hash', 'A fingerprint of a file. If anyone changes the file, the fingerprint no longer matches, so you can show it’s the one you issued.'],
    annex: ['Evidence annex', 'For an assessor: every item each check looked at, passing and failing, with the value Liongard read. It names people and devices.'],
    coverage: ['Coverage change', 'What Liongard can see has changed, not the client’s security. “We can now see it” is never counted as “we fixed it”.'],
  };
  // Settings › Tips and guides. Off hides every "?", explained term, guide, tour and the Getting started card. "How this is worked out" stays: it's the method behind a figure, not a tip.
  const on = () => { try { return root.localStorage.getItem('lg-tips') !== 'off'; } catch { return true; } };
  const has = k => Object.prototype.hasOwnProperty.call(TERMS, k);
  const btn = (k, cls = '') => (on() && has(k) ? `<button type="button" class="help-b no-print${cls ? ` ${cls}` : ''}" data-help="${k}" aria-expanded="false" aria-label="Help: ${e(TERMS[k][0])}"><span aria-hidden="true">?</span></button>` : '');
  // Several terms in one line, for places where a "?" can't sit beside each word (a slide, a band of tiles).
  const terms = (keys, label = 'What these mean:') => { const l = (keys || []).filter(has); return on() && l.length ? `<p class="help-t no-print"><span>${e(label)}</span>${l.map(k => `<button type="button" class="help-w" data-help="${k}" aria-expanded="false">${e(TERMS[k][0])}</button>`).join('')}</p>` : ''; };
  // The same two, as elements: Compliance reports builds its pages without markup strings.
  const el = html => { if (!html) return null; const t = root.document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild; };
  const REPORTS = { frameworks: ['tiers', 'fwpart'], collect: ['pull', 'r_none'], issue: ['preflight', 'edition', 'issue', 'hash', 'annex'], version: ['issue', 'correction', 'hash'], history: ['issue', 'correction'], compare: ['coverage'], drift: ['coverage', 'r_none'] };
  // A control's status in the builder (reports/status.js STATUS) → its term, then AGING or STALE when it has one.
  const STATUS = { pass: 'r_pass', inpart: 'r_part', partial: 'r_part', fail: 'r_fail', risk: 'r_risk', attested: 'r_att', recorded: 'r_att', awaiting: 'r_await', expired: 'r_await', na: 'r_notTested', noEvidence: 'r_none' };
  const PAGES = { overview: ['none', 'unread'], coverage: ['managed', 'notseen'], compliance: ['noevidence', 'partial'], cyber: ['none'], maintenance: ['unread'] };
  const SLIDES = { score: ['notchecked', 'improve', 'raised'], ins: ['notyet', 'nogap', 'toconfirm'], well: ['mostly'], sum: ['confirmed'], scope: ['confirmed'], patch: ['notknown'], lics: ['notknown'], risk: ['severity'], dec: ['quote'], appx: ['appendix'] };

  // ---------- The help box ----------
  const doc = root.document; let open = null;
  function close(back) { if (!open) return; const { b, box } = open; open = null; box.remove(); b.setAttribute('aria-expanded', 'false'); b.removeAttribute('aria-controls'); if (back && b.isConnected) b.focus({ preventScroll: true }); }
  function place(box, r) { const W = (doc.documentElement.clientWidth || root.innerWidth) - 4, H = root.innerHeight, w = box.offsetWidth, h = box.offsetHeight; box.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - 24, W - w - 8))}px`; box.style.top = `${r.bottom + 8 + h > H - 8 && r.top - h - 8 > 8 ? r.top - h - 8 : Math.min(r.bottom + 8, Math.max(8, H - h - 8))}px`; }
  function show(b) {
    const same = open && open.b === b; close(); if (same) return; const t = TERMS[b.dataset.help]; if (!t) return;
    const box = doc.createElement('div'); box.className = 'help-pop no-print'; box.id = 'helpPop'; box.setAttribute('role', 'status');   // read out when its words arrive
    (b.closest('dialog[open]') || doc.body).append(box); b.setAttribute('aria-expanded', 'true'); b.setAttribute('aria-controls', 'helpPop'); open = { b, box };
    box.innerHTML = `<strong>${e(t[0])}</strong><p>${e(t[1])}</p>`; place(box, b.getBoundingClientRect());
  }
  if (doc) {
    doc.addEventListener('click', ev => { const b = ev.target.closest && ev.target.closest('[data-help]'); if (b) { ev.preventDefault(); ev.stopPropagation(); show(b); } else if (open && !open.box.contains(ev.target)) close(); }, true);   // before a <summary> or <label> it sits in reacts
    doc.addEventListener('keydown', ev => { if (ev.key === 'Escape' && open) { ev.preventDefault(); ev.stopImmediatePropagation(); close(true); } }, true);   // closes only the help, not the dialog behind it
    doc.addEventListener('focusin', ev => { if (open && ev.target !== open.b && !open.box.contains(ev.target)) close(); });
    root.addEventListener('scroll', ev => { if (open && !(ev.target.contains && open.box.contains(ev.target))) close(); }, { passive: true, capture: true }); root.addEventListener('resize', () => close());
  }

  // ---------- A short tour: a card beside the real controls, one step at a time ----------
  // steps: [{ t, d, at() → element, go() }]. It only moves between screens: it never changes, ticks or saves anything.
  let T = null;
  const REDUCED = () => !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function ring(el) { doc.querySelectorAll('.tour-on').forEach(n => n.classList.remove('tour-on')); if (el) el.classList.add('tour-on'); }
  function beside(card, el) {
    if (!el) { card.style.left = ''; card.style.top = ''; card.classList.add('mid'); return; } card.classList.remove('mid');
    const r = el.getBoundingClientRect(), W = root.innerWidth, H = root.innerHeight, w = card.offsetWidth, h = card.offsetHeight, g = 16;
    const right = r.right + g + w <= W - 8, left = r.left - g - w >= 8, x = right ? r.right + g : left ? r.left - g - w : Math.max(8, Math.min(r.right - w - g, W - w - 8)), y = right || left ? r.top : r.bottom + g + h <= H - 84 ? r.bottom + g : H - h - 92;
    card.style.left = `${Math.max(8, x)}px`; card.style.top = `${Math.max(64, Math.min(y, H - h - 92))}px`;
  }
  function tourStep(i, first) {
    if (!T) return; T.i = i; const s = T.steps[i]; T.moving = true; try { s.go && s.go(); } finally { T.moving = false; } if (!T) return;
    const el = s.at && s.at(); if (el) el.scrollIntoView({ block: el.offsetHeight > root.innerHeight * 0.6 ? 'start' : 'center', behavior: 'auto' }); ring(el);
    const c = T.card, last = i === T.steps.length - 1;
    c.innerHTML = `<p class="tour-n">Step ${i + 1} of ${T.steps.length}</p><h2 id="tourT" tabindex="-1">${e(s.t)}</h2><p>${e(s.d)}</p><div class="tour-b"><button type="button" class="linkbtn" data-tour="end">${last ? 'Close' : 'Skip the tour'}</button><span>${i ? '<button type="button" class="btn ghost sm" data-tour="-1">Back</button>' : ''}<button type="button" class="btn sm" data-tour="${last ? 'end' : '1'}">${last ? 'Done' : 'Next'}</button></span></div>`;
    beside(c, el); if (!REDUCED() && !first) { c.classList.remove('tour-in'); void c.offsetWidth; c.classList.add('tour-in'); } c.querySelector('h2').focus({ preventScroll: true });
  }
  // stay: the person started using the page, so leave them where they went instead of going back to where the tour began.
  function endTour(stay) { if (!T) return; const t = T; T = null; ring(null); t.card.remove(); if (t.done) t.done(!!stay); }
  function tour(steps, done) { endTour(); close(); const card = doc.createElement('section'); card.className = 'tour no-print'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-labelledby', 'tourT'); doc.body.append(card); T = { steps, done, card, i: 0 }; tourStep(0, true); }
  if (doc) {
    doc.addEventListener('click', ev => { const b = T && ev.target.closest && ev.target.closest('[data-tour]'); if (!b || !T.card.contains(b)) return; if (b.dataset.tour === 'end') endTour(); else tourStep(Math.max(0, Math.min(T.steps.length - 1, T.i + +b.dataset.tour))); });
    doc.addEventListener('keydown', ev => { if (ev.key === 'Escape' && T && !open && !doc.querySelector('dialog[open]')) { ev.preventDefault(); ev.stopImmediatePropagation(); endTour(); } }, true);
    root.addEventListener('resize', () => { if (T) { const s = T.steps[T.i]; beside(T.card, s.at && s.at()); } });
  }

  // ---------- "Show me around": one button in the same place on every page, offered once the first time it's opened ----------
  const SEEN = 'lg-guides-seen', shown = new Set();   // shown: offered on this visit and not answered yet, so a redraw keeps it
  const seen = () => { try { return JSON.parse(root.localStorage.getItem(SEEN)) || []; } catch { return []; } };
  const mark = id => { try { root.localStorage.setItem(SEEN, JSON.stringify([...new Set([...seen(), id])])); } catch {} };
  const due = id => on() && (shown.has(id) || !(seen().includes('*') || seen().includes(id)));   // '*': stop offering, on every page
  const vis = n => !n.closest('[hidden]') && (!n.checkVisibility || n.checkVisibility());
  const find = s => [...doc.querySelectorAll(s)].find(vis) || null;
  // list: [{ t, d, at, none? }] (guides.js) → tour steps for what's on the page now. none: what to say while that part is empty.
  const guideSteps = (list, spare) => list.filter(s => s.none || find(s.at)).map(s => ({ t: s.t, d: find(s.at) ? s.d : s.none, at: () => find(s.at) || (spare ? find(spare) : null) }));
  const ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg>';
  const quiet = () => doc.querySelectorAll('.guide-offer').forEach(n => n.remove());
  function guideButton(g) { const b = doc.createElement('button'); b.type = 'button'; b.id = 'guideBtn'; b.className = 'guide-b no-print'; b.innerHTML = `${ICON}<span>Show me around</span>`; b.addEventListener('click', () => run(g)); if (!due(g.id)) mini(b); return b; }
  // Once a guide has been seen or turned down, its button is just the icon, with the words as its name and tooltip.
  function mini(b = doc.getElementById('guideBtn')) { if (!b) return; b.classList.add('mini'); b.title = 'Show me around this page'; b.setAttribute('aria-label', 'Show me around'); }
  function run(g) { mark(g.id); shown.delete(g.id); quiet(); mini(); if (g.run) return g.run(); const s = g.steps(); if (s.length) tour(s, stay => { const b = doc.getElementById('guideBtn'); if (!stay && b) { b.scrollIntoView({ block: 'nearest' }); b.focus({ preventScroll: true }); } }); }
  function guideOffer(g) {
    if (!due(g.id)) return null; mark(g.id); shown.add(g.id);
    const n = doc.createElement('section'); n.className = 'guide-offer no-print'; n.setAttribute('aria-label', 'Guide to this page');
    n.innerHTML = `<p><strong>First time on this page?</strong> A short guide points out what matters. It changes nothing.</p><span><button type="button" class="go" data-offer="yes">Show me around</button><button type="button" data-offer="no">No thanks</button><button type="button" class="never" data-offer="never">Stop offering guides</button></span>`;
    n.addEventListener('click', ev => { const b = ev.target.closest('[data-offer]'); if (!b) return; const a = b.dataset.offer; if (a === 'yes') return run(g); shown.delete(g.id); if (a === 'never') mark('*'); quiet(); mini(); const s = doc.getElementById('guideBtn'); if (s) s.focus({ preventScroll: true }); });
    return n;
  }
  // g: { id, acts, head, steps() or run(), offer: false to leave the offer out }. Safe to call again after a redraw.
  function guide(g) {
    if (!on() || !g.acts || doc.getElementById('guideBtn') || (g.steps && !g.steps().length)) return;
    const st = g.acts.querySelector(':scope > .status-line'); if (st) st.after(guideButton(g)); else g.acts.prepend(guideButton(g));
    const o = g.offer === false || !g.head ? null : guideOffer(g); if (o) g.head.append(o);
  }
  return { on, guide, guideSteps, guideButton, guideOffer, TERMS, PAGES, SLIDES, REPORTS, STATUS, btn, terms, btnEl: k => el(btn(k)), termsEl: (k, l) => el(terms(k, l)), tour, endTour, touring: () => !!T, moving: () => !!(T && T.moving), close };
});
