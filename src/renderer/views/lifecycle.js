// Lifecycle & renewals view: timeline for the next 12 months plus a filterable table.
window.VIEWS.lifecycle = {
  title: 'Lifecycle & renewals',
  kpiItems: Object.fromEntries(['Expired', 'Next 90 days', 'Next 12 months', 'Later'].map(b => [b, (m, c) => m.rows.filter(r => r.bucket === b).map(r => ({ t: `${fmtDate(r.date, true)}: ${r.what}`, d: `${r.type} · ${r.asset} · ${r.source}`, url: r.ref && LG.system(c, r.ref.systemId, r.ref.systemDetailId), sev: b === 'Expired' ? 'bad' : b === 'Next 90 days' ? 'warn' : '' }))])),
  intro: 'Warranties, OS support dates, security subscriptions, licences, certificates and domains on one timeline, from every tool the client runs. This is the refresh and renewal pipeline for the client.',
  exports: [{ label: 'PDF: renewal forecast (next 12 months)', mode: 'review', title: 'Renewal forecast', kicker: 'Overdue and the next 12 months' }],
  render(m) {
    const next = m.rows.filter(r => r.days >= 0 && r.days <= 365), late = m.overdue || m.rows.filter(r => r.days < 0);
    const rvTable = (rows, none) => `<table class="review"><thead><tr><th>Date</th><th>Type</th><th>What</th><th>Asset</th><th>Quote</th></tr></thead><tbody>${rows.map(r => `<tr><td>${fmtDate(r.date, true)}</td><td>${esc(r.type)}</td><td>${esc(r.what)}</td><td>${esc(r.asset)}</td><td class="box">☐</td></tr>`).join('') || `<tr><td colspan="5">${none}</td></tr>`}</tbody></table>`;
    // First to do: quote what has already run out, then what runs out soonest.
    const soon = m.rows.filter(r => r.days >= 0 && r.days <= 90), what = r => `${(r.what.length > 60 ? r.what.split(':')[0] : r.what).replace(/\s*\(.*\)$/, '')}${r.asset ? ` on ${r.asset}` : ''}`,
      // A certificate or a domain is renewed, not quoted.
      own = r => /^(Certificate|Domain)$/.test(r.type), fix = (r, b) => ({ t: `${b ? (own(r) ? 'Renew now' : 'Quote now') : 'Renew'}: ${what(r)}`, ...(b ? { ct: `Past its end date: ${what(r)}` } : {}), why: `${b ? 'Ended' : 'Ends'} ${fmtDate(r.date, true)} (${r.days < 0 ? agoText(-r.days) : `in ${r.days} day${r.days === 1 ? '' : 's'}`})`, sev: b ? 'bad' : 'warn' });
    return `
      ${statusBand(m, { fixes: [...late.slice(0, 4).map(r => fix(r, 1)), ...soon.slice(0, 3).map(r => fix(r))].slice(0, 5) })}
      <div class="review-only"><p>Everything that renews or reaches end of support for ${esc(m.environment.Name)} in the next 12 months, and anything already past its date. Tick <b>Quote</b> for anything you’d like us to price.</p>
        ${late.length ? `<h4>Past its end date: shall we quote?</h4><p>These have passed the date we hold. If you’ve already renewed one, tell us and we’ll correct the date.</p>${rvTable(late, '')}` : ''}
        <h4>Next 12 months</h4>
        ${rvTable(next, 'Nothing renews in the next 12 months.')}
        <div class="signoff"><div>Reviewed by: ____________________________</div><div>Date: ______________</div><div></div></div></div>
      ${late.length ? `<div class="card flag warn lc-late" id="lcLate"><h3><span data-print-text="Past its end date: shall we quote?">Overdue: ${late.every(own) ? 'renew' : 'quote'} now</span> <span class="sub">(${late.length})</span></h3><ul class="plain">${late.slice(0, 8).map(r => `<li><span><b>${esc(r.what)}</b>${r.asset ? ` on ${esc(r.asset)}` : ''}<span class="sub" style="display:block;margin:0">Ended ${fmtDate(r.date, true)}, ${agoText(-r.days)}</span></span></li>`).join('')}</ul>${late.length > 8 ? `<p class="sub" style="margin:6px 0 0">${late.length - 8} more in the table below.</p>` : ''}</div>` : ''}
      <div class="card"><h3>Next 12 months</h3><div class="lane-wrap"><svg id="lcChart" role="group" aria-label="Renewals over the next 12 months"></svg></div></div>
      ${warrantyCard(m)}
      <div class="filters"><div class="quick" id="lcFilter">${m.types.map((t, i) => `<button type="button" data-lct="${esc(t)}" aria-pressed="${i === 0}">${esc(t)}</button>`).join('')}</div>
        <div class="search" style="flex:1;min-width:200px;margin:0"><input id="lcQ" placeholder="Search what, asset or source" autocomplete="off" aria-label="Search renewals"></div>
        <button type="button" class="btn ghost sm no-print" id="lcIcs" title="Download the next 12 months as a calendar file for Outlook or Google Calendar">Calendar (.ics)</button></div>
      <div class="tw"><table id="lcTable"></table></div>`;
  },
  after(m, ctx) {
    const chip = { 'Expired': 'c-crit', 'Next 90 days': 'c-warn', 'Next 12 months': 'c-gold', 'Later': 'c-none' };
    let type = 'All', q = '', shown = [];
    // One renewal as a drawer item: what it is, where it is, when, and a link to it in Liongard (or Lookup for a device).
    const item = r => ({ t: `${fmtDate(r.date, true)}: ${r.what}`, d: [r.type, r.asset, r.source, r.days < 0 ? agoText(Math.abs(r.days)) : `in ${r.days} days`, r.note].filter(Boolean).join(' · '),
      url: r.ref && LG.system(ctx, r.ref.systemId, r.ref.systemDetailId), page: !r.ref && !/,/.test(r.asset) && !/^Device|Microsoft/.test(r.source) ? 'lookup' : null, q: r.asset,
      sev: r.bucket === 'Expired' ? 'bad' : r.bucket === 'Next 90 days' ? 'warn' : '' });
    // A dot opens the drawer with that renewal first, then anything else within 3 days (dots that close together overlap).
    const openDot = i => {
      const r = shown[i]; if (!r) return;
      const t = Date.parse(r.date + 'T00:00:00Z');
      const near = shown.filter(x => x !== r && Math.abs(Date.parse(x.date + 'T00:00:00Z') - t) <= 3 * 864e5).sort((a, b) => a.date.localeCompare(b.date));
      openDrawer(r.asset || r.what, [`${r.type} · ${fmtDate(r.date, true)}`, near.length ? `and ${near.length} more within 3 days` : ''].filter(Boolean).join(' · '), [r, ...near].map(item), m);
    };
    $('lcChart').addEventListener('click', e => { const c = e.target.closest('[data-i]'); if (c) openDot(+c.dataset.i); });
    $('lcChart').addEventListener('keydown', e => { const c = e.target.closest('[data-i]'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDot(+c.dataset.i); } });
    const draw = () => {
      const rows = m.rows.filter(r => (type === 'All' || r.type === type) && (!q || [r.what, r.asset, r.source, r.note].join(' ').toLowerCase().includes(q)));
      $('lcTable').innerHTML = `<thead><tr><th>Date</th><th>When</th><th>Type</th><th>What</th><th>Asset</th><th>Source</th><th class="no-print">Warranty extension</th></tr></thead><tbody>` +
        rows.map(r => `<tr><td class="num">${fmtDate(r.date, true)}</td><td><span class="chip ${chip[r.bucket]}">${r.days < 0 ? `${agoText(Math.abs(r.days))}` : `${r.days} days`}</span></td><td>${esc(r.type)}</td><td class="wrap"><b>${esc(r.what)}</b>${r.note ? `<div class="sub" style="margin:2px 0 0">${esc(r.note)}</div>` : ''}</td><td class="wrap" data-csv="${esc(r.asset)}">${r.ref ? lgA(LG.system(ctx, r.ref.systemId, r.ref.systemDetailId), esc(r.asset), 'Open in Liongard') : /,/.test(r.asset) || /^Device|Microsoft/.test(r.source) ? esc(r.asset) : pageA('lookup', r.asset, esc(r.asset), 'Everything about this asset (Lookup)')}</td><td class="sub">${toolIcon(r.source)}${esc(r.source)}</td><td class="no-print" data-csv="${r.hosts ? (r.extYears ? `${r.extYears} years` : 'None') : ''}">${r.hosts ? extSelect(r, rows.indexOf(r)) : ''}</td></tr>`).join('') + '</tbody>';
      // Today is today, even when the data is older; a second line shows when the data was collected.
      const now = Date.parse(`${m.today || new Date().toISOString().slice(0, 10)}T00:00:00Z`), from = m.pulledOn ? Date.parse(`${String(m.pulledOn).slice(0, 10)}T00:00:00Z`) : NaN;
      // Drawn at its real width, so the text doesn't scale up on wide screens.
      const W = Math.max(1000, Math.round((($('lcChart') || {}).parentElement || {}).clientWidth || 1000)), L = 20, R = 20, H = 134, start = now - 60 * 864e5, end = now + 365 * 864e5, x = t => L + (t - start) / (end - start) * (W - L - R);
      let g = `<rect x="${L}" y="40" width="${x(now) - L}" height="40" fill="var(--crit)" fill-opacity=".08"/>`;
      const d0 = new Date(start); for (let k = 0; k < 15; k++) { const t = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + k, 1); if (t < start || t > end) continue; const xx = x(t); g += `<line x1="${xx}" x2="${xx}" y1="34" y2="86" stroke="var(--line)"/><text x="${xx + 3}" y="100" font-size="11.5" fill="var(--muted)" font-family="IBM Plex Sans, Arial">${new Date(t).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}</text>`; }
      g += `<line x1="${x(now)}" x2="${x(now)}" y1="22" y2="90" stroke="var(--ink)" stroke-width="1.5"/><text x="${x(now)}" y="16" font-size="12" font-weight="600" fill="var(--ink)" text-anchor="middle" font-family="IBM Plex Sans, Arial">Today</text>`;
      if (from < now) { const fx = Math.max(L, x(from)), off = from < start; g += `<line x1="${fx}" x2="${fx}" y1="34" y2="112" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="4 3"/><text x="${fx}" y="126" font-size="12" fill="var(--muted)" text-anchor="${fx < L + 80 ? 'start' : 'middle'}" font-family="IBM Plex Sans, Arial">${off ? '← ' : ''}Data from ${esc(fmtDate(m.pulledOn, true))}</text>`; }
      shown = rows;
      rows.forEach((r, i) => { const t = Date.parse(r.date + 'T00:00:00Z'); if (t < start || t > end) return; const col = r.bucket === 'Expired' ? 'var(--crit)' : r.bucket === 'Next 90 days' ? 'var(--warn)' : 'var(--gold)';
        const label = `${fmtDate(r.date, true)} · ${r.type}: ${r.what} · ${r.asset}`;
        g += `<circle class="lc-dot" data-i="${i}" tabindex="0" role="button" aria-label="${esc(label)}" cx="${x(t).toFixed(1)}" cy="${60 + ((i % 3) - 1) * 11}" r="7" fill="${col}" stroke="var(--surface)" stroke-width="1.5"><title>${esc(label)} (click for details)</title></circle>`; });
      const svg = $('lcChart'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = g;
    };
    draw();
    // Warranty extensions: saved on this computer, then the page is rebuilt from the cache (no Liongard call).
    const saveExt = async (years, hosts) => {
      try { await window.portal.warrantySet(m.envId || m.environment.ID, years, hosts); $('statusLine').textContent = 'Warranty extension saved.'; if (typeof load === 'function') load(false); else location.reload(); }
      catch (err) { $('statusLine').textContent = `Couldn’t save: ${cleanErr(err)}`; }
    };
    const val = v => (v === '' ? null : +v);
    $('lcExtAll').addEventListener('change', e => saveExt(val(e.target.value)));
    $('lcTable').addEventListener('change', e => { const sel = e.target.closest('[data-ext]'); if (sel && shown[+sel.dataset.ext]) saveExt(val(sel.value), shown[+sel.dataset.ext].hosts); });
    $('lcQ').addEventListener('input', e => { q = e.target.value.trim().toLowerCase(); draw(); });
    $('lcIcs').addEventListener('click', async () => {
      const ics = s => String(s || '').replace(/[\\,;]/g, c => '\\' + c).replace(/[\r\n]+/g, ' ');   // a stray CR or LF would start a new calendar property
      const ev = m.rows.filter(r => r.days >= 0 && r.days <= 365).map((r, i) => ['BEGIN:VEVENT', `UID:lg-ops-${m.environment.ID}-${r.date}-${i}@liongard-ops-portal`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
        `DTSTART;VALUE=DATE:${r.date.replace(/-/g, '')}`, `SUMMARY:${ics(`${m.environment.Name}: ${r.type} \u2013 ${r.what}`)}`, `DESCRIPTION:${ics(`${r.asset}. Source: ${r.source}${r.note ? `. ${r.note}` : ''}`)}`,
        'BEGIN:VALARM', 'TRIGGER:-P30D', 'ACTION:DISPLAY', 'DESCRIPTION:Renewal in 30 days', 'END:VALARM', 'END:VEVENT'].join('\r\n'));
      const content = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Liongard Ops Portal//EN', ...ev, 'END:VCALENDAR'].join('\r\n');
      const saved = await window.portal.exportFile({ name: `${m.environment.Name}-renewals`.replace(/[^\w-]+/g, '-'), ext: 'ics', label: 'Calendar', content });
      if (saved) $('statusLine').textContent = `Saved ${saved}`;
    });
    $('lcFilter').addEventListener('click', e => { const b = e.target.closest('[data-lct]'); if (!b) return; type = b.dataset.lct; [...$('lcFilter').children].forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); });
  },
  how: m => [
    'Warranty extensions: set by you, kept on this computer (warranty-ext.json, in Export and Import). Each device uses its own setting, else this client’s, else the MSP default; the vendor date stays in the note.',
    `POST /api/v2/inventory/device-profiles/query  (Environment ${m.environment.ID})  → WarrantyExpiration, EOLDate, LicenseExpiration, OperatingSystem`,
    'POST /api/v2/dataprints/evaluate/…  SonicWall LicenseStatus · Barracuda SecuritySubscriptions · Meraki LicensingOverview · KnowBe4 AccountInfo',
    'POST /api/v2/dataprints/evaluate/…  Internet Domain/DNS (registration expiry) · TLS/SSL (certificate expiry)',
    'Windows support dates: Microsoft lifecycle (src/main/catalog.js). Rules: src/main/panels/lifecycle.js',
  ].join('\n'),
};

// Warranty extensions. "Default" follows the next level up (device → client → MSP default); "None" overrides it.
const EXT_YEARS = [0, 1, 2, 3, 4, 5];
const yrs = y => (y ? `${y} year${y > 1 ? 's' : ''}` : 'None');
function warrantyCard(m) {
  const w = m.warrantyExt; if (!w || !w.devices) return '';
  const dflt = `MSP default (${w.msp ? yrs(w.msp) : 'none'})`;
  return `<div class="card no-print msp"><h3>Warranty extensions</h3>
    <p class="sub" style="margin-top:0">If you sell extended warranties (often 2 or 3 years), set them here so renewals and the forecast use the extended date. ${w.extended} of ${w.devices} device${w.devices === 1 ? '' : 's'} with a warranty date ${w.extended === 1 ? 'is' : 'are'} extended. Set one line’s devices in the table below; the MSP default is on All clients › Lifecycle forecast.</p>
    <label class="lc-ext">Extend every hardware warranty for ${esc(m.environment.Name)} by
      <select id="lcExtAll"><option value=""${w.client == null ? ' selected' : ''}>${esc(dflt)}</option>${EXT_YEARS.map(y => `<option value="${y}"${w.client === y ? ' selected' : ''}>${yrs(y)}</option>`).join('')}</select></label></div>`;
}
function extSelect(r, i) {
  const own = r.extOwn === 'mixed' ? 'mixed' : r.extOwn;
  return `<select data-ext="${i}" aria-label="Warranty extension for ${esc(r.asset)}">${own === 'mixed' ? '<option value="" selected disabled>Mixed</option>' : ''}<option value=""${own == null ? ' selected' : ''}>Client setting${r.extYears && own == null ? ` (${yrs(r.extYears)})` : ''}</option>${EXT_YEARS.map(y => `<option value="${y}"${own === y ? ' selected' : ''}>${yrs(y)}</option>`).join('')}</select>`;
}
