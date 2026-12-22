// QBR builder page (qbr.html). Five steps: Choose, Review, Plan, Present, Finish; plus Customise (this review's sections, and
// the look, services, planning rules and templates used for every client). The page holds the draft (the MSP's edits) and
// works the review out with Qbr.compose (slides.js); the main process does the same again for the PDF and the locked copy.
'use strict';
const Q = window.Qbr;
document.body.dataset.page = 'qbr';
let S = null, V = null;            // S: what qbr:state returned (facts, draft, issued, setup, brand…); V: the composed review
const U = { step: 0, setup: null, open: null, edit: null, pv: 0, sh: 0, issued: null, back: null, undo: null };
let SET_PAGE = false;              // opened from Settings (?setup=…) with no draft needed
const body = () => $('qbBody');
const say = t => { $('statusLine').textContent = t; const b = $('qbSaved'); if (b) b.textContent = t; const d = document.querySelector('dialog [data-saved]'); if (d) d.textContent = t; };   // also in the sticky bar, so it's in view while editing
const compose = () => { V = Q.compose({ facts: S.facts, draft: S.draft || {}, setup: S.setup, brand: S.brand, currency: S.currency, today: S.today }); return V; };
const chip = (c, t) => `<span class="chip ${c}">${esc(t)}</span>`;
const sevChip = s => chip(s === 'High' ? 'c-crit' : s === 'Medium' ? 'c-warn' : 'c-none', s);
const SL = h => `<div class="sl" style="${esc(Q.vars(V))}">${h}</div>`;
const sty = (h, vars) => `<div class="sl" style="${esc(vars)}">${h}</div>`;
const deck = () => (U.issued ? { s: U.issued.slides, vars: U.issued.vars, talk: U.issued.talk || [] } : { s: Q.slides(V), vars: Q.vars(V), talk: Q.talk(V) });
const btn = (a, t, o = {}) => `<button type="button" class="btn${o.p ? '' : ' ghost'}${o.s === false ? '' : ' sm'}" data-a="${a}"${o.v != null ? ` data-v="${esc(o.v)}"` : ''}${o.x || ''}>${esc(t)}</button>`;
const first = i => (i ? '' : ' first');

// ---------- Saving: one at a time, a moment after the last change, and straight away when leaving ----------
let timer = null, chain = Promise.resolve(), dirty = '';
function later(what = 'draft') { if (U.big) setTimeout(() => U.big && U.big(), 0); if (!dirty.includes(what)) dirty += ` ${what}`; say('Saving…'); clearTimeout(timer); timer = setTimeout(flush, 500); }
function flush() {
  clearTimeout(timer); const d = dirty; dirty = ''; if (!d) return chain;
  const envId = S.envId, draft = d.includes('draft') && S.draft ? structuredClone(S.draft) : null, setup = d.includes('setup') ? structuredClone(S.setup) : null;
  chain = chain.then(async () => {
    try { if (setup) await window.qbr.setup({ envId, setup }); if (draft) await window.qbr.save({ envId, draft }); if (!dirty) say(`Saved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`); }
    catch (err) { dirty += d; say(`Not saved: ${cleanErr(err)}`); }
  });
  return chain;
}
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

let toastT = null;
const presenting = () => !$('qbShow').hidden;
function hideToast() { clearTimeout(toastT); $('qbToast').hidden = true; U.undo = null; }
// Never over the client's slides: nothing shows while presenting.
function toast(t, undo, label = 'Undo') { if (presenting()) return; const dm = document.querySelector('.qb-big [data-msg]'); if (dm) { dm.textContent = t; dm.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { dm.hidden = true; }, 9000); return; }   // the editor covers the page, so its messages go inside it
  clearTimeout(toastT); U.undo = undo || null; const n = $('qbToast'); n.innerHTML = `<span>${esc(t)}</span>${undo ? `<button type="button" data-a="undo">${esc(label)}</button>` : ''}`; n.hidden = false; toastT = setTimeout(() => { n.hidden = true; }, 7000); }

// A question that needs an answer: a real dialog (keeps focus, Esc cancels), never a message that times out.
function confirmBox({ title, html, yes, danger, alt }) {
  return new Promise(res => {
    const d = document.createElement('dialog'), from = document.activeElement; d.className = 'qb-dialog qb'; d.setAttribute('aria-labelledby', 'qbDlgT');
    d.innerHTML = `<h2 id="qbDlgT">${esc(title)}</h2>${html}<div class="qb-row" style="justify-content:flex-end;margin-top:18px"><button type="button" class="btn ghost" data-dlg="0">Cancel</button>${alt ? `<button type="button" class="btn ghost" data-dlg="2">${esc(alt)}</button>` : ''}<button type="button" class="btn${danger ? ' danger' : ''}" data-dlg="1">${esc(yes)}</button></div>`;
    document.body.append(d);
    const done = v => { d.close(); d.remove(); if (from && from.isConnected) from.focus({ preventScroll: true }); res(v); };
    d.addEventListener('click', e => { const b = e.target.closest('[data-dlg]'); if (b) done(b.dataset.dlg === '2' ? 'alt' : b.dataset.dlg === '1'); });
    d.addEventListener('cancel', e => { e.preventDefault(); done(false); });
    d.showModal(); d.querySelector('[data-dlg="0"]').focus();
  });
}

// ---------- Preview ----------
const every = () => !S.draft || (!!U.setup && U.setup !== 'sec');   // settings for every client: nothing here belongs to one review
function drawPv() {
  const n = $('qbPv'); if (!n) return;
  const s = Q.slides(compose()), nil = U.none && S.draft && S.draft.secs.find(x => x.id === U.none && x.on); U.none = null;
  if (nil) { n.innerHTML = `<h3>${esc(V.fill(nil.title))}</h3><div class="qb-nil"><p><strong>Not on a slide yet</strong></p><p class="qb-note">${esc(needs(nil))}</p></div>`; foot(); return; }
  U.pv = Math.max(0, Math.min(U.pv, s.length - 1));
  n.innerHTML = `<div class="qb-row"><h3>${U.setup && U.setup !== 'sec' ? `Example: ${esc(S.client)}` : 'What the client sees'}</h3><span class="qb-row">${btn('pv', '‹', { v: -1, x: ` aria-label="Previous slide"${U.pv ? '' : ' disabled'}` })}<span class="qb-note">${U.pv + 1} of ${s.length}</span>${btn('pv', '›', { v: 1, x: ` aria-label="Next slide"${U.pv < s.length - 1 ? '' : ' disabled'}` })}</span></div><button type="button" class="qb-zoom" data-a="big" data-v="${U.pv}"><span class="sr-only">Open slide ${U.pv + 1}, ${esc(s[U.pv].title)}, larger</span><div aria-hidden="true">${SL(s[U.pv].h)}</div></button><p class="qb-note" id="qbFit" style="margin-top:10px">Point at the slide to enlarge it, or click to open it.</p>${Help.terms(Help.SLIDES[s[U.pv].key], 'On this slide:')}${every() ? '' : `<div style="margin-top:10px">${btn('edslide', 'Edit this slide or add context')}</div>`}${U.setup && U.setup !== 'sec' ? '' : `<details class="qb-talk"${U.talk ? ' open' : ''}><summary>Talking points for this slide</summary>${talkHtml(Q.talk(V)[U.pv])}</details>`}`;
  const tk = n.querySelector('.qb-talk'); if (tk) tk.addEventListener('toggle', () => { U.talk = tk.open; });
  if (tooFull(s[U.pv].h)) { $('qbFit').className = 'qb-note qb-warn'; $('qbFit').textContent = 'This slide has more text than fits, so the end is cut off. Shorten it.'; }
  // Editing prices or planning rules with the section that uses them not in this review: say so, instead of a preview that never changes.
  const need = { svc: 'recs', rul: 'road' }[U.setup];
  if (need && S.draft && !V.has(need)) n.insertAdjacentHTML('beforeend', `<p class="qb-note qb-warn" style="margin-top:10px">“${esc(Q.LIB[need].n)}” isn’t in this review, so your changes won’t show here.</p><div style="margin-top:8px">${btn('need', 'Add it to this review', { v: need })}</div>`);
  foot();
}
// Talking points are for the presenter. They're never on a slide, in the PDF or in the recap.
const talkHtml = (t, lock) => (!t ? '' : t.again ? '<p class="qb-note">Carries on from the slide before.</p>' : `<dl class="qb-pts">${t.p.map(x => `<div><dt>${esc(x.k)}</dt><dd>${esc(V.fill(x.t))}</dd></div>`).join('')}</dl>${lock ? (t.note ? `<p class="qb-note"><strong>Your notes:</strong> ${esc(t.note)}</p>` : '') : `<label class="qb-fl">Your own notes<textarea rows="2" maxlength="1500" data-note="${esc(t.id)}" placeholder="Anything you want to remember to say. Your team only">${esc(t.note)}</textarea></label>`}`);

// ---------- Bigger slides: point at one for a quick look, click it to read it with its talking points ----------
let zoomT = null;
const unzoom = () => { clearTimeout(zoomT); const z = $('qbZoom'); if (z) z.remove(); };
function zoom(sl) {
  unzoom(); if (!$('qbShow').hidden || document.querySelector('dialog[open]')) return;
  const z = document.createElement('div'); z.id = 'qbZoom'; z.className = 'qb-pop'; z.setAttribute('aria-hidden', 'true'); z.append(sl.cloneNode(true)); document.body.append(z);
  // Beside the pointer's slide where there's room, so what you're pointing at stays in view; otherwise centred.
  const a = sl.getBoundingClientRect(), W = innerWidth, H = innerHeight, g = 16, room = Math.max(a.left, W - a.right) - g - 12;
  if (room >= Math.max(480, a.width * 1.15)) z.style.width = `${Math.min(room, 1150, (H - 24) * 16 / 9)}px`;   // beside it, so neighbours stay in view
  const w = z.offsetWidth, h = z.offsetHeight;
  const x = a.left - w - g >= 8 ? a.left - w - g : a.right + g + w <= W - 8 ? a.right + g : (W - w) / 2;
  z.style.left = `${x}px`; z.style.top = `${Math.max(8, Math.min(H - h - 8, a.top + a.height / 2 - h / 2))}px`;
}
document.addEventListener('pointerover', e => {
  if (e.pointerType === 'touch') return;
  const sl = e.target.closest && e.target.closest('#qbBody .qb-zoom,#qbBody .qb-thumbs button'); if (!sl) { if ($('qbZoom') || zoomT) unzoom(); return; }
  if (sl.contains(e.relatedTarget)) return;
  clearTimeout(zoomT); const n = sl.querySelector('.sl'); zoomT = setTimeout(() => { if (n.isConnected) zoom(n); }, $('qbZoom') ? 60 : 300);
});
for (const t of ['pointerdown', 'wheel', 'keydown', 'blur']) window.addEventListener(t, unzoom, { passive: true, capture: true });

// ---------- Edit a slide ----------
// Beside the slide, and it updates as you type. Wording and layout can change; figures from Liongard can't be typed over, so
// anything that needs explaining goes in as context, on the slide or on one of its own after it.
const WHERE = { win: ['Edit the improvements', 1], risk: ['Edit the risks', 1], well: ['Edit the risks', 1], last: ['Edit last time’s actions', 1], plan: ['Edit the plan', 2], dec: ['Edit the plan', 2] };
function editHtml(s) {
  const x = sec(s.sid), id = `${s.sid || 'cover'}:${s.pg || 0}`, c = (S.draft.ctx || {})[id] || {}, L = x && Q.LIB[x.t], full = !x || L.full;
  const own = !x ? `<label class="qb-fl">Period<input type="text" maxlength="30" data-d="period" value="${esc(S.draft.period)}"></label><label class="qb-fl">Meeting date<input type="date" data-d="date" value="${esc(S.draft.date)}"></label>`
    : `<label class="qb-fl">${x.t === 'head' ? 'Header' : 'Slide title'}<input type="text" maxlength="80" data-sec="${esc(x.id)}" data-k="title" value="${esc(x.title)}"></label>${full || s.pg ? '' : `<label class="qb-fl">Line under the title (optional)<input type="text" maxlength="160" data-sec="${esc(x.id)}" data-k="sub" value="${esc(x.sub || '')}"></label>`}${x.t === 'sum' ? `<label class="qb-fl">Summary<textarea rows="5" maxlength="480" data-d="sum">${esc(V.sum)}</textarea></label>` : ''}${(L.f || []).map(f => field(x, f)).join('')}${x.t === 'recs' ? svcPick() : ''}`;
  return `<div class="qb-ed">${own}<label class="qb-fl">Add context for the client<textarea rows="3" maxlength="900" data-ctx="${esc(id)}" placeholder="What’s behind the figures, what you’ve already done, or what they should know">${esc(c.t || '')}</textarea></label>${full ? '' : `<label class="qb-sw"><input type="checkbox" data-ctxown="${esc(id)}" ${c.own ? 'checked' : ''}> Put it on its own slide, after this one</label>`}<p class="qb-note qb-warn" data-full hidden></p>${x && WHERE[x.t] ? `<div>${btn('go', WHERE[x.t][0], { v: WHERE[x.t][1] })}</div>` : ''}${x && !full && x.t !== 'text' && x.t !== 'img' ? '<p class="qb-note">Figures come from Liongard, so they can’t be typed over. Use context to explain one.</p>' : ''}</div>`;
}
function big(at, from, focus) {
  unzoom(); let D = deck(), i = Math.max(0, Math.min(+at || 0, D.s.length - 1));
  const lock = !!U.issued, d = document.createElement('dialog'); d.className = 'qb-big qb'; d.setAttribute('aria-labelledby', 'qbBigT'); document.body.append(d);
  const head = () => { d.querySelector('#qbBigT').textContent = `${i + 1}. ${D.s[i].title}`; d.querySelector('[data-of]').textContent = `${i + 1} of ${D.s.length}`; d.querySelector('[data-a=bprev]').disabled = !i; d.querySelector('[data-a=bnext]').disabled = i >= D.s.length - 1; };
  const face = () => { const n = d.querySelector('.sl'), w = d.querySelector('[data-full]'); n.outerHTML = sty(D.s[i].h, D.vars); if (w) { const t = !lock && tooFull(D.s[i].h), c = (S.draft.ctx || {})[(d.querySelector('[data-ctx]') || { dataset: {} }).dataset.ctx] || {}; w.hidden = !t; w.textContent = t ? (String(c.t || '').trim() && !c.own ? 'This doesn’t all fit. Shorten it, or put your context on its own slide.' : 'This slide has more text than fits, so the end is cut off. Shorten it.') : ''; } };
  const paint = k => { d.innerHTML = `<div class="qb-row"><h2 id="qbBigT" class="grow" tabindex="-1"></h2>${btn('bprev', 'Previous')}<span class="qb-note" aria-live="polite" data-of></span><span class="qb-note" data-saved></span>${btn('bnext', 'Next')}${btn('bpres', 'Present from here')}${btn('bclose', lock ? 'Close' : 'Done', { p: 1 })}</div><p class="qb-note qb-warn" data-msg role="status" hidden></p><div class="qb-bigin"><div class="qb-side">${Help.terms(Help.SLIDES[D.s[i].key], 'On this slide:')}${lock ? '' : `<details open><summary><h3>Edit this slide</h3></summary>${D.s[i].key === 'ctx' ? '<p class="qb-note">This is your context from the slide before. Edit it there.</p>' : D.s[i].key === 'appx' ? '<p class="qb-note">Everything after this is the appendix. Choose what goes in it under Add or change sections.</p>' : editHtml(D.s[i])}</details>`}<details ${lock || U.talk ? 'open' : ''} data-tk><summary><h3>Talking points, your team only</h3></summary>${talkHtml(D.talk[i], lock) || '<p class="qb-note">None saved with this review.</p>'}</details></div><div class="sl"></div></div>`;
    head(); face(); d.querySelector('[data-tk]').addEventListener('toggle', e => { if (!lock) U.talk = e.target.open; });
    const b = k && d.querySelector(k.startsWith('[') ? k : `[data-a=${k}]:not(:disabled)`); (b || d.querySelector('#qbBigT')).focus(); };
  // After any edit: the same slide again (its place may have moved), with its form left alone so typing isn't interrupted.
  U.big = again => { if (!d.isConnected) { U.big = null; return; } const was = D.s[i]; D = deck(); const j = D.s.findIndex(x => x.key === was.key && x.sid === was.sid && x.pg === was.pg); if (j < 0) { i = Math.min(i, D.s.length - 1); paint(); return; } i = j; if (again) paint(again); else { head(); face(); } };
  const close = () => { U.big = null; d.close(); d.remove(); if (!lock && S.draft) { if ($('qbPv')) { U.pv = i; redo(); } else if (!U.home) redo(); } const f = from && from.isConnected ? from : document.querySelector(from && from.dataset.v != null && from.closest ? `.qb-thumbs [data-v="${css(from.dataset.v)}"],.qb-zoom` : '.qb-zoom,.qb-thumbs button'); if (f) f.focus({ preventScroll: true }); };
  const go = (n, k) => { i = Math.max(0, Math.min(D.s.length - 1, i + n)); D = deck(); paint(k); };
  d.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (e.target === d) { close(); return; } if (!b) return; const a = b.dataset.a; if (a === 'bprev') go(-1, a); else if (a === 'bnext') go(1, a); else if (a === 'bclose') close(); else if (a === 'bpres') { close(); A.present(i, from); } else if (a === 'addgoal') A.addgoal(); else if (a === 'go' || a === 'cust') { close(); A[a](b.dataset.v, b); } else if (a === 'unup') { A.unup(b.dataset.v); U.big('[type=file]'); } });
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  d.addEventListener('keydown', e => { if (e.target.matches('textarea,input,select')) return; if (e.key === 'ArrowRight') go(1, 'bnext'); else if (e.key === 'ArrowLeft') go(-1, 'bprev'); else return; e.preventDefault(); });
  d.showModal(); paint(focus);
}
const setNote = t => { (S.draft.notes = S.draft.notes || {})[t.dataset.note] = t.value; later(); compose(); };

// Measured at full slide size, off screen: in a small thumbnail, rounding adds up to a false "too much text".
function tooFull(h) {
  if (h.includes('class="pic"')) return false;   // a picture is scaled to fit
  const d = document.createElement('div'); d.style.cssText = 'position:absolute;left:-9999px;top:0;width:1280px;visibility:hidden'; d.setAttribute('aria-hidden', 'true'); d.innerHTML = SL(h); document.body.append(d);
  const b = d.querySelector('.si .b'), over = !!b && b.scrollHeight - b.clientHeight > 3; d.remove(); return over;
}
const jump = k => { const i = Q.slides(compose()).findIndex(s => s.key === k || s.sid === k); if (i >= 0) U.pv = i; else if (S.draft && S.draft.secs.some(x => x.id === k)) U.none = k; drawPv(); };
const needs = x => (x.t === 'text' && x.v.lay === 'Table' && Q.lines(x.v.body).length === 1 ? 'Add a row under the headings to show it.' : `${Q.LIB[x.t].need || 'Nothing to show yet'}.`);
const jumpText = (k, t) => { const s = Q.slides(compose()), i = s.findIndex(x => x.key === k && x.h.includes(Q.esc(V.fill(t)))); if (i < 0) jump(k); else { U.pv = i; drawPv(); } };
// Main slides and appendix apart: what's presented, and what's there if they ask.
const lenLine = () => { const k = Q.slides(V), i = k.findIndex(x => x.key === 'appx'); return i < 0 ? `${k.length} slides` : `${i} slides, then ${k.length - i - 1} in the appendix`; };
const planLine = () => `${lenLine()} · ${Q.pl(V.plan.length, 'action')}${Q.sum(V.plan) ? ` · ${V.money(Q.sum(V.plan))}` : ''}`;
function foot() { const f = $('qbFoot'); if (f) f.textContent = planLine(); const t = $('qbTot'); if (t) t.textContent = `Total ${V.money(Q.sum(V.plan))}${Q.toQuote(V.plan) ? ` plus ${Q.toQuote(V.plan)} to be quoted` : ''}`; }

// ---------- Steps ----------
const STEPS = [['Choose', 'Period and people'], ['Review', 'Check the draft'], ['Plan', 'Agree the next 90 days'], ['Present', 'Show or share'], ['Finish', 'Record decisions']];
// A tick means the step's own job is done, not just that it comes earlier.
const stepDone = i => i < U.step && [!!S.draft.date, !V.items.some(x => x.cf && x.on && !x.ok) && !V.last.some(l => l.s === 'To confirm'), V.plan.length > 0 && V.plan.every(a => a.d && a.t.trim()), !Q.open(V).length][i];
const TPL = () => [...Q.BUILT.map(b => ({ ...b, built: 1 })), ...S.setup.templates];
const item = (i, n) => `<div class="qb-item${i.on ? '' : ' off'}${first(n)}" id="i-${esc(i.id)}"><div class="qb-ih"><h3>${esc(V.fill(i.t) || (i.g === 'win' ? 'New improvement' : 'New risk'))}</h3>${i.g === 'risk' ? sevChip(i.sev) : ''}${i.shut ? chip('c-none', `Marked ${i.shut}`) : ''}${i.cf && !i.ok && i.on ? chip('c-warn', 'Not shown until confirmed') : ''}</div>
  ${U.edit === i.id ? `<label class="qb-fl" style="margin-top:8px">Headline<input type="text" maxlength="120" data-i="${esc(i.id)}" data-k="t" value="${esc(i.t)}" placeholder="Not shown until you add a headline"></label><label class="qb-fl" style="margin:10px 0">What it means for the client<textarea maxlength="280" placeholder="Say what it means for the client" data-i="${esc(i.id)}" data-k="b">${esc(i.b)}</textarea></label>` : `<p class="qb-t">${esc(V.fill(i.b))}</p>`}
  <div class="qb-row"><span class="qb-note grow">From ${esc(i.src)}</span>${i.cf && i.on ? (i.ok ? chip('c-ok', 'Confirmed by you') : btn('conf', 'Confirm it’s true', { p: 1, v: i.id })) : ''}${btn('ev', 'Evidence', { v: i.id, x: ' aria-expanded="false"' })}${i.on ? btn('edit', U.edit === i.id ? 'Done' : 'Edit', { v: i.id }) : ''}${i.edited && !i.own && i.on ? btn('reset', 'Use suggested wording', { v: i.id }) : ''}${i.own ? btn('drop', 'Remove', { v: i.id }) : btn('tog', i.on ? 'Hide' : 'Show', { v: i.id })}</div>${!i.on && i.g === 'risk' && !i.internal && stillOn(i.id).length ? `<p class="qb-note" style="margin-top:8px">Not on the risks slide, but still on: ${esc(stillOn(i.id).map(k => ALSO[k]).join(', '))}. Change those in the Plan step or under Add or change sections.</p>` : ''}<p class="qb-ev" hidden>${esc(i.ev)}</p></div>`;
const group = (g, head, lead) => {
  const all = V.items.filter(i => i.g === g && !i.internal), on = all.filter(i => i.on), off = all.filter(i => !i.on);
  return `<section class="qb-card"><h2>${head}</h2><p class="qb-lead">${esc(lead(Q.shown(V, g).length))}</p>${on.map(item).join('') || `<p class="qb-note">${g === 'win' ? (S.facts.prev ? 'Liongard’s data doesn’t show an improvement since the last review.' : 'Improvements appear here once there’s an earlier review to compare with.') : 'Nothing to show.'}</p>`}
    ${off.length ? `<details style="margin-top:12px"${off.some(i => i.id === U.edit) ? ' open' : ''}><summary class="qb-note">${off.length} more not on the risks slide</summary>${off.map(item).join('')}</details>` : ''}<div style="margin-top:14px">${btn('own', 'Add your own', { v: g })}</div></section>`;
};
const VIEW = [
() => `${tourOffer()}<section class="qb-card"><h2>The meeting</h2><p class="qb-lead">${S.facts.prev ? `Compared automatically with the review you finished on ${Q.long(S.facts.prev.finishedAt)}.` : 'This is the first review for this client. The next one will compare with it.'}</p><div class="qb-f"><label>Period<input type="text" maxlength="30" data-d="period" value="${esc(S.draft.period)}"></label><label>Meeting date<input type="date" data-d="date" value="${esc(S.draft.date)}"></label><label>Attending<input type="text" maxlength="200" data-d="who" value="${esc(S.draft.who)}" placeholder="Names or roles"></label><label>Contract renews (your team only)<input type="date" data-d="renew" value="${esc(S.draft.renew || '')}"></label></div></section>
  ${goalCard()}${!newOnes().length ? '' : `<section class="qb-card"><h2>New slides are available</h2><p class="qb-lead">This draft doesn’t have: ${esc(Q.CORE.filter(t => !S.draft.secs.some(x => x.t === t)).map(t => Q.LIB[t].n).join('; '))}. Adding them keeps everything you’ve edited.</p><div class="qb-row">${btn('addnew', 'Add the new slides', { p: 1, s: false })}${btn('nonew', 'Keep it as it is', { s: false })}</div></section>`}
  ${((S.facts.wide || {}).services || {}).n < 7 && !['b-small', 'b-short'].includes(S.draft.tpl) ? `<section class="qb-card"><h2>Not many systems are connected</h2><p class="qb-lead">Liongard sees ${Q.pl(S.facts.wide.services.n, 'service')} for this client, so some slides will look thin. The small client template leaves those out.</p>${btn('small', 'Use the small client template')}</section>` : ''}${S.facts.prev && (S.facts.prev.own || []).some(o => !S.draft.secs.some(x => x.t === o.t && x.title === o.title)) ? `<section class="qb-card"><h2>Your own sections from last time</h2><p class="qb-lead">${esc(S.facts.prev.own.map(o => V.fill(o.title)).join(', '))}.</p>${btn('oldown', 'Add them to this review')}</section>` : ''}
  <section class="qb-card"><h2>Look and layout</h2><p class="qb-lead">Your branding and usual sections are already applied.</p><div class="qb-row" style="align-items:flex-end"><label class="qb-fl" style="flex:1 1 220px">Template<select data-tpl>${TPL().map(t => `<option value="${esc(t.id)}" ${t.id === (S.draft.tpl || Q.FULL) ? 'selected' : ''}>${esc(t.n)}${t.id === S.setup.def ? ' (default)' : ''}</option>`).join('')}</select></label>${btn('cust', 'Add or change sections', { v: 'sec', s: false })}</div></section>
  ${S.facts.notes.length ? `<section class="qb-card"><h2>Figures left out</h2><p class="qb-lead">For your team: a figure that could mislead the client isn’t shown.</p>${S.facts.notes.map((t, i) => `<div class="qb-chk${first(i)}"><p>${esc(t)}</p></div>`).join('')}</section>` : ''}
  ${S.facts.missing.length ? `<section class="qb-card"><h2>Missing data</h2><p class="qb-lead" style="margin-bottom:0">Couldn’t read: ${esc(S.facts.missing.join(', '))}. Anything that depends on ${S.facts.missing.length > 1 ? 'these is' : 'this is'} left out, not shown as fine. Refresh all may fix it.</p></section>` : ''}`,
() => `<div class="qb-two"><div><section class="qb-card"><h2>Summary</h2><p class="qb-lead">Drafted from this client’s data. Edit it to sound like you.</p><textarea rows="5" maxlength="480" data-d="sum" aria-label="Summary">${esc(V.sum)}</textarea>${S.draft.sum != null ? `<div style="margin-top:10px">${btn('sumreset', 'Use suggested summary')}</div>` : ''}</section>
  ${V.last.length ? `<section class="qb-card"><h2>Since last review</h2><p class="qb-lead">What you agreed, with a status suggested from today’s data.</p>${V.last.map((l, i) => `<div class="qb-chk${first(i)}"><p>${esc(l.t)}${l.ev ? `<br><span class="qb-note">${esc(l.ev)}</span>` : ''}</p><select data-l="${esc(l.id)}" aria-label="Status of ${esc(l.t)}">${['Done', 'In progress', 'Not started', 'Waiting for quote', 'No longer needed', 'Declined', 'Deferred', 'To confirm'].map(o => `<option ${o === l.s ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`).join('')}</section>` : ''}
  ${group('win', 'What went well', n => `${n} shown to the client.`)}${strengths().length ? `<section class="qb-card"><h2>Strengths in the data</h2><p class="qb-lead">Each has a current record behind it. They’re on “${esc(Q.LIB.well.n)}”, so lead with one.</p>${strengths().map((t, i) => `<div class="qb-chk${first(i)}">${chip('c-ok', 'Good')}<p>${esc(t)}</p></div>`).join('')}</section>` : ''}${group('risk', `What needs attention ${helpBtn('severity')}`, n => `${n} shown to the client, most serious first.`)}
  ${V.items.some(i => i.internal) ? `<details class="qb-card"><summary><strong>For your team only (${V.items.filter(i => i.internal).length})</strong></summary><p class="qb-lead">Your own housekeeping. It never goes in the review.</p>${V.items.filter(i => i.internal).map((i, n) => `<div class="qb-chk${first(n)}"><p>${esc(i.t)}</p>${sevChip(i.sev)}</div>`).join('')}</details>` : ''}</div><aside class="qb-pv" id="qbPv"></aside></div>`,
() => `<div class="qb-two"><div><section class="qb-card"><h2>Choose the work</h2><p class="qb-lead">From this client’s Action plan. Tick what you want to agree in the meeting.</p>${V.acts.map((a, i) => `<label class="qb-pick${first(i)}"><input type="checkbox" data-pick="${esc(a.id)}" ${a.on ? 'checked' : ''}><span>${esc(V.fill(a.t) || 'New action')}<small>From ${esc(a.src)}${a.status === 'progress' ? ' · already in progress' : ''}</small></span>${sevChip(a.r)}</label>`).join('') || '<p class="qb-note">Nothing open on the Action plan.</p>'}<div style="margin-top:14px">${btn('addact', 'Add your own action')}</div></section>
  ${gapCard()}
  <section class="qb-card"><h2>The 90-day plan</h2><p class="qb-note" id="qbAsk" style="margin-top:4px;font-weight:700">${askLine()}</p><p class="qb-lead">Owners and dates are suggestions. Leave a budget blank if it needs a quote; enter 0 if it’s included in the service.</p>${Help.terms(['ask', 'budget'])}${V.prices && blanks().length ? `<div class="qb-row" style="margin-bottom:6px"><span class="qb-note grow">${Q.pl(blanks().length, 'action')} without a budget that ${blanks().length === 1 ? 'doesn’t' : 'don’t'} need approval.</span>${btn('setinc', 'Set to Included')}</div>` : ''}${V.plan.map(a => `<div class="qb-plan" id="p-${esc(a.id)}"><input type="text" maxlength="120" data-title data-p="${esc(a.id)}" data-k="t" value="${esc(a.t)}" aria-label="Action"><div class="qb-f"><label>Owner<select data-p="${esc(a.id)}" data-k="o">${['msp', 'client', 'both'].map(o => `<option value="${o}" ${o === a.o ? 'selected' : ''}>${esc(V.ownerName(o))}</option>`).join('')}</select></label><label>Complete by<input type="date" data-p="${esc(a.id)}" data-k="d" value="${esc(a.d)}"></label><label>Budget${S.currency ? ` (${esc(S.currency)})` : ''}<input type="number" min="0" step="any" data-p="${esc(a.id)}" data-k="c" value="${esc(Q.num(a.c) ?? '')}" placeholder="${a.ask ? 'To be quoted' : 'Not set'}"></label></div><div class="qb-f" style="align-items:end"><label class="qb-sw"><input type="checkbox" data-p="${esc(a.id)}" data-k="ask" ${a.ask ? 'checked' : ''}> Client must approve</label>${a.ask ? `<label>Decide by<input type="date" data-p="${esc(a.id)}" data-k="by" value="${esc(a.by)}"></label>` : ''}</div>${a.own ? `<div style="margin-top:10px">${btn('dropact', 'Remove', { v: a.id })}</div>` : ''}</div>`).join('') || '<p class="qb-note">Nothing chosen yet. Tick an action above.</p>'}
  <div class="qb-tot"><label class="qb-sw"><input type="checkbox" data-prices ${V.prices ? 'checked' : ''}> Show budgets and prices to the client</label><strong id="qbTot"></strong></div></section></div><aside class="qb-pv" id="qbPv"></aside></div>`,
() => { const n = Q.open(V).length, sl = Q.slides(V), age = S.facts.pulledOn ? Math.round((Date.now() - new Date(S.facts.pulledOn)) / 864e5) : 99, go = (t, v, l) => `<div class="qb-chk">${chip('c-warn', 'Check')}<p>${t}</p>${btn('go', l, { v })}</div>`, b = x => `<strong>${esc(V.fill(x.t))}</strong>`;
  return `<section class="qb-card"><h2>Before you present ${helpBtn('gate')}</h2><p class="qb-lead" id="qbGate">${gate(n)}</p>
  ${Q.left(V).map(({ x, t, w, kind, fix, s: ds, note }) => { const urgent = kind === 'urgent', ok = urgent ? Q.reason(note) : Q.reason(x.why); return `<div class="qb-chk" id="l-${kind}-${esc(x.id)}">${gateChip(kind, x.why)}<p><strong>${esc(V.fill(t))}</strong><br><span class="qb-note">${urgent ? `${esc(w)}.` : `${fix ? `${esc(w)}. ${esc(fix)}` : `This ${esc(w)}. Add it back`}, or record why in a few words.`}</span></p>${urgent ? `<select data-deal="${esc(x.id)}" aria-label="Where this stands: ${esc(t)}"><option value="">Where it stands…</option>${Q.DEALT.map(o => `<option ${o === ds ? 'selected' : ''}>${o}</option>`).join('')}</select>` : ''}<input type="text" maxlength="300" data-why="${esc(x.id)}" data-kind="${kind}" value="${esc((urgent ? note : x.why) || '')}" placeholder="${urgent ? 'What you did. The client sees this on the slide' : 'Reason in a few words. Your team only'}" aria-label="Reason: ${esc(t)}">${urgent ? '' : btn('backin', fix || 'Add it back', { v: x.id, x: ` data-kind="${kind}"` })}<span class="qb-note qb-warn" data-short${(urgent ? note : x.why) && !ok ? '' : ' hidden'}>Add a few more words</span></div>`; }).join('')}
  ${!S.draft.date ? go('<strong>No meeting date</strong> is set.', 0, 'Set it') : ''}${V.items.filter(i => i.cf && i.on && !i.ok).map(i => go(`${b(i)} isn’t shown until you confirm it’s true.`, 1, 'Review it')).join('')}${V.last.some(l => l.s === 'To confirm') ? go('<strong>Last time’s actions:</strong> some still say “To confirm”.', 1, 'Review them') : ''}
  ${V.plan.map(a => (!a.t.trim() ? go('<strong>An action has no name.</strong>', 2, 'Name it') : !a.d ? go(`${b(a)} has no completion date.`, 2, 'Set a date') : a.ask && a.by && a.by > a.d ? go(`${b(a)} must be decided before it’s due to finish.`, 2, 'Fix dates') : '')).join('')}${V.plan.filter(a => !a.ask && Q.num(a.c) > 0).map(a => go(`${b(a)} costs money but isn’t marked for client approval.`, 2, 'Review it')).join('')}
  ${S.facts.missing.length ? go(`<strong>Some data couldn’t be read:</strong> ${esc(S.facts.missing.join(', '))}.`, 0, 'Details') : ''}<div id="qbFits"></div>
  ${V.sumEdited && Q.shown(V, 'risk').some(i => i.must || i.sev === 'High') ? go(`<strong>You rewrote the summary.</strong> Check it still reflects the ${Q.pl(Q.shown(V, 'risk').filter(i => i.must || i.sev === 'High').length, 'serious risk')} in this review.`, 1, 'Check it') : ''}
  ${V.asks.length ? '' : go('<strong>The client isn’t asked to decide anything.</strong> Is that right?', 2, 'Check the plan')}
  ${showsValue() ? '' : `<div class="qb-chk">${chip('c-warn', 'Check')}<p><strong>Nothing here shows what the client got for their fee.</strong> Add requests dealt with, response times or finished projects.</p>${btn('value', 'Add it')}</div>`}
  ${V.goals ? '' : `<div class="qb-chk">${chip('c-warn', 'Check')}<p><strong>No goals are set for this client.</strong> Without them the review opens with problems.</p>${btn('goals', 'Add goals')}</div>`}
  ${unplanned().length ? `<div class="qb-chk">${chip('c-warn', 'Check')}<p><strong>${Q.pl(unplanned().length, 'gap')} on the insurer slide ${unplanned().length === 1 ? 'isn’t' : 'aren’t'} in the plan:</strong> ${esc(unplanned().map(id => V.fill(V.acts.find(a => a.id === id).t)).join('; '))}.</p>${btn('plangaps', 'Add to the plan')}</div>` : ''}
  ${Q.noPrice(V).map(x => `<div class="qb-chk">${chip('c-warn', 'No price')}<p><strong>${x.t} ${x.n === 1 ? 'has' : 'have'} no price.</strong> ${{ plan: 'The slide says “To confirm”, so the client will ask if it’s extra.', dec: 'The client can agree to a quote, but not to the work.', cost: 'The slide can’t say what they’d save.', recs: 'The slide says “price to be quoted”.' }[x.k]}</p>${x.k === 'plan' ? btn('setinc', 'Set to Included') : ''}${x.k === 'dec' || x.k === 'plan' ? btn('go', 'Add prices', { v: 2 }) : x.k === 'recs' ? btn('cust', 'Add prices', { v: 'svc' }) : '<a class="btn ghost sm" href="panel.html?id=licences">Add sell prices</a>'}</div>`).join('')}
  ${newOnes().length ? `<div class="qb-chk">${chip('c-none', 'New')}<p><strong>New slides are available:</strong> ${esc(newOnes().map(t => Q.LIB[t].n).join('; '))}.</p>${btn('addnew', 'Add them')}</div>` : ''}
  ${age <= Q.OLD ? `<div class="qb-chk">${age > 7 ? `${chip('c-warn', 'Check')}<p><strong>The data is ${age} days old.</strong></p>${btn('refresh', 'Refresh all')}` : `${chip('c-ok', 'Ready')}<p>Data from ${esc(Q.long(S.facts.pulledOn))}. The screen and the PDF use the same figures.</p>`}</div>` : ''}${atMeeting(age)}</section>
  <section class="qb-card"><h2 style="margin-bottom:14px">Present or share</h2><div class="qb-outs"><button type="button" class="p" data-a="present"><b>Present now</b><span>Full screen, client view only</span></button><button type="button" data-a="pdf"><b>Save as PDF</b><span>One slide per page</span></button><button type="button" data-a="pptx"><b>Save as PowerPoint</b><span>Every slide stays editable</span></button><button type="button" data-a="notes"><b>Save internal notes</b><span>Evidence and reasons, for your team only</span></button><button type="button" data-a="talkout"><b>Save talking points</b><span>What to say and ask on each slide. Keep it beside you</span></button></div></section>
  <section class="qb-card"><h2>${esc(lenLine())}</h2><p class="qb-lead">Point at a slide to enlarge it. Click it to edit it, add context or read your talking points.</p>${thumbs(sl)}</section>`; },
() => finishView({ asks: V.asks, out: V.out, recap: Q.recap(V), team: Q.team(V) })];
// The owner's first question is what they pay for, so a review that only lists problems is flagged.
const strengths = () => (S.facts.wide || {}).well || [];
// The MSP's own service for a gap, if they sell one.
const gapSvc = k => S.setup.services.find(s => Q.GAPS[k].re.test(s.n));
const gapCard = () => { const G = ((S.facts.wide || {}).gaps || []).filter(k => Q.GAPS[k]); return !G.length ? '' : `<section class="qb-card" id="qbGaps"><h2>Services to consider</h2><p class="qb-lead">Jobs no tool does for this client, as far as Liongard can see. They may use something it can’t read, so ask first. Nothing is added unless you tick it.</p>${G.map((k, i) => { const s = gapSvc(k), g = Q.GAPS[k], on = s && (V.services.find(x => x.id === s.id) || {}).on && V.has('recs'); return s ? `<label class="qb-pick${first(i)}"><input type="checkbox" data-gap="${k}" ${on ? 'checked' : ''}><span>Recommend ${esc(s.n)}<small>${esc(g.why)}${Q.num(s.c) == null ? '. No price set yet' : ''}</small></span></label>` : `<div class="qb-chk${first(i)}"><p>${esc(g.n)}<br><span class="qb-note">${esc(g.why)}. It isn’t on your service list.</span></p>${btn('gapadd', 'Add it to your list', { v: k })}</div>`; }).join('')}</section>`; };
const showsValue = () => { const k = new Set(Q.slides(V).map(x => x.key)); return ['work', 'val', 'proj', 'win'].some(t => k.has(t)) || (k.has('last') && V.last.some(l => l.s === 'Done')); };
const unplanned = () => { const x = S.draft.secs.find(q => q.t === 'ins' && q.on); if (!x) return []; const hid = new Set(x.v.hide || []); return [...new Set((((S.facts.wide || {}).basics) || []).filter(b => b.s === 'no' && !hid.has(b.q)).filter(b => !V.plan.some(a => (Q.ASKS[b.k] || []).includes(a.id))).flatMap(b => V.acts.filter(a => !a.on && (Q.ASKS[b.k] || []).includes(a.id)).map(a => a.id)))]; };
const blanks = () => V.plan.filter(a => !a.ask && Q.num(a.c) == null);
const newOnes = () => (S.draft.rev === 5 || S.draft.tpl ? [] : Q.CORE.filter(t => !S.draft.secs.some(x => x.t === t)));
const atMeeting = age => { const d = S.draft.date ? Math.round((Date.parse(S.draft.date) - Date.parse(S.today)) / 864e5) : 0; return d > 0 && age + d > Q.OLD ? `<div class="qb-chk">${chip('c-warn', 'Check')}<p><strong>By the meeting this data will be ${age + d} days old.</strong> Refresh it again a day or two before.</p></div>` : ''; };
// Where a finding still shows after it's hidden from the risks slide.
const ALSO = { plan: 'Your next 90 days', dec: 'Decisions', ins: 'Insurer questions', patch: 'Patching' };
function stillOn(id) {
  const a = V.plan.find(x => x.id === id), k = new Set(Q.slides(V).map(x => x.key)), B = (((S.facts.wide || {}).basics) || []).filter(b => (Q.ASKS[b.k] || []).includes(id)), x = S.draft.secs.find(q => q.t === 'ins' && q.on), hid = new Set((x && x.v.hide) || []);
  return [a && k.has('plan') && 'plan', a && a.ask && k.has('dec') && 'dec', k.has('ins') && B.some(b => b.s === 'no' && !hid.has(b.q)) && 'ins', id === 'patch' && k.has('patch') && 'patch'].filter(Boolean);
}

// The client's goals come first: the review is about their business, and each later slide can be tied back to one.
function goalCard() {
  const x = S.draft.secs.find(q => q.t === 'goal' && q.on); if (!x) return '';
  return `<section class="qb-card"><h2>What matters to this client ${helpBtn('goals')}</h2><p class="qb-lead">Two or three goals make the review about their business. They carry on to the next one. Not sure? Ask them what brings in most of their income, and what could stop it.</p>${goalRows(x)}</section>`;
}
const GOAL = ['On track', 'Started', 'Not started', 'At risk', 'Done'];
function goalRows(x) {
  const L = Q.lines(x.v.rows).map(l => l.split('|').map(c => c.trim())), R = [...L, ...Array.from({ length: Math.max(U.goals || 0, L.length ? 0 : 1) }, () => ['', '', ''])];
  return `<div data-goals="${esc(x.id)}">${R.map(([a = '', b = '', c = ''], i) => `<div class="qb-goal" data-goal><label class="qb-fl">Goal<input type="text" maxlength="160" data-gk value="${esc(a)}" placeholder="${i ? '' : 'Open a second office in spring'}"></label><label class="qb-fl">How technology helps<input type="text" maxlength="200" data-gk value="${esc(b)}" placeholder="${i ? '' : 'Internet, Wi-Fi and 12 new laptops'}"></label><label class="qb-fl">Status<select data-gk><option value=""></option>${[...new Set([...GOAL, ...(c ? [c] : [])])].map(o => `<option ${o === c ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label></div>`).join('')}<div style="margin-top:10px">${btn('addgoal', 'Add another goal')}</div></div>`;
}
const gateChip = (kind, why) => `<span data-gchip>${Q.reason(why) ? chip('c-ok', kind === 'urgent' ? 'Recorded' : 'Reason recorded') : chip('c-crit', kind === 'why' ? 'Stop' : 'Serious')}</span>`;
const askLine = () => (V.asks.length ? `${Q.pl(V.asks.length, 'action')} will be put to the client for approval. Tick “Client must approve” on anything else that costs money or changes how they work.` : 'Nothing is marked for the client’s approval. Tick “Client must approve” on anything that costs money or changes how they work.');
const gate = n => (n ? `${n} serious ${n > 1 ? 'items need' : 'item needs'} your attention first.` : 'A quick check of anything that could trip you up.');
const thumbs = sl => `<div class="qb-thumbs">${sl.map((s, i) => `<button type="button" data-a="big" data-v="${i}"><div aria-hidden="true">${SL(s.h)}</div>${i + 1}. ${esc(s.title)}</button>`).join('')}</div>`;
const teamHtml = t => t.map((x, i) => `<div class="qb-chk${first(i)}"><p>${esc(x.t)}<br><span class="qb-note">${esc(x.s)}</span></p></div>`).join('') || '<p class="qb-note">Nothing in the plan.</p>';
const yearOn = () => { const [y, m, d] = S.today.split('-').map(Number), x = new Date(Date.UTC(y + 1, m - 1, d)); return x.toISOString().slice(0, 10); };
function finishView({ asks, out, recap, team }) {
  return `<div class="qb-two"><section class="qb-card"><h2>What did the client decide? ${helpBtn('quote')}</h2><p class="qb-lead">Record it during the meeting or straight after.</p>${asks.map((a, n) => { const o = out[a.id] || {}; return `<div class="qb-item${first(n)}" id="d-${esc(a.id)}"><h3>${esc(V.fill(a.t))}</h3><p class="qb-note">${esc(Q.costText(V, a))}${Q.num(a.c) == null ? '. There’s no price to approve yet, so record whether they want a quote. Add a price in Plan to record an approval' : o.again ? '. You’ve added a price since they asked for a quote, so record their decision' : ''}${a.by ? ` · decide by ${Q.day(a.by)}` : ''}</p><div class="qb-seg" role="radiogroup" aria-label="Decision on ${esc(a.t)}">${Q.choices(a).map(x => `<label><input type="radio" name="o-${esc(a.id)}" data-out="${esc(a.id)}" data-k="s" value="${x}" ${o.s === x ? 'checked' : ''}> ${x}</label>`).join('')}</div>
    ${o.s ? `<div class="qb-f" style="margin-top:12px"><label>${o.s === 'Deferred' ? 'Who asked to wait' : 'Who decided'}<input type="text" maxlength="120" data-out="${esc(a.id)}" data-k="who" value="${esc(o.who || '')}" placeholder="Name"></label>${o.s === 'Deferred' ? `<label>Ask again on<input type="date" data-out="${esc(a.id)}" data-k="to" value="${esc(o.to || '')}"></label>` : o.s === 'Declined' ? `<label>They accept the risk until<input type="date" data-out="${esc(a.id)}" data-k="to" min="${esc(S.today)}" max="${yearOn()}" value="${esc(o.to || yearOn())}"></label>` : ''}</div>${o.s === 'Declined' ? '<p class="qb-note" style="margin-top:6px">12 months at most. After that it comes back to the Action plan.</p>' : ''}<label class="qb-fl" style="margin-top:12px">${o.s === 'Declined' ? 'Reason given' : 'Note'}<input type="text" maxlength="400" data-out="${esc(a.id)}" data-k="note" value="${esc(o.note || '')}"></label>` : ''}</div>`; }).join('') || '<p class="qb-note">No action was marked for the client’s approval. If they agreed to spend money or change something, mark it in Plan first.</p>'}${V.has('plan') && V.plan.some(a => !a.ask) ? `<div class="qb-item"><h3>The rest of the plan</h3><p class="qb-note">${Q.pl(V.plan.filter(a => !a.ask).length, 'action')} that didn’t need separate approval.</p><label class="qb-fl" style="margin-top:10px">Who agreed the plan<input type="text" maxlength="120" data-d="agreed" value="${esc(S.draft.agreed || '')}" placeholder="Name"></label></div>` : ''}</section>
  <div><section class="qb-card"><h2>What did they tell you?</h2><label class="qb-fl">To share in the recap<textarea rows="3" maxlength="1500" data-d="heard" placeholder="Plans and changes in their business, one per line">${esc(S.draft.heard || '')}</textarea></label><label class="qb-fl" style="margin-top:12px">Private, for your team<textarea rows="3" maxlength="1500" data-d="priv" placeholder="Worries, complaints or anything they wouldn’t want in writing">${esc(S.draft.priv || '')}</textarea></label><p class="qb-note" style="margin-top:6px">Never in the recap. Both come back in your talking points next time.</p></section><section class="qb-card"><h2>Next review</h2><label class="qb-fl">Date<input type="date" data-d="next" value="${esc(S.draft.next || '')}"></label></section><section class="qb-card"><h2>Recap for the client</h2><p class="qb-lead">Written from the decisions as you record them.</p><pre class="qb-recap" id="qbRecap">${esc(recap)}</pre>${btn('copy', 'Copy recap')}</section><section class="qb-card"><h2>For your team only</h2><p class="qb-lead">What happens on the Action plan when you finish. “Declined” is recorded there as a risk the client accepted. You’ll see the full list before anything changes.</p><div id="qbTeam">${teamHtml(team)}</div></section></div></div>`;
}

// ---------- Home ----------
function homeView() {
  const D = S.draft, past = S.issued;
  const n = g => Q.shown(V, g).length, carry = V.last.filter(l => /progress|started|confirm/i.test(l.s)).length;
  return `${D ? tourOffer() : ''}<div class="qb-two qb-home"><div><section class="qb-card"><h2>${D ? `Your ${esc(D.period)} review is in progress` : past.length ? 'Start the next review' : 'Start your first review'}</h2><p class="qb-lead">${D ? 'Pick up where you left off.' : 'The draft is ready from this client’s data. Check it, agree the plan, then present.'}</p>
    <div class="qb-chk first"><p>${S.facts.prev ? 'Improvements to celebrate' : 'Strengths to celebrate'}</p><strong>${n('win') + (S.facts.prev ? 0 : strengths().length)}</strong></div><div class="qb-chk"><p>Risks to discuss</p><strong>${n('risk')}</strong></div>${S.facts.prev ? `<div class="qb-chk"><p>Unfinished from last time</p><strong>${carry}</strong></div>` : ''}
    <div class="qb-row" style="margin-top:14px">${btn(D ? 'go' : 'start', D ? 'Continue' : 'Start the review', { p: 1, s: false, v: 0 })}${D ? btn('discard', 'Discard draft', { s: false }) : ''}</div></section>
    <section class="qb-card"><h2>Past reviews</h2>${past.map((r, i) => `<div class="qb-chk${first(i)}"><p><strong>${esc(r.period || 'Review')}</strong><br><span class="qb-note">Finished ${esc(Q.long(r.finishedAt))} · ${r.slides} slides${r.decisions.length ? ` · ${Q.pl(r.decisions.length, 'decision')}` : ''}</span></p>${btn('issued', 'Open', { v: r.id })}</div>`).join('') || '<p class="qb-lead" style="margin-bottom:0">None yet. Finished reviews are kept here, locked.</p>'}</section></div>
    <div><button type="button" class="qb-zoom" data-a="big" data-v="1"><span class="sr-only">Open a slide from the draft, larger</span><div aria-hidden="true">${SL(Q.slides(V)[1].h)}</div></button><p class="qb-note" style="margin-top:10px">A slide from the draft.</p><div style="margin-top:14px">${btn('cust', 'Settings for every client', { v: 'look' })}</div></div></div>`;
}
// ---------- The tour ----------
// Offered once, never forced, and replayed from About. It moves between the steps and points at things; it changes nothing.
const TOUR = 'lg-tour-qbr', tourSeen = () => { try { return !!localStorage.getItem(TOUR); } catch { return true; } }, tourDone = () => { try { localStorage.setItem(TOUR, '1'); } catch {} };
const tourOffer = () => (!Help.on() || tourSeen() ? '' : `<section class="qb-card qb-offer no-print"><div><h2>New to the QBR builder?</h2><p class="qb-lead" style="margin-bottom:0">A short tour shows you around your draft in six steps. It changes nothing.</p></div><div class="qb-row">${btn('tour', 'Show me around', { p: 1 })}${btn('notour', 'No thanks')}</div></section>`);
function startTour() {
  const q = s => document.querySelector(s), card = t => [...document.querySelectorAll('#qbBody .qb-card')].find(n => (n.querySelector('h2') || {}).textContent?.startsWith(t)), at = i => () => { if (U.home || U.setup || U.issued || U.step !== i) A.go(i); }, from = { home: U.home, step: U.step };
  Help.tour([
    { t: 'Start with the client', d: 'Set the meeting date, and add two or three of their goals. The review then opens with their business, not a list of problems.', go: at(0), at: () => card('What matters to this client') || card('The meeting') },
    { t: 'See what they’ll see', d: 'This is the real slide. Point at it to enlarge it, or click it to change it, add context and read your talking points.', go: at(1), at: () => q('#qbPv .qb-zoom') },
    { t: 'Make it yours', d: 'Add, remove or reorder sections here, write your own, or move the detail into an appendix.', go: at(1), at: () => q('#qbActs [data-a=cust]') },
    { t: 'Agree the work', d: 'Tick what you’ll do in the next 90 days. Leave a budget blank if it needs a quote: they can ask for a price, but can’t approve the work without one.', go: at(2), at: () => card('Choose the work') },
    { t: 'Check, then present', d: 'Clear anything listed here first. Then present full screen, or save a PDF or PowerPoint. Your talking points stay with you.', go: at(3), at: () => card('Before you present') },
    { t: 'Record what was decided', d: 'Note each answer during the meeting. The recap writes itself, ready to email, and the next review picks up from here.', go: at(4), at: () => card('What did the client decide?') },
  ], stay => { tourDone(); if (!stay) { U.home = from.home; U.step = from.step; draw(1); } });
}
function issuedView() {
  const r = U.issued, latest = S.issued[0] && S.issued[0].id === r.id;
  V.done = r.slides;
  return `<p class="qb-lock">Finished on ${esc(Q.long(r.finishedAt))} and locked. These slides and figures won’t change.</p><div class="qb-two"><section class="qb-card"><h2>Recap for the client</h2><pre class="qb-recap" id="qbRecap" style="margin-top:12px">${esc(r.recap)}</pre>${btn('copy', 'Copy recap')}</section><section class="qb-card"><h2>For your team only</h2><div style="margin-top:8px">${teamHtml(r.team)}</div></section></div>
  <section class="qb-card"><h2 style="margin-bottom:14px">${r.slides.length} slides</h2><div class="qb-thumbs">${r.slides.map((s, i) => `<button type="button" data-a="big" data-v="${i}"><div aria-hidden="true">${sty(s.h, r.vars)}</div>${i + 1}. ${esc(s.title)}</button>`).join('')}</div></section>
  <div class="qb-foot">${btn('home', 'Back', { s: false })}<span class="qb-row">${latest && !S.draft ? btn('reopen', 'Reopen', { s: false }) : ''}${btn('pdf', 'Save as PDF', { s: false })}${btn('pptx', 'Save as PowerPoint', { s: false })}${btn('present', 'Present', { p: 1, s: false })}</span></div>`;
}

// ---------- Customise ----------
const upload = (id, l, src) => `<div class="qb-up">${src ? `<img src="${esc(src)}" alt="Current ${esc(l.toLowerCase())}">` : ''}<label class="btn ghost sm">${src ? 'Replace' : 'Upload'} ${esc(l.toLowerCase())}<input type="file" accept="image/png,image/jpeg" data-up="${esc(id)}"></label>${src ? btn('unup', 'Remove', { v: id }) : ''}</div>`;
const HOW = { Text: ['Text. {{client}} fills in the client’s name', 'Thank you for working with us this quarter, {{client}}.'], 'Bullet points': ['One point per line', 'We answered every call within our agreed time'], Table: ['One row per line, with | between columns. The first line is the column headings', 'Site | People | Status'], 'Big numbers': ['One per line: number | what it means. Up to four a slide', '97% | of calls answered within an hour'], 'Two columns': ['First column. The first line is its heading', 'What you asked for'] };
function field(x, [k, l, t, def, eg, when]) {
  if (when && !when.includes(x.v.lay || 'Text')) return '';
  const d = `data-sec="${esc(x.id)}" data-k="${k}"`; let v = x.v[k];
  if (t === 'bool') return `<label class="qb-sw"><input type="checkbox" ${d} ${(v ?? (k === 'gaps' ? Q.showGaps(V) : def)) ? 'checked' : ''}> ${esc(l)}</label>`;
  if (t === 'figs') { const all = Q.figures(V), on = v || Q.firstFigs(V); return `<fieldset><legend>${esc(l)}</legend>${all.map(f => `<label class="qb-sw"><input type="checkbox" ${d} data-o="${esc(f.k)}" ${on.includes(f.k) ? 'checked' : ''} ${on.length > 3 && !on.includes(f.k) ? 'disabled' : ''}> ${esc(f.text)} ${esc(f.label)}</label>`).join('')}</fieldset>`; }
  if (x.t === 'goal' && k === 'rows') return goalRows(x);
  if (t === 'hide') { const W = S.facts.wide || {}, all = x.t === 'scope' ? (W.glance || []).map(g => g.t) : x.t === 'lics' ? [...new Set((W.paid || []).map(p => p.p))] : x.t === 'ins' ? (W.basics || []).map(b => b.q) : [...new Set(((W.services || {}).list || []).flatMap(q => q.l))]; return all.length ? `<details><summary class="qb-note">${esc(l)}${(v || []).length ? ` (${v.length} left out)` : ''}</summary><div class="qb-hide">${all.map(n => `<label class="qb-sw"><input type="checkbox" ${d} data-hide="${esc(n)}" ${(v || []).includes(n) ? 'checked' : ''}> ${esc(n)}</label>`).join('')}</div></details>` : ''; }
  if (t === 'image') return upload(x.id, 'Picture', v);
  if (t === 'pick') return `<label class="qb-fl">${esc(l)}<select ${d}>${eg.map(o => `<option ${o === (v || def) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  if (x.t === 'text' && k === 'body') { const H = HOW[x.v.lay || 'Text']; l = H[0]; eg = H[1]; }
  if (x.t === 'talk' && v == null) v = Q.questions(V).join('\n');
  const ph = eg ? ` placeholder="For example: ${esc(eg)}"` : '';
  const cur = k === 'rows' && x.t === 'meas' && v == null ? (S.facts.metrics || []).filter(m => m.of && m.v < m.of).slice(0, 5).map(m => `${m.title} | ${m.v} of ${m.of} | ${m.of} of ${m.of}`).join('\n') : v ?? '';
  if (t === 'area') return `<label class="qb-fl">${esc(l)}<textarea rows="4" maxlength="4000" ${d}${ph}>${esc(cur)}</textarea></label>`;
  return `<label class="qb-fl">${esc(l)}<input type="${t === 'num' ? 'number' : t}" ${t === 'num' ? 'min="0" step="any"' : 'maxlength="200"'} ${d} value="${esc(cur)}"${ph}></label>`;
}
const LINK = { sum: ['Edit the summary', 1], win: ['Edit findings', 1], risk: ['Edit findings', 1], last: ['Edit last time’s actions', 1], plan: ['Edit the plan', 2], dec: ['Edit the plan', 2] };
const count = x => { const n = Q.slides(V).filter(s => s.sid === x.id).length; return !x.on ? 'Hidden' : n ? Q.pl(n, 'slide') : needs(x).replace(/\.$/, ''); };
const svcPick = () => `<fieldset><legend>Recommend to this client</legend>${V.services.map(s => `<div class="qb-chk" style="padding:6px 0"><label class="qb-sw" style="flex:1 1 200px"><input type="checkbox" data-svc="${esc(s.id)}" data-k="on" ${s.on ? 'checked' : ''}> ${esc(s.n)}</label><label class="qb-note">Quantity <input type="number" min="0" data-svc="${esc(s.id)}" data-k="q" value="${esc(s.q)}" style="display:inline-block;width:88px;margin:0"></label></div>`).join('') || '<p class="qb-note">Your service list is empty.</p>'}<div style="margin-top:8px">${btn('cust', 'Edit services and prices', { v: 'svc' })}</div></fieldset>`;
const OWN = [['head', 'Section header', 'A full-slide divider'], ['text:Text', 'Text', 'Paragraphs in your own words'], ['text:Bullet points', 'Bullet points', 'A short list'], ['text:Table', 'Table', 'Your own columns and headings'], ['text:Big numbers', 'Big numbers', 'Up to four figures'], ['text:Two columns', 'Two columns', 'Before and after, or them and us'], ['img', 'Picture', 'A PNG or JPEG']];
const TABS = [['look', 'Look'], ['svc', 'Services and prices'], ['rul', 'Planning rules'], ['tpl', 'Templates']];
const PAL = [['Gold', '#e8a900'], ['Coral', '#ff7a59'], ['Sky', '#4cb8e8'], ['Lime', '#a6ce39'], ['Red', '#e0393e'], ['Teal', '#14a3a0']];
const C = {
sec: () => `<section class="qb-card"><h2>Slides in this review ${helpBtn('appendix')}</h2><p class="qb-lead">Drag to reorder, or use the arrows. The cover always comes first, and anything in the appendix goes at the back.</p><div class="qb-row" style="margin-bottom:12px"><span class="qb-note grow">${esc(lenLine())}</span>${S.draft.secs.some(x => x.on && Q.DETAIL.includes(x.t)) ? btn('appall', S.draft.secs.filter(x => x.on && Q.DETAIL.includes(x.t)).every(x => x.app) ? 'Move the detail back' : 'Move the detail to an appendix') : ''}</div>${S.draft.secs.map((x, i) => `<div class="qb-sec${x.on ? '' : ' off'}" id="${esc(x.id)}" data-section><div class="qb-sh"><span class="qb-grip" draggable="true" data-drag="${esc(x.id)}" aria-hidden="true">⠿</span><input type="checkbox" data-son="${esc(x.id)}" ${x.on ? 'checked' : ''} aria-label="Show ${esc(x.title)}"><span class="nm"><strong>${esc(V.fill(x.title))}</strong><small>${esc(count(x))}${x.app && x.on ? ' · in the appendix' : ''}</small></span>${btn('mv', '↑', { v: x.id, x: ` data-d="-1" aria-label="Move ${esc(x.title)} up"${i ? '' : ' disabled'}` })}${btn('mv', '↓', { v: x.id, x: ` data-d="1" aria-label="Move ${esc(x.title)} down"${i < S.draft.secs.length - 1 ? '' : ' disabled'}` })}${btn('op', U.open === x.id ? 'Close' : 'Edit', { v: x.id, x: ` aria-expanded="${U.open === x.id}"` })}</div>
    ${U.open === x.id ? `<div class="qb-se"><label class="qb-fl">${x.t === 'head' ? 'Header' : 'Slide title'}<input type="text" maxlength="80" data-sec="${esc(x.id)}" data-k="title" value="${esc(x.title)}"></label>${Q.LIB[x.t].full ? '' : `<label class="qb-fl">Line under the title (optional)<input type="text" maxlength="160" data-sec="${esc(x.id)}" data-k="sub" value="${esc(x.sub || '')}"></label>`}${(Q.LIB[x.t].f || []).map(f => field(x, f)).join('')}${x.t === 'recs' ? svcPick() : ''}<div class="qb-row">${LINK[x.t] ? btn('go', LINK[x.t][0], { v: LINK[x.t][1] }) : ''}${x.t === 'road' ? btn('cust', 'Planning rules', { v: 'rul' }) : ''}${btn('app', x.app ? 'Move to the main review' : 'Move to the appendix', { v: x.id })}${Q.LIB[x.t].many ? btn('dup', 'Duplicate', { v: x.id }) : ''}${S.draft.secs.length > 1 ? btn('rm', 'Remove section', { v: x.id }) : ''}</div></div>` : ''}</div>`).join('')}</section>
  <section class="qb-card"><h2>Make your own</h2><p class="qb-lead">Give it any title you like. New sections go at the end; move them where you want.</p><div class="qb-lib">${OWN.map(([v, n, d]) => `<button type="button" data-a="adds" data-v="${v}"><b>${n}</b><span>${d}</span></button>`).join('')}</div></section>
  <section class="qb-card"><h2>Add a ready-made section</h2><p class="qb-lead">Most fill themselves in from this client’s data.</p><div class="qb-lib">${Object.entries(Q.LIB).filter(([t, l]) => !l.many && !S.draft.secs.some(x => x.t === t)).map(([t, l]) => `<button type="button" data-a="adds" data-v="${t}"><b>${esc(l.n)}</b><span>${esc(l.d)}</span></button>`).join('') || '<p class="qb-note">They’re all in this review.</p>'}</div></section>`,
look: () => { const L = S.setup.look; return `<section class="qb-card"><h2>Your brand</h2><p class="qb-lead">Name, logo, main colour and client logos come from your report branding, so every document matches.</p><div class="qb-row">${S.brand.logo ? `<span class="qb-up"><img src="${esc(S.brand.logo)}" alt="Your logo"></span>` : ''}<span class="grow">${S.brand.name ? `<strong>${esc(S.brand.name)}</strong>` : '<span class="qb-warn">No company name set</span>'}</span><a class="btn ghost sm" href="reports/index.html?screen=brand">Edit report branding</a></div><p class="qb-note" style="margin-top:12px">${Q.dark(Q.mainColour(V)) === Q.mainColour(V) ? 'Headings are easy to read in your main colour.' : 'Your main colour is light, so headings use a darker shade to stay readable.'}</p></section>
  <section class="qb-card"><h2>Slide style</h2><p class="qb-lead">Used for every client.</p><div class="qb-row" style="margin-bottom:14px">${PAL.map(([n, h]) => `<button type="button" class="btn ghost sm" data-a="acc" data-v="${h}"><span aria-hidden="true" style="display:inline-block;width:14px;height:14px;border-radius:3px;background:${h};margin-inline-end:6px;vertical-align:-2px"></span>${n}</button>`).join('')}</div><div class="qb-f"><label>Accent colour<input type="color" data-look="accent" value="${esc(L.accent)}"></label><label>Colour code<input type="text" maxlength="7" spellcheck="false" data-hex value="${esc(L.accent)}"></label><label>Font<select data-look="font">${Object.keys(Q.FONTS).map(f => `<option ${f === L.font ? 'selected' : ''}>${f}</option>`).join('')}</select></label><label>Cover<select data-look="cover">${['Solid', 'Light', 'Photo'].map(f => `<option ${f === L.cover ? 'selected' : ''}>${f}</option>`).join('')}</select></label></div>${L.cover === 'Photo' ? `<div style="margin-top:14px">${upload('photo', 'Cover photo', L.photo)}${L.photo ? '' : '<p class="qb-note" style="margin-top:8px">The solid cover is used until you add a photo.</p>'}</div>` : ''}<label class="qb-fl" style="margin-top:16px">Footer text. {{company}} and {{client}} fill in the names<input type="text" maxlength="120" data-look="foot" value="${esc(L.foot)}"></label></section>`; },
svc: () => `<section class="qb-card"><h2>Your services</h2><p class="qb-lead">The list you recommend from, for every client. Tick them for a client in the Recommended services section. Leave a price blank to show “price to be quoted”.</p>${S.setup.services.map(s => `<div class="qb-sec"><div class="qb-sh"><span class="nm"><strong>${esc(s.n)}</strong><small data-st="${esc(s.id)}">${esc(svcLine(s))}</small></span>${btn('sop', U.open === s.id ? 'Close' : 'Edit', { v: s.id, x: ` aria-expanded="${U.open === s.id}"` })}</div>${U.open === s.id ? `<div class="qb-se"><label class="qb-fl">Name<input type="text" maxlength="80" data-cat="${esc(s.id)}" data-k="n" value="${esc(s.n)}"></label><label class="qb-fl">What it does<input type="text" maxlength="120" data-cat="${esc(s.id)}" data-k="w" value="${esc(s.w)}"></label><label class="qb-fl">Why it matters<input type="text" maxlength="120" data-cat="${esc(s.id)}" data-k="v" value="${esc(s.v)}"></label><div class="qb-f" style="grid-template-columns:repeat(auto-fit,minmax(120px,1fr))"><label>Priced per<select data-cat="${esc(s.id)}" data-k="u">${[['device', 'Device'], ['person', 'Person'], ['month', 'Month (flat)']].map(([v, l]) => `<option value="${v}" ${v === s.u ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label>Monthly price${S.currency ? ` (${esc(S.currency)})` : ''}<input type="number" min="0" step="any" data-cat="${esc(s.id)}" data-k="c" value="${esc(s.c ?? '')}"></label><label>Minimum billed<input type="number" min="0" data-cat="${esc(s.id)}" data-k="m" value="${esc(s.m ?? '')}"></label></div><div>${btn('srm', 'Remove service', { v: s.id })}</div></div>` : ''}</div>`).join('')}<div style="margin-top:14px">${btn('sadd', 'Add a service')}</div></section>${S.currency ? '' : '<section class="qb-card"><p class="qb-note">No currency is set, so prices show as plain numbers. <a href="settings.html#def">Set it in Settings</a>.</p></section>'}`,
rul: () => `<section class="qb-card"><h2>When to replace equipment</h2><p class="qb-lead">Used for every client. Age comes from the purchase date. If Liongard has none, it’s estimated from the warranty end date and the usual warranty length below. Leave a cost blank to show “to be quoted”.</p><div class="qb-scroll"><table class="qb-rules"><thead><tr><th>Equipment</th><th>Replace after (years)</th><th>Usual warranty (years)</th><th>Cost each${S.currency ? ` (${esc(S.currency)})` : ''}</th><th>Due here</th><th>Age unknown</th></tr></thead><tbody>${V.equip.map(e => `<tr><td>${esc(e.k)}</td>${['y', 'w'].map(k => `<td><select data-rule="${esc(e.k)}" data-k="${k}" aria-label="${k === 'y' ? `Replace ${e.k} after` : `Usual warranty for ${e.k}`}">${Array.from({ length: 10 }, (_, i) => i + 1).map(n => `<option ${n === e.rule[k] ? 'selected' : ''}>${n}</option>`).join('')}</select></td>`).join('')}<td><input type="number" min="0" step="any" data-rule="${esc(e.k)}" data-k="c" value="${esc(e.rule.c ?? '')}" aria-label="Cost of ${esc(e.k)}"></td><td>${e.due} of ${e.n}</td><td>${e.unknown || 'None'}</td></tr>`).join('')}</tbody></table></div></section>`,
tpl: () => `<section class="qb-card"><h2>Templates</h2><p class="qb-lead">A template sets which sections appear, their order and titles. Using one never replaces what you’ve written for this client.${S.setup.def ? '' : ' You haven’t chosen a default, so a client’s first review uses the short one with an appendix, and later ones use the full review.'}</p>${TPL().map((t, i) => `<div class="qb-chk${first(i)}"><p><strong>${esc(t.n)}</strong><br><span class="qb-note">${t.built ? esc(t.d) : `${Q.pl(t.secs.filter(x => x.on).length, 'section')}, saved by you`}</span></p>${t.id === S.setup.def ? chip('c-ok', 'Default') : btn('tdef', 'Make default', { v: t.id })}${t.built ? '' : btn('tdel', 'Delete', { v: t.id })}${S.draft ? btn('tuse', 'Use', { v: t.id }) : ''}</div>`).join('')}</section>${S.draft ? `<section class="qb-card"><h2>Save these sections as a template</h2><p class="qb-lead">Keeps section order, titles and display choices. Your own sections and headers are kept as empty frames. It never saves anything about this client: no text, values, dates, counts or pictures.</p><div class="qb-row"><input type="text" id="qbTname" maxlength="60" aria-label="Template name" placeholder="Template name" style="flex:1 1 220px;width:auto;margin:0">${btn('tsave', 'Save template', { p: 1, s: false })}</div></section>` : ''}`,
};
const svcLine = s => (s.c == null ? 'No price set' : `${V.money(s.c)} per ${s.u === 'month' ? 'month' : `${s.u} a month`}${s.m ? `, minimum ${s.m}` : ''}`);

// ---------- Draw ----------
function draw(top) {
  if (Help.touring() && !Help.moving()) Help.endTour(true);   // using the page for real ends the tour, and leaves you where you went
  compose(); V.done = null;
  const b = body(), D = S.draft, cu = U.setup, inStep = !U.home && !!D && !U.issued && !cu;
  const every = cu && cu !== 'sec';   // settings for every client: never shown under one client's review title
  $('qbTitle').textContent = every ? 'QBR settings for every client' : U.issued ? `${S.client}, ${U.issued.period} review` : D && !U.home ? `${S.client}, ${D.period || 'new'} review` : 'QBR builder';
  $('qbIntro').textContent = cu ? (cu === 'sec' ? 'Choose what’s in this review. Changes here affect only this client.' : 'Your standard look, services, planning rules and templates. A change here applies to every client’s draft and future reviews.') : 'Turn this client’s live data into a quarterly review you can present.';
  $('qbActs').innerHTML = inStep ? `${btn('home', 'All reviews', { s: false })} ${btn('cust', 'Add or change sections', { v: 'sec', s: false })}` : '';
  b.classList.add('qb');
  b.innerHTML = cu ? `${every ? `<div class="qb-tabs" role="tablist" aria-label="QBR settings for every client">${TABS.map(([k, t]) => `<button type="button" role="tab" id="qbt-${k}" aria-controls="qbPanel" aria-selected="${k === cu}" tabindex="${k === cu ? 0 : -1}" data-a="cust" data-v="${k}">${t}</button>`).join('')}</div>` : ''}<div class="qb-two"><div${every ? ` id="qbPanel" role="tabpanel" aria-labelledby="qbt-${cu}"` : ''}>${C[cu]()}${every ? '' : `<section class="qb-card"><h2>Looking for colours, prices or templates?</h2><p class="qb-lead">Those are shared by every client, so they have their own screen.</p>${btn('cust', 'Open settings for every client', { v: 'look' })}</section>`}</div><aside class="qb-pv" id="qbPv"></aside></div><div class="qb-foot"><span class="qb-mid"><span id="qbFoot"></span><span id="qbSaved" aria-hidden="true">${esc($('statusLine').textContent)}</span></span>${btn('cdone', 'Done', { p: 1, s: false })}</div>`
    : U.issued ? issuedView() : !D || U.home ? homeView()
    : `<ol class="qb-steps">${STEPS.map(([a, c], i) => `<li><button type="button" data-a="go" data-v="${i}" class="${stepDone(i) ? 'done' : ''}" ${i === U.step ? 'aria-current="step"' : ''}><b>${a}</b><span>${c}</span></button></li>`).join('')}</ol>${VIEW[U.step]()}<div class="qb-foot">${U.step ? btn('go', 'Back', { v: U.step - 1, s: false }) : btn('home', 'Back', { s: false })}<span class="qb-mid"><span id="qbFoot"></span><span id="qbSaved" aria-hidden="true">${esc($('statusLine').textContent)}</span></span>${U.step < 4 ? btn('go', `Next: ${STEPS[U.step + 1][0]}`, { p: 1, v: U.step + 1, s: false }) : btn('finish', 'Finish review', { p: 1, s: false })}</div>`;
  if (!SET_PAGE) Help.guide({ id: 'qbr', acts: document.querySelector('.page-acts'), head: document.querySelector('.page-head'), offer: !D, run: () => { if (S.draft) startTour(); else Help.tour(Help.guideSteps(Guides.GUIDES.qbr)); } });   // a draft has its own offer (tourOffer)
  drawPv(); foot();
  const fits = $('qbFits'); if (fits) { const bad = Q.slides(V).map((x, i) => ({ ...x, n: i + 1 })).filter(x => tooFull(x.h)); fits.innerHTML = bad.map(x => `<div class="qb-chk">${chip('c-warn', 'Check')}<p><strong>${x.n}. ${esc(x.title)}</strong> has more text than fits, so the end is cut off.</p>${btn('cust', 'Shorten it', { v: 'sec' })}</div>`).join(''); }
  if (top) { hideToast(); window.scrollTo(0, 0); $('main').focus({ preventScroll: true }); }
}
const focusables = () => [...body().querySelectorAll('button:not(:disabled),a[href],input,select,textarea,summary')].filter(n => n.offsetParent !== null && !n.closest('#qbPv'));
const redo = (k, q) => {
  const y = window.scrollY, a = document.activeElement, at = a && body().contains(a) ? focusables().indexOf(a) : -1;
  draw(); if (k) jump(k); window.scrollTo(0, y);
  let n = q && document.querySelector(q);
  if (n && n.closest('details:not([open])')) n = n.closest('details').querySelector('summary');   // moved into a folded list
  if (!n && at >= 0) { const f = focusables(); n = f[Math.min(at, f.length - 1)]; }                // gone: the control now in its place
  if (n) n.focus({ preventScroll: true });
};
const css = v => CSS.escape(v);

// ---------- Present ----------
// The main review and the appendix are counted apart, so the presenter knows when the main part ends.
const place = (s, i) => { const k = s.findIndex(x => x.key === 'appx'); return k < 0 ? `${i + 1} of ${s.length}` : i < k ? `${i + 1} of ${k}${i === k - 1 ? ' · appendix next' : ''}` : i === k ? 'Appendix' : `Appendix ${i - k} of ${s.length - k - 1}`; };
function show(at = 1) {
  const iss = U.issued, s = iss ? iss.slides : Q.slides(compose()); U.sh = Math.max(0, Math.min(U.sh, s.length - 1));
  const n = $('qbShow'); n.hidden = false;
  n.innerHTML = `<div class="st"><div class="sl" style="${esc(iss ? iss.vars : Q.vars(V))}">${s[U.sh].h}</div></div><div class="ct"><button type="button" data-a="sh" data-v="-1">Back</button><span aria-live="polite">${place(s, U.sh)}</span><button type="button" data-a="sh" data-v="1">Next</button><button type="button" data-a="end">End</button></div>`;
  n.querySelector(`[data-a="sh"][data-v="${at}"]`).focus();   // stay on the button that was pressed
}
function end() {
  if ($('qbShow').hidden) return;
  $('qbShow').hidden = true; window.qbr.fullscreen({ on: false }).catch(() => {});
  if (U.back && U.back.isConnected) U.back.focus();
  if (S.draft && !U.issued && U.step === 3 && !U.setup) toast('Finished presenting?', () => A.go(4), 'Record decisions');
}
// Nothing serious is left out silently: each High item is added back or has a reason before presenting or exporting.
function gated() {
  const g = U.issued ? [] : Q.open(compose()); if (!g.length) return false;
  A.go(3); toast(`${Q.pl(g.length, 'item needs', 'items need')} fixing, or a reason, first.`);
  const n = document.querySelector(`#l-${g[0].kind}-${css(g[0].x.id)} input`); if (n) n.focus();
  return true;
}

// ---------- Changes ----------
const edit = (kind, id) => { const e = S.draft.edits[kind]; return (e[id] = e[id] || {}); };
// The editable record behind an item or action: the MSP's own entry, or the edits kept beside a generated one.
const rec = (kind, id) => kind === 'urgent' ? { set why(t) { deal(id).note = t; } } : kind === 'last' ? { set why(t) { (S.draft.lastWhy = S.draft.lastWhy || {})[id] = t; } } : kind === 'rw' || kind === 'rwa' ? { set why(t) { edit(kind === 'rw' ? 'items' : 'acts', id).rw = t; } } : kind === 'why' ? { set why(t) { (S.draft.why = S.draft.why || {})[id] = t; } } : S.draft.own[kind].find(x => x.id === id) || edit(kind, id);
const deal = id => { const u = (S.draft.urgent = S.draft.urgent || {}); return (u[id] = u[id] || { s: '', note: '' }); };
const sec = id => S.draft.secs.find(x => x.id === id);
const nid = p => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const svcOf = id => S.setup.services.find(x => x.id === id);
function pull(list, i, msg, what) { const x = list.splice(i, 1)[0]; U.open = null; later(what); redo(); toast(msg, () => { list.splice(i, 0, x); later(what); redo(); }); }
async function reload(top) { S = await window.qbr.state({ envId: S ? S.envId : undefined }); if (!S.facts) return noData(); draw(top); }
function useTemplate(id) {
  const t = TPL().find(x => x.id === id); if (!t) return;
  const old = structuredClone(S.draft), was = S.draft.secs, want = t.built ? t.secs.map(Q.entry).map(q => ({ ...q, on: true, title: Q.LIB[q.t].n, v: q.v || {} })) : t.secs, used = new Set();
  const next = want.map(q => { const many = Q.LIB[q.t].many, o = was.find(x => x.t === q.t && !used.has(x.id) && (!many || x.title === V.fill(q.title))), n = Q.newSec(q.t, o ? o.id : nid('s'), q.on !== false); if (o) used.add(o.id); return { ...n, ...(o && o.sub ? { sub: o.sub } : {}), ...(q.app ? { app: true } : {}), title: q.title, v: { ...n.v, ...(o ? o.v : {}), ...q.v } }; });
  // Sections with this client's own content stay in the review, hidden, rather than being lost.
  for (const o of was) if (!next.some(n => n.id === o.id)) next.push({ ...o, on: !!Q.LIB[o.t].many && o.on });
  S.draft.secs = next; S.draft.tpl = t.id; U.open = null; later(); redo('sum');
  toast(`“${t.n}” applied. This client’s own content was kept.`, () => { S.draft = old; later(); redo(); });
}
async function act(fn, b) { if (b) b.disabled = true; try { await fn(); } catch (err) { say(cleanErr(err)); toast(cleanErr(err)); } finally { if (b && b.isConnected) { b.disabled = false; if (document.activeElement === document.body) b.focus({ preventScroll: true }); } } }

// The owner's first question is "what are we paying you for?", so an empty answer is asked for before the slides open.
const workEmpty = () => { const x = S.draft.secs.find(q => q.t === 'work' && q.on); return !!x && !Q.LIB.work.r(V, x).length; };
async function askWork(v, b) {
  const got = {}, on = e => { const k = e.target.dataset && e.target.dataset.work; if (k) got[k] = e.target.value; }; document.addEventListener('input', on);
  const ok = await confirmBox({ title: 'What did you do for them this quarter?', yes: 'Add it and present', alt: 'Present without it', html: `<p class="qb-lead">“${esc(Q.LIB.work.n)}” is empty, so the client won’t see what their fee paid for. A line or two is enough.</p><label class="qb-fl">Finished for them. One per line<textarea rows="3" maxlength="4000" data-work="proj" placeholder="For example: Moved the office to the new firewall"></textarea></label><label class="qb-fl" style="margin-top:10px">Problems you prevented. One per line<textarea rows="2" maxlength="4000" data-work="prev" placeholder="For example: Blocked a fake invoice email sent to accounts"></textarea></label><label class="qb-fl" style="margin-top:10px">Requests dealt with<input type="text" maxlength="200" data-work="req" placeholder="For example: 148"></label>` });
  document.removeEventListener('input', on); if (!ok) return;
  const n = Object.entries(got).filter(([, t]) => t.trim());
  if (ok === true && n.length) { const x = S.draft.secs.find(q => q.t === 'work'); for (const [k, t] of n) x.v[k] = t; later(); redo(); } else U.workOk = true;   // asked once each visit
  A.present(v, b && b.isConnected ? b : document.querySelector('[data-a=present]'));
}
const A = {
  home: () => { U.home = true; U.issued = null; U.setup = null; draw(1); },
  go: v => { U.home = false; U.issued = null; U.setup = null; U.open = null; U.edit = null; U.step = +v; U.pv = 1; if (U.step === 2) U.pv = Math.max(0, Q.slides(compose()).findIndex(s => s.key === 'plan')); draw(1); },
  start: (_v, b) => act(async () => { await flush(); S = await window.qbr.start({ envId: S.envId }); A.go(0); }, b),
  discard: async () => { if (!await confirmBox({ title: 'Discard this draft?', html: '<p class="qb-lead" style="margin-bottom:0">Everything you’ve typed for this review is deleted. Finished reviews stay.</p>', yes: 'Discard draft', danger: 1 })) return; act(async () => { dirty = ''; clearTimeout(timer); await chain; await window.qbr.discard({ envId: S.envId }); U.home = false; await reload(1); say('Draft discarded'); }); },
  issued: (v, b) => act(async () => { U.issued = await window.qbr.open({ envId: S.envId, id: v }); draw(1); }, b),
  reopen: (_v, b) => act(async () => { const r = await window.qbr.reopen({ envId: S.envId, id: U.issued.id }); U.issued = null; U.home = false; U.step = 4; await reload(1); toast(`Reopened. The slides use live figures again.${r.undone ? ` ${Q.pl(r.undone, 'Action plan item')} set back to open.` : ''}`); }, b),
  pv: v => { U.pv += +v; drawPv(); }, refresh: (_v, b) => act(refresh, b),
  edit: v => { U.edit = U.edit === v ? null : v; redo(); const i = V.items.find(x => x.id === v); if (i) jumpText(i.g, i.t); const n = document.querySelector(`#i-${css(v)} ${U.edit ? 'input' : '[data-a=edit]'}`); if (n) n.focus({ preventScroll: true }); },
  reset: v => { const e = edit('items', v); delete e.t; delete e.b; delete e.rw; later(); redo('risk'); },
  tog: v => { const r = rec('items', v), i = V.items.find(x => x.id === v), f = on => { r.on = on; later(); redo(i.g, `#i-${css(v)} [data-a=tog]`); }; const was = i.on; f(!was); if (was) { compose(); const L = i.g === 'risk' ? stillOn(v) : []; toast(L.length ? `Hidden from the risks slide. Still on: ${L.map(k => ALSO[k]).join(', ')}.` : 'Hidden from the client.', () => f(true)); } },
  drop: v => { const l = S.draft.own.items; pull(l, l.findIndex(x => x.id === v), 'Removed.'); }, dropact: v => { const l = S.draft.own.acts; pull(l, l.findIndex(x => x.id === v), 'Removed.'); },
  ev: (v, b) => { const p = document.querySelector(`#i-${css(v)} .qb-ev`); p.hidden = !p.hidden; b.setAttribute('aria-expanded', String(!p.hidden)); },
  conf: v => { rec('items', v).ok = true; later(); redo('win', `#i-${css(v)} [data-a=edit]`); },
  own: v => { const i = { id: nid('o:'), g: v, sev: 'Medium', t: '', b: '', on: true }; S.draft.own.items.push(i); later(); A.edit(i.id); const n = document.querySelector(`#i-${css(i.id)} input`); if (n) { n.scrollIntoView({ block: 'center' }); n.select(); } },
  addact: () => { const a = { id: nid('o:'), t: 'New action', o: 'both', d: '', c: null, ask: true, by: S.draft.date || '', on: true }; S.draft.own.acts.push(a); later(); redo('plan'); const n = document.querySelector(`#p-${css(a.id)} input`); n.scrollIntoView({ block: 'center' }); n.select(); },
  sumreset: () => { S.draft.sum = null; later(); redo('sum'); },
  backin: (v, b) => {
    if (b.dataset.kind === 'last') { delete S.draft.last[v]; if (S.draft.lastWhy) delete S.draft.lastWhy[v]; later(); redo(); toast('Status set back to what the data shows.'); return; }
    if (b.dataset.kind === 'items' && V.acts.some(a => a.id === v && !a.on)) rec('acts', v).on = true;   // one row for both, so it brings both back
    if (/^rw/.test(b.dataset.kind)) { const e = edit(b.dataset.kind === 'rw' ? 'items' : 'acts', v); delete e.t; delete e.b; delete e.rw; later(); redo(); toast('Original wording restored.'); return; }
    if (b.dataset.kind === 'why') {
      if (v === 'age' || v === 'unread') { act(refresh, b); return; }
      const x = S.draft.secs.find(q => q.t === v); if (x) x.on = true; else S.draft.secs.splice(Math.min(S.draft.secs.length, Q.CORE.indexOf(v)), 0, Q.newSec(v, nid('s')));
      later(); redo(); toast('Section added back.'); return;
    }
    const r = rec(b.dataset.kind, v); r.on = true; r.why = ''; later(); redo(); toast('Added back.'); },
  present: (v, b) => { Help.close(); if (!S.draft && !U.issued) return; if (gated()) return; if (!U.issued && !U.workOk && workEmpty()) { askWork(v, b); return; } U.back = b; U.sh = +v || 0; hideToast(); show(); window.qbr.fullscreen({ on: true }).catch(() => {}); },
  sh: v => { U.sh += +v; show(+v); }, end,
  pdf: (_v, b) => { if (gated()) return; act(async () => { await flush(); say('Making the PDF…'); const f = await window.qbr.pdf({ envId: S.envId, ...(U.issued ? { id: U.issued.id } : {}) }); say(f ? `Saved to ${f}` : ''); }, b); },
  // Two copies, two audiences: the choice is made each time, and the client's copy is the one that's ticked.
  pptx: async (_v, b) => {
    if (gated()) return; let notes = false; const on = e => { if (e.target.name === 'qbPpt') notes = e.target.value === 'me'; }; document.addEventListener('change', on);
    const opt = (v, t, d, ck) => `<label class="qb-opt"><input type="radio" name="qbPpt" value="${v}"${ck ? ' checked' : ''}><span><b>${t}</b>${d}</span></label>`;
    const ok = await confirmBox({ title: 'Save as PowerPoint', html: `<p class="qb-lead">Titles, text, tables and charts can all be edited in PowerPoint. Changes you make there don’t come back to this review.</p>${opt('client', 'To share with the client', 'Slides only. No talking points or notes.', 1)}${opt('me', 'For you to present from', 'Talking points and your own notes go in the speaker notes. Don’t send this copy to the client.')}`, yes: 'Save' });
    document.removeEventListener('change', on); if (!ok) return;
    act(async () => { await flush(); say('Making the PowerPoint file…'); const f = await window.qbr.pptx({ envId: S.envId, notes, ...(U.issued ? { id: U.issued.id } : {}) }); say(f ? `Saved to ${f}` : ''); if (f) toast('PowerPoint file saved.'); }, b);
  },
  notes: () => { if (gated()) return; act(async () => { const f = await window.portal.exportFile({ name: `${S.client}-QBR-${S.draft.period}-internal-notes`, ext: 'txt', label: 'Text', content: notes() }); if (f) say(`Saved to ${f}`); }); },
  tour: () => startTour(), notour: () => { tourDone(); redo(); toast('You can take the tour any time from About.'); },
  big: (v, b) => big(v, b), edslide: (v, b) => big(U.pv, b, '[data-ctx]'),
  talkout: () => act(async () => { const f = await window.portal.exportFile({ name: `${S.client}-QBR-${S.draft.period}-talking-points`, ext: 'txt', label: 'Text', content: talkText() }); if (f) say(`Saved to ${f}`); }),
  addnew: () => { const l = S.draft.secs, was = structuredClone(S.draft); for (const t of Q.CORE) if (!l.some(x => x.t === t)) { const before = Q.CORE.slice(0, Q.CORE.indexOf(t)).reverse().find(k => l.some(x => x.t === k)); l.splice(before ? l.findIndex(x => x.t === before) + 1 : 0, 0, Q.newSec(t, nid('s'))); } const gd = l.find(x => x.t === 'good'); if (gd && S.draft.rev < 3) gd.on = false;   // its points are on the left of the new side-by-side slide
    S.draft.rev = 5; later(); redo('score'); toast('New slides added. Your edits were kept.', () => { S.draft = was; later(); redo(); }); },
  addgoal: () => { U.goals = (U.goals || 0) + 1; if (U.big) U.big('[data-goals] [data-goal]:nth-last-child(2) input'); else redo(null, '[data-goals] [data-goal]:nth-last-child(2) input'); },
  value: () => { let x = S.draft.secs.find(q => q.t === 'work'); if (x) x.on = true; else { const l = S.draft.secs, g = l.findIndex(q => q.t === 'goal'), m = l.findIndex(q => q.t === 'sum'); l.splice(Math.max(g, m) + 1, 0, x = Q.newSec('work', nid('s'))); } later(); U.setup = 'sec'; U.open = x.id; draw(1); jump(x.id); const n = document.querySelector(`#${css(x.id)} .qb-se [data-k=req]`); if (n) { n.scrollIntoView({ block: 'center' }); n.focus({ preventScroll: true }); } },
  // A promise in writing, so it's never one click: each action is listed, and can be left out.
  setinc: async () => {
    const L = blanks(), off = new Set(), on = e => { const k = e.target.dataset && e.target.dataset.inc; if (k) e.target.checked ? off.delete(k) : off.add(k); }; document.addEventListener('change', on);
    const ok = await confirmBox({ title: 'Include these at no extra cost?', html: `<p class="qb-lead">The slides and the recap will say they’re included in the client’s service. Untick anything outside their agreement.</p>${L.map(a => `<label class="qb-sw"><input type="checkbox" data-inc="${esc(a.id)}" checked> ${esc(V.fill(a.t))}</label>`).join('')}`, yes: 'Mark as included' });
    document.removeEventListener('change', on); const ids = L.map(a => a.id).filter(x => !off.has(x)); if (!ok || !ids.length) return;
    for (const id of ids) rec('acts', id).c = 0; later(); redo('plan'); toast(`${Q.pl(ids.length, 'action')} marked as included.`, () => { for (const id of ids) rec('acts', id).c = null; later(); redo('plan'); });
  },
  plangaps: () => { const ids = unplanned(); for (const id of ids) rec('acts', id).on = true; later(); redo('plan'); toast(`${Q.pl(ids.length, 'action')} added to the plan.`, () => { for (const id of ids) rec('acts', id).on = false; later(); redo('plan'); }); },
  goals: () => { if (!S.draft.secs.some(x => x.t === 'goal' && x.on)) { const x = S.draft.secs.find(q => q.t === 'goal'); if (x) x.on = true; else S.draft.secs.splice(1, 0, Q.newSec('goal', nid('s'))); later(); } A.go(0); const n = document.querySelector('[data-gk]'); if (n) n.focus(); },
  oldown: () => { const was = structuredClone(S.draft.secs); for (const o of S.facts.prev.own) if (!S.draft.secs.some(x => x.t === o.t && x.title === o.title)) S.draft.secs.push({ ...Q.newSec(o.t, nid('s')), ...structuredClone(o), on: true }); later(); redo(); toast('Added at the end. Check the words are still right.', () => { S.draft.secs = was; later(); redo(); }); },
  small: () => useTemplate('b-small'),
  gapadd: k => { const g = Q.GAPS[k], s = { id: nid('svc'), n: g.n, w: g.w, v: g.v, u: g.u, c: null, m: null }; S.setup.services.push(s); later('setup'); redo(null, `[data-gap="${k}"]`); toast(`${g.n} is on your service list. Tick it to recommend it.`); },
  app: v => { const x = sec(v); x.app = !x.app; later(); redo(v, `#${css(v)} [data-a=app]`); },
  appall: () => { const was = structuredClone(S.draft.secs), L = S.draft.secs.filter(x => x.on && Q.DETAIL.includes(x.t)), to = !L.every(x => x.app); for (const x of L) x.app = to; later(); redo(); toast(to ? 'The detail is now in an appendix, after the main review.' : 'Moved back into the main review.', () => { S.draft.secs = was; later(); redo(); }); },
  nonew: () => { S.draft.rev = 5; later(); redo(); },
  copy: async () => { if (!U.issued && Q.undecided(compose()) && !await confirmBox({ title: 'Some decisions aren’t recorded', html: '<p class="qb-lead" style="margin-bottom:0">The recap will say “not recorded yet” for those.</p>', yes: 'Copy anyway' })) return; return navigator.clipboard.writeText($('qbRecap').textContent).then(() => toast('Recap copied.'), () => toast('Couldn’t copy. Select the text instead.')); },
  finish: (_v, b) => {
    const stop = Q.blocked(compose());
    if (stop) {
      if (stop.at === 'gate') { gated(); return; }
      if (stop.at === 'date') A.go(0);
      toast(stop.m);
      const n = document.querySelector(stop.at === 'date' ? '[data-d=date]' : stop.at === 'agreed' ? '[data-d=agreed]' : `#d-${css(stop.id)} ${stop.who ? '[data-k=who]' : 'input'}`); if (n) n.focus(); return;
    }
    act(async () => {
      await flush();
      const p = await window.qbr.finish({ envId: S.envId, dry: true }), n = s => p.changes.filter(c => c.status === s), li = l => `<ul class="qb-list">${l.map(c => `<li>${esc(c.title)}</li>`).join('')}</ul>`;
      const html = `<p class="qb-lead" style="margin-bottom:0">This locks the slides and figures.${p.future ? ` <strong>The meeting date, ${esc(Q.long(p.date))}, hasn’t happened yet.</strong>` : ''}</p>${n('progress').length ? `<h3 style="margin-top:14px">Action plan: ${n('progress').length} set to In progress</h3>${li(n('progress'))}` : ''}${n('accepted').length ? `<h3 style="margin-top:14px">Action plan: ${n('accepted').length} set to Risk accepted</h3>${li(n('accepted'))}` : ''}${p.changes.length ? '' : '<p class="qb-note" style="margin-top:12px">Nothing on the Action plan changes.</p>'}`;
      if (!await confirmBox({ title: 'Finish this review?', html, yes: 'Finish and lock' })) return;
      const r = await window.qbr.finish({ envId: S.envId }); S = await window.qbr.state({ envId: S.envId }); U.issued = await window.qbr.open({ envId: S.envId, id: r.id }); draw(1); say('Review finished');
      toast(r.problem ? `Finished, but the Action plan wasn’t updated: ${r.problem}` : `Finished and locked.${r.updated ? ` ${Q.pl(r.updated, 'Action plan item')} updated.` : ''}`);
    }, b);
  },
  cust: v => { const was = U.setup; U.setup = v; U.open = null; U.home = false; if (!was) U.pv = 1; if (v === 'look') U.pv = 0; const other = !was || (was === 'sec') !== (v === 'sec'); draw(other); if (v === 'svc') jump('recs'); if (v === 'rul') jump('road'); if (!other) { const n = document.querySelector(`.qb-tabs [data-v=${v}]`); if (n) n.focus(); } },
  need: v => { const x = S.draft.secs.find(q => q.t === v); if (x) x.on = true; else S.draft.secs.push(Q.newSec(v, nid('s'))); later(); redo(v); },
  cdone: () => { if (SET_PAGE) { flush().then(() => { location.href = 'settings.html#qbr'; }); return; } U.setup = null; U.open = null; if (!S.draft) U.home = true; draw(1); },
  op: v => { U.open = U.open === v ? null : v; redo(v, `#${css(v)} [data-a=op]`); }, sop: v => { U.open = U.open === v ? null : v; redo('recs', `[data-a=sop][data-v="${css(v)}"]`); },
  mv: (v, b) => { const l = S.draft.secs, i = l.findIndex(x => x.id === v), d = +b.dataset.d; l.splice(i + d, 0, l.splice(i, 1)[0]); later(); redo(v, `#${css(v)} [data-d="${d}"]:not(:disabled)`); },
  adds: v => { const [ty, lay] = v.split(':'), x = Q.newSec(ty, nid('s')); if (lay) { x.v.lay = lay; x.title = `New ${lay.toLowerCase()} section`; } S.draft.secs.push(x); U.open = x.id; later(); redo(x.id); $(x.id).scrollIntoView({ block: 'center' }); const n = document.querySelector(`#${css(x.id)} .qb-se input`); if (n) { n.focus({ preventScroll: true }); if (lay || ty === 'head') n.select(); } },
  dup: v => { const l = S.draft.secs, i = l.findIndex(x => x.id === v), c = { ...structuredClone(l[i]), id: nid('s') }; c.title = `${c.title} copy`.slice(0, 80); l.splice(i + 1, 0, c); U.open = c.id; later(); redo(c.id); },
  rm: v => pull(S.draft.secs, S.draft.secs.findIndex(x => x.id === v), 'Section removed.'),
  unup: v => { if (v === 'photo') { S.setup.look.photo = ''; later('setup'); redo('cover'); } else { sec(v).v.src = ''; later(); redo(v); } },
  acc: v => { S.setup.look.accent = v; later('setup'); redo('cover', `[data-a=acc][data-v="${v}"]`); },
  sadd: () => { const s = { id: nid('svc'), n: 'New service', w: '', v: '', u: 'month', c: null, m: null }; S.setup.services.push(s); U.open = s.id; later('setup'); redo(); const n = document.querySelector('.qb-se input'); n.focus(); n.select(); },
  srm: v => pull(S.setup.services, S.setup.services.findIndex(x => x.id === v), 'Service removed for every client.', 'setup'),
  tuse: useTemplate, tdef: v => { S.setup.def = v; later('setup'); redo(); },
  tdel: v => { const T = S.setup.templates, d = S.setup.def, i = T.findIndex(x => x.id === v), t = T.splice(i, 1)[0]; if (d === v) S.setup.def = ''; later('setup'); redo(); toast('Template deleted.', () => { T.splice(i, 0, t); S.setup.def = d; later('setup'); redo(); }); },
  // Only structure is kept. Typed text and pictures are left out here, and again by the main process; the client's name in a title becomes {{client}}.
  tsave: () => { const n = $('qbTname').value.trim(); if (!n) { toast('Give the template a name first.'); $('qbTname').focus(); return; } const keep = ['figs', 'bool', 'pick']; S.setup.templates.push({ id: nid('t'), n, secs: S.draft.secs.filter(x => x.t !== 'img').map((x, i) => ({ ...(x.app ? { app: true } : {}), id: `s${i + 1}`, t: x.t, on: x.on, title: x.title.replaceAll(S.client, '{{client}}'), v: Object.fromEntries((Q.LIB[x.t].f || []).filter(f => keep.includes(f[2]) && x.v[f[0]] != null).map(f => [f[0], x.v[f[0]]])) })) }); later('setup'); redo(); toast(`“${n}” saved without any client details.`); },
  undo: () => { $('qbToast').hidden = true; const u = U.undo; U.undo = null; if (u) u(); },
};
function talkText() {
  const L = [`${S.client}: ${S.draft.period} review, talking points`, 'For the presenter only. Do not send to the client.', ''];
  Q.talk(V).forEach((t, i) => { if (t.again) return; L.push(`${i + 1}. ${t.title}`.toUpperCase()); for (const x of t.p) L.push(`  ${x.k}: ${V.fill(x.t)}`); if (t.note) L.push(`  Your notes: ${t.note}`); L.push(''); });
  return L.join('\r\n');
}
function notes() {
  const L = [`${S.client}: ${S.draft.period} review, internal notes`, 'For your team only. Do not send to the client.', `Data from ${Q.long(S.facts.pulledOn)}`, '', 'FINDINGS AND EVIDENCE'];
  for (const i of V.items.filter(x => !x.internal)) L.push(`- [${i.g === 'win' ? 'Win' : i.sev}] ${V.fill(i.t)} (${i.on ? 'shown' : 'hidden'})`, `  ${i.ev}`);
  const lo = Q.left(V); if (lo.length) { L.push('', 'LEFT OUT, WITH REASONS'); for (const q of lo) L.push(`- ${V.fill(q.t)}: ${q.x.why}`); }
  const int = V.items.filter(i => i.internal); if (int.length) { L.push('', 'YOUR TEAM’S HOUSEKEEPING'); for (const i of int) L.push(`- ${i.t}`); }
  return L.join('\n');
}
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && (b.closest('#qbBody') || b.closest('#qbActs') || b.closest('#qbShow') || b.closest('#qbToast')) && A[b.dataset.a]) A[b.dataset.a](b.dataset.v, b); });
// The bar's Present button shows this review's slides here, instead of hiding the menu round the builder.
document.addEventListener('click', e => { if (!e.target.closest('#presentBtn') || document.body.classList.contains('present')) return; e.preventDefault(); e.stopImmediatePropagation(); if (!S || (!S.draft && !U.issued)) { toast('Start a review first, then present it.'); return; } A.present(0, $('presentBtn')); }, true);
document.addEventListener('keydown', e => {
  if ($('qbShow').hidden) return;
  if (['ArrowRight', 'PageDown'].includes(e.key)) A.sh(1); else if (['ArrowLeft', 'PageUp'].includes(e.key)) A.sh(-1); else if (e.key === 'Escape') end();
  else if (e.key === 'Tab') { const f = [...$('qbShow').querySelectorAll('button')], i = f.indexOf(document.activeElement); f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus(); } else return;
  e.preventDefault(); e.stopPropagation();
}, true);

// Arrow keys move between the settings tabs, as on the app's other pages.
document.addEventListener('keydown', e => {
  if (!e.target.closest || !e.target.closest('.qb-tabs')) return; const t = [...document.querySelectorAll('.qb-tabs [role=tab]')], i = t.indexOf(e.target), n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: t.length - 1 }[e.key];
  if (n == null) return; e.preventDefault(); A.cust(t[(n + t.length) % t.length].dataset.v);
});
document.addEventListener('input', e => {
  const t = e.target, d = t.dataset, v = t.value, ck = t.checked; if (!t.closest('#qbBody,.qb-big') || d.up || t.id === 'qbTname') return;
  const num = x => (x === '' ? null : Math.max(0, +x || 0));
  if ('gk' in d) { const box = t.closest('[data-goals]'), x = sec(box.dataset.goals); x.v.rows = [...box.querySelectorAll('[data-goal]')].map(g => [...g.querySelectorAll('[data-gk]')].map(q => q.value.replace(/\|/g, '/').trim())).filter(q => q.some(Boolean)).map(q => q.join(' | ')).join('\n'); U.goals = box.querySelectorAll('[data-goal]').length - Q.lines(x.v.rows).length; later(); jump(x.id); foot(); return; }
  if (d.note) { setNote(t); return; }
  if (d.ctx || d.ctxown) { const k = d.ctx || d.ctxown, o = ((S.draft.ctx = S.draft.ctx || {})[k] = S.draft.ctx[k] || {}); if (d.ctx) o.t = v; else o.own = ck; later(); compose(); return; }
  if (d.d) { S.draft[d.d] = v; later(); if (d.d === 'sum') jump('sum'); if (['agreed', 'heard', 'next'].includes(d.d) && $('qbRecap')) { compose(); $('qbRecap').textContent = Q.recap(V); } if (d.d === 'period') $('qbTitle').textContent = `${S.client}, ${v || 'new'} review`; compose(); foot(); }
  else if ('tpl' in d) useTemplate(v);
  else if (d.l) { S.draft.last[d.l] = v; later(); jump('last'); }
  else if (d.i) { const r0 = rec('items', d.i); r0[d.k] = v; delete r0.rw; if (r0.id) delete r0.ok; later(); compose(); const i = V.items.find(x => x.id === d.i); if (d.k === 't') document.querySelector(`#i-${css(d.i)} h3`).textContent = V.fill(v); jumpText(i.g, i.t); }
  else if (d.pick) { const r = rec('acts', d.pick); r.on = ck; later(); redo('plan', `[data-pick="${css(d.pick)}"]`); }
  else if (d.p) { const r = rec('acts', d.p); r[d.k] = d.k === 'c' ? num(v) : d.k === 'ask' ? ck : v; if (d.k === 't') delete r.rw; if (d.k === 'ask' && ck && !V.acts.find(a => a.id === d.p).by) r.by = S.draft.date || S.today; later(); if (d.k === 'ask') redo(ck ? 'dec' : 'plan', `#p-${css(d.p)} [data-k=ask]`); else jump(d.k === 'by' ? 'dec' : 'plan'); }
  // A suggested service: ticking it recommends it, and puts the Recommended services slide before the plan if it isn't there.
  else if (d.gap) { const s = gapSvc(d.gap); (S.draft.svc[s.id] = S.draft.svc[s.id] || {}).on = ck; if (ck) { const l = S.draft.secs, x = l.find(q => q.t === 'recs'), at = l.findIndex(q => q.t === 'plan'); if (x) x.on = true; else l.splice(at < 0 ? l.length : at, 0, Q.newSec('recs', nid('s'))); } later(); redo('recs', `[data-gap="${css(d.gap)}"]`); }
  else if ('prices' in d) { S.draft.prices = ck; later(); redo('plan', '[data-prices]'); }
  else if (d.deal) { const u = deal(d.deal), i = S.facts.items.find(x => x.id === d.deal); Object.assign(u, { s: v, sig: (i && i.sig) || '', on: S.facts.pulledOn || '' }); later(); redo(null, `[data-deal="${css(d.deal)}"]`); }
  else if (d.why) { rec(d.kind, d.why).why = v; later(); const n = Q.open(compose()).length; $('qbGate').textContent = n ? gate(n) : 'Reasons recorded. You can present.'; const row = t.closest('.qb-chk'); row.querySelector('[data-gchip]').outerHTML = gateChip(d.kind, d.kind === 'urgent' && !(V.deal[d.why] || {}).s ? '' : v); row.querySelector('[data-short]').hidden = !v.trim() || Q.reason(v); }
  else if (d.out) { const o = (S.draft.out[d.out] = S.draft.out[d.out] || {}); o[d.k] = v; later(); compose(); if (d.k === 's') redo(null, `[data-out="${css(d.out)}"][value="${css(v)}"]`); $('qbRecap').textContent = Q.recap(V); $('qbTeam').innerHTML = teamHtml(Q.team(V)); }
  else if (d.son) { sec(d.son).on = ck; later(); redo(d.son, `[data-son="${css(d.son)}"]`); }
  else if (d.sec) { const x = sec(d.sec); if (d.k === 'sub') x.sub = v; else if (d.k === 'lay') { x.v.lay = v; later(); if (U.big) { compose(); U.big('[data-k=lay]'); return; } redo(x.id, `[data-sec="${css(x.id)}"][data-k=lay]`); return; } else if (d.k === 'title') { x.title = v; const h = document.querySelector(`#${css(x.id)} strong`); if (h) h.textContent = V.fill(v); } else if (d.hide) { const h = (x.v.hide || []).filter(n => n !== d.hide); x.v.hide = ck ? [...h, d.hide] : h; } else if (d.o) { const on = x.v[d.k] || Q.firstFigs(V); x.v[d.k] = ck ? [...on, d.o].slice(0, 4) : on.filter(q => q !== d.o); later(); if (U.big) { compose(); U.big(`[data-o="${css(d.o)}"]`); return; } redo(x.id, `[data-sec="${css(x.id)}"][data-o="${css(d.o)}"]`); return; } else x.v[d.k] = t.type === 'checkbox' ? ck : v; later(); jump(x.id); const c = document.querySelector(`#${css(x.id)} small`); if (c) c.textContent = count(x); }
  else if (d.svc) { const x = (S.draft.svc[d.svc] = S.draft.svc[d.svc] || {}); x[d.k] = d.k === 'on' ? ck : num(v); later(); jump('recs'); const s = S.draft.secs.find(q => q.t === 'recs'), c = s && document.querySelector(`#${css(s.id)} small`); if (c) c.textContent = count(s); }
  else if (d.look) { S.setup.look[d.look] = v; later('setup'); if (d.look === 'cover') redo('cover', '[data-look=cover]'); else { if (d.look === 'accent') document.querySelector('[data-hex]').value = v; if (d.look !== 'accent' && !U.pv) U.pv = 1; drawPv(); } }
  else if ('hex' in d) { let h = v.trim().toLowerCase(); if (h[0] !== '#') h = `#${h}`; const ok = Q.HEX.test(h); t.setAttribute('aria-invalid', String(!ok)); if (ok) { S.setup.look.accent = h; document.querySelector('[data-look=accent]').value = h; later('setup'); drawPv(); } }
  else if (d.cat) { const s = svcOf(d.cat); s[d.k] = d.k === 'c' || d.k === 'm' ? num(v) : v; later('setup'); compose(); const n = document.querySelector(`[data-st="${css(d.cat)}"]`); n.textContent = svcLine(s); if (d.k === 'n') n.previousElementSibling.textContent = v; jump('recs'); }
  else if (d.rule) { S.setup.rules[d.rule][d.k] = d.k === 'c' ? num(v) : +v; later('setup'); if (d.k !== 'c') redo('road', `[data-rule="${css(d.rule)}"][data-k=${d.k}]`); else jump('road'); }
});
document.addEventListener('change', e => {
  const k = e.target.dataset && e.target.dataset.up, f = e.target.files && e.target.files[0]; if (!k || !f) return;
  if (!/^image\/(png|jpeg)$/.test(f.type) || f.size > 2e6) { toast('Use a PNG or JPEG under 2 MB.'); e.target.value = ''; return; }
  const r = new FileReader(); r.onerror = () => toast('That picture could not be read.');
  r.onload = () => { setTimeout(() => U.big && U.big('[type=file]'), 30); if (k === 'photo') { S.setup.look.photo = r.result; later('setup'); redo('cover'); } else if (sec(k)) { sec(k).v.src = r.result; later(); redo(k); } }; r.readAsDataURL(f);
});
let dragId = null; const clearDrop = () => document.querySelectorAll('.qb-sec.drop').forEach(n => n.classList.remove('drop'));
document.addEventListener('dragstart', e => { dragId = (e.target.dataset && e.target.dataset.drag) || null; if (dragId) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.setDragImage($(dragId), 20, 20); } });
document.addEventListener('dragover', e => { const n = e.target.closest && e.target.closest('[data-section]'); if (!dragId || !n) return; e.preventDefault(); clearDrop(); n.classList.add('drop'); });
document.addEventListener('drop', e => { const n = e.target.closest && e.target.closest('[data-section]'); if (!dragId || !n) return; e.preventDefault(); if (n.id !== dragId) { const l = S.draft.secs, x = l.splice(l.findIndex(q => q.id === dragId), 1)[0]; l.splice(l.findIndex(q => q.id === n.id), 0, x); later(); redo(x.id); } dragId = null; });
document.addEventListener('dragend', () => { dragId = null; clearDrop(); });

// ---------- Start ----------
async function refresh() {
  await flush();
  const off = window.portal.onRefreshProgress(p => say(`Pulling from Liongard: page ${p.n + 1} of ${p.of}…`));
  try { const r = await window.portal.refreshAll(); await reload(); say(r.failed.length ? `${Q.pl(r.failed.length, 'page')} couldn’t refresh` : 'Refreshed'); } finally { off(); }
}
function noData() {
  $('qbActs').innerHTML = ''; body().className = 'pb qb';
  // Already being collected (the client was just picked): show that, and open the builder when it's done.
  const mine = x => x && window.SETTINGS && SETTINGS.env && +x.envId === +SETTINGS.env.ID;
  if (window.Pull && !noData.on) { noData.on = true; Pull.on(x => { if (!mine(x) || S.facts) return; if (x.end) { if (!x.stopped && !x.error) location.reload(); else { noData.card = null; noData(); } } else if (!noData.card) { noData.card = Pull.card({ envId: x.envId, client: S.client, note: 'The review is built from this client’s pages. It opens here as soon as they’re ready.' }); body().replaceChildren(noData.card); } }); if (noData.card) return; }
  body().innerHTML = `<section class="qb-card"><h2>Get this client’s data first</h2><p class="qb-lead">A review is built from ${esc(S.client)}’s pages in this app, and they aren’t on this computer yet. This reads them from Liongard; it changes nothing there.</p>${btn('refresh', 'Refresh all', { p: 1, s: false })}</section>`;
}
(async () => {
  try {
    const s = await paintHeader(); window.SETTINGS = s;
    if (!s.ready) { location.href = 'index.html'; return; }
    $('portalTitle').textContent = s.env.Name; $('crumbHome').textContent = s.env.Name;
    paintNav('qbr');
    S = await window.qbr.state({});
    const want = new URLSearchParams(location.search).get('setup');
    if (!S.facts) { noData(); return; }
    if (want && C[want] && want !== 'sec') { SET_PAGE = true; U.setup = want; if (want === 'look') U.pv = 0; } else U.home = true;
    draw();
    if (new URLSearchParams(location.search).get('tour') === '1' && Help.on() && !SET_PAGE) { if (S.draft) startTour(); else { try { localStorage.removeItem(TOUR); } catch {} toast('Start a review, then choose “Show me around”.'); } }
    if (S.warnings.length) toast(`Saved reviews: ${S.warnings.join(' ')}`);
  } catch (err) { body().innerHTML = `<div class="card state st-blind"><span class="st-ic" aria-hidden="true">!</span><div><h3>Couldn’t open the QBR builder</h3><p class="sub">${esc(cleanErr(err))}</p></div></div>`; }
})();
