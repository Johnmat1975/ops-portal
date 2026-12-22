// Top bar and app-wide chrome: the client switcher, the Light / System / Dark switch,
// the ⌘K / Ctrl K command bar, the client health ribbon, "Present to client", launcher and side-menu
// status and the Overview delta chips. Loaded after shared.js, before the page's own script.
// Nothing here calls Liongard: badges, dots and the ribbon come only from models already cached on this computer.
// The pure helpers at the top have no DOM access, so the tests can run them on their own.

const CH_THEME_KEY = 'lg-portal-theme';

// Light / System / Dark. 'system' clears the stored override, so the page follows the operating system again.
function themeApply(t, root, store) {
  const v = t === 'light' || t === 'dark' ? t : 'system';
  if (v === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', v);
  try { if (v === 'system') store.removeItem(CH_THEME_KEY); else store.setItem(CH_THEME_KEY, v); } catch {}
  return v;
}
function themePref(store) {
  let t = null; try { t = store.getItem(CH_THEME_KEY); } catch {}
  return t === 'light' || t === 'dark' ? t : 'system';
}

// Where to land after switching client: the same page (panel.html?id=…), without anything client-specific (?q=, #…).
function switchHref(href) {
  let u; try { u = new URL(href); } catch { return 'index.html'; }
  const file = u.pathname.split('/').pop() || 'index.html';
  if (file === 'panel.html') { const id = u.searchParams.get('id'); return id && /^[a-z-]+$/.test(id) ? `panel.html?id=${id}` : 'index.html'; }
  if (file === 'settings.html') return 'settings.html';
  return 'index.html';
}

// One short status for a page, from its model's KPI tiles: the first problem, else the first thing to review, else
// "All clear" when a tile was actually checked. A tile with no evidence ("—") never turns into an all-clear.
function pageBadge(m) {
  // A page can set its own badge (Compliance: "Set client profile", or distinct failing checks).
  if (m && m.badge && typeof m.badge.text === 'string' && ['act', 'review', 'ok', 'none'].includes(m.badge.tone)) return { text: m.badge.text, tone: m.badge.tone };
  if (m && m.badge === null) return null;
  const kpis = m && Array.isArray(m.kpis) ? m.kpis : [];
  if (!kpis.length) return null;
  const num = v => (typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d/.test(v) ? parseFloat(v) : NaN);
  const plain = v => typeof v === 'number' || /^\s*\d+\s*$/.test(String(v));   // "3", not "9 / 39" or "82%"
  // A plain count reads best on a badge ("Admins without MFA: 2"); a ratio ("Meet policy: 9 / 39") only if there's no count.
  const first = sev => kpis.find(k => k.sev === sev && plain(k.v) && num(k.v) > 0) || kpis.find(k => k.sev === sev && num(k.v) > 0);
  const label = k => `${k.k}: ${k.v}`;
  const bad = first('bad'); if (bad) return { text: label(bad), tone: 'act' };
  const warn = first('warn'); if (warn) return { text: label(warn), tone: 'review' };
  const none = first('none'); if (none) return { text: label(none), tone: 'none' };
  if (kpis.some(k => k.v === '—' || k.v == null)) return null;
  return kpis.some(k => k.sev === 'ok') ? { text: 'All clear', tone: 'ok' } : null;
}

// Calm the red: a launcher badge is red only when that page holds an open Critical or High action;
// otherwise a problem count shows amber. `hot` is the set of pages with one (from the cached Action plan), or null.
function hotPages(actionsModel) {
  if (!actionsModel || !Array.isArray(actionsModel.actions)) return null;
  const pages = new Set(actionsModel.actions.filter(a => ['open', 'progress', 'ticketed'].includes(a.status) && (a.risk === 'critical' || a.risk === 'high')).map(a => a.page));
  if (pages.size) { pages.add('overview'); pages.add('actions'); }
  return pages;
}
function calmBadge(id, b, hot) {
  if (!b || b.tone !== 'act') return b;
  return hot && hot.has(id) ? b : { ...b, tone: 'review' };
}
// Side-menu counts: how many critical and high actions are open on each page, grouped as the Overview's area
// cards group them (the mail-forwarding item counts under Email & domains in both). Red only for critical, amber for high, and always a number, so the menu ranks the pages instead of
// marking most of them with the same red dot. Nothing for medium or low.
function navCounts(areas) {
  const out = {};
  for (const a of areas || []) if (a && a.page && (a.critical || a.high)) { const c = out[a.page] = out[a.page] || { critical: 0, high: 0 }; c.critical += a.critical || 0; c.high += a.high || 0; }
  return out;
}
function navMark(c) {
  if (!c || !(c.critical || c.high)) return '';
  const words = [c.critical ? `${c.critical} critical` : '', c.high ? `${c.high} high` : ''].filter(Boolean).join(', ');
  return `<span class="nv-n ${c.critical ? 'crit' : 'high'}" aria-hidden="true" title="${words}">${c.critical || c.high}</span><span class="sr-only nv-sr">: ${words} open</span>`;
}

// Overview counts and the change since the last different snapshot (delta chips). Kept per instance and client.
function ovCounts(m) {
  const out = {};
  for (const k of (m && m.kpis) || []) if (typeof k.v === 'number') out[k.k] = k.v;
  return out;
}
function ovSnapNext(stored, counts, at) {
  const cur = stored && stored.cur;
  const keys = o => Object.keys(o || {}).sort().join('|');
  const same = cur && keys(cur.counts) === keys(counts) && Object.keys(counts).every(k => cur.counts[k] === counts[k]);
  if (same) return stored;   // unchanged: keep the baseline, so the chip still says what changed and since when
  return { prev: cur || null, cur: { at, counts } };
}
function sinceLabel(iso, now = Date.now()) {
  const d = new Date(iso); if (isNaN(d)) return '';
  const hrs = (now - d) / 36e5;
  if (hrs < 20 && new Date(now).toDateString() === d.toDateString()) return `since ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  if (hrs < 6.5 * 24) return `since ${d.toLocaleDateString('en-GB', { weekday: 'short' })}`;
  return `since ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
}
function ovDeltas(stored, now) {
  if (!stored || !stored.prev || !stored.cur) return {};
  const out = {};
  for (const [k, v] of Object.entries(stored.cur.counts)) {
    const p = stored.prev.counts[k];
    if (typeof p === 'number') out[k] = { d: v - p, since: sinceLabel(stored.prev.at, now) };
  }
  return out;
}
const CH_BETTER_UP = ['Looks fine'];   // tiles where a rise is good news

// Switcher for many clients: recent clients first (kept per instance on this computer), the
// rest by name; each with its last-known state from the Overview cached on this computer, and the age of that data.
function orderClients(list, recent) {
  const pos = new Map((recent || []).map((id, i) => [String(id), i]));
  const rec = list.filter(e => pos.has(String(e.ID))).sort((a, b) => pos.get(String(a.ID)) - pos.get(String(b.ID)));
  const rest = list.filter(e => !pos.has(String(e.ID))).sort((a, b) => String(a.Name).localeCompare(String(b.Name)));
  return { recent: rec, rest };
}
function recentNext(recent, id, max = 8) { return [String(id), ...(recent || []).map(String).filter(x => x !== String(id))].slice(0, max); }
function dataAge(iso, now = Date.now()) {
  const d = new Date(iso); if (!iso || isNaN(d)) return '';
  const h = (now - d) / 36e5;
  return h < 1 ? 'under an hour old' : h < 48 ? `${Math.round(h)} h old` : `${Math.round(h / 24)} days old`;
}
function stateHint(st, now) {
  if (!st) return '';
  const what = st.act ? `Act now: ${st.act}` : st.review ? `Review: ${st.review}` : st.unknown ? 'Couldn’t read' : 'Looks fine';
  return [what, dataAge(st.pulledOn, now) && `data ${dataAge(st.pulledOn, now)}`].filter(Boolean).join(' · ');
}
// Worst first: most Act now areas, then most Review, then the oldest data (Settings › Clients).
const worstFirst = (a, b) => (b.act - a.act) || (b.review - a.review) || (b.unknown - a.unknown) || String(a.pulledOn || '').localeCompare(String(b.pulledOn || ''));

// Initials for the client avatar: "Example Client" -> "EC".
const chInitials = name => (String(name || '').match(/[A-Za-z0-9]+/g) || ['?']).slice(0, 2).map(w => w[0].toUpperCase()).join('');

// ------------------------------------------------------------------------------------------------------------------
// Everything below touches the page.
let CH = { s: null, envs: null, sel: 0, items: [], loadingEnvs: false, states: null };
const chSafe = (fn, d) => { try { return fn(); } catch { return d; } };
// Present to client is a hard client-safe mode: no client list, no switcher, no ⌘K, no internal controls or links.
const chPresenting = () => typeof document !== 'undefined' && !!document.body && document.body.classList.contains('present');
const chKey = s => (s && s.env ? `${s.instance}|${s.env.ID}` : '');
const chSess = { get: (k, d) => chSafe(() => JSON.parse(sessionStorage.getItem(k) || 'null'), null) ?? d, set: (k, v) => chSafe(() => sessionStorage.setItem(k, JSON.stringify(v))) };
const chLocal = { get: (k, d) => chSafe(() => JSON.parse(localStorage.getItem(k) || 'null'), null) ?? d, set: (k, v) => chSafe(() => localStorage.setItem(k, JSON.stringify(v))) };

// ---------- Theme switch ----------
// The top bar has one theme button (shell.js cycles Light → Dark → Match system); Settings › Appearance has all three.
function paintTheme() {
  const t = themePref(localStorage);
  if (typeof Shell !== 'undefined') Shell.theme.paint();
  document.querySelectorAll('#themeSeg [data-v]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === t)));   // Settings › Appearance
}
function setTheme(t) { themeApply(t, document.documentElement, localStorage); paintTheme(); }

// ---------- Present to client ----------
// On a shared screen the client sees client wording (data-print-text, as in a PDF), a row of the pages that suit them, and
// "Person 3" in place of every name Liongard lists as a person, until someone chooses to show names. A page that's for the
// team isn't shown at all. Names and wording come back on exit.
const PR = { m: null, words: null, forEnv: '', swaps: [], masks: [], obs: null, run: 0, dev: new Map() };
const PR_ROLE = /^(admin|administrator|support|info|sales|office|accounts|helpdesk|reception|service|test|user|guest|root|scanner|backup|system|network|security|owner|unknown|everyone|liongard)$/i;
const PR_PEOPLE = /^(people|users|persons|members|dormant|unused|admins|leavers|staff)$/i;
// Every person's name, email and login in some page models → Map(lower-case text → "Person n"). One number per person;
// `base` keeps the numbers already given (Identity's people first), so "Person 4" is the same person on every page.
function personWords(models, base = new Map()) {
  const people = new Map(), seen = new Set();
  const isMail = v => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()), txt = v => (typeof v === 'string' ? v.trim() : '');
  const add = o => {
    const mail = [o.email, o.upn, o.mail, o.e].find(isMail); let name = [o.name, o.person, o.n, o.displayName, o.full].map(txt).find(Boolean) || '';
    if (/^[\w-]+(\.[\w-]+)+$/.test(name)) name = '';   // a domain with a contact address isn't a person
    const k = (mail || name).trim().toLowerCase(); if (!k) return;
    const set = people.get(k) || people.set(k, new Set()).get(k);
    for (const v of [mail, name, txt(o.username), txt(o.login)]) if (v && v.length > 3 && !PR_ROLE.test(v)) set.add(v.trim());
  };
  const walk = (o, key, deep) => {
    if (!o || typeof o !== 'object' || deep > 7 || seen.has(o)) return; seen.add(o);
    if (Array.isArray(o)) { for (const x of o) { if (typeof x === 'string') { if (PR_PEOPLE.test(key)) add(isMail(x) ? { email: x } : { name: x }); } else walk(x, key, deep + 1); } return; }
    if (/^(Person|Admin account|Guest)$/.test(o.kind) || [o.email, o.upn, o.mail, o.e].some(isMail) || (PR_PEOPLE.test(key) && !o.kind)) add(o);
    for (const [k, v] of Object.entries(o)) if (v && typeof v === 'object') walk(v, k, deep + 1);
  };
  for (const m of models) walk(m, '', 0);
  const out = new Map(base); let n = new Set(base.values()).size;
  for (const [, set] of [...people].sort((a, b) => a[0].localeCompare(b[0]))) { if (!set.size) continue; const old = [...set].map(v => out.get(v.toLowerCase())).find(Boolean), label = old || `Person ${++n}`; for (const v of set) if (!out.has(v.toLowerCase())) out.set(v.toLowerCase(), label); }
  return out;
}
const PR_MAIL = /[\w.+'’-]+@[\w-]+(?:\.[\w-]+)+/g, PR_PART = /[\w.+'’-]{2,}@(?![\w-])/g, PR_ALIAS = /(\b(?:named|display name|known as)\s+[“"])[^”"]+([”"])/gi;
// text → the same text with people's names replaced. Any email address goes, known or not, and so does the front half of one
// ("dlindgren@"), a quoted other name (Named “…”), and a device name with a listed person's surname or login in it.
function nameMasker(words) {
  const alts = [...words.keys()].filter(k => !k.includes('@')).sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'));
  const rx = alts.length ? new RegExp(`(?<![\\p{L}\\p{N}@])(?:${alts.join('|')})(?![\\p{L}\\p{N}@])`, 'giu') : null;
  const frag = new Set(); for (const [k, v] of words) { const at = k.indexOf('@'), one = at > 0 ? k.slice(0, at).replace(/[^\p{L}\p{N}]/gu, '') : / /.test(k) ? k.split(/\s+/).pop().replace(/[^\p{L}\p{N}]/gu, '') : k; if (one.length > 3 && !PR_ROLE.test(one) && /^Person/.test(v)) frag.add(one); }
  const inName = [...frag], device = x => { if (!/[-_\d]/.test(x) && x !== x.toUpperCase()) return x; if (!/[A-Z\d]/.test(x)) return x; const l = x.toLowerCase(); return inName.some(f => l.includes(f)) ? PR.dev.get(l) || PR.dev.set(l, `Device ${PR.dev.size + 1}`).get(l) : x; };
  return t => { let s = String(t).replace(PR_MAIL, e => words.get(e.toLowerCase()) || 'email hidden').replace(PR_PART, x => (PR_ROLE.test(x.slice(0, -1)) ? x : 'email hidden')).replace(PR_ALIAS, '$1name hidden$2'); if (rx) s = s.replace(rx, x => words.get(x.toLowerCase().replace(/\s+/g, ' ')) || 'Name hidden'); return inName.length ? s.replace(/[A-Za-z0-9][\w-]{4,}/g, device) : s; };
}
const prNames = () => chSafe(() => sessionStorage.getItem('lg-present-names') === '1', false);   // true: names are shown
const PR_FROM = ['identity', 'licences', 'network', 'ai'];   // the pages that list people; read from this computer only
const PR_ATTR = ['title', 'aria-label', 'data-s'];
function prMask(root, mask) {
  if (!root || (root.nodeType === 1 && root.closest('#sideNav,#presBar,.hero,script,style'))) return;
  const one = n => { const was = n.nodeValue, now = was && was.trim() ? mask(was) : was; if (now !== was) { n.nodeValue = now; PR.masks.push({ n, was, now }); } };
  const attrs = el => { for (const a of PR_ATTR) if (el.hasAttribute(a)) { const was = el.getAttribute(a), now = mask(was); if (now !== was) { el.setAttribute(a, now); PR.masks.push({ el, a, was, now }); } } };
  if (root.nodeType === 3) { one(root); return; } if (root.nodeType !== 1) return;
  const w = document.createTreeWalker(root, 5, { acceptNode: n => (n.nodeType === 1 && n.matches('#sideNav,#presBar,.hero,script,style') ? 2 : 1) });   // 5: elements and text
  attrs(root); for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeType === 3) one(n); else attrs(n);
}
// Items about our own monitoring, whatever page they're on; then any tab with nothing left in it for a client.
const PR_OURS = /monitoring gaps?|no liongard agent|launchpoint|aren’t reporting to liongard|liongard monitoring/i;
function prTag() {
  const body = document.getElementById('panelBody'); if (!body) return;
  body.querySelectorAll('.mt-check,.sb-fixes li,.sb-facts li,.kpi-c,.ag,.psec,.pt').forEach(n => { const t = n.classList.contains('psec') ? n.querySelector('.psec-h') : n.querySelector('b,h3,h4,.k,.pt-t') || n; if (t && PR_OURS.test(t.textContent)) n.classList.add('msp'); });
  body.querySelectorAll('.sb-boxes .sb-box').forEach(n => { if (n.querySelector('li') && ![...n.querySelectorAll('li')].some(l => !l.classList.contains('msp'))) n.classList.add('msp'); });
  const tabs = [...body.querySelectorAll('.ptabs .ptab')], shows = n => { if (n.nodeType === 3) return !!n.nodeValue.trim(); if (n.nodeType !== 1 || n.hidden || n.matches('.msp,.tech,.csvbar,.filters,.review-only,.sr-only,.legend,.xref,.hide-x,script,style')) return false; return n.matches('svg,img,canvas') || [...n.childNodes].some(shows); };
  for (const t of tabs) { const sec = document.getElementById(t.dataset.to), b = sec && sec.querySelector('.psec-body'); if (!sec) continue; const gone = sec.classList.contains('msp') || !b || ![...b.children].some(n => !n.matches('p.sub') && shows(n)); t.classList.toggle('pr-gone', gone); }
  const cur = tabs.find(t => t.getAttribute('aria-selected') === 'true'), next = tabs.find(t => !t.classList.contains('pr-gone')); if (cur && cur.classList.contains('pr-gone') && next) next.click();
}
function prUnmask() { for (const x of PR.masks.reverse()) { if (x.n) { if (x.n.nodeValue === x.now) x.n.nodeValue = x.was; } else if (x.el.getAttribute(x.a) === x.now) x.el.setAttribute(x.a, x.was); } PR.masks = []; }
function prSwap() { document.querySelectorAll('[data-print-text]').forEach(el => { if (PR.swaps.some(s => s.el === el)) return; PR.swaps.push({ el, html: el.innerHTML }); el.textContent = el.dataset.printText; }); }
function prStop() { if (PR.obs) { PR.obs.disconnect(); PR.obs = null; } PR.run++; prUnmask(); document.body.classList.remove('names-wait'); }
// Draw the page as the client should see it: after each page load, when Present starts, and when the names switch changes.
async function presentPaint(m) {
  if (m) PR.m = m;
  if (!chPresenting() || !document.querySelector('main')) return;
  // Rows about the data feed, on pages that don't mark them themselves.
  prTag();
  document.querySelectorAll('#panelBody dt').forEach(d => { if (/^(Inspector|Last good data)$/.test(d.textContent.trim())) [d, d.nextElementSibling].forEach(n => n && n.classList.add('msp')); });
  prStop(); const run = PR.run; prSwap(); prBar();
  if (prNames() || document.body.dataset.page === 'wallboard') return;   // the wallboard is the service desk's own screen
  document.body.classList.add('names-wait');   // nothing is on screen until the names are out of it
  try {
    const key = chKey(CH.s);
    if (!PR.words || PR.forEnv !== key) { const got = []; for (const p of PR_FROM) { try { got.push(await window.portal.cachedPanel(p)); } catch { got.push(null); } if (run !== PR.run) return; } PR.words = got.reduce((w, x) => personWords([x], w), new Map()); PR.known = !!got[0]; PR.forEnv = key; }
    PR.words = personWords([PR.m], PR.words);
    const mask = nameMasker(PR.words); prMask(document.body, mask); prBar();
    // Rows drawn later (a filter, a drawer, another tab) are masked before they're painted.
    PR.obs = new MutationObserver(l => { for (const r of l) { if (r.type === 'characterData') prMask(r.target, mask); else for (const n of r.addedNodes) if (n.isConnected) prMask(n, mask); } });
    PR.obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  } finally { if (run === PR.run) document.body.classList.remove('names-wait'); }
}
// The row under the top bar: the pages a client may see, and the names switch.
function prBar() {
  const bar = document.querySelector('.hero'); if (!bar || typeof Shell === 'undefined') return;
  let b = document.getElementById('presBar'); prGate();
  if (!chPresenting() || document.body.dataset.page === 'wallboard') { if (b) b.remove(); return; }
  const cur = document.body.dataset.page, on = prNames(), ready = CH.s && CH.s.ready;
  if (!b) { b = document.createElement('div'); b.id = 'presBar'; b.className = 'pres-bar no-print'; bar.after(b); b.addEventListener('click', e => { if (!e.target.closest('#presNames')) return; chSafe(() => (prNames() ? sessionStorage.removeItem('lg-present-names') : sessionStorage.setItem('lg-present-names', '1'))); if (typeof closeDrawer === 'function') closeDrawer(); presentPaint(); const n = document.getElementById('presNames'); if (n) n.focus(); }); }
  b.innerHTML = `${ready ? `<nav aria-label="Pages to show the client">${Shell.clientPages().map(x => `<a class="pn-a${x.id === cur ? ' on' : ''}" href="${pageHref(x)}"${x.id === cur ? ' aria-current="page"' : ''}>${esc(x.t)}</a>`).join('')}</nav>` : '<span></span>'}<button type="button" class="pn-b" id="presNames" aria-pressed="${on}" title="${on ? 'Replace people’s names with “Person 1”, “Person 2”' : `Hidden: names, logins and email addresses of everyone Liongard lists as a person, and device names with a surname or login in them. Not hidden: the client’s name, other device names, domains, shared accounts, and anyone Liongard doesn’t list.${PR.known === false ? ' This client’s identity data isn’t on this computer, so check for names yourself.' : ''}`}">${on ? 'Hide names' : 'Show names'}</button>`;
}
// A page for the team (Action plan, Lookup, Settings…) isn't put in front of a client: a short card stands in for it.
function prTeamOnly() { const p = document.body.dataset.page; return !!p && !['home', 'command', 'qbr', 'wallboard', 'reports'].includes(p) && typeof Shell !== 'undefined' && !Shell.clientPage(p); }
function prGate() {
  const stop = chPresenting() && prTeamOnly(); document.body.classList.toggle('present-stop', stop);
  if (stop && !$('presStop') && $('main')) $('main').insertAdjacentHTML('afterbegin', '<div class="card pres-stop" id="presStop" role="status"><h2>This page is for your team</h2><p>It isn’t shown while you’re presenting. Choose one of the pages above, or press Esc to leave Present.</p></div>');
}

function setPresent(on) {
  document.body.classList.toggle('present', on);
  if (!on) { prStop(); for (const s of PR.swaps) if (s.el.isConnected) s.el.innerHTML = s.html; PR.swaps = []; chSafe(() => sessionStorage.removeItem('lg-present-names')); prBar(); }
  document.body.classList.remove('nav-open');
  chSafe(() => { if (on) sessionStorage.setItem('lg-present', '1'); else sessionStorage.removeItem('lg-present'); });
  const q = $('shellSearch'); if (q) q.disabled = !!on;   // no search on a shared screen
  const b = $('presentBtn');
  if (b) { b.setAttribute('aria-pressed', String(on)); b.querySelector('span').textContent = on ? 'Exit present' : 'Present'; b.title = on ? 'Leave present mode (Esc)' : 'Present to client: hides the menu, client list and internal controls'; }
  // The switcher can't be used while presenting, so it leaves the tab order too.
  const sw = $('switcher'); if (sw) { sw.tabIndex = on ? -1 : 0; sw.setAttribute('aria-disabled', String(!!on)); }
  if (on) { closeCmd(); if (typeof closeDrawer === 'function') closeDrawer(); }
  if (on) presentPaint();
  if (window.VIEWS && window.VIEWS.wallboard && window.VIEWS.wallboard._fit) setTimeout(() => window.VIEWS.wallboard._fit(), 50);
}

// ---------- Settings arrive (every page, from paintHeader) ----------
const chRecentKey = s => `lg-recent:${s && s.instance}`;
function chromeSettings(s) {
  CH.s = s;
  if (s && s.env) chLocal.set(chRecentKey(s), recentNext(chLocal.get(chRecentKey(s), []), s.env.ID));
  const sw = $('switcher');
  if (sw) {
    sw.disabled = !s.hasKey;
    $('swAv').textContent = s.hasKey && s.env ? chInitials(s.env.Name) : '';
    $('swAv').hidden = !(s.hasKey && s.env);
    paintMeta();
  }
  // Pages that already have the Overview model in hand paint the ribbon themselves; others read the cached one.
  const page = document.body.dataset.page;
  if (s.ready && page !== 'home' && page !== 'overview' && window.portal && window.portal.cachedPanel) {
    window.portal.cachedPanel('overview').then(m => { if (m && CH.s === s) chromeModel('overview', m, { ribbonOnly: true }); }).catch(() => {});
  }
  if (typeof decorateNav === 'function') decorateNav();
  prBar();
}
function paintMeta() {
  const s = CH.s, el = $('swMeta'); if (!el || !s) return;
  if (!s.hasKey) { el.textContent = 'Not connected'; return; }
  if (!s.env) { el.textContent = 'Pick a client'; return; }
  const tools = chSess.get(`lg-tools:${chKey(s)}`, null), age = dataAge(chSess.get(`lg-age:${chKey(s)}`, null));
  // The age of the data on screen, not a position in Liongard's client list.
  el.textContent = [age ? `Data ${age}` : 'Switch client', tools != null ? `${tools} tool${tools === 1 ? '' : 's'} connected` : ''].filter(Boolean).join(' · ');
}
// Remembered for this session so the switcher can list clients without asking Liongard again.
function chromeEnvs(instance, list) { chSess.set('lg-envs', { instance, list: (list || []).map(e => ({ ID: e.ID, Name: e.Name })) }); CH.envs = null; paintMeta(); }
function chromeTools(s, n) { if (chKey(s)) chSess.set(`lg-tools:${chKey(s)}`, n); paintMeta(); }

// ---------- A page model arrived: data age (the client chip), badges, health strip, deltas ----------
// opts.ribbonOnly: from the cached Overview on another page. The data age shows once, in the client chip (paintMeta).
function chromeModel(id, m, opts = {}) {
  if (!m) return;
  const key = chKey(CH.s) || (m.instance && m.envId ? `${m.instance}|${m.envId}` : '');
  if (key) {
    const store = chSess.get(`lg-badges:${key}`, {});
    const b = pageBadge(m);
    if (b) store[id] = { ...b, ...(id === 'actions' ? { count: (m.kpis.find(k => k.k === 'Open actions') || {}).v } : {}) }; else delete store[id];
    chSess.set(`lg-badges:${key}`, store);
  }
  if (key && m.pulledOn) { chSess.set(`lg-age:${key}`, m.pulledOn); paintMeta(); }
  if (id === 'overview') { paintRibbon(m); if (key) chSess.set(`lg-nav:${key}`, navCounts(m.areas)); }
  if (id === 'overview' && document.body.dataset.page === 'overview' && !opts.badgeOnly) paintDeltas(m, key);
  decorateNav();
}
function chromeForget(id) {
  const key = chKey(CH.s); if (!key) return;
  const store = chSess.get(`lg-badges:${key}`, {}); delete store[id]; chSess.set(`lg-badges:${key}`, store);
}
// The health strip left the top bar: a page that wants it (Overview's status band) holds an
// element with id="ribbon", and Shell.healthStrip fills it with one labelled segment per area, worst first.
function paintRibbon(m) {
  const el = $('ribbon'); if (!el || typeof Shell === 'undefined') return;
  Shell.healthStrip(el, (m && m.areas) || []);
}
function paintDeltas(m, key) {
  if (!key) return;
  const k = `lg-ov-snap:${key}`;
  const next = ovSnapNext(chLocal.get(k, null), ovCounts(m), new Date().toISOString());
  chLocal.set(k, next);
  const deltas = ovDeltas(next);
  document.querySelectorAll('#panelBody .kpi[data-k]').forEach(el => {
    const x = deltas[el.dataset.k], v = el.querySelector('.v'); if (!x || !v || v.querySelector('.delta')) return;
    const better = CH_BETTER_UP.includes(el.dataset.k) ? x.d > 0 : x.d < 0;
    // the direction has a glyph, and whether it's good news is said in words, not only in colour.
    v.insertAdjacentHTML('beforeend', `<span class="delta ${x.d === 0 ? '' : better ? 'better' : 'worse'}" title="Change since this page last showed different numbers">${x.d === 0 ? 'no change' : `<span aria-hidden="true">${x.d > 0 ? '▲' : '▼'}</span> ${x.d > 0 ? '+' : '−'}${Math.abs(x.d)} ${esc(x.since)}<span class="sr-only">, ${better ? 'better' : 'worse'}</span>`}</span>`);
  });
}

// ---------- Side menu status: critical and high counts per page, and the open count on the Action plan ----------
function decorateNav() {
  const nav = document.getElementById('sideNav'); if (!nav || !CH.s) return;
  const store = chSess.get(`lg-badges:${chKey(CH.s)}`, {});
  const marks = chSess.get(`lg-nav:${chKey(CH.s)}`, {});
  nav.querySelectorAll('a[data-id]').forEach(a => {
    a.querySelectorAll('.nv-n,.nv-cnt,.nv-sr').forEach(n => n.remove());
    const b = store[a.dataset.id];
    if (a.dataset.id === 'actions' && b && typeof b.count === 'number' && b.count > 0) a.insertAdjacentHTML('beforeend', `<span class="nv-cnt" aria-hidden="true">${b.count}</span><span class="sr-only nv-sr">: ${b.count} open</span>`);
    else if (marks[a.dataset.id]) a.insertAdjacentHTML('beforeend', navMark(marks[a.dataset.id]));
  });
}

// ---------- Command bar ----------
function chPages() {
  const ready = CH.s && CH.s.ready;
  return [{ t: 'Portal home', href: 'index.html' },
    ...GROUPS.flatMap(g => g.items.map(x => ({ t: x.t, g: g.g === 'About this app' ? 'Settings' : g.g, href: ready ? (x.href || `panel.html?id=${x.id}`) : 'index.html' }))),
    { t: 'Settings', href: 'settings.html' }];
}
function cmdItems(q) {
  q = q.trim().toLowerCase();
  const hit = t => !q || t.toLowerCase().includes(q);
  const out = [];
  const s = CH.s || {};
  if (chPresenting()) return [{ none: 'Not available while presenting' }];   // never list clients (or anything) on a shared screen
  if (s.hasKey) {
    const envs = chSess.get('lg-envs', null);
    const list = envs && envs.instance === s.instance ? envs.list : null;
    const only = CH.mode === 'clients';   // the client dropdown lists every client and nothing else
    const { recent, rest } = orderClients(list ? list.filter(e => hit(e.Name)) : [], chLocal.get(chRecentKey(s), []));
    const cap = only ? Infinity : q ? 8 : 6;
    const rec = recent.slice(0, cap), cl = rest.slice(0, Math.max(0, cap - rec.length));
    const states = CH.states || {};
    const item = e => ({ t: e.Name, hint: [s.env && String(s.env.ID) === String(e.ID) ? 'Current client' : '', stateHint(states[e.ID]) || (only ? '' : 'Switch client, stay on this page')].filter(Boolean).join(' · '), env: e, tone: states[e.ID] ? (states[e.ID].act ? 'act' : states[e.ID].review ? 'review' : '') : '' });
    if (rec.length) { out.push({ grp: 'Recent clients' }); rec.forEach(e => out.push(item(e))); }
    if (cl.length || (CH.loadingEnvs && !rec.length)) out.push({ grp: rec.length ? 'Other clients' : 'Clients' });
    if (!list && CH.loadingEnvs) out.push({ none: 'Loading clients…' });
    cl.forEach(e => out.push(item(e)));
    if (only) { if (!out.some(x => !x.grp && !x.none) && !CH.loadingEnvs) out.push({ none: 'No client matches' }); return out; }
  }
  const pg = chPages().filter(p => hit(p.t)).slice(0, q ? 8 : 20);
  if (pg.length) { out.push({ grp: 'Pages' }); pg.forEach(p => out.push({ t: p.t, hint: p.g || 'Open', href: p.href })); }
  if (q && s.ready) { out.push({ grp: 'Lookup' }); out.push({ t: `Look up “${q}”`, hint: 'Person, device or domain', href: `panel.html?id=lookup&q=${encodeURIComponent(q)}` }); }
  if (!out.some(x => !x.grp && !x.none)) out.push({ none: 'Nothing matches' });
  return out;
}
function drawCmd() {
  const q = $('cmdQ').value;
  CH.items = cmdItems(q);
  const opts = CH.items.filter(x => !x.grp && !x.none);
  CH.sel = Math.min(Math.max(0, CH.sel), Math.max(0, opts.length - 1));
  let n = -1, grp = '';
  // a11y 12e: group headings are visual only; each option carries its group in its accessible name.
  $('cmdL').innerHTML = CH.items.map(x => {
    if (x.grp) { grp = x.grp; return `<li class="grp" role="presentation" aria-hidden="true">${esc(x.grp)}</li>`; }
    if (x.none) return `<li class="none" role="presentation">${esc(x.none)}</li>`;
    n++;
    return `<li class="opt${x.tone ? ` tone-${x.tone}` : ''}" role="option" id="cmdo-${n}" data-n="${n}" aria-selected="${n === CH.sel}"><span>${grp ? `<span class="sr-only">${esc(grp)}: </span>` : ''}${esc(x.t)}</span><small>${esc(x.hint || '')}</small></li>`;
  }).join('');
  // no empty IDREF when nothing matches, and the number of results is announced as you type.
  if (opts.length) $('cmdQ').setAttribute('aria-activedescendant', `cmdo-${CH.sel}`); else $('cmdQ').removeAttribute('aria-activedescendant');
  if ($('cmdN')) $('cmdN').textContent = `${opts.length} result${opts.length === 1 ? '' : 's'}`;
  const cur = document.getElementById(`cmdo-${CH.sel}`); if (cur) cur.scrollIntoView({ block: 'nearest' });
}
async function runCmd(n) {
  const x = CH.items.filter(i => !i.grp && !i.none)[n]; if (!x) return;
  if (x.env) {
    const s = CH.s || {};
    if (s.env && String(s.env.ID) === String(x.env.ID)) { closeCmd(); return; }
    await window.portal.selectEnvironment({ ID: x.env.ID, Name: x.env.Name });
    location.href = switchHref(location.href);
    return;
  }
  location.href = x.href;
}
function ensureCmd() {
  if ($('cmdk')) return;
  const d = document.createElement('div');
  d.id = 'cmdk'; d.className = 'cmdk no-print'; d.hidden = true;
  d.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-label="Jump to"><div class="sr-only" role="status" id="cmdN"></div><input id="cmdQ" type="text" role="combobox" aria-expanded="true" aria-controls="cmdL" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Jump to a client or a page, or look up a person, device or domain…" aria-label="Jump to">
    <ul id="cmdL" role="listbox" aria-label="Results"></ul><div class="foot"><span>↑ ↓ move</span><span>Enter open</span><span>Esc close</span></div></div>`;
  document.body.append(d);
  d.addEventListener('mousedown', e => { if (e.target === d) closeCmd(); });
  $('cmdQ').addEventListener('input', () => { CH.sel = 0; drawCmd(); });
  $('cmdQ').addEventListener('keydown', e => {
    const n = CH.items.filter(i => !i.grp && !i.none).length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); CH.sel = (CH.sel + (e.key === 'ArrowDown' ? 1 : -1) + n) % Math.max(1, n); drawCmd(); }
    else if (e.key === 'Enter') { e.preventDefault(); runCmd(CH.sel).catch(err => { $('statusLine') && ($('statusLine').textContent = `Couldn’t switch client: ${cleanErr(err)}`); }); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCmd(); }
    else if (e.key === 'Tab') e.preventDefault();   // keep focus in the dialog
  });
  $('cmdL').addEventListener('mousedown', e => { const li = e.target.closest('li[data-n]'); if (li) { e.preventDefault(); runCmd(+li.dataset.n).catch(() => {}); } });
}
// mode 'clients' (the top-bar dropdown): only the client list. 'all' (⌘K / Ctrl K, the bar's search field): clients,
// pages and lookup. q: text already typed in the bar's search field.
function openCmd(mode, anchor, q) {
  if (chPresenting() || !CH.s || !CH.s.hasKey) return;
  ensureCmd();
  // Opened from the side menu's "This client" box: drop down right under it instead of the middle of the screen.
  const box = $('cmdk').querySelector('.box');
  $('cmdk').classList.toggle('anchored', !!anchor);
  if (anchor) { const r = anchor.getBoundingClientRect(); box.style.left = `${Math.round(r.left)}px`; box.style.top = `${Math.round(r.bottom + 4)}px`; box.style.width = `${Math.round(Math.max(r.width, 320))}px`; }
  else { box.style.left = box.style.top = box.style.width = ''; }
  CH.mode = mode === 'clients' ? 'clients' : 'all';
  const clients = CH.mode === 'clients';
  $('cmdQ').placeholder = clients ? 'Search clients…' : 'Jump to a client or a page, or look up a person, device or domain…';
  $('cmdk').querySelector('.box').setAttribute('aria-label', clients ? 'Switch client' : 'Jump to');
  $('cmdk').hidden = false; if (typeof modalOn === 'function') modalOn($('cmdk')); $('cmdQ').value = typeof q === 'string' ? q : ''; CH.sel = 0; drawCmd(); $('cmdQ').focus();
  // The client list is only fetched when someone opens the switcher (it's a Liongard call), then kept for the session.
  const envs = chSess.get('lg-envs', null);
  if ((!envs || envs.instance !== CH.s.instance) && !CH.loadingEnvs && window.portal) {
    CH.loadingEnvs = true; drawCmd();
    window.portal.environments().then(list => { chromeEnvs(CH.s.instance, list); loadStates(); }).catch(() => {}).finally(() => { CH.loadingEnvs = false; if (!$('cmdk').hidden) drawCmd(); });
  } else loadStates();
}
// Last-known state per client, from each client's Overview cached on this computer (never a Liongard call). Recent
// clients first; kept for the session so the next page opens with them.
let statesRun = 0;
async function loadStates() {
  const s = CH.s; if (!s || !window.portal || !window.portal.cachedPanel) return;
  const envs = chSess.get('lg-envs', null); if (!envs || envs.instance !== s.instance) return;
  const sk = `lg-states:${s.instance}`;
  CH.states = { ...chSess.get(sk, {}), ...(CH.states || {}) };
  const run = ++statesRun;
  const { recent, rest } = orderClients(envs.list, chLocal.get(chRecentKey(s), []));
  for (const e of [...recent, ...rest]) {
    let st = null; try { st = await window.portal.cachedPanel('overview', e.ID); } catch {}
    if (run !== statesRun) return;
    if (st) CH.states[e.ID] = st; else delete CH.states[e.ID];
    chSess.set(sk, CH.states);
    if ($('cmdk') && !$('cmdk').hidden) drawCmd();
  }
}
// Focus goes back to whatever opened the bar (a table, a field, the switcher), or to the switcher.
function closeCmd() {
  const c = $('cmdk'); if (!c || c.hidden) return; c.hidden = true; statesRun++;
  const back = typeof modalOff === 'function' && modalOff();
  const sw = $('switcher'); if (!back && sw && !sw.disabled) sw.focus();
}

// ---------- Wiring ----------
function initChrome() {
  paintTheme();
  document.addEventListener('shell:theme', paintTheme);   // the bar's theme button (shell.js) changed it
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paintTheme);
  // The bar's search field opens the command bar with what was typed (shell.js calls this hook).
  if (typeof Shell !== 'undefined') Shell.hooks.search = (q, from) => { if (!chPresenting()) openCmd('all', null, q); };
  const mac = /Mac/i.test(navigator.platform || navigator.userAgent || '');
  if ($('swKbd')) $('swKbd').textContent = mac ? '⌘K' : 'Ctrl K';
  if ($('switcher')) { $('switcher').title = `Switch client (${mac ? '⌘K' : 'Ctrl K'} also jumps to any page)`; $('switcher').addEventListener('click', () => openCmd('clients')); }
  if ($('presentBtn')) $('presentBtn').addEventListener('click', () => setPresent(!document.body.classList.contains('present')));
  if (chSafe(() => sessionStorage.getItem('lg-present') === '1', false)) setPresent(true);
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && String(e.key || '').toLowerCase() === 'k') { e.preventDefault(); if (!chPresenting()) openCmd('all'); }
  });
  // Present: links to other pages and into Liongard do nothing (the client sees this client's page and nothing else).
  document.addEventListener('click', e => {
    if (!chPresenting()) return;
    const a = e.target.closest && e.target.closest('a.xp, a.lg, #ribbon a, #sideNav a, a.crumb-link, #launcher a.lc:not([data-client])');
    if (a) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  // Esc leaves present mode, unless it's closing something else first (the drawer, the command bar, a pop-out or menu).
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !document.body.classList.contains('present')) return;
    if (document.getElementById('drawer') || document.getElementById('cpDr') || ($('cmdk') && !$('cmdk').hidden) || document.querySelector('details.pt[open], details.menu[open], dialog[open]') || document.fullscreenElement) return;
    setPresent(false);
  }, true);
}
if (typeof document !== 'undefined' && document.getElementById) initChrome();
