// App shell: the screen router, the lock, focus handling, the live region, banners, confirm dialogs and
// the tiny DOM helper every screen uses. Wave 2c (14 Dec 2026): the top bar and the side menu are the Ops Portal's own
// (../shell.js); this file fills them, draws each screen's Ops page header and the panel's tab row (section tabs, or the
// wizard's steps). One page (index.html), many screens; each screen file
// calls App.register(id, def) and the shell draws it into <main>. Navigation is always App.go from a real <button>,
// never a hash link (brief rule 6).
//
// Screen definition: App.register(id, { title, needs, step?, nav?, render(view, params, nav) → cleanup? })
//   nav:   which section tab is lit (aria-current="page") on this screen: 'new' (the wizard: its steps replace the tabs) |
//          'home' | 'drafts' | 'history' | 'drift' | 'brand' | 'settings' | null. Defaults to NAV_OF below, then the id.
//   needs: 'none'   open with no key (Connect only)
//          'key'    needs a saved key (or the dev-only synthetic client)
//          'client' needs a key and a picked client; otherwise the client picker opens first and comes back here
//   render may be async. It returns an optional cleanup function, run when the user leaves the screen
//   (S5 uses it to unsubscribe from run:progress). nav.alive is false once the user has moved on, so a late IPC
//   answer never paints over the next screen.
//
// Safety: data from Liongard or the MSP only ever reaches the page as textContent (App.h never parses HTML).
// The renderer talks to main through window.lgcr only (preload); it never sees the key.
'use strict';

(function () {
  const doc = document;
  const ST = window.LGCR_STATUS;
  const $ = id => doc.getElementById(id);
  // Unified app (0.11.0): one Light / System / Dark choice for the whole app, kept under the Ops Portal's key
  // (chrome.js CH_THEME_KEY). The old Compliance Reports key is still read once, so an earlier choice carries over.
  const THEME_KEY = 'lg-portal-theme';
  const OLD_THEME_KEY = 'lgcr-theme';

  // ---------- DOM helper: h('button', { class, text, on: { click } }, ...children) ----------
  const BOOL_PROPS = new Set(['hidden', 'disabled', 'checked', 'required', 'readOnly', 'open', 'multiple', 'selected', 'indeterminate']);
  function h(tag, props, ...kids) {
    const el = doc.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = String(v);
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (BOOL_PROPS.has(k)) el[k] = true;
      else if (k === 'value') el.value = String(v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    return add(el, kids);
  }
  function add(el, kids) {
    for (const k of [kids].flat(Infinity)) {
      if (k == null || k === false || k === '') continue;
      el.append(typeof k === 'string' || typeof k === 'number' ? doc.createTextNode(String(k)) : k);
    }
    return el;
  }

  // ---------- Icons: static stroke paths (no data), drawn as inline SVG ----------
  const ICONS = {
    plus: ['M12 5v14', 'M5 12h14'],
    draft: ['M4 20h4l10-10-4-4L4 16z', 'M13.5 6.5l4 4'],
    history: ['M3 12a9 9 0 1 0 3-6.7', 'M3 4v4h4', 'M12 7v5l3 2'],
    drift: ['M3 17l5-5 4 4 8-8', 'M15 8h5v5'],
    brand: ['M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.3 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z'],
    settings: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z'],
    chev: ['M9 6l6 6-6 6'],
    back: ['M15 6l-6 6 6 6'],
    lock: ['M6 11h12v10H6z', 'M8 11V8a4 4 0 0 1 8 0v3'],
    sun: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'],
    monitor: ['M3 4h18v12H3z', 'M8 20h8'],
    moon: ['M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'],
    client: ['M4 21V5l8-3 8 3v16', 'M9 21v-5h6v5', 'M8 8h.01M12 8h.01M16 8h.01M8 12h.01M12 12h.01M16 12h.01'],
    info: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 16v-5', 'M12 8h.01'],
    warn: ['M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', 'M12 9v4', 'M12 17h.01'],
    error: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M15 9l-6 6M9 9l6 6'],
    check: ['M20 6L9 17l-5-5'],
    home: ['M3 11l9-8 9 8', 'M5 10v10h14V10', 'M10 20v-6h4v6'],
    menu: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
    chevDown: ['M6 9l6 6 6-6'],
    // About tiles
    user: ['M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
    file: ['M14 3H6v18h12V7z', 'M14 3v4h4', 'M9 13h6', 'M9 17h6'],
    search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M21 21l-5-5'],
    hash: ['M4 9h16', 'M4 15h16', 'M10 3L8 21', 'M16 3l-2 18'],
  };
  function icon(name, cls) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('class', `app-ic${cls ? ` ${cls}` : ''}`);
    for (const d of ICONS[name] || []) { const p = doc.createElementNS(NS, 'path'); p.setAttribute('d', d); svg.append(p); }
    return svg;
  }

  // ---------- Small building blocks screens share ----------
  const errorText = err => String((err && err.message) || err || 'Something went wrong.');

  // A banner: kind 'info' | 'warn' | 'error' | 'ok'. role=alert only for errors the user just caused (opts.alert).
  function banner(kind, title, body, actions) {
    return h('div', { class: `app-banner app-banner--${kind}`, role: kind === 'error' ? 'alert' : null },
      icon(kind === 'ok' ? 'check' : kind === 'info' ? 'info' : kind === 'warn' ? 'warn' : 'error', 'app-banner-ic'),
      h('div', { class: 'app-banner-b' }, title ? h('p', { class: 'app-banner-t', text: title }) : null, body ? [body].flat().map(t => (typeof t === 'string' ? h('p', { text: t }) : t)) : null,
        actions && actions.length ? h('div', { class: 'app-actions' }, actions) : null));
  }
  function btn(label, onClick, { kind = 'secondary', icon: ic, type = 'button', id, disabled, describedby, cls } = {}) {
    return h('button', { type, id, class: `app-btn app-btn--${kind}${cls ? ` ${cls}` : ''}`, disabled, 'aria-describedby': describedby, on: onClick ? { click: onClick } : null },
      ic ? icon(ic) : null, h('span', { text: label }));
  }
  // The page header every screen starts with (Wave 2c, 14 Dec 2026: the Ops page header,
  // ui-ux-compliance-reports.md UX3): breadcrumb, one h1, a lead line ending in an inline "How this is worked out" link
  // (the screen's help from guide.js, UX10), and the actions on the right (.page-acts). With no actions of its own a
  // screen gets the section's: a status line and "+ New report" (Overview adds "Report data"). The element is returned
  // so a screen can keep updating it (the builder repaints its lead); when it is put into the view, the shell moves it
  // into the header slot above the panel (adoptHead), so it sits where every Ops page has its header.
  function pageHead(title, lead, actions) {
    const id = doc.body.dataset.screen || '';
    const helpData = window.LGCR_GUIDE && id && window.LGCR_GUIDE.HELP ? window.LGCR_GUIDE.HELP[id] : null;
    const help = helpData && window.LGCR_GUIDE.helpFor ? window.LGCR_GUIDE.helpFor(id) : null;
    const how = help ? h('button', { type: 'button', class: 'app-link app-howlink', id: 'howLink', 'aria-controls': help.id, 'aria-expanded': String(!help.hidden) }, 'How this is worked out') : null;
    if (how) how.addEventListener('click', () => { const open = help.hidden; help.hidden = !open; how.setAttribute('aria-expanded', String(open)); window.LGCR_GUIDE.setHelpOpen(open); });
    const guide = window.LGCR_GUIDES ? window.LGCR_GUIDES.button(id) : null;   // this tab's own short guide
    const terms = window.Help && window.Help.REPORTS[id] ? window.Help.termsEl(window.Help.REPORTS[id]) : null;   // the words this screen uses in a particular way
    const acts = ((actions && actions.length ? actions : defaultActions(id)) || []).filter(Boolean);
    if (guide) acts.splice(acts[0] && acts[0].classList && acts[0].classList.contains('status-line') ? 1 : 0, 0, guide);   // after the status text, as on every Ops page
    return h('header', { class: 'page-head app-head' },
      crumbs(id, title),
      h('div', { class: 'phead' },
        h('div', { class: 'phead-t app-head-t' },
          h('div', { class: 'ph-title' }, h('h1', { id: 'screenTitle', tabindex: '-1', text: title })),
          lead || how ? h('p', { class: 'app-headlead' }, lead ? h('span', { class: 'app-lead', text: lead }) : null, lead && how ? ' ' : null, how) : null,
          help, terms),
        acts && acts.length ? h('div', { class: 'page-acts app-actions no-print' }, acts) : null),
      window.LGCR_GUIDES ? window.LGCR_GUIDES.offer(id) : null);
  }
  // Breadcrumb: <Client> › QBR & commercial › Compliance reports [› sub-screen]. The client links to its Overview, as
  // the client's pages do; "Compliance reports" goes to the Overview tab when it isn't the current page.
  const SUB_CRUMB = { drafts: 'Drafts', history: 'Report history', version: 'Report history', compare: 'Report history', drift: 'Drift', brand: 'Brand',
    builder: 'Drafts', issue: 'Drafts', about: 'About', connect: 'Connect to Liongard' };
  function crumbs(id, title) {
    const s = settings || {};
    const parts = [];
    const link = (t, fn, href) => h('a', { href: href || 'index.html', class: 'crumb-link', on: fn ? { click: ev => { ev.preventDefault(); fn(); } } : null }, t);
    const sep = () => h('span', { 'aria-hidden': 'true', text: '›' });
    if (id === 'settings') {
      parts.push(link('Settings', null, '../settings.html'), link('Compliance reports', null, '../settings.html#reports'), h('span', { 'aria-current': 'page', text: title }));
    } else if (fromCompliance()) {
      // The client's profile, opened from Compliance at a glance: that page is its parent.
      if (s.env) parts.push(link(s.env.Name, null, '../panel.html?id=overview'));
      parts.push(h('span', { text: 'QBR & commercial' }), link('Compliance at a glance', null, '../panel.html?id=compliance'), h('span', { 'aria-current': 'page', text: 'Client profile' }));
    } else {
      if (s.env) parts.push(link(s.env.Name, null, '../panel.html?id=overview'));
      parts.push(h('span', { text: 'QBR & commercial' }));
      const key = current ? navKeyOf(current.id, current.params) : null;
      const sub = key === 'new' ? 'New report' : SUB_CRUMB[id] || (id === 'client' ? 'Pick a client' : null);
      if (!sub || id === 'home') parts.push(h('span', { 'aria-current': 'page', text: 'Compliance reports' }));
      else {
        parts.push(link('Compliance reports', () => go('home')));
        if (['version', 'compare', 'builder', 'issue'].includes(id)) parts.push(link(sub, () => go(SECTION_OF_SUB[id])), h('span', { 'aria-current': 'page', text: title }));
        else parts.push(h('span', { 'aria-current': 'page', text: sub }));
      }
    }
    const kids = [];
    parts.forEach((p, i) => { if (i) kids.push(sep()); kids.push(p); });
    return h('nav', { class: 'crumb', 'aria-label': 'Breadcrumb' }, kids);
  }
  const SECTION_OF_SUB = { version: 'history', compare: 'history', builder: 'drafts', issue: 'drafts' };
  // A screen that learns its real title late (an issued version's report title) renames the h1 and the breadcrumb.
  function setTitle(t) {
    adoptHead();
    const h1 = $('screenTitle'); if (h1) h1.textContent = t;
    const cur = doc.querySelector('#pageHead .crumb [aria-current="page"]');
    if (cur && current && SECTION_OF_SUB[current.id]) cur.textContent = t;
  }
  // The section's own header actions: what the reports are doing (status line), Report data on Overview, + New report.
  function defaultActions(id) {
    const s = settings || {};
    if (!s.hasKey || ['connect', 'settings', 'about'].includes(id)) return null;
    const key = current ? navKeyOf(current.id, current.params) : null;
    if (key === 'new') return null;   // the wizard puts Continue here itself (wizardBar)
    const status = h('span', { class: 'status-line', id: 'rptStatus', role: 'status' });
    paintStatus(status);
    return [status,
      id === 'home' ? btn('Report data', () => go('settings'), { id: 'reportDataBtn' }) : null,
      btn('New report', () => newReport(), { kind: 'primary', icon: 'plus', id: 'navNew' })].filter(Boolean);
  }
  function loading(text) {
    return h('div', { class: 'app-loading', role: 'status' }, h('span', { class: 'app-spin', 'aria-hidden': 'true' }), h('span', { text: text || 'Loading…' }));
  }
  // Null-safe DOM filling: Element.append(null) would print "null", so screens use these instead.
  const fill = (el, ...kids) => { el.replaceChildren(); return add(el, kids); };
  const put = (el, ...kids) => add(el, kids);
  function card(...kids) { return h('section', { class: 'app-card' }, kids); }

  // The new-report spine (UX §2): Client → Profile → Frameworks → Evidence → Build. Done steps are buttons back.
  const STEPS = [
    { id: 'client', label: 'Client', screen: 'client', params: { purpose: 'new' } },
    { id: 'profile', label: 'Profile', screen: 'profile' },
    { id: 'frameworks', label: 'Frameworks', screen: 'frameworks' },
    { id: 'collect', label: 'Evidence', screen: 'collect' },
    { id: 'builder', label: 'Build', screen: null },
  ];
  // steps(currentId, { done }?): with `done` (the step ids the wizard's state says are finished, U3) a step before the
  // current one is marked done only if it is in that list; otherwise it shows "to do" and is still a button back.
  // Without `done`, every step before the current one counts as done (the v0.1 behaviour).
  // Wave 2c: the steps are the panel's tab row. On a wizard screen steps draws them there and returns null (so
  // `put(view, steps(…), …)` keeps working); called anywhere else it just returns the element.
  function stepsEl(currentId, opts) {
    const at = STEPS.findIndex(s => s.id === currentId);
    const done = opts && Array.isArray(opts.done) ? new Set(opts.done) : null;
    return h('nav', { class: 'app-steps app-tabs', 'aria-label': 'New report steps' },
      h('ol', null, STEPS.map((s, i) => {
        const label = h('span', { class: 'app-steps-l' }, h('span', { class: 'app-steps-n', 'aria-hidden': 'true', text: String(i + 1) }), h('span', { text: s.label }));
        if (i === at) return h('li', { class: 'is-current', 'aria-current': 'step' }, label, h('span', { class: 'sr-only', text: ' (current step)' }));
        if (i < at && s.screen && (!done || done.has(s.id))) return h('li', { class: 'is-done' }, h('button', { type: 'button', class: 'app-steps-b', on: { click: () => go(s.screen, s.params || {}) } }, label, h('span', { class: 'sr-only', text: ' (done: go back)' })));
        if (i < at && s.screen) return h('li', { class: 'is-todo is-open' }, h('button', { type: 'button', class: 'app-steps-b', on: { click: () => go(s.screen, s.params || {}) } }, label, h('span', { class: 'app-steps-todo', text: 'to do' }), h('span', { class: 'sr-only', text: ': go back' })));
        return h('li', { class: 'is-todo' }, label);
      })));
  }
  function steps(currentId, opts) {
    const el = stepsEl(currentId, opts);
    const slot = $('tabs');
    if (slot && current && navKeyOf(current.id, current.params) === 'new') { slot.replaceChildren(el); return null; }
    return el;
  }
  // The wizard's action bar: the screen's own Back / Continue row becomes a bar that sticks to the foot of the
  // window while the step is in view (CSS .app-wizbar), with a one-line summary between the buttons, and Continue is
  // repeated in the header. wizardBar({ next, summary }) takes the screen's real Continue button, which stays where the
  // screen's logic expects it (inside its form); the header copy clicks it and follows its label and disabled state.
  // { bar: false } puts only the header copy (a step whose Continue sits inside a card). Returns { setSummary(text) }.
  function wizardBar({ next, summary, bar = true } = {}) {
    const sum = h('p', { class: 'app-wizbar-sum', text: summary || '' });
    const row = bar && next && next.closest('.app-actions');
    if (row) { row.classList.add('app-wizbar'); row.insertBefore(sum, next); }
    adoptHead();
    const head = $('pageHead') && $('pageHead').querySelector('.phead');
    if (next && head) {
      head.querySelectorAll('.app-head-next').forEach(x => x.remove());   // a step that moves on (Collect → Build) swaps it
      const copy = btn(next.textContent.trim(), () => { if (next.isConnected && !next.disabled) next.click(); }, { kind: 'primary', id: next.id ? `${next.id}Head` : null, cls: 'app-head-next' });
      // The copy follows the real button: its label, disabled and hidden state, and it goes when the button leaves the page.
      const sync = () => { if (!copy.isConnected && obs) { obs.disconnect(); return; } copy.disabled = !!next.disabled; copy.hidden = !!next.hidden || !next.isConnected; copy.lastChild.textContent = next.textContent.trim(); };
      let obs = null;
      if (typeof MutationObserver === 'function') {
        obs = new MutationObserver(sync);
        obs.observe(next, { attributes: true, attributeFilter: ['disabled', 'hidden'], childList: true, subtree: true, characterData: true });
        if ($('viewBody')) obs.observe($('viewBody'), { childList: true, subtree: true });
      }
      let acts = head.querySelector('.page-acts');
      if (!acts) { acts = h('div', { class: 'page-acts app-actions no-print' }); head.append(acts); }
      acts.append(copy);
      sync();
    }
    return { setSummary: t => { sum.textContent = t || ''; } };
  }

  // ---------- Live region: one polite status line, never moves focus ----------
  let liveTimer = null;
  function announce(text) {
    const el = $('live');
    if (!el) return;
    el.textContent = '';
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => { el.textContent = text; }, 30);   // re-set so the same text is read again
  }

  // ---------- Dialogs: native <dialog>, focus trapped by showModal, Esc closes, focus returns to the opener ----------
  // confirmDialog({ title, body: string|string[], confirm, danger, check }) → Promise<boolean>
  //   check: a sentence the user must tick before the confirm button works (for deletes that can't be undone).
  function confirmDialog({ title, body, confirm = 'Confirm', cancel = 'Cancel', danger = false, check = null }) {
    return new Promise(resolve => {
      const opener = doc.activeElement;
      const tid = `dlg-${Math.random().toString(36).slice(2, 8)}`;
      const okBtn = btn(confirm, null, { kind: danger ? 'danger' : 'primary' });
      const noBtn = btn(cancel, null, { kind: 'secondary' });
      const box = check ? h('input', { type: 'checkbox', id: `${tid}-c` }) : null;
      if (box) { okBtn.disabled = true; box.addEventListener('change', () => { okBtn.disabled = !box.checked; }); }
      const dlg = h('dialog', { class: 'app-dialog', 'aria-labelledby': `${tid}-t`, 'aria-describedby': `${tid}-b` },
        h('h2', { id: `${tid}-t`, text: title }),
        h('div', { id: `${tid}-b`, class: 'app-dialog-b' }, [body].flat().filter(Boolean).map(t => h('p', { text: t }))),
        box ? h('p', { class: 'app-check' }, box, h('label', { for: `${tid}-c`, text: check })) : null,
        h('div', { class: 'app-actions app-dialog-a' }, noBtn, okBtn));
      let answer = false;
      const finish = () => { dlg.remove(); if (opener && opener.isConnected && opener.focus) opener.focus(); resolve(answer); };
      okBtn.addEventListener('click', () => { answer = true; close(); });
      noBtn.addEventListener('click', () => close());
      const close = () => { if (typeof dlg.close === 'function' && dlg.open) dlg.close(); else finish(); };
      dlg.addEventListener('close', finish);
      dlg.addEventListener('cancel', () => { answer = false; });   // Esc
      doc.body.append(dlg);
      if (typeof dlg.showModal === 'function') { try { dlg.showModal(); } catch { dlg.setAttribute('open', ''); } } else dlg.setAttribute('open', '');
      noBtn.focus();   // the safe choice has focus first
    });
  }

  // ---------- Theme: Light / Match system / Dark, remembered per viewer (localStorage is a convenience only) ----------
  function themePref() {
    let t = null;
    try {
      t = localStorage.getItem(THEME_KEY);
      if (t == null) { t = localStorage.getItem(OLD_THEME_KEY); if (t === 'light' || t === 'dark') localStorage.setItem(THEME_KEY, t); }
    } catch {}
    return t === 'light' || t === 'dark' ? t : 'system';
  }
  function setTheme(t) {
    const v = t === 'light' || t === 'dark' ? t : 'system';
    if (v === 'system') doc.documentElement.removeAttribute('data-theme'); else doc.documentElement.setAttribute('data-theme', v);
    try { if (v === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, v); localStorage.removeItem(OLD_THEME_KEY); } catch {}
    doc.querySelectorAll('[data-theme-choice]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeChoice === v)));
    if (window.Shell && window.Shell.theme) window.Shell.theme.paint();   // the bar's theme button shows the choice
    return v;
  }
  // The three-way switch (used in the top bar and in Settings).
  function themeSwitch(label = 'Colour theme') {
    const cur = themePref();
    return h('div', { class: 'app-theme', role: 'group', 'aria-label': label },
      [['light', 'Light', 'sun'], ['system', 'Match system', 'monitor'], ['dark', 'Dark', 'moon']].map(([v, l, ic]) =>
        h('button', { type: 'button', class: 'app-theme-b', 'data-theme-choice': v, 'aria-pressed': String(cur === v), title: l, on: { click: () => { setTheme(v); announce(`Theme: ${l}.`); } } },
          icon(ic), h('span', { class: 'sr-only', text: l }))));
  }

  // ---------- Router ----------
  const screens = new Map();
  const back = [];
  let current = null, seq = 0, settings = null, lastEnvId;

  function register(id, def) { screens.set(id, def); }

  async function refresh() {
    settings = await window.lgcr.conn.settings();
    paintChrome();
    return settings;
  }
  const getSettings = () => settings;

  // AC-01 (UI part): with no key every screen except Connect is locked; a client-scoped screen opens the picker first.
  function gate(id, def, s, params) {
    if (!s.hasKey && def.needs !== 'none') return { id: 'connect', params: {} };
    if (def.needs === 'client' && !s.env) return { id: 'client', params: { purpose: 'pick', next: id, nextParams: params } };
    return null;
  }

  async function go(id, params = {}, opts = {}) {
    delete doc.body.dataset.ready;   // QA captures wait for this to come back
    let s;
    // a failed refresh keeps the last known settings, so the chrome never repaints as "no key".
    try { s = await refresh(); } catch (err) { s = settings || { hasKey: false }; }
    let def = screens.get(id) || screens.get('missing');
    const redirect = gate(id, def, s, params);
    if (redirect) { id = redirect.id; params = redirect.params; def = screens.get(id); }
    if (window.Help) window.Help.endTour(true);   // a guide belongs to one screen
    if (current && current.cleanup) { try { current.cleanup(); } catch {} }
    // a different client clears the back stack and the wizard, so Back never lands on another client's screen.
    const envId = s.env ? s.env.ID : null;
    const switched = lastEnvId !== undefined && envId !== lastEnvId;
    lastEnvId = envId;
    if (switched) { back.length = 0; resetWizard(); }
    if (current && !switched && !opts.replace && !opts.back && current.id !== id) back.push({ id: current.id, params: current.params });
    if (back.length > 30) back.shift();
    const token = ++seq;
    current = { id, params, cleanup: null, token };
    const view = $('viewBody');
    view.replaceChildren();
    if ($('pageHead')) $('pageHead').replaceChildren();
    if ($('tabs')) $('tabs').replaceChildren();
    doc.body.dataset.screen = id;
    const title = typeof def.title === 'function' ? def.title(params, s) : def.title;
    doc.title = `${title} · Compliance reports · Liongard Ops Portal`;
    paintChrome();
    countDrafts(s, token);
    const nav = { token, alive: () => current && current.token === token, settings: s };
    try {
      const cleanup = await def.render(view, params || {}, nav);
      if (nav.alive()) current.cleanup = typeof cleanup === 'function' ? cleanup : null;
      else if (typeof cleanup === 'function') cleanup();
    } catch (err) {
      if (nav.alive()) view.replaceChildren(pageHead(title), banner('error', 'This screen couldn’t load.', errorText(err), [btn('Back to Overview', () => go('home'))]));
    }
    if (nav.alive()) { adoptHead(); doc.body.dataset.ready = '1'; }
    if (nav.alive() && !opts.noFocus) focusTitle();
  }
  // The screen's header goes above the panel, where every Ops page has its header. Screens put it first in
  // the view as before; this moves it (the same element, so a screen can keep updating it). Run by an observer on the
  // view and again, synchronously, once render resolves.
  function adoptHead() {
    const view = $('viewBody'), slot = $('pageHead');
    if (!view || !slot) return;
    const heads = [...view.children].filter(el => el.classList && el.classList.contains('app-head'));
    if (!heads.length) return;
    const el = heads[heads.length - 1];
    heads.slice(0, -1).forEach(x => x.remove());
    const hadFocus = el.contains(doc.activeElement) ? doc.activeElement : null;
    slot.replaceChildren(el);
    if (hadFocus && hadFocus.focus) hadFocus.focus();
  }
  function focusTitle() {
    adoptHead();
    const t = $('view').querySelector('h1');
    if (t) { if (!t.hasAttribute('tabindex')) t.setAttribute('tabindex', '-1'); t.focus({ preventScroll: false }); }
  }
  function goBack(fallback = 'home') {
    const prev = back.pop();
    return prev ? go(prev.id, prev.params, { back: true }) : go(fallback, {}, { back: true });
  }
  const currentScreen = () => (current ? current.id : null);
  // ---------- The new-report wizard's choices (kept in memory for this session, per client) ----------
  let wizard = null;
  function wizardFor(envId) {
    if (!wizard || wizard.envId !== envId) wizard = { envId, frameworks: [], primary: null, recommended: [], reasons: {}, skip: false };
    return wizard;
  }
  const resetWizard = () => { wizard = null; };
  // U3 (screen-fixes): the wizard's choices persist per client through profile:save { choices } (encrypted in main),
  // so the Evidence step and a restarted app see what was chosen on Frameworks. loadWizard seeds an empty wizard
  // from them once, and notes whether the profile step is done (a saved profile, or Skip).
  async function loadWizard(envId) {
    const wiz = wizardFor(envId);
    if (wiz.loaded) return wiz;
    try {
      const rec = (await window.lgcr.profile.get()) || {};
      const c = rec.choices;
      if (c && !wiz.frameworks.length && Array.isArray(c.frameworks) && c.frameworks.length) {
        Object.assign(wiz, { frameworks: c.frameworks.slice(), primary: c.primary || c.frameworks[0], recommended: (c.recommended || []).slice(), reasons: { ...(c.reasons || {}) },
          ...(c.layout ? { layout: c.layout } : {}) });   // must-fix one-report-per-framework
      }
      if (c && c.skip) wiz.skip = true;
      wiz.profileSaved = !!rec.profile;
      wiz.loaded = true;
    } catch {}
    return wiz;
  }
  async function saveWizard(envId) {
    const wiz = wizardFor(envId);
    try { await window.lgcr.profile.save({ choices: { frameworks: wiz.frameworks, primary: wiz.primary, recommended: wiz.recommended, reasons: wiz.reasons, skip: !!wiz.skip, ...(wiz.layout ? { layout: wiz.layout } : {}) } }); } catch {}
  }
  // The wizard steps its state says are done (for steps(id, { done })).
  const wizardDone = wiz => ['client', wiz && (wiz.profileSaved || wiz.skip) ? 'profile' : null, wiz && wiz.frameworks.length ? 'frameworks' : null].filter(Boolean);
  // U8 (screen-fixes): one client name everywhere: when a live env list shows the picked client under a new name,
  // pin it again with the live Liongard name, so the nav, subtitles and Settings all agree.
  async function syncClientName(items) {
    const s = settings || {};
    if (!s.env || !Array.isArray(items)) return false;
    const live = items.find(e => e && e.ID === s.env.ID);
    if (!live || !live.Name || live.Name === s.env.Name) return false;
    try { await window.lgcr.env.select({ ID: live.ID, Name: live.Name }); await refresh(); return true; } catch { return false; }
  }
  // every "New report" starts here: a fresh wizard, then the client step.
  function newReport() { resetWizard(); return go('client', { purpose: 'new' }); }

  // ---------- Chrome: the Ops Portal's top bar and side menu, drawn by ../shell.js ----------
  //Compliance reports is a page of the Ops Portal. The
  // shared shell draws the bar (client chip, search, theme) and the full Ops side menu with "Compliance reports" lit
  // under QBR & commercial; this file fills the chip, wires the chip and the search to this section, and draws the
  // section tabs (or the wizard's steps) as the panel's tab row. Focus is never moved into the menu on navigation:
  // focusTitle puts it on the new screen's h1.
  function paintChrome() {
    const s = settings || { hasKey: false };
    doc.body.classList.toggle('is-firstrun', !s.hasKey);
    doc.body.classList.toggle('firstrun', !s.hasKey);   // the Ops rule: no side menu before a key (../liongard-theme.css)
    paintBar(s);
    paintMenu(s);
    paintTabs(s);
    const box = $('banners');
    if (!box) return;
    box.replaceChildren();
    // Encryption unavailable: connecting is allowed, saving isn't (Screens S0). Say it on every screen once connected.
    if (s.hasKey && s.encryption === false) {
      box.append(banner('warn', 'Reports can’t be saved on this computer.',
        'Secure storage (macOS Keychain or Windows DPAPI) isn’t available, so the app can read from Liongard but can’t keep a profile, a draft or a report here. Nothing is written in plain text.'));
    }
    // Damaged saved work: the store set the bad file aside (.corrupt) and restored the .bak (Screens S8, WP3).
    for (const w of (s.warnings || []).filter(w => !dismissed.has(w))) {
      const b = banner('warn', 'Saved work was repaired.', w, [btn('Dismiss', () => { dismissed.add(w); b.remove(); })]);
      box.append(b);
    }
  }
  const dismissed = new Set();

  // Which section a screen belongs to: its tab (home, drafts, history, drift, brand), 'new' for the wizard, 'settings'
  // for Report data (Ops Settings › Compliance reports). A screen's own `nav` key wins over this map.
  const SECTIONS = [
    { key: 'home', label: 'Overview' },
    { key: 'drafts', label: 'Drafts' },
    { key: 'history', label: 'Report history' },
    { key: 'drift', label: 'Drift' },
    { key: 'brand', label: 'Brand' },
  ];
  const NAV_OF = { builder: 'drafts', issue: 'drafts', version: 'history', compare: 'history', profile: 'new', frameworks: 'new', collect: 'new', connect: null, about: null, missing: null };
  // The client profile opened from Compliance at a glance (?screen=profile&from=compliance) is not a New report step.
  const fromCompliance = () => !!(current && current.id === 'profile' && current.params && current.params.from === 'compliance');
  function navKeyOf(id, params) {
    if (id === 'client') return params && params.purpose === 'new' ? 'new' : null;
    if (id === 'profile' && params && params.from === 'compliance') return null;
    const def = screens.get(id);
    if (def && def.nav !== undefined) return def.nav;
    if (Object.prototype.hasOwnProperty.call(NAV_OF, id)) return NAV_OF[id];
    return SECTIONS.some(n => n.key === id) || id === 'settings' ? id : null;
  }
  const initials = name => String(name || '').split(/[\s\-_.]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';

  // The section tabs: Overview · Drafts (n) · Report history · Drift · Brand, at the top of the panel. Page
  // navigation, so real buttons with aria-current="page" (not role=tab: each one opens a screen). ← / → move along.
  let draftCount = { envId: null, n: 0 };
  let stats = { envId: null, drafts: 0, lastIssued: null, read: false };
  function tabsEl(key) {
    const s = settings || {};
    const nav = h('nav', { class: 'ptabs app-tabs app-sections', 'aria-label': 'Compliance reports sections' },
      SECTIONS.map(n => {
        const b = h('button', { type: 'button', class: 'ptab app-tab', 'data-nav': n.key, 'aria-current': n.key === key ? 'page' : null, on: { click: () => go(n.key) } }, h('span', { text: n.label }));
        if (n.key === 'drafts') {
          const c = s.env && draftCount.envId === s.env.ID ? draftCount.n : 0;
          const badge = h('span', { class: 'app-tab-n', 'aria-hidden': 'true', hidden: !c, text: c ? String(c) : '' });
          b.append(badge);
          if (c) b.setAttribute('aria-label', `Drafts, ${c} for ${s.env.Name}`);
        }
        return b;
      }));
    nav.addEventListener('keydown', ev => {
      if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
      const all = [...nav.querySelectorAll('button')], i = all.indexOf(doc.activeElement);
      if (i < 0) return;
      ev.preventDefault();
      all[(i + (ev.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length].focus();
    });
    return nav;
  }
  function paintTabs(s) {
    const slot = $('tabs');
    if (!slot) return;
    const id = current ? current.id : null;
    const key = current ? navKeyOf(current.id, current.params) : null;
    // No tabs before a key, in the wizard (steps draws its steps here), on the client picker, Report data and About.
    if (!s.hasKey || !id || key === 'new' || fromCompliance() || ['client', 'connect', 'settings', 'about'].includes(id)) {
      if (key !== 'new' || !slot.querySelector('.app-steps')) slot.replaceChildren();
      return;
    }
    slot.replaceChildren(tabsEl(key));
  }

  // Drafts count (the tab's badge) and the status line, from report:list for the current client. Asked for once per
  // client and screen change, never without a client (report IPC is pinned to the picked client).
  async function countDrafts(s, token, force) {
    if (!s || !s.hasKey || !s.env) { draftCount = { envId: null, n: 0 }; stats = { envId: null, drafts: 0, lastIssued: null, read: false }; paintDrafts(s || {}); return; }
    if (!force && current && !['home', 'drafts', 'builder', 'issue', 'history'].includes(current.id) && draftCount.envId === s.env.ID) return;
    try {
      const { items } = await window.lgcr.report.list();
      if (token !== seq && !force) return;
      const list = items || [];
      const issued = list.flatMap(r => (r.versions || []).map(v => v && v.issuedAt)).filter(Boolean).sort();
      draftCount = { envId: s.env.ID, n: list.filter(r => r.state === 'draft').length };
      stats = { envId: s.env.ID, drafts: draftCount.n, lastIssued: issued.length ? issued[issued.length - 1] : null, read: true };
    } catch { draftCount = { envId: s.env.ID, n: 0 }; stats = { envId: s.env.ID, drafts: 0, lastIssued: null, read: false }; }
    paintDrafts(settings || s);
  }
  function paintDrafts(s) {
    const n = s.env && draftCount.envId === s.env.ID ? draftCount.n : 0;
    const b = doc.querySelector('#tabs [data-nav="drafts"]');
    if (b) {
      const badge = b.querySelector('.app-tab-n');
      badge.hidden = !n;
      badge.textContent = n ? String(n) : '';
      if (n) b.setAttribute('aria-label', `Drafts, ${n} for ${s.env.Name}`); else b.removeAttribute('aria-label');
    }
    const st = $('rptStatus');
    if (st) paintStatus(st);
  }
  // "Last report 3 Dec 2026 · 2 drafts": the section's status line in the header (as Ops pages show "Data pulled …").
  function paintStatus(el) {
    const s = settings || {};
    if (!s.env) { el.textContent = 'No client picked yet'; return; }
    if (stats.envId !== s.env.ID || !stats.read) { el.textContent = ''; return; }
    el.textContent = `${stats.lastIssued ? `Last report ${ST.dateText(stats.lastIssued)}` : 'No report issued yet'} · ${ST.plural(stats.drafts, 'draft')}`;
  }

  // ---------- Top bar: the Ops client chip (avatar, client, evidence age) ----------
  let ageFor = { envId: undefined, text: '' };
  function paintBar(s) {
    if (!window.Shell) return;
    const name = !s.hasKey ? 'Not connected' : s.env ? s.env.Name : 'No client picked';
    const meta = !s.hasKey ? 'Compliance reports' : s.env ? (ageFor.envId === s.env.ID && ageFor.text) || 'Compliance reports' : 'Pick a client';
    window.Shell.setClient({ name, meta, initials: s.hasKey && s.env ? initials(s.env.Name) : '', disabled: !s.hasKey });
    const sw = $('switcher');
    if (sw) {
      sw.title = s.hasKey && s.env ? `${s.env.Name} · Environment ${s.env.ID}. Switch client` : s.hasKey ? 'Pick a client' : '';
      sw.setAttribute('aria-label', !s.hasKey ? 'Not connected. Compliance reports' : s.env ? `${s.env.Name}, ${meta}. Switch client` : 'No client picked. Pick a client');
    }
    if (s.hasKey && s.env && ageFor.envId !== s.env.ID) readAge(s.env.ID);
  }
  // The chip's second line on report screens: how old this client's newest evidence pull is, from data:info
  // (dates on this computer only; nothing is pulled to fill it). Read once per client.
  async function readAge(envId) {
    ageFor = { envId, text: '' };
    let info = null;
    try { info = window.lgcr.data && window.lgcr.data.info ? await window.lgcr.data.info() : null; } catch {}
    if (ageFor.envId !== envId) return;
    const c = info && (info.clients || []).find(x => x.envId === envId);
    ageFor.text = c && c.lastPull ? `Evidence pulled ${ST.ageText(c.lastPull)}` : 'No evidence pulled yet';
    paintBar(settings || {});
  }

  // ---------- Side menu: the Ops menu, kept in step with this section's client ----------
  function paintMenu(s) {
    const menu = $('sideNav');
    if (!menu) return;
    const ready = !!(s.hasKey && s.env);
    const head = menu.querySelector('.nav-client b');
    if (head) head.textContent = s.env ? s.env.Name : 'None picked yet';
    const pick = menu.querySelector('.nav-client');
    if (pick) pick.title = s.env ? `This client: ${s.env.Name}. Click to pick another client` : 'Pick a client';
    // The client's pages unlock once a client is picked here (the menu was drawn before, perhaps locked).
    for (const a of menu.querySelectorAll('.nav-scroll a[data-id]')) {
      a.classList.toggle('locked', !ready && a.dataset.id !== 'reports');
      if (ready || a.dataset.id === 'reports') a.removeAttribute('aria-disabled'); else a.setAttribute('aria-disabled', 'true');
      const note = a.querySelector('.nv-lock'); if (note && (ready || a.dataset.id === 'reports')) note.remove();
    }
    // Report data lives under Settings: on that screen the menu lights Settings, as the Ops Settings page does.
    // The client profile opened from Compliance at a glance lights that page.
    const onSettings = current && current.id === 'settings', onCompliance = fromCompliance();
    const rep = menu.querySelector('a[data-id="reports"]'), set = menu.querySelector('.nav-settings a'), cmp = menu.querySelector('a[data-id="compliance"]');
    for (const [a, on] of [[rep, !onSettings && !onCompliance], [set, onSettings], [cmp, onCompliance]]) {
      if (!a) continue;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
  }

  // Client switch (UX9: one switcher, the Ops chip or the menu's "This client"). The picker screen comes back to the
  // same section: Overview, Drafts, Report history, Drift and Brand re-render for the new client; the builder and Issue
  // go to Drafts (they hold the old client's reportId); the wizard restarts at Profile. Picking the same client goes
  // back to where the user was. go clears the back stack and the wizard when the client changes.
  function pickClient() {
    const s = settings || {};
    if (!s.hasKey) return false;
    const id = current ? current.id : 'home';
    const key = current ? navKeyOf(current.id, current.params) : 'home';
    const next = key === 'new' ? 'profile' : ['drafts', 'history', 'drift'].includes(key) ? key : ['home', 'brand', 'settings'].includes(id) ? id : 'home';
    go('client', { purpose: 'switch', next });
    return true;
  }

  // ---------- Search (the bar's field and ⌘K / Ctrl K): a jump list for this page ----------
  // The Ops command bar needs the Ops page state, so here the field opens a small list of its own: this section's
  // tabs and actions, every Ops page, All clients, Settings, and "Look up …" (Ops Lookup with the text typed).
  // A modal list (role=dialog) over the page; ↑ ↓ move, Enter opens, Esc closes and puts focus back.
  let jump = null;
  function jumpItems() {
    const S = window.Shell || {};
    const out = SECTIONS.map(n => ({ g: 'Compliance reports', t: n.label, run: () => go(n.key) }));
    out.push({ g: 'Compliance reports', t: 'New report', run: () => newReport() }, { g: 'Compliance reports', t: 'Report data', run: () => go('settings') },
      { g: 'Compliance reports', t: 'Switch client', run: () => pickClient() });
    for (const g of S.NAV_GROUPS || []) for (const x of g.items) if (x.id !== 'reports') out.push({ g: g.g, t: x.t, href: `../${S.pageHref(x)}` });
    for (const x of S.CC_NAV || []) out.push({ g: 'All clients', t: x.t, href: `../command.html?v=${x.v}` });
    out.push({ g: 'Portal', t: 'Portal home', href: '../index.html' }, { g: 'Portal', t: 'Settings', href: '../settings.html' });
    return out;
  }
  function openJump(q) {
    if (jump) { jump.input.value = q || jump.input.value; jump.draw(); jump.input.focus(); return; }
    const opener = doc.activeElement;
    const input = h('input', { type: 'text', id: 'jumpQ', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'jumpList', 'aria-autocomplete': 'list', 'aria-label': 'Jump to a page, or look up a person, device or domain', autocomplete: 'off', spellcheck: 'false', placeholder: 'Jump to a page, or look up a person, device or domain…' });
    const list = h('ul', { id: 'jumpList', role: 'listbox', 'aria-label': 'Results' });
    const box = h('div', { class: 'box', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Jump to' }, input, list,
      h('div', { class: 'foot', 'aria-hidden': 'true' }, h('span', { text: '↑ ↓ to move' }), h('span', { text: 'Enter to open' }), h('span', { text: 'Esc to close' })));
    const wrap = h('div', { class: 'cmdk app-jump no-print' }, box);
    let sel = 0, shown = [];
    const all = jumpItems();
    function draw() {
      const v = input.value.trim(), q2 = v.toLowerCase();
      shown = (q2 ? all.filter(x => x.t.toLowerCase().includes(q2) || x.g.toLowerCase().includes(q2)) : all).slice(0, 40);
      if (v) shown.push({ g: 'Lookup', t: `Look up “${v}”`, href: `../panel.html?id=lookup&q=${encodeURIComponent(v)}`, lookup: true });
      sel = Math.min(sel, Math.max(0, shown.length - 1));
      let lastG = null;
      const kids = [];
      shown.forEach((x, i) => {
        if (x.g !== lastG) { kids.push(h('li', { class: 'grp', role: 'presentation', text: x.g })); lastG = x.g; }
        kids.push(h('li', { class: 'opt', role: 'option', id: `jump-${i}`, 'aria-selected': String(i === sel), on: { mousedown: ev => { ev.preventDefault(); pick(i); } } }, h('span', { text: x.t })));
      });
      if (!shown.length) kids.push(h('li', { class: 'none', role: 'presentation', text: 'Nothing matches.' }));
      list.replaceChildren(...kids);
      if (shown.length) input.setAttribute('aria-activedescendant', `jump-${sel}`); else input.removeAttribute('aria-activedescendant');
      const on = list.querySelector('[aria-selected="true"]'); if (on && on.scrollIntoView) { try { on.scrollIntoView({ block: 'nearest' }); } catch {} }
    }
    function close(refocus = true) {
      if (!jump) return;
      wrap.remove(); jump = null;
      if (refocus) { const back2 = opener && opener.isConnected && opener !== $('shellSearch') ? opener : $('shellSearch') || $('switcher'); if (back2 && back2.focus) back2.focus(); }
    }
    function pick(i) {
      const x = shown[i]; if (!x) return;
      close(false);
      if (x.href) location.href = x.href; else x.run();
    }
    input.addEventListener('input', () => { sel = 0; draw(); });
    wrap.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); return; }
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); if (shown.length) { sel = (sel + (ev.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length; draw(); } return; }
      if (ev.key === 'Enter') { ev.preventDefault(); pick(sel); return; }
      if (ev.key === 'Tab') { ev.preventDefault(); input.focus(); }   // focus stays in the dialog
    });
    wrap.addEventListener('mousedown', ev => { if (ev.target === wrap) close(); });
    doc.body.append(wrap);
    jump = { input, draw, close };
    input.value = q || '';
    draw();
    input.focus();
  }

  // Coming back to this page (history, or a page restored from the back-forward cache) re-reads the client and the
  // theme, so a client picked on an Ops page shows here.
  function wireChrome(s) {
    const S = window.Shell;
    if (S) {
      S.hooks.search = q => { if ((settings || {}).hasKey) openJump(q); };
      S.hooks.pickClient = () => pickClient();
      S.mount({ current: 'reports', ready: !!(s.hasKey && s.env), env: s.env ? s.env.Name : null, base: '../' });
      // The same critical and high counts as on every other page, as the Ops pages last worked them out in this window.
      let marks = {}; try { if (s.env) marks = JSON.parse(sessionStorage.getItem(`lg-nav:${s.instance}|${s.env.ID}`) || '{}') || {}; } catch { /* no counts yet */ }
      for (const [id, c] of Object.entries(marks)) {
        const a = id !== 'actions' && doc.querySelector(`#sideNav a[data-id="${CSS.escape(id)}"]`); if (!a || a.querySelector('.nv-n') || !c || !(c.critical || c.high)) continue;
        const words = [c.critical ? `${c.critical} critical` : '', c.high ? `${c.high} high` : ''].filter(Boolean).join(', '), n = doc.createElement('span'), sr = doc.createElement('span');
        n.className = `nv-n ${c.critical ? 'crit' : 'high'}`; n.setAttribute('aria-hidden', 'true'); n.title = words; n.textContent = String(c.critical || c.high); sr.className = 'sr-only nv-sr'; sr.textContent = `: ${words} open`; a.append(n, sr);
      }
    }
    // Present to client is an Ops page mode (it needs the Ops page state); report screens are internal, so no button.
    const pres = $('presentBtn'); if (pres) pres.remove();
    const sw = $('switcher'); if (sw) sw.addEventListener('click', () => pickClient());
    // The shell's "Powered by Liongard's Data Lake" line goes inside main, so every part of the page is in a landmark.
    const powered = doc.querySelector('.shell-powered'); if (powered && $('main')) $('main').append(powered);
    doc.addEventListener('keydown', ev => {
      if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && !ev.shiftKey && String(ev.key || '').toLowerCase() === 'k') { ev.preventDefault(); if ((settings || {}).hasKey) openJump(''); }
    });
    doc.addEventListener('shell:theme', ev => { const v = ev.detail || themePref(); doc.querySelectorAll('[data-theme-choice]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeChoice === v))); });
    setTheme(themePref());
    // The header slot follows the view: a screen's header, put first in the view, moves above the panel.
    if (typeof MutationObserver === 'function' && $('viewBody')) new MutationObserver(() => adoptHead()).observe($('viewBody'), { childList: true });
    window.addEventListener('pageshow', ev => { if (ev.persisted) { setTheme(themePref()); ageFor = { envId: undefined, text: '' }; go(current ? current.id : 'home', current ? current.params : {}, { replace: true, noFocus: true }); } });
    window.addEventListener('storage', ev => { if (ev.key === THEME_KEY) setTheme(themePref()); });
  }

  // A placeholder for screens a later work package builds (builder WP12, history and brand WP13).
  function placeholder(id, title, what) {
    register(id, {
      title, needs: id === 'builder' ? 'client' : 'key',
      render(view, params) {
        view.append(pageHead(title),
          banner('info', `${title} arrives in a later build.`, [what, params.reportId ? `Report ${params.reportId} is saved as a draft for this client.` : ''].filter(Boolean)),
          h('div', { class: 'app-actions' }, btn('Back to Overview', () => go('home'), { kind: 'primary' })));
      },
    });
  }

  // Start: Connect with no key, Overview otherwise. index.html?screen=<id> opens one screen (deep links from Ops pages:
  // ?screen=brand, ?screen=profile&from=compliance, ?screen=settings from Ops Settings; QA snapshots).
  async function start() {
    if (!screens.has('builder')) placeholder('builder', 'Report builder', 'The builder edits the report: sections, commentary, attestations and the live preview.');
    if (!screens.has('history')) placeholder('history', 'Report history', 'History lists issued versions per client, with Open, Run again and Compare.');
    if (!screens.has('brand')) placeholder('brand', 'Brand', 'Brand holds your MSP name, logo, brand colour, disclaimer and sign-off defaults.');
    register('missing', { title: 'Not found', needs: 'key', render(view) { view.append(pageHead('That screen isn’t here'), btn('Back to Overview', () => go('home'), { kind: 'primary' })); } });
    let s;
    try { s = await refresh(); } catch (err) { s = { hasKey: false }; }
    wireChrome(s);
    paintChrome();
    const q = new URLSearchParams(location.search);
    const want = q.get('screen');
    const params = {};
    for (const [k, v] of q) if (k !== 'screen') params[k] = v;
    await go(want && screens.has(want) ? want : s.hasKey ? 'home' : 'connect', params, { replace: true, noFocus: true });
  }

  window.App = {
    h, add, fill, put, icon, btn, banner, pageHead, loading, card, steps, announce, confirmDialog, errorText, themeSwitch, setTheme, themePref,
    register, go, goBack, refresh, settings: getSettings, currentScreen, wizardFor, resetWizard, newReport, start, focusTitle,
    refreshNav: () => countDrafts(settings || {}, seq, true), navKeyOf,
    loadWizard, saveWizard, wizardDone, syncClientName,   // screen-fixes
    wizardBar, adoptHead, setTitle, pickClient, openJump, SECTIONS,   // Wave 2c: Ops page anatomy
    ST,
  };
  if (!window.LGCR_NO_AUTOSTART) doc.addEventListener('DOMContentLoaded', () => { start(); });
})();
