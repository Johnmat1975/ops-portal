// Overview view: where to start for this client. "Start here" (the top open problems across every area), then one card
// per area, worst first, each with its state, worst problem and a way into the page and the Action plan.
// Area states: Not covered is neutral dashed slate, never amber; Couldn't read is crimson. Risk chips use riskChip.
const OV_STATE = { act: ['c-crit', 'Act now', 'var(--crit)', ''], review: ['c-warn', 'Review', 'var(--warn)', ''], ok: ['c-ok', 'Looks fine', 'var(--ok)', ''], none: ['c-nc', 'Not covered', 'var(--none)', 'st-none'], unknown: ['c-blind', 'Couldn’t read', 'var(--blind)', 'st-blind'] };
const OV_PAGE = Object.fromEntries(GROUPS.flatMap(g => g.items).map(x => [x.id, x.t]));   // the menu's own words
// What a client sees, in PDFs and in Present: Liongard monitoring is the MSP's own plumbing, so its card, its "Start here" rows
// and its name in the tiles stay on the team's screen only. Links (→) do nothing on paper and are screen-only too. An area whose data
// couldn't be read prints as "Not assessed" (data-print-text: swapped in while printing and presenting).
const OV_INTERNAL = a => a.key === 'monitoring' || a.page === 'inspectors';
const OV_NOT_ASSESSED = 'Not assessed this time: the data for this area wasn’t available when this report was made.';
const OV_KPI_STATE = { 'Act now': 'act', 'To review': 'review', 'Not covered': 'none', 'Looks fine': 'ok' };
function ovKpis(m) {
  return m.kpis.map(k => {
    const st = OV_KPI_STATE[k.k], all = st ? m.areas.filter(a => a.state === st) : [], client = all.filter(a => !OV_INTERNAL(a));
    if (client.length === all.length) return kpiStrip([k]);
    const empty = { act: 'No area has critical or high-risk problems', review: 'Nothing medium or low open', none: 'Every area has a tool reporting', ok: 'No area is clear yet' }[st];
    const s2 = client.length ? client.map(a => a.t).join(', ') : empty;
    return kpiStrip([{ ...k, pv: String(client.length), ps: s2 }]);
  }).join('');
}
const ovArea = s => m => m.areas.filter(a => a.state === s).map(a => ({ t: a.t, d: a.headline, page: a.page, sev: s === 'act' ? 'bad' : s === 'review' ? 'warn' : '' }));

window.VIEWS.overview = {
  title: 'Overview',
  intro: 'The areas that need attention for this client right now, worst first. A quiet area only counts as fine when a tool actually checks it.',
  kpiItems: { 'Act now': ovArea('act'), 'To review': ovArea('review'), 'Not covered': ovArea('none'), 'Looks fine': ovArea('ok') },
  render(m) {
    const card = a => { const [chip, label, col, st] = OV_STATE[a.state];
      const unk = a.state === 'unknown', word = unk && /^Not checked/i.test(a.headline) ? 'Not checked' : label;   // read, but too old to rely on
      return `<div class="card ov-card ${st}${OV_INTERNAL(a) ? ' msp no-print' : ''}" id="ov-${esc(a.key)}" data-hide-id="area:${esc(a.key)}" data-hide-label="${esc(a.t)}" style="--ov:${col}">
        <div class="ov-h"><h3>${esc(a.t)}</h3><span class="chip ${chip}"${unk ? ' data-print-text="Not assessed"' : ''}>${word}</span></div>
        ${a.count ? `<p class="ov-n">${a.critical ? `<b class="crit">${a.critical} critical</b>` : ''}${a.critical && a.high ? ' · ' : ''}${a.high ? `<b class="warn">${a.high} high</b>` : ''}${(a.critical || a.high) && a.count - a.critical - a.high ? ' · ' : ''}${a.count - a.critical - a.high ? `${a.count - a.critical - a.high} ${a.critical || a.high ? 'more' : 'medium or low'}` : ''}</p>` : ''}
        <p class="ov-head"${unk ? ` data-print-text="${esc(OV_NOT_ASSESSED)}"` : ''}>${esc(a.headline)}</p>
        ${a.who && !a.headline.includes(a.who) ? `<p class="ov-who">${esc(a.who)}</p>` : ''}
        ${a.top.length > 1 ? `<ul class="plain ov-top">${a.top.slice(1).map(x => `<li><span>${riskChip(x.risk)} ${esc(x.title)}${x.who && !x.title.includes(x.who) ? `<span class="ov-who">${esc(x.who)}</span>` : ''}</span></li>`).join('')}</ul>` : ''}
        ${a.gap ? `<p class="sub ov-gap" data-print-text="Part of this area wasn’t assessed this time.">${esc(/^not checked/i.test(a.gap) ? a.gap : `Part not checked: ${a.gap}`)}</p>` : ''}
        <div class="ov-go no-print">${pageA(a.page, '', `${esc(OV_PAGE[a.page] || a.page)} →`, `Open ${OV_PAGE[a.page] || a.page}`)}${a.count ? pageA('actions', a.cats[0], `${a.count} in the Action plan →`, 'Open the Action plan, filtered to this area') : ''}</div>
      </div>`; };
    // Status band: verdict, the health strip (chrome.js paintRibbon fills #ribbon), the four tiles, then Do first
    // (the top open problems, each with its page) and About this data. Screen only, except the tiles.
    const fixes = m.first.slice(0, 4).map(x => ({ t: x.title, why: x.area, msp: `${x.owner} · ${x.effort}`, page: x.page, label: OV_PAGE[x.page] || x.page,
      sev: x.risk === 'critical' || x.risk === 'high' ? 'bad' : 'warn', noPrint: x.page === 'inspectors' || x.area === 'Liongard monitoring' }));
    const unread = m.areas.some(a => a.state === 'unknown') || m.missing.length > 0;   // something wasn't read: no "nothing to fix", no all clear
    // How many areas, in the same numbers as the tiles: the client's leave our own monitoring out.
    const counts = l => { const a = l.filter(x => x.state === 'act').length, r = l.filter(x => x.state === 'review').length; return a || r ? `${[a && `${a} area${a === 1 ? ' needs' : 's need'} action now`, r && `${r} ${a ? '' : `area${r === 1 ? '' : 's'} `}to review`].filter(Boolean).join(', ')}.` : ''; };
    const rest = counts(m.areas), restC = counts(m.areas.filter(a => !OV_INTERNAL(a))) || 'Nothing needs action.';
    const band = statusBand(m, { hub: true, ribbon: true, ...(rest ? { rest, restC } : {}), ...(unread && bandTone(m.kpis) === 'ok' ? { tone: '' } : {}), kpis: ovKpis(m), fixes, noFixes: 'Nothing open. Every problem Liongard found for this client is fixed, accepted or not applicable.',
      doFoot: `<p class="sub sb-foot no-print">${pageA('actions', '', `${m.first.length > 4 ? `${m.first.length - 4} more, and ` : ''}everything to fix with owners, effort and ticket text: Action plan →`)}</p>` });
    return `
      ${band}
      <h3>By area</h3>
      <div class="ov-grid">${m.areas.map(card).join('')}</div>
      ${m.missing.length ? `<p class="sub" data-print-text="${esc(m.missing.filter(x => x !== 'Inspector health').length ? `Not assessed in this report: ${m.missing.filter(x => x !== 'Inspector health').join(', ')}.` : '')}">Not included because the data couldn’t be read: ${esc(m.missing.join(', '))}.</p>` : ''}`;
  },
  how: () => [
    'Built from the same rules and data as the Action plan (the same open problems, statuses and risk) and Cyber security’s coverage (which areas have a tool).',
    'Area state: Act now = a critical or high open problem; Review = only medium or low; Not covered = no tool of that kind; Couldn’t read = its data failed; Looks fine = checked and clear.',
    'In a PDF for the client, Liongard monitoring (your own inspectors) and the links to other pages are left out, and an area that couldn’t be read prints as “Not assessed”.',
    'Rules: src/main/panels/overview.js',
  ].join('\n'),
};
