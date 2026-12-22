// "Is it still working?" While a client's data is being collected from Liongard, every page says so: a spinner with the
// count in the top bar, and a card on the page that's waiting, with what's being read, the time so far and the number of
// requests (which keeps moving). main.js sends the state about once a second (client:pull): names and counts only.
'use strict';
(function (root) {
  const doc = root.document, P = root.portal, e = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const QUIET = 75000;   // no new request for this long (one request times out after 60 s): say Liongard is slow, not us
  let S = null, moved = 0, lastCalls = -1; const subs = new Set(), cards = new Set();
  const name = id => { const g = root.Shell && root.Shell.GROUPS, x = g && g.flatMap(y => y.items).find(y => y.id === id); return x ? x.t : ''; };
  const pl = (n, w) => `${n.toLocaleString('en-GB')} ${w}${n === 1 ? '' : 's'}`;
  const took = ms => { const s = Math.max(0, Math.round(ms / 1000)), m = Math.floor(s / 60); return m ? `${m} min ${s % 60} s` : pl(s, 'second'); };
  const spin = '<span class="pl-spin" aria-hidden="true"></span>';

  // What to say for a waiting page. c: { envId, client, page, since }.
  function words(c, now = Date.now()) {
    const mine = S && (c.envId == null || +S.envId === +c.envId), who = c.client || (mine && S.name) || 'this client';
    if (!S || !mine) return { title: `Collecting ${who}’s data from Liongard`, now: S ? `${S.name} is being collected first (${S.n} of ${S.of} pages). This page is taking its turn.` : `Reading ${name(c.page) || 'this page'}…`, bar: null, time: `${took(now - c.since)} so far` };
    const wait = S.waitUntil && S.waitUntil > now ? Math.ceil((S.waitUntil - now) / 1000) : 0;
    return { title: `Collecting ${who}’s data from Liongard`,
      now: wait ? `Pausing to stay within Liongard’s limit. Carrying on in ${pl(wait, 'second')}.` : now - moved > QUIET ? 'Liongard is slow to answer. The app is still waiting, and will try again by itself.' : `Now reading ${name(S.id) || 'the next page'}. ${S.n} of ${S.of} pages done.`,
      bar: S.of ? Math.max(4, Math.round(S.n / S.of * 100)) : null, time: `${took(now - S.startedAt)} so far · ${pl(S.calls || 0, 'request')} to Liongard` };
  }
  function paintCard(c) {
    if (!c.el.isConnected && c.was) { cards.delete(c); return; } if (c.el.isConnected) c.was = true;
    const w = words(c), set = (k, t) => { const n = c.el.querySelector(`[data-pl="${k}"]`); if (n && n.textContent !== t) n.textContent = t; };
    set('title', w.title); set('now', w.now); set('time', w.time);
    const b = c.el.querySelector('.pl-bar'); b.classList.toggle('any', w.bar == null); b.firstElementChild.style.width = w.bar == null ? '' : `${w.bar}%`;
    if (w.bar == null) b.removeAttribute('aria-valuenow'); else b.setAttribute('aria-valuenow', String(w.bar));
  }
  // The loading card, kept up to date until it leaves the page. first: the page has nothing to show yet.
  function card(o = {}) {
    const el = doc.createElement('section'); el.className = 'card pl-card no-print'; el.setAttribute('aria-label', 'Collecting data');
    el.innerHTML = `${spin}<div class="pl-t"><h3 data-pl="title" role="status"></h3><p data-pl="now"></p><div class="pl-bar" role="progressbar" aria-label="Pages collected" aria-valuemin="0" aria-valuemax="100"><i></i></div><p class="pl-time" data-pl="time"></p><p class="sub">${o.note || 'The first time usually takes a minute or two, and longer for a big client. You can open other pages while you wait: it carries on, and each page fills in as its data arrives.'}</p></div>`;
    const c = { envId: o.envId, client: o.client, page: o.page, since: Date.now(), el }; cards.add(c); paintCard(c); return el;
  }

  // ---------- The top bar, on every page ----------
  function chip() {
    let n = doc.getElementById('pullChip'); const at = doc.getElementById('switcher');
    if (!S) { if (n) n.remove(); return; } if (!n) { if (!at) return; n = doc.createElement('span'); n.id = 'pullChip'; n.className = 'pl-chip'; n.innerHTML = `${spin}<span class="pl-long"></span><span class="pl-short" aria-hidden="true"></span>`; at.after(n); }
    n.title = `${words({ client: S.name }).title}. ${words({}).now} ${words({}).time}`;
    const l = `Collecting data: ${S.n} of ${S.of}`; if (n.children[1].textContent !== l) { n.children[1].textContent = l; n.children[2].textContent = `${S.n}/${S.of}`; }
  }
  function got(x) {
    if (!x) return; const end = !!x.end;
    if (end) S = null; else { if (x.calls !== lastCalls || (x.waitUntil && x.waitUntil > Date.now())) { moved = Date.now(); lastCalls = x.calls; } S = x; }
    paint(); for (const f of [...subs]) { try { f(x); } catch (err) { console.error('pull', err); } }
  }
  function paint() { chip(); for (const c of [...cards]) paintCard(c); }
  const on = f => { subs.add(f); if (S) f(S); return () => subs.delete(f); };
  // Errors in a page go to this computer's own fault log (main.js faults:page), which keeps no names. Every page loads this file.
  const fault = err => { if (!P || !P.reportFault) return; const x = err || {}, page = new URLSearchParams(root.location.search).get('id') || (root.location.pathname.split('/').pop() || '').replace('.html', '');
    try { Promise.resolve(P.reportFault({ page, name: x.name, message: x.message || String(err), stack: x.stack })).catch(() => {}); } catch {} };
  root.addEventListener('error', ev => { if (ev.error || ev.message) fault(ev.error || { name: 'Error', message: ev.message, stack: `${ev.filename}:${ev.lineno}` }); });
  root.addEventListener('unhandledrejection', ev => fault(ev.reason));
  root.Pull = { card, on, words, state: () => S, _got: got };
  if (P && P.onPull) { P.onPull(got); P.pullStatus().then(x => { if (x && !S) got(x); }).catch(() => {}); setInterval(() => { if (S || cards.size) paint(); }, 1000); }
})(window);
