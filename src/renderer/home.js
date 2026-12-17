// Launcher page: data source bar, first-run setup, cards.
// ICONS, svg, GROUPS, NAV_GROUPS and CC_NAV live in shell.js, so the side menu and the launcher list the same pages.
// each card carries at most one status badge, only from that page's model already cached on this computer; with no
// cache there's no badge (nothing is pulled to fill one). What feeds a page is on hover.
// The Function register lives under Settings; the stack is one line under the cards.
document.body.dataset.page = 'home';
// Home.
// Still a card launcher (the owner's model: data only behind the click), laid out to fit one 1440×900 screen:
//   1. Start here: Overview, Action plan and Monthly maintenance as three larger cards, each with its status badge.
//   2. This client: {name}, the four job groups (Today / Security / QBR & commercial / Estate & tools, from GROUPS) as four
//      columns of one-line cards: icon, name, one short line, count badge (the full description is on hover).
//   3. All clients below: the Command Centre's seven views as the same one-line cards, unlocked by a key alone.
// Badges come only from models already cached on this computer (panel:cached); with no cache there's no badge.
// Both bands still fold away (remembered on this computer); Present mode hides All clients (it lists every client).
const START = ['overview', 'actions', 'maintenance'];
const ITEMS = NAV_GROUPS.flatMap(g => g.items);
const bandOpen = k => { try { return localStorage.getItem(`homeBand:${k}`) !== '0'; } catch { return true; } };
const BAND_CHEV = '<svg class="band-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const bandTog = (k, body, label) => `<button type="button" class="band-tog" data-band="${k}" aria-expanded="${bandOpen(k)}" aria-controls="${body}">${BAND_CHEV}${label}</button>`;
const FT = '<span class="ft"><span class="badge" hidden></span></span>';
// A one-line card (This client's columns and All clients): the name and one short line; the badge on the right.
const rowCard = (x, attrs, href, line, title) => `<a class="lc lc-row"${attrs} href="${href}" title="${esc(title)}"><span class="ic">${svg(x.ic)}</span><span class="lc-t">${esc(x.t)}</span><span class="lc-s">${esc(line)}</span>${FT}</a>`;
const pageCard = x => rowCard(x, ` data-id="${x.id}"${x.client ? ' data-client=""' : ''}`, pageHref(x), x.s || x.d, x.d);
const ccCard = x => rowCard(x, `${x.v === 'today' ? ' id="ccCard"' : ''} data-cc="${x.v}"`, `command.html?v=${x.v}`, x.d, x.d).replace('class="lc lc-row"', 'class="lc lc-row cc-lc"');
// A Start here card: bigger, with its name as a heading, the short line, and the status badge in words.
const startCard = x => `<a class="lc lc-start" data-id="${x.id}"${x.client ? ' data-client=""' : ''} href="${pageHref(x)}" title="${esc(x.d)}"><span class="ic">${svg(x.ic)}</span><h3>${esc(x.t)}</h3><p>${esc(x.s || x.d)}</p><span class="ft"><span class="badge" hidden></span><span class="feeds"></span></span></a>`;
$('launcher').innerHTML = '<div class="lw">' +
  `<section class="hm-sec hm-start" id="startBand" aria-labelledby="startH"><h2 class="hm-h" id="startH">Start here</h2><div class="hm-start-grid">${START.map(id => startCard(ITEMS.find(x => x.id === id))).join('')}</div></section>` +
  `<section class="hm-sec hm-client" id="clientBand" aria-labelledby="clientH"><h2 class="hm-h" id="clientH">${bandTog('client', 'clientBandBody', 'This client: <b id="bandClient">none picked yet</b>')}</h2>` +
  `<div class="card pick-card" id="pickCard" hidden><span class="ic">${svg('search')}</span><div><h3>Pick a client to open its pages</h3><p class="sub" id="launcherNote">Overview, Action plan, Identity, Stack coverage, Compliance and the rest open for one client at a time.</p></div><button type="button" class="btn" id="pickBtn">Pick a client</button></div>` +
  `<div class="hm-cols" id="clientBandBody"${bandOpen('client') ? '' : ' hidden'}>` +
  NAV_GROUPS.map((g, i) => `<section class="group client-g" aria-labelledby="jobH${i}"><h3 class="hm-col-h" id="jobH${i}">${esc(g.g)}</h3><div class="cards">${g.items.map(pageCard).join('')}</div></section>`).join('') +
  '</div></section>' +
  `<section class="hm-sec cc-band" aria-labelledby="ccH"><h2 class="hm-h" id="ccH">${bandTog('cc', 'ccBandBody', 'All clients')} <span class="band-note" id="ccNote"></span></h2><div class="cards hm-cc" id="ccBandBody"${bandOpen('cc') ? '' : ' hidden'}>${CC_NAV.map(ccCard).join('')}</div></section>` +
  '</div><div class="card stackline" id="stackCard" hidden></div>';
// Count badges. Start here says it in words ("Act now: 4"); a one-line card shows just the number (a tick, or
// "!" when the badge has no number) and keeps the words for screen readers and on hover.
const shortBadge = (text, tone) => { const m = String(text).match(/:\s*([\d,.]+%?)/) || String(text).match(/^([\d,.]+%?)(?:\s|$)/); return m ? m[1] : tone === 'ok' ? '✓' : tone === 'act' || tone === 'review' ? '!' : '•'; };
function setBadge(el, text, tone) {
  const b = el && el.querySelector('.badge'); if (!b) return;
  b.className = `badge b-${tone}`; b.title = text; b.hidden = false;
  if (el.classList.contains('lc-start')) el.dataset.tone = tone;   // the 3px severity edge on a Start here card
  if (el.classList.contains('lc-row')) b.innerHTML = `<span aria-hidden="true">${esc(shortBadge(text, tone))}</span><span class="sr-only">${esc(text)}</span>`;
  else b.textContent = text;
}

// Three states: 'first' (no key yet: a guided setup card and nothing else), 'pick' (connected, no client chosen yet:
// the client picker is the next step and the pages stay locked) and 'ready' (the normal launcher).
let MODE = '';
function setMode(mode, s) {
  const was = MODE; MODE = mode;
  document.body.classList.toggle('firstrun', mode === 'first');
  document.body.classList.toggle('pickenv', mode === 'pick');
  $('sourceBar').hidden = mode !== 'ready';
  $('launcher').hidden = mode === 'first';
  const set = $('settings');
  set.classList.toggle('connected', mode === 'pick' && !set.classList.contains('editing'));
  if (mode !== 'pick') set.classList.remove('editing');
  if (mode === 'first' || mode === 'pick') set.hidden = false;
  else if (was && was !== 'ready') set.hidden = true;   // just picked a client: the setup card has done its job
  $('step3').hidden = mode === 'ready';
  $('setupTitle').textContent = mode === 'first' ? 'Connect to Liongard' : mode === 'pick' ? 'Pick a client to open' : 'Liongard connection';
  $('setupLead').textContent = mode === 'first' ? 'Three steps, about two minutes. The app only reads from Liongard. It never changes anything there.'
    : mode === 'pick' ? 'You’re connected. Choose the client (Liongard environment) whose pages you want to see. You can switch at any time.'
    : 'Change the instance or replace the access key. Saving a key for a different instance clears this app’s saved data.';
  $('saveKey').textContent = mode === 'first' ? 'Connect' : 'Save and test';
  $('step1Done').textContent = s.instance ? `${s.instance}.app.liongard.com` : '';
  $('changeKey').hidden = mode !== 'pick';
  // The client picker lives in step 3 while it's the next thing to do, and in the top bar afterwards.
  if (mode === 'pick') $('envSlot').append($('envWrap'));
  else $('sourceBar').querySelector('.bar-actions').prepend($('envWrap'));
}

let HOME_S = null;   // the settings this page last drew
async function refreshSource() {
  const s = await paintHeader();
  // With no key the top bar says Ops Portal / Not connected, never the last client.
  $('portalTitle').textContent = s.hasKey && s.env ? s.env.Name : 'Ops Portal';
  $('portalTitle').title = s.hasKey && s.env ? `${s.env.Name} · Environment ID ${s.env.ID}` : '';
  $('helloName').textContent = s.ready ? s.env.Name : '';
  // The "This client" band from the saved client straight away, so a slow or offline Liongard never leaves it saying
  // "none picked yet" under a top bar that names the client.
  $('bandClient').textContent = s.hasKey && s.env ? s.env.Name : 'none picked yet';
  if (!HOME_S || !s.env || !HOME_S.env || +HOME_S.env.ID !== +s.env.ID) { if (homePull) homePull.remove(); homePull = null; }
  HOME_S = s;
  setMode(!s.hasKey ? 'first' : !s.env ? 'pick' : 'ready', s);
  if (s.ready && window.Guides) Guides.mount('home', { acts: '#sourceBar .bar-actions', head: '#sourceBar' });
  $('clearKey').hidden = !s.hasKey;
  $('clearCache').hidden = !s.hasKey;
  $('cacheNote').hidden = !s.hasKey && !(s.warnings || []).length;
  $('cacheNote').textContent = [...(s.warnings || []), s.hasKey ? `Client data pulled from Liongard is kept on this computer for ${s.cacheDays || 30} days after its last refresh, then deleted.` : ''].filter(Boolean).join(' ');
  if (s.hasKey && !$('instance').value) $('instance').value = s.instance || '';
  if (!s.hasKey) {
    $('sourceText').innerHTML = '<b>Not connected</b> · Add your Liongard access token to start.';
    $('envWrap').hidden = true;
    $('step3Help').textContent = 'Shown after you connect. Each Liongard environment is one client.';
  } else {
    $('sourceText').innerHTML = `<b>Connected</b> · ${esc(s.instance)}.app.liongard.com${s.env ? ` · <span title="Environment ID ${esc(s.env.ID)}">${esc(s.env.Name)}</span>` : ' · <b>pick a client</b>'}`;
    $('envWrap').hidden = MODE === 'ready';   // once a client is picked, the switcher in the top bar changes it
    $('step3Help').textContent = 'Each Liongard environment is one client. The pages below unlock once you pick one.';
    $('envSelect').disabled = true;
    $('envSelect').innerHTML = '<option value="">Loading clients…</option>';
    try {
      const envs = await window.portal.environments();
      chromeEnvs(s.instance, envs);   // lets the top-bar switcher list clients on every page without asking again
      $('envSelect').innerHTML = `<option value="">${envs.length ? `Choose one of ${envs.length} clients…` : 'This key can’t see any clients'}</option>` + envs.map(e => `<option value="${esc(e.ID)}" ${s.env && s.env.ID === e.ID ? 'selected' : ''}>${esc(e.Name)}</option>`).join('');
      if (MODE === 'pick') $('envSelect').focus();
    } catch (err) {   // offline or key refused: say so, don't claim Connected
      $('sourceText').innerHTML = $('sourceText').innerHTML.replace('<b>Connected</b>', '<b>Can’t reach Liongard</b>') + ` · <span class="err">${esc(cleanErr(err))}</span>`;
      $('envSelect').innerHTML = '<option value="">Couldn’t load clients</option>';
      $('step3Help').innerHTML = `<span class="err">Couldn’t read the client list from Liongard: ${esc(cleanErr(err))}</span>`;
    } finally { $('envSelect').disabled = false; }
  }
  // Pages only open once there's a key and an environment; until then the cards are locked.
  // locked links say so (they still go to the setup card, so they stay focusable).
  const lock = (el, on) => { el.classList.toggle('locked', on); if (on) el.setAttribute('aria-disabled', 'true'); else el.removeAttribute('aria-disabled'); };
  document.querySelectorAll('#launcher .lc[data-id]').forEach(c => lock(c, !s.ready));
  document.querySelectorAll('#launcher .cc-lc').forEach(c => lock(c, !s.hasKey));
  // No client yet: one picker card instead of a page of locked cards.
  document.querySelectorAll('#launcher .client-g').forEach(g => { g.hidden = !s.ready; });
  $('startBand').hidden = !s.ready;   // Start here is this client's pages too
  $('pickCard').hidden = s.ready || !s.hasKey;
  $('clientBand').hidden = !s.hasKey;
  $('bandClient').textContent = s.env ? s.env.Name : 'none picked yet';
  $('changeClient').hidden = !s.ready;
  paintCcBadges(s);
  paintNav('home', s.ready);
  document.querySelectorAll('#sideNav a[href^="panel.html"]').forEach(a => { lock(a, !s.ready); const t = a.querySelector('.nv-lock'); if (t && s.ready) t.remove(); else if (!t && !s.ready) a.insertAdjacentHTML('beforeend', '<span class="sr-only nv-lock"> (locked: pick a client)</span>'); });
  paintStack(s);
  paintBadges(s);
  $('footer').textContent = 'Data comes straight from the Liongard API with your access key. Nothing is stored in the app until you connect, and nothing is sent anywhere else.';
}

// Settings has its own page; the connection form here is for first run, picking a client, and Change or Replace key
// (Settings links back with #change).
const pickClient = () => { if (MODE === 'pick') { $('settings').hidden = false; $('step3').scrollIntoView({ behavior: SMOOTH(), block: 'nearest' }); $('envSelect').focus(); } else openCmd('clients'); };
$('pickBtn').addEventListener('click', pickClient);
document.querySelectorAll('.band-tog').forEach(b => b.addEventListener('click', () => {
  const open = b.getAttribute('aria-expanded') !== 'true';
  b.setAttribute('aria-expanded', String(open)); $(b.getAttribute('aria-controls')).hidden = !open;
  try { localStorage.setItem(`homeBand:${b.dataset.band}`, open ? '1' : '0'); } catch {}
}));
$('changeClient').addEventListener('click', pickClient);
$('settingsBtn').addEventListener('click', () => { location.href = 'settings.html'; });
function openChange() { $('settings').hidden = false; $('settings').classList.remove('connected'); $('settings').classList.add('editing'); $('changeKey').hidden = true; $('instance').focus(); $('settings').scrollIntoView({ block: 'nearest' }); }
$('changeKey').addEventListener('click', () => { $('settings').classList.remove('connected'); $('settings').classList.add('editing'); $('changeKey').hidden = true; $('instance').focus(); });
$('envSelect').addEventListener('change', async e => {
  const o = e.target.selectedOptions[0]; if (!o || !o.value) return;
  await window.portal.selectEnvironment({ ID: o.value, Name: o.textContent });
  refreshSource();
});
document.addEventListener('click', e => {
  const c = e.target.closest('.lc.locked'); if (!c) return;
  e.preventDefault(); $('settings').hidden = false; $('settings').scrollIntoView({ behavior: SMOOTH() });
  if (MODE === 'pick') $('envSelect').focus();
});
$('keyForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('keyStatus').textContent = 'Testing the key with Liongard…'; $('saveKey').disabled = true;
  try {
    const r = await window.portal.saveKey({ instance: $('instance').value.trim(), accessKey: $('accessKey').value.trim(), accessSecret: $('accessSecret').value });
    $('keyStatus').textContent = `Connected. The key can see ${r.environments} client${r.environments === 1 ? '' : 's'}.`;
    $('accessKey').value = ''; $('accessSecret').value = '';
    $('settings').classList.remove('editing');
    await refreshSource();
    if (MODE === 'ready') $('settings').hidden = true;
    else $('step3').scrollIntoView({ behavior: SMOOTH(), block: 'nearest' });
  } catch (err) { $('keyStatus').innerHTML = `<span class="err">${esc(cleanErr(err))}</span>`; }
  finally { $('saveKey').disabled = false; }
});
$('clearCache').addEventListener('click', async () => {
  if (!confirm('Delete every page pulled from Liongard on this computer? Pages pull again the next time you open them. Your key, statuses, marks and remediation list stay.')) return;
  const { removed } = await window.portal.clearCache();
  $('keyStatus').textContent = `Cleared ${removed} cached page${removed === 1 ? '' : 's'}.`;
});
$('clearKey').addEventListener('click', async () => { await window.portal.clearKey(); $('keyStatus').textContent = 'Key removed.'; $('instance').value = ''; refreshSource(); });
// The MSP's stack, discovered from the instance, and which of this client's inspectors feed each page.
const PAGE_NOUN = { stack: 'inspector', inspectors: 'inspector', wallboard: 'inspector', changes: 'inspector', lookup: 'inspector' };
async function paintStack(s, refresh) {
  const card = $('stackCard');
  if (!s.hasKey) { card.hidden = true; document.querySelectorAll('#launcher .feeds').forEach(f => { f.textContent = ''; }); return; }
  card.hidden = false;
  card.innerHTML = `<div class="progress" role="status"><div class="progress-bar" aria-hidden="true"><i></i></div><p class="sub"><b>Finding which inspectors this Liongard instance uses…</b> This reads every client once, so it can take up to a minute on a large instance.${s.env ? '' : ' You can pick a client while it runs.'}</p></div>`;
  try {
    const p = await window.portal.stack({ refresh });
    const used = p.inUse.filter(i => i.enabled);
    const mine = p.env && s.env ? p.env.inspectors : null;
    if (mine) chromeTools(s, mine.length);
    card.innerHTML = `<div class="sl-row"><b>Your Liongard stack</b><span>${used.length} of Liongard’s ${p.catalogue} inspectors in use across ${p.environments} environments</span>${mine ? `<span>· <b>${esc(s.env.Name)}</b> runs ${mine.length}</span>` : ''}<span>· checked ${fmtDate(p.pulledOn, true)}</span><button type="button" class="linkbtn" id="rescan">Check again</button></div>` +
      `<details><summary class="sub">Show every inspector${mine ? ' and this client’s' : ''}</summary>${mine ? `<p class="sub" style="margin-top:6px"><b>${esc(s.env.Name)}</b> runs:</p><div class="stackbar">${capChips(mine)}</div>` : ''}<p class="sub" style="margin-top:6px">Across this instance:</p><div class="stackbar">${capChips(used)}</div>
        <div class="tw"><table><thead><tr><th>Inspector</th><th>Role</th><th class="c">Clients</th><th class="c">Launchpoints</th><th class="c">Liongard metrics</th></tr></thead><tbody>${used.map(i => `<tr><td>${toolIcon(i.alias)}${esc(i.alias)}${i.known ? '' : ' <span class="chip c-warn">New: not mapped yet</span>'}</td><td>${esc(i.role)}</td><td class="c mono">${i.envCount}</td><td class="c mono">${i.launchpoints}</td><td class="c mono">${i.metrics}</td></tr>`).join('')}</tbody></table></div></details>`;
    $('rescan').addEventListener('click', () => paintStack(s, true));
    document.querySelectorAll('#launcher .lc[data-id]').forEach(el => {
      const f = el.querySelector('.feeds'), list = s.env && p.env && p.env.pages[el.dataset.id];
      el.classList.toggle('nofeed', !!list && !list.length);
      if (list && !list.length) { const b = el.querySelector('.badge'); if (b) b.hidden = true; delete el.dataset.tone; }   // nothing feeds it, so no all-clear
      // What feeds the page is on hover, not on the tile face (it was near-identical on most tiles); a tile nothing feeds says so.
      const item = GROUPS.flatMap(g => g.items).find(x => x.id === el.dataset.id), none = !!list && !list.length;
      if (f) f.textContent = none ? 'No tool for this client feeds this page' : '';
      const line = el.querySelector('.lc-s'); if (line && item) line.textContent = none ? 'No tool for this client feeds this page' : (item.s || item.d);
      el.title = [item ? item.d : '', list && list.length ? `Fed by ${list.length} of this client’s ${PAGE_NOUN[el.dataset.id] ? 'inspectors' : 'tools'}: ${list.join(', ')}` : ''].filter(Boolean).join('\n\n');
    });
  } catch (err) { card.innerHTML = `<p class="sub">Couldn’t read the instance’s inspectors: ${esc(cleanErr(err))}</p>`; }
}
// The All clients cards: one count each, from the same board the Command Centre builds from caches on this computer
// (a peek: it doesn't count as a visit). No count rather than a wrong one if it can't be built.
let ccRun = 0;
async function paintCcBadges(s) {
  const run = ++ccRun;
  document.querySelectorAll('#launcher .cc-lc .badge').forEach(b => { b.hidden = true; });
  $('ccNote').textContent = '';
  if (!s.hasKey) return;
  const envs = chSess.get('lg-envs', null), list = envs && envs.instance === s.instance ? envs.list || [] : [];
  let b = null; try { b = await window.portal.portfolioSummary(list, { peek: true }); } catch { return; }
  if (run !== ccRun || !b) return;
  $('ccNote').textContent = `Data for ${b.counts.loaded} of ${Math.max(b.counts.total, list.length)} clients on this computer`;
  if (!b.counts.loaded) return;
  const I = b.insight, risky = I.changes.filter(c => c.sev !== 'better' && !c.expected), fresh = b.since.first ? risky : risky.filter(c => c.isNew);
  const mm = I.mismatch.reduce((t, m) => t + m.n, 0), due = b.due.reduce((t, d) => t + (d.n || 1), 0);
  const set = (v, text, tone) => setBadge(document.querySelector(`#launcher .cc-lc[data-cc="${v}"]`), text, tone);
  set('today', b.counts.actClients ? `Act now: ${b.counts.actClients} client${b.counts.actClients === 1 ? '' : 's'}` : 'Nothing to act on now', b.counts.actClients ? 'act' : 'ok');
  set('changes', b.since.first ? `Last 30 days: ${risky.length}` : `New: ${fresh.length}`, fresh.length ? 'act' : 'ok');
  set('mismatch', `Mismatches: ${mm}`, mm ? 'review' : 'ok');
  if (I.standard.portfolio != null) set('standard', `Portfolio: ${I.standard.portfolio}%`, I.standard.portfolio >= 90 ? 'ok' : I.standard.portfolio >= 70 ? 'review' : 'act');
  set('queue', `Critical: ${b.queue.critical}`, b.queue.critical ? 'act' : 'ok');
  set('client', `${b.counts.loaded} client${b.counts.loaded === 1 ? '' : 's'} with data`, 'none');
  set('lifecycle', `Next 30 days: ${due}`, due ? 'review' : 'ok');
}
// One status badge per card, only from models already cached on this computer (never a Liongard call).
const BADGE_SKIP = ['lookup', 'register'];
let badgeRun = 0;
async function paintBadges(s) {
  const run = ++badgeRun;
  const cards = [...document.querySelectorAll('#launcher .lc[data-id]')];
  cards.forEach(el => { const b = el.querySelector('.badge'); if (b) b.hidden = true; delete el.dataset.tone; });
  if (!s.ready || !window.portal.cachedPanel) return;
  // Overview first: it also fills the health ribbon and the freshness pill. The Action plan next: a badge is red only
  // when its page holds an open Critical or High action (calmBadge), otherwise amber.
  // A page can have two cards (Start here and its column), so each page is read once and both cards get the badge.
  const ids = [...new Set(['actions', 'overview', ...cards.map(el => el.dataset.id).filter(id => !BADGE_SKIP.includes(id))])];
  let hot = null;
  for (const id of ids) {
    let m = null; try { m = await window.portal.cachedPanel(id); } catch {}
    if (id === 'actions') hot = hotPages(m);
    if (run !== badgeRun) return;   // the client changed while this ran
    const els = cards.filter(el => el.dataset.id === id);
    if (!m) { chromeForget(id); continue; }
    chromeModel(id, m, { badgeOnly: id !== 'overview' });
    const x = calmBadge(id, pageBadge(m), hot);
    if (x) els.filter(el => !el.classList.contains('nofeed')).forEach(el => setBadge(el, x.text, x.tone));
  }
}
// One chip per capability, with the inspectors behind it on hover.
function capChips(list) {
  const by = {};
  for (const i of list) for (const c of i.caps) (by[c] = by[c] || []).push(i.alias);
  return Object.keys(CAP_LABELS).filter(c => by[c]).map(c => `<span class="chip c-none" title="${esc(by[c].join(', '))}">${esc(CAP_LABELS[c])} · ${by[c].length}</span>`).join('');
}
const CAP_LABELS = { identity: 'Identity & access', email: 'Email & domains', security: 'Endpoint security', management: 'Device management', backup: 'Backup', network: 'Network', monitoring: 'Monitoring', servers: 'Servers', cloud: 'Cloud & SaaS', awareness: 'Training & dark web', ai: 'AI', business: 'PSA & docs', voice: 'Telephony', other: 'Other' };
// A client picked for the first time is collected straight away: its card shows here, and each page's badge appears as
// that page arrives. It ends with a plain result, and a way to try again if Liongard didn't answer.
let homePull = null, homeReady = -1;
const homeNote = (html, cls = '') => { const n = document.createElement('section'); n.className = `card flag ${cls} no-print`; n.setAttribute('role', 'status'); n.innerHTML = html; if (homePull) homePull.remove(); homePull = n; $('launcher').before(n); return n; };
if (window.Pull) Pull.on(async x => {
  if (MODE !== 'ready' || !HOME_S || !HOME_S.env || +x.envId !== +HOME_S.env.ID) return;
  if (!x.end) {
    if (!homePull || !homePull.classList.contains('pl-card')) { if (homePull) homePull.remove(); homePull = Pull.card({ envId: x.envId, client: x.name, note: 'You can open any page now. It fills in as its data arrives, and the labels below appear as each page is ready.' }); $('launcher').before(homePull); homeReady = -1; }
    if (x.ready.length !== homeReady) { homeReady = x.ready.length; if (homeReady) paintBadges(HOME_S); }
    return;
  }
  if (x.stopped) { if (homePull) homePull.remove(); homePull = null; return; }
  const bad = x.failed || [], label = id => { const i = GROUPS.flatMap(g => g.items).find(y => y.id === id); return i ? i.t : id; };
  const n = homeNote(x.error ? `<p style="margin:0"><b>Couldn’t collect ${esc(x.name)}’s data.</b> ${esc(cleanErr({ message: x.error }))}</p>` : bad.length ? `<p style="margin:0"><b>${esc(x.name)}’s data is here, except ${esc(bad.map(label).join(', '))}.</b></p>` : `<p style="margin:0"><b>${esc(x.name)}’s data is ready.</b> Every page is up to date.</p>`, x.error || bad.length ? 'warn' : 'info');
  if (x.error || bad.length) { n.insertAdjacentHTML('beforeend', '<p style="margin:8px 0 0"><button type="button" class="btn sm" id="pullAgain">Try again</button></p>'); $('pullAgain').addEventListener('click', () => { $('pullAgain').disabled = true; window.portal.refreshAll().catch(err => { n.insertAdjacentHTML('beforeend', `<p>${esc(cleanErr(err))}</p>`); }); }); }
  chromeSettings(HOME_S = await window.portal.settings()); paintBadges(HOME_S); paintCcBadges(HOME_S);
});
// First paint once the tool icons are in. Settings › Change or Replace key arrives with #change and opens the connection form.
iconsLoaded.then(refreshSource).then(() => { if (location.hash === '#change' && MODE !== 'first') openChange(); });
