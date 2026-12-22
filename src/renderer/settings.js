// Settings page: connection, the MSP's details, defaults for new clients, the clients with their own settings, data kept
// on this computer, the MSP's saved work (export and import) and About. Every change is saved straight away by the main
// process, which checks each value; the access key is never sent to this page.
const ST_REGIONS = ['United Kingdom', 'European Union', 'United States', 'Australia', 'South Africa', 'Other'];
const ST_CATS = [['rmm', 'RMM / MDM'], ['edr', 'EDR / AV'], ['control', 'App control'], ['backup', 'Backup'], ['agent', 'Liongard agent']];
const ST_CURRENCIES = [['GBP', 'Pound sterling (£)'], ['EUR', 'Euro (€)'], ['USD', 'US dollar ($)'], ['AUD', 'Australian dollar'], ['NZD', 'New Zealand dollar'], ['CAD', 'Canadian dollar'], ['ZAR', 'South African rand'], ['CHF', 'Swiss franc'], ['SEK', 'Swedish krona'], ['NOK', 'Norwegian krone'], ['DKK', 'Danish krone'], ['PLN', 'Polish złoty'], ['SGD', 'Singapore dollar'], ['INR', 'Indian rupee'], ['JPY', 'Japanese yen']];
const ST_THEMES = [['light', 'Light'], ['system', 'Match system'], ['dark', 'Dark']];
const ST_DENSITY = [['comfortable', 'Comfortable'], ['compact', 'Compact']];
document.body.dataset.page = 'settings';
const ST_TZ = [['utc', 'UTC'], ['local', 'Local (this computer)']];
let S = {}, INFO = {}, ENVS = null;
const ST_FRESH = [6, 12, 24, 48, 72];   // hours, the choices main.js accepts (fetch-plan.js)
// What each file in a backup is, for the import summary.
const ST_STORES = { 'action-status.json': 'Action plan statuses', 'compliance-status.json': 'Compliance marks and answers', 'compliance-history.json': 'Compliance score history', 'remediation.json': 'Remediation lists', 'drift-ack.json': 'Changes marked as expected', 'notes.json': 'Notes and ticks', 'status-history.json': 'History of statuses and marks', 'warranty-ext.json': 'Warranty extensions' };

const say = t => { $('statusLine').textContent = t; };
const saved = what => say(`${what} saved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
async function update(patch, what) {
  try { await window.portal.updateSettings(patch); S = await window.portal.settings(); saved(what); return true; }
  catch (err) { say(`Not saved: ${cleanErr(err)}`); return false; }
}
const row = (k, sub, body, acts = '') => `<div class="st-row"><div class="k">${k}${sub ? `<span class="sub">${sub}</span>` : ''}</div><div>${body}</div><div class="acts">${acts}</div></div>`;
const seg = (id, opts, cur) => `<div class="seg" role="group" id="${id}">${opts.map(([v, l]) => `<button type="button" data-v="${esc(v)}" aria-pressed="${String(v) === String(cur)}">${esc(l)}</button>`).join('')}</div>`;
const when = iso => iso ? fmtDate(iso, true) : 'never';
const mb = b => b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`;
const getLs = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const setLs = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch {} };

function render() {
  const b = S.branding || {}, D = S.defaults || {}, pol = D.coveragePolicy || { workstation: ['rmm', 'edr'], server: ['rmm', 'edr', 'backup'] };
  const prices = S.prices || {}, msp = S.msp || { domains: [], names: [] };
  const lt = S.lastTest, lr = S.lastRefresh, F = S.fetchAll || { freshHours: 12, nightly: false, at: '02:00' }, enc = INFO.encryption || { on: !!S.sealed, left: 0 }, up = INFO.update || S.update || {};
  // Clients with their own settings: compliance profile and/or coverage policy, by environment ID.
  const ids = [...new Set([...Object.keys(S.complianceProfile || {}), ...Object.keys(S.coveragePolicy || {})])];
  const nameOf = id => ((S.complianceProfile || {})[id] || {}).name || ((S.coveragePolicy || {})[id] || {}).name || (ENVS && (ENVS.find(e => String(e.ID) === String(id)) || {}).Name) || `Environment ${id}`;
  const polText = p => p ? ['workstation', 'server'].map(k => `${k === 'server' ? 'Servers' : 'Workstations'}: ${(p[k] || []).map(c => (ST_CATS.find(x => x[0] === c) || [, c])[1]).join(', ') || 'nothing required'}`).join(' · ') : 'Default';
  $('nClients').textContent = ids.length || '';
  const tags = (list, kind) => `<div class="tags" data-kind="${kind}">${list.map((x, i) => `<span class="tag">${esc(x)} <button type="button" data-rm="${i}" aria-label="Remove ${esc(x)}">×</button></span>`).join('')}<input type="text" placeholder="Add ${kind === 'domains' ? 'a domain' : 'a name'}" aria-label="Add ${kind === 'domains' ? 'a domain' : 'an account name'}"></div>`;

  $('stBody').innerHTML = `
  <section class="card st-card" id="conn"><h3>Connection</h3><p class="sub">The Liongard instance and access token this app reads with. The app only reads, and the key is only ever sent to Liongard.</p>
    ${row('Instance', '', `<span class="mono">${esc(S.instance)}.app.liongard.com</span>`, '<a class="btn ghost sm" href="index.html#change">Change</a>')}
    ${row('Access key', 'The key itself is never shown', `<span class="chip c-ok">Saved · encrypted</span> <span class="sub">${lt ? `Last tested ${esc(fmtWhen(lt.at))} · sees ${lt.environments} client${lt.environments === 1 ? '' : 's'}` : 'Not tested yet'}</span>`,
      '<button type="button" class="btn ghost sm" id="testKey">Test connection</button><a class="btn ghost sm" href="index.html#change">Replace key</a><button type="button" class="btn ghost sm danger" id="removeKey">Remove key</button>')}
    ${row('API use', 'Stays under Liongard’s limit', `At most <span class="mono">80</span> requests a minute${lr && lr.calls ? ` · last Refresh all${lr.client ? ` (${esc(lr.client)})` : ''}: <span class="mono">${lr.calls}</span> calls in ${Math.max(1, Math.round(lr.ms / 1000))} s, ${esc(fmtWhen(lr.at))}` : ''}`)}
    <p class="sub safe" style="margin-top:10px"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg><span>Encrypted with the operating system’s keychain on this computer. Removing the key also deletes every cached client page. Use a key that belongs to a <b>read-only</b> Liongard user: an access token has the rights of the user who made it. To make one, open Account Settings › Access Tokens in Liongard (<a href="https://docs.liongard.com/reference/authentication#obtaining-api-keys" target="_blank" rel="noopener">how to</a>).</span></p>
  </section>

  <section class="card st-card" id="msp"><h3>Your MSP</h3><p class="sub">Used on every report cover, and to tell your own accounts apart from the client’s.</p>
    ${row('Your name', 'Optional. Saved with the statuses, marks and notes you record, so colleagues can see who', `<input type="text" id="meName" maxlength="60" value="${esc((S.me || {}).name || '')}" placeholder="Not set" aria-label="Your name" autocomplete="off">`)}
    ${row('Company name', 'On report covers', b.name ? `<b>${esc(b.name)}</b>` : '<span class="sub">Not set</span>', '<a class="btn ghost sm" href="reports/index.html?screen=brand">Edit report branding</a>')}
    ${row('Logo', 'On report covers', `<div class="st-logo">${b.logo ? `<img src="${esc(b.logo)}" alt="Your logo">` : '<span class="sub">No logo</span>'}</div>`, '<a class="btn ghost sm" href="reports/index.html?screen=brand">Edit report branding</a>')}
    ${row('Your own domains', 'Your staff’s accounts in client tenants', tags(msp.domains || [], 'domains'))}
    ${row('Your account names', 'Shared admin accounts you use everywhere', tags(msp.names || [], 'names'))}
    ${row('Times', 'On screen and in reports', seg('tzSeg', ST_TZ, getLs('tz', 'utc')))}
    ${row('Appearance', 'Also in the top bar', seg('themeSeg', ST_THEMES, themePref(localStorage)))}
    <span id="tips"></span>${row('Tips and guides', 'The “?” marks, explained terms and guides. Choosing On offers each guide again', seg('tipsSeg', [['on', 'On'], ['off', 'Off']], getLs('lg-tips', 'on')))}
    ${row('Table rows', 'Remembered on this computer', seg('densitySeg', ST_DENSITY, getLs('lg-density', 'comfortable')))}
  </section>

  <section class="card st-card" id="brand"><h3>Report branding</h3><p class="sub">How every report looks to your clients, Ops Portal pages and compliance reports alike. You edit it in one place, the Brand screen.</p>
    ${row('Name and colour', 'On report covers', `${b.name ? `<b>${esc(b.name)}</b>` : '<span class="sub">No name set</span>'} <span class="st-swatch" style="background:${/^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : 'var(--navy-900)'}" aria-hidden="true"></span> <span class="sub mono">${esc(b.color || 'Liongard navy')}</span>`)}
    ${row('Prepared by', 'Name on the report cover', (b.preparedBy || {}).name ? `${esc(b.preparedBy.name)}${b.preparedBy.role ? `, ${esc(b.preparedBy.role)}` : ''}` : '<span class="sub">Not set</span>')}
    ${row('Page size', 'For every PDF', b.pageSize === 'Letter' ? 'Letter' : 'A4')}
    ${row('Logos', S.env ? `Yours, and ${esc(S.env.Name)}’s beside it on its reports` : 'Yours, and each client’s beside it on its reports', `<div class="st-logo">${b.logo ? `<img src="${esc(b.logo)}" alt="Your logo">` : '<span class="sub">No logo</span>'}</div>${S.env ? `<div class="st-logo">${(b.clientLogos || {})[S.env.ID] ? `<img src="${esc(b.clientLogos[S.env.ID])}" alt="${esc(S.env.Name)} logo">` : '<span class="sub">No client logo</span>'}</div>` : ''}`)}
    <div class="st-add" style="margin-top:12px"><a class="btn" href="reports/index.html?screen=brand" id="editBranding">Edit report branding</a><span class="sub" style="margin:0">Name, logos, colour, disclaimer and sign-off, with a preview.</span></div>
  </section>

  <section class="card st-card" id="reports"><h3>Compliance reports</h3><p class="sub">The framework reports built in Compliance reports (QBR &amp; commercial). Their drafts, evidence pulls and issued versions are kept encrypted on this computer, with their own retention and delete controls in Report data.</p>
    ${row('Report data', 'Drafts, evidence and issued compliance reports', '<span id="crData">Reading what’s kept…</span>', '<a class="btn ghost sm" href="reports/index.html?screen=settings" id="openReportData">Open Report data</a>')}
    ${row('Reports', 'Drafts, history, drift and brand', 'Open Compliance reports for the client you have picked.', `<a class="btn ghost sm${S.ready ? '' : ' locked'}" href="${S.ready ? 'reports/index.html' : 'index.html'}"${S.ready ? '' : ' aria-disabled="true"'}>Open Compliance reports</a>`)}
    ${row('About this app', '', 'What the Ops Portal and Compliance reports do, the frameworks covered, and what happens to your data.', '<a class="btn ghost sm" href="about.html">About</a>')}
  </section>

  <section class="card st-card" id="qbr"><h3>QBR builder</h3><p class="sub">What every client’s review starts from. Your name, logo and main colour come from Report branding above. Reviews themselves are kept encrypted on this computer, client by client, and are deleted with that client’s report data or when you remove the key.</p>
    ${[['look', 'Slide style', 'Accent colour, font, cover and footer'], ['svc', 'Services and prices', 'The list you recommend from'], ['rul', 'Planning rules', 'When equipment is due, and what it costs'], ['tpl', 'Templates', 'Sections, order and titles']].map(([k, t, d]) => row(t, '', esc(d), `<a class="btn ghost sm${S.ready ? '' : ' locked'}" href="${S.ready ? `qbr.html?setup=${k}` : 'index.html'}">Edit</a>`)).join('')}
  </section>

  <section class="card st-card" id="def"><h3>Defaults for new clients</h3><p class="sub">Used for a client until you change it on that client’s page. Changing a default doesn’t touch clients you’ve already set.</p>
    ${row('Coverage policy', 'What every device must have. A client is only asked for the kinds of tool it runs', `<table class="st-tbl"><thead><tr><th></th>${ST_CATS.map(c => `<th>${c[1]}</th>`).join('')}</tr></thead><tbody>${['workstation', 'server'].map(k => `<tr><td>${k === 'server' ? 'Servers' : 'Workstations'}</td>${ST_CATS.map(([c, l]) => `<td><input type="checkbox" data-pol="${k}" value="${c}" ${(pol[k] || []).includes(c) ? 'checked' : ''} aria-label="${k === 'server' ? 'Servers' : 'Workstations'} need ${l}"></td>`).join('')}</tr>`).join('')}</tbody></table>`)}
    ${row('Compliance target', 'Score out of 10', `<input type="number" id="defTarget" min="1" max="10" step="0.5" value="${esc(D.target || 8)}" style="width:90px" aria-label="Compliance target">`)}
    ${row('Region', 'Picks the frameworks that apply', `<select id="defRegion" aria-label="Default region"><option value="">Not set: show every framework</option>${ST_REGIONS.map(r => `<option ${D.region === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>`)}
    ${row('Stale after', 'One rule on every page', `Devices not seen for <input type="number" id="staleDev" min="7" max="365" value="${esc(D.staleDevice || 45)}" style="width:80px" aria-label="Device stale days"> days · Accounts with no sign-in for <input type="number" id="staleAcc" min="14" max="730" value="${esc(D.staleAccount || 90)}" style="width:80px" aria-label="Account stale days"> days`)}
    ${row('Currency', 'For the prices you enter and the costs worked out from them', `<select id="defCurrency" aria-label="Currency"><option value="">Not set: numbers only</option>${ST_CURRENCIES.map(([c, l]) => `<option value="${c}" ${D.currency === c ? 'selected' : ''}>${esc(l)} · ${c}</option>`).join('')}</select>`)}
    ${row('Licence prices', 'What you charge per seat each month: your sell price. Used for every client, unless Licence reconciliation has a price for that client', `<table class="st-tbl" id="priceTbl"><thead><tr><th>Product</th><th>Price</th><th></th></tr></thead><tbody>${Object.entries(prices).map(([p, v]) => `<tr><td>${esc(p)}</td><td><input type="text" data-price="${esc(p)}" value="${esc(v)}" style="width:100px" aria-label="Price for ${esc(p)}"></td><td><button type="button" class="linkish" data-rmprice="${esc(p)}">Remove</button></td></tr>`).join('') || '<tr><td colspan="3" class="sub">No prices yet. Add them here or on Licence reconciliation.</td></tr>'}</tbody></table>
      <div class="st-add"><input type="text" id="newProduct" placeholder="Product, as Liongard names it" style="min-width:260px" aria-label="Product"><input type="text" id="newPrice" placeholder="Price" style="width:100px" aria-label="Price"><button type="button" class="btn ghost sm" id="addPrice">Add</button></div>`)}
  </section>

  <section class="card st-card" id="clients"><h3>Clients</h3><p class="sub">Clients with their own settings. Each opens the page where it’s set, so you change it while looking at that client’s data.</p>
    ${ids.length ? `<table class="st-tbl"><thead><tr><th>Client</th><th>Compliance profile</th><th>Target</th><th>Coverage policy</th></tr></thead><tbody>${ids.map(id => { const p = (S.complianceProfile || {})[id], c = (S.coveragePolicy || {})[id]; return `<tr><td><b>${esc(nameOf(id))}</b></td><td>${p ? esc([p.industry, p.region, p.cards && 'card payments', p.insurance && 'cyber insurance', p.iso && 'ISO 27001', p.fci && 'US federal contracts', p.soc2 && 'SOC 2'].filter(Boolean).join(' · ') || 'Set') : '<span class="sub">Default</span>'}</td><td>${p ? esc(p.target || 8) : '<span class="sub">Default</span>'}</td><td>${c ? esc(polText(c)) : '<span class="sub">Default</span>'}</td></tr>`; }).join('')}</tbody></table>
      <p class="sub" style="margin:8px 0 0">To change one, pick that client on the portal page, then open Compliance at a glance (profile and target) or Stack coverage (coverage policy).</p>` : '<p class="sub">No client has its own settings yet. Every client uses the defaults above.</p>'}
    <h4 style="margin:18px 0 4px" id="fetch">Fetch all clients</h4>
    <p class="sub" style="margin:0 0 8px">Refreshes one client after another from All clients. Those never pulled come first, then the oldest. If a run is stopped, the next one carries on. The computer stays awake while it runs.</p>
    ${row('Leave alone if pulled in the last', '“Fetch everything” on All clients ignores this', `<select id="fetchFresh" aria-label="Hours before a client is fetched again">${ST_FRESH.map(h => `<option value="${h}" ${h === F.freshHours ? 'selected' : ''}>${h} hours</option>`).join('')}</select>`)}
    ${row('Every night', 'While the app is open and the computer is awake', `<label><input type="checkbox" id="fetchNightly" ${F.nightly ? 'checked' : ''}> Fetch all clients every night at</label> <input type="time" id="fetchAt" value="${esc(F.at)}" aria-label="Time of the nightly fetch" ${F.nightly ? '' : 'disabled'}>`)}
    <h4 style="margin:18px 0 4px">Last-known state</h4>
    <p class="sub" style="margin:0 0 8px">Clients whose Overview is cached on this computer, worst first. Read from those caches only: nothing is asked of Liongard, so a client you haven’t opened lately shows old data (its age is shown).</p>
    <div id="stStates"><p class="sub">${(INFO.cache && (INFO.cache.envIds || []).length) ? 'Reading the cached pages…' : 'No client’s Overview is cached yet. Open a client’s Overview, or use Refresh all, and it appears here.'}</p></div>
  </section>

  <section class="card st-card" id="data"><h3>Data and privacy</h3><p class="sub">Pages pulled from Liongard are kept on this computer so they open straight away. They hold client people, emails and devices.</p>
    ${row('Keep cached client data', 'After its last refresh, then deleted', seg('cacheSeg', [[7, '7 days'], [30, '30 days'], [90, '90 days']], S.cacheDays || 30))}
    ${row('Cached now', '', INFO.cache && INFO.cache.pages ? `<b>${INFO.cache.pages}</b> pages for <b>${INFO.cache.clients}</b> client${INFO.cache.clients === 1 ? '' : 's'} · ${mb(INFO.cache.bytes)} · oldest from ${esc(when(INFO.cache.oldest))}` : 'Nothing cached', INFO.cache && INFO.cache.pages ? '<button type="button" class="btn ghost sm danger" id="clearCache">Clear cached client data</button>' : '')}
    ${row('Encryption', 'Of client data on this computer', enc.on ? `<span class="chip c-ok">Encrypted</span> Cached client pages, and your statuses, marks and notes, are encrypted by the app. An encrypted copy of your saved work is kept for each of the last 7 days it changed. The key is held by ${/Mac/.test(navigator.platform) ? 'the macOS Keychain' : 'Windows'}.${enc.left ? ` ${enc.left} older page${enc.left === 1 ? ' is' : 's are'} still being encrypted.` : ''}`
      : '<span class="chip c-warn">Not encrypted</span> This computer’s secure storage (macOS Keychain or Windows DPAPI) isn’t available to the app, so client data is saved unencrypted. Only your user account can read it.')}
    ${row('Disk encryption', 'Still needed', 'Turn on FileVault (Mac) or BitLocker (Windows) too. Your settings, including client names, and any file you export aren’t encrypted by the app. Anyone signed in to this computer as you can open the app.')}
    <h4 style="margin:18px 0 4px">Lost laptop or leaver</h4>
    <ol class="plain" id="lostSteps">
      <li><span><b>Revoke the token in Liongard.</b> Account Settings › Access Tokens. This stops the app reading anything new, wherever the computer is.</span></li>
      <li><span><b>Wipe the computer</b> from your RMM or MDM, or lock it until you can.</span></li>
      <li><span><b>If you have the computer:</b> export the saved work you need, then choose Remove key above. That deletes the key, every cached client page and all report data.</span></li>
      <li><span><b>Clear what’s left:</b> statuses, marks and notes stay after Remove key. To remove them, delete the app’s data folder: ${/Mac/.test(navigator.platform) ? '~/Library/Application Support/Liongard Ops Portal' : '%APPDATA%\\Liongard Ops Portal'}.</span></li>
    </ol>
  </section>

  <section class="card st-card" id="work"><h3>Your saved work</h3><p class="sub">What you’ve recorded in the app, which can’t be pulled again from Liongard. Export it for a backup, a new computer or a colleague taking over a client. The access key and cached client data are never included.</p>
    ${(INFO.warnings || []).map(w => `<div class="card flag warn"><p style="margin:0"><b>Saved data:</b> ${esc(w)}</p></div>`).join('')}
    <table class="st-tbl"><thead><tr><th>What</th><th>Clients</th><th>Items</th><th>Last changed</th></tr></thead><tbody>${(INFO.stores || []).map(r => `<tr><td>${esc(r.what)}</td><td class="mono">${r.clients}</td><td class="mono">${r.items}</td><td>${esc(when(r.changed))}</td></tr>`).join('')}
      <tr><td>Client profiles, coverage policies, prices, branding, defaults</td><td class="mono">${ids.length}</td><td class="mono">—</td><td>in settings</td></tr></tbody></table>
    <div class="st-add" style="margin-top:12px"><button type="button" class="btn" id="exportData">Export…</button><button type="button" class="btn ghost" id="importData">Import…</button><span class="sub" style="margin:0">Import keeps the newer copy of each item, and shows what will change before it does. The export file isn’t encrypted, so store it somewhere safe.</span></div>
    <div id="importBox"></div>
  </section>

  <section class="card st-card" id="about"><h3>About</h3>
    ${row('Version', '', `Liongard Ops Portal <b>${esc(INFO.version || S.version || '')}</b>`, '<a class="btn sm" href="about.html">About this app</a>')}
    ${row('Updates', 'Asks GitHub once a day. Nothing about you or your clients is sent', `<label><input type="checkbox" id="updateOn" ${S.updateCheck === false ? '' : 'checked'}> Tell me when there’s a new version</label>${up.available ? ` <span class="chip c-gold">Version ${esc(up.available)} is available</span>` : ''}`, up.available ? '<button type="button" class="btn sm" id="updateOpen">See the new version</button>' : '')}
    ${row('Support', 'Nothing is ever sent automatically', `The app keeps its last 200 errors on this computer, without client, person or device names, keys or IDs. ${INFO.faults ? `${INFO.faults} recorded.` : 'None recorded.'}`, '<button type="button" class="btn ghost sm" id="copyDetails">Copy details for support</button><button type="button" class="btn ghost sm" id="exportDiag">Export diagnostics…</button>')}
    ${row('Function register', 'Moved here from the menu', 'Every page as a saved question to Liongard, with the API data behind it.', `<a class="btn ghost sm${S.ready ? '' : ' locked'}" href="${S.ready ? 'panel.html?id=register' : 'index.html'}"${S.ready ? '' : ' aria-disabled="true"'}>Open${S.ready ? '' : '<span class="sr-only"> (locked: pick a client)</span>'}</a>`)}
    ${row('Distribution', '', '<span class="chip c-warn">Pilot build</span> Not yet code-signed. Share only with named pilot users until Liongard Security approves it, and check the SHA-256 hash of each download.')}
  </section>`;
  wire();
  paintStates();
  paintReportData();
}
// Settings › Compliance reports: a one-line summary of
// what Compliance reports keeps on this computer, from its data:info (counts and dates on this computer only; never
// a Liongard call). The full screen, with retention and delete, is Report data.
async function paintReportData() {
  const el = $('crData'); if (!el) return;
  let info = null;
  try { info = window.lgcr && window.lgcr.data ? await window.lgcr.data.info() : null; } catch {}
  if (!$('crData')) return;
  if (!info) { el.textContent = 'Kept encrypted on this computer.'; return; }
  const cl = info.clients || [], sum = k => cl.reduce((n, c) => n + (+c[k] || 0), 0);
  const n = (v, one, many = `${one}s`) => `${v} ${v === 1 ? one : many}`;
  el.textContent = `${n(cl.length, 'client')} · ${n(sum('reports'), 'report')} (${n(sum('versions'), 'issued version')}) · ${n(sum('snapshots'), 'evidence pull')}. Issued reports kept ${n(+info.retentionMonths || 24, 'month')}; drafts never issued removed after ${n(+info.neverIssuedDays || 30, 'day')}.`;
}
// Settings › Clients: each cached client's last-known Act now / Review areas, worst first.
let stStatesRun = 0;
async function paintStates() {
  const ids = (INFO.cache && INFO.cache.envIds) || [], run = ++stStatesRun;
  if (!ids.length || !$('stStates')) return;
  const rows = [];
  for (const id of ids) { let st = null; try { st = await window.portal.cachedPanel('overview', id); } catch {} if (run !== stStatesRun) return; if (st) rows.push(st); }
  const nameOf = st => st.name || (ENVS && (ENVS.find(e => String(e.ID) === String(st.envId)) || {}).Name) || `Environment ${st.envId}`;
  rows.sort(worstFirst);
  $('stStates').innerHTML = rows.length ? `<table class="st-tbl"><thead><tr><th>Client</th><th>Act now</th><th>Review</th><th>Data</th><th></th></tr></thead><tbody>${rows.map(st => `<tr>
      <td><b>${esc(nameOf(st))}</b></td>
      <td>${st.act ? `<span class="chip c-crit">${st.act}</span> <span class="sub" style="margin:0">${esc(st.actAreas.join(', '))}</span>` : '<span class="sub" style="margin:0">None</span>'}</td>
      <td>${st.review ? `<span class="chip c-warn">${st.review}</span> <span class="sub" style="margin:0">${esc(st.reviewAreas.join(', '))}</span>` : '<span class="sub" style="margin:0">None</span>'}</td>
      <td>${esc(dataAge(st.pulledOn) || 'unknown')}</td>
      <td><button type="button" class="btn ghost sm" data-open-env="${esc(st.envId)}" data-name="${esc(nameOf(st))}">Open Overview</button></td></tr>`).join('')}</tbody></table>`
    : '<p class="sub">No client’s Overview is cached yet.</p>';
  $('stStates').querySelectorAll('[data-open-env]').forEach(b => b.addEventListener('click', async () => {
    try { await window.portal.selectEnvironment({ ID: b.dataset.openEnv, Name: b.dataset.name }); location.href = 'panel.html?id=overview'; } catch (err) { say(`Couldn’t switch client: ${cleanErr(err)}`); }
  }));
}

function wire() {
  // Connection
  $('testKey').addEventListener('click', async e => { e.target.disabled = true; say('Testing the key with Liongard…'); try { const r = await window.portal.testKey(); S = await window.portal.settings(); say(`Connected: the key sees ${r.environments} client${r.environments === 1 ? '' : 's'}.`); render(); } catch (err) { say(`Test failed: ${cleanErr(err)}`); e.target.disabled = false; } });
  $('removeKey').addEventListener('click', async () => { if (!confirm('Remove the saved key? Every cached client page is deleted too. Your statuses, marks and remediation lists stay.')) return; await window.portal.clearKey(); location.href = 'index.html'; });
  // Report branding is edited on the Brand screen (reports/index.html?screen=brand); this page only shows it.
  document.querySelectorAll('.tags').forEach(box => {
    const kind = box.dataset.kind, list = () => [...((S.msp || {})[kind] || [])];
    const save = async l => { await window.portal.setMsp({ ...(S.msp || { domains: [], names: [] }), [kind]: l }); S = await window.portal.settings(); saved(kind === 'domains' ? 'Your domains' : 'Your account names'); render(); };
    box.addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { const l = list(); l.splice(+b.dataset.rm, 1); save(l); } });
    box.querySelector('input').addEventListener('keydown', e => { if (e.key !== 'Enter' || !e.target.value.trim()) return; e.preventDefault(); save([...list(), e.target.value.trim()]); });
  });
  $('meName').addEventListener('change', () => update({ me: { name: $('meName').value } }, 'Your name'));
  const fetchSave = () => { $('fetchAt').disabled = !$('fetchNightly').checked; update({ fetchAll: { freshHours: +$('fetchFresh').value, nightly: $('fetchNightly').checked, at: $('fetchAt').value } }, 'Fetch all clients'); };
  ['fetchFresh', 'fetchNightly', 'fetchAt'].forEach(id => $(id).addEventListener('change', fetchSave));
  const segOn = (id, fn) => $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; $(id).querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); fn(b.dataset.v); });
  if (window.Guides) Guides.mount('settings');
  segOn('tzSeg', v => { setLs('tz', v); saved('Times'); });
  segOn('themeSeg', v => { setTheme(v); saved('Appearance'); });   // 'system' clears the override (chrome.js)
  segOn('tipsSeg', v => { setLs('lg-tips', v === 'off' ? 'off' : ''); setLs('lg-guides-seen', ''); setLs('lg-tour-qbr', ''); if (v === 'off') document.querySelectorAll('#guideBtn, .guide-offer').forEach(n => n.remove()); else if (window.Guides) Guides.mount('settings', { with: { offer: false } }); saved('Tips and guides'); });   // help.js on(); either way, guides are offered afresh
  segOn('densitySeg', v => { setLs('lg-density', v === 'compact' ? 'compact' : ''); document.body.classList.toggle('compact', v === 'compact'); saved('Table rows'); });
  // Defaults
  const defaults = () => ({
    target: $('defTarget').value, region: $('defRegion').value || undefined, currency: $('defCurrency').value || undefined, staleDevice: $('staleDev').value, staleAccount: $('staleAcc').value,
    coveragePolicy: Object.fromEntries(['workstation', 'server'].map(k => [k, [...document.querySelectorAll(`[data-pol="${k}"]:checked`)].map(c => c.value)])),
  });
  ['defTarget', 'defRegion', 'defCurrency', 'staleDev', 'staleAcc'].forEach(id => $(id).addEventListener('change', () => update({ defaults: defaults() }, 'Defaults')));
  document.querySelectorAll('[data-pol]').forEach(c => c.addEventListener('change', () => update({ defaults: defaults() }, 'Default coverage policy')));
  const prices = () => ({ ...(S.prices || {}) });
  document.querySelectorAll('[data-price]').forEach(i => i.addEventListener('change', () => { const p = prices(); if (i.value.trim()) p[i.dataset.price] = i.value.trim(); else delete p[i.dataset.price]; update({ prices: p }, 'Prices'); }));
  document.querySelectorAll('[data-rmprice]').forEach(b => b.addEventListener('click', async () => { const p = prices(); delete p[b.dataset.rmprice]; if (await update({ prices: p }, 'Prices')) render(); }));
  $('addPrice').addEventListener('click', async () => { const k = $('newProduct').value.trim(), v = $('newPrice').value.trim(); if (!k || parsePrice(v) == null) { say('Enter a product and a number for its price, like 12.50.'); return; } if (await update({ prices: { ...prices(), [k]: v } }, 'Prices')) render(); });
  // Data and privacy
  segOn('cacheSeg', async v => { if (await update({ cacheDays: +v }, 'Retention')) { INFO = await window.portal.appInfo(); render(); } });
  if ($('clearCache')) $('clearCache').addEventListener('click', async () => { if (!confirm('Delete every page pulled from Liongard on this computer? Pages pull again the next time you open them. Your key, statuses, marks and remediation lists stay.')) return; const { removed } = await window.portal.clearCache(); say(`Cleared ${removed} cached page${removed === 1 ? '' : 's'}.`); INFO = await window.portal.appInfo(); render(); });
  // Saved work
  $('exportData').addEventListener('click', async () => { try { const f = await window.portal.exportData(); if (f) say(`Exported to ${f}`); } catch (err) { say(`Export failed: ${cleanErr(err)}`); } });
  $('importData').addEventListener('click', async () => {
    try {
      const r = await window.portal.importData(); if (!r) return;
      const lines = r.summary.filter(x => x.added || x.replaced || x.kept).map(x => `<li><span><b>${esc(ST_STORES[x.what] || x.what)}</b>: ${[x.added && `${x.added} new`, x.replaced && `${x.replaced} updated from the file`, x.kept && `${x.kept} kept, because what’s here is newer`].filter(Boolean).join(', ')}</span></li>`).join('');
      $('importBox').innerHTML = `<div class="card flag warn" style="margin-top:12px"><h3 style="margin-top:0">Import ${esc(r.file)}?</h3>
        <p class="sub">Exported ${esc(fmtWhen(r.exportedAt))} from ${esc(r.instance || 'an unknown instance')}.${r.otherInstance ? ` <b>That’s a different instance from ${esc(S.instance)}</b>, so its client records won’t show here unless you connect to it.` : ''}</p>
        <ul class="plain">${lines || '<li><span>No statuses, marks, remediation items or history to add.</span></li>'}${r.settings.length ? `<li><span><b>Other settings</b> (your MSP’s names, report branding, prices, defaults) only fill in what isn’t set here.</span></li>` : ''}</ul>
        <p class="sub">Where both have the same item, the newer one is kept. An older backup never replaces later work.</p>
        <div class="st-add"><button type="button" class="btn" id="importGo">Import</button><button type="button" class="btn ghost" id="importNo">Cancel</button></div></div>`;
      $('importNo').addEventListener('click', () => { $('importBox').innerHTML = ''; });
      $('importGo').addEventListener('click', async () => { try { await window.portal.importApply(); S = await window.portal.settings(); INFO = await window.portal.appInfo(); say('Imported.'); render(); } catch (err) { say(`Import failed: ${cleanErr(err)}`); } });
    } catch (err) { say(`Import failed: ${cleanErr(err)}`); }
  });
  // About
  // Same text as About › Copy details for support: version, engine, packs, system and instance host. No key or client data.
  $('copyDetails').addEventListener('click', async () => { try { await window.lgcr.app.copyDetails(); say('Copied: version, system, recent errors, data ages and retry counts. No key, names or client data.'); } catch { say('Couldn’t copy the details.'); } });
  $('exportDiag').addEventListener('click', async () => { try { const f = await window.portal.exportDiagnostics(); if (f) say(`Saved ${f}. Nothing was sent.`); } catch (err) { say(`Couldn’t export: ${cleanErr(err)}`); } });
  $('updateOn').addEventListener('change', async () => { if (await update({ updateCheck: $('updateOn').checked }, 'Updates')) { INFO = await window.portal.appInfo(); render(); } });
  if ($('updateOpen')) $('updateOpen').addEventListener('click', async () => { try { const r = await window.lgcr.app.open({ target: 'update' }); if (r && !r.ok) say(r.message); } catch { say('Couldn’t open the page.'); } });
  // The section list follows the scroll.
  const links = [...document.querySelectorAll('#stToc a')];
  const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === `#${en.target.id}`)); }), { rootMargin: '-15% 0px -75% 0px' });
  document.querySelectorAll('.st-card').forEach(s => io.observe(s));
}

(async () => {
  S = await paintHeader();
  if (!S.hasKey) { location.href = 'index.html'; return; }   // nothing to set until the app is connected
  $('portalTitle').textContent = S.env ? S.env.Name : 'Ops Portal';
  paintNav('settings', S.ready);
  INFO = await window.portal.appInfo();
  render();
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
  // Client names for clients saved before names were kept with their settings.
  const unnamed = [...Object.values(S.complianceProfile || {}), ...Object.values(S.coveragePolicy || {})].some(x => !x.name);
  if (unnamed) try { ENVS = await window.portal.environments(); render(); } catch {}
})();
