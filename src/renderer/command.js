// All clients (Command Centre): every client on this computer, laid out like the approved mock-up
// but filled only with what Liongard's dataprints give us, from caches on this
// computer (portfolio:summary never calls Liongard). Four views, each its own address: command.html?v=today|queue|client|lifecycle.
// Not here, because Liongard's data doesn't hold them: revenue and billing, PSA tickets, AI fixes and "who changed it".
// Clicking anything about a client makes that client current, then opens its own page (openClientPage), because page
// links and status buttons act on the current client. No status changes here: fixes open in that client's Action plan.
document.body.dataset.page = 'command';
const QS = new URLSearchParams(location.search);
const VIEW_ID = ['today', 'changes', 'mismatch', 'standard', 'queue', 'client', 'lifecycle'].includes(QS.get('v')) ? QS.get('v') : 'today';
const VIEWS_CC = {
  today: { t: 'Today', ic: 'pulse', intro: 'Every client with data on this computer: what matters now, what to fix first, what changed and each client’s areas at a glance.' },
  changes: { t: 'Changes you didn’t make', ic: 'radar', intro: 'Security-relevant changes Liongard found between each system’s daily dataprints, across every client with data. Routine churn, counters and settings that flip back and forth are left out.' },
  mismatch: { t: 'Doesn’t add up', ic: 'layers', intro: 'The same person or device, seen by two or more systems that disagree. Only Liongard sees all of them at once.' },
  standard: { t: 'Our standard', ic: 'check', intro: 'Your baseline, set once and checked for every client from the pages that already measure it. Worst clients first.' },
  queue: { t: 'Risk Queue', ic: 'flag', intro: 'Every open action at every client with data, ranked the same way as each client’s Action plan. Click one to open it in that client’s Action plan.' },
  client: { t: 'Client 360', ic: 'gauge', intro: 'One client on one screen: each area, what to fix first, what changed and what’s coming up.' },
  lifecycle: { t: 'Lifecycle forecast', ic: 'cal', intro: 'Renewals, expiries, warranties and OS support dates for the next 12 months across every client, counted from today. Counts only: prices aren’t in Liongard’s data.' },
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
    ${c.stale ? `<span><b>${c.stale}</b> with data over ${b.staleDays} days old, so their OK areas read Unverified</span> ${view('queue', 'Review stale clients', '&f=stale')}` : ''}
    ${c.notLoaded + c.partial ? `<span><b>${c.notLoaded + c.partial}</b> not loaded (never counted as fine)</span>` : ''}</div>`;
}
function todayKpis(b) {
  const c = b.counts, s = b.since;
  return `<div class="kpis">${kpiStrip([
    { k: 'Clients to act on now', v: c.actClients, s: c.actClients ? `of ${c.loaded} with data` : `None of the ${c.loaded} clients with data`, sev: c.actClients ? 'bad' : 'ok' },
    { k: 'New since your last visit', v: s.first ? '—' : b.newSerious, s: s.first ? 'Shows from your next visit' : 'Critical or high, new or raised', sev: s.first ? 'none' : b.newSerious ? 'bad' : 'ok' },
    { k: 'Critical actions open', v: b.queue.critical, s: `High: ${b.queue.high}`, sev: b.queue.critical ? 'bad' : b.queue.high ? 'warn' : 'ok' },
    { k: 'Inspectors failing', v: b.failing.n, s: b.failing.n ? `At ${plural(b.failing.clients.length, 'client')}: results there may be missing` : 'Every inspector is returning data', sev: b.failing.n ? 'warn' : 'ok' },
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
    items = b.queue.groups.slice(0, 3).map(g => ({ envId: g.clients[0].envId, name: g.n > 1 ? `${g.clients[0].name} and ${g.n - 1} more` : g.clients[0].name, title: g.title, search: g.clients[0].search, risk: g.risk }));
  }
  const li = items.map(x => `<li>${riskChip(x.risk)}<span><b>${esc(x.name)}:</b> ${esc(x.title)}. ${go(x.envId, 'actions', x.search, 'Open')}</span></li>`).join('') || '<li>No critical or high actions open.</li>';
  return `<div class="card cc-brief"><h3><span class="chip c-none">Summary</span> What matters now <span class="sub cc-h-note">written from the data, not AI</span></h3><p style="margin:0">${lead}</p><ol class="cc-ol">${li}</ol>
    <div class="cc-row">${view('queue', 'Open the Risk Queue', '', 'btn sm')}</div></div>`;
}
function dueCard(b) {
  const rows = b.due.slice(0, 6).map(d => `<div class="cc-due-row">${go(d.envId, 'lifecycle', '', `${esc(d.name)} · ${esc(d.type)}${d.n > 1 ? ` ×${d.n}` : ''}`)}<span class="chip ${d.days < 0 ? 'c-crit' : d.days <= 14 ? 'c-warn' : 'c-none'}">${esc(dueWhen(d.days))}</span></div>`).join('');
  return `<div class="card cc-duecard"><h3>Coming due <span class="sub cc-h-note">next 30 days</span></h3>${rows || `<p class="sub" style="margin:0">Nothing expired or due in 30 days in the ${plural(b.counts.loaded, 'client')} with data.</p>`}
    <p class="cc-more">${view('lifecycle', 'Open the 12-month forecast →')}</p></div>`;
}
function fixFirstCard(b) {
  const rows = b.queue.groups.slice(0, 5).map((g, i) => {
    const one = g.n === 1 ? g.clients[0] : null;
    const meta = [one ? `<b>${esc(one.name)}</b>` : `<b>${g.n} clients</b>`, esc(AREA_T(g.area)), g.quickWin ? 'Quick win' : '', one ? esc(rowAge(one.envId)) : '', g.stale ? 'Stale data: check first' : ''].filter(Boolean).map(x => `<span>${x}</span>`).join('');
    const sub = one ? '' : `<ul class="plain cc-sub" id="ccg${i}" hidden>${g.clients.map(m => `<li>${riskChip(m.risk)} ${go(m.envId, 'actions', m.search, esc(m.name))} <span class="sub">${esc(m.title)}${m.stale ? ' · stale data' : ''}</span></li>`).join('')}</ul>`;
    const act = one ? go(one.envId, 'actions', one.search, 'Open', 'btn sm') : `<button type="button" class="btn sm ghost cc-exp" aria-expanded="false" aria-controls="ccg${i}" data-key="${esc(g.key)}">Show ${g.n}</button>`;
    return `<li class="cc-ffi">${prio(g.risk, g.score)}<div class="cc-ffi-b"><div class="cc-ffi-t">${esc(g.title)}</div><div class="cc-meta">${meta}</div>${sub}</div><div class="cc-acts">${act}</div></li>`;
  }).join('');
  return `<div class="card"><h3>Fix first <span class="sub cc-h-note">critical before high, then the Action plan’s score</span></h3>${rows ? `<ol class="cc-ff">${rows}</ol>` : `<p style="margin:0">No critical or high actions open in the ${plural(b.counts.loaded, 'client')} with data.</p>`}
    <p class="cc-more">${view('queue', `See all ${b.actions.length} open actions in the Risk Queue →`)}</p></div>`;
}
function feedCard(b, list = b.feed.slice(0, 8), title = 'What changed') {
  const rows = list.map(f => `<div class="cc-fe"><div class="cc-time">${esc(shortWhen(f.at))}</div><div><div class="cc-what">${go(f.envId, 'changes', '', `${esc(f.name)}: ${esc(f.change.replace(/^[^|:]+[|:]\s*/, ''))}`)}</div><div class="cc-meta"><span>${toolName(f.inspector)}</span>${toneChip(f.tone)}${f.stale ? '<span>stale data</span>' : ''}</div></div></div>`).join('');
  return `<div class="card"><h3>${title} <span class="sub cc-h-note">latest real changes, routine churn left out</span></h3>${rows || '<p class="sub" style="margin:0">No real changes in the cached Change pulse data.</p>'}
    <p class="sub cc-more">From each client’s last pull. The values that changed are on that client’s Change pulse page.</p></div>`;
}
// The mock-up's heatmap: short words in each cell (CRIT, HIGH, MED, OK, NOT COVERED, CAN’T READ), dashed when stale.
function cellWord(c) {
  if (c.state === 'act') return c.critical ? `CRIT ${c.critical}` : `HIGH ${c.high || c.count}`;
  if (c.state === 'review') return `MED ${c.count}`;
  return { ok: 'OK', unverified: 'UNVERIFIED', none: 'NOT COVERED', unknown: 'CAN’T READ' }[c.state] || 'CAN’T READ';
}
const cellCls = c => c.state === 'act' ? (c.critical ? 's-crit' : 's-high') : `s-${c.state}`;
function heatCard(b) {
  const areas = b.areas, nl = b.rows.filter(r => r.status !== 'loaded').length;
  const trend = r => !r.trend ? '<span class="sub">–</span>' : r.trend.worse > r.trend.better ? `<span class="cc-tr down" title="${r.trend.worse} worse since your last visit">▼ ${r.trend.worse}</span>` : r.trend.better ? `<span class="cc-tr up" title="${r.trend.better} better since your last visit">▲ ${r.trend.better}</span>` : '<span class="sub">–</span>';
  const head = `<tr><th scope="col">Client</th><th scope="col">Data</th><th scope="col" class="c">Trend</th>${areas.map(a => `<th scope="col" class="c">${esc(a.t)}</th>`).join('')}</tr>`;
  const body = b.rows.map(r => {
    const name = `<th scope="row" class="cc-name">${go(r.envId, 'client360', '', esc(r.name))}</th>`;
    if (r.status !== 'loaded') {
      const what = r.status === 'partial' ? b.labels.partial : b.labels.notLoaded;
      return `<tr class="cc-nl paged" hidden>${name}<td class="sub" data-csv="${esc(what)}">—</td><td></td><td colspan="${areas.length}" data-csv="${esc(what)}"><button type="button" class="cc-cell s-notloaded cc-go" data-env="${esc(r.envId)}" data-page="overview" aria-label="${esc(r.name)}: ${esc(what)} on this computer. Open this client to pull its data">${esc(what)} on this computer${r.status === 'partial' ? ': open the client and press Refresh all' : ''}</button></td></tr>`;
    }
    const age = `${r.stale ? 'Stale · ' : ''}${ageLabel(r.ageDays)}`;
    return `<tr>${name}<td class="sub cc-age${r.stale ? ' is-stale' : ''}" data-csv="${esc(age)}">${esc(age)}</td><td class="c" data-csv="${r.trend ? `worse ${r.trend.worse}, better ${r.trend.better}` : ''}">${trend(r)}</td>` +
      r.cells.map(c => `<td data-csv="${esc(c.label)}${c.stale && c.state !== 'unverified' ? ' (stale)' : ''}"><button type="button" class="cc-cell ${cellCls(c)}${c.stale ? ' stale' : ''} cc-go" data-env="${esc(r.envId)}" data-page="${esc(c.page)}" tabindex="-1" title="${esc(c.headline || c.label)}" aria-label="${esc(r.name)}, ${esc(c.t)}: ${esc(c.label)}${c.headline ? `. ${esc(c.headline)}` : ''}${c.stale ? `. Data ${esc(ageLabel(r.ageDays))} (stale)` : ''}">${esc(cellWord(c))}</button></td>`).join('') + '</tr>';
  }).join('');
  const legend = `<div class="legend cc-legend">
    <span><i class="cc-key s-crit" aria-hidden="true"></i>CRIT: open critical</span><span><i class="cc-key s-high" aria-hidden="true"></i>HIGH: open high</span>
    <span><i class="cc-key s-review" aria-hidden="true"></i>MED: medium or low only</span><span><i class="cc-key s-ok" aria-hidden="true"></i>OK: data present, nothing open</span>
    <span><i class="cc-key stale" aria-hidden="true"></i>Dashed: data over ${b.staleDays} days old (OK reads Unverified)</span>
    <span><i class="cc-key s-none" aria-hidden="true"></i>Not covered: no tool of this kind (never a pass)</span><span><i class="cc-key s-unknown" aria-hidden="true"></i>Can’t read</span></div>`;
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
const QF = [['all', 'All'], ['critical', 'Critical'], ['high', 'High'], ['lower', 'Medium & low'], ['new', 'New since last visit'], ['stale', 'Stale data'], ['shared', 'At several clients']];
let qf = QF.some(([k]) => k === QS.get('f')) ? QS.get('f') : 'all';
const qMatch = (a, f) => f === 'all' || (f === 'critical' && a.risk === 'critical') || (f === 'high' && a.risk === 'high') || (f === 'lower' && (a.risk === 'medium' || a.risk === 'low')) || (f === 'new' && a.isNew) || (f === 'stale' && a.stale) || (f === 'shared' && a.clients > 1);
function queue(b) {
  const list = b.actions.filter(a => qMatch(a, qf));
  const chips = QF.map(([k, l]) => `<button type="button" class="chip-btn cc-qf${k === qf ? ' on' : ''}" data-qf="${k}" aria-pressed="${k === qf}">${l} (${b.actions.filter(a => qMatch(a, k)).length})</button>`).join('');
  const rows = list.slice(0, 500).map(a => `<tr><td data-csv="${esc(a.risk)} ${a.score}">${prio(a.risk, a.score)}</td><td>${go(a.envId, 'actions', a.search, esc(a.title), 'linkbtn cc-qt')}${a.isNew ? ' <span class="chip c-crit">New</span>' : ''}${a.quickWin ? ' <span class="chip c-ok">Quick win</span>' : ''}</td><td>${esc(a.name)}${a.clients > 1 ? ` <span class="sub">+${a.clients - 1} more</span>` : ''}</td><td>${esc(AREA_T(a.area))}</td><td class="${a.stale ? 'cc-stale-t' : 'sub'}">${esc(rowAge(a.envId))}</td><td>${esc({ open: 'Open', progress: 'In progress', ticketed: 'Ticketed' }[a.status] || a.status)}</td></tr>`).join('');
  return `<div class="cc-row cc-chips" role="group" aria-label="Filter the Risk Queue">${chips}<button type="button" class="btn ghost sm" id="ccSp">Export for SharePoint</button></div>
    <p class="sub cc-kbd">In the table: <kbd class="kbd">J</kbd>/<kbd class="kbd">K</kbd> or the arrow keys move, <kbd class="kbd">Enter</kbd> opens it in that client’s Action plan, where its status is set.</p>
    <div class="card"><h3>${plural(list.length, 'open action')} <span class="sub cc-h-note">${b.counts.loaded} of ${known()} clients have data${b.counts.notLoaded + b.counts.partial ? `; the ${b.counts.notLoaded + b.counts.partial} not loaded aren’t included` : ''}</span></h3>
    <div class="tw"><table class="cc-qtable" id="ccQ"><thead><tr><th scope="col">Priority</th><th scope="col">Action</th><th scope="col">Client</th><th scope="col">Area</th><th scope="col">Data</th><th scope="col">Status</th></tr></thead><tbody>${rows || '<tr><td colspan="6">Nothing matches this filter.</td></tr>'}</tbody></table></div>
    ${list.length > 500 ? `<p class="sub">Showing 500 of ${list.length}. Narrow the filter to see the rest.</p>` : ''}</div>`;
}

// ---------- Client 360 ----------
function client360(b) {
  const rows = loadedRows();
  const id = +QS.get('env'), r = rows.find(x => x.envId === id) || rows[0];
  $('panelTitle').textContent = r.name;
  $('crumbPage').textContent = `Client 360 · ${r.name}`;
  const n = s => r.cells.filter(c => c.state === s).length;
  const evid = r.cells.filter(c => !['none', 'unknown'].includes(c.state)).length;
  const pick = `<label class="cc-pick">Client <select id="ccClient">${rows.map(x => `<option value="${x.envId}"${x.envId === r.envId ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`;
  const idle = { ok: 'Nothing open', unverified: 'Nothing open, but the data is stale', none: 'No tool of this kind is connected', unknown: 'Couldn’t read this area from Liongard' };
  const tiles = r.cells.map(c => `<button type="button" class="cc-tile cc-go" data-env="${r.envId}" data-page="${esc(c.page)}"><span class="cc-tile-h"><b>${esc(c.t)}</b><span class="cc-cell ${cellCls(c)}${c.stale ? ' stale' : ''}" aria-hidden="true">${esc(cellWord(c))}</span></span><span class="sr-only">${esc(c.label)}. </span><span class="cc-tile-d">${esc(c.headline || idle[c.state] || '')}</span></button>`).join('');
  const fix = b.actions.filter(a => a.envId === r.envId).slice(0, 5).map(a => `<li class="cc-ffi">${prio(a.risk, a.score)}<div class="cc-ffi-b"><div class="cc-ffi-t">${esc(a.title)}</div><div class="cc-meta"><span>${esc(AREA_T(a.area))}</span>${a.quickWin ? '<span>Quick win</span>' : ''}${a.isNew ? '<span>New since your last visit</span>' : ''}</div></div><div class="cc-acts">${go(a.envId, 'actions', a.search, 'Open', 'btn sm')}</div></li>`).join('');
  const ahead = b.forecast.items.filter(x => x.envId === r.envId).slice(0, 8).map(x => `<div class="cc-due-row"><span>${esc(x.type)}${x.n > 1 ? ` ×${x.n}` : ''}</span><span class="sub">${esc(fmtDate(x.first, true))}</span></div>`).join('');
  return `<div class="cc-row">${pick}<span class="cc-sp"></span>${go(r.envId, 'overview', '', 'Overview', 'btn sm ghost')}${go(r.envId, 'actions', '', 'Action plan', 'btn sm ghost')}${go(r.envId, 'compliance', '', 'Compliance and QBR', 'btn sm ghost')}${go(r.envId, 'lifecycle', '', 'Lifecycle', 'btn sm ghost')}</div>
    <div class="cc-g12">
      <div class="card"><h3>At a glance</h3>
        <div class="cc-big"><div><b class="mono cc-t-crit">${n('act')}</b><span>Act now</span></div><div><b class="mono cc-t-warn">${n('review')}</b><span>Review</span></div><div><b class="mono">${n('none')}</b><span>Not covered</span></div><div><b class="mono">${n('unknown')}</b><span>Can’t read</span></div></div>
        <p class="sub" style="margin:12px 0 4px">Evidence for <b>${evid} of ${r.cells.length}</b> areas</p><div class="cc-bar"><i style="width:${Math.round(100 * evid / r.cells.length)}%"></i></div>
        <p class="sub" style="margin:12px 0 0">Data ${esc(ageLabel(r.ageDays))}${r.stale ? ': <b class="cc-stale-t">stale</b>, so OK areas read Unverified. Open the client and press Refresh all.' : '.'}${r.missing.length ? ` Couldn’t read: ${esc(r.missing.join(', '))}.` : ''}</p>
        ${r.trend ? `<p class="sub" style="margin:6px 0 0">Since your last visit: ${r.trend.worse} worse, ${r.trend.better} better.</p>` : ''}</div>
      <div class="card"><h3>Areas</h3><div class="cc-tiles">${tiles}</div></div></div>
    <div class="cc-g21"><div class="card"><h3>Fix first at ${esc(r.name)}</h3>${fix ? `<ol class="cc-ff">${fix}</ol>` : '<p style="margin:0">No open actions.</p>'}</div>
      <div class="card"><h3>Coming up <span class="sub cc-h-note">next 12 months</span></h3>${ahead || '<p class="sub" style="margin:0">Nothing dated in the next 12 months.</p>'}</div></div>
    ${feedCard(b, b.feed.filter(f => f.envId === r.envId).slice(0, 6), `What changed at ${esc(r.name)}`)}`;
}

// ---------- Lifecycle forecast ----------
function lifecycle(b) {
  const f = b.forecast, mx = Math.max(1, ...f.months.map(m => m.n)), W = 720, H = 170, bw = W / 12;
  const mon = k => new Date(`${k}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
  const bars = f.months.map((m, i) => { const h = Math.round(m.n / mx * (H - 24)); return `<rect x="${i * bw + 8}" y="${H - h}" width="${bw - 16}" height="${h}" rx="3" class="cc-barfill"><title>${mon(m.key)}: ${m.n} item${m.n === 1 ? '' : 's'}${Object.keys(m.types).length ? ` (${Object.entries(m.types).map(([t, k]) => `${t} ${k}`).join(', ')})` : ''}</title></rect><text x="${i * bw + bw / 2}" y="${H - h - 5}" text-anchor="middle" class="cc-svgt">${m.n || ''}</text><text x="${i * bw + bw / 2}" y="${H + 16}" text-anchor="middle" class="cc-svgt">${mon(m.key)}</text>`; }).join('');
  const qt = f.quarters.map(q => ({ k: `${mon(q.from)}–${mon(q.to)}`, v: q.n, s: 'items due or expiring', sev: q.n ? 'info' : 'ok' }));
  const rows = f.items.slice(0, 400).map(x => `<tr><td>${esc(mon(x.month))} ${esc(x.month.slice(0, 4))}</td><th scope="row">${go(x.envId, 'lifecycle', '', esc(x.name))}</th><td>${esc(x.type)}</td><td class="c mono">${x.n}</td><td>${esc(fmtDate(x.first, true))}${x.stale ? ' <span class="sub">· stale data</span>' : ''}</td></tr>`).join('');
  return `<div class="card"><h3>Items due by month <span class="sub cc-h-note">across ${plural(b.counts.loaded, 'client')} with data</span></h3>
      <svg class="cc-chart" viewBox="0 0 ${W} ${H + 24}" width="100%" role="img" aria-label="Lifecycle items due per month for the next 12 months">${bars}</svg></div>
    <div class="kpis cc-mt">${kpiStrip(qt)}</div>
    <div class="card cc-mt"><h3>Upcoming items</h3><div class="tw"><table class="cc-qtable"><thead><tr><th scope="col">Month</th><th scope="col">Client</th><th scope="col">What</th><th scope="col" class="c">Items</th><th scope="col">First date</th></tr></thead><tbody>${rows || '<tr><td colspan="5">Nothing dated in the next 12 months.</td></tr>'}</tbody></table></div>
    <p class="sub">Each client’s Lifecycle page lists every item, with its source and an .ics calendar export.</p></div>
    ${warrantyCard(b)}`;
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
const CF = [['new', 'Since your last visit'], ['all', 'Last 30 days'], ['better', 'Got better'], ['expected', 'Marked as expected']];
let cf = CF.some(([k]) => k === QS.get('f')) ? QS.get('f') : null;   // null: since your last visit, or the last 30 days when nothing is new
const isRisk = c => c.sev !== 'better';
const cMatch = (c, f) => f === 'better' ? c.sev === 'better' : f === 'expected' ? c.expected : isRisk(c) && !c.expected && (f === 'all' || c.isNew);
let CHG_SEL = null;
const chgKey = c => `${c.envId}:${c.id}`;
function changesView(b) {
  const I = b.insight, all = I.changes;
  if (!cf) cf = !b.since.first && all.some(c => cMatch(c, 'new')) ? 'new' : 'all';
  if (cf === 'new' && b.since.first) cf = 'all';
  const list = all.filter(c => cMatch(c, cf));
  const chips = CF.map(([k, l]) => `<button type="button" class="chip-btn cc-cf${k === cf ? ' on' : ''}" data-cf="${k}" aria-pressed="${k === cf}"${k === 'new' && b.since.first ? ' disabled title="Shows from your next visit"' : ''}>${l} (${all.filter(c => cMatch(c, k)).length})</button>`).join('');
  const risky = all.filter(c => isRisk(c) && !c.expected);
  const kp = [
    { k: 'Risky changes, 30 days', v: risky.length, s: risky.length ? `${risky.filter(c => c.sev === 'crit').length} critical, ${risky.filter(c => c.sev === 'high').length} high` : 'None found in the cached data', sev: risky.some(c => c.sev === 'crit') ? 'bad' : risky.length ? 'warn' : 'ok' },
    { k: 'New since your last visit', v: b.since.first ? '—' : risky.filter(c => c.isNew).length, s: b.since.first ? 'Shows from your next visit' : `since ${fmtWhen(b.since.baselineAt)}`, sev: b.since.first ? 'none' : risky.some(c => c.isNew) ? 'bad' : 'ok' },
    { k: 'Clients affected', v: new Set(risky.map(c => c.envId)).size, s: `of ${I.clients} with data`, sev: 'info' },
    { k: 'Got better', v: all.filter(c => c.sev === 'better').length, s: 'Forwarding removed, MFA enforced…', sev: 'info' },
  ];
  if (!CHG_SEL || !list.some(c => chgKey(c) === CHG_SEL)) CHG_SEL = list[0] ? chgKey(list[0]) : null;
  const rows = list.slice(0, 300).map(c => `<li class="cc-chg${chgKey(c) === CHG_SEL ? ' sel' : ''}${c.expected ? ' done' : ''}" data-ck="${esc(chgKey(c))}">
      <div>${sevChip(c.sev)}</div>
      <div class="cc-chg-b"><button type="button" class="linkbtn cc-chg-t" data-ck="${esc(chgKey(c))}">${esc(c.client)}: ${esc(c.title)}</button>
        <div class="cc-meta"><span>${toolName(c.inspector)}</span><span>${esc(c.metric)}</span><span>${esc(fmtWhen(c.at))}</span>${c.isNew && !b.since.first ? '<span class="chip c-crit">New</span>' : ''}${c.stale ? '<span>stale data</span>' : ''}${c.expected ? '<span class="chip c-none">Marked as expected</span>' : ''}</div>
        <div class="cc-diff">${c.added ? `<span class="cc-now">${plural(c.added, 'item')} added</span>` : ''}${c.removed ? `<span class="cc-was">${plural(c.removed, 'item')} removed</span>` : ''}${c.changed ? `<span class="cc-now">${plural(c.changed, 'setting')} changed</span>` : ''}</div></div>
      <div class="cc-acts">${isRisk(c) ? `<button type="button" class="btn sm ghost cc-ack" data-env="${esc(c.envId)}" data-id="${esc(c.id)}" data-on="${c.expected ? '' : '1'}">${c.expected ? 'Undo' : 'Ours: expected'}</button>` : ''}</div></li>`).join('');
  return `<div class="kpis">${kpiStrip(kp)}</div>
    <div class="cc-row cc-chips" role="group" aria-label="Filter changes">${chips}</div>
    <div class="cc-l2"><div class="card"><h3>${plural(list.length, 'change')} <span class="sub cc-h-note">most urgent first</span></h3>
      ${rows ? `<ol class="plain cc-chgs">${rows}</ol>` : `<p style="margin:0">${cf === 'new' ? 'Nothing risky changed since your last visit.' : 'Nothing here.'}</p>`}
      <p class="sub cc-src"><b>Where this comes from:</b> Liongard’s change detections, the differences between each inspector’s daily dataprints, kept for 90 days. A change is listed when the Cyber security rules tie it to an attack technique: admin roles, MFA and conditional access, mail forwarding, firewall exposure, endpoint protection, new accounts, domains. The last 30 days are shown.</p></div>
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
  const cards = M.map(m => `<button type="button" class="cc-mm${m.key === MK ? ' on' : ''}" data-k="${m.key}" aria-pressed="${m.key === MK}">
      <span class="cc-row" style="margin:0"><b class="cc-mm-n mono cc-t-${m.n ? sevCls[m.sev] : 'ok'}">${m.checked ? m.n : '—'}</b><span class="cc-sp"></span>${m.n ? sevChip(m.sev) : m.checked ? '<span class="chip c-ok">None found</span>' : '<span class="chip c-none">Can’t check</span>'}</span>
      <span class="cc-mm-t">${esc(m.t)}</span><span class="sub">${m.n ? `at ${plural(m.clients.length, 'client')}` : `${m.checked} client${m.checked === 1 ? '' : 's'} checked`}${m.cantCheck ? ` · ${m.cantCheck} can’t be checked` : ''}</span></button>`).join('');
  const m = M.find(x => x.key === MK);
  const rows = m.clients.map(c => `<tr class="cc-mmr"><th scope="row"><button type="button" class="linkbtn cc-mm-open" aria-expanded="${MM_OPEN.has(c.envId)}" data-env="${c.envId}">${MM_OPEN.has(c.envId) ? '▾' : '▸'} ${esc(c.client)}</button></th><td class="mono c">${c.n}</td><td class="r">${go(c.envId, m.page, '', 'Open the client’s page', 'btn sm ghost')}</td></tr>
    <tr class="cc-mmd csv-skip screen-only" data-env="${c.envId}"${MM_OPEN.has(c.envId) ? '' : ' hidden'}><td colspan="3"><div class="cc-mmd-b" id="mmd${c.envId}"><p class="sub">Loading…</p></div></td></tr>`).join('');
  return `<div class="cc-mmgrid">${cards}</div>
    <div class="card cc-mt"><h3>${esc(m.t)} <span class="sub cc-h-note">${m.n ? `${m.n} at ${plural(m.clients.length, 'client')}` : 'none found'} · click a client for the names</span></h3>
      <p class="sub" style="margin:-4px 0 10px">${esc(m.why)}</p>
      ${rows ? `<div class="tw"><table class="cc-qtable"><thead><tr><th scope="col">Client</th><th scope="col" class="c">Found</th><th scope="col"></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p style="margin:0">None found at the ${plural(m.checked, 'client')} that could be checked.</p>`}
      <div class="legend cc-legend"><span><i class="cc-key cc-v-bad" aria-hidden="true"></i>The problem</span><span><i class="cc-key cc-v-good" aria-hidden="true"></i>As expected</span></div>
      <p class="sub cc-src"><b>Where this comes from:</b> ${esc(m.match)} Each client’s latest Identity and Stack coverage data, compared system by system. ${m.cantCheck ? `${plural(m.cantCheck, 'client')} can’t be checked, because the systems to compare aren’t connected there, and are never counted as fine.` : ''}</p></div>`;
}
async function paintMismatch(envId) {
  const box = $(`mmd${envId}`); if (!box) return;
  let rows = null; try { rows = await window.portal.insightDetail(envId, MK, null); } catch (err) { box.innerHTML = `<p class="sub">${esc(cleanErr(err))}</p>`; return; }
  if (!rows || !rows.length) { box.innerHTML = '<p class="sub">Nothing to list: the client’s data may have changed. Reload the board.</p>'; return; }
  box.innerHTML = `<ul class="plain cc-mml">${rows.map(r => `<li><div><b>${esc(r.who)}</b>${r.sub ? ` <span class="sub">${esc(r.sub)}</span>` : ''}</div><div class="cc-vs">${r.cells.map(c => `<span class="cc-vc"><small>${esc(c.k)}</small><span class="cc-v cc-v-${esc(c.s)}">${esc(c.v)}</span></span>`).join('')}</div></li>`).join('')}</ul>`;
}

// ---------- Our standard ----------
let STD_SEL = +QS.get('env') || null, STD_EDIT = false;
const STATE_W = { pass: 'Meets', near: 'Close', fail: 'Misses', none: 'Can’t check' };
const spark = t => { if (!t || t.length < 2) return '<span class="sub" title="The trend builds from the first day you open this page">New</span>'; const w = 90, h = 24, mn = Math.min(...t.map(x => x.s)) - 5, mx = Math.max(100, ...t.map(x => x.s));
  const pts = t.map((x, i) => `${(i / (t.length - 1) * w).toFixed(1)},${(h - (x.s - mn) / (mx - mn) * h).toFixed(1)}`).join(' ');
  return `<svg class="cc-spark ${t[t.length - 1].s >= t[0].s ? 'up' : 'down'}" width="${w}" height="${h + 2}" viewBox="0 0 ${w} ${h + 2}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke-width="1.8"/></svg>`; };
const deltaHtml = r => r.delta == null ? '' : `<span class="cc-tr ${r.delta >= 0 ? 'up' : 'down'}" title="since ${esc(fmtDate(r.since, true))}">${r.delta >= 0 ? '▲' : '▼'} ${Math.abs(r.delta)}</span>`;
const scoreCls = s => s == null ? '' : s >= 90 ? 'cc-t-ok' : s >= 70 ? 'cc-t-med' : 'cc-t-crit';
function standardView(b) {
  const S = b.insight.standard;
  if (!S.rows.some(r => r.envId === STD_SEL)) STD_SEL = S.rows[0] ? S.rows[0].envId : null;
  const kp = [
    { k: 'Portfolio score', v: S.portfolio == null ? '—' : `${S.portfolio}%`, s: `average of ${plural(S.scored, 'client')} with ${S.minChecked} or more rules checked${S.thin ? ` · ${plural(S.thin, 'client')} with too little data left out` : ''}`, sev: S.portfolio == null ? 'none' : S.portfolio >= 90 ? 'ok' : S.portfolio >= 70 ? 'warn' : 'bad' },
    { k: 'Clients meeting it', v: `${S.meet} of ${S.rows.length}`, s: `90% or more, with at least ${S.minChecked} rules checked`, sev: 'info' },
    { k: 'Most-missed rule', v: S.mostMissed ? S.mostMissed.n : 0, s: S.mostMissed ? `${S.mostMissed.t}: missed at ${plural(S.mostMissed.n, 'client')}` : 'No rule is missed anywhere', sev: S.mostMissed ? 'bad' : 'ok' },
    { k: 'Can’t check', v: S.cantCheck, s: 'Client rules with nothing connected to measure them', sev: S.cantCheck ? 'none' : 'ok' },
  ];
  const head = `<tr><th scope="col">Client<br><span class="cc-th-t">rules checked</span></th>${S.rules.map(r => `<th scope="col" class="c" title="${esc(r.t)}">${esc(r.short)}<br><span class="cc-th-t">${r.pct ? `${r.target}%` : r.target ? `≤ ${r.target}` : 'none'}</span></th>`).join('')}<th scope="col" class="c">Score</th><th scope="col">Trend</th></tr>`;
  const body = S.rows.map(r => `<tr class="${r.envId === STD_SEL ? 'sel' : ''}"><th scope="row" class="cc-name"><span class="cc-std-nm"><button type="button" class="linkbtn cc-std-pick" data-env="${r.envId}">${esc(r.client)}</button>${r.stale ? ' <span class="sub">stale</span>' : ''}<span class="cc-chk mono${r.thin ? ' thin' : ''}" title="${r.checked} of ${r.of} rules can be checked for this client">${r.checked}/${r.of}</span></span></th>
      ${r.cells.map(c => `<td><span class="cc-sc s-${c.state}" title="${esc(STATE_W[c.state])}: ${esc(c.text)}">${esc(c.state === 'pass' ? '✓' : c.state === 'none' ? '–' : c.text)}<span class="sr-only"> ${esc(STATE_W[c.state])}</span></span></td>`).join('')}
      <td class="c mono cc-score ${scoreCls(r.score)}">${r.score != null ? `${r.score}%` : r.thin ? `<span class="sub cc-thin" title="Fewer than ${r.need} rules can be checked, so no score">Too little data</span>` : '—'}</td><td><span class="cc-row" style="margin:0;flex-wrap:nowrap">${spark(r.trend)}${deltaHtml(r)}</span></td></tr>`).join('');
  const sel = S.rows.find(r => r.envId === STD_SEL);
  const detail = sel ? `<div class="card cc-mt"><h3>${esc(sel.client)} <span class="sub cc-h-note">${sel.thin ? `too little data: ${sel.checked} of ${sel.of} rules can be checked, ${sel.need} needed for a score` : sel.score == null ? 'nothing can be checked' : `${sel.score}% · ${sel.checked} of ${sel.of} rules checked`}${sel.delta != null ? ` · ${sel.delta >= 0 ? 'up' : 'down'} ${Math.abs(sel.delta)} pts since ${esc(fmtDate(sel.since, true))}` : ''}</span></h3>
    ${S.rules.map(ru => { const c = sel.cells.find(x => x.id === ru.id) || { state: 'none', text: 'Can’t check' };
      const page = { mfa: 'identity', adminmfa: 'identity', leavers: 'identity', edr: 'coverage', backup: 'coverage', patch: 'cyber', encrypt: 'cyber', os: 'coverage', dmarc: 'email', fresh: 'inspectors' }[ru.id];
      return `<div class="cc-rule"><div><b>${esc(ru.t)}</b><div class="sub">From: ${esc(ru.src)} · target ${ru.pct ? `${ru.target}%` : ru.target ? `${ru.target} or fewer` : 'none'}</div></div><span class="cc-sc s-${c.state}">${esc(c.state === 'pass' ? `Meets · ${c.text}` : c.text)}</span><div class="r">${c.state === 'pass' ? '' : go(sel.envId, c.state === 'none' ? 'stack' : page, '', c.state === 'none' ? 'See what’s connected' : 'Open', c.state === 'none' ? 'btn sm ghost' : 'btn sm')}</div></div>`; }).join('')}</div>` : '';
  return `<div class="kpis">${kpiStrip(kp)}</div>
    <div class="cc-row"><button type="button" class="btn sm ghost" id="ccStdEdit" aria-expanded="${STD_EDIT}">${STD_EDIT ? 'Close the editor' : 'Edit our standard'}</button></div>
    <div id="ccStdEditor"${STD_EDIT ? '' : ' hidden'}></div>
    <div class="card"><h3>Every client against our standard <span class="sub cc-h-note">worst first · click a client for its detail</span></h3>
      ${S.rows.length ? `<div class="tw cc-tw"><table class="cc-std" id="ccStd"><thead>${head}</thead><tbody>${body}</tbody></table></div>` : '<p>No client data on this computer.</p>'}
      <div class="legend cc-legend"><span><i class="cc-key s-pass" aria-hidden="true"></i>Meets the rule</span><span><i class="cc-key s-near" aria-hidden="true"></i>Close (within 10 points)</span><span><i class="cc-key s-fail" aria-hidden="true"></i>Misses the rule</span><span><i class="cc-key s-none" aria-hidden="true"></i>Can’t check: nothing connected to measure it</span></div>
      <p class="sub cc-src"><b>Where this comes from:</b> each rule is read from the client page that already measures it, from the client’s latest dataprints. A score counts only the rules that can be checked, and a client needs at least ${S.minChecked} of them for a score at all (fewer reads “Too little data”), so “Can’t check” cells are shown rather than hidden and never lift a score. The trend keeps one score per client per day of data on this computer, from the first day you open this page; it doesn’t pull older data from Liongard.</p></div>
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
  const month = risky.length - fresh.length;
  const chg = fresh.slice(0, 4).map(c => `<li>${sevChip(c.sev)}<span><b>${esc(c.client)}:</b> ${esc(c.title)}</span></li>`).join('');
  const mm = I.mismatch.filter(m => m.n).slice(0, 4).map(m => `<li><b class="mono cc-t-${m.sev}">${m.n}</b><span>${esc(m.t)}</span><span class="cc-sp"></span><span class="sub">${plural(m.clients.length, 'client')}</span></li>`).join('');
  const st = S.rows.filter(r => r.score != null).slice(0, 3).map(r => `<li><b class="mono ${scoreCls(r.score)}">${r.score}%</b><span>${esc(r.client)}</span><span class="cc-sp"></span>${deltaHtml(r)}</li>`).join('');
  return `<div class="cc-g3">
    <div class="card cc-fc"><h3>Changes you didn’t make <span class="sub cc-h-note">${b.since.first ? 'last 30 days' : `since ${esc(fmtWhen(b.since.baselineAt))}`}</span></h3>
      <p class="cc-fc-n"><b class="mono cc-t-${fresh.length ? 'crit' : 'ok'}">${fresh.length}</b><span class="sub">risky change${fresh.length === 1 ? '' : 's'} at <b>${new Set(fresh.map(c => c.envId)).size}</b> client${new Set(fresh.map(c => c.envId)).size === 1 ? '' : 's'}</span></p>
      <ul class="plain cc-fc-l">${chg || `<li class="sub">Nothing risky changed${b.since.first ? '' : ' since then'}.${month > 0 ? ` ${plural(month, 'risky change')} earlier in the last 30 days.` : ''}</li>`}</ul>${view('changes', 'Review changes', '', 'btn sm')}</div>
    <div class="card cc-fc"><h3>Doesn’t add up <span class="sub cc-h-note">systems disagree</span></h3>
      <p class="cc-fc-n"><b class="mono cc-t-${mmN ? 'high' : 'ok'}">${mmN}</b><span class="sub">mismatch${mmN === 1 ? '' : 'es'} at <b>${mmC}</b> client${mmC === 1 ? '' : 's'}</span></p>
      <ul class="plain cc-fc-l">${mm || '<li class="sub">No mismatches found.</li>'}</ul>${view('mismatch', 'See mismatches', '', 'btn sm')}</div>
    <div class="card cc-fc"><h3>Our standard <span class="sub cc-h-note">${plural(S.rules.length, 'rule')}</span></h3>
      <p class="cc-fc-n"><b class="mono ${scoreCls(S.portfolio)}">${S.portfolio == null ? '—' : `${S.portfolio}%`}</b><span class="sub"><b>${S.meet}</b> of ${S.rows.length} clients meet it${S.thin ? ` · ${S.thin} with too little data` : ''}</span></p>
      <ul class="plain cc-fc-l">${st || '<li class="sub">No client can be scored yet.</li>'}</ul>${view('standard', 'Open the scorecard', '', 'btn sm')}</div></div>`;
}

// ---------- Draw ----------
function emptyHtml() {
  return `<div class="card state st-blind"><span class="st-ic" aria-hidden="true">i</span><div><h3>No client data on this computer yet</h3><p class="sub">The Command Centre is built from data already pulled here. Press <b>Fetch all clients</b> to pull every client, or open one client and press <b>Refresh all</b>.</p><p class="sub"><button type="button" class="btn sm" id="ccPick">Open a client</button></p></div></div>`;
}
function draw(b) {
  BOARD = b;
  const body = $('ccBody');
  if (!b.counts.loaded) {
    body.innerHTML = statusBar(b) + emptyHtml();
    if ($('ccPick')) $('ccPick').addEventListener('click', () => openCmd('clients'));
  } else body.innerHTML = { today, changes: changesView, mismatch: mismatchView, standard: standardView, queue, client: client360, lifecycle }[VIEW_ID](b);
  if (VIEW_ID === 'changes') paintDrawer();
  if (VIEW_ID === 'mismatch') for (const id of MM_OPEN) paintMismatch(id);
  if (VIEW_ID === 'standard' && STD_EDIT) paintStdEditor();
  addCsvButtons(body, `all-clients-${VIEW_ID}`);
  wireGrid($('ccHeat'), 'th button, td button');
  wireQueue();
  if (window.Guides) Guides.mount(`cc-${VIEW_ID}`);
  if ($('ccSp')) $('ccSp').addEventListener('click', () => ActionExport.open({ client: SETTINGS_CC && SETTINGS_CC.env ? SETTINGS_CC.env.Name : null, all: true, say: t => { $('statusLine').textContent = t; } }));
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
  const btns = () => [...t.querySelectorAll('.cc-qt')];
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
  if (e.target.closest('#ccStdEdit')) { STD_EDIT = !STD_EDIT; draw(BOARD); return; }
  const f = e.target.closest('.cc-qf'); if (f) { qf = f.dataset.qf; history.replaceState(null, '', `command.html?v=queue&f=${qf}`); draw(BOARD); return; }
  const g = e.target.closest('.cc-go'); if (!g || document.body.classList.contains('present')) return;
  savePlace();
  // Client 360 is a view of this page; everything else is the client's own page.
  if (g.dataset.page === 'client360') { location.href = `command.html?v=client&env=${encodeURIComponent(g.dataset.env)}`; return; }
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
    $('fetchWhat').textContent = r.gaveUp ? `Stopped: ${FETCH_GIVE_UP_N} clients in a row returned nothing` : r.stopped ? `Stopped after ${r.done + r.failed.length} of ${r.of} clients` : `Fetched ${r.done} of ${r.of} clients`;
    const bits = [`${mins(r.ms)}`, r.calls ? `${r.calls.toLocaleString()} Liongard calls` : ''];
    if (r.partial.length) bits.push(`${r.partial.length} with some pages missing: ${r.partial.slice(0, 5).map(x => x.Name).join(', ')}${r.partial.length > 5 ? '…' : ''}`);
    if (r.failed.length) bits.push(`${r.failed.length} couldn’t be pulled: ${r.failed.slice(0, 5).map(x => x.Name).join(', ')}${r.failed.length > 5 ? '…' : ''}${r.gaveUp ? ` (${cleanErr({ message: r.failed[r.failed.length - 1].error })})` : ''}`);
    $('fetchSub').textContent = bits.filter(Boolean).join(' · ');
  }
  $('fetchSay').textContent = `${$('fetchWhat').textContent}. ${$('fetchSub').textContent}`;
  await load();
}
const FETCH_GIVE_UP_N = 3;
async function fetchAllClients() {
  const S = SETTINGS_CC || {}, n = ENV_LIST.length, per = S.lastRefresh && S.lastRefresh.ms;
  const lf = S.lastFetchAll;
  const est = lf && lf.clients ? ` Last time it took ${mins(lf.ms)} for ${lf.clients} clients.` : per && n ? ` At the speed of your last Refresh all, that’s ${mins(per * n)}.` : '';
  if (!confirm(`Pull every client${n ? ` (${n})` : ''} from Liongard now?\n\nIt runs Refresh all for each client, one at a time. It only reads from Liongard.${est}\n\nYou can keep using the app, and stop it after any client.`)) return;
  fetchStopReset(); fetchBusy(true);
  $('fetchWhat').textContent = 'Fetching all clients…'; $('fetchSub').textContent = 'Reading the client list from Liongard…'; $('fetchFill').style.width = '0%';
  try { await window.portal.fetchAllClients(); }
  catch (err) { if (!$('fetchBar').classList.contains('done')) fetchEnded({ error: err.message || String(err) }); }
}

async function load() {
  $('reloadBtn').disabled = true;
  const off = window.portal.onPortfolioProgress(p => { if (p.of > 10) $('statusLine').textContent = `Reading client ${p.n + 1} of ${p.of} from this computer…`; });
  try {
    const [b, wx] = await Promise.all([window.portal.portfolioSummary(ENV_LIST), VIEW_ID === 'lifecycle' ? window.portal.warrantyGet().catch(() => null) : null]);
    WX = wx;
    draw(b);
    paintCcNav();
    $('statusLine').textContent = `Read ${fmtWhen(new Date().toISOString())} from this computer`;
  } catch (err) {
    $('ccBody').innerHTML = `<div class="card state st-blind"><span class="st-ic" aria-hidden="true">!</span><div><h3>Couldn’t build the Command Centre</h3><p class="sub">${esc(cleanErr(err))}</p><p class="sub"><button type="button" class="btn ghost sm" id="ccRetry">Try again</button></p></div></div>`;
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
  $('seenBtn').hidden = VIEW_ID !== 'today';
  paintNav(`cc:${VIEW_ID}`, s.ready);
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
  $('seenBtn').addEventListener('click', async () => { await window.portal.portfolioSeen(); await load(); $('statusLine').textContent = 'Marked as seen. Changes now show from this point.'; });
  $('pdfBoard').addEventListener('click', () => exportPdf('full', v.t, 'Command Centre'));
  $('footer').textContent = 'Built from Liongard data already on this computer. Opening these pages makes no Liongard calls; Fetch all clients pulls every client fresh (read-only). Revenue and billing, PSA tickets and AI fixes need data from outside Liongard’s dataprints, so they aren’t here.';
  await iconsLoaded;
  load();
})();
