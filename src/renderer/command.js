// All clients (Command Centre): every client on this computer, laid out like the approved mock-up
// (mockups/command-centre-2026-11-26.html) but filled only with what Liongard's dataprints give us, from caches on this
// computer (portfolio:summary never calls Liongard). Each view has its own address: command.html?v=today|queue|client|…
// Not here, because Liongard's data doesn't hold them: revenue and billing, PSA tickets, AI fixes and "who changed it".
// Clicking anything about a client makes that client current, then opens its own page (openClientPage), because page
// links act on the current client. The Risk Queue can also set a status, ticket or owner for any client from here.
// The evidence rule: a zero is green only when every client's data is current and its tools are reporting. Otherwise it
// says how many clients weren't checked.
document.body.dataset.page = 'command';
const QS = new URLSearchParams(location.search);
const VIEW_ID = ['today', 'changes', 'mismatch', 'standard', 'queue', 'client', 'lifecycle', 'reviews', 'wall'].includes(QS.get('v')) ? QS.get('v') : 'today';
const VIEWS_CC = {
  today: { t: 'Today', ic: 'pulse', intro: 'Every client with data on this computer: what matters now, what to fix first, what changed and each client’s areas at a glance.' },
  changes: { t: 'Changes you didn’t make', ic: 'radar', intro: 'Security-relevant changes Liongard found between each system’s daily dataprints, across every client with data. Routine churn, counters and settings that flip back and forth are left out.' },
  mismatch: { t: 'Doesn’t add up', ic: 'layers', intro: 'The same person or device, seen by two or more systems that disagree. Only Liongard sees all of them at once.' },
  standard: { t: 'Our standard', ic: 'check', intro: 'Your baseline, set once and checked for every client from the pages that already measure it. Worst clients first.' },
  queue: { t: 'Risk Queue', ic: 'flag', intro: 'Every open action at every client with data, ranked as in each client’s Action plan. The same fix at several clients is one row.' },
  client: { t: 'Client 360', ic: 'gauge', intro: 'One client on one screen: each area, what to fix first, what changed and what’s coming up.' },
  lifecycle: { t: 'Lifecycle forecast', ic: 'cal', intro: 'Renewals, expiries, warranties and OS support dates for the next 12 months across every client, what has already lapsed, and what there is to quote.' },
  reviews: { t: 'Reviews & maintenance', ic: 'cal', intro: 'Each client’s last and next QBR, contract renewal and this month’s maintenance, from what’s saved on this computer.' },
  wall: { t: 'All clients wallboard', ic: 'tv', intro: 'Today for a service-desk screen. Client names only: no people, devices or domains.' },
};
const PLACE_KEY = `cc-place:${VIEW_ID}`;
let BOARD = null, ENV_LIST = [], SETTINGS_CC = null;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ageLabel = d => d == null ? 'unknown age' : d === 0 ? 'today' : d === 1 ? '1 day old' : `${d} days old`;
const dueWhen = d => d < 0 ? `expired ${-d} day${d === -1 ? '' : 's'} ago` : d === 0 ? 'today' : `in ${d} day${d === 1 ? '' : 's'}`;
const shortWhen = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const days = Math.floor((Date.now() - d) / 864e5); return days < 1 ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
const envOf = id => { const e = ENV_LIST.find(x => +x.ID === +id); const r = BOARD && BOARD.rows.find(x => x.envId === +id); return { ID: +id, Name: (e && e.Name) || (r && r.name) || '' }; };
const go = (envId, page, q, label, cls = 'linkbtn') => `<button type="button" class="${cls} cc-go" data-env="${esc(envId)}" data-page="${esc(page)}"${q ? ` data-q="${esc(q)}"` : ''}>${label}</button>`;
const view = (v, label, extra = '', cls = 'linkbtn') => `<a class="${cls}" href="command.html?v=${v}${extra}">${label}</a>`;
const AREA_T = k => ((BOARD && BOARD.areas.find(a => a.key === k)) || {}).t || k;
const loadedRows = () => BOARD.rows.filter(r => r.status === 'loaded');
const known = () => Math.max(BOARD.counts.total, ENV_LIST.length);
const rowAge = envId => ageLabel((BOARD.rows.find(r => r.envId === envId) || {}).ageDays);
const dayOf = iso => fmtDate(iso) || 'an unknown date';
// How old a set of clients' data is: "5 days old", or "2 to 70 days old" when they differ.
const agesOf = ids => { const d = ids.map(i => (BOARD.rows.find(r => r.envId === i) || {}).ageDays).filter(x => x != null); if (!d.length) return 'unknown age'; const a = Math.min(...d), z = Math.max(...d); return a === z ? ageLabel(a) : `${a ? `${a} to ` : 'up to '}${z} days old`; };
const outOfDate = b => b.counts.stale ? `${b.counts.stale} of ${plural(b.counts.loaded, 'client')} out of date` : '';
// A count on a tile. Zero is green only when every client with data is current; with some out of date it's a plain 0
// that says so; with all of them out of date it's "—".
const zeroRule = (b, tile, okText) => { const c = b.counts; if (tile.v) return { ...tile, s: c.stale ? `${tile.s} · ${c.stale} out of date` : tile.s };
  return !c.stale ? { ...tile, v: 0, s: okText, sev: 'ok' } : c.stale < c.loaded ? { ...tile, v: 0, s: `At the ${plural(c.loaded - c.stale, 'client')} with current data. ${outOfDate(b)}`, sev: 'info' } : { ...tile, v: '—', s: `Not checked: ${outOfDate(b)}`, sev: 'none' }; };
// The same fix at several clients reads without one client's number: "Turn on MFA for admin accounts".
const groupTitle = list => { if (new Set(list.map(x => x.title)).size < 2) return list[0].title; const many = list.find(x => /\b(?!1\b)\d+\b/.test(x.title)) || list[0]; return many.title.replace(/\b\d+ /, ''); };
const qty = x => x.seats ? `${x.seats} seats` : x.unit === 'device' ? plural(x.n, 'device') : String(x.n);
const money = v => fmtMoney(v, (BOARD.opportunities || {}).currency || ((SETTINGS_CC || {}).defaults || {}).currency || '');

// The mock-up's priority box: the Action plan's own score, coloured by band.
const prio = (risk, score) => `<span class="cc-prio p-${esc(riskKey(risk) || 'low')}" title="Priority score from the Action plan (risk, plus scale and quick wins)"><b class="mono">${esc(score)}</b><span class="sr-only"> priority, ${esc(risk)}</span></span>`;
const toneChip = t => t === 'worse' ? '<span class="chip c-crit">Worse</span>' : t === 'better' ? '<span class="chip c-ok">Better</span>' : '<span class="chip c-none">Changed</span>';

// ---------- Today ----------
function greeting() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
function statusBar(b) {
  const c = b.counts, day = loadedRows().filter(r => r.ageDays != null && r.ageDays < 1).length;
  const fl = b.failing.clients.slice(0, 3).map(x => esc(x.name)).join(', ') + (b.failing.clients.length > 3 ? '…' : '');
  return `<div class="cc-status" role="status">
    <span><i class="cc-dot ${c.stale ? 'warn' : 'ok'}" aria-hidden="true"></i>Data on this computer: <b>${c.loaded} of ${known()}</b> clients${day ? ` · ${day} pulled in the last 24 h` : ''}</span>
    ${b.failing.n ? `<span><i class="cc-dot warn" aria-hidden="true"></i><b>${b.failing.n}</b> inspector${b.failing.n === 1 ? '' : 's'} failing (${fl})</span>` : ''}
    ${c.stale ? `<span><i class="cc-dot warn" aria-hidden="true"></i><b>${c.stale} of ${plural(c.loaded, 'client')}</b> out of date (over ${b.staleDays} days old), so nothing there reads as fine</span>` : ''}
    ${c.notLoaded + c.partial ? `<span><b>${c.notLoaded + c.partial}</b> not loaded (never counted as fine)</span>` : ''}
    ${c.loaded ? `<span>Oldest data ${esc(dayOf(c.oldest))}, newest ${esc(dayOf(c.newest))}</span>` : ''}
    <span class="cc-sp"></span>${VIEW_ID === 'today' ? `${view('wall', 'Wallboard', '', 'btn sm ghost no-print')}<button type="button" class="btn sm ghost no-print" id="seenBtn" title="Treat everything on this board as seen, so the next comparison starts from now">Mark all as seen</button>` : ''}</div>`;
}
function todayKpis(b) {
  const c = b.counts, s = b.since;
  const quiet = s.first ? 0 : s.noNewData.length;
  const noInsp = loadedRows().filter(r => r.missing.includes('Inspector health')).length;
  return `<div class="kpis">${kpiStrip([
    zeroRule(b, { k: 'Clients to act on now', v: c.actClients, s: `of ${c.loaded} with data`, sev: 'bad' }, `None of the ${plural(c.loaded, 'client')} with data`),
    s.first ? { k: 'New since your last visit', v: '—', s: 'Shows from your next visit', sev: 'none' }
      : b.newSerious ? { k: 'New since your last visit', v: b.newSerious, s: `Critical or high, new or raised${quiet ? ` · no newer data for ${plural(quiet, 'client')}` : ''}`, sev: 'bad' }
      : quiet ? { k: 'New since your last visit', v: quiet < c.loaded ? 0 : '—', s: `${quiet < c.loaded ? 'Critical or high. ' : 'Not checked: '}no newer data for ${quiet} of ${plural(c.loaded, 'client')}`, sev: quiet < c.loaded ? 'info' : 'none' }
      : { k: 'New since your last visit', v: 0, s: 'Critical or high, new or raised', sev: 'ok' },
    b.queue.critical || !b.queue.high ? zeroRule(b, { k: 'Critical actions open', v: b.queue.critical, s: `High: ${b.queue.high}`, sev: 'bad' }, 'No high ones either') : { k: 'Critical actions open', v: 0, s: `High: ${b.queue.high}${c.stale ? ` · ${c.stale} out of date` : ''}`, sev: 'warn' },
    !b.failing.n && noInsp ? { k: 'Inspectors failing', v: '—', s: `Inspector health couldn’t be read at ${plural(noInsp, 'client')}`, sev: 'none' }
      : zeroRule(b, { k: 'Inspectors failing', v: b.failing.n, s: `At ${plural(b.failing.clients.length, 'client')}: some results missing`, sev: 'warn' }, 'Every inspector is returning data'),
  ])}</div>`;
}
// "What matters now": written by rules from the board (no AI), so every line traces to a dataprint finding.
// Named ccBriefCard, not summaryCard: shared.js already declares a global summaryCard, and the clash stopped this whole
// script loading (All clients stuck on its skeleton; found by the shell test in panels.test.js, 14 Dec 2026).
function ccBriefCard(b) {
  const s = b.since;
  let lead, items;
  if (!s.first && b.newSerious) {
    const list = s.changes.flatMap(ch => [...ch.added.filter(x => ['critical', 'high'].includes(x.risk)), ...ch.raised].map(x => ({ ...x, envId: ch.envId, name: ch.name })));
    list.sort((x, y) => (x.risk === 'critical' ? 0 : 1) - (y.risk === 'critical' ? 0 : 1));
    lead = `Since your last visit (${esc(fmtWhen(s.baselineAt))}), <b>${plural(b.newSerious, 'critical or high item')}</b> appeared or got worse across ${plural(new Set(list.map(x => x.envId)).size, 'client')}.`;
    items = list.slice(0, 3).map(x => ({ envId: x.envId, name: x.name, title: x.title, search: x.search, risk: x.risk }));
  } else {
    lead = s.first ? `The most urgent items across the <b>${plural(b.counts.loaded, 'client')}</b> with data. From your next visit this shows what changed since.`
      : `Nothing new is critical or high since your last visit (${esc(fmtWhen(s.baselineAt))}). Still open, most urgent first:`;
    items = b.queue.groups.slice(0, 3).map(g => ({ envId: g.clients[0].envId, name: g.n > 1 ? `${g.clients[0].name} and ${g.n - 1} more` : g.clients[0].name, title: groupTitle(g.clients), search: g.clients[0].search, risk: g.risk, ids: g.clients.map(c => c.envId) }));
  }
  const li = items.map(x => `<li>${riskChip(x.risk)}<span><b>${esc(x.name)}:</b> ${esc(x.title)}. ${x.ids && x.ids.length > 1 ? view('queue', 'See each client') : go(x.envId, 'actions', x.search, 'Open')} <span class="sub">data ${esc(agesOf(x.ids || [x.envId]))}</span></span></li>`).join('') || `<li>No critical or high actions found${b.counts.stale ? `, but ${esc(outOfDate(b))}, so that isn’t an all-clear` : ''}.</li>`;
  return `<div class="card cc-brief"><h3><span class="chip c-none">Summary</span> What matters now <span class="sub cc-h-note">written from the data, not AI</span></h3><p style="margin:0">${lead}</p><ol class="cc-ol">${li}</ol>
    <div class="cc-row">${view('queue', 'Open the Risk Queue', '', 'btn sm')}</div></div>`;
}
function dueCard(b) {
  const rows = b.due.slice(0, 6).map(d => `<div class="cc-due-row"><span class="cc-due-t">${go(d.envId, 'lifecycle', '', esc(d.name))}<span class="sub" title="${esc(d.item || d.type)}">${esc(d.item && d.item !== d.type ? `${d.item} (${/^OS/.test(d.type) ? d.type : d.type.toLowerCase()})` : d.type)}${d.n > 1 ? ` ×${d.n}` : ''}${d.stale ? ' · old data' : ''}</span></span><span class="chip ${d.days < 0 ? 'c-crit' : d.days <= 14 ? 'c-warn' : 'c-none'}">${esc(dueWhen(d.days))}</span></div>`).join('');
  const late = b.forecast.overdue.filter(x => x.days < -30).length;
  return `<div class="card cc-duecard"><h3>Coming due <span class="sub cc-h-note">30 days either side of today</span></h3>${rows || `<p class="sub" style="margin:0">Nothing expired or due in 30 days in the ${plural(b.counts.loaded, 'client')} with data${b.counts.stale ? ` (${esc(outOfDate(b))})` : ''}.</p>`}
    ${b.due.length > 6 ? `<p class="sub cc-more">and ${b.due.length - 6} more</p>` : ''}${late ? `<p class="sub cc-more"><b>${plural(late, 'item')}</b> lapsed longer ago: quote these first.</p>` : ''}
    <p class="cc-more">${view('lifecycle', 'Open the 12-month forecast →')}</p></div>`;
}
function fixFirstCard(b) {
  const rows = b.queue.groups.slice(0, 5).map((g, i) => {
    const one = g.n === 1 ? g.clients[0] : null;
    const meta = [one ? `<b>${esc(one.name)}</b>` : `<b>${g.n} clients</b>`, esc(AREA_T(g.area)), g.quickWin ? 'Quick win' : '', `Data ${esc(agesOf(g.clients.map(x => x.envId)))}`, g.stale ? 'Out of date: check first' : ''].filter(Boolean).map(x => `<span>${x}</span>`).join('');
    const sub = one ? '' : `<ul class="plain cc-sub" id="ccg${i}" hidden>${g.clients.map(m => `<li>${riskChip(m.risk)} ${go(m.envId, 'actions', m.search, esc(m.name))} <span class="sub">${esc(m.title)} · data ${esc(rowAge(m.envId))}${m.stale ? ' (out of date)' : ''}</span></li>`).join('')}</ul>`;
    const act = one ? go(one.envId, 'actions', one.search, 'Open', 'btn sm') : `<button type="button" class="btn sm ghost cc-exp" aria-expanded="false" aria-controls="ccg${i}" data-key="${esc(g.key)}">Show ${g.n}</button>`;
    return `<li class="cc-ffi">${prio(g.risk, g.score)}<div class="cc-ffi-b"><div class="cc-ffi-t">${esc(groupTitle(g.clients))}</div><div class="cc-meta">${meta}</div>${sub}</div><div class="cc-acts">${act}</div></li>`;
  }).join('');
  return `<div class="card"><h3>Fix first <span class="sub cc-h-note">critical before high, then the Action plan’s score</span></h3>${rows ? `<ol class="cc-ff">${rows}</ol>` : `<p style="margin:0">No critical or high actions found in the ${plural(b.counts.loaded, 'client')} with data${b.counts.stale ? `, but ${esc(outOfDate(b))}` : ''}.</p>`}
    <p class="cc-more">${view('queue', `See all ${b.actions.length} open actions in the Risk Queue →`)}</p></div>`;
}
function feedCard(b, list = b.feed.slice(0, 8), title = 'What changed') {
  const rows = list.map(f => `<div class="cc-fe"><div class="cc-time">${esc(shortWhen(f.at))}</div><div><div class="cc-what">${go(f.envId, 'changes', '', `${esc(f.name)}: ${esc(f.change.replace(/^[^|:]+[|:]\s*/, ''))}`)}</div><div class="cc-meta"><span>${toolName(f.inspector)}</span>${toneChip(f.tone)}${f.stale ? '<span>out-of-date client</span>' : ''}</div></div></div>`).join('');
  return `<div class="card"><h3>${title} <span class="sub cc-h-note">latest real changes, routine churn left out</span></h3>${rows || '<p class="sub" style="margin:0">No real changes in the cached Change pulse data.</p>'}
    <p class="sub cc-more">From each client’s last pull. The values that changed are on that client’s Change pulse page.</p></div>`;
}
// The heatmap uses the same words as the client pages: "1 critical", "Not covered", "Couldn’t read"; dashed when stale.
function cellWord(c) {
  if (c.state === 'act') return c.critical ? `${c.critical} critical` : `${c.high || c.count} high`;
  if (c.state === 'review') return `${c.count} to review`;
  return BOARD.labels[c.state] || BOARD.labels.unknown;
}
const cellCls = c => c.state === 'act' ? (c.critical ? 's-crit' : 's-high') : `s-${c.state}`;
function heatCard(b) {
  const areas = b.areas, nl = b.rows.filter(r => r.status !== 'loaded').length;
  const trend = r => !r.trend ? '<span class="sub">–</span>' : r.trend.worse > r.trend.better ? `<span class="cc-tr down" title="${r.trend.worse} worse since your last visit">▼ ${r.trend.worse}</span>` : r.trend.better ? `<span class="cc-tr up" title="${r.trend.better} better since your last visit">▲ ${r.trend.better}</span>` : '<span class="sub">–</span>';
  const head = `<tr><th scope="col">Client</th><th scope="col">Data from</th><th scope="col" class="c">Trend</th>${areas.map(a => `<th scope="col" class="c">${esc(a.t)}</th>`).join('')}</tr>`;
  const body = b.rows.map(r => {
    const name = `<th scope="row" class="cc-name">${go(r.envId, 'client360', '', esc(r.name))}</th>`;
    if (r.status !== 'loaded') {
      const what = r.status === 'partial' ? b.labels.partial : b.labels.notLoaded;
      return `<tr class="cc-nl paged" hidden>${name}<td class="sub" data-csv="${esc(what)}">—</td><td></td><td colspan="${areas.length}" data-csv="${esc(what)}"><button type="button" class="cc-cell s-notloaded cc-go" data-env="${esc(r.envId)}" data-page="overview" aria-label="${esc(r.name)}: ${esc(what)} on this computer. Open this client to pull its data">${esc(what)} on this computer${r.status === 'partial' ? ': open the client and press Refresh all' : ''}</button></td></tr>`;
    }
    const age = `${dayOf(r.pulledOn)} · ${ageLabel(r.ageDays)}${r.stale ? ' · out of date' : ''}`;
    return `<tr>${name}<td class="sub cc-age${r.stale ? ' is-stale' : ''}" data-csv="${esc(age)}">${esc(age)}</td><td class="c" data-csv="${r.trend ? `worse ${r.trend.worse}, better ${r.trend.better}` : ''}">${trend(r)}</td>` +
      r.cells.map(c => `<td data-csv="${esc(c.label)}${c.stale && c.state !== 'unverified' ? ' (out of date)' : ''}"><button type="button" class="cc-cell ${cellCls(c)}${c.stale ? ' stale' : ''} cc-go" data-env="${esc(r.envId)}" data-page="${esc(c.page)}" tabindex="-1" title="${esc(c.headline || c.label)}" aria-label="${esc(r.name)}, ${esc(c.t)}: ${esc(c.label)}${c.headline ? `. ${esc(c.headline)}` : ''}${c.stale ? `. Data ${esc(ageLabel(r.ageDays))} (out of date)` : ''}">${esc(cellWord(c))}</button></td>`).join('') + '</tr>';
  }).join('');
  const legend = `<div class="legend cc-legend">
    <span><i class="cc-key s-crit" aria-hidden="true"></i>Critical open</span><span><i class="cc-key s-high" aria-hidden="true"></i>High open</span>
    <span><i class="cc-key s-review" aria-hidden="true"></i>To review: medium or low only</span><span><i class="cc-key s-ok" aria-hidden="true"></i>${esc(b.labels.ok)}: data present, nothing open</span>
    <span><i class="cc-key stale" aria-hidden="true"></i>Dashed: out of date, over ${b.staleDays} days old (“${esc(b.labels.ok)}” reads “${esc(b.labels.unverified)}”)</span>
    <span><i class="cc-key s-none" aria-hidden="true"></i>Not covered: no tool of this kind (never a pass)</span><span><i class="cc-key s-unknown" aria-hidden="true"></i>Couldn’t read</span></div>`;
  return `<div class="card cc-heat-card"><h3>Client heatmap <span class="sub cc-h-note">worst first · ${b.counts.loaded} of ${known()} clients have data · click a client for its 360</span></h3>
    <div class="tw cc-tw"><table class="cc-heat" id="ccHeat"><caption class="sr-only">Client heatmap: one row per client, one column per area. Arrow keys move between cells.</caption><thead>${head}</thead><tbody>${body}</tbody></table></div>
    ${nl ? `<p class="cc-nl-bar"><button type="button" class="btn ghost sm" id="ccNl" aria-expanded="false" aria-controls="ccHeat">Show the ${plural(nl, 'client')} with no data on this computer</button></p>` : ''}${legend}
    <p class="sub cc-print-note">Data on this computer from ${esc(fmtDate(b.counts.oldest, true) || '—')} to ${esc(fmtDate(b.counts.newest, true) || '—')} · ${b.counts.loaded} of ${known()} clients · built from caches on this computer, not a live pull.</p></div>`;
}
function today(b) {
  $('panelTitle').textContent = greeting();
  $('panelIntro').textContent = `${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${b.since.first ? 'first visit on this computer' : `since your last visit (${fmtWhen(b.since.baselineAt)})`} · ${plural(known(), 'client')}`;
  return statusBar(b) + insightCards(b) + todayKpis(b) + `<div class="cc-g21">${ccBriefCard(b)}${dueCard(b)}</div><div class="cc-g21">${fixFirstCard(b)}${feedCard(b)}</div>` + heatCard(b);
}

// ---------- Risk Queue ----------
// The same fix at several clients is one row (Today's grouping: same Action plan item), so 60 clients read as a list of
// jobs, not 1,300 lines. Open a row for its clients. Status, ticket number and owner can be set here for one or many.
const QF = [['all', 'All'], ['critical', 'Critical'], ['high', 'High'], ['lower', 'Medium & low'], ['new', 'New since last visit'], ['stale', 'Out-of-date data'], ['shared', 'At several clients']];
const Q_ST = { open: 'Open', progress: 'In progress', ticketed: 'Ticketed', done: 'Done', accepted: 'Risk accepted', na: 'Not applicable' };   // the Action plan's own words
const Q_PAGE = 50;
let qf = QF.some(([k]) => k === QS.get('f')) ? QS.get('f') : 'all', Q_SHOW = Q_PAGE;
const QX = { q: '', client: '', area: '', team: '', status: '' };
const Q_SEL = new Set(), Q_OPEN = new Set();   // selected actions ("<client>|<key>") and open groups
const qKey = a => `${a.envId}|${a.key}`;
const qMatch = (a, f) => f === 'all' || (f === 'critical' && a.risk === 'critical') || (f === 'high' && a.risk === 'high') || (f === 'lower' && (a.risk === 'medium' || a.risk === 'low')) || (f === 'new' && a.isNew) || (f === 'stale' && a.stale) || (f === 'shared' && a.clients > 1);
const qFind = (a, x) => (!x.client || String(a.envId) === x.client) && (!x.area || a.area === x.area) && (!x.team || a.team === x.team) && (!x.status || a.status === x.status)
  && (!x.q || `${a.title} ${a.name} ${AREA_T(a.area)} ${a.team} ${a.assignee} ${a.ticket}`.toLowerCase().includes(x.q));
// The list is already ranked, so each group sits where its worst action does, and its first member is the worst.
function qGroups(list) { const m = new Map(); for (const a of list) (m.get(a.key) || m.set(a.key, []).get(a.key)).push(a); return [...m].map(([key, items]) => ({ key, items, title: groupTitle(items) })); }
const qCanSet = () => typeof window.portal.setActionStatusFor === 'function';
const qPick = b => b.actions.filter(a => qMatch(a, qf) && qFind(a, QX));
const qStatus = items => { const by = new Map(); for (const a of items) by.set(a.status, (by.get(a.status) || 0) + 1); return by.size === 1 ? Q_ST[items[0].status] : [...by].map(([k, n]) => `${n} ${Q_ST[k].toLowerCase()}`).join(', '); };
function queue(b) {
  const opt = (list, cur, any) => `<option value="">${any}</option>${list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === cur ? ' selected' : ''}>${esc(t)}</option>`).join('')}`;
  const uniq = f => [...new Set(b.actions.map(f).filter(Boolean))].sort((x, y) => String(x).localeCompare(String(y)));
  const clients = [...new Map(b.actions.map(a => [a.envId, a.name]))].sort((x, y) => x[1].localeCompare(y[1]) || x[0] - y[0]), teams = uniq(a => a.team);
  const areas = b.areas.filter(a => b.actions.some(x => x.area === a.key)).map(a => [a.key, a.t]);
  const chips = QF.map(([k, l]) => `<button type="button" class="chip-btn cc-qf${k === qf ? ' on' : ''}" data-qf="${k}" aria-pressed="${k === qf}">${l} (<span class="cc-qn">${b.actions.filter(a => qMatch(a, k)).length}</span>)</button>`).join('');
  return `<div class="cc-row cc-chips" role="group" aria-label="Filter the Risk Queue by risk">${chips}</div>
    <div class="cc-row cc-qx no-print" role="group" aria-label="Search and filter the Risk Queue">
      <input type="search" id="qxQ" value="${esc(QX.q)}" placeholder="Search actions, clients, tickets or owners" aria-label="Search the Risk Queue">
      <select data-qx="client" aria-label="Client">${opt(clients, QX.client, 'Any client')}</select><select data-qx="area" aria-label="Area">${opt(areas, QX.area, 'Any area')}</select>
      ${teams.length ? `<select data-qx="team" aria-label="Owner team">${opt(teams.map(t => [t, t]), QX.team, 'Any owner team')}</select>` : ''}<select data-qx="status" aria-label="Status">${opt(['open', 'progress', 'ticketed'].map(k => [k, Q_ST[k]]), QX.status, 'Any open status')}</select>
      <span class="cc-sp"></span><button type="button" class="btn ghost sm" id="ccSp">Export for SharePoint</button></div>
    <div id="ccBulk"></div>
    <div id="ccQList">${queueList(b)}</div>`;
}
function queueList(b) {
  const list = qPick(b), groups = qGroups(list), can = qCanSet(), ids = new Set(list.map(qKey));
  for (const k of [...Q_SEL]) if (!ids.has(k)) Q_SEL.delete(k);   // never change something the filters have hidden
  const rows = groups.map((g, i) => {
    const w = g.items[0], one = g.items.length === 1, open = !one && Q_OPEN.has(g.key), hide = i >= Q_SHOW;
    const teams = [...new Set(g.items.map(a => a.team).filter(Boolean))], who = [...new Set(g.items.map(a => a.assignee).filter(Boolean))], ids2 = g.items.map(a => a.envId);
    const title = one ? go(w.envId, 'actions', w.search, esc(g.title), 'linkbtn cc-qt') : `<button type="button" class="linkbtn cc-qt cc-qopen" data-key="${esc(g.key)}" aria-expanded="${open}">${esc(g.title)}</button>`;
    return `<tr class="cc-qg${hide ? ' paged' : ''}"${hide ? ' hidden' : ''} data-g="${esc(g.key)}">${can ? `<td class="cc-ck" data-csv=""><input type="checkbox" class="cc-qck" data-g="${esc(g.key)}" aria-label="Select ${esc(g.title)}${one ? ` at ${esc(w.name)}` : ` at ${g.items.length} clients`}"></td>` : ''}
      <td data-csv="${esc(w.risk)} ${w.score}">${prio(w.risk, w.score)}</td>
      <td data-csv="${esc(g.title)}">${title}${g.items.some(a => a.isNew) ? ' <span class="chip c-crit">New</span>' : ''}${g.items.some(a => a.quickWin) ? ' <span class="chip c-ok">Quick win</span>' : ''}</td>
      <td data-csv="${esc(g.items.map(a => a.name).join('; '))}">${one ? esc(w.name) : `<button type="button" class="btn sm ghost cc-qopen" data-key="${esc(g.key)}" aria-expanded="${open}">${g.items.length} clients</button>`}</td>
      <td>${esc(AREA_T(w.area))}</td><td>${esc(teams.join(', ')) || '<span class="sub">Not set</span>'}${who.length ? `<div class="sub">${esc(who.join(', '))}</div>` : ''}</td>
      <td class="${g.items.some(a => a.stale) ? 'cc-stale-t' : 'sub'}">${esc(agesOf(ids2))}</td><td>${esc(qStatus(g.items))}${one && w.ticket ? `<div class="sub mono">${esc(w.ticket)}</div>` : ''}</td></tr>${open ? qMembers(g, hide) : ''}`;
  }).join('');
  const left = groups.length - Q_SHOW, nl = b.counts.notLoaded + b.counts.partial, cols = can ? 8 : 7;
  return `<p class="sub cc-kbd">In the table: <kbd class="kbd">J</kbd>/<kbd class="kbd">K</kbd> or the arrow keys move, <kbd class="kbd">Enter</kbd> opens the action, or its list of clients.${can ? ' Tick rows to set their status, ticket number or owner together.' : ''}</p>
    <div class="card"><h3>${plural(groups.length, 'fix', 'fixes')}, ${plural(list.length, 'open action')} <span class="sub cc-h-note">${b.counts.loaded} of ${known()} clients have data${b.counts.stale ? `; ${b.counts.stale} out of date` : ''}${nl ? `; the ${nl} not loaded aren’t included` : ''}</span></h3>
    <div class="tw"><table class="cc-qtable" id="ccQ"><thead><tr>${can ? '<th scope="col" class="cc-ck"><input type="checkbox" id="qAll" aria-label="Select every action shown"></th>' : ''}<th scope="col">Priority</th><th scope="col">Action</th><th scope="col">Client</th><th scope="col">Area</th><th scope="col">Owner</th><th scope="col">Data</th><th scope="col">Status</th></tr></thead><tbody>${rows || `<tr><td colspan="${cols}">Nothing matches these filters.</td></tr>`}</tbody></table></div>
    ${left > 0 ? `<p class="cc-row cc-more">Showing ${Q_SHOW} of ${plural(groups.length, 'fix', 'fixes')}. <button type="button" class="btn sm ghost" id="qMore">Show ${Math.min(Q_PAGE, left)} more</button><button type="button" class="btn sm ghost" id="qEvery">Show all</button></p>` : ''}</div>`;
}
// One group's clients: each with its own count, data age, status, ticket and owner.
function qMembers(g, hide) {
  const can = qCanSet();
  return `<tr class="cc-qsub csv-skip${hide ? ' paged' : ''}"${hide ? ' hidden' : ''}><td colspan="${can ? 8 : 7}"><ul class="plain">${g.items.map(a => `<li>${can ? `<input type="checkbox" class="cc-qck1" data-k="${esc(qKey(a))}" aria-label="Select ${esc(a.title)} at ${esc(a.name)}">` : ''}${riskChip(a.risk)}<b>${esc(a.name)}</b><span class="cc-qs-t">${esc(a.title)}</span><span class="sub${a.stale ? ' cc-stale-t' : ''}">data ${esc(rowAge(a.envId))}</span><span>${esc(Q_ST[a.status] || a.status)}${a.ticket ? ` <span class="mono">${esc(a.ticket)}</span>` : ''}${a.assignee ? ` · ${esc(a.assignee)}` : ''}</span>${go(a.envId, 'actions', a.search, 'Open', 'btn sm ghost')}</li>`).join('')}</ul></td></tr>`;
}
// Ticks and the bar for changing the selected actions. The bar keeps what's typed while rows are ticked.
function paintBulk() {
  const box = $('ccBulk'); if (!box || !BOARD) return;
  const list = qPick(BOARD), by = new Map(qGroups(list).map(g => [g.key, g.items]));
  const mark = (el, items) => { const n = items.filter(a => Q_SEL.has(qKey(a))).length; el.checked = !!n && n === items.length; el.indeterminate = !!n && n < items.length; };
  document.querySelectorAll('.cc-qck').forEach(c => mark(c, by.get(c.dataset.g) || []));
  document.querySelectorAll('.cc-qck1').forEach(c => { c.checked = Q_SEL.has(c.dataset.k); });
  if ($('qAll')) mark($('qAll'), qShown(by));
  if (!Q_SEL.size) { box.innerHTML = ''; return; }
  const sel = list.filter(a => Q_SEL.has(qKey(a))), what = `${plural(sel.length, 'action')} at ${plural(new Set(sel.map(a => a.envId)).size, 'client')} selected`;
  if ($('qbN')) { $('qbN').textContent = what; return; }
  const people = [...new Set([((SETTINGS_CC || {}).me || {}).name, ...BOARD.actions.map(a => a.assignee)].filter(Boolean))];
  box.innerHTML = `<form class="card cc-bulk no-print" id="qBulk" aria-label="Change the selected actions"><b id="qbN" role="status">${esc(what)}</b>
    <label>Status <select id="qbS"><option value="">No change</option>${Object.entries(Q_ST).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
    <label>Ticket number <input type="text" id="qbT" maxlength="40" placeholder="No change"></label>
    <label>Owner <input type="text" id="qbO" maxlength="80" list="qbP" placeholder="No change"><datalist id="qbP">${people.map(p => `<option value="${esc(p)}"></option>`).join('')}</datalist></label>
    <span id="qbAcc" hidden><label>Approved by <input type="text" id="qbA" maxlength="120"></label> <label>Until <input type="date" id="qbU"></label></span>
    <button type="submit" class="btn sm" id="qbGo">Save</button><button type="button" class="btn sm ghost" id="qbX">Clear</button></form>`;
}
const qShown = by => [...by.values()].slice(0, Q_SHOW).flat();   // "select all" never picks rows still behind Show more
// What to save for one action. Blank boxes change nothing: a ticket number on its own makes it Ticketed, and an owner on
// its own keeps the status and ticket it had.
function qChange(a, { status, ticket, owner, approver, until }) {
  const st = status || (ticket ? 'ticketed' : a.status);
  return { envId: a.envId, key: a.key, status: st, count: a.count, title: a.title, ...(st === 'ticketed' ? { ticket: ticket || a.ticket || '' } : {}), ...(owner || a.assignee ? { owner: owner || a.assignee } : {}), ...(st === 'accepted' ? { approver, until } : {}) };
}
async function saveBulk() {
  const want = { status: $('qbS').value, ticket: $('qbT').value.trim(), owner: $('qbO').value.trim(), approver: $('qbA').value.trim(), until: $('qbU').value }, say = t => { $('statusLine').textContent = t; };
  if (!want.status && !want.ticket && !want.owner) { say('Choose a status, or type a ticket number or owner, first.'); return; }
  if (want.ticket && want.status && want.status !== 'ticketed') { say('A ticket number is kept only with the status Ticketed. Pick Ticketed, or clear the number.'); return; }
  if (want.status === 'accepted' && (!want.approver || !want.until)) { say('Accepting a risk needs who approved it and the date it ends.'); return; }
  const list = qPick(BOARD).filter(a => Q_SEL.has(qKey(a))), closes = ['done', 'accepted', 'na'].includes(want.status);
  if (closes && list.length > 1 && !confirm(`Mark ${list.length} actions as “${Q_ST[want.status]}”?\n\nThey leave the Risk Queue. You can change them back in each client’s Action plan, under Show completed.`)) return;
  $('qbGo').disabled = true;
  let ok = 0; const bad = [];
  for (const a of list) {
    try { await window.portal.setActionStatusFor(qChange(a, want)); ok++; Q_SEL.delete(qKey(a)); }
    catch (err) { bad.push(`${a.name}: ${cleanErr(err)}`); }
  }
  await load();
  say(`Saved ${plural(ok, 'action')}.${closes && ok ? ' Closed ones have left the queue.' : ''}${bad.length ? ` ${bad.length} not saved, still selected (${bad[0]}).` : ''}`);
}
function paintQueue() {
  const host = $('ccQList'); if (!host) return;
  host.innerHTML = queueList(BOARD);
  document.querySelectorAll('.cc-qf').forEach(x => { const on = x.dataset.qf === qf; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); x.querySelector('.cc-qn').textContent = BOARD.actions.filter(a => qMatch(a, x.dataset.qf) && qFind(a, QX)).length; });
  addCsvButtons(host, 'all-clients-queue'); wireQueue(); paintBulk();
}
let qTimer = 0;
document.addEventListener('input', e => { if (e.target.id !== 'qxQ') return; clearTimeout(qTimer); qTimer = setTimeout(() => { QX.q = $('qxQ').value.trim().toLowerCase(); Q_SHOW = Q_PAGE; paintQueue(); }, 150); });
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset && t.dataset.qx) { QX[t.dataset.qx] = t.value; Q_SHOW = Q_PAGE; paintQueue(); return; }
  const set = items => { for (const a of items) t.checked ? Q_SEL.add(qKey(a)) : Q_SEL.delete(qKey(a)); paintBulk(); };
  if (t.id === 'qbS') { $('qbAcc').hidden = t.value !== 'accepted'; return; }
  if (t.id === 'qAll') { set(qShown(new Map(qGroups(qPick(BOARD)).map(g => [g.key, g.items])))); return; }
  if (t.classList && t.classList.contains('cc-qck')) { set(qPick(BOARD).filter(a => a.key === t.dataset.g)); return; }
  if (t.classList && t.classList.contains('cc-qck1')) { set(BOARD.actions.filter(a => qKey(a) === t.dataset.k)); }
});
document.addEventListener('submit', e => { if (e.target.id === 'qBulk') { e.preventDefault(); saveBulk(); } });

// ---------- Client 360 ----------
function client360(b) {
  const rows = loadedRows();
  const id = +QS.get('env'), r = rows.find(x => x.envId === id) || rows[0];
  $('panelTitle').textContent = r.name;
  $('crumbPage').textContent = `Client 360 · ${r.name}`;
  const n = s => r.cells.filter(c => c.state === s).length;
  const evid = r.cells.filter(c => !['none', 'unknown'].includes(c.state)).length;
  const pick = `<label class="cc-pick">Client <select id="ccClient">${rows.map(x => `<option value="${x.envId}"${x.envId === r.envId ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`;
  const age = `<p class="cc-agebar${r.stale ? ' is-stale' : ''}" role="status"><i class="cc-dot ${r.stale ? 'warn' : 'ok'}" aria-hidden="true"></i><span>Data from <b>${esc(fmtDate(r.pulledOn, true) || 'an unknown date')}</b>, ${esc(ageLabel(r.ageDays))}${r.stale ? ': <b>out of date</b>, so nothing here reads as fine. Open the client and press Refresh all.' : '.'}</span></p>`;
  const idle = { ok: 'Nothing open', unverified: 'Nothing open, but the data is stale', none: 'No tool of this kind is connected', unknown: 'Couldn’t read this area from Liongard' };
  const tiles = r.cells.map(c => `<button type="button" class="cc-tile cc-go" data-env="${r.envId}" data-page="${esc(c.page)}"><span class="cc-tile-h"><b>${esc(c.t)}</b><span class="cc-cell ${cellCls(c)}${c.stale ? ' stale' : ''}" aria-hidden="true">${esc(cellWord(c))}</span></span><span class="sr-only">${esc(c.label)}. </span><span class="cc-tile-d">${esc(c.headline || idle[c.state] || '')}</span></button>`).join('');
  const fix = b.actions.filter(a => a.envId === r.envId).slice(0, 5).map(a => `<li class="cc-ffi">${prio(a.risk, a.score)}<div class="cc-ffi-b"><div class="cc-ffi-t">${esc(a.title)}</div><div class="cc-meta"><span>${esc(AREA_T(a.area))}</span>${a.quickWin ? '<span>Quick win</span>' : ''}${a.isNew ? '<span>New since your last visit</span>' : ''}</div></div><div class="cc-acts">${go(a.envId, 'actions', a.search, 'Open', 'btn sm')}</div></li>`).join('');
  const ahead = b.forecast.items.filter(x => x.envId === r.envId).slice(0, 8).map(x => `<div class="cc-due-row"><span>${esc(x.item)} <span class="sub">${esc(x.item !== x.type ? `${x.type} · ` : '')}${esc(qty(x))}</span></span><span class="sub">${esc(fmtDate(x.first, true))}</span></div>`).join('');
  const lapsed = b.forecast.overdue.filter(x => x.envId === r.envId), op = b.opportunities.rows.find(x => x.envId === r.envId);
  return `<div class="cc-row">${pick}<span class="cc-sp"></span>${go(r.envId, 'overview', '', 'Overview', 'btn sm ghost')}${go(r.envId, 'actions', '', 'Action plan', 'btn sm ghost')}${go(r.envId, 'compliance', '', 'Compliance and QBR', 'btn sm ghost')}${go(r.envId, 'lifecycle', '', 'Lifecycle', 'btn sm ghost')}</div>${age}
    <div class="cc-g12">
      <div class="card"><h3>At a glance</h3>
        <div class="cc-big"><div><b class="mono${n('act') ? ' cc-t-crit' : ''}">${n('act')}</b><span>Act now</span></div><div><b class="mono${n('review') ? ' cc-t-warn' : ''}">${n('review')}</b><span>Review</span></div><div><b class="mono">${n('none')}</b><span>Not covered</span></div><div><b class="mono">${n('unknown')}</b><span>Couldn’t read</span></div></div>
        <p class="sub" style="margin:12px 0 4px">Evidence for <b>${evid} of ${r.cells.length}</b> areas</p><div class="cc-bar"><i style="width:${Math.round(100 * evid / r.cells.length)}%"></i></div>
        ${r.missing.length ? `<p class="sub" style="margin:12px 0 0">Couldn’t read: ${esc(r.missing.join(', '))}.</p>` : ''}
        ${r.trend ? `<p class="sub" style="margin:6px 0 0">Since your last visit: ${r.trend.worse} worse, ${r.trend.better} better.</p>` : ''}</div>
      <div class="card"><h3>Areas</h3><div class="cc-tiles">${tiles}</div></div></div>
    <div class="cc-g21"><div class="card"><h3>Fix first at ${esc(r.name)}</h3>${fix ? `<ol class="cc-ff">${fix}</ol>` : `<p style="margin:0">No open actions${r.stale ? ' in this data, but it’s out of date' : ''}.</p>`}</div>
      <div class="card"><h3>Coming up <span class="sub cc-h-note">next 12 months</span></h3>${ahead || '<p class="sub" style="margin:0">Nothing dated in the next 12 months.</p>'}${lapsed.length ? `<p class="cc-more"><b>${plural(lapsed.length, 'item')} already lapsed.</b> ${view('lifecycle', 'See what to quote')}</p>` : ''}</div></div>
    ${op ? oppClientCard(op) : ''}
    ${feedCard(b, b.feed.filter(f => f.envId === r.envId).slice(0, 6), `What changed at ${esc(r.name)}`)}`;
}

// ---------- Lifecycle forecast ----------
function lifecycle(b) {
  const f = b.forecast, mx = Math.max(1, ...f.months.map(m => m.n)), W = 720, H = 170, bw = W / 12;
  const mon = k => new Date(`${k}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
  const bars = f.months.map((m, i) => { const h = Math.round(m.n / mx * (H - 24)); return `<rect x="${i * bw + 8}" y="${H - h}" width="${bw - 16}" height="${h}" rx="3" class="cc-barfill"><title>${mon(m.key)}: ${m.n} item${m.n === 1 ? '' : 's'}${Object.keys(m.types).length ? ` (${Object.entries(m.types).map(([t, k]) => `${esc(t)} ${k}`).join(', ')})` : ''}</title></rect><text x="${i * bw + bw / 2}" y="${H - h - 5}" text-anchor="middle" class="cc-svgt">${m.n || ''}</text><text x="${i * bw + bw / 2}" y="${H + 16}" text-anchor="middle" class="cc-svgt">${mon(m.key)}</text>`; }).join('');
  const qt = f.quarters.map(q => ({ k: `${mon(q.from)}–${mon(q.to)}`, v: q.n, s: 'devices and items due or expiring', sev: 'info' }));
  const what = x => `<td><b>${esc(x.item)}</b></td><td>${esc(x.type)}</td><td data-csv="${esc(qty(x))}">${esc(qty(x))}</td>`;
  const old = x => x.stale ? ' <span class="sub">· out-of-date data</span>' : '';
  const late = f.overdue.map(x => `<tr><th scope="row">${go(x.envId, 'lifecycle', '', esc(x.name))}</th>${what(x)}<td>${esc(fmtDate(x.first, true))}${old(x)}</td><td>${esc(agoText(-x.days))}</td></tr>`).join('');
  const rows = f.items.map(x => `<tr><td>${esc(mon(x.month))} ${esc(x.month.slice(0, 4))}</td><th scope="row">${go(x.envId, 'lifecycle', '', esc(x.name))}</th>${what(x)}<td>${esc(fmtDate(x.first, true))}${old(x)}</td></tr>`).join('');
  return `<div class="card cc-late"><h3>Overdue: quote now <span class="sub cc-h-note">${plural(f.overdue.length, 'line')} · most recently lapsed first</span></h3>
      ${late ? `<div class="tw cc-tw"><table class="cc-qtable" id="ccLate"><thead><tr><th scope="col">Client</th><th scope="col">Product</th><th scope="col">Type</th><th scope="col">Quantity</th><th scope="col">Ended</th><th scope="col">How long ago</th></tr></thead><tbody>${late}</tbody></table></div>
      <p class="sub">Some may already be renewed: Liongard shows the last date it read. Nothing older than two years is listed, except operating systems out of support.</p>` : `<p class="sub" style="margin:0">Nothing has lapsed in the ${plural(b.counts.loaded, 'client')} with data${b.counts.stale ? ` (${esc(outOfDate(b))})` : ''}.</p>`}</div>
    <div class="card cc-mt"><h3>Due by month <span class="sub cc-h-note">devices and items across ${plural(b.counts.loaded, 'client')} with data</span></h3>
      <svg class="cc-chart" viewBox="0 0 ${W} ${H + 24}" width="100%" role="img" aria-label="Lifecycle items due per month for the next 12 months">${bars}</svg></div>
    <div class="kpis cc-mt">${kpiStrip(qt)}</div>
    <div class="card cc-mt"><h3>Coming up <span class="sub cc-h-note">next 12 months, soonest first</span></h3><div class="tw cc-tw"><table class="cc-qtable" id="ccAhead"><thead><tr><th scope="col">Month</th><th scope="col">Client</th><th scope="col">Product</th><th scope="col">Type</th><th scope="col">Quantity</th><th scope="col">First date</th></tr></thead><tbody>${rows || '<tr><td colspan="6">Nothing dated in the next 12 months.</td></tr>'}</tbody></table></div>
    <p class="sub">Products, not device names. Each client’s Lifecycle page lists the devices, with its source and an .ics calendar export.</p></div>
    ${oppCard(b)}${warrantyCard(b)}`;
}
// ---------- Opportunities ----------
// Money only where a price is known, and always marked as a sell price; everything else is "to be quoted".
const oppMoney = r => [r.once != null ? `${money(r.once)} one-off` : '', r.month != null ? `${money(r.month)} a month` : ''].filter(Boolean).join(' + ');
const oppN = (v, extra = '') => v == null ? '<span class="sub">Not checked</span>' : `${v}${extra}`;
const oppHw = r => r.hw === 0 && r.noDate ? `<span class="sub">— (${plural(r.noDate, 'device')} with no date)</span>` : oppN(r.hw);
const OPP_NOTE = 'Prices are your sell prices: seats from Settings › Licence prices, equipment and services from the QBR builder’s setup. A warranty and a replacement can be the same device. Spare seats are money the client already pays, so they’re never added to the total. “Missing services” means Liongard sees no tool of that kind: check before you quote.';
function oppCard(b) {
  const O = b.opportunities, T = O.total;
  const rows = O.rows.map(r => `<tr><th scope="row">${go(r.envId, 'client360', '', esc(r.name))}${r.stale ? ' <span class="sub">out of date</span>' : ''}</th><td>${oppN(r.overdue)}</td><td>${oppN(r.soon)}</td><td>${oppHw(r)}</td><td>${oppN(r.os)}</td><td data-csv="${r.spare ?? 'Not checked'}${r.spareMonth != null ? ` (${r.spareMonth} a month)` : ''}">${oppN(r.spare, r.spareMonth != null ? ` <span class="sub">${esc(money(r.spareMonth))} a month</span>` : '')}</td><td>${r.missing}</td>
      <td>${esc(oppMoney(r)) || '<span class="sub">—</span>'}</td><td>${r.toQuote ? plural(r.toQuote, 'line') : '<span class="sub">None</span>'}</td></tr>`).join('');
  const sum = `<tr class="cc-tot"><th scope="row">Every client</th>${['overdue', 'soon', 'hw', 'os'].map(k => `<td>${k === 'hw' ? oppHw(T) : oppN(T[k])}</td>`).join('')}<td>${oppN(T.spare, T.spareMonth != null ? ` <span class="sub">${esc(money(T.spareMonth))} a month</span>` : '')}</td><td>${T.missing ?? 0}</td><td>${esc(oppMoney(T)) || '<span class="sub">—</span>'}</td><td>${plural(T.toQuote || 0, 'line')}</td></tr>`;
  return `<div class="card cc-mt" id="ccOpp"><h3>Opportunities <span class="sub cc-h-note">${oppMoney(T) ? `${esc(oppMoney(T))} at your prices, plus ` : ''}${plural(T.toQuote || 0, 'line')} to be quoted</span></h3>
    <div class="tw cc-tw"><table class="cc-qtable" id="ccOppT"><thead><tr><th scope="col">Client</th><th scope="col">Overdue renewals</th><th scope="col">Due in 90 days</th><th scope="col">Hardware refresh</th><th scope="col">Unsupported OS</th><th scope="col">Spare seats</th><th scope="col">Missing services</th><th scope="col">Value known</th><th scope="col">To be quoted</th></tr></thead><tbody>${rows}${O.rows.length > 1 ? sum : ''}</tbody></table></div>
    <p class="sub">${OPP_NOTE}</p></div>`;
}
function oppClientCard(r) {
  const li = r.lines.map(l => `<div class="cc-due-row"><span>${esc(l.k === 'missing' ? `No ${l.t.toLowerCase()} seen` : l.t)}${l.k === 'missing' ? '' : ` <span class="sub">${l.n}</span>`}</span><span class="sub">${l.once != null ? `${esc(money(l.once))} one-off` : l.month != null ? `${esc(money(l.month))} a month${l.k === 'spare' ? ', already paid' : ''}` : 'To be quoted'}</span></div>`).join('');
  const gaps = [r.overdue == null ? 'renewals' : '', r.hw == null || (r.hw === 0 && r.noDate) ? 'equipment age' : '', r.spare == null ? 'licences' : ''].filter(Boolean);
  return `<div class="card cc-mt"><h3>Opportunities <span class="sub cc-h-note">${oppMoney(r) ? `${esc(oppMoney(r))} at your prices` : 'no prices set for these yet'}${r.toQuote ? ` · ${plural(r.toQuote, 'line')} to be quoted` : ''}</span></h3>${li || '<p class="sub" style="margin:0">Nothing to quote from the data on this computer.</p>'}
    ${gaps.length ? `<p class="sub cc-more">Not checked: ${gaps.join(', ')}.</p>` : ''}<p class="sub cc-more">${OPP_NOTE}</p></div>`;
}

// Warranty extensions: the MSP default for every client, and each client's own setting (0 years overrides the default).
// Saved on this computer; the forecast is rebuilt from the caches straight away.
let WX = null, WX_OPEN = false;
const wxYrs = y => (y ? `${y} year${y > 1 ? 's' : ''}` : 'None');
const wxOpts = (cur, first) => `<option value=""${cur == null ? ' selected' : ''}>${esc(first)}</option>${[0, 1, 2, 3, 4, 5].map(y => `<option value="${y}"${cur === y ? ' selected' : ''}>${wxYrs(y)}</option>`).join('')}`;
function warrantyCard(b) {
  if (!WX) return '';
  const own = b.rows.filter(r => r.status === 'loaded');
  const set = own.filter(r => WX.clients[r.envId] != null).length;
  const dflt = `Default (${WX.msp ? wxYrs(WX.msp) : 'none'})`;
  return `<div class="card cc-mt cc-wx no-print"><h3>Warranty extensions <span class="sub cc-h-note">${set ? `${plural(set, 'client')} with their own setting` : 'set per client or for all'}</span></h3>
    <p class="sub" style="margin-top:0">If you sell extended hardware warranties (often 2 or 3 years), set them here and the forecast and every Lifecycle page use the extended date. The vendor date stays in each item’s note.</p>
    <label class="lc-ext">Extend every client’s hardware warranties by <select id="wxMsp" data-wx="0">${wxOpts(WX.msp == null ? null : WX.msp, 'No default')}</select></label>
    <details class="cc-mt"${WX_OPEN ? ' open' : ''}><summary>Set a client differently (${plural(own.length, 'client')})</summary>
      <div class="tw no-csv"><table class="cc-qtable"><thead><tr><th scope="col">Client</th><th scope="col">Warranty extension</th></tr></thead><tbody>${own.map(r => `<tr><th scope="row">${go(r.envId, 'lifecycle', '', esc(r.name))}</th><td><select data-wx="${r.envId}" aria-label="Warranty extension for ${esc(r.name)}">${wxOpts(WX.clients[r.envId] == null ? null : WX.clients[r.envId], dflt)}</select></td></tr>`).join('')}</tbody></table></div>
      <p class="sub">To extend only some of a client’s devices, open its Lifecycle page.</p></details></div>`;
}
document.addEventListener('change', async e => {
  const sel = e.target.closest('select[data-wx]'); if (!sel) return;
  sel.disabled = true; WX_OPEN = sel.dataset.wx !== '0';
  try { await window.portal.warrantySet(+sel.dataset.wx, sel.value === '' ? null : +sel.value); $('statusLine').textContent = 'Warranty extension saved. Rebuilding the forecast…'; await load(); }
  catch (err) { $('statusLine').textContent = `Couldn’t save: ${cleanErr(err)}`; sel.disabled = false; }
});

// ---------- Changes you didn't make ----------
const SEVK = { crit: 'critical', high: 'high', med: 'medium' };
const sevChip = s => s === 'better' ? '<span class="chip c-ok">Better</span>' : riskChip(SEVK[s] || 'low');
const CF = [['new', 'Since your last visit'], ['all', '30 days of data'], ['better', 'Got better'], ['expected', 'Marked as expected']];
let cf = CF.some(([k]) => k === QS.get('f')) ? QS.get('f') : null;   // null: since your last visit, or the last 30 days when nothing is new
const isRisk = c => c.sev !== 'better';
const cMatch = (c, f) => f === 'better' ? c.sev === 'better' : f === 'expected' ? c.expected : isRisk(c) && !c.expected && (f === 'all' || c.isNew);
let CHG_SEL = null, CHG_SHOW = 200;
// Which clients the change list can vouch for. Zero is green only when every client with data was checked in full; one
// whose data doesn't cover the period, or whose security tools have gone quiet, is named instead.
const covGaps = I => [I.notChecked ? `${plural(I.notChecked, 'client')} not checked` : '', I.part ? `${plural(I.part, 'client')} only partly checked` : ''].filter(Boolean).join(', ');
// Beside a count of what was found: the clients that couldn't be fully checked may hold more, which isn't the same as none.
const covMore = I => { const n = (I.notChecked || 0) + (I.part || 0); return n ? `${plural(n, 'client')} couldn’t be fully checked, so there may be more` : ''; };
const chgTile = (I, tile, okText) => { const gaps = covGaps(I); if (tile.v) return { ...tile, s: gaps ? `${tile.s}. ${covMore(I)}` : tile.s };
  return !gaps ? { ...tile, s: okText, sev: 'ok' } : I.checked + I.part ? { ...tile, v: 0, s: `${I.checked ? `None at the ${plural(I.checked, 'client')} checked in full. ` : ''}${gaps}`, sev: 'info' } : { ...tile, v: '—', s: `Not checked: ${plural(I.notChecked, 'client')} out of date or unread`, sev: 'none' }; };
const covList = I => { const l = I.coverage.filter(c => c.state !== 'checked'); return l.length ? `<details class="cc-gaps"><summary>${esc(covGaps(I))}: see why</summary><ul class="plain">${l.map(c => `<li>${go(c.envId, 'inspectors', '', esc(c.client))} <span class="sub">${c.state === 'none' ? 'Not checked' : 'Partly checked'}: ${esc(c.why || 'no security tool is reporting')}</span></li>`).join('')}</ul></details>` : ''; };
const chgKey = c => `${c.envId}:${c.id}`;
function changesView(b) {
  const I = b.insight, all = I.changes;
  if (!cf) cf = !b.since.first && all.some(c => cMatch(c, 'new')) ? 'new' : 'all';
  if (cf === 'new' && b.since.first) cf = 'all';
  const list = all.filter(c => cMatch(c, cf));
  const chips = CF.map(([k, l]) => `<button type="button" class="chip-btn cc-cf${k === cf ? ' on' : ''}" data-cf="${k}" aria-pressed="${k === cf}"${k === 'new' && b.since.first ? ' disabled title="Shows from your next visit"' : ''}>${l} (${all.filter(c => cMatch(c, k)).length})</button>`).join('');
  const risky = all.filter(c => isRisk(c) && !c.expected);
  const freshN = risky.filter(c => c.isNew).length;
  const kp = [
    chgTile(I, { k: 'Risky changes, 30 days of data', v: risky.length, s: `${risky.filter(c => c.sev === 'crit').length} critical, ${risky.filter(c => c.sev === 'high').length} high`, sev: risky.some(c => c.sev === 'crit') ? 'bad' : 'warn' }, 'None at any client'),
    b.since.first ? { k: 'New since your last visit', v: '—', s: 'Shows from your next visit', sev: 'none' } : chgTile(I, { k: 'New since your last visit', v: freshN, s: `since ${fmtWhen(b.since.baselineAt)}`, sev: 'bad' }, `since ${fmtWhen(b.since.baselineAt)}`),
    { k: 'Clients affected', v: new Set(risky.map(c => c.envId)).size, s: `of ${I.clients} with data`, sev: 'info' },
    { k: 'Clients checked in full', v: `${I.checked} of ${I.clients}`, s: covGaps(I) || 'Current data, every security tool reporting', sev: I.checked === I.clients ? 'ok' : 'warn' },
  ];
  if (!CHG_SEL || !list.some(c => chgKey(c) === CHG_SEL)) CHG_SEL = list[0] ? chgKey(list[0]) : null;
  const rows = list.slice(0, CHG_SHOW).map(c => `<li class="cc-chg${chgKey(c) === CHG_SEL ? ' sel' : ''}${c.expected ? ' done' : ''}" data-ck="${esc(chgKey(c))}">
      <div>${sevChip(c.sev)}</div>
      <div class="cc-chg-b"><button type="button" class="linkbtn cc-chg-t" data-ck="${esc(chgKey(c))}">${esc(c.client)}: ${esc(c.title)}</button>
        <div class="cc-meta"><span>${toolName(c.inspector)}</span><span>${esc(c.metric)}</span><span>${esc(fmtWhen(c.at))}</span>${c.isNew && !b.since.first ? '<span class="chip c-crit">New</span>' : ''}${c.stale ? '<span>out-of-date client</span>' : ''}${c.expected ? '<span class="chip c-none">Marked as expected</span>' : ''}</div>
        <div class="cc-diff">${c.added ? `<span class="cc-now">${plural(c.added, 'item')} added</span>` : ''}${c.removed ? `<span class="cc-was">${plural(c.removed, 'item')} removed</span>` : ''}${c.changed ? `<span class="cc-now">${plural(c.changed, 'setting')} changed</span>` : ''}</div></div>
      <div class="cc-acts">${isRisk(c) ? `<button type="button" class="btn sm ghost cc-ack" data-env="${esc(c.envId)}" data-id="${esc(c.id)}" data-on="${c.expected ? '' : '1'}">${c.expected ? 'Undo' : 'Ours: expected'}</button>` : ''}</div></li>`).join('');
  return `<div class="kpis">${kpiStrip(kp)}</div>
    <div class="cc-row cc-chips" role="group" aria-label="Filter changes">${chips}</div>
    <div class="cc-l2"><div class="card"><h3>${plural(list.length, 'change')} <span class="sub cc-h-note">most urgent first</span></h3>
      ${covList(I)}
      ${rows ? `<ol class="plain cc-chgs">${rows}</ol>` : `<p style="margin:0">${esc(cf === 'better' || cf === 'expected' ? 'Nothing here.' : covGaps(I) ? `Nothing risky found where we could check, but ${covGaps(I)}. That isn’t an all-clear.` : cf === 'new' ? 'Nothing risky changed since your last visit.' : 'Nothing risky changed.')}</p>`}
      ${list.length > CHG_SHOW ? `<p class="cc-row cc-more">Showing ${CHG_SHOW} of ${list.length}. <button type="button" class="btn sm ghost" id="chgAll">Show all</button></p>` : ''}
      <p class="sub cc-src"><b>Where this comes from:</b> Liongard’s change detections, the differences between each inspector’s daily dataprints, kept for 90 days. A change is listed when the Cyber security rules tie it to an attack technique: admin roles, MFA and conditional access, mail forwarding, firewall exposure, endpoint protection, new accounts, domains. Each client shows the 30 days up to the date of its own data.</p></div>
      <aside class="card cc-drawer" id="ccDrawer" aria-live="polite">${CHG_SEL ? '<p class="sub">Loading…</p>' : '<p class="sub" style="margin:0">Pick a change to see what it did.</p>'}</aside></div>`;
}
async function paintDrawer() {
  const box = $('ccDrawer'); if (!box || !CHG_SEL) return;
  const c = BOARD.insight.changes.find(x => chgKey(x) === CHG_SEL); if (!c) return;
  const want = CHG_SEL;
  let d = null; try { d = await window.portal.insightDetail(c.envId, 'change', c.id); } catch {}
  if (want !== CHG_SEL || !$('ccDrawer')) return;
  const lines = d ? [...d.removed.map(x => `<div class="minus">- ${esc(x)}</div>`), ...d.added.map(x => `<div class="plus">+ ${esc(x)}</div>`), ...d.changed.map(x => `<div class="plus">~ ${esc(x.key)}: ${esc(x.from)} → ${esc(x.to)}</div>`)].join('') + (d.more ? `<div class="sub">and ${d.more} more</div>` : '') : '';
  box.innerHTML = `<div class="cc-row" style="margin-bottom:6px">${sevChip(c.sev)}<span class="sub">${esc(c.client)}</span></div>
    <h3 style="margin:0 0 10px">${esc(c.title)}</h3>
    <dl class="cc-dl"><dt>System</dt><dd>${toolName(c.inspector)}${d && d.system ? ` <span class="sub">${esc(d.system)}</span>` : ''}</dd>
      <dt>Change</dt><dd>${esc(d ? d.name : c.metric)}</dd>
      <dt>Found</dt><dd>${esc(fmtWhen(c.at))}<div class="sub">between two daily dataprints</div></dd>
      <dt>What changed</dt><dd>${lines ? `<div class="cc-box">${lines}</div>` : '<span class="sub">The values aren’t on this computer any more. Refresh the client.</span>'}</dd>
      ${d && d.note ? `<dt>Why it matters</dt><dd>${esc(d.note)}</dd>` : ''}
      <dt>Who did it</dt><dd><div class="cc-warnnote">Not in the dataprint. Check ${esc(c.inspector)}’s own audit log, or ask your team, before marking it as expected.</div></dd></dl>
    <div class="cc-row" style="margin-top:12px">${go(c.envId, 'cyber', '', 'Open in Cyber security', 'btn sm')}${go(c.envId, 'changes', '', 'Change pulse', 'btn sm ghost')}</div>`;
}

// ---------- Doesn't add up ----------
let MK = QS.get('k') || null;
const MM_OPEN = new Set();   // at most one client: its names stay on screen only (never in the CSV or PDF)
function mismatchView(b) {
  const M = b.insight.mismatch;
  if (!M.some(m => m.key === MK)) MK = (M.find(m => m.n) || M[0]).key;
  const sevCls = { crit: 'crit', high: 'high', med: 'med' };
  // "None found" is green only when every client with data could be checked.
  const none = x => !x.checked ? '<span class="chip c-none">Not checked</span>' : x.cantCheck ? '<span class="chip c-none">None found</span>' : '<span class="chip c-ok">None found</span>';
  const cards = M.map(m => `<button type="button" class="cc-mm${m.key === MK ? ' on' : ''}" data-k="${m.key}" aria-pressed="${m.key === MK}">
      <span class="cc-row" style="margin:0"><b class="cc-mm-n mono${m.n ? ` cc-t-${sevCls[m.sev]}` : m.checked && !m.cantCheck ? ' cc-t-ok' : ''}">${m.checked ? m.n : '—'}</b><span class="cc-sp"></span>${m.n ? sevChip(m.sev) : none(m)}</span>
      <span class="cc-mm-t">${esc(m.t)}</span><span class="sub">${m.n ? `at ${plural(m.clients.length, 'client')}` : m.checked ? `${plural(m.checked, 'client')} checked` : 'No client could be checked'}${m.cantCheck ? ` · ${m.cantCheck} not checked` : ''}</span></button>`).join('');
  const m = M.find(x => x.key === MK);
  const rows = m.clients.map(c => `<tr class="cc-mmr"><th scope="row"><button type="button" class="linkbtn cc-mm-open" aria-expanded="${MM_OPEN.has(c.envId)}" data-env="${c.envId}">${MM_OPEN.has(c.envId) ? '▾' : '▸'} ${esc(c.client)}</button></th><td class="mono c">${c.n}</td><td class="${c.stale ? 'cc-stale-t' : 'sub'}">${esc(dayOf(c.pulledOn))}${c.stale ? ', out of date' : ''}</td><td class="r">${go(c.envId, m.page, '', 'Open the client’s page', 'btn sm ghost')}</td></tr>
    <tr class="cc-mmd csv-skip screen-only" data-env="${c.envId}"${MM_OPEN.has(c.envId) ? '' : ' hidden'}><td colspan="4"><div class="cc-mmd-b" id="mmd${c.envId}"><p class="sub">Loading…</p></div></td></tr>`).join('');
  return `<div class="cc-mmgrid">${cards}</div>
    <div class="card cc-mt"><h3>${esc(m.t)} <span class="sub cc-h-note">${m.n ? `${m.n} at ${plural(m.clients.length, 'client')} · click a client for the names` : ''}</span></h3>
      <p class="sub" style="margin:-4px 0 10px">${esc(m.why)}</p>
      ${rows ? `<div class="tw"><table class="cc-qtable"><thead><tr><th scope="col">Client</th><th scope="col" class="c">Found</th><th scope="col">Data from</th><th scope="col"><span class="sr-only">Open</span></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p style="margin:0">${m.checked ? `None found at the ${plural(m.checked, 'client')} that could be checked.` : 'Not checked at any client.'}</p>`}
      <div class="legend cc-legend"><span><i class="cc-key cc-v-bad" aria-hidden="true"></i>The problem</span><span><i class="cc-key cc-v-good" aria-hidden="true"></i>As expected</span></div>
      <p class="sub cc-src"><b>Where this comes from:</b> ${esc(m.match)} Each client’s latest Identity and Stack coverage data, compared system by system. ${m.cantCheck ? `${plural(m.cantCheck, 'client')} not checked: the systems to compare aren’t connected there, have stopped reporting, or the client’s data is out of date. Never counted as fine.` : ''}</p></div>`;
}
async function paintMismatch(envId) {
  const box = $(`mmd${envId}`); if (!box) return;
  let rows = null; try { rows = await window.portal.insightDetail(envId, MK, null); } catch (err) { box.innerHTML = `<p class="sub">${esc(cleanErr(err))}</p>`; return; }
  if (!rows || !rows.length) { box.innerHTML = '<p class="sub">Nothing to list: the client’s data may have changed. Reload the board.</p>'; return; }
  box.innerHTML = `<ul class="plain cc-mml">${rows.map(r => `<li><div><b>${esc(r.who)}</b>${r.sub ? ` <span class="sub">${esc(r.sub)}</span>` : ''}</div><div class="cc-vs">${r.cells.map(c => `<span class="cc-vc"><small>${esc(c.k)}</small><span class="cc-v cc-v-${esc(c.s)}">${esc(c.v)}</span></span>`).join('')}</div></li>`).join('')}</ul>`;
}

// ---------- Our standard ----------
let STD_SEL = +QS.get('env') || null, STD_EDIT = false;
const STATE_W = { pass: 'Meets', near: 'Close', fail: 'Misses', none: 'Not checked' };
const spark = t => { if (!t || t.length < 2) return '<span class="sub" title="The trend builds from the first day you open this page">New</span>'; const w = 90, h = 24, mn = Math.min(...t.map(x => x.s)) - 5, mx = Math.max(100, ...t.map(x => x.s));
  const pts = t.map((x, i) => `${(i / (t.length - 1) * w).toFixed(1)},${(h - (x.s - mn) / (mx - mn) * h).toFixed(1)}`).join(' ');
  return `<svg class="cc-spark ${t[t.length - 1].s >= t[0].s ? 'up' : 'down'}" width="${w}" height="${h + 2}" viewBox="0 0 ${w} ${h + 2}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke-width="1.8"/></svg>`; };
const deltaHtml = r => r.delta == null ? '' : `<span class="cc-tr ${r.delta >= 0 ? 'up' : 'down'}" title="since ${esc(fmtDate(r.since, true))}">${r.delta >= 0 ? '▲' : '▼'} ${Math.abs(r.delta)}</span>`;
const scoreCls = s => s == null ? '' : s >= 90 ? 'cc-t-ok' : s >= 70 ? 'cc-t-med' : '';   // a low score is plain: red is kept for critical misses
const stdCls = c => c.state === 'fail' && !c.crit ? 's-miss' : `s-${c.state}`;
function standardView(b) {
  const S = b.insight.standard;
  if (!S.rows.some(r => r.envId === STD_SEL)) STD_SEL = S.rows[0] ? S.rows[0].envId : null;
  const kp = [
    { k: 'Portfolio score', v: S.portfolio == null ? '—' : `${S.portfolio}%`, s: `average of ${plural(S.scored, 'client')} with ${S.minChecked} or more rules checked${S.thin ? ` · ${plural(S.thin, 'client')} with too little data left out` : ''}${S.stale ? ` · ${S.stale} out of date left out` : ''}`, sev: S.portfolio == null ? 'none' : S.portfolio >= 90 && !S.stale ? 'ok' : 'warn' },
    { k: 'Clients meeting it', v: `${S.meet} of ${S.rows.length}`, s: `90% or more, with at least ${S.minChecked} rules checked`, sev: 'info' },
    { k: 'Most-missed rule', v: S.mostMissed ? S.mostMissed.n : 0, s: S.mostMissed ? `${S.mostMissed.t}: missed at ${plural(S.mostMissed.n, 'client')}` : S.cantCheck ? 'None missed where it could be checked' : 'No rule is missed anywhere', sev: S.mostMissed ? (S.mostMissed.crit ? 'bad' : 'warn') : S.cantCheck ? 'info' : 'ok' },
    { k: 'Not checked', v: S.cantCheck, s: 'Client rules with no current data to measure them', sev: S.cantCheck ? 'none' : 'ok' },
  ];
  const head = `<tr><th scope="col">Client<br><span class="cc-th-t">rules checked</span></th>${S.rules.map(r => `<th scope="col" class="c" title="${esc(r.t)}">${esc(r.short)}<br><span class="cc-th-t">${r.pct ? `${r.target}%` : r.target ? `≤ ${r.target}` : 'none'}</span></th>`).join('')}<th scope="col" class="c">Score</th><th scope="col">Trend</th></tr>`;
  const body = S.rows.map(r => `<tr class="${r.envId === STD_SEL ? 'sel' : ''}"><th scope="row" class="cc-name"><span class="cc-std-nm"><button type="button" class="linkbtn cc-std-pick" data-env="${r.envId}">${esc(r.client)}</button>${r.stale ? ` <span class="sub cc-stale-t">out of date: ${esc(dayOf(r.pulledOn))}</span>` : ''}<span class="cc-chk mono${r.thin ? ' thin' : ''}" title="${r.checked} of ${r.of} rules can be checked for this client">${r.checked}/${r.of}</span></span></th>
      ${r.cells.map(c => `<td><span class="cc-sc ${stdCls(c)}" title="${esc(c.why || `${STATE_W[c.state]}: ${c.text}`)}">${esc(c.state === 'pass' ? '✓' : c.state === 'none' ? '–' : c.text)}<span class="sr-only"> ${esc(STATE_W[c.state])}</span></span></td>`).join('')}
      <td class="c mono cc-score ${scoreCls(r.score)}">${r.score != null ? `${r.score}%` : r.thin ? `<span class="sub cc-thin" title="Fewer than ${r.need} rules can be checked, so no score">Too little data</span>` : r.stale && r.last != null ? `<span class="sub cc-thin" title="From data that’s out of date">was ${r.last}%</span>` : '—'}</td><td><span class="cc-row" style="margin:0;flex-wrap:nowrap">${spark(r.trend)}${deltaHtml(r)}</span></td></tr>`).join('');
  const sel = S.rows.find(r => r.envId === STD_SEL);
  const detail = sel ? `<div class="card cc-mt"><h3>${esc(sel.client)} <span class="sub cc-h-note">${sel.thin ? `too little data: ${sel.checked} of ${sel.of} rules can be checked, ${sel.need} needed for a score` : sel.score == null ? (sel.stale ? `out of date: data from ${esc(dayOf(sel.pulledOn))}${sel.last != null ? `, when it scored ${sel.last}%` : ''}` : 'nothing can be checked') : `${sel.score}% · ${sel.checked} of ${sel.of} rules checked`}${sel.delta != null ? ` · ${sel.delta >= 0 ? 'up' : 'down'} ${Math.abs(sel.delta)} pts since ${esc(fmtDate(sel.since, true))}` : ''}</span></h3>
    ${S.rules.map(ru => { const c = sel.cells.find(x => x.id === ru.id) || { state: 'none', text: 'Not checked' };
      const page = { mfa: 'identity', adminmfa: 'identity', leavers: 'identity', edr: 'coverage', backup: 'coverage', patch: 'cyber', encrypt: 'cyber', os: 'coverage', dmarc: 'email', fresh: 'inspectors' }[ru.id];
      return `<div class="cc-rule"><div><b>${esc(ru.t)}</b><div class="sub">From: ${esc(ru.src)} · target ${ru.pct ? `${ru.target}%` : ru.target ? `${ru.target} or fewer` : 'none'}${c.why ? `<br>${esc(c.why)}` : ''}</div></div><span class="cc-sc ${stdCls(c)}">${esc(c.state === 'pass' ? `Meets · ${c.text}` : c.text)}</span><div class="r">${c.state === 'pass' ? '' : go(sel.envId, c.state === 'none' ? 'stack' : page, '', c.state === 'none' ? 'See what’s connected' : 'Open', c.state === 'none' ? 'btn sm ghost' : 'btn sm')}</div></div>`; }).join('')}</div>` : '';
  return `<div class="kpis">${kpiStrip(kp)}</div>
    <div class="cc-row"><button type="button" class="btn sm ghost" id="ccStdEdit" aria-expanded="${STD_EDIT}">${STD_EDIT ? 'Close the editor' : 'Edit our standard'}</button></div>
    <div id="ccStdEditor"${STD_EDIT ? '' : ' hidden'}></div>
    <div class="card"><h3>Every client against our standard <span class="sub cc-h-note">worst first · click a client for its detail</span></h3>
      ${S.rows.length ? `<div class="tw cc-tw"><table class="cc-std" id="ccStd"><thead>${head}</thead><tbody>${body}</tbody></table></div>` : '<p>No client data on this computer.</p>'}
      <div class="legend cc-legend"><span><i class="cc-key s-pass" aria-hidden="true"></i>Meets the rule</span><span><i class="cc-key s-near" aria-hidden="true"></i>Close (within 10 points)</span><span><i class="cc-key s-miss" aria-hidden="true"></i>Misses the rule</span><span><i class="cc-key s-fail" aria-hidden="true"></i>Critical miss</span><span><i class="cc-key s-none" aria-hidden="true"></i>Not checked: nothing connected, or no current data</span></div>
      <p class="sub cc-src"><b>Where this comes from:</b> each rule is read from the client page that already measures it, from the client’s latest dataprints. A score counts only the rules that can be checked, and a client needs at least ${S.minChecked} of them for a score at all (fewer reads “Too little data”), so “Not checked” cells are shown rather than hidden and never lift a score. A client whose data is out of date keeps its misses, but gets no ticks and no score until it’s refreshed. The trend keeps one score per client per day of data on this computer, from the first day you open this page; it doesn’t pull older data from Liongard.</p></div>
    ${detail}`;
}
async function paintStdEditor() {
  const box = $('ccStdEditor'); if (!box) return;
  const rules = await window.portal.standardGet();
  box.innerHTML = `<div class="card cc-mt"><h3>Our standard <span class="sub cc-h-note">applies to every client on this computer</span></h3>
    <form id="ccStdForm">${rules.map(r => `<div class="cc-rule"><label><input type="checkbox" name="on-${r.id}"${r.on ? ' checked' : ''}> <b>${esc(r.t)}</b><div class="sub">From: ${esc(r.src)}</div></label>
      <span>${r.pct ? `<label class="sub">Target <input type="number" min="0" max="100" step="1" name="t-${r.id}" value="${r.target}" class="cc-num">%</label>` : `<span class="sub">Passes at ${r.target ? `${r.target} or fewer` : 'none'}</span>`}</span><span></span></div>`).join('')}
    <div class="cc-row" style="margin-top:12px"><button type="submit" class="btn sm">Save our standard</button><button type="button" class="btn sm ghost" id="ccStdReset">Back to the defaults</button></div></form></div>`;
  const save = async rulesObj => { await window.portal.standardSet(rulesObj); STD_EDIT = false; await load(); $('statusLine').textContent = 'Our standard saved. Every client was scored again.'; };
  $('ccStdForm').addEventListener('submit', e => { e.preventDefault(); const f = new FormData(e.target);
    save(Object.fromEntries(rules.map(r => [r.id, { on: f.get(`on-${r.id}`) === 'on', ...(r.pct && String(f.get(`t-${r.id}`) ?? '').trim() !== '' ? { target: +f.get(`t-${r.id}`) } : r.pct ? { target: r.target } : {}) }]))); });
  $('ccStdReset').addEventListener('click', () => save({}));
}

// The three new features at the top of Today.
function insightCards(b) {
  const I = b.insight, risky = I.changes.filter(c => isRisk(c) && !c.expected), fresh = b.since.first ? risky : risky.filter(c => c.isNew);
  const S = I.standard, mmN = I.mismatch.reduce((s, m) => s + m.n, 0), mmC = new Set(I.mismatch.flatMap(m => m.clients.map(c => c.envId))).size;
  const month = risky.length - fresh.length, tile = chgTile(I, { v: fresh.length, s: '' }, ''), gaps = covGaps(I);
  const chg = fresh.slice(0, 4).map(c => `<li>${sevChip(c.sev)}<span><b>${esc(c.client)}:</b> ${esc(c.title)} <span class="sub">${esc(fmtDate(c.at))}</span></span></li>`).join('');
  const mm = I.mismatch.filter(m => m.n).slice(0, 4).map(m => `<li><b class="mono cc-t-${m.sev}">${m.n}</b><span>${esc(m.t)}</span><span class="cc-sp"></span><span class="sub">${plural(m.clients.length, 'client')}</span></li>`).join('');
  const mmGaps = I.mismatch.filter(m => m.cantCheck).length, mmAny = I.mismatch.some(m => m.checked);
  const st = S.rows.filter(r => r.score != null || r.last != null).slice(0, 3).map(r => `<li><b class="mono ${scoreCls(r.score)}">${r.score != null ? `${r.score}%` : '—'}</b><span>${esc(r.client)}</span><span class="cc-sp"></span>${r.score != null ? deltaHtml(r) : `<span class="sub">out of date, was ${r.last}%</span>`}</li>`).join('');
  return `<div class="cc-g3">
    <div class="card cc-fc"><h3>Changes you didn’t make <span class="sub cc-h-note">${b.since.first ? '30 days of each client’s data' : `since ${esc(fmtWhen(b.since.baselineAt))}`}</span></h3>
      <p class="cc-fc-n"><b class="mono${fresh.length ? ' cc-t-crit' : tile.sev === 'ok' ? ' cc-t-ok' : ''}">${tile.v}</b><span class="sub">risky change${fresh.length === 1 ? '' : 's'} at <b>${new Set(fresh.map(c => c.envId)).size}</b> client${new Set(fresh.map(c => c.envId)).size === 1 ? '' : 's'}</span></p>
      ${gaps ? `<p class="sub cc-fc-gap">${esc(fresh.length ? covMore(I) : gaps)}${b.counts.stale ? ` (${esc(outOfDate(b))})` : ''}</p>` : ''}
      <ul class="plain cc-fc-l">${chg || `<li class="sub">${tile.v === '—' ? 'No client’s data covers this period, so nothing can be said.' : gaps ? 'Nothing risky found where we could check.' : `Nothing risky changed${b.since.first ? '' : ' since then'}.`}${month > 0 ? ` ${plural(month, 'risky change')} earlier in the 30 days of data.` : ''}</li>`}</ul>${view('changes', 'Review changes', '', 'btn sm')}</div>
    <div class="card cc-fc"><h3>Doesn’t add up <span class="sub cc-h-note">systems disagree</span></h3>
      <p class="cc-fc-n"><b class="mono${mmN ? ' cc-t-high' : mmGaps ? '' : ' cc-t-ok'}">${mmAny ? mmN : '—'}</b><span class="sub">mismatch${mmN === 1 ? '' : 'es'} at <b>${mmC}</b> client${mmC === 1 ? '' : 's'}</span></p>
      <ul class="plain cc-fc-l">${mm || `<li class="sub">${!mmAny ? 'No client could be checked.' : mmGaps ? 'None found where we could check.' : 'No mismatches found.'}</li>`}</ul>${view('mismatch', 'See mismatches', '', 'btn sm')}</div>
    <div class="card cc-fc"><h3>Our standard <span class="sub cc-h-note">${plural(S.rules.length, 'rule')}</span></h3>
      <p class="cc-fc-n"><b class="mono ${scoreCls(S.portfolio)}">${S.portfolio == null ? '—' : `${S.portfolio}%`}</b><span class="sub"><b>${S.meet}</b> of ${S.rows.length} clients meet it${S.stale ? ` · ${S.stale} out of date` : ''}${S.thin ? ` · ${S.thin} with too little data` : ''}</span></p>
      <ul class="plain cc-fc-l">${st || '<li class="sub">No client can be scored yet.</li>'}</ul>${view('standard', 'Open the scorecard', '', 'btn sm')}</div></div>`;
}

// ---------- Reviews & maintenance ----------
// What's saved on this computer about looking after each client: QBRs, contract renewals and this month's maintenance.
let REVIEWS = null, RVF = 'all';
const RV_W = { done: 'Done', part: 'Part done', none: 'Not started' }, RV_LATE = { review: 'Review overdue', renewal: 'Renewal date passed', maintenance: 'Last month’s maintenance missed' };
const RVFS = [['all', 'All', () => true], ['overdue', 'Overdue', r => r.overdue.length > 0], ['qbr', 'Review due in 30 days', r => r.nextDays != null && r.nextDays <= 30], ['renew', 'Renewal in 90 days', r => r.renewDays != null && r.renewDays <= 90], ['maint', 'Maintenance not done', r => r.maint !== 'done']];
function reviews(b) {
  const R = REVIEWS;
  if (!R || R.error) return `<div class="card state st-blind"><span class="st-ic" aria-hidden="true">!</span><div><h3>Couldn’t read the reviews</h3><p class="sub">${esc((R && R.error) || 'Press Reload to try again.')}</p></div></div>`;
  const c = R.counts, mon = new Date(`${R.month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }), f = RVFS.find(x => x[0] === RVF) || RVFS[0], list = R.rows.filter(f[2]);
  const inDays = d => d < 0 ? `${plural(-d, 'day')} ago` : d === 0 ? 'today' : `in ${plural(d, 'day')}`;
  const cell = (d, n, extra = '') => d ? `${esc(fmtDate(d, true))}<div class="sub${n < 0 ? ' cc-stale-t' : ''}">${esc(inDays(n))}${extra}</div>` : '<span class="sub">No date set</span>';
  // Both dates can be set here, for any client, without opening it.
  const canSet = typeof window.portal.setReviewDates === 'function', edit = (r, k, d, label) => canSet && !r.unread ? `<label class="cc-rd no-print"><span class="sr-only">${label} for ${esc(r.name)}</span><input type="date" data-rv="${r.envId}" data-k="${k}" value="${esc(d || '')}"></label>` : '';
  const rows = list.map(r => `<tr><th scope="row">${go(r.envId, 'client360', '', esc(r.name))}</th>
    <td>${r.unread ? '<span class="sub">Couldn’t read</span>' : r.last ? `${esc(fmtDate(r.last, true))}<div class="sub">${esc(r.period)}</div>` : '<span class="sub">None finished yet</span>'}</td>
    <td>${r.unread ? '<span class="sub">Couldn’t read</span>' : r.next ? cell(r.next, r.nextDays, r.booked ? '' : ', suggested') : '<span class="sub">No date set</span>'}${edit(r, 'next', r.booked ? r.next : '', 'Next review date')}${r.drafting ? '<div class="sub">Draft started</div>' : ''}</td>
    <td>${r.unread ? '<span class="sub">Couldn’t read</span>' : cell(r.renew, r.renewDays)}${edit(r, 'renew', r.renew, 'Contract renewal date')}</td>
    <td data-csv="${RV_W[r.maint]}${r.of ? ` (${r.done} of ${r.of})` : ''}"><span class="chip ${{ done: 'c-ok', part: 'c-warn', none: 'c-none' }[r.maint]}">${RV_W[r.maint]}</span>${r.of && r.done ? `<div class="sub">${r.done} of ${r.of} checks</div>` : ''}${r.maint === 'none' && r.lastMonth ? `<div class="sub">last done ${esc(new Date(`${r.lastMonth}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }))}</div>` : ''}</td>
    <td>${r.overdue.map(k => `<span class="chip c-warn">${RV_LATE[k]}</span>`).join(' ') || `<span class="sub">${!r.unread && !r.last && !r.next && !r.renew ? 'No date set' : 'Nothing'}</span>`}</td>
    <td class="no-print" data-csv=""><span class="cc-acts">${go(r.envId, 'qbr', '', 'QBR', 'btn sm ghost')}${go(r.envId, 'maintenance', '', 'Maintenance', 'btn sm ghost')}</span></td></tr>`).join('');
  return `<div class="kpis">${kpiStrip([
    { k: 'Clients with something overdue', v: c.overdue, s: `${c.clients} of ${known()} clients with data on this computer`, sev: c.overdue ? 'warn' : 'info' },
    { k: 'No review finished yet', v: c.never, s: `${c.reviewsOverdue} with a review overdue`, sev: 'info' },
    { k: 'Contract renewals in 90 days', v: c.renew90, s: c.noRenew ? `${plural(c.noRenew, 'client')} with no renewal date set` : 'Every client has a renewal date', sev: c.renew90 ? 'warn' : 'info' },
    { k: `Maintenance done, ${mon}`, v: `${c.done} of ${c.clients}`, s: `${c.part} part done, ${c.none} not started`, sev: c.clients && c.done === c.clients ? 'ok' : 'info' },
  ])}</div>
    <div class="cc-row cc-chips" role="group" aria-label="Filter clients">${RVFS.map(([k, l, m]) => `<button type="button" class="chip-btn cc-rf${k === f[0] ? ' on' : ''}" data-rf="${k}" aria-pressed="${k === f[0]}">${l} (${R.rows.filter(m).length})</button>`).join('')}</div>
    <div class="card"><h3>${plural(list.length, 'client')} <span class="sub cc-h-note">${c.clients} of ${known()} with data. Overdue first, then the next review</span></h3><div class="tw"><table class="cc-qtable" id="ccRev"><thead><tr><th scope="col">Client</th><th scope="col">Last QBR</th><th scope="col">Next QBR</th><th scope="col">Contract renewal</th><th scope="col">Maintenance, ${esc(mon)}</th><th scope="col">Overdue</th><th scope="col" class="no-print"><span class="sr-only">Open</span></th></tr></thead><tbody>${rows || '<tr><td colspan="7">No client matches.</td></tr>'}</tbody></table></div>
    <p class="sub cc-src"><b>Where this comes from:</b> reviews, next dates and renewal dates come from each client’s QBR builder; maintenance from the ticks on its Monthly maintenance page. Both are saved on this computer, so work done on another one isn’t here. “Suggested” is three months after the last review, used when no date was agreed.</p></div>`;
}

// ---------- All clients wallboard ----------
// For a shared screen, so client names, areas and counts only: action titles can name a domain or a firewall, so they
// stay out unless the wording is the same fix at several clients. It re-reads the data saved on this computer on a
// timer; it never calls Liongard. Fetch all clients (or anyone's Refresh all) is what brings in newer data.
const WALL_KEY = 'ccWallRefresh', NAMED_FIX = /^(spoof-|net-|lic-|chg)/;
let WALL_T = 0, WALL_NEXT = 0;
const wallMins = () => { const v = +(chLocal.get(WALL_KEY, 5)); return [0, 5, 15, 30].includes(v) ? v : 5; };
function wall(b) {
  const c = b.counts, act = loadedRows().filter(r => r.act), TOP = 9, more = (n, t) => n > 0 ? `<div class="wb-more sub">+${n} more ${t}</div>` : '';
  const zero = zeroRule(b, { k: 'Critical actions open', v: b.queue.critical, s: 'at every client with data', sev: 'bad' }, 'None at any client');
  const clientRow = r => `<li class="wb-${r.critical ? 'bad' : 'warn'}"><div><b>${esc(r.name)}</b><div class="sub">${esc(r.cells.filter(x => x.state === 'act').map(x => x.t).join(', '))}</div></div><span class="cc-w-n">${r.critical ? `<span class="chip r-critical">${r.critical} critical</span>` : ''}${r.high ? `<span class="chip r-high">${r.high} high</span>` : ''}</span></li>`;
  const quiet = b.rows.filter(r => r.status !== 'loaded' || r.stale), shared = b.queue.groups.filter(g => g.n > 1 && !NAMED_FIX.test(g.key));
  const soon = new Map(); for (const d of b.due) if (d.days <= 14) soon.set(d.envId, (soon.get(d.envId) || { name: d.name, n: 0 })) && (soon.get(d.envId).n += d.n);
  const calm = c.stale || c.notLoaded + c.partial ? `<li class="wb-static"><div><b>No urgent actions found</b><div class="sub">${esc(outOfDate(b) || 'Some clients have no data')}, so this isn’t an all-clear.</div></div></li>` : '<li class="wb-clear"><div class="state st-ok"><span class="st-ic" aria-hidden="true">✓</span><div><b>All clear</b><p class="sub">No critical or high actions at any client.</p></div></div></li>';
  const col = (t, body, after = '') => `<section class="wb-col"><div class="wb-h"><h3>${t}</h3></div><ul class="plain wb-list">${body}</ul>${after}</section>`;
  return `<div class="filters no-print wb-bar"><label class="sub" style="margin:0">Re-read saved data every <select id="ccwAuto" aria-label="How often to re-read the saved data">${[[0, 'Off'], [5, '5 minutes'], [15, '15 minutes'], [30, '30 minutes']].map(([v, l]) => `<option value="${v}"${v === wallMins() ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <button type="button" class="btn ghost sm" id="ccwFull">Full screen</button><span class="sub" id="ccwNext"></span></div>
    <div class="wall cc-wall"><div class="kpis wb-kpis">${kpiStrip([
    zeroRule(b, { k: 'Clients to act on now', v: c.actClients, s: `of ${c.loaded} with data`, sev: 'bad' }, `None of ${c.loaded}`), zero,
    { k: 'High actions open', v: b.queue.high, s: c.stale ? outOfDate(b) : 'at every client with data', sev: b.queue.high ? 'warn' : c.stale ? 'none' : 'ok' },
    { k: 'Data out of date', v: c.stale, s: `oldest from ${dayOf(c.oldest)}${c.notLoaded + c.partial ? ` · ${c.notLoaded + c.partial} not loaded` : ''}`, sev: c.stale ? 'warn' : c.notLoaded + c.partial ? 'info' : 'ok' }])}</div>
      <div class="wb-grid">${col('Act now, worst first', act.slice(0, TOP).map(clientRow).join('') || calm, more(act.length - TOP, 'clients'))}
        ${col('Same fix, several clients', shared.slice(0, TOP).map(g => `<li class="wb-${g.risk === 'critical' ? 'bad' : 'warn'}"><div><b>${esc(groupTitle(g.clients).replace(/\b(?!1\b)\d+ /, ''))}</b><div class="sub">${g.n} clients</div></div>${riskChip(g.risk)}</li>`).join('') || '<li class="wb-static"><span class="sub">Nothing shared by two or more clients.</span></li>', more(shared.length - TOP, 'fixes'))}
        ${col('Dates and data', [...soon.values()].slice(0, 5).map(x => `<li class="wb-warn"><div><b>${esc(x.name)}</b><div class="sub">${plural(x.n, 'item')} lapsed or due in 14 days</div></div></li>`).join('') + quiet.slice(0, 5).map(r => `<li class="wb-none"><div><b>${esc(r.name)}</b><div class="sub">${r.status === 'loaded' ? `Data from ${esc(dayOf(r.pulledOn))}, out of date` : esc(b.labels[r.status === 'partial' ? 'partial' : 'notLoaded'])}</div></div></li>`).join('') || '<li class="wb-static"><span class="sub">Nothing due in 14 days, and every client is up to date.</span></li>', more(Math.max(0, soon.size - 5) + Math.max(0, quiet.length - 5), 'clients'))}</div>
      <p class="sub cc-w-foot">Read from this computer at ${esc(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}. Newest client data: ${esc(c.newest ? fmtWhen(c.newest) : 'none')}.</p></div>`;
}
function wallTimer() {
  clearInterval(WALL_T); const m = wallMins(); WALL_NEXT = m ? Date.now() + m * 6e4 : 0;
  if (!m) { if ($('ccwNext')) $('ccwNext').textContent = ''; return; }
  WALL_T = setInterval(() => { const left = Math.round((WALL_NEXT - Date.now()) / 1000); if ($('ccwNext')) $('ccwNext').textContent = left > 0 ? `Next in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Reading…';
    if (left <= 0) { WALL_NEXT = Date.now() + m * 6e4; load(); } }, 1000);
}
function wireWall() {
  document.addEventListener('change', e => { if (e.target.id === 'ccwAuto') { chLocal.set(WALL_KEY, +e.target.value); wallTimer(); } });
  document.addEventListener('click', e => { if (!e.target.closest('#ccwFull')) return;
    const on = document.body.classList.toggle('kiosk'), el = document.documentElement;
    if (on) { if (el.requestFullscreen) el.requestFullscreen().catch(() => {}); } else if (document.fullscreenElement) document.exitFullscreen();
    e.target.textContent = on ? 'Leave full screen' : 'Full screen'; });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) { document.body.classList.remove('kiosk'); if ($('ccwFull')) $('ccwFull').textContent = 'Full screen'; } });
  wallTimer();
}

// ---------- Draw ----------
function emptyHtml() {
  return `<div class="card state st-blind"><span class="st-ic" aria-hidden="true">i</span><div><h3>No client data on this computer yet</h3><p class="sub">This page is built from data already pulled here. Press <b>Fetch all clients</b> to pull every client, or open one client and press <b>Refresh all</b>.</p><p class="sub"><button type="button" class="btn sm" id="ccPick">Open a client</button></p></div></div>`;
}
function draw(b) {
  BOARD = b;
  const body = $('ccBody');
  if (!b.counts.loaded) {
    body.innerHTML = statusBar(b) + emptyHtml();
    if ($('ccPick')) $('ccPick').addEventListener('click', () => openCmd('clients'));
  } else body.innerHTML = { today, changes: changesView, mismatch: mismatchView, standard: standardView, queue, client: client360, lifecycle, reviews, wall }[VIEW_ID](b);
  if (VIEW_ID === 'changes') paintDrawer();
  if (VIEW_ID === 'mismatch') for (const id of MM_OPEN) paintMismatch(id);
  if (VIEW_ID === 'standard' && STD_EDIT) paintStdEditor();
  addCsvButtons(body, `all-clients-${VIEW_ID}`);
  wireGrid($('ccHeat'), 'th button, td button');
  wireQueue(); paintBulk();
  if (window.Guides) Guides.mount(`cc-${VIEW_ID}`);
  if ($('ccSp')) $('ccSp').addEventListener('click', () => ActionExport.open({ client: SETTINGS_CC && SETTINGS_CC.env ? SETTINGS_CC.env.Name : null, all: true, say: t => { $('statusLine').textContent = t; } }));
  document.querySelectorAll('[data-rv]').forEach(i => i.addEventListener('change', async () => {
    if (i.validity && i.validity.badInput) return; const sel = `[data-rv="${i.dataset.rv}"][data-k="${i.dataset.k}"]`;
    try { await window.portal.setReviewDates({ envId: +i.dataset.rv, [i.dataset.k]: i.value }); REVIEWS = await window.portal.reviewsSummary(); draw(BOARD); $('statusLine').textContent = 'Date saved.'; const n = document.querySelector(sel); if (n) n.focus(); }
    catch (err) { $('statusLine').textContent = `Date not saved: ${cleanErr(err)}`; }
  }));
  if ($('ccClient')) $('ccClient').addEventListener('change', e => { location.href = `command.html?v=client&env=${encodeURIComponent(e.target.value)}`; });
  restorePlace();
}
// One Tab stop for a grid of buttons; arrows, Home and End move between them (roving tabindex).
function wireGrid(t, sel) {
  if (!t) return;
  const cells = () => [...t.querySelectorAll('tbody tr:not([hidden])')].map(tr => [...tr.querySelectorAll(sel)]).filter(r => r.length);
  const all = cells().flat(); all.forEach(x => { x.tabIndex = -1; }); if (all[0]) all[0].tabIndex = 0;
  t.addEventListener('keydown', e => {
    const g = cells(), r = g.findIndex(row => row.includes(document.activeElement)); if (r < 0) return;
    const c = g[r].indexOf(document.activeElement); let nr = r, nc = c;
    if (e.key === 'ArrowRight') nc = Math.min(c + 1, g[r].length - 1);
    else if (e.key === 'ArrowLeft') nc = Math.max(c - 1, 0);
    else if (e.key === 'ArrowDown') { nr = Math.min(r + 1, g.length - 1); nc = Math.min(c, g[nr].length - 1); }
    else if (e.key === 'ArrowUp') { nr = Math.max(r - 1, 0); nc = Math.min(c, g[nr].length - 1); }
    else if (e.key === 'Home') nc = 0; else if (e.key === 'End') nc = g[r].length - 1; else return;
    e.preventDefault(); document.activeElement.tabIndex = -1; const to = g[nr][nc]; to.tabIndex = 0; to.focus();
  });
}
// Risk Queue keys work only while the table has focus, so single-key shortcuts never fire anywhere else.
function wireQueue() {
  const t = $('ccQ'); if (!t) return;
  const btns = () => [...t.querySelectorAll('tr:not([hidden]) .cc-qt')];
  btns().forEach((b, i) => { b.tabIndex = i ? -1 : 0; });
  t.addEventListener('keydown', e => {
    const list = btns(), i = list.indexOf(document.activeElement); if (i < 0) return;
    const k = String(e.key).toLowerCase(); let n = i;
    if (k === 'j' || e.key === 'ArrowDown') n = Math.min(i + 1, list.length - 1); else if (k === 'k' || e.key === 'ArrowUp') n = Math.max(i - 1, 0); else return;
    e.preventDefault(); list[i].tabIndex = -1; list[n].tabIndex = 0; list[n].focus(); list[n].closest('tr').scrollIntoView({ block: 'nearest' });
  });
}
function savePlace() { chSess.set(PLACE_KEY, { y: window.scrollY, nl: !!document.querySelector('#ccNl[aria-expanded="true"]'), open: [...document.querySelectorAll('.cc-exp[aria-expanded="true"]')].map(b => b.dataset.key) }); }
function restorePlace() {
  const p = chSess.get(PLACE_KEY, null); if (!p) return;
  if (p.nl && $('ccNl')) toggleNl(true);
  for (const k of p.open || []) { const b = [...document.querySelectorAll('.cc-exp')].find(x => x.dataset.key === k); if (b) toggleGroup(b, true); }
  if (p.y) window.scrollTo(0, p.y);
}
function toggleGroup(btn, on) {
  const open = on != null ? on : btn.getAttribute('aria-expanded') !== 'true';
  btn.setAttribute('aria-expanded', String(open));
  const ul = $(btn.getAttribute('aria-controls')); if (ul) ul.hidden = !open;
  btn.textContent = `${open ? 'Hide' : 'Show'} ${(ul && ul.children.length) || ''}`.trim();
}
function toggleNl(on) {
  const nl = $('ccNl'), rows = document.querySelectorAll('#ccHeat tr.cc-nl');
  const open = on != null ? on : nl.getAttribute('aria-expanded') !== 'true';
  rows.forEach(tr => { tr.hidden = !open; });
  nl.setAttribute('aria-expanded', String(open));
  nl.textContent = open ? `Hide the ${plural(rows.length, 'client')} with no data` : `Show the ${plural(rows.length, 'client')} with no data on this computer`;
}

document.addEventListener('click', e => {
  const exp = e.target.closest('.cc-exp'); if (exp) { toggleGroup(exp); return; }
  if (e.target.closest('#ccNl')) { toggleNl(); return; }
  const cfb = e.target.closest('.cc-cf'); if (cfb) { cf = cfb.dataset.cf; history.replaceState(null, '', `command.html?v=changes&f=${cf}`); draw(BOARD); return; }
  const ack = e.target.closest('.cc-ack'); if (ack) { (async () => { const on = !!ack.dataset.on; try { await window.portal.insightAck(+ack.dataset.env, ack.dataset.id, on); } catch (err) { $('statusLine').textContent = cleanErr(err); return; }
    for (const c of BOARD.insight.changes) if (String(c.envId) === ack.dataset.env && String(c.id) === ack.dataset.id) c.expected = on; draw(BOARD); })(); return; }
  const ct = e.target.closest('.cc-chg'); if (ct && !e.target.closest('.cc-ack')) { CHG_SEL = ct.dataset.ck; document.querySelectorAll('.cc-chg').forEach(x => x.classList.toggle('sel', x === ct)); $('ccDrawer').innerHTML = '<p class="sub">Loading…</p>'; paintDrawer(); return; }
  const mmc = e.target.closest('.cc-mm'); if (mmc) { MK = mmc.dataset.k; MM_OPEN.clear(); history.replaceState(null, '', `command.html?v=mismatch&k=${MK}`); draw(BOARD); return; }
  // One client's names open at a time, so names from two clients are never on screen (or in a PDF) together.
  const mmo = e.target.closest('.cc-mm-open'); if (mmo) { const id = +mmo.dataset.env, open = !MM_OPEN.has(id);
    for (const other of [...MM_OPEN]) if (other !== id) { MM_OPEN.delete(other); const b2 = document.querySelector(`.cc-mm-open[data-env="${other}"]`); if (b2) { b2.setAttribute('aria-expanded', 'false'); b2.textContent = `▸ ${b2.textContent.slice(2)}`; } const t2 = document.querySelector(`.cc-mmd[data-env="${other}"]`); if (t2) { t2.hidden = true; const bx = t2.querySelector('.cc-mmd-b'); if (bx) bx.innerHTML = '<p class="sub">Loading…</p>'; } }
    open ? MM_OPEN.add(id) : MM_OPEN.delete(id);
    mmo.setAttribute('aria-expanded', String(open)); mmo.textContent = `${open ? '▾' : '▸'} ${mmo.textContent.slice(2)}`; const tr = document.querySelector(`.cc-mmd[data-env="${id}"]`); if (tr) tr.hidden = !open; if (open) paintMismatch(id); return; }
  const sp = e.target.closest('.cc-std-pick'); if (sp) { STD_SEL = +sp.dataset.env; history.replaceState(null, '', `command.html?v=standard&env=${STD_SEL}`); draw(BOARD); return; }
  if (e.target.closest('#seenBtn')) { (async () => { await window.portal.portfolioSeen(); await load(); $('statusLine').textContent = 'Marked as seen. Changes now show from this point.'; })(); return; }
  const qo = e.target.closest('.cc-qopen'); if (qo) { const k = qo.dataset.key, cls = qo.classList.contains('cc-qt') ? '.cc-qt' : '.btn'; Q_OPEN.has(k) ? Q_OPEN.delete(k) : Q_OPEN.add(k); paintQueue(); const back = [...document.querySelectorAll(`#ccQ ${cls}.cc-qopen`)].find(x => x.dataset.key === k); if (back) back.focus(); return; }
  if (e.target.closest('#qMore') || e.target.closest('#qEvery')) { Q_SHOW = e.target.closest('#qEvery') ? 1e6 : Q_SHOW + Q_PAGE; paintQueue(); return; }
  if (e.target.closest('#chgAll')) { CHG_SHOW = 1e6; draw(BOARD); return; }
  if (e.target.closest('#qbX')) { Q_SEL.clear(); paintBulk(); return; }
  const rv = e.target.closest('.cc-rf'); if (rv) { RVF = rv.dataset.rf; draw(BOARD); return; }
  if (e.target.closest('#ccStdEdit')) { STD_EDIT = !STD_EDIT; draw(BOARD); return; }
  const f = e.target.closest('.cc-qf'); if (f) { qf = f.dataset.qf; Q_SHOW = Q_PAGE; history.replaceState(null, '', `command.html?v=queue&f=${qf}`); paintQueue(); return; }
  const g = e.target.closest('.cc-go'); if (!g || document.body.classList.contains('present')) return;
  savePlace();
  // Client 360 is a view of this page; everything else is the client's own page.
  if (g.dataset.page === 'client360') { location.href = `command.html?v=client&env=${encodeURIComponent(g.dataset.env)}`; return; }
  if (g.dataset.page === 'qbr') { window.portal.selectEnvironment(envOf(g.dataset.env)).then(() => { location.href = 'qbr.html'; }).catch(err => { $('statusLine').textContent = cleanErr(err); }); return; }   // its own page, not a panel view
  openClientPage(envOf(g.dataset.env), g.dataset.page, g.dataset.q || '');
});
window.addEventListener('pagehide', savePlace);

// The side menu is the app's one menu (shared.js paintNav): here it only gains the Risk Queue's critical count.
function paintCcNav() {
  const a = document.querySelector('#sideNav a[data-cc="queue"]'); if (!a) return;
  const n = BOARD ? BOARD.actions.filter(x => x.risk === 'critical').length : 0;
  let c = a.querySelector('.nv-cnt');
  if (!n) { if (c) c.remove(); return; }
  if (!c) { c = document.createElement('span'); c.className = 'nv-cnt'; c.title = 'Critical actions'; a.append(c); }
  c.textContent = n;
}

// ---------- Fetch all clients ----------
// Refresh all for every client in Liongard's list, one client at a time, in the main process. Progress arrives as
// events, so a page opened mid-run (another All clients view) picks it up; the board is read again when it ends.
const FETCH_PAGE = { identity: 'Identity', coverage: 'Stack coverage', email: 'Email', network: 'Network', inspectors: 'Inspector health', changes: 'Change pulse', licences: 'Licences', lifecycle: 'Lifecycle', ai: 'AI usage', cyber: 'Cyber security', compliance: 'Compliance at a glance', actions: 'Action plan', overview: 'Overview', wallboard: 'Wallboard', lookup: 'Lookup', stack: 'Customer stack', register: 'Function register' };
const mins = ms => { const m = Math.round(ms / 60000); return m < 1 ? 'under a minute' : m < 90 ? `about ${m} minute${m === 1 ? '' : 's'}` : `about ${Math.round(m / 6) / 10} hours`; };
// Buttons and the Stop control. Stop is reset only when a run starts, never by a progress event.
function fetchBusy(on) {
  const hadFocus = document.activeElement === $('fetchAllBtn');
  $('fetchAllBtn').disabled = on; $('reloadBtn').disabled = on;
  $('fetchBar').hidden = !on && !$('fetchBar').classList.contains('done');
  if (on && hadFocus) $('fetchStop').focus();   // the button you pressed is disabled: keep focus in the strip
}
// Stop uses aria-disabled once pressed, not disabled, so keyboard focus stays on it.
function fetchStopReset() { $('fetchBar').classList.remove('done'); $('fetchStop').hidden = false; $('fetchStop').removeAttribute('aria-disabled'); $('fetchStop').textContent = 'Stop after this client'; }
let FETCH_SAID = null;
function fetchProgress(p) {
  if (p.end) return fetchEnded(p);
  if ($('fetchBar').hidden || $('fetchBar').classList.contains('done')) fetchStopReset();
  fetchBusy(true);
  const frac = p.of ? (p.n + (p.pof ? (p.pn || 0) / p.pof : 0)) / p.of : 0;
  $('fetchFill').style.width = `${Math.round(frac * 100)}%`;
  $('fetchTrack').setAttribute('aria-valuenow', String(Math.round(frac * 100)));
  $('fetchWhat').textContent = `Fetching client ${p.n + 1} of ${p.of}: ${p.name || ''}`;
  $('fetchSub').textContent = p.page ? `${FETCH_PAGE[p.page] || p.page} (${p.pn + 1} of ${p.pof})` : 'Starting…';
  // Screen readers hear each client once, not every page of it.
  const key = `${p.n}|${p.of}`; if (p.of && key !== FETCH_SAID) { FETCH_SAID = key; $('fetchSay').textContent = `Fetching client ${p.n + 1} of ${p.of}: ${p.name || ''}`; }
  if (p.stopping) { $('fetchStop').setAttribute('aria-disabled', 'true'); $('fetchStop').textContent = 'Stopping after this client…'; }
}
async function fetchEnded(p) {
  const inStrip = $('fetchBar').contains(document.activeElement);
  $('fetchBar').classList.add('done'); $('fetchStop').hidden = true; $('fetchFill').style.width = '100%'; $('fetchTrack').setAttribute('aria-valuenow', '100');
  fetchBusy(false); $('fetchBar').hidden = false; FETCH_SAID = null;
  if (inStrip) $('fetchAllBtn').focus();   // Stop has gone: put focus back on the button that starts a run
  if (p.error) { $('fetchWhat').textContent = 'Fetch all clients stopped'; $('fetchSub').textContent = cleanErr({ message: p.error }); }
  else {
    const r = p.result;
    const none = !r.of && !r.gaveUp && !r.stopped;
    $('fetchWhat').textContent = r.gaveUp ? `Stopped: ${FETCH_GIVE_UP_N} clients in a row returned nothing` : r.stopped ? `Stopped after ${r.done + r.failed.length} of ${r.of} clients` : none ? 'Nothing to fetch: every client is up to date' : `Fetched ${r.done} of ${r.of} clients`;
    const bits = [none ? '' : `${mins(r.ms)}`, r.calls ? `${r.calls.toLocaleString()} Liongard calls` : ''];
    if (r.skipped) bits.push(`${r.skipped} skipped: fetched in the last ${r.freshHours} hours`);
    if (r.resumed) bits.push(`${r.resumed} already done before the last run stopped`);
    if (r.partial.length) bits.push(`${r.partial.length} with some pages missing: ${r.partial.slice(0, 5).map(x => x.Name).join(', ')}${r.partial.length > 5 ? '…' : ''}`);
    if (r.failed.length) bits.push(`${r.failed.length} couldn’t be pulled: ${r.failed.slice(0, 5).map(x => x.Name).join(', ')}${r.failed.length > 5 ? '…' : ''}${r.gaveUp ? ` (${cleanErr({ message: r.failed[r.failed.length - 1].error })})` : ''}`);
    $('fetchSub').textContent = bits.filter(Boolean).join(' · ');
  }
  $('fetchSay').textContent = `${$('fetchWhat').textContent}. ${$('fetchSub').textContent}`;
  await load();
}
const FETCH_GIVE_UP_N = 3;
// Asks what to fetch first: only the clients that need it (the default), or everything.
async function fetchAllClients() {
  const S = SETTINGS_CC || {}, n = ENV_LIST.length, ask = window.portal.fetchAllPlan, plan = (ask && await ask().catch(() => null)) || {}, hrs = plan.freshHours || 12;
  // From the data on this computer; the run itself checks every page's own date, so "about".
  const need = BOARD ? Math.max(0, known() - loadedRows().filter(r => Date.now() - Date.parse(r.pulledOn) < hrs * 36e5).length) : n;
  const lf = plan.last || S.lastFetchAll, per = lf && lf.clients ? lf.ms / lf.clients : S.lastRefresh && S.lastRefresh.ms, est = k => (per && k ? ` ${mins(per * k).replace(/^./, c => c.toUpperCase())} at the speed of last time.` : '');
  const back = document.activeElement; if ($('ccFa')) $('ccFa').remove();
  const d = document.createElement('dialog'); d.id = 'ccFa'; d.className = 'cc-fa no-print'; d.setAttribute('aria-labelledby', 'ccFaT');
  d.innerHTML = `<h2 id="ccFaT">Fetch all clients</h2><p>Pulls each client from Liongard, one at a time. It only reads. You can keep using the app, and stop it after any client.</p>
    <form method="dialog"><fieldset><legend class="sr-only">What to fetch</legend>
      <label><input type="radio" name="faScope" value="stale" checked> <b>Stale only</b><span class="sub">Clients never pulled, or not in the last ${hrs} hours: about ${need} of ${known()}.${esc(est(need))}</span></label>
      <label><input type="radio" name="faScope" value="all"> <b>Everything</b><span class="sub">All ${known()} clients, however recent.${plan.resume ? ` Carries on from the run that stopped: ${plan.resume.done} already done.` : ''}${esc(est(known() - (plan.resume ? plan.resume.done : 0)))}</span></label></fieldset>
      <div class="cc-row" style="margin:0"><button type="submit" class="btn sm" value="go">Fetch</button><button type="submit" class="btn sm ghost" value="cancel" formnovalidate>Cancel</button></div></form>`;
  document.body.append(d);
  d.addEventListener('close', () => { const go2 = d.returnValue === 'go', everything = d.querySelector('[value=all]').checked; d.remove(); if (go2) startFetch(everything); else if (back && back.focus) back.focus(); });
  d.showModal();
}
async function startFetch(everything) {
  fetchStopReset(); fetchBusy(true);
  $('fetchWhat').textContent = everything ? 'Fetching every client…' : 'Fetching the clients that need it…'; $('fetchSub').textContent = 'Reading the client list from Liongard…'; $('fetchFill').style.width = '0%';
  try { await window.portal.fetchAllClients({ everything }); }
  catch (err) { if (!$('fetchBar').classList.contains('done')) fetchEnded({ error: err.message || String(err) }); }
}

async function load() {
  $('reloadBtn').disabled = true;
  const off = window.portal.onPortfolioProgress(p => { if (p.of > 10) $('statusLine').textContent = `Reading client ${p.n + 1} of ${p.of} from this computer…`; });
  try {
    // The wallboard only looks: leaving it on a screen all day must not count as a visit ("new since your last visit").
    const [b, wx, rv] = await Promise.all([VIEW_ID === 'wall' ? window.portal.portfolioSummary(ENV_LIST, { peek: true }) : window.portal.portfolioSummary(ENV_LIST), VIEW_ID === 'lifecycle' ? window.portal.warrantyGet().catch(() => null) : null,
      VIEW_ID === 'reviews' ? window.portal.reviewsSummary().catch(err => ({ error: cleanErr(err) })) : null]);
    WX = wx; REVIEWS = rv;
    if (rv && rv.rows) for (const r of rv.rows) r.name = (b.rows.find(x => x.envId === r.envId) || r).name;   // the board has the names from Liongard's client list
    draw(b);
    paintCcNav();
    $('statusLine').textContent = `Read ${fmtWhen(new Date().toISOString())} from this computer`;
  } catch (err) {
    $('ccBody').innerHTML = `<div class="card state st-blind"><span class="st-ic" aria-hidden="true">!</span><div><h3>Couldn’t build this page</h3><p class="sub">${esc(cleanErr(err))}</p><p class="sub"><button type="button" class="btn ghost sm" id="ccRetry">Try again</button></p></div></div>`;
    $('ccRetry').addEventListener('click', load);
    $('statusLine').textContent = '';
  } finally { off(); $('reloadBtn').disabled = !$('fetchAllBtn') ? false : $('fetchAllBtn').disabled; }
}

(async () => {
  const s = SETTINGS_CC = await paintHeader();
  if (!s.hasKey) { location.href = 'index.html'; return; }
  const v = VIEWS_CC[VIEW_ID];
  $('portalTitle').textContent = s.env ? s.env.Name : 'All clients';
  document.title = `Portal · ${v.t}`;
  $('crumbPage').textContent = v.t; $('panelTitle').textContent = v.t; $('panelIntro').textContent = v.intro;
  paintNav(VIEW_ID === 'wall' ? 'cc:today' : `cc:${VIEW_ID}`, s.ready);   // the wallboard is a view of Today
  paintCcNav();
  // The client list the switcher already holds; if this session hasn't got it yet, one call to Liongard for the list.
  const have = chSess.get('lg-envs', null);
  if (have && have.instance === s.instance) ENV_LIST = have.list || [];
  else {
    try { ENV_LIST = (await window.portal.environments()).map(e => ({ ID: e.ID, Name: e.Name })); chromeEnvs(s.instance, ENV_LIST); }
    catch (err) { ENV_LIST = []; $('statusLine').textContent = `Couldn’t read the client list from Liongard (${cleanErr(err)}), so only clients with data on this computer are shown.`; }
  }
  $('reloadBtn').addEventListener('click', load);
  $('fetchAllBtn').addEventListener('click', fetchAllClients);
  $('fetchStop').addEventListener('click', async () => { if ($('fetchStop').getAttribute('aria-disabled') === 'true') return; $('fetchStop').setAttribute('aria-disabled', 'true'); $('fetchStop').textContent = 'Stopping after this client…'; $('fetchSay').textContent = 'Stopping after this client.'; await window.portal.stopFetchAll(); });
  window.portal.onFetchAllProgress(fetchProgress);
  // One client's data arrived while this page was open: show it (Fetch all clients reads the board again itself).
  if (window.Pull) Pull.on(async x => { if (x.end && !x.stopped && !(await window.portal.fetchAllStatus().catch(() => null))) load(); });
  // Opened while a fetch is running (from another All clients view): show where it's got to.
  const running = await window.portal.fetchAllStatus().catch(() => null);
  if (running) fetchProgress({ n: 0, of: 0, name: '', ...running });
  $('pdfBoard').addEventListener('click', () => { $('ccExport').open = false; exportPdf('full', v.t, 'All clients'); });
  document.addEventListener('click', e => { const d = $('ccExport'); if (d.open && !d.contains(e.target)) d.open = false; });
  document.addEventListener('keydown', e => { const d = $('ccExport'); if (e.key === 'Escape' && d.open) { d.open = false; d.querySelector('summary').focus(); } });
  if (VIEW_ID === 'wall') wireWall();
  $('footer').textContent = 'Built from Liongard data already on this computer. Opening these pages makes no Liongard calls; Fetch all clients pulls every client fresh (read-only). Revenue and billing, PSA tickets and AI fixes need data from outside Liongard’s dataprints, so they aren’t here.';
  await iconsLoaded;
  load();
})();
