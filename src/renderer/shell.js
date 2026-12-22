// The app shell (UI redesign "calm workbench", 14 Dec 2026,
// section 3.1): the 52px navy top bar with its 2px gold rule, the side menu and the footer line, shared by every Ops
// page and the Compliance reports section.
//
// Dependency-free on purpose: it defines exactly one global, `Shell`, and reads no other page globals, so
// reports/index.html can load it beside its own helpers. Styles: shell.css (needs tokens.css loaded first).
//
//   <header class="hero" data-shell="bar"></header>      filled as soon as this script runs (before chrome.js wires it)
//   <header class="hero" data-shell="bar" data-shell-base="../"></header>   from a page one folder down (reports/)
//   Shell.mount({ current: 'overview', ready: true, env: 'Example Client', base: '', crumbs: [...], actions: '...' })
//
// Shell.mount = bar + nav + footer (+ pageHead into [data-shell="head"] when crumbs/title are given).
// Behaviour that needs the Ops state (the client list, ⌘K, Present) stays in chrome.js and plugs in through
// Shell.hooks; a page without chrome.js gets a working bar and menu with those hooks unset.
(function (root) {
  'use strict';
  const doc = typeof document !== 'undefined' ? document : null;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get: k => { try { return root.localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { if (v == null) root.localStorage.removeItem(k); else root.localStorage.setItem(k, v); } catch {} } };

// ---------- Pages (shared by the launcher, the side menu and the command bar) ----------
const ICONS = {
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  check: '<path d="M9 11l3 3 8-8"/><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/>',
  spark: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
  net: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-6"/>',
  tv: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/>',
  pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
  report: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="M9 13h6M9 17h6"/>',
  slides: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M7 12l3-3 2 2 4-4"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  cog: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};
const svg = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;
const GROUPS = [
  // client: true marks the pages a client may see in Present mode; the rest are internal.
  // Grouped by job, Today first. `s` is the card's short line (about 30 characters, so a tile stays
  // one line tall and All clients fits under them at 1440×900); `d` is the full description, shown on hover.
  { g: 'Today', items: [
    { id: 'overview', client: true, ic: 'gauge', t: 'Overview', s: 'Every area for this client, worst first, with its top problem.', d: 'The areas that need attention for this client right now, worst first: threats, identity, devices, email, network, backup, renewals and monitoring, each with its worst open problem.' },
    { id: 'maintenance', client: true, ic: 'check', t: 'Monthly maintenance', s: 'This month’s checks: identity, security, devices, licences, renewals.', d: 'Everything checked in a monthly maintenance visit, on one page: identity, security exposure, device coverage, licences, renewals and Liongard monitoring, each saying what’s wrong, who or what it affects and what to do, with a sign-off per check.' },
    { id: 'actions', ic: 'flag', t: 'Action plan', s: 'Fixes ranked by risk, with owner, effort and ticket text to copy.', d: 'Everything to fix for this client, ranked by risk: what it affects, how to fix it, who owns it and the effort, with quick wins, ticket text and a client remediation plan.' },
    { id: 'changes', ic: 'pulse', t: 'Change pulse', s: 'Real changes, last 90 days', d: '90 days of real configuration changes, with counters and routine churn filtered out and each change linked to Liongard.' },
    { id: 'inspectors', ic: 'gauge', t: 'Inspector health', s: 'Failing, stale or unscheduled', d: 'Every inspector, when it last produced good data, why it\u2019s failing, and which aren\u2019t on a schedule.' },
  ]},
  { g: 'Security', items: [
    { id: 'identity', client: true, ic: 'key', t: 'Identity & access', s: 'Admins, MFA, leavers, stale', d: 'Who can administer what across every tool, MFA gaps by system, leavers still in other tools, stale accounts, and a user access review for client sign-off.' },
    { id: 'coverage', ic: 'shield', t: 'Stack coverage', s: 'RMM, EDR and backup gaps', d: 'Every device with the actual AV/EDR, RMM and backup products on it, gaps against this client\u2019s coverage policy, and where the tools disagree.' },
    { id: 'email', client: true, ic: 'mail', t: 'Email & domains', s: 'SPF, DKIM, DMARC and certs', d: 'SPF, DKIM and DMARC for every domain, mail filtering, registrar lock and certificates, with the exact DNS records to publish.' },
    { id: 'cyber', client: true, ic: 'radar', t: 'Cyber security', s: 'Exposures and risky changes', d: 'Where this client is exposed right now, security-relevant changes mapped to MITRE ATT&CK, and which attack techniques Liongard can and can\u2019t see.' },
  ]},
  { g: 'QBR & commercial', items: [
    // QBR builder: its own page (href). Not marked client: it shows the team's notes; Present there opens the slides.
    { id: 'qbr', href: 'qbr.html', ic: 'slides', t: 'QBR builder', s: 'Build and present a review', d: 'Turn this client\u2019s live data into an executive review: findings in plain language, a 90-day plan, decisions and a recap, in your branding.' },
    { id: 'compliance', client: true, ic: 'check', t: 'Compliance at a glance', s: 'Live check for your team', d: 'Live technical-control status for your team, mapped to Cyber Essentials, CIS, PCI DSS, HIPAA, NIS2 and DORA, with an evidence pack per framework.' },
    // Compliance reports (unified app, 0.11.0): the built-in report builder, its own page (href) rather than a panel view.
    { id: 'reports', href: 'reports/index.html', ic: 'report', t: 'Compliance reports', s: 'Branded reports to send', d: 'Branded, signed-off framework reports to send the client: Cyber Essentials, CIS Controls, NIST CSF 2.0, ISO 27001, HIPAA, PCI DSS, NIS2, DORA, CMMC Level 1, Essential Eight, GDPR Article 32 and cyber insurance readiness, with report history and drift.' },
    { id: 'licences', client: true, ic: 'receipt', t: 'Licence reconciliation', s: 'Paid for, used and missing', d: 'Seats purchased against seats used, missing seats, stale licensed users and what spare seats cost, with a true-up for the client.' },
    { id: 'lifecycle', client: true, ic: 'cal', t: 'Lifecycle & renewals', s: 'What expires, and when', d: 'Warranties, OS support, subscriptions, licences, certificates and domains from every tool on one timeline, with a calendar export.' },
    { id: 'ai', ic: 'spark', t: 'AI usage', s: 'Who uses AI, and the cost', d: 'Who uses Claude and ChatGPT, what it costs, how old the API keys are, and whether those accounts are protected.' },
  ]},
  { g: 'Estate & tools', items: [
    { id: 'network', client: true, ic: 'net', t: 'Network & firmware', s: 'Health, firmware, licences', d: 'Every firewall, switch and access point: health, security services, licences, firmware drift and network admins.' },
    { id: 'stack', ic: 'layers', t: 'Customer stack', s: 'Every tool, by the job it does', d: 'Every inspector this client runs, grouped by what it does, with the problems, renewals and gaps Liongard\u2019s metrics show for each one.' },
    { id: 'lookup', ic: 'search', t: 'Lookup', s: 'Find a person or device', d: 'Search, or pick a person, device or domain, to see every system that knows about it.' },
    { id: 'wallboard', ic: 'tv', t: 'Wallboard', s: 'Alerts for the desk screen', d: 'Open alerts, inspector health and exposed domains for the service-desk screen, with auto-refresh and full screen.' },
  ]},
  { g: 'About this app', items: [
    { id: 'register', ic: 'list', t: 'Function register', d: 'Each page is a saved question to Liongard. See the question and the API data behind every page.' },
  ]},
];

// The launcher and the side menu list every page except the Function register, which lives under Settings.
const NAV_GROUPS = GROUPS.filter(g => !g.items.every(x => x.id === 'register'));
// Where a page opens: its panel view, or its own page (Compliance reports).
const pageHref = x => x.href || `panel.html?id=${x.id}`;

// ---------- Side menu ----------
// One menu on every page: Portal home, then All clients (the Command Centre's views, which need
// only a key), then This client (the client's pages, locked until one is picked), then Settings.
const CC_NAV = [
  { v: 'today', t: 'Today', ic: 'pulse', s: 'Fix first, across clients', d: 'What matters now across every client: fix first, coming due, what changed and the heatmap.' },
  { v: 'changes', t: 'Changes you didn’t make', ic: 'radar', s: 'Nobody told you about these', d: 'Security-relevant changes between daily dataprints, at every client.' },
  { v: 'mismatch', t: 'Doesn’t add up', ic: 'layers', s: 'When systems disagree', d: 'The same person or device, seen by systems that disagree.' },
  { v: 'standard', t: 'Our standard', ic: 'check', s: 'Every client, scored', d: 'Your baseline, scored for every client from its dataprints.' },
  { v: 'queue', t: 'Risk Queue', ic: 'flag', s: 'Every open action, ranked', d: 'Every open action at every client, ranked.' },
  { v: 'client', t: 'Client 360', ic: 'gauge', s: 'One client on one page', d: 'One client’s areas, fixes, changes and next 12 months.' },
  { v: 'lifecycle', t: 'Lifecycle forecast', ic: 'cal', s: 'Renewals for 12 months', d: 'Renewals and expiries for 12 months across every client.' },
  { v: 'reviews', t: 'Reviews & maintenance', ic: 'cal', s: 'Whose review is due', d: 'When each client’s next review is due, and this month’s maintenance.' },
];
// The pages that suit a client, in menu order: Present's page list, and what the menu and page headers say.
const clientPages = () => GROUPS.flatMap(g => g.items).filter(x => x.client && !x.href);
const clientPage = id => clientPages().some(x => x.id === id);

  // Shell-only glyphs (theme states, chevrons). Kept apart from ICONS so the page icons stay one per page.
  const GLYPH = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    system: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    present: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/>',
    chev: '<path d="M6 9l6 6 6-6"/>',
  };
  const glyph = (k, cls) => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPH[k]}</svg>`;
  const NAV_CHEV = glyph('chev', 'nav-chev');

  // Behaviour supplied by the page (chrome.js on Ops pages). Each is optional.
  //   search(q, input)   the bar's search field was used: open the command bar with q typed in
  //   pickClient(el)     the menu's "This client" heading was clicked: return true if a client picker opened
  //   decorate()         the menu was drawn: add status dots and counts
  const hooks = { search: null, pickClient: null, decorate: null };
  const $ = id => (doc ? doc.getElementById(id) : null);
  const at = (base, p) => `${base || ''}${p}`;

  // ---------- Theme: one button that cycles Light → Dark → Match system (Settings › Appearance has all three) ----------
  const THEME_KEY = 'lg-portal-theme';
  const THEMES = ['light', 'dark', 'system'];
  const THEME_LABEL = { light: 'Light', dark: 'Dark', system: 'Match system' };
  const THEME_IC = { light: 'sun', dark: 'moon', system: 'system' };
  const themePref = () => { const t = store.get(THEME_KEY); return t === 'light' || t === 'dark' ? t : 'system'; };
  const themeNext = t => THEMES[(THEMES.indexOf(t) + 1) % THEMES.length];
  function paintTheme() {
    const b = $('themeSw'); if (!b) return;
    const t = themePref(), label = `Colour theme: ${THEME_LABEL[t]}. Switch to ${THEME_LABEL[themeNext(t)]}`;
    b.dataset.mode = t; b.innerHTML = glyph(THEME_IC[t]); b.setAttribute('aria-label', label); b.title = label;
  }
  function setTheme(t) {
    const v = THEMES.includes(t) ? t : 'system', html = doc && doc.documentElement;
    if (html) { if (v === 'system') html.removeAttribute('data-theme'); else html.setAttribute('data-theme', v); }
    store.set(THEME_KEY, v === 'system' ? null : v);
    paintTheme();
    if (doc) doc.dispatchEvent(new CustomEvent('shell:theme', { detail: v }));
    return v;
  }

  // ---------- Top bar: client chip (name + data age) · search · ····· · Present · theme ----------
  // Ids kept from the old bar because chrome.js and the exports read them: #switcher #swAv #portalTitle #swMeta #swKbd
  // #presentBtn #themeSw. The health strip, the freshness pill and "Powered by" are no longer in the bar.
  function barHtml(o = {}) {
    return `<div class="hero-top">
    <button type="button" class="switcher" id="switcher" aria-haspopup="dialog" title="Switch client">
      <span class="av" id="swAv" aria-hidden="true"></span>
      <span class="sw-t"><span id="portalTitle" class="hero-client">${esc(o.client || '')}</span><span class="meta" id="swMeta">${esc(o.meta || '')}</span></span>
      ${glyph('chev', 'sw-chev')}
    </button>
    ${o.search === false ? '' : `<div class="shell-search" role="search">${svg('search')}<input type="search" id="shellSearch" placeholder="${esc(o.searchHint || 'Search clients, pages, people, devices')}" aria-label="Search clients, pages, people and devices" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K" autocomplete="off" spellcheck="false"><kbd class="kbd" id="swKbd" aria-hidden="true">Ctrl K</kbd></div>`}
    <span class="hero-sp"></span>
    ${o.present === false ? '' : `<button type="button" class="present-btn" id="presentBtn" aria-pressed="false" title="Present to client: hides the menu and technical controls (Esc exits)">${glyph('present')}<span>Present</span></button>`}
    <button type="button" class="theme-btn" id="themeSw"></button>
  </div>`;
  }
  function bar(o = {}) {
    if (!doc) return null;
    let h = doc.querySelector('header[data-shell="bar"]') || doc.querySelector('header.hero');
    if (!h) { h = doc.createElement('header'); h.className = 'hero'; h.dataset.shell = 'bar'; const skip = doc.querySelector('body > .skip, body > .app-skip'); if (skip) skip.after(h); else doc.body.prepend(h); }
    if (h.dataset.shellDone) return h;
    const base = o.base != null ? o.base : h.dataset.shellBase || '';
    h.classList.add('hero'); h.dataset.shellBase = base; h.dataset.shellDone = '1';
    h.innerHTML = barHtml(o);
    const mac = /Mac/i.test((root.navigator && (root.navigator.platform || root.navigator.userAgent)) || '');
    if ($('swKbd')) $('swKbd').textContent = mac ? '⌘K' : 'Ctrl K';
    const inp = $('shellSearch');
    if (inp) {
      // A real field: typing, Enter, ↓ or a click opens the command bar with what was typed. Focus alone never opens
      // it (WCAG 3.2.1), so tabbing through the bar is safe.
      const go = () => { if (typeof hooks.search !== 'function') return; const q = inp.value; inp.value = ''; hooks.search(q, inp); };
      inp.addEventListener('click', go);
      inp.addEventListener('input', () => { if (inp.value) go(); });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); go(); } });
    }
    $('themeSw').addEventListener('click', () => setTheme(themeNext(themePref())));
    paintTheme();
    return h;
  }
  // Chip text for pages that don't run chrome.js (Reports): name, one meta line ("Data 3 days old"), initials.
  function setClient(c = {}) {
    if ($('portalTitle') && c.name != null) $('portalTitle').textContent = c.name;
    if ($('swMeta') && c.meta != null) $('swMeta').textContent = c.meta;
    const av = $('swAv'); if (av) { const ini = c.initials != null ? c.initials : String(c.name || '').match(/[A-Za-z0-9]+/g) ? String(c.name).match(/[A-Za-z0-9]+/g).slice(0, 2).map(w => w[0].toUpperCase()).join('') : ''; av.textContent = ini; av.hidden = !ini; }
    if ($('switcher') && c.disabled != null) $('switcher').disabled = !!c.disabled;
  }

  // ---------- Side menu ----------
  // One menu on every page: Portal home, All clients (needs only a key), This client (locked until one is picked), and
  // Settings pinned to the foot. On a client page All clients folds to one row unless the user opened it there
  // (remembered separately), so the client's pages and Settings fit an 844px window.
  const isClientPage = cur => NAV_GROUPS.some(g => g.items.some(x => x.id === cur));
  function nav(current, o = {}) {
    if (!doc || $('sideNav')) return $('sideNav');
    const ready = o.ready !== false, base = o.base != null ? o.base : ((doc.querySelector('header[data-shell-base]') || {}).dataset || {}).shellBase || '';
    const env = o.env || null, cur = String(current || '');
    // The front page starts with the menu folded to icons (its cards list the same pages); after that, the user's choice.
    let collapsed = cur === 'home'; const nc = store.get('navCollapsed'); if (nc != null) collapsed = nc === '1';
    const onClient = isClientPage(cur);
    const ccKey = onClient ? 'navSec:cc:client' : 'navSec:cc';
    const secOpen = { cc: onClient ? store.get(ccKey) === '1' : store.get(ccKey) !== '0', client: store.get('navSec:client') !== '0' };
    if (cur.startsWith('cc:')) secOpen.cc = true;   // the section holding the open page starts open
    else if (onClient) secOpen.client = true;
    const navEl = doc.createElement('nav');
    navEl.id = 'sideNav'; navEl.className = 'no-print'; navEl.setAttribute('aria-label', 'Pages');
    navEl.innerHTML = `<div class="nav-top"><a href="${at(base, 'index.html')}" class="nav-home${cur === 'home' ? ' on' : ''}" title="Portal home"${cur === 'home' ? ' aria-current="page"' : ''}>${svg('home')}<span>Portal home</span></a>
    <button type="button" class="nav-toggle" id="navToggle" aria-label="Collapse or expand the menu" title="Collapse or expand the menu">${svg('menu')}</button></div>
    <div class="nav-scroll">
    <div class="nav-sec" data-sec="cc"><button type="button" class="nav-sec-h" aria-expanded="${secOpen.cc}" aria-controls="navSecCc"><span class="nav-sec-t">All clients</span>${NAV_CHEV}</button><div class="sec-body${secOpen.cc ? '' : ' closed'}" id="navSecCc"><div class="nav-g nav-cc">${CC_NAV.map(x => `<a href="${at(base, `command.html?v=${x.v}`)}" class="${cur === `cc:${x.v}` ? 'on' : ''}" title="${esc(x.t)}" data-cc="${x.v}" ${cur === `cc:${x.v}` ? 'aria-current="page"' : ''}>${svg(x.ic)}<span>${esc(x.t)}</span></a>`).join('')}</div></div></div>
    <div class="nav-sec" data-sec="client"><button type="button" class="nav-sec-h nav-client" aria-expanded="${secOpen.client}" aria-controls="navSecClient" title="${esc(env ? `This client: ${env}. Click to pick another client` : 'Pick a client')}"><span class="nav-sec-t">This client<b>${esc(env || 'None picked yet')}</b></span>${NAV_CHEV}</button><div class="sec-body${secOpen.client ? '' : ' closed'}" id="navSecClient">
    ${NAV_GROUPS.map(g => `<div class="nav-g"><div class="nav-h">${esc(g.g)}</div>${g.items.map(x => `<a href="${at(base, pageHref(x))}" class="${x.id === cur ? 'on' : ''}${ready ? '' : ' locked'}" title="${esc(x.t)}${x.client ? ' (OK to show a client)' : ''}" data-id="${x.id}" ${x.id === cur ? 'aria-current="page"' : ''}${ready ? '' : ' aria-disabled="true"'}>${svg(x.ic)}<span>${esc(x.t)}</span>${ready ? '' : '<span class="sr-only nv-lock"> (locked: pick a client)</span>'}</a>`).join('')}</div>`).join('')}</div></div>
    </div>
    <div class="nav-g nav-settings"><a href="${at(base, 'settings.html')}" class="${cur === 'settings' ? 'on' : ''}" title="Settings" ${cur === 'settings' ? 'aria-current="page"' : ''}>${svg('cog')}<span>Settings</span></a></div>`;
    // After the top bar in reading and Tab order (it's drawn fixed on the left either way), behind the skip link (a11y 18).
    const barEl = doc.querySelector('.hero');
    if (barEl) barEl.after(navEl); else doc.body.prepend(navEl);
    doc.body.classList.add('has-nav');
    doc.body.classList.toggle('nav-collapsed', collapsed);
    const decorate = o.decorate || hooks.decorate; if (typeof decorate === 'function') { try { decorate(); } catch (err) { console.error('nav', err); } }
    navEl.querySelector('#navToggle').addEventListener('click', () => {
      if (root.matchMedia && root.matchMedia('(max-width: 900px)').matches) { doc.body.classList.toggle('nav-open'); return; }
      const c = doc.body.classList.toggle('nav-collapsed'); store.set('navCollapsed', c ? '1' : '0');
    });
    navEl.addEventListener('click', e => {
      const h = e.target.closest('.nav-sec-h'); if (!h) return;
      // "This client" is a client picker (pick here, not in the top bar); its chevron still folds the section.
      const pick = o.pickClient || hooks.pickClient;
      if (h.classList.contains('nav-client') && !e.target.closest('.nav-chev') && typeof pick === 'function' && pick(h)) return;
      const open = h.getAttribute('aria-expanded') !== 'true', sec = h.closest('.nav-sec').dataset.sec;
      h.setAttribute('aria-expanded', String(open)); $(h.getAttribute('aria-controls')).classList.toggle('closed', !open);
      store.set(sec === 'cc' ? ccKey : `navSec:${sec}`, open ? '1' : '0');
    });
    navEl.addEventListener('click', e => { const a = e.target.closest('a.locked'); if (a) { e.preventDefault(); root.location.href = at(base, 'index.html'); } });
    // Keep the menu just below the bar, sliding up to the top as the bar scrolls away.
    const place = () => { const h = doc.querySelector('.hero'); const b = h && h.offsetParent !== null ? Math.max(0, h.getBoundingClientRect().bottom) : 0; doc.documentElement.style.setProperty('--nav-top', `${Math.round(b)}px`); };
    place(); root.addEventListener('scroll', place, { passive: true }); root.addEventListener('resize', place);
    const hero = doc.querySelector('.hero'); if (hero && root.ResizeObserver) new root.ResizeObserver(place).observe(hero);
    if (doc.fonts) doc.fonts.ready.then(place);
    // The open page's link is in view even when the menu scrolls (small windows, All clients open).
    const on = navEl.querySelector('.nav-scroll a.on'); if (on && on.scrollIntoView) { try { on.scrollIntoView({ block: 'nearest' }); } catch {} }
    // Small screens: a button in the page opens the menu over the content.
    // a11y 1: it sits above the top bar (z-index), says whether the menu is open, and moves focus into the menu.
    const open = doc.createElement('button'); open.type = 'button'; open.className = 'nav-open-btn no-print'; open.setAttribute('aria-label', 'Open the menu'); open.setAttribute('aria-controls', 'sideNav'); open.setAttribute('aria-expanded', 'false'); open.innerHTML = svg('menu');
    open.addEventListener('click', () => {
      const on = doc.body.classList.toggle('nav-open');
      open.setAttribute('aria-expanded', String(on));
      if (on) { const first = navEl.querySelector('a[aria-current], a'); if (first) first.focus(); }
    });
    navEl.addEventListener('keydown', e => { if (e.key === 'Escape' && doc.body.classList.contains('nav-open')) { doc.body.classList.remove('nav-open'); open.setAttribute('aria-expanded', 'false'); open.focus(); } });
    doc.body.append(open);
    return navEl;
  }

  // ---------- Footer line: "Powered by Liongard's Data Lake" (it left the top bar) ----------
  // A sibling after the page's <footer>, so pages that set footer.textContent never wipe it.
  function footer() {
    if (!doc || doc.querySelector('.shell-powered')) return doc && doc.querySelector('.shell-powered');
    const p = doc.createElement('p'); p.className = 'shell-powered no-print';
    p.innerHTML = 'Powered by Liongard’s <em>Data Lake</em>';
    const f = doc.querySelector('body > footer, footer#footer, footer');
    if (f) f.after(p); else doc.body.append(p);
    return p;
  }

  // ---------- Page header markup (the Ops .page-head), for pages that build theirs in script ----------
  // crumbs: [{ t, href }] parents first; the last one is the current page. actions: HTML string for the right side.
  function pageHead(o = {}) {
    const crumbs = (o.crumbs || []).filter(c => c && c.t);
    const crumb = crumbs.map((c, i) => i === crumbs.length - 1 ? `<span aria-current="page">${esc(c.t)}</span>` : c.href ? `<a href="${esc(c.href)}" class="crumb-link">${esc(c.t)}</a>` : `<span>${esc(c.t)}</span>`).join('<span aria-hidden="true">›</span>');
    return `<header class="page-head">${crumb ? `<nav class="crumb" aria-label="Breadcrumb">${crumb}</nav>` : ''}<div class="phead"><div class="phead-t"><div class="ph-title"><h1${o.titleId ? ` id="${esc(o.titleId)}" tabindex="-1"` : ''}>${esc(o.title || '')}</h1></div>${o.lead ? `<p>${esc(o.lead)}</p>` : ''}</div>${o.actions ? `<div class="page-acts no-print">${o.actions}</div>` : ''}</div></header>`;
  }

  // ---------- Health strip: one labelled segment per Overview area ----------
  // el: the element to fill (chrome.js fills any #ribbon on the page). areas: [{ page, state, t }], worst first.
  // Each state has a second cue besides colour: height (Act now tallest), dotted = Couldn't read, hatched = Not covered,
  // plus the area name and state in words.
  const STRIP_STATE = { act: 'Act now', review: 'Review', ok: 'Looks fine', none: 'Not covered', unknown: 'Couldn’t read' };
  function healthStrip(el, areas, o = {}) {
    if (!el) return el;
    const list = (areas || []).filter(a => a && a.t);
    const base = o.base || '';
    el.classList.add('hstrip');
    el.hidden = !list.length;
    if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', 'Client health by area');
    el.innerHTML = list.map(a => { const s = STRIP_STATE[a.state] ? a.state : 'unknown';
      const inner = `<i aria-hidden="true"></i><span class="hs-t">${esc(a.t)}</span><span class="hs-s">${esc(STRIP_STATE[s])}</span>`;
      return a.page ? `<a href="${at(base, `panel.html?id=${esc(a.page)}`)}" class="hs-seg" data-s="${s}" title="${esc(a.t)}: ${esc(STRIP_STATE[s])}">${inner}</a>` : `<span class="hs-seg" data-s="${s}">${inner}</span>`; }).join('');
    return el;
  }

  function mount(o = {}) {
    bar(o);
    const n = nav(o.current, o);
    footer();
    const slot = doc && doc.querySelector('[data-shell="head"]');
    if (slot && (o.crumbs || o.title || o.actions)) slot.innerHTML = pageHead(o);
    return n;
  }

  root.Shell = { ICONS, svg, GROUPS, NAV_GROUPS, CC_NAV, pageHref, clientPages, clientPage, hooks, bar, setClient, nav, footer, pageHead, healthStrip, mount,
    theme: { pref: themePref, next: themeNext, set: setTheme, paint: paintTheme }, isClientPage };

  // The bar is drawn as soon as this script runs, so chrome.js (loaded after) finds its controls.
  if (doc && doc.querySelector) doc.querySelectorAll('header[data-shell="bar"]').forEach(() => bar());
})(typeof window !== 'undefined' ? window : globalThis);
