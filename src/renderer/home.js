// Launcher page: data source bar, settings, cards.
// ICONS, svg and GROUPS live in shared.js, so the side menu and the launcher list the same pages.
// each card has a footer with what feeds the page and at most one status badge. The badge comes only from that
// page's model already cached on this computer; with no cache there's no badge (nothing is pulled to fill one).
// The Function register lives under Settings; the stack is one line under the cards.
document.body.dataset.page = 'home';
const CHEV = '<span class="go" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></span>';
// every tile is the same fixed size at every window width; .lw sets 1, 2 or 4 columns.
// All clients (Command Centre): one card above the groups. It unlocks once a key is saved (no client needed), shows at
// most one badge (how many clients have data on this computer), and is hidden in Present mode (it lists every client).
// Front page: every menu destination, in two bands. "All clients" (the Command Centre's views:
// a gold top edge, unlocked by a key alone, one count each from caches on this computer) comes first; "This client"
// (the client's pages, as before) follows, or one "pick a client" card while none is chosen. Present mode hides the
// All clients band, because it lists every client.
// Both bands fold away (remembered on this computer); the heading's button says whether each is open.
const bandOpen = k => { try { return localStorage.getItem(`homeBand:${k}`) !== '0'; } catch { return true; } };
const BAND_CHEV = '<svg class="band-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const bandTog = (k, body, label) => `<button type="button" class="band-tog" data-band="${k}" aria-expanded="${bandOpen(k)}" aria-controls="${body}">${BAND_CHEV}${label}</button>`;
const ccCard = x => `<a class="lc cc-lc${x.v === 'today' ? ' wide' : ''}"${x.v === 'today' ? ' id="ccCard"' : ''} data-cc="${x.v}" href="command.html?v=${x.v}" title="${esc(x.d)}"><span class="ic">${svg(x.ic)}</span><h3>${esc(x.t)}</h3><p>${esc(x.d)}</p><span class="ft"><span class="badge" hidden></span><span class="feeds"></span>${CHEV}</span></a>`;
$('launcher').innerHTML = '<div class="lw">' +
  `<div class="group cc-band"><h2>${bandTog('cc', 'ccBandBody', 'All clients')} <span class="band-note" id="ccNote"></span></h2><div class="cards" id="ccBandBody"${bandOpen('cc') ? '' : ' hidden'}>${CC_NAV.map(ccCard).join('')}</div></div>` +
  `<div class="band-h" id="clientBand"><h2>${bandTog('client', 'clientBandBody', 'This client: <b id="bandClient">none picked yet</b>')}</h2><button type="button" class="btn sm ghost" id="changeClient">Change client</button></div>` +
  `<div class="band-body" id="clientBandBody"${bandOpen('client') ? '' : ' hidden'}>` +
  `<div class="card pick-card" id="pickCard" hidden><span class="ic">${svg('search')}</span><div><h3>Pick a client to open its pages</h3><p class="sub" id="launcherNote">Overview, Action plan, Identity, Stack coverage, Compliance and the rest open for one client at a time.</p></div><button type="button" class="btn" id="pickBtn">Pick a client</button></div>` +
  NAV_GROUPS.map(g => `<div class="group client-g"><h2>${g.g}</h2><div class="cards">${g.items.map(x => x.id
  ? `<a class="lc" data-id="${x.id}"${x.client ? ' data-client=""' : ''} href="panel.html?id=${x.id}" title="${esc(x.d)}"><span class="ic">${svg(x.ic)}</span><h3>${x.t}</h3><p>${x.s || x.d}</p><span class="ft"><span class="badge" hidden></span><span class="feeds"></span>${CHEV}</span></a>`
  : `<div class="lc soon"><span class="ic">${svg(x.ic)}</span><h3>${x.t}</h3><p>${x.s || x.d}</p><span class="tag"><i></i>Not in the app yet. Still in the hosted portal</span></div>`).join('')}</div></div>`).join('') +
  '</div></div><div class="card stackline" id="stackCard" hidden></div>';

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

async function refreshSource() {
  const s = await paintHeader();
  $('portalTitle').textContent = s.env ? s.env.Name : 'Ops Portal';
  $('portalTitle').title = s.env ? `${s.env.Name} · Environment ID ${s.env.ID}` : '';
  $('helloName').textContent = s.ready ? s.env.Name : '';
  setMode(!s.hasKey ? 'first' : !s.env ? 'pick' : 'ready', s);
  $('clearKey').hidden = !s.hasKey;
  $('clearCache').hidden = !s.hasKey;
  $('cacheNote').hidden = !s.hasKey && !(s.warnings || []).length;
  $('cacheNote').textContent = [...(s.warnings || []), s.hasKey ? `Client data pulled from Liongard is kept on this computer for ${s.cacheDays || 30} days after its last refresh, then deleted.` : ''].filter(Boolean).join(' ');
  if (s.hasKey && !$('instance').value) $('instance').value = s.instance || '';
  if (!s.hasKey) {
    $('sourceText').innerHTML = '<b>Not connected</b> · Enter a Liongard API key to start.';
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
  document.querySelectorAll('#launcher .client-g .lc:not(.soon)').forEach(c => lock(c, !s.ready));
  document.querySelectorAll('#launcher .cc-lc').forEach(c => lock(c, !s.hasKey));
  // No client yet: one picker card instead of a page of locked cards.
  document.querySelectorAll('#launcher .client-g').forEach(g => { g.hidden = !s.ready; });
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
      if (list && !list.length) { const b = el.querySelector('.badge'); if (b) b.hidden = true; }   // nothing feeds it, so no all-clear
      if (!f) return;
      // What feeds the page is on hover, not on the tile face (it was near-identical on most tiles); a tile nothing feeds says so.
      f.textContent = list && !list.length ? 'No tool for this client feeds this page' : '';
      const item = GROUPS.flatMap(g => g.items).find(x => x.id === el.dataset.id);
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
  const set = (v, text, tone) => { const x = document.querySelector(`#launcher .cc-lc[data-cc="${v}"] .badge`); if (x) { x.textContent = text; x.title = text; x.className = `badge b-${tone}`; x.hidden = false; } };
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
  cards.forEach(el => { const b = el.querySelector('.badge'); if (b) b.hidden = true; });
  if (!s.ready || !window.portal.cachedPanel) return;
  // Overview first: it also fills the health ribbon and the freshness pill. The Action plan next: a badge is red only
  // when its page holds an open Critical or High action (calmBadge), otherwise amber.
  const ids = ['actions', 'overview', ...cards.map(el => el.dataset.id).filter(id => id !== 'overview' && id !== 'actions' && !BADGE_SKIP.includes(id))];
  let hot = null;
  for (const id of ids) {
    let m = null; try { m = await window.portal.cachedPanel(id); } catch {}
    if (id === 'actions') hot = hotPages(m);
    if (run !== badgeRun) return;   // the client changed while this ran
    const el = document.querySelector(`#launcher .lc[data-id="${id}"]`), b = el && el.querySelector('.badge');
    if (!m) { chromeForget(id); continue; }
    chromeModel(id, m, { badgeOnly: id !== 'overview' });
    const x = calmBadge(id, pageBadge(m), hot);
    if (b && x && !el.classList.contains('nofeed')) { b.textContent = x.text; b.title = x.text; b.className = `badge b-${x.tone}`; b.hidden = false; }
  }
}
// One chip per capability, with the inspectors behind it on hover.
function capChips(list) {
  const by = {};
  for (const i of list) for (const c of i.caps) (by[c] = by[c] || []).push(i.alias);
  return Object.keys(CAP_LABELS).filter(c => by[c]).map(c => `<span class="chip c-none" title="${esc(by[c].join(', '))}">${esc(CAP_LABELS[c])} · ${by[c].length}</span>`).join('');
}
const CAP_LABELS = { identity: 'Identity & access', email: 'Email & domains', security: 'Endpoint security', management: 'Device management', backup: 'Backup', network: 'Network', monitoring: 'Monitoring', servers: 'Servers', cloud: 'Cloud & SaaS', awareness: 'Training & dark web', ai: 'AI', business: 'PSA & docs', voice: 'Telephony', other: 'Other' };
// First paint once the tool icons are in. Settings › Change or Replace key arrives with #change and opens the connection form.
iconsLoaded.then(refreshSource).then(() => { if (location.hash === '#change' && MODE !== 'first') openChange(); });
