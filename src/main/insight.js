// All clients, part two: three views built only from what each client's cached dataprints already say.
//   - Changes you didn't make: security-relevant changes Liongard detected between daily dataprints, classified by the
//     same rules as Cyber security (routine churn, counters and flip-flops set aside);
//   - Doesn't add up: the same person or device seen by two or more systems that disagree (Identity and Stack coverage);
//   - Our standard: the MSP's baseline, each rule checked from the page that already measures it.
// Pure functions, no Electron, no Liongard calls. What crosses to the board has no person, email or device names: counts,
// inspector names and change types only. The names are read per client, on demand, by detail() (the client's own pages
// show the same names).
const changes = require('./panels/changes');
const { delta, classify, markHistory } = require('./panels/cyber');

const DRIFT_DAYS = 30;
// What each ATT&CK technique means for an MSP, in plain words, and how urgent a new one is.
const TECH = {
  'T1114.003': ['New mail forwarding rule', 'crit'],
  'T1564.008': ['New mailbox rule that hides or deletes mail', 'crit'],
  'T1556.006': ['MFA weakened or bypassed', 'crit'],
  'T1556.009': ['Conditional access changed', 'crit'],
  'T1098': ['Admin accounts or roles changed', 'high'],
  'T1098.001': ['New API key or token', 'high'],
  'T1136.001': ['New local account', 'high'],
  'T1136.002': ['New domain account', 'high'],
  'T1136.003': ['New cloud account', 'high'],
  'T1199': ['New guest or external access', 'high'],
  'T1133': ['New way in from the internet', 'high'],
  'T1686.002': ['Firewall protection changed', 'high'],
  'T1686.003': ['Host firewall turned off', 'high'],
  'T1686': ['Firewall turned off', 'high'],
  'T1685': ['Endpoint protection or logging turned off', 'high'],
  'T1584.001': ['Domain registrar or name servers changed', 'high'],
  'T1684.002': ['Mail authentication weakened', 'high'],
  'T1021.001': ['Remote Desktop turned on', 'high'],
  'T1021.004': ['SSH remote login turned on', 'high'],
  'T1021.005': ['Screen sharing turned on', 'high'],
  'T1078.001': ['Built-in admin or guest account enabled', 'high'],
  'T1110': ['Password or lockout rules weakened', 'high'],
  'T1484.001': ['Group Policy edited', 'med'],
  'T1669': ['Wi-Fi without strong encryption', 'med'],
  'T1689': ['Old TLS version enabled', 'med'],
};
const SEV_ORDER = { crit: 0, high: 1, med: 2 };
const BETTER = /^(Forwarding removed|MFA now enforced|Mailbox rule removed)/;
// "Microsoft 365 | Global Administrators" → "Global Administrators" (a metric name, never a value).
const metricOf = name => String(name || '').replace(/^[^|:]+[|:]\s*/, '').replace(/\s*\|\s*/g, ': ').slice(0, 120);

// Every security-relevant change in the last DRIFT_DAYS days, newest first. `raw` is the client's cached Change pulse
// pull ({detections, pulledOn}). Nothing here names a person, device or value.
function drift(raw, { now = Date.now(), days = DRIFT_DAYS } = {}) {
  if (!raw || raw.error || !Array.isArray(raw.detections)) return null;
  const P = raw.pulledOn || new Date(now).toISOString();
  const page = changes.compute({ ...raw, pulledOn: P });
  const routine = new Set(page.routineSources);
  const since = now - days * 864e5;
  const dets = raw.detections.map(d => { const full = changes.diffText(d.patch || [], true); return { ...d, source: d.system || d.inspector, fullBefore: full.before, fullAfter: full.after, delta: delta(d.patch || []) }; })
    .filter(d => !routine.has(`${d.source}: ${d.name}`) && !/count$|asset count|total .*count/i.test(d.name))
    .map(d => ({ ...d, level: undefined, label: undefined, ...classify(d) }))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  markHistory(dets);
  const out = [];
  for (const d of dets) {
    if (d.noise && !(d.noise === 'flipflop' && d.conf === 'Strong')) continue;
    if (!(Date.parse(d.at) >= since)) continue;
    const base = { id: d.id, at: d.at, inspector: d.inspector || 'Unknown', metric: metricOf(d.name), added: d.delta.added.length, removed: d.delta.removed.length, changed: d.delta.changed.length };
    if (d.conf === 'Defensive' && BETTER.test(d.note || '')) { out.push({ ...base, title: d.note.split(':')[0], sev: 'better', tech: [] }); continue; }
    if (!['Strong', 'Partial'].includes(d.conf)) continue;
    const known = (d.tech || []).filter(t => TECH[t]);
    if (!known.length) continue;
    const worst = known.sort((a, b) => SEV_ORDER[TECH[a][1]] - SEV_ORDER[TECH[b][1]])[0];
    // The rule's own reading wins where it knows the direction (an admin vs a user without MFA, a new vs a removed policy).
    const sev = SEV_ORDER[d.level] != null ? d.level : TECH[worst][1];
    out.push({ ...base, title: d.label || TECH[worst][0], sev, tech: known, flipped: !!d.flipped });
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)) || (+b.id - +a.id));
}

// One change in full (before and after, with values), for the detail panel. Read for one client, on demand.
function driftDetail(raw, id) {
  const d = raw && Array.isArray(raw.detections) ? raw.detections.find(x => String(x.id) === String(id)) : null;
  if (!d) return null;
  const full = changes.diffText(d.patch || [], true);
  const x = { ...d, source: d.system || d.inspector, fullBefore: full.before, fullAfter: full.after, delta: delta(d.patch || []) };
  const c = classify(x);
  return { id: d.id, at: d.at, inspector: d.inspector, system: d.system, name: d.name, systemId: d.systemId, systemDetailId: d.systemDetailId, note: c.note || '',
    added: x.delta.added.slice(0, 20), removed: x.delta.removed.slice(0, 20), changed: x.delta.changed.slice(0, 12).map(k => ({ key: k.key, from: String(k.from), to: String(k.to) })),
    more: Math.max(0, x.delta.added.length - 20) + Math.max(0, x.delta.removed.length - 20) };
}

// ---------- Doesn't add up ----------
const MISMATCH = [
  { key: 'leavers', t: 'Leavers still active elsewhere', sev: 'crit', page: 'identity', why: 'Disabled in the directory or Microsoft 365 (so they have left), but still in another system.', match: 'Matched on email and username across systems.' },
  { key: 'adminmfa', t: 'Admins with MFA in some places only', sev: 'high', page: 'identity', why: 'Admin accounts that have MFA in one system but not in another, where an attacker can still sign in with a password.', match: 'Matched on email and username across systems.' },
  { key: 'noedr', t: 'In the RMM, but no EDR', sev: 'high', page: 'coverage', why: 'The RMM manages these devices, but no EDR or antivirus tool reports them.', match: 'Matched on hostname.' },
  { key: 'nobackup', t: 'Servers with no backup', sev: 'high', page: 'coverage', why: 'Servers the coverage policy says need backup, that no backup tool reports.', match: 'Matched on hostname.' },
  { key: 'notrmm', t: 'Protected, but not in the RMM', sev: 'med', page: 'coverage', why: 'An EDR or antivirus tool reports these devices, but no RMM manages them, so they miss patches and scripts.', match: 'Matched on hostname.' },
  { key: 'licence', t: 'Licences nobody uses', sev: 'med', page: 'licences', why: 'Licences on accounts that are disabled, stale or shared. Counts only: prices aren’t in the dataprints.', match: 'From the identity data (licences, account state and last sign-in).' },
];
const alignHosts = (cov, re) => { const a = cov && (cov.align || []).find(x => re.test(x.t)); return a ? a.hosts : null; };
const adminMfaGap = id => (id.rows || []).filter(r => r.enabled && (r.privileged || (r.admin || []).length) && r.mfaMissingIn.length && ['YES', 'PARTIAL'].includes(r.mfa));   // MFA somewhere, missing somewhere else
// Leavers can only be seen when two or more identity systems report: disabled in one, still active in another.
const idSystems = id => new Set((id.rows || []).flatMap(r => r.sources || [])).size;
const srvNoBackup = cov => (cov.rows || []).filter(r => !r.stale && r.kind === 'Server' && (r.missing || []).includes('backup'));
// Counts per category, or null where the systems to compare aren't there for this client (never a false zero).
function mismatches({ id, cov }) {
  const okId = id && !id.error && Array.isArray(id.rows), okCov = cov && !cov.error && Array.isArray(cov.rows);
  const grp = k => okId ? ((id.groups || []).find(g => g.key === k) || { items: [] }).items.length : null;
  const hasCat = k => okCov && (cov.cats || []).some(c => c.key === k);
  const n = {
    leavers: okId && idSystems(id) >= 2 ? grp('leavers') : null,
    adminmfa: okId ? adminMfaGap(id).length : null,
    noedr: okCov ? (alignHosts(cov, /no EDR/) || null) && alignHosts(cov, /no EDR/).length : null,
    nobackup: hasCat('backup') ? srvNoBackup(cov).length : null,
    notrmm: okCov ? (alignHosts(cov, /not in the RMM/) || null) && alignHosts(cov, /not in the RMM/).length : null,
    licence: grp('licence'),
  };
  for (const k of Object.keys(n)) if (n[k] === undefined || n[k] === false) n[k] = null;
  return n;
}
// The rows behind one category, with names, for one client.
function mismatchDetail(kind, { id, cov }) {
  const rowsById = new Map(((id && id.rows) || []).map(r => [r.id, r]));
  const devCells = r => [
    { k: 'RMM', v: r.rmm && r.rmm.length ? r.rmm.map(x => x.name).join(', ') : 'Not found', s: r.rmm && r.rmm.length ? 'good' : 'bad' },
    { k: 'EDR / AV', v: r.protection === 'edr' ? 'Reported' : r.tools && r.tools.edr === 'warn' ? 'Not confirmed' : 'Not found', s: r.protection === 'edr' ? 'good' : r.tools && r.tools.edr === 'warn' ? 'plain' : 'bad' },
    { k: 'Backup', v: r.backups && r.backups.length ? r.backups.map(x => x.name).join(', ') : 'Not found', s: r.backups && r.backups.length ? 'good' : r.required && r.required.includes('backup') ? 'bad' : 'plain' },
    { k: 'Last seen', v: r.seenDays == null ? 'Not recorded' : r.seenDays === 0 ? 'Today' : `${r.seenDays} day${r.seenDays === 1 ? '' : 's'} ago`, s: 'plain' },
  ];
  const hostRows = hosts => ((cov && cov.rows) || []).filter(r => hosts.includes(r.host)).map(r => ({ who: r.host, sub: r.os || r.kind, cells: devCells(r), deviceId: r.id }));
  switch (kind) {
    case 'leavers': return (id.rows || []).filter(r => !r.enabled && r.otherAccess.length).map(r => ({ who: r.name, sub: r.email || '', identityId: r.id,
      cells: [...(r.disabledIn.length ? r.disabledIn : ['Directory']).map(s => ({ k: s, v: 'Disabled', s: 'good' })), ...r.otherAccess.map(s => ({ k: s, v: 'Still there', s: 'bad' }))] }));
    case 'adminmfa': return adminMfaGap(id).map(r => ({ who: r.name, sub: r.email || '', identityId: r.id,
      // Liongard's reconciled MFA status, then the systems where it's missing. Other systems the account is in aren't
      // listed as "MFA on": many (training, DNS filtering…) have no MFA setting at all.
      cells: [{ k: 'Liongard MFA status', v: r.mfa === 'YES' ? 'MFA on' : 'Partly on', s: 'good' }, ...r.mfaMissingIn.map(s => ({ k: s, v: 'No MFA', s: 'bad' }))] }));
    case 'noedr': return hostRows(alignHosts(cov, /no EDR/) || []);
    case 'notrmm': return hostRows(alignHosts(cov, /not in the RMM/) || []);
    case 'nobackup': return srvNoBackup(cov).map(r => ({ who: r.host, sub: r.os || 'Server', cells: devCells(r), deviceId: r.id }));
    case 'licence': return (((id.groups || []).find(g => g.key === 'licence') || {}).items || []).map(i => { const r = rowsById.get(i.identityId) || {};
      return { who: i.t, sub: r.email || '', identityId: i.identityId, cells: [{ k: 'Why', v: i.d, s: 'bad' }, { k: 'Last sign-in', v: r.days == null ? 'Not recorded' : `${r.days} days ago`, s: 'plain' }] }; });
    default: return [];
  }
}

// ---------- Our standard ----------
// Each rule names the page (and so the dataprints) that measures it. `pct` rules take a target percentage; the others
// pass at zero. A rule with nothing to measure it is "Can't check", never a pass.
const RULES = [
  { id: 'mfa', t: 'MFA for every user', short: 'MFA users', src: 'Identity: Microsoft 365, Active Directory, Duo', pct: true, target: 100 },
  { id: 'adminmfa', t: 'MFA for every admin', short: 'Admin MFA', src: 'Identity: every system with admin accounts', target: 0 },
  { id: 'leavers', t: 'No leaver keeps access anywhere', short: 'Leavers', src: 'Identity: directory, Microsoft 365 and every other tool', target: 0 },
  { id: 'edr', t: 'EDR or antivirus on every device', short: 'EDR', src: 'Stack coverage: EDR / AV and RMM device lists', pct: true, target: 100 },
  { id: 'backup', t: 'Every server reported by a backup tool', short: 'Server backup', src: 'Stack coverage: backup tools’ device lists', pct: true, target: 100 },
  { id: 'patch', t: 'No failed or missing patches', short: 'Patching', src: 'Cyber security: RMM and Windows agent metrics', target: 0 },
  { id: 'encrypt', t: 'Disk encryption on', short: 'Encryption', src: 'Cyber security: BitLocker and RMM metrics', target: 0 },
  { id: 'os', t: 'No out-of-support operating systems', short: 'Supported OS', src: 'Stack coverage: device OS versions', target: 0 },
  { id: 'dmarc', t: 'DMARC enforced on sending domains', short: 'DMARC', src: 'Email & domain security: DNS records', pct: true, target: 100 },
  { id: 'fresh', t: 'Every inspector returning data', short: 'Fresh data', src: 'Inspector health', target: 0 },
];
// The saved standard ({rules: {id: {on, target}}}) merged over the defaults; unknown or bad values are ignored.
function standardRules(saved) {
  const s = (saved && saved.rules) || {};
  return RULES.map(r => { const x = s[r.id] || {}; const t = Number.isFinite(+x.target) ? Math.max(0, Math.min(r.pct ? 100 : 1000, Math.round(+x.target))) : r.target;
    return { ...r, on: x.on !== false, target: t }; });
}
const kpi = (m, name) => { const k = m && !m.error && (m.kpis || []).find(x => x.k === name); return k ? k.v : undefined; };
const numOf = v => typeof v === 'number' ? v : /^\d+%?$/.test(String(v)) ? parseInt(v, 10) : null;
function measure(rule, { id, cov, cy, em, insp }) {
  const okId = id && !id.error && Array.isArray(id.rows), okCov = cov && !cov.error && Array.isArray(cov.rows);
  const tile = k => cy && !cy.error && (cy.posture || []).find(p => p.key === k);
  const cat = k => okCov && (cov.catCoverage || []).find(c => c.key === k);
  switch (rule.id) {
    case 'mfa': { const v = numOf(kpi(id, 'MFA everywhere')); return v == null ? null : { v, text: `${v}%` }; }
    case 'adminmfa': { const v = numOf(kpi(id, 'Admins without MFA')); return v == null ? null : { v, text: v ? `${v} without` : 'All have MFA' }; }
    case 'leavers': { if (!okId || idSystems(id) < 2) return null; const v = numOf(kpi(id, 'Leavers with access')); return v == null ? null : { v, text: v ? `${v} still in` : 'None' }; }
    case 'edr': { const c = cat('edr'); return c && c.all != null ? { v: c.all, text: `${c.all}%` } : null; }
    case 'backup': { const c = cat('backup'); return c && c.srv != null ? { v: c.srv, text: `${c.srv}% of servers` } : null; }
    case 'patch': case 'encrypt': { const t = tile(rule.id); if (!t || t.unknown || t.count == null) return null; return { v: t.count, text: t.count ? `${t.count} system${t.count === 1 ? '' : 's'}` : 'None' }; }
    case 'os': { if (!okCov || !numOf(kpi(cov, 'Active endpoints'))) return null; const v = numOf(kpi(cov, 'Out of support OS')); return v == null ? null : { v, text: v ? `${v} old` : 'None' }; }
    case 'dmarc': { if (!em || em.error || !Array.isArray(em.domains)) return null; const send = em.domains.filter(d => d.sends);
      if (!send.length) return null; const ok = send.filter(d => d.policy === 'reject' || d.policy === 'quarantine').length; const v = Math.round(ok / send.length * 100);
      return { v, text: ok === send.length ? `${ok} of ${send.length}` : `${send.length - ok} not enforced` }; }
    case 'fresh': { if (!insp || insp.error || !Array.isArray(insp.rows) || !insp.rows.length) return null; const v = insp.rows.filter(r => r.health === 'Failing' || r.health === 'Stale').length;
      return { v, text: v ? `${v} not reporting` : 'All fresh' }; }
    default: return null;
  }
}
// Pass, close (a percentage within 10 points of the target) or miss; null where it can't be checked.
function judge(rule, m) {
  if (!m) return 'none';
  if (rule.pct) return m.v >= rule.target ? 'pass' : m.v >= rule.target - 10 ? 'near' : 'fail';
  return m.v <= rule.target ? 'pass' : 'fail';   // a count rule (admins without MFA, leavers…) has no "close"
}
// A client is only scored when enough of the standard can be checked: with 2 of 10 rules measurable, 100% would say
// far more than the data does. Below that it reads "Too little data", is left out of the portfolio score and can't
// "meet" the standard. (MIN_CHECKED, or every rule that's switched on if fewer are.)
const MIN_CHECKED = 6;
function standard(models, rules) {
  const cells = rules.filter(r => r.on).map(r => { const m = measure(r, models); return { id: r.id, state: judge(r, m), text: m ? m.text : 'Can’t check', v: m ? m.v : null }; });
  const ev = cells.filter(c => c.state !== 'none');
  const need = Math.min(MIN_CHECKED, cells.length);
  const thin = ev.length > 0 && ev.length < need;
  const score = ev.length && !thin ? Math.round((ev.filter(c => c.state === 'pass').length + ev.filter(c => c.state === 'near').length * 0.5) / ev.length * 100) : null;
  return { cells, score, checked: ev.length, of: cells.length, need, thin, none: cells.length - ev.length };
}

// The day's score for each client, one entry per dataprint day (so an unchanged cache doesn't add points), 120 kept.
function rollHistory(hist, envId, day, score) {
  if (score == null || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return hist;
  const list = (hist[envId] || []).filter(x => x.d !== day).concat({ d: day, s: score }).sort((a, b) => a.d.localeCompare(b.d)).slice(-120);
  return { ...hist, [envId]: list };
}

// The board: every loaded client's drift, mismatches and standard, plus the portfolio totals. `clients` are
// clientSummary()s carrying `insight` ({drift, mismatch, standard}); `acks` is {envId: [change ids marked expected]}.
// `seen` is {envId: [change ids]} from the last visit's snapshot: a change is new when its ID wasn't there. A client
// with no record of what was seen (new to the board, or an older snapshot) falls back to the change's own date.
function board({ clients, since, seen = {}, acks = {}, history = {}, rules, now = Date.now() }) {
  const loaded = clients.filter(c => c.status === 'loaded' && c.insight).sort((a, b) => String(a.name).localeCompare(String(b.name)) || a.envId - b.envId);
  const sinceT = Date.parse(since) || 0;
  const changesOut = [];
  for (const c of loaded) {
    const was = Array.isArray(seen[c.envId]) ? new Set(seen[c.envId].map(String)) : null;
    for (const d of c.insight.drift || []) changesOut.push({ ...d, envId: c.envId, client: c.name, isNew: was ? !was.has(String(d.id)) : Date.parse(d.at) > sinceT, expected: (acks[c.envId] || []).map(String).includes(String(d.id)), stale: c.stale });
  }
  changesOut.sort((a, b) => (a.sev === 'better') - (b.sev === 'better') || (SEV_ORDER[a.sev] ?? 3) - (SEV_ORDER[b.sev] ?? 3) || String(b.at).localeCompare(String(a.at)) || a.envId - b.envId);
  const mm = MISMATCH.map(def => {
    const per = loaded.map(c => ({ envId: c.envId, client: c.name, n: (c.insight.mismatch || {})[def.key] })).filter(x => x.n != null);
    const hit = per.filter(x => x.n > 0).sort((a, b) => b.n - a.n || String(a.client).localeCompare(String(b.client)));
    return { ...def, n: hit.reduce((s, x) => s + x.n, 0), clients: hit, checked: per.length, cantCheck: loaded.length - per.length };
  });
  const on = rules.filter(r => r.on);
  const rows = loaded.map(c => {
    const st = c.insight.standard;
    const h = (history[c.envId] || []).filter(x => Date.parse(x.d) >= now - 90 * 864e5);
    return { envId: c.envId, client: c.name, score: st.score, cells: st.cells, checked: st.checked, of: st.of, need: st.need, thin: !!st.thin, none: st.none, stale: c.stale, pulledOn: c.pulledOn,
      trend: h, delta: h.length > 1 ? h[h.length - 1].s - h[0].s : null, since: h.length ? h[0].d : null };
  }).sort((a, b) => (a.score == null) - (b.score == null) || (a.score - b.score) || (b.checked - a.checked) || String(a.client).localeCompare(String(b.client)) || a.envId - b.envId);
  const scored = rows.filter(r => r.score != null);
  const missedBy = on.map(r => ({ id: r.id, t: r.t, n: rows.filter(x => (x.cells.find(c => c.id === r.id) || {}).state === 'fail').length })).sort((a, b) => b.n - a.n);
  return {
    since, now: new Date(now).toISOString(), clients: loaded.length,
    changes: changesOut,
    mismatch: mm,
    standard: { rules: on.map(r => ({ id: r.id, t: r.t, short: r.short, src: r.src, pct: !!r.pct, target: r.target })), rows,
      portfolio: scored.length ? Math.round(scored.reduce((s, r) => s + r.score, 0) / scored.length) : null,
      meet: scored.filter(r => r.score >= 90).length, scored: scored.length, mostMissed: missedBy[0] && missedBy[0].n ? missedBy[0] : null,
      cantCheck: rows.reduce((s, r) => s + r.none, 0), thin: rows.filter(r => r.thin).length, minChecked: MIN_CHECKED },
  };
}

module.exports = { MIN_CHECKED, drift, driftDetail, mismatches, mismatchDetail, standard, standardRules, rollHistory, board, MISMATCH, RULES, TECH, DRIFT_DAYS };
