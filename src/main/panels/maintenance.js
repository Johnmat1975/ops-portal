// Monthly maintenance: the checks an MSP runs for a client every month, on one page, in the order of a maintenance visit
//Every number comes
// from the page that owns it (Identity, Cyber security, Stack coverage, Licences, Lifecycle, Inspector health), computed
// from the same data and rules, so nothing new is pulled from Liongard and nothing here can disagree with those pages.
// Each check says what the problem is, who or what it affects and what to do; monitoring gaps are kept apart from
// problems; a part that couldn't be read says so and is never shown as fine.
const actions = require('./actions');
const overview = require('./overview');
const cyber = require('./cyber');
const identity = require('./identity');
const coverage = require('./coverage');
const licences = require('./licences');
const lifecycle = require('./lifecycle');
const inspectors = require('./inspectors');
const { names } = require('../hints');
// Lower-case a heading for use mid-sentence, keeping acronyms (MFA, EDR, OS) and Liongard's name as they are.
const lower = t => String(t).replace(/\b([A-Z])([a-z]+)/g, (w, a, b) => w === 'Liongard' ? w : a.toLowerCase() + b);

const SEC = [
  { key: 'identity', t: 'Identity & access', page: 'identity' },
  { key: 'security', t: 'Security exposure', page: 'cyber' },
  { key: 'devices', t: 'Devices & coverage', page: 'coverage' },
  { key: 'licences', t: 'Licences', page: 'licences' },
  { key: 'renewals', t: 'Renewals', page: 'lifecycle' },
  { key: 'monitoring', t: 'Liongard monitoring', page: 'inspectors' },
];

function compute(input) {
  const P = input.pulledOn;
  const extra = { pulledOn: P, asOf: input.asOf, stack: input.stack, msp: input.msp, coveragePolicy: input.coveragePolicy, policy: input.coveragePolicy, thresholds: input.thresholds };
  const ok = r => r && !r.error;
  const safe = (fn, raw) => { try { return ok(raw) ? fn({ ...raw, ...extra }) : null; } catch { return null; } };
  const id = safe(identity.compute, input.id), cov = safe(coverage.compute, input.cov), ih = safe(inspectors.compute, input.insp);
  const lic = safe(licences.compute, input.lic), life = safe(lifecycle.compute, input.life);
  const cy = ok(input.cy) ? safe(cyber.compute, { ...input.cy, id: input.id || input.cy.id, cov: input.cov || input.cy.cov, mail: input.mail || input.cy.mail, insp: input.insp || input.cy.insp }) : null;
  const ov = (() => { try { return overview.compute(input); } catch { return null; } })();

  // A check: one line of the maintenance report. sev: bad | warn | ok | gap (monitoring gap) | none (couldn't read / not covered).
  const check = (key, t, count, sev, detail, items = [], page = '', todo = '') => ({ key, t, count, sev: count === null ? 'none' : count ? sev : 'ok', detail, items: items.slice(0, 200), page, todo: count ? todo : '' });
  const kpi = (m, k) => m && (m.kpis || []).find(x => x.k === k || x.k.startsWith(k));
  const sections = SEC.map(s => ({ ...s, checks: [], gaps: [], bars: null, read: true }));
  const sec = k => sections.find(s => s.key === k);
  const cantRead = (k, what) => { const s = sec(k); s.read = false; s.note = `Couldn’t read ${what} from Liongard. Refresh to try again.`; };

  // ---------- Identity & access ----------
  if (id) {
    const G = k => ((id.groups || []).find(g => g.key === k) || {}).items || [];
    const it = list => list.map(i => ({ t: i.t, d: i.d || '' }));
    const mfa = kpi(id, 'MFA everywhere');
    const s = sec('identity');
    s.stat = mfa ? { k: 'MFA everywhere', v: mfa.v, s: mfa.s } : null;
    // users without MFA come from Identity itself (the same people Cyber security lists), so a
    // Cyber security part that failed to load can't turn this into "0". No MFA source at all is "not covered", not 0.
    const admins = G('adminmfa');
    const mfaTile = cy && cy.posture.find(p => p.key === 'mfa');
    const users = id.mfa && Array.isArray(id.mfa.users) && !(mfaTile && mfaTile.notCovered)
      ? id.rows.filter(r => id.mfa.users.includes(r.id)).map(r => ({ t: r.name, sub: (r.mfaMissingIn || []).length ? `No MFA in ${r.mfaMissingIn.join(', ')}` : r.email, identityId: r.id }))
      : null;
    s.checks.push(check('adminmfa', 'Admins without MFA', admins.length, 'bad', admins.length ? names(admins.map(i => i.t)) : 'Every admin has MFA', it(admins), 'identity', 'Enforce MFA on these admin accounts first.'));
    if (users === null) s.gaps.push({ t: 'Users without MFA', d: mfaTile && mfaTile.notCovered ? mfaTile.detail : 'Couldn’t work out MFA for users from the identity data.' });
    else s.checks.push(check('usermfa', 'Users without MFA', users.length, 'warn', users.length ? names(users.map(i => i.t)) : 'Every user Liongard can check has MFA', it(users.map(i => ({ t: i.t, d: i.sub }))), 'identity', 'Enrol these users in MFA, or record why not.'));
    const leavers = G('leavers');
    s.checks.push(check('leavers', 'Leavers still in other tools', leavers.length, 'bad', leavers.length ? names(leavers.map(i => i.t)) : 'No disabled account is still active elsewhere', it(leavers), 'identity', 'Remove these accounts from every tool listed.'));
    const stale = G('stale');
    s.checks.push(check('stale', `Accounts unused for ${id.staleDays || 90}+ days`, stale.length, 'warn', stale.length ? names(stale.map(i => i.t)) : 'No stale accounts', it(stale), 'identity', 'Confirm with the client, then disable them.'));
    const bypass = G('bypass');
    s.checks.push(check('bypass', 'Duo bypass codes and enrolment gaps', (kpi(id, 'Duo bypass codes') || {}).s === 'No Duo inspector' ? null : bypass.length, 'warn', bypass.length ? names(bypass.map(i => i.t)) : 'None', it(bypass), 'identity', 'Delete bypass codes nobody needs; finish enrolment.'));
    const noData = (id.kpis || []).find(k => k.k === 'MFA everywhere');
    const nd = noData && /(\d+) with no MFA data/.exec(noData.s || '');
    if (nd) s.gaps.push({ t: `${nd[1]} people have no MFA data in Liongard`, d: 'Their MFA can’t be checked. Connect or fix the inspector that reports MFA for them.' });
  } else cantRead('identity', 'identity data');

  // ---------- Security exposure ----------
  if (cy) {
    const s = sec('security');
    const KEYS = ['threats', 'fwd', 'edr', 'patch', 'encrypt', 'alerts', 'dark'];   // MFA is under Identity, EDR also under Devices
    for (const k of KEYS) {
      const p = cy.posture.find(x => x.key === k); if (!p) continue;
      if (p.unknown) { s.gaps.push({ t: p.title, d: p.detail }); continue; }
      s.checks.push(check(k, p.title, p.count, p.sev === 'ok' ? 'warn' : p.sev, p.detail, p.items.map(i => ({ t: i.t, d: i.sub || '' })), p.page));
    }
    const recent = cy.recent || [];
    // Changes that weren't read are a gap, never a quiet week.
    if (cy.chgRead === false) s.gaps.push({ t: 'Security-relevant changes in the last 7 days', d: 'Not checked: the change list couldn’t be read from Liongard.' });
    else s.checks.push(check('changes', 'Security-relevant changes in the last 7 days', recent.length, recent.some(r => r.conf === 'Strong') ? 'bad' : 'warn',
      recent.length ? `${recent.filter(r => r.conf === 'Strong').length} strong match${recent.filter(r => r.conf === 'Strong').length === 1 ? '' : 'es'}: ${names(recent.map(r => `${r.system}: ${String(r.name).replace(/^[^|:]+[|:]\s*/, '')}`), 3)}` : 'A quiet week',
      recent.map(r => ({ t: `${r.system}: ${String(r.name).replace(/^[^|:]+[|:]\s*/, '')}`, d: `${String(r.at).slice(0, 10)} · ${r.conf}${r.note ? ` · ${r.note}` : ''}` })), 'cyber', 'Confirm each change was planned; investigate any that weren’t.'));
    const blind = cy.posture.find(p => p.key === 'blind');
    if (blind && blind.count) s.gaps.push({ t: `${blind.count} security tool${blind.count > 1 ? 's' : ''} not reporting to Liongard`, d: blind.detail, items: blind.items.map(i => ({ t: i.t, d: i.sub || '' })) });
  } else cantRead('security', 'the security checks');

  // ---------- Devices & coverage ----------
  if (cov) {
    const s = sec('devices');
    const K = k => kpi(cov, k);
    s.stats = ['Active endpoints', 'Meet coverage policy', 'No EDR / AV', 'Not managed', 'Out of support OS'].map(K).filter(Boolean).map(k => ({ k: k.k, v: k.v, s: k.s, sev: k.sev }));
    s.bars = (cov.catCoverage || []).filter(c => c.count || c.tools.length).map(c => ({ label: c.label, tools: c.tools, ws: c.ws, srv: c.srv }));
    s.policy = cov.policy || null;
    for (const a of cov.align || []) s.checks.push(check(`align-${a.t}`, a.t, a.hosts.length, a.sev === 'bad' ? 'bad' : 'warn', a.hosts.length ? `${a.d}. ${names(a.hosts, 6)}` : a.d, a.hosts.map(h => ({ t: h })), 'coverage'));
    const eos = cov.rows.filter(r => r.eos && !r.stale && (r.kind === 'Server' || r.kind === 'Workstation'));
    s.checks.push(check('eos', 'Out-of-support operating systems', eos.length, 'bad', eos.length ? names(eos.map(r => `${r.host} (${r.os})`)) : 'Every active endpoint is on a supported OS', eos.map(r => ({ t: r.host, d: r.os })), 'coverage', 'Upgrade or replace these devices.'));
    const um = (cov.unmanaged || []).filter(r => !r.stale);
    s.checks.push(check('unmanaged', 'Devices with no RMM, EDR or agent', um.length, 'bad', um.length ? names(um.map(r => r.host), 6) : 'Every active device is managed', um.map(r => ({ t: r.host, d: r.os || '' })), 'coverage', 'Bring them under management, or confirm they’re retired.'));
    // noDeviceData is a list (always truthy). "No device data" only when there's no inventory at
    // all, or every tool category is silent; otherwise name the categories whose tools don't report devices.
    const silentCats = cov.noDeviceData || [];
    if (!(cov.rows || []).length || (silentCats.length && silentCats.length === (cov.cats || []).length)) s.gaps.push({ t: 'No device data', d: 'Liongard has no device inventory for this client, so coverage can’t be checked.' });
    else for (const c of silentCats) s.gaps.push({ t: `${c.label}: no device data`, d: `${names(c.tools)} ${c.tools.length === 1 ? 'doesn’t' : 'don’t'} list devices in Liongard, so ${lower(c.label)} on each device can’t be checked.` });
  } else cantRead('devices', 'device coverage');

  // ---------- Licences ----------
  if (lic) {
    const s = sec('licences');
    const spare = (lic.subs || []).filter(x => x.buy != null && typeof x.use === 'number' && x.buy > x.use && x.sev !== 'none');
    const spareN = spare.reduce((n, x) => n + (x.buy - x.use), 0);
    s.checks.push(check('spare', 'Spare paid seats', spareN, 'warn', spare.length ? spare.map(x => `${x.buy - x.use} ${x.product}`).join(', ') : 'No spare paid seats', spare.map(x => ({ t: x.product, d: `${x.use} of ${x.buy} used · ${x.buy - x.use} spare` })), 'licences', 'Cut the spare seats at renewal, or assign them.'));
    // The same people as the Licences page flags: someone active in Microsoft 365 can still hold a seat they've never used, so
    // this counts unused seats, not inactive people.
    const idle = (lic.dormant || []).filter(r => r.verdict === 'bad');
    s.checks.push(check('idle', 'People holding a seat they don’t use', idle.length, 'warn', idle.length ? names(idle.map(r => r.name)) : 'Every seat is in use', idle.map(r => ({ t: r.name, d: r.reason || (r.licences || []).join(', ') })), 'licences', 'Reclaim or reassign these seats, or get them used.'));
    const acts = lic.actions || [];
    s.checks.push(check('licacts', 'Licence changes to make', acts.length, acts.some(a => a.sev === 'bad') ? 'bad' : 'warn', acts.length ? acts.slice(0, 3).map(a => a.a).join(' ') : 'Nothing to change', acts.map(a => ({ t: a.a, d: a.b || '' })), 'licences'));
  } else cantRead('licences', 'licence data');

  // ---------- Renewals ----------
  if (life) {
    const s = sec('renewals');
    const row = r => ({ t: `${r.what.split(':')[0]}${r.asset ? ` · ${r.asset}` : ''}`, d: `${r.date} · ${r.type} · ${r.source}` });
    const exp = (life.rows || []).filter(r => r.bucket === 'Expired' && r.days > -730);
    const due = (life.rows || []).filter(r => r.bucket === 'Next 90 days');
    s.checks.push(check('expired', 'Expired', exp.length, 'bad', exp.length ? names(exp.map(r => `${r.what.split(':')[0]} (${r.date})`), 3) : 'Nothing has expired', exp.map(row), 'lifecycle', 'Renew, replace or record why not.'));
    s.checks.push(check('due90', 'Due in the next 90 days', due.length, 'warn', due.length ? names(due.map(r => `${r.what.split(':')[0]} (${r.date})`), 3) : 'Nothing due in the next 90 days', due.map(row), 'lifecycle', 'Quote these renewals now.'));
    const hw = (life.summary || []).find(l => /^Hardware support:/.test(l));
    if (hw && /have none/.test(hw)) s.gaps.push({ t: 'Hardware with no support date in Liongard', d: hw.replace(/^Hardware support:\s*/, '') });
  } else cantRead('renewals', 'renewal dates');

  // ---------- Liongard monitoring ----------
  if (ih) {
    const s = sec('monitoring');
    const failing = (ih.rows || []).filter(r => r.health === 'Failing');
    s.checks.push(check('failing', 'Inspectors failing', failing.length, 'warn', failing.length ? names(failing.map(r => r.name)) : 'Every inspector is returning data', failing.map(r => ({ t: r.name, d: `${r.inspector}${r.why ? ` · ${r.why}` : ''}` })), 'inspectors', 'Fix these so next month’s checks are complete.'));
    // the same "stale" as Inspector health (unscheduled launchpoints included), plus its own
    // "not scheduled" check, so this page can't say "None" while Inspector health lists them.
    const F = inspectors.freshness;
    const stale = (ih.rows || []).filter(F.stale);
    s.checks.push(check('stale', 'Inspectors with out-of-date data', stale.length, 'warn', stale.length ? names(stale.map(r => r.name)) : 'None', stale.map(r => ({ t: r.name, d: `${r.inspector} · ${r.unscheduled ? 'not on a schedule · ' : ''}last good data ${r.days != null ? `${r.days} days ago` : 'never'}` })), 'inspectors', 'Run these inspectors and fix whatever stopped them, so this month’s checks use current data.'));
    const unsched = (ih.rows || []).filter(F.unscheduled);
    s.checks.push(check('unscheduled', 'Inspectors not scheduled', unsched.length, 'warn', unsched.length ? `${unsched.length} only update when someone runs them by hand: ${names(unsched.map(r => r.name))}` : 'Every launchpoint runs on a schedule', unsched.map(r => ({ t: r.name, d: `${r.inspector} · last good data ${r.days != null ? `${r.days} days ago` : 'never'}` })), 'inspectors', 'Set them to run daily in Liongard.'));
  } else cantRead('monitoring', 'inspector health');

  // Areas the MSP's Overview says aren't covered by any tool (backup, for example): said once, never shown as fine.
  const notCovered = ov ? ov.areas.filter(a => a.state === 'none').map(a => a.t) : [];

  for (const s of sections) {
    const open = s.checks.filter(c => c.count);
    s.state = !s.read ? 'unknown' : open.some(c => c.sev === 'bad') ? 'act' : open.length ? 'review' : 'ok';
    s.open = open.length;
  }
  const act = sections.filter(s => s.state === 'act'), rev = sections.filter(s => s.state === 'review');
  // The visit is this month's, whatever month the data is from: ticks belong to the day you do the work.
  const dataMonth = String(P || new Date().toISOString()).slice(0, 7), month = String(input.asOf || P || new Date().toISOString()).slice(0, 7);
  // What a client sees (PDF and Present) leaves out Liongard monitoring: that's the MSP's own housekeeping.
  const forClient = s => s.key !== 'monitoring', tally = (list, sev) => list.reduce((n, s) => n + s.checks.filter(c => c.count && c.sev === sev).length, 0);
  const actC = act.filter(forClient), revC = rev.filter(forClient);
  return {
    environment: input.environment, pulledOn: P, source: input.source, month, dataMonth, sections, notCovered,
    missing: sections.filter(s => !s.read).map(s => s.t),
    kpis: [
      { k: 'Checks run', v: sections.reduce((n, s) => n + s.checks.filter(c => c.count !== null).length, 0), s: `Across ${sections.filter(s => s.read).length} areas`, sev: 'info' },
      { k: 'Need action', v: sections.reduce((n, s) => n + s.checks.filter(c => c.count && c.sev === 'bad').length, 0), s: act.length ? act.map(s => s.t).join(', ') : 'Nothing urgent', sev: act.length ? 'bad' : 'ok', pv: tally(actC, 'bad'), ps: actC.map(s => s.t).join(', ') || 'Nothing urgent' },
      { k: 'To review', v: sections.reduce((n, s) => n + s.checks.filter(c => c.count && c.sev === 'warn').length, 0), s: rev.length ? rev.map(s => s.t).join(', ') : 'Nothing to review', sev: rev.length ? 'warn' : 'ok', pv: tally(revC, 'warn'), ps: revC.map(s => s.t).join(', ') || 'Nothing to review' },
      { k: 'Monitoring gaps', v: sections.reduce((n, s) => n + s.gaps.length, 0) + notCovered.length, s: 'Checks Liongard couldn’t make: not problems', sev: 'none' },
    ],
    summary: [
      actC.length ? `Needs action this month: ${actC.map(s => `${lower(s.t)} (${s.checks.filter(c => c.count && c.sev === 'bad').map(c => lower(c.t)).join(', ')})`).join('; ')}.` : 'Nothing needs urgent action this month.',
      revC.length ? `To review: ${revC.map(s => lower(s.t)).join(', ')}.` : '',
      notCovered.length ? `Not covered by Liongard, so not checked here: ${notCovered.map(t => lower(t)).join(', ')}.` : '',
      sections.some(s => !s.read) ? `Couldn’t read: ${sections.filter(s => !s.read).map(s => lower(s.t)).join(', ')}. Refresh to try again.` : '',
    ].filter(Boolean),
  };
}

// Built from the same parts as the Action plan and Overview, from their caches when they're all there.
module.exports = { id: 'maintenance', usesStack: true, partsOnly: true, collect: actions.collect, compute, SEC };
