// Overview: the areas an MSP should look at first for this client, right now. One card per area (threats, identity,
// devices, email, network, backup, renewals, monitoring) with its worst open problem, built from the Action plan's list
// (the same rules and numbers) and Cyber security's coverage, so nothing new is pulled from Liongard.
// An area with no tool of that kind is "Not covered"; one whose data couldn't be read is "Couldn't read", never green.
const actions = require('./actions');
const cyber = require('./cyber');
const email = require('./email');
const network = require('./network');
const inspectors = require('./inspectors');
const { profileOf } = require('../stack-catalog');
const { evidence } = require('../stack');
const { names } = require('../hints');

const AREAS = [
  { key: 'threats', t: 'Threats & alerts', cats: ['Threats', 'Alerts'], page: 'cyber', parts: ['Cyber security'], tiles: ['threats', 'alerts'], ok: 'No active threats or open critical alerts' },
  { key: 'identity', t: 'Identity & access', cats: ['Identity'], page: 'identity', parts: ['Identity & access'], tiles: ['privmfa', 'mfa', 'dark'], ok: 'Everyone checked has MFA, and no leaver or stale account was found' },
  { key: 'devices', t: 'Devices & patching', cats: ['Endpoints'], page: 'coverage', parts: ['Stack coverage'], tiles: ['edr', 'patch', 'encrypt'], ok: 'Every device checked is managed, protected and supported' },
  { key: 'email', t: 'Email & domains', cats: ['Email'], page: 'email', parts: ['Email & domains'], tiles: ['fwd'], ok: 'Domains are protected from spoofing' },
  { key: 'network', t: 'Network & firewalls', cats: ['Network'], page: 'network', parts: ['Network & firmware'], ok: 'No critical findings on the firewalls' },
  { key: 'backup', t: 'Backup', cats: ['Backup'], page: 'coverage', parts: ['Stack coverage', 'Inspector health'], ok: 'No failed or overdue backup jobs reported' },
  { key: 'renewals', t: 'Renewals & licences', cats: ['Renewals', 'Licences'], page: 'lifecycle', parts: ['Lifecycle & renewals'], ok: 'Nothing expired or due in 30 days' },
  { key: 'monitoring', t: 'Liongard monitoring', cats: ['Monitoring'], page: 'inspectors', parts: ['Inspector health'], ok: 'Every inspector is returning data' },
];
const RANK = { critical: 0, high: 1, medium: 2, low: 3 };
const lowT = t => t.toLowerCase().replace(/\bliongard\b/g, 'Liongard');
const who = x => { if (x.cat === 'Network') return '';   // firewall titles already name the device and findings
  const short = v => { v = String(v || '').split(':')[0].replace(/\s*\(.*$/, '').trim(); return v.length > 40 ? `${v.slice(0, 38)}…` : v; };   // names, not their detail
  const t = [...new Set((x.affected || []).map(a => short(a.t)).filter(Boolean))]; return t.length ? `${t.slice(0, 3).join(', ')}${t.length > 3 ? ` and ${t.length - 3} more` : ''}` : ''; };

function compute(input) {
  const plan = actions.compute(input);
  const isOpen = a => a.status === 'open' || a.status === 'progress' || a.status === 'ticketed';
  const open = plan.actions.filter(isOpen);
  const extra = { pulledOn: input.pulledOn, asOf: input.asOf, stack: input.stack, msp: input.msp, coveragePolicy: input.coveragePolicy, policy: input.coveragePolicy, thresholds: input.thresholds };
  const ok = r => r && !r.error;
  const safe = (fn, raw) => { try { return ok(raw) ? fn({ ...raw, ...extra }) : null; } catch { return null; } };
  const cy = ok(input.cy) ? safe(cyber.compute, { ...input.cy, id: input.id || input.cy.id, cov: input.cov || input.cy.cov, mail: input.mail || input.cy.mail, insp: input.insp || input.cy.insp }) : null;
  const em = safe(email.compute, input.mail), net = safe(network.compute, input.net);
  const tile = k => cy && cy.posture.find(p => p.key === k);
  const blind = t => cy && (cy.cover.find(c => c.t === t) || {}).status === 'Blind';
  // backup coverage doesn't depend on Cyber security loading. Without it, read the client's
  // launchpoints (Inspector health) for a backup tool; with neither, the area is "Couldn't read", never "Looks fine".
  const ih = safe(inspectors.compute, input.insp);
  const backupTools = ih ? ih.rows.filter(r => r.health !== 'Inactive' && (profileOf(r.inspector, r.category).caps || []).includes('backup')) : null;
  const backupNone = cy ? !!blind('T1490') : backupTools ? !backupTools.length : null;
  // No tool of this kind for the client (and nothing found), so a quiet area isn't an all-clear.
  const notCovered = {
    threats: (tile('threats') || {}).notCovered,
    identity: ['privmfa', 'mfa'].every(k => (tile(k) || {}).notCovered),
    devices: (tile('edr') || {}).notCovered,
    email: em ? !em.domains.length && (tile('fwd') || {}).notCovered : false,
    network: net ? !net.cards.length : false,
    backup: backupNone,
  };

  // The evidence rule: "Looks fine" only when the area's own tools were read and are current. gap[key] says why not.
  const st = input.stack, quietTools = (pick, opt) => { if (!st) return ''; const e = evidence(st, pick, opt); return e.none || e.ok || !e.why ? '' : `Not checked: ${e.why}`; };
  const quietNet = net ? net.cards.filter(c => c.quiet) : [];
  const life = plan.missing.includes('Lifecycle & renewals') ? null : input.life;
  const bkE = plan.backup && plan.backup.evidence, bkO = plan.backup && plan.backup.overdueEvidence;
  const bkWhy = bkE && !bkE.ok && !bkE.none ? bkE.why : bkO && !bkO.ok && !bkO.none ? `whether any backup is overdue. ${bkO.why.charAt(0).toUpperCase()}${bkO.why.slice(1)}` : '';
  const gap = {
    email: em && !em.domains.length ? 'Not checked: no domains were read for this client' : quietTools(s => /Domain & DNS/.test(s.role || '')),
    network: quietNet.length ? `Not checked: ${quietNet.length} of ${net.cards.length} network device${net.cards.length === 1 ? '' : 's'} didn’t return current data (${names(quietNet.map(c => c.site || c.name), 2)})` : '',
    backup: bkWhy ? `Not checked: ${bkWhy}` : '',
    renewals: life && !(st && st.metricCount) ? 'Not checked: renewal dates come from Liongard’s metrics, and none were read' : '',
    monitoring: ih && !ih.rows.length ? 'Not checked: no inspectors were found for this client' : '',
  };
  // What "Backup looks fine" may claim: only the tools and servers that were really checked.
  const cov = cy || !plan.missing.includes('Stack coverage') ? safe(require('./coverage').compute, input.cov) : null;
  const need = cov ? cov.rows.filter(r => !r.stale && (r.required || []).includes('backup')) : [], got = need.filter(r => r.tools.backup === 'ok').length;
  const bkOk = bkE && bkE.ok && bkO.ok ? `No failed or overdue backup jobs reported by ${names(plan.backup.evidence.current, 3)}${need.length ? `, and ${got} of ${need.length} device${need.length === 1 ? '' : 's'} the policy covers ${got === 1 ? 'is' : 'are'} in a backup tool` : ''}` : '';

  // Network titles name the firewall ("Fix FW-01 (Head office): …"): a device name, so the board gets the findings
  // only, and opens the client's Action plan unfiltered for them. `search` pre-fills that page's search box.
  const slim = x => x.cat === 'Network' ? `Fix firewall findings: ${String(x.title).split('): ').slice(1).join('): ') || 'see the Action plan'}` : x.title;
  const areas = AREAS.map(a => {
    const mine = open.filter(x => a.cats.includes(x.cat)).sort((x, y) => RANK[x.risk] - RANK[y.risk] || y.count - x.count);
    // Couldn't read: the area's pages failed, or one of its Cyber security checks couldn't be made (not "not covered").
    const unreadTiles = (a.tiles || []).map(tile).filter(t => t && t.unknown && !t.notCovered);
    // An area whose checks come from Cyber security tiles can't be judged when that part failed, and an area whose
    // coverage couldn't be worked out at all (notCovered null) is unread, not fine.
    const unread = a.parts.every(p => plan.missing.includes(p)) || (!notCovered[a.key] && unreadTiles.length > 0)
      || (!cy && (a.tiles || []).length > 0) || notCovered[a.key] === null || (!notCovered[a.key] && !!gap[a.key]);
    const n = r => mine.filter(x => x.risk === r).length;
    const worst = mine[0];
    const state = mine.length ? (n('critical') || n('high') ? 'act' : 'review')
      : unread ? 'unknown' : notCovered[a.key] ? 'none' : 'ok';
    return {
      key: a.key, t: a.t, page: a.page, state, count: mine.length, critical: n('critical'), high: n('high'),
      headline: worst ? worst.title : state === 'unknown' ? (unreadTiles[0] ? `${unreadTiles[0].title}: ${unreadTiles[0].detail.replace(/^N/, 'n')}` : gap[a.key] || 'Couldn’t read this area from Liongard') : state === 'none' ? 'Not covered: no tool of this kind is connected for this client' : a.key === 'backup' && bkOk ? bkOk : a.ok,
      why: worst ? worst.why : '',
      // Problems found, but part of the area couldn't be checked: the card can say so without changing its state.
      gap: worst && unread ? (unreadTiles[0] ? unreadTiles[0].detail : gap[a.key] || '') : '',
      // Who or what it affects, in words: the Identity card named people; now every card names
      // the accounts, devices, domains, alerts or items behind its problems. Not on the All clients board (board stays slim).
      who: worst ? who(worst) : '',
      top: mine.slice(0, 3).map(x => ({ title: x.title, risk: x.risk, page: x.page, count: x.count, who: who(x) })),
      cats: a.cats,
      // For the All clients board: the same headline and top items, with firewall names left out.
      board: { headline: worst ? slim(worst) : null, top: mine.slice(0, 3).map(x => ({ title: slim(x), risk: x.risk, count: x.count })) },
    };
  });
  const STATE_ORDER = { act: 0, review: 1, unknown: 2, none: 3, ok: 4 };
  areas.sort((x, y) => STATE_ORDER[x.state] - STATE_ORDER[y.state] || y.critical - x.critical || y.high - x.high || y.count - x.count);

  const by = s => areas.filter(a => a.state === s);
  const first = [...open].sort((x, y) => RANK[x.risk] - RANK[y.risk] || (y.quickWin - x.quickWin) || y.count - x.count).slice(0, 5)
    .map(x => ({ title: x.title, risk: x.risk, why: x.why, page: x.page, owner: x.owner, effort: x.effortLabel, quickWin: x.quickWin, area: (AREAS.find(a => a.cats.includes(x.cat)) || {}).t || x.cat }));

  // For the All clients board: the open actions in a slim shape (no affected people or devices) and what's coming due.
  // The Overview page itself ignores both; computing them here avoids a second Action plan per client.
  const areaOf = x => (AREAS.find(a => a.cats.includes(x.cat)) || {}).key || 'other';
  const queue = open.map(x => ({ key: x.key, title: slim(x), search: x.cat === 'Network' ? '' : x.title, risk: x.risk, score: x.score, count: x.count, cat: x.cat, area: areaOf(x), page: x.page, status: x.status, quickWin: !!x.quickWin,
    owner: x.owner, ticket: x.ticket || '', assignee: ((input.statuses || {})[x.key] || {}).owner || '' }));   // owner: the team; assignee: the person set in the Risk Queue
  return {
    environment: input.environment, pulledOn: plan.pulledOn, source: input.source, areas, first, missing: plan.missing, queue, due: plan.due || [], dates: plan.dates || [],
    kpis: [
      { k: 'Act now', v: by('act').length, s: by('act').length ? by('act').map(a => a.t).join(', ') : 'No area has critical or high-risk problems', sev: by('act').length ? 'bad' : 'ok' },
      { k: 'To review', v: by('review').length, s: by('review').length ? by('review').map(a => a.t).join(', ') : 'Nothing medium or low open', sev: by('review').length ? 'warn' : 'ok' },
      { k: 'Not covered', v: by('none').length, s: by('none').length ? by('none').map(a => a.t).join(', ') : by('unknown').length ? `Every area has a tool, but ${by('unknown').length} couldn’t be checked: ${by('unknown').map(a => a.t).join(', ')}` : 'Every area has a tool reporting', sev: by('none').length || by('unknown').length ? 'none' : 'ok' },   // S1: not covered is neutral slate (dashed), not amber
      { k: 'Looks fine', v: by('ok').length, s: by('ok').length ? by('ok').map(a => a.t).join(', ') : 'No area is clear yet', sev: 'info' },
    ],
    // An executive overview, not a list the cards below repeat: where the client stands,
    // then the top three things to do this month, each with why it matters and who or what it affects.
    summary: [
      by('act').length ? `${plan.reasons.length ? `${cyber.cap1(cyber.joinAnd(plan.reasons.slice(0, 2)))}. ` : ''}${by('act').length} area${by('act').length > 1 ? 's need' : ' needs'} action now (${by('act').map(a => lowT(a.t)).join(', ')})${by('review').length ? `; ${by('review').length} to review (${by('review').map(a => lowT(a.t)).join(', ')})` : ''}.` : open.length ? `Nothing critical or high-risk is open${by('review').length ? `; ${by('review').length} area${by('review').length > 1 ? 's' : ''} to review (${by('review').map(a => lowT(a.t)).join(', ')})` : ''}.` : 'Nothing to fix from the data Liongard has for this client.',
      ...first.slice(0, 3).map((x, i) => { const w = who(open.find(o => o.title === x.title) || {}); return `${i + 1}. ${x.title}${w && !x.title.includes(w) ? ` (${w})` : ''}. ${x.why}`; }),
      by('none').length ? `Not covered by Liongard, so a quiet result isn’t an all-clear: ${by('none').map(a => lowT(a.t)).join(', ')}.` : '',
      by('unknown').length ? `Couldn’t check: ${by('unknown').map(a => `${lowT(a.t)} (${a.headline.replace(/^(.*?: )?not checked: |^Not checked: /i, '')})`).join('; ')}.` : '',
    ].filter(Boolean),
  };
}

// Built from the same parts as the Action plan (and assembled from their caches when they're all there).
module.exports = { id: 'overview', usesStack: true, partsOnly: true, collect: actions.collect, compute, AREAS };
