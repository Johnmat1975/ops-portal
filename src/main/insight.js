// All clients, part two: three views built only from what each client's cached dataprints already say.
//   - Changes you didn't make: security-relevant changes Liongard detected between daily dataprints, classified by the
//     same rules as Cyber security (routine churn, counters and flip-flops set aside);
//   - Doesn't add up: the same person or device seen by two or more systems that disagree (Identity and Stack coverage);
//   - Our standard: the MSP's baseline, each rule checked from the page that already measures it.
// Pure functions, no Electron, no Liongard calls. What crosses to the board has no person, email or device names: counts,
// inspector names and change types only. The names are read per client, on demand, by detail (the client's own pages
// show the same names).
const changes = require('./panels/changes');
const { delta, classify, markHistory, isGuarded } = require('./panels/cyber');
const { profileOf } = require('./stack-catalog');

const DRIFT_DAYS = 30;
const STALE_DAYS = 7;   // the same limit as portfolio.js: older client data can't vouch for a zero or a tick
const dayText = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); };

// ---------- Evidence ----------
// The evidence rule: a zero or a tick counts only when a tool that would show the problem has reported on schedule.
// `insp` is the client's Inspector health model. Endpoint agents (one per PC) are left out: a laptop that's switched off
// isn't a gap in what the client's security tools report.
const AGENT = /^(Windows (Workstation|Server)|macOS|Linux)\b/i;
const live = insp => (insp && !insp.error && Array.isArray(insp.rows) ? insp.rows.filter(r => r.health !== 'Inactive') : null);
const isCurrent = r => r.health === 'Fresh' || r.health === 'Due';
const withCap = (rows, caps) => rows.filter(r => (profileOf(r.inspector, r.category).caps || []).some(c => caps.includes(c)));
const quietText = rows => { const by = new Map(); for (const r of rows) if (!by.has(r.inspector) || String(r.lastGood || '') > String(by.get(r.inspector) || '')) by.set(r.inspector, r.lastGood || null);
  const [[name, at] = []] = [...by].sort((a, b) => String(b[1] || '').localeCompare(String(a[1] || '')) || String(a[0]).localeCompare(String(b[0])));
  return !name ? '' : `${name} ${at ? `hasn’t reported since ${dayText(at)}` : 'has never reported'}${by.size > 1 ? ` (and ${by.size - 1} more)` : ''}`; };
// Why a clean result for these capabilities can't be trusted, or '' when it can. `min`: how many tools must be current.
function notCurrent(insp, caps, min = 1) {
  const rows = live(insp);
  if (!rows) return 'Inspector health couldn’t be read';
  const mine = withCap(rows, caps), ok = new Set(mine.filter(isCurrent).map(r => r.inspector));
  if (ok.size >= min) return '';
  const quiet = mine.filter(r => !isCurrent(r) && !ok.has(r.inspector));
  return quiet.length ? quietText(quiet) : 'No tool that shows this is reporting';
}
// What the change list can vouch for at one client: up to when, and which security tools have gone quiet.
const CHANGE_CAPS = ['identity', 'email', 'security', 'network'];
function changeEvidence(raw, insp) {
  if (!raw || raw.error || !Array.isArray(raw.detections)) return { ok: false, to: null, quiet: '', all: true };
  const rows = live(insp), mine = rows && withCap(rows, CHANGE_CAPS).filter(r => !AGENT.test(r.inspector));
  const quiet = mine ? mine.filter(r => !isCurrent(r)) : [];
  return { ok: true, to: raw.pulledOn || null, quiet: !mine ? 'Inspector health couldn’t be read' : quietText(quiet), all: !!mine && !!mine.length && quiet.length === mine.length };
}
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

// Every security-relevant change in the DRIFT_DAYS days up to the data's own date (not today: with older data, "the last
// 30 days" would be days nobody looked at), newest first. `raw` is the client's cached Change pulse pull ({detections,
// pulledOn}). Nothing here names a person, device or value.
function drift(raw, { now, days = DRIFT_DAYS } = {}) {
  if (!raw || raw.error || !Array.isArray(raw.detections)) return null;
  if (now == null) now = Date.parse(raw.pulledOn) || Date.now();
  const P = raw.pulledOn || new Date(now).toISOString();
  const page = changes.compute({ ...raw, pulledOn: P });
  const routine = new Set(page.routineSources);
  const since = now - days * 864e5;
  const dets = raw.detections.map(d => { const full = changes.diffText(d.patch || [], true); return { ...d, source: d.system || d.inspector, fullBefore: full.before, fullAfter: full.after, delta: delta(d.patch || []) }; })
    .filter(d => !/count$|asset count|total .*count/i.test(d.name))
    .map(d => ({ ...d, level: undefined, label: undefined, ...classify(d) }))
    .filter(d => isGuarded(d) || !routine.has(`${d.source}: ${d.name}`))   // daily churn, but never a protection that changed
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  markHistory(dets);
  const out = [];
  for (const d of dets) {
    if (d.collapsed) continue;   // one row stands for a setting that keeps flipping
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
  { key: 'leavers', t: 'Leavers still active elsewhere', sev: 'high', page: 'identity', why: 'Disabled in the directory or Microsoft 365 (so they have left), but still in another system.', match: 'Matched on email and username across systems.' },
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
// The tools whose silence would hide each mismatch: [capabilities, how many different tools have to be current].
const MM_NEED = { leavers: [[['identity'], 2]], adminmfa: [[['identity'], 1]], noedr: [[['security'], 1], [['management'], 1]], nobackup: [[['backup'], 1]], notrmm: [[['security'], 1], [['management'], 1]], licence: [[['identity'], 1]] };
// Counts per category, or null where the systems to compare aren't there for this client, or found nothing while the
// tools that would show it weren't reporting (never a false zero). With no `insp` given at all, only the first applies.
function mismatches({ id, cov, insp }) {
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
  if (insp !== undefined) for (const k of Object.keys(n)) if (n[k] === 0 && MM_NEED[k].some(([caps, min]) => notCurrent(insp, caps, min))) n[k] = null;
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
// pass at zero. A rule with nothing to measure it is "Not checked", never a pass. `crit`: missing it is Critical on the
// Action plan too, so it's the only kind of miss shown in red.
const RULES = [
  { id: 'mfa', t: 'MFA for every user', short: 'MFA users', src: 'Identity: Microsoft 365, Active Directory, Duo', pct: true, target: 100 },
  { id: 'adminmfa', t: 'MFA for every admin', short: 'Admin MFA', src: 'Identity: every system with admin accounts', target: 0, crit: true },
  { id: 'leavers', t: 'No leaver keeps access anywhere', short: 'Leavers', src: 'Identity: directory, Microsoft 365 and every other tool', target: 0 },
  { id: 'edr', t: 'EDR or antivirus on every device', short: 'EDR', src: 'Stack coverage: EDR / AV and RMM device lists', pct: true, target: 100 },
  { id: 'backup', t: 'Every server reported by a backup tool', short: 'Server backup', src: 'Stack coverage: backup tools’ device lists', pct: true, target: 100 },
  { id: 'patch', t: 'No failed or missing patches', short: 'Patching', src: 'Cyber security: RMM and Windows agent metrics', target: 0 },
  { id: 'encrypt', t: 'Disk encryption on', short: 'Encryption', src: 'Cyber security: BitLocker and RMM metrics', target: 0 },
  { id: 'os', t: 'No out-of-support operating systems', short: 'Supported OS', src: 'Stack coverage: device OS versions', target: 0 },
  { id: 'dmarc', t: 'DMARC enforced on sending domains', short: 'DMARC', src: 'Email & domains: DNS records', pct: true, target: 100 },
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
// The tools each rule is read from: a rule is only met when one of them is still reporting.
const RULE_NEED = { mfa: [['identity'], 1], adminmfa: [['identity'], 1], leavers: [['identity'], 2], edr: [['security'], 1], backup: [['backup'], 1], patch: [['management'], 1], encrypt: [['management', 'security'], 1], os: [['management', 'security', 'monitoring'], 1], dmarc: [['email'], 1] };
// A client is only scored when enough of the standard can be checked: with 2 of 10 rules measurable, 100% would say
// far more than the data does. Below that it reads "Too little data", is left out of the portfolio score and can't
// "meet" the standard. (MIN_CHECKED, or every rule that's switched on if fewer are.)
const MIN_CHECKED = 6;
function standard(models, rules) {
  const cells = rules.filter(r => r.on).map(r => { const m = measure(r, models), state = judge(r, m);
    const why = state === 'pass' && models.insp !== undefined && RULE_NEED[r.id] ? notCurrent(models.insp, ...RULE_NEED[r.id]) : '';
    if (why) return { id: r.id, state: 'none', text: 'Not checked', why: `Not checked: ${why}. Last known: ${m.text}`, v: null };
    return { id: r.id, state, text: m ? m.text : 'Not checked', v: m ? m.v : null, ...(state === 'fail' && r.crit ? { crit: true } : {}) }; });
  const ev = cells.filter(c => c.state !== 'none');
  const need = Math.min(MIN_CHECKED, cells.length);
  const thin = ev.length > 0 && ev.length < need;
  const score = ev.length && !thin ? Math.round((ev.filter(c => c.state === 'pass').length + ev.filter(c => c.state === 'near').length * 0.5) / ev.length * 100) : null;
  return { cells, score, checked: ev.length, of: cells.length, need, thin, none: cells.length - ev.length };
}

// Everything the board needs for one client, from its cached pages (main.js clientInsight).
const client = ({ raw, models, rules }) => ({ drift: drift(raw) || [], evidence: changeEvidence(raw, models.insp), mismatch: mismatches(models), standard: standard(models, rules) });

// The day's score for each client, one entry per dataprint day (so an unchanged cache doesn't add points), 120 kept.
function rollHistory(hist, envId, day, score) {
  if (score == null || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return hist;
  const list = (hist[envId] || []).filter(x => x.d !== day).concat({ d: day, s: score }).sort((a, b) => a.d.localeCompare(b.d)).slice(-120);
  return { ...hist, [envId]: list };
}

// The board: every loaded client's drift, mismatches and standard, plus the portfolio totals. `clients` are
// clientSummarys carrying `insight` ({drift, mismatch, standard}); `acks` is {envId: [change ids marked expected]}.
// `seen` is {envId: [change ids]} from the last visit's snapshot: a change is new when its ID wasn't there. A client
// with no record of what was seen (new to the board, or an older snapshot) falls back to the change's own date.
function board({ clients, since, seen = {}, acks = {}, history = {}, rules, now = Date.now(), staleDays = STALE_DAYS }) {
  const loaded = clients.filter(c => c.status === 'loaded' && c.insight).sort((a, b) => String(a.name).localeCompare(String(b.name)) || a.envId - b.envId);
  const sinceT = Date.parse(since) || 0;
  const changesOut = [];
  for (const c of loaded) {
    const was = Array.isArray(seen[c.envId]) ? new Set(seen[c.envId].map(String)) : null;
    for (const d of c.insight.drift || []) changesOut.push({ ...d, envId: c.envId, client: c.name, isNew: was ? !was.has(String(d.id)) : Date.parse(d.at) > sinceT, expected: (acks[c.envId] || []).map(String).includes(String(d.id)), stale: c.stale });
  }
  changesOut.sort((a, b) => (a.sev === 'better') - (b.sev === 'better') || (SEV_ORDER[a.sev] ?? 3) - (SEV_ORDER[b.sev] ?? 3) || String(b.at).localeCompare(String(a.at)) || a.envId - b.envId);
  // How far each client's change data can be trusted: checked (current, every security tool reporting), part (some have
  // gone quiet) or none (out of date, unread, or no security tool reporting). Only "checked" clients make a zero green.
  const old = c => c.stale || !Number.isFinite(Date.parse(c.pulledOn)) || now - Date.parse(c.pulledOn) > (staleDays + 1) * 864e5;
  const coverage = loaded.map(c => {
    const e = c.insight.evidence || { ok: Array.isArray(c.insight.drift), to: c.pulledOn || null, quiet: '', all: false }, to = e.to || c.pulledOn || null;
    const late = !to || old({ ...c, pulledOn: to });
    const state = !e.ok || late || e.all ? 'none' : e.quiet ? 'part' : 'checked';
    const why = !e.ok ? 'Couldn’t read its changes' : late ? `Out of date: its data stops on ${dayText(to) || 'an unknown date'}` : e.quiet;
    return { envId: c.envId, client: c.name, state, to, why };
  });
  const covN = s => coverage.filter(c => c.state === s).length;
  const mm = MISMATCH.map(def => {
    // Something found stays listed however old the data (marked stale); nothing found in old data is "not checked".
    const per = loaded.map(c => ({ envId: c.envId, client: c.name, n: (c.insight.mismatch || {})[def.key], stale: !!c.stale, pulledOn: c.pulledOn || null })).filter(x => x.n != null && (x.n > 0 || !x.stale));
    const hit = per.filter(x => x.n > 0).sort((a, b) => b.n - a.n || String(a.client).localeCompare(String(b.client)));
    return { ...def, n: hit.reduce((s, x) => s + x.n, 0), clients: hit, checked: per.length, cantCheck: loaded.length - per.length };
  });
  const on = rules.filter(r => r.on);
  const rows = loaded.map(c => {
    const st = c.insight.standard;
    const h = (history[c.envId] || []).filter(x => Date.parse(x.d) >= now - 90 * 864e5);
    // Out-of-date data can't show the standard is met now: its ticks read "Not checked" and its score is only a last known one.
    const cells = c.stale ? st.cells.map(x => x.state === 'pass' || x.state === 'near' ? { ...x, state: 'none', text: 'Not checked', why: `Not checked: out-of-date data. Last known: ${x.text}` } : x) : st.cells;
    return { envId: c.envId, client: c.name, score: c.stale ? null : st.score, last: c.stale ? st.score : null, cells, checked: st.checked, of: st.of, need: st.need, thin: !!st.thin, none: st.none, stale: c.stale, pulledOn: c.pulledOn,
      trend: h, delta: h.length > 1 ? h[h.length - 1].s - h[0].s : null, since: h.length ? h[0].d : null };
  }).sort((a, b) => (a.score == null) - (b.score == null) || ((a.score ?? a.last ?? 101) - (b.score ?? b.last ?? 101)) || (b.checked - a.checked) || String(a.client).localeCompare(String(b.client)) || a.envId - b.envId);
  const scored = rows.filter(r => r.score != null);
  const missedBy = on.map(r => ({ id: r.id, t: r.t, crit: !!r.crit, n: rows.filter(x => (x.cells.find(c => c.id === r.id) || {}).state === 'fail').length })).sort((a, b) => b.n - a.n);
  return {
    since, now: new Date(now).toISOString(), clients: loaded.length,
    changes: changesOut, coverage, checked: covN('checked'), part: covN('part'), notChecked: covN('none'), stale: loaded.filter(c => c.stale).length,
    mismatch: mm,
    standard: { rules: on.map(r => ({ id: r.id, t: r.t, short: r.short, src: r.src, pct: !!r.pct, target: r.target, crit: !!r.crit })), rows,
      portfolio: scored.length ? Math.round(scored.reduce((s, r) => s + r.score, 0) / scored.length) : null,
      meet: scored.filter(r => r.score >= 90).length, scored: scored.length, mostMissed: missedBy[0] && missedBy[0].n ? missedBy[0] : null,
      cantCheck: rows.reduce((s, r) => s + r.none, 0), thin: rows.filter(r => r.thin).length, stale: rows.filter(r => r.stale).length, minChecked: MIN_CHECKED },
  };
}

module.exports = { MIN_CHECKED, client, changeEvidence, notCurrent, drift, driftDetail, mismatches, mismatchDetail, standard, standardRules, rollHistory, board, MISMATCH, RULES, TECH, DRIFT_DAYS };
