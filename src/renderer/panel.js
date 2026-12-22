// Generic panel page: panel.html?id=<panel>. Loads views/<panel>.js, which registers window.VIEWS[id].
const PANEL_ID = new URLSearchParams(location.search).get('id') || '';
window.VIEWS = window.VIEWS || {};
document.body.dataset.page = PANEL_ID;

// the intro shows its first sentence; the rest opens behind "How this is worked out".
const introParts = t => { const m = /^(.+?[.!?])\s+(?=[A-Z‘“(])/.exec(String(t || '')); return m ? [m[1], String(t).slice(m[0].length)] : [String(t || ''), '']; };

function loadView(id) {
  return new Promise((resolve, reject) => {
    if (!/^[a-z-]+$/.test(id)) return reject(new Error('Unknown panel.'));
    const s = document.createElement('script');
    s.src = `views/${id}.js`; s.onload = () => resolve(window.VIEWS[id]); s.onerror = () => reject(new Error(`No view for "${id}".`));
    document.body.appendChild(s);
  });
}

let VIEW, SETTINGS, CURRENT = null;   // CURRENT: the page model last drawn (for exports that build their own file)
const PAGE_LABEL = Object.fromEntries(GROUPS.flatMap(g => g.items).map(x => [x.id, x.t]));   // one name per page: the menu, the title and every message use the same words
async function refreshAll() {
  $('refreshBtn').disabled = true;
  const off = window.portal.onRefreshProgress(p => { $('statusLine').textContent = `Pulling from Liongard: ${PAGE_LABEL[p.id] || p.id} (${p.n + 1} of ${p.of})…`; });
  try {
    const r = await window.portal.refreshAll();
    off();
    await load(false);
    if (r.failed.length) $('statusLine').textContent = `${r.failed.length} page${r.failed.length > 1 ? 's' : ''} couldn’t refresh: ${r.failed.map(f => PAGE_LABEL[f.id] || f.id).join(', ')}`;
  } catch (err) { off(); $('statusLine').textContent = `Refresh failed: ${cleanErr(err)}`; }
  finally { $('refreshBtn').disabled = false; }
}
async function load(refresh) {
  $('refreshBtn').disabled = true;
  if (refresh) $('statusLine').textContent = 'Pulling from Liongard…';
  // Nothing on this computer yet: after a moment, say what's happening instead of showing grey blocks.
  const slow = !CURRENT && window.Pull && SETTINGS.env ? setTimeout(() => $('panelBody').replaceChildren(Pull.card({ envId: SETTINGS.env.ID, client: SETTINGS.env.Name, page: PANEL_ID })), 250) : null;
  try {
    const m = await window.portal.panel(PANEL_ID, { refresh });
    clearTimeout(slow);
    $('exportMenu').hidden = false;
    CURRENT = m;
    const ctx = { instance: m.instance || SETTINGS.instance, envId: (m.environment && m.environment.ID) || m.envId };
    // Lists Liongard returned only in part are flagged, so a page never looks complete when it isn't.
    const cut = (m.truncated || []).length ? `<div class="card flag warn trunc"><p style="margin:0"><b>Partial data:</b> Liongard returned only part of ${esc(m.truncated.join(', '))}. Counts on this page may be low.</p></div>` : '';
    // Saved work (statuses, marks, remediation) that was damaged and set aside: say so on every page until it's dealt with.
    const warn = (m.warnings || []).length ? `<div class="card flag warn msp"><p style="margin:0"><b>Saved data:</b> ${esc(m.warnings.join(' '))}</p></div>` : '';
    // The data age shows in the client chip (top bar) and, with its timestamp, once in the status band's "About this
    // data" (a warning line when it's old): no separate banner, no "Data pulled…" status text.
    document.body.dataset.pulled = m.pulledOn || ''; $('panelAsAt').textContent = dataAsAt(m.pulledOn);
    $('panelBody').innerHTML = warn + cut + VIEW.render(m, ctx) + moreSection(m.more, ctx);
    // The status band leads the page, above any warning cards.
    const band = $('panelBody').querySelector(':scope > [data-band]'); if (band && band !== $('panelBody').firstElementChild) $('panelBody').prepend(band);
    // Once the page is drawn, a fault in one extra (charts, filters, drill-downs) shouldn't blank the whole page.
    const safe = (what, fn) => { try { fn(); } catch (err) { console.error(what, err); } };
    if (VIEW.after) safe('after', () => VIEW.after(m, ctx));
    safe('kpis', () => wireKpis(VIEW, m, ctx));
    safe('help', () => { const at = document.querySelector('#panelBody [data-band]'); if (at && !at.querySelector('.help-t')) (at.querySelector('.sb-head') || at).insertAdjacentHTML('afterend', Help.terms(Help.PAGES[PANEL_ID])); });   // the words this page uses in a particular way, under its main status
    safe('guide', () => Guides.mount(PANEL_ID));
    safe('hide', () => wireHide($('panelBody'), ctx));
    safe('chrome', () => chromeModel(PANEL_ID, m));   // freshness pill, this page's menu dot, Overview ribbon and deltas
    safe('csv', () => addCsvButtons($('panelBody'), `${m.environment.Name}-${VIEW.title}`));
    safe('cols', () => { addColumnMenus($('panelBody')); alignNumCols($('panelBody')); watchTables($('panelBody')); });   // table standard
    // ?q= from a link on another page: pre-fill the page's search box.
    const q = new URLSearchParams(location.search).get('q');
    const box = q && !VIEW.handlesQuery && document.querySelector('#panelBody .search input');
    if (box) { showSectionOf(box); box.value = q; box.dispatchEvent(new Event('input')); }
    safe('how', () => { $('howBuilt').textContent = VIEW.how(m, ctx); });
    // Long pages: an "On this page" bar and sections that fold (not the wallboard, which fits one screen).
    if (!['wallboard', 'register'].includes(PANEL_ID)) safe('sections', () => sectionize($('panelBody'), PANEL_ID));
    safe('present', () => { presentPaint(m).catch(err => console.error('present', err)); });   // presenting: client wording, and people's names hidden
    if (/^(Pulling from Liongard|Data pulled)/.test($('statusLine').textContent)) $('statusLine').textContent = '';
    $('footer').textContent = `Built from the Liongard API for ${m.environment.Name}.`;
    $('footer').title = `Environment ID ${m.environment.ID}`;
  } catch (err) {
    clearTimeout(slow);
    // A failed refresh keeps the last good page on screen (a wallboard on a desk TV must not go blank after one blip).
    if (refresh && CURRENT) {
      $('statusLine').textContent = `Last refresh failed at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} (${cleanErr(err)}). Showing data pulled ${fmtWhen(CURRENT.pulledOn)}.`;
      if (VIEW.retry) VIEW.retry();
      return;
    }
    $('exportMenu').hidden = true;   // nothing to export from an error card
    $('panelBody').innerHTML = `<div class="card state st-blind"><span class="st-ic" aria-hidden="true">!</span><div><h3>Couldn’t load this page</h3><p class="sub">${esc(cleanErr(err))}</p><p class="sub"><button type="button" class="btn ghost sm" id="retryBtn">Retry</button> <a href="index.html">Back to the portal page</a></p></div></div>`;
    if ($('retryBtn')) $('retryBtn').addEventListener('click', () => load(false));
    $('statusLine').textContent = '';
  } finally { $('refreshBtn').disabled = false; }
}

(async () => {
  SETTINGS = await paintHeader();
  if (!SETTINGS.ready) { location.href = 'index.html'; return; }   // no key or environment yet
  // The top bar shows just the client; the page's own title is in the header card below it.
  $('portalTitle').textContent = SETTINGS.env.Name; $('portalTitle').title = `${SETTINGS.env.Name} · Environment ID ${SETTINGS.env.ID}`;
  document.body.classList.add(`page-${PANEL_ID}`);   // lets a page adjust the shared layout (the wallboard drops the big header)
  paintNav(PANEL_ID);
  try { VIEW = await loadView(PANEL_ID); } catch (e) { $('panelBody').innerHTML = `<div class="card state st-blind"><span class="st-ic" aria-hidden="true">!</span><div><h3>${esc(e.message)}</h3><p class="sub"><a href="index.html">Back to the portal page</a></p></div></div>`; return; }
  if (PAGE_LABEL[PANEL_ID]) VIEW.title = PAGE_LABEL[PANEL_ID];
  // Which pages suit a client: said here, in the menu and in Present's own page list.
  if (PANEL_ID !== 'wallboard') { const ok = Shell.clientPage(PANEL_ID), a = $('panelAud'); a.textContent = ok ? 'OK to show a client' : 'For your team'; a.title = ok ? 'Present hides your team’s items and people’s names' : 'Present doesn’t show this page'; a.hidden = false; }
  // breadcrumb (client › group › page), a 24px title and a one-line intro.
  $('crumbHome').textContent = SETTINGS.env.Name; $('crumbHome').title = 'Portal home for this client';
  // Opened from All clients: put it first in the breadcrumb (All clients › client › page) as a real button.
  if (new URLSearchParams(location.search).get('from') === 'cc') {
    $('crumbHome').insertAdjacentHTML('beforebegin', '<button type="button" class="linkbtn crumb-link" id="crumbCc">All clients</button><span aria-hidden="true">›</span>');
    $('crumbCc').addEventListener('click', () => { location.href = 'command.html'; });
  }
  const grp = GROUPS.find(g => g.items.some(x => x.id === PANEL_ID));
  $('crumbGroup').textContent = grp ? (grp.g === 'About this app' ? 'Settings' : grp.g) : '';
  $('crumbPage').textContent = VIEW.title;
  $('panelTitle').textContent = VIEW.title;
  const [lead, more] = introParts(VIEW.intro);
  $('panelIntro').textContent = lead;
  if (/\bLiongard\b|inspector/i.test(lead)) $('panelIntro').classList.add('msp');   // about how the page is made: not for a client
  if (more) {
    $('panelIntroMore').textContent = more;
    $('panelIntro').insertAdjacentHTML('beforeend', ' <button type="button" class="linkbtn" id="introMoreBtn" aria-expanded="false" aria-controls="panelIntroMore">How this is worked out</button>');
    $('introMoreBtn').addEventListener('click', e => { const open = $('panelIntroMore').hidden; $('panelIntroMore').hidden = !open; e.target.setAttribute('aria-expanded', String(open)); });
  }
  document.title = document.title.replace(/·.*$/, `· ${VIEW.title}`);
  // Refresh pulls every page for this client in one pass (one timestamp, so pages agree). The wallboard's own
  // auto-refresh only refreshes the wallboard.
  if (PANEL_ID === 'wallboard') $('refreshBtn').addEventListener('click', () => load(true));
  else {
    $('refreshLabel').textContent = 'Refresh all';
    $('refreshBtn').title = 'Pull every page for this client from Liongard in one go, so they all show the same moment';
    $('refreshBtn').addEventListener('click', refreshAll);
  }
  $('exportBtn').addEventListener('click', exportPage);
  // Diagnostics: the API calls behind the page, kept out of the way until someone asks for them.
  $('howBuiltBtn').addEventListener('click', () => {
    const box = $('howBuiltBox'), show = box.hidden;
    box.hidden = !show; box.open = show;
    $('howBuiltBtn').textContent = show ? 'Hide how this page is built' : 'Show how this page is built';
    $('howBuiltBtn').setAttribute('aria-expanded', String(show));
    if (show) box.scrollIntoView({ behavior: SMOOTH(), block: 'nearest' });
  });
  // Page-specific reports (for example the user access review) join the Export menu.
  for (const x of VIEW.exports || []) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = x.label;
    b.addEventListener('click', () => { b.closest('details').removeAttribute('open'); if (x.run) { if (CURRENT) x.run(CURRENT); } else exportPdf(x.mode, x.title || VIEW.title, x.kicker); });
    $('pdfFull').after(b);
  }
  document.addEventListener('click', e => { const d = document.querySelector('details.menu[open]'); if (d && !d.contains(e.target)) d.removeAttribute('open'); });
  $('pdfExec').addEventListener('click', () => exportPdf('exec', VIEW.title));
  $('pdfFull').addEventListener('click', () => exportPdf('full', VIEW.title));
  document.querySelectorAll('.menu-list button').forEach(b => b.addEventListener('click', () => b.closest('details').removeAttribute('open')));
  const tzPaint = () => $('tzSeg').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === tzPref())));
  tzPaint();
  $('tzSeg').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (!b || b.dataset.v === tzPref()) return; try { localStorage.setItem('tz', b.dataset.v); } catch {} tzPaint(); load(false); });
  iconsLoaded.then(() => load(false));   // draw once the tool icons are in
})();
