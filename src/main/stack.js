// The MSP's stack: which inspectors it uses (instance-wide and per client), and the findings, expiry dates and
// versions that Liongard's own metrics give for every one of them. Panels with detailed rules for specific vendors
// add these signals for every other inspector that feeds them, so each page works whatever the client runs.
const { profileOf, CAPABILITIES, capLabel } = require('./stack-catalog');
const { classify, display, shortName, plain, isEmpty, dateIn } = require('./metric-signals');
const { names } = require('./hints');
const inspectorHealth = require('./panels/inspectors');

const ALL = CAPABILITIES.map(c => c.id);
// Bump when the instance profile's shape changes, so a profile saved by an older build is discovered again.
const PROFILE_V = 2;   // v2: enabledEnvs (which clients each inspector is enabled for)
const uniq = rows => [...new Map(rows.map(r => [`${r.n.toLowerCase()}|${r.v}`, r])).values()];
const CORE = ['identity', 'email', 'security', 'management', 'backup', 'network'];
const AGENTS = ['Windows Workstation', 'Windows Server', 'macOS', 'Linux'];
const EDR_ROLES = /EDR|MDR|Antivirus|Backup & protection/;
// What an inspector's metrics talk about, from their names. Used to decide which pages an inspector feeds.
const THEMES = { licences: /licen[cs]|seat|subscription|unassigned/i, expiry: /expir|renew|warranty|end of (life|support)/i, mfa: /\bmfa\b|2fa|two.?factor|multi.?factor/i,
  firmware: /firmware|software version/i, threats: /threat|infect|malware|incident|detection/i, backup: /backup|restore|snapshot|job/i, patching: /patch|update/i };
const themesOf = names => Object.entries(THEMES).filter(([, re]) => names.some(n => re.test(n))).map(([k]) => k);

// What feeds each page. caps = capabilities whose inspectors are relevant; deep = inspectors the page already reads
// with its own rules (their metric findings are left out to avoid saying the same thing twice).
const FEEDS = {
  cyber: { caps: ['security', 'identity', 'network', 'email', 'backup', 'monitoring'], none: true },   // the page's posture section reads every inspector itself
  coverage: { caps: ['security', 'management', 'backup'], deep: AGENTS, match: /device|endpoint|agent|machine|computer|server|workstation|threat|infect|quarantin|offline|stale|check.?in|patch|update|protect|antivirus|edr|backup|restore/i, exclude: /\buser|mfa|2fa|admin|password|polic/i, title: 'Device problems reported by this client’s tools' },
  identity: { caps: ['identity', 'awareness'], deep: ['Duo Security'], title: 'From this client’s identity, MFA and dark-web tools' },
  email: { caps: ['email'], deep: ['Internet Domain/DNS', 'TLS/SSL'], title: 'From this client’s other email and domain tools' },
  compliance: { caps: CORE.concat('awareness'), sev: 'bad', title: 'Control failures reported by this client’s inspectors' },
  licences: { caps: ALL, facts: /licen[cs]|seat|subscription|unassigned|purchased|consumed|assigned/i, match: /licen[cs]|seat|unassigned|subscription|stale and licen/i, deep: ['Microsoft 365', 'KnowBe4', 'Duo Security', 'ThreatLocker', 'NinjaOne', 'CrowdStrike EDR', 'Anthropic', 'Active Directory'], expiries: true, title: 'Licence signals from this client’s other tools' },
  ai: { caps: ['ai'], deep: ['Anthropic', 'OpenAI'], title: 'From this client’s other AI services' },
  network: { caps: ['network', 'monitoring'], none: true },   // the page builds a card for every network device itself
  lifecycle: { caps: ALL, none: true },   // the page merges every inspector's renewal dates itself
  wallboard: { caps: ALL, none: true },   // the wallboard shows problems in its own column
  inspectors: { caps: ALL, none: true }, changes: { caps: ALL, none: true }, lookup: { caps: ALL, none: true }, stack: { caps: ALL, none: true },
  register: { caps: [], none: true },
  actions: { caps: ALL, none: true },
  overview: { caps: ALL, none: true },
  maintenance: { caps: ALL, none: true },
};

// ---------- Instance discovery (runs when the app connects) ----------
async function discoverInstance(api) {
  const [catalog, lps, envs, metrics] = await Promise.all([api.inspectorCatalog(), api.allLaunchpoints(), api.environments(), api.metricCatalog().catch(() => [])]);
  const metricNames = new Map();
  for (const m of metrics) if (m.enabled && m.inspectorId) (metricNames.get(m.inspectorId) || metricNames.set(m.inspectorId, []).get(m.inspectorId)).push(m.name);
  const visible = new Set(envs.map(e => e.ID));
  const byId = new Map();
  for (const l of lps) {
    const envId = (l.Environment && l.Environment.ID) || l.EnvironmentID;
    if (!visible.has(envId) || !l.Inspector) continue;
    const k = l.Inspector.ID;
    const r = byId.get(k) || { id: k, alias: l.Inspector.Alias, envs: new Set(), enabledEnvs: new Set(), launchpoints: 0, enabled: 0 };
    r.envs.add(envId); r.launchpoints++; if (l.Enabled !== false) { r.enabled++; r.enabledEnvs.add(envId); }
    byId.set(k, r);
  }
  const cat = new Map(catalog.map(i => [i.ID, i]));
  const inUse = [...byId.values()].map(r => {
    const c = cat.get(r.id) || {};
    const p = profileOf(r.alias, c.InspectorCategory);
    const names = metricNames.get(r.id) || [];
    return { id: r.id, alias: r.alias, category: c.InspectorCategory || '', status: c.PublishedStatus || '', caps: p.caps, role: p.role, known: p.known,
      envs: [...r.envs], enabledEnvs: [...r.enabledEnvs], launchpoints: r.launchpoints, enabled: r.enabled, metrics: names.length, themes: themesOf(names) };
  }).sort((a, b) => b.envs.length - a.envs.length || a.alias.localeCompare(b.alias));
  return { v: PROFILE_V, pulledOn: new Date().toISOString(), environments: envs.length, catalogue: catalog.length, metricCatalogue: metrics.length, inUse,
    // Each inspector's icon (Liongard's static image host), for the pages to show next to tool names.
    icons: catalog.map(i => ({ alias: i.Alias, url: i.Icon || i.Logo })).filter(x => x.alias && x.url),
    notUsed: catalog.filter(i => !byId.has(i.ID) && !i.RetiredOn).map(i => ({ id: i.ID, alias: i.Alias, status: i.PublishedStatus, caps: profileOf(i.Alias, i.InspectorCategory).caps })) };
}

// Which of a client's inspectors feed each page (for the launcher cards). Only inspectors with an enabled launchpoint
// for THIS client count.
// Order is by relevance to the page: the inspectors it reads with its own rules first, then by its capability order.
function pageFeeds(profile, envId) {
  const here = (profile.inUse || []).filter(i => Array.isArray(i.enabledEnvs) ? i.enabledEnvs.includes(+envId) : i.envs.includes(+envId) && i.enabled);
  const out = {};
  const rank = (f, i) => {
    const d = (f.deep || []).indexOf(i.alias);
    if (d >= 0) return d;
    const c = Math.min(...(i.caps || []).map(x => f.caps.indexOf(x)).filter(x => x >= 0));
    return 100 + (Number.isFinite(c) ? c : 50);
  };
  const order = (f, list) => list.map((i, n) => [i, rank(f, i), n]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(([i]) => i.alias);
  for (const [id, f] of Object.entries(FEEDS)) {
    if (id === 'register') continue;
    const set = new Set(f.caps);
    out[id] = order(f, here.filter(i => (i.caps || []).some(c => set.has(c)) || (f.deep || []).includes(i.alias)));
  }
  // Licences and renewals come from any capability, so only count inspectors whose metrics carry that data.
  const withTheme = (t, deep = []) => order({ ...FEEDS[t === 'licences' ? 'licences' : 'lifecycle'], deep }, here.filter(i => deep.includes(i.alias) || (i.themes || []).includes(t)));
  out.licences = withTheme('licences', FEEDS.licences.deep);
  out.lifecycle = withTheme('expiry', ['TLS/SSL', 'Internet Domain/DNS', 'SonicWall', 'Barracuda Firewall', 'Cisco Meraki', 'KnowBe4']);
  return { inspectors: here.map(i => ({ alias: i.alias, caps: i.caps, role: i.role })), pages: out };
}

// A hostname from a metric list item: "Device Name: PC-1.contoso.com, …", ["PC-1", 4295], {hostname: …} or a plain name.
function hostOf(x) {
  let h = null;
  if (typeof x === 'string') h = (/(?:device name|hostname|computer ?name|machine|server)\s*:\s*([^,|]+)/i.exec(x) || [])[1] || (x.includes(':') ? null : x.split(/[|,]/)[0]);
  else if (Array.isArray(x)) h = typeof x[0] === 'string' ? x[0] : null;
  else if (x && typeof x === 'object') h = x.hostname || x.Hostname || x.name || x.Name || x.server || x.Device || x.device || x.ComputerName || null;
  h = h && String(h).trim();
  if (!h || h.length > 63 || /\s{2,}|^\d+(\.\d+){3}$/.test(h) || h.split(' ').length > 3) return null;
  return h.split('.')[0].toUpperCase();
}

// ---------- Per-client data ----------
// Metrics that list the devices a tool knows about (kept in full so coverage can match them to inventory hostnames).
const DEVICE_LIST = /(device|endpoint|machine|server|workstation|computer|agent)s? (list|inventory|summary)|list of (devices|machines|endpoints|computers)|total endpoints|per-(device|server)|by device|agent inventory/i;
const compact = (v, name) => {
  if (Array.isArray(v)) { const max = DEVICE_LIST.test(name || '') ? 500 : 25; return v.length > max ? { v: v.slice(0, max), len: v.length } : { v }; }
  if (typeof v === 'string' && v.length > 600) return { v: v.slice(0, 600) + '…' };
  if (v && typeof v === 'object') { const j = JSON.stringify(v); return j.length > 3000 ? { v: Object.fromEntries(Object.entries(v).slice(0, 30)) } : { v }; }
  return { v };
};

async function collectEnv(api, env) {
  const systems = await api.systems(env.ID);
  const ids = systems.filter(s => s.enabled && s.systemId && s.systemDetailId).map(s => s.systemId);
  const values = await api.metricValues(ids);
  const metrics = values.filter(m => !isEmpty(m.Value)).map(m => ({ s: m.SystemID, id: m.MetricID, n: m.MetricName, at: m.TimelineDate, ...compact(m.Value, m.MetricName) }));
  // Metrics that came back empty. An empty list is a real answer (nothing found), so it counts as "read"; a null is only
  // kept by name, so a metric that has disappeared can be told apart from one with nothing in it.
  const empties = values.filter(m => isEmpty(m.Value)).map(m => Array.isArray(m.Value) ? { s: m.SystemID, n: m.MetricName, at: m.TimelineDate } : { s: m.SystemID, n: m.MetricName, z: 1 });
  return { environment: env, rows: systems, metrics, empties, metricCount: values.length };
}

// A metric that produced a finding last time and isn't returned by name any more: findings read metric names, so a
// renamed metric would otherwise drop out in silence. Call it with the last saved raw and the new one before saving.
const GONE_DAYS = 90;
function carryFound(prev, next) {
  if (!prev || !next || !Array.isArray(prev.metrics) || !Array.isArray(next.metrics)) return next;
  let found = []; try { found = computeEnv(prev).findings.map(f => ({ s: f.systemId, n: f.metric, inspector: f.inspector, label: f.label, value: f.value, at: f.at || prev.pulledOn || null })); } catch { /* an unreadable old copy has nothing to compare */ }
  const key = x => `${x.s}|${x.n}`, returned = new Set([...next.metrics, ...(next.empties || [])].map(key));
  const now = next.pulledOn ? new Date(next.pulledOn) : new Date();
  const gone = [...new Map([...(prev.prevFound || []), ...found].map(x => [key(x), x])).values()].filter(x => !returned.has(key(x)) && !(x.at && (now - new Date(x.at)) / 864e5 > GONE_DAYS));
  return { ...next, prevFound: gone };
}

// Evidence older than this (or from an inspector that is failing or stale) is shown as "older evidence", not as a current exposure.
const EVIDENCE_DAYS = 14;
// Findings that several pages count, defined once so Cyber security, Compliance and the rest agree.
const SIGNALS = {
  encrypt: /(drive|disk|volume|device).*encrypt|encrypt.*(drive|disk|volume)|bitlocker|filevault/i,
  backupFail: /fail|error|missed|unprotected|not (backed|protected)|stale|warning/i,
};
// Current evidence only (see EVIDENCE_DAYS).
const current = (st, re, caps) => st ? st.findings.filter(f => !f.old && re.test(f.label) && (!caps || f.caps.includes(caps))) : [];

// ---------- Evidence: may a zero be shown as clear? ----------
// One rule for every page: a zero or a tick is green only when a tool that would show the problem was read and is current.
// st: { systems, metricsBySys, emptiesBySys, gone, now }. pick: which systems could show it. topic: the metric names that
// speak about it (left out when the page reads the tool another way). any: one current tool is enough.
// → { ok, none (no such tool), why ("CrowdStrike EDR hasn't reported since 9 Oct"), current, silent: [tool names] }
const down = s => inspectorHealth.freshness.notReporting(s);
const dayOf = (iso, now) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(now && new Date(now).getUTCFullYear() !== d.getUTCFullYear() ? { year: 'numeric' } : {}), timeZone: 'UTC' }); };
function evidence(st, pick, { topic, noun = 'this', any = false, counts = () => false } = {}) {   // counts(metric): speaks about it by its content, whatever its name
  const now = new Date((st && st.now) || Date.now());
  const mine = ((st && st.systems) || []).filter(s => s.health !== 'Inactive' && pick(s));
  if (!mine.length) return { ok: false, none: true, why: 'no tool of this kind is connected', current: [], silent: [] };
  const old = at => at && (now - new Date(at)) / 864e5 > EVIDENCE_DAYS;
  const current = [], blocked = [], mute = [];
  for (const s of mine) {
    const vals = [...((st.metricsBySys && st.metricsBySys.get(s.systemId)) || []), ...((st.emptiesBySys && st.emptiesBySys.get(s.systemId)) || [])];
    const mineTopic = topic ? vals.filter(m => topic.test(m.n) || counts(m)) : vals;
    const gone = topic && ((st.gone || []).find(g => g.systemId === s.systemId && topic.test(g.metric)));
    if (down(s)) blocked.push({ s, k: 'since', at: s.lastGood });
    else if (gone) blocked.push({ s, k: 'gone', at: null, what: gone.label });
    else if (topic && !vals.length) blocked.push({ s, k: 'unread' });
    else if (topic && !mineTopic.length) mute.push(s);
    else if (topic && mineTopic.every(m => old(m.at))) blocked.push({ s, k: 'since', at: mineTopic.map(m => m.at).sort().pop() });
    else current.push(s);
  }
  const uniqN = list => [...new Set(list)];
  const say = b => {
    const by = new Map(); for (const x of b) { const k = `${x.s.inspector}|${x.k}`; const g = by.get(k); if (!g) by.set(k, { ...x }); else if (String(x.at || '') > String(g.at || '')) g.at = x.at; }
    const parts = [...by.values()].map(x => x.k === 'gone' ? `${x.s.inspector} no longer reports “${x.what}”` : x.k === 'unread' ? `no values were read from ${x.s.inspector}` : x.at ? `${x.s.inspector} hasn’t reported since ${dayOf(x.at, now)}` : `${x.s.inspector} has never returned data`);
    return parts.slice(0, 3).join('; ') + (parts.length > 3 ? `; and ${parts.length - 3} more` : '');
  };
  const why = blocked.length ? say(blocked) : !current.length ? `${names(uniqN(mute.map(s => s.inspector)), 3)} ${uniqN(mute.map(s => s.inspector)).length === 1 ? 'doesn’t' : 'don’t'} report ${noun} to Liongard` : '';
  return { ok: current.length > 0 && (any || !blocked.length), none: false, why, current: uniqN(current.map(s => s.inspector)), silent: uniqN(blocked.map(b => b.s.inspector)) };
}
// "Last known: 3 on 9 Oct": what the tool said before it stopped, from findings too old to count.
function lastKnown(st, re, keep = () => true) {
  const f = ((st && st.findings) || []).filter(x => x.old && re.test(x.label) && keep(x)); if (!f.length) return '';
  const at = f.map(x => x.at).filter(Boolean).sort().pop(), per = new Map();   // overlapping counts from one system: the largest, not the sum
  for (const x of f) per.set(x.systemId, Math.max(per.get(x.systemId) || 0, +x.value || 1));
  return `Last known: ${[...per.values()].reduce((a, b) => a + b, 0)}${at ? ` on ${dayOf(at, st.now)}` : ''}`;
}

// ---------- Backup jobs ----------
// Failed and overdue jobs per backup tool, from current evidence: the tool's own counts and lists, and the last-run dates
// and results in its job lists (a job can read "Success" and not have run for years).
const OVERDUE_DAYS = 7;
const BK_FAILS = /fail|error|unsuccessful|success rate|(job|backup) (status|result)/i;
const BK_NOT = /log ?in|sign-?in|mfa|2fa|password|admin|licen|alert|update|patch|threat|malware|infect|incident|ticket|certificate|offline|check.?in/i;
const BK_OVER = /stale|overdue|past due|no recent|without .*(backup|recovery|restore)|not (run|backed|protected|in any)|unprotected|never (run|backed|completed)|missed|out of date/i;
const BK_FAIL = /\bfail|\berrors?\b|unsuccessful/i, BK_WARN = /warn|partial|incomplete/i, LAST_RUN = /last ?(successful ?|good ?|completed ?)?(run|backup|success|snapshot|recovery ?point|restore ?point)|latest ?(backup|recovery ?point|snapshot)/i;
// How long a job may go without running: its own schedule plus some slack, else OVERDUE_DAYS.
const allowed = sched => /month/i.test(sched) ? 38 : /fortnight|bi-?week|two weeks|14 days/i.test(sched) ? 17 : /week/i.test(sched) ? 10 : OVERDUE_DAYS;
const isBackup = s => (s.caps || []).includes('backup');
const isStorage = s => /Storage/.test(s.role || '');   // a NAS also reports failed disks: only its backup and copy tasks count here
const jobOf = x => {
  const text = typeof x === 'string' ? x : '', o = x && typeof x === 'object' && !Array.isArray(x) ? x : Object.fromEntries([...text.matchAll(/([A-Za-z][\w ]{1,40}?)\s*:\s*([^,|]+?)(?=\s*(?:[,|]|$))/g)].map(m => [m[1].trim(), m[2].trim()]));
  const get = re => { const k = Object.keys(o).find(k => re.test(k) && o[k] != null && typeof o[k] !== 'object'); return k ? o[k] : null; };
  const name = get(/^(job ?name|name|job|device ?name|device|hostname|computer ?name|machine ?name|machine|server|agent|protected ?item)$/i);
  if (/^(false|no|disabled)$/i.test(String(get(/^(is ?)?enabled$/i) ?? '')) || /^(true|yes)$/i.test(String(get(/^(is ?)?disabled$/i) ?? ''))) return null;   // switched off on purpose
  return { name: name == null ? null : String(name).trim().slice(0, 80), last: dateIn(get(LAST_RUN)), never: Object.keys(o).some(k => LAST_RUN.test(k) && !/status|result|size/i.test(k) && (o[k] == null || /^\s*(never|none|n\/a|null|-|0|0001-01-01.*|1970-01-01.*)?\s*$/i.test(String(o[k])))), sched: String(get(/schedule|frequency|recurrence|interval/i) || ''), result: String(get(/(last ?)?(status|result|outcome)$/i) || '') };
};
const itemName = x => { const j = x && typeof x === 'object' || /:/.test(String(x)) ? jobOf(x) : null; return (j && j.name) || (typeof x === 'string' ? x.trim().slice(0, 80) : Array.isArray(x) && typeof x[0] === 'string' ? x[0].slice(0, 80) : null); };
const jobsIn = m => Array.isArray(m.v) && JOBISH.test(m.n) ? m.v.map(jobOf).filter(j => j && j.name) : [];
const JOBISH = /job|backup|device|machine|agent|server|task|protected/i;
function backupJobs(st) {
  if (!st) return { tools: [], overdueEvidence: { ok: false, none: false, why: 'no Liongard metric data was read', current: [], silent: [] }, evidence: { ok: false, none: false, why: 'no Liongard metric data was read', current: [], silent: [] } };
  const now = new Date(st.now), days = d => Math.floor((now - d) / 864e5);
  const fits = (s, n) => !BK_NOT.test(n) && (!isStorage(s) || /backup|replic|snapshot|task/i.test(n));
  const by = new Map();
  for (const s of st.systems.filter(s => s.health !== 'Inactive' && isBackup(s))) {
    const t = by.get(s.inspector) || by.set(s.inspector, { inspector: s.inspector, failed: { n: 0, items: [] }, overdue: { n: 0, items: [] }, warned: { n: 0, items: [] } }).get(s.inspector);
    if (down(s)) continue;
    const acc = { failed: { count: 0, by: new Map(), ref: null }, overdue: { count: 0, by: new Map(), ref: null }, warned: { count: 0, by: new Map(), ref: null } };
    const put = (k, name, d) => { if (name && !acc[k].by.has(name.toLowerCase())) acc[k].by.set(name.toLowerCase(), { t: name, d }); };
    for (const f of st.findings.filter(f => f.systemId === s.systemId && !f.old && fits(s, f.label))) {
      const k = BK_OVER.test(f.label) ? 'overdue' : BK_FAIL.test(`${f.label} ${typeof f.value === 'string' ? f.value : ''}`) ? 'failed' : null; if (!k) continue;
      acc[k].count = Math.max(acc[k].count, +f.value || 1); acc[k].ref = acc[k].ref || f;
      for (const x of f.list || []) put(k, itemName(x), f.label);
    }
    for (const m of st.metricsBySys.get(s.systemId) || []) {
      if (m.at && days(new Date(m.at)) > EVIDENCE_DAYS || !fits(s, m.n)) continue;
      const lab = plain(m.n);
      if (+m.v > 0 && /warning/i.test(m.n) && /job|backup|task/i.test(m.n)) { acc.warned.count = Math.max(acc.warned.count, +m.v); acc.warned.ref = acc.warned.ref || { label: lab, value: m.v }; }
      if (Array.isArray(m.v) && JOBISH.test(m.n)) for (const j of jobsIn(m)) {
        if (BK_FAIL.test(j.result)) put('failed', j.name, `Last result: ${j.result.slice(0, 40)}`);
        else if (BK_WARN.test(j.result)) put('warned', j.name, `Last result: ${j.result.slice(0, 40)}`);
        if (j.never && !j.last) put('overdue', j.name, 'Has never run');
        if (j.last && days(j.last) > allowed(j.sched)) put('overdue', j.name, `Last ran ${dayOf(j.last, now)}, ${days(j.last)} days ago${j.sched ? ` (scheduled ${j.sched.slice(0, 30).toLowerCase()})` : ''}`);
      } else if (/last .*(backup|recovery|restore|snapshot|job|run)|latest (backup|recovery|snapshot)/i.test(m.n) && !/status|result|count|days/i.test(m.n)) {
        const d = dateIn(m.v); if (d && days(d) > OVERDUE_DAYS) put('overdue', s.name, `${lab}: ${dayOf(d, now)}, ${days(d)} days ago`);
      }
    }
    const link = { systemId: s.systemId, systemDetailId: s.systemDetailId };
    for (const k of ['failed', 'overdue', 'warned']) {
      const a = acc[k], list = [...a.by.values()].map(x => ({ ...x, d: `${x.d} · ${s.name}`, link })), n = Math.max(a.count, list.length);
      if (!list.length && a.ref) list.push({ t: s.name, d: `${a.ref.label}: ${a.ref.value}. ${s.inspector} doesn’t give Liongard the names`, link });
      t[k].n += n; t[k].items.push(...list);
    }
  }
  return { tools: [...by.values()], evidence: evidence(st, s => isBackup(s) && !isStorage(s), { topic: BK_FAILS, noun: 'backup results', counts: m => jobsIn(m).some(j => j.result) }),
    // "None overdue" needs last-run dates for the jobs, or the tool's own overdue list: results alone don't say when.
    overdueEvidence: evidence(st, s => isBackup(s) && !isStorage(s), { topic: BK_OVER, noun: 'when backups last ran', counts: m => { const j = jobsIn(m); return (j.length > 0 && j.every(x => x.last || x.never)) || (!Array.isArray(m.v) && LAST_RUN.test(m.n) && !!dateIn(m.v)); } }) };
}

function computeEnv(raw) {
  const now = raw.pulledOn ? new Date(raw.pulledOn) : new Date(), today = raw.asOf ? new Date(raw.asOf) : now;
  const health = new Map(inspectorHealth.compute({ environment: raw.environment, pulledOn: raw.pulledOn, rows: raw.rows }).rows.map(r => [r.lpId, r]));
  const systems = raw.rows.map(r => {
    const h = health.get(r.lpId) || {};
    const p = profileOf(r.inspector, r.category);
    return { lpId: r.lpId, systemId: r.systemId, systemDetailId: r.systemDetailId, inspectorId: r.inspectorId, name: r.name, inspector: r.inspector, caps: p.caps, role: p.role, known: p.known,
      health: h.health || 'Inactive', why: h.why || '', lastGood: r.inspectedOn };
  });
  const bySys = new Map(); for (const s of systems) if (s.systemId && !bySys.has(s.systemId)) bySys.set(s.systemId, s);
  const live = systems.filter(s => s.health !== 'Inactive');
  const emptiesBySys = new Map(); for (const e of raw.empties || []) if (!e.z) (emptiesBySys.get(e.s) || emptiesBySys.set(e.s, []).get(e.s)).push(e);
  // Metrics that gave a finding before and have gone by name, on systems that are still reporting (see carryFound).
  const gone = (raw.prevFound || []).map(g => ({ g, s: bySys.get(g.s) })).filter(x => x.s && x.s.health !== 'Inactive' && !down(x.s)).map(({ g, s }) => ({ inspector: s.inspector, system: s.name, systemId: s.systemId, systemDetailId: s.systemDetailId, metric: g.n, label: g.label, value: g.value, at: g.at }));
  const hasEdr = live.some(s => s.caps.includes('security') && EDR_ROLES.test(s.role));

  const findings = [], expiries = [], versions = [], metricsBySys = new Map();
  const seenF = new Set(), seenE = new Set();
  for (const m of raw.metrics) {
    const s = bySys.get(m.s); if (!s) continue;
    (metricsBySys.get(m.s) || metricsBySys.set(m.s, []).get(m.s)).push(m);
    for (const sig of classify(m, today)) {
      // How old the evidence is: a fresh-looking finding from an inspector that stopped reporting months ago isn't "now".
      const age = m.at ? Math.floor((now - new Date(m.at)) / 864e5) : null;
      const old = (age != null && age > EVIDENCE_DAYS) || s.health === 'Failing' || s.health === 'Stale';
      const base = { inspector: s.inspector, system: s.name, systemId: s.systemId, systemDetailId: s.systemDetailId, lpId: s.lpId, inspectorId: s.inspectorId, caps: s.caps, at: m.at, metric: m.n, age, old, health: s.health };
      if (sig.kind === 'finding') {
        if (s.inspector === 'Roar') continue;   // Liongard's self-inspection repeats inspector health
        if (hasEdr && AGENTS.includes(s.inspector) && /defender|anti.?virus|anti.?malware|real.?time|tamper/i.test(sig.label)) continue;   // passive Defender is expected under an EDR
        const theme = (/\b(dkim|dmarc|spf)\b/i.exec(sig.label) || [])[1];
        const k = `${m.s}|${theme ? theme.toLowerCase() : sig.stem}`;
        const prev = findings.findIndex(f => f.key === k);
        if (prev >= 0) { if (!findings[prev].list && sig.list) findings[prev].list = sig.list; continue; }
        if (seenF.has(k)) continue; seenF.add(k);
        findings.push({ ...base, key: k, sev: sig.sev, label: plain(sig.label), value: sig.value, list: sig.list || null });
      } else if (sig.kind === 'expiry') {
        const k = `${m.s}|${sig.date}`; if (seenE.has(k)) continue; seenE.add(k);
        expiries.push({ ...base, label: sig.label, date: sig.date, days: sig.days });
      } else versions.push({ ...base, label: sig.label, value: sig.value });
    }
  }
  const sevOrder = { bad: 0, warn: 1 };
  findings.sort((a, b) => sevOrder[a.sev] - sevOrder[b.sev] || a.inspector.localeCompare(b.inspector) || a.system.localeCompare(b.system));
  expiries.sort((a, b) => a.date.localeCompare(b.date));

  // Firmware or software drift: the same inspector and metric reporting different versions across devices.
  const drift = [];
  const groups = new Map();
  for (const v of versions.filter(v => /firmware|software version|agent version/i.test(v.label))) {
    const k = `${v.inspector}|${v.label}`; (groups.get(k) || groups.set(k, []).get(k)).push(v);
  }
  for (const [k, g] of groups) {
    const vals = [...new Set(g.map(v => v.value))];
    if (vals.length > 1) drift.push({ inspector: g[0].inspector, label: g[0].label, caps: g[0].caps, values: vals.map(x => ({ value: x, systems: g.filter(v => v.value === x).map(v => v.system) })) });
  }

  // Capability coverage for this client.
  const caps = CAPABILITIES.map(c => {
    const insp = live.filter(s => s.caps.includes(c.id));
    const f = findings.filter(x => x.caps.includes(c.id));
    const failing = insp.filter(s => s.health === 'Failing' || s.health === 'Stale');
    // A tool with no metric values says nothing: it can't make a capability "nothing to report".
    const unread = insp.filter(s => !failing.includes(s) && !(metricsBySys.get(s.systemId) || []).length && !(emptiesBySys.get(s.systemId) || []).length);
    const state = !insp.length ? (CORE.includes(c.id) ? 'gap' : 'unused') : failing.length + unread.length === insp.length ? 'blind' : f.some(x => x.sev === 'bad') ? 'bad' : f.length || failing.length || unread.length ? 'warn' : 'ok';
    // What the problems are, in words: the worst current findings, then any tool that stopped
    // reporting, so a tile says what needs attention instead of only how many things do.
    const val = v => { const t = String(v ?? '').trim(); return t && t.length <= 40 && !/^(true|false|yes|no)$/i.test(t) ? `: ${t}` : ''; };
    const top = f.filter(x => !x.old).sort((a, b) => sevOrder[a.sev] - sevOrder[b.sev]).slice(0, 3).map(x => ({ t: `${x.label}${val(x.value)}`, where: x.system, sev: x.sev }));
    if (failing.length && top.length < 3) top.push({ t: `${[...new Set(failing.map(s => s.inspector))].join(', ')} not returning fresh data`, where: '', sev: 'blind' });
    if (unread.length && top.length < 3) top.push({ t: `No values read from ${names([...new Set(unread.map(s => s.inspector))], 3)}, so problems there wouldn’t show`, where: '', sev: 'blind' });
    return { id: c.id, label: c.label, q: c.q, state, tools: [...new Set(insp.map(s => s.inspector))], systems: insp.length, failing: failing.length, unread: unread.length, bad: f.filter(x => x.sev === 'bad').length, warn: f.filter(x => x.sev === 'warn').length, top };
  }).filter(c => c.id !== 'other' || c.systems);

  // Devices each tool knows about, from metrics that list them by name (for tools that don't link devices into inventory).
  const deviceLists = {};
  for (const m of raw.metrics) {
    const s = bySys.get(m.s);
    if (!s || !Array.isArray(m.v) || !DEVICE_LIST.test(m.n) || /without|missing|not |low memory|threat|patch|offline/i.test(m.n)) continue;
    const hosts = m.v.map(hostOf).filter(Boolean);
    if (hosts.length) { const set = deviceLists[s.inspector] || (deviceLists[s.inspector] = new Set()); hosts.forEach(h => set.add(h)); }
  }

  return { environment: raw.environment, pulledOn: raw.pulledOn, now: now.toISOString(), systems, findings, expiries, drift, caps, metricsBySys, emptiesBySys, gone, metricCount: raw.metricCount,
    deviceLists: Object.fromEntries(Object.entries(deviceLists).map(([k, v]) => [k, [...v]])) };
}

// The extra section a page shows for the inspectors it doesn't read with its own rules.
function feedFor(pageId, env) {
  const f = FEEDS[pageId];
  if (!f || f.none) return null;
  const set = new Set(f.caps), deep = new Set(f.deep || []);
  const mine = s => s.caps.some(c => set.has(c)) && !deep.has(s.inspector);
  let findings = f.findings === false ? [] : env.findings.filter(x => mine(x) && (!f.sev || x.sev === f.sev) && (!f.match || f.match.test(x.label)) && (!f.exclude || !f.exclude.test(x.label)));
  if (f.limit) findings = findings.slice(0, f.limit);
  const expiries = f.expiries ? env.expiries.filter(x => mine(x) && (!f.match || pageId !== 'licences' || /licen|subscription|seat/i.test(x.label)) && x.days <= 400) : [];
  const drift = f.versions ? env.drift.filter(d => d.caps.some(c => set.has(c)) && !deep.has(d.inspector)) : [];
  const topic = pageId === 'licences' ? THEMES.licences : pageId === 'lifecycle' ? THEMES.expiry : null;
  const relevant = s => mine(s) && (!topic || (env.metricsBySys.get(s.systemId) || []).some(m => topic.test(m.n)));
  const tools = [...new Set(env.systems.filter(s => s.health !== 'Inactive' && relevant(s)).map(s => s.inspector))];
  const blind = [...new Set(env.systems.filter(s => relevant(s) && (s.health === 'Failing' || s.health === 'Stale')).map(s => s.name))];
  // Key values from each relevant system (seat counts, firmware, models), so the page shows data even when nothing is wrong.
  const facts = !f.facts ? [] : env.systems.filter(s => s.health !== 'Inactive' && relevant(s)).map(s => ({ system: s.name, inspector: s.inspector,
    rows: uniq((env.metricsBySys.get(s.systemId) || []).filter(m => f.facts.test(m.n) && (typeof m.v !== 'object' || m.v === null)).map(m => ({ n: plain(m.n), v: display(m.v, m.n) }))).sort((a, b) => a.n.localeCompare(b.n)).slice(0, 12) })).filter(x => x.rows.length);
  return { title: f.title, tools, facts, findings: findings.map(({ key, caps, ...x }) => x), expiries: expiries.map(({ caps, ...x }) => x), drift: drift.map(({ caps, ...x }) => x), blind };
}

// "CrowdStrike EDR no longer reports “Active threats”…", for a page's "About this data".
const goneLines = gone => (gone || []).length ? [`Monitoring gap: ${gone.slice(0, 3).map(g => `${g.inspector} no longer reports “${g.label}” (last: ${g.value})`).join('; ')}${gone.length > 3 ? `; and ${gone.length - 3} more` : ''}. The metric may have been renamed, so check it in Liongard.`] : [];

// Model for the Customer stack page.
function stackPage(raw) {
  const env = computeEnv(raw);
  const live = env.systems.filter(s => s.health !== 'Inactive');
  const byInspector = new Map();
  for (const s of env.systems) (byInspector.get(s.inspector) || byInspector.set(s.inspector, []).get(s.inspector)).push(s);
  const inspectors = [...byInspector].map(([alias, list]) => {
    const f = env.findings.filter(x => x.inspector === alias);
    const order = ['Failing', 'Stale', 'Due', 'Fresh', 'Inactive'];
    const worst = list.map(s => s.health).sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
    return { alias, role: list[0].role, caps: list[0].caps.map(capLabel), known: list[0].known, count: list.length, health: worst, bad: f.filter(x => x.sev === 'bad').length, warn: f.filter(x => x.sev === 'warn').length,
      systems: list.map(s => ({ name: s.name, lpId: s.lpId, inspectorId: s.inspectorId, health: s.health, why: s.why, lastGood: s.lastGood,
        facts: uniq((env.metricsBySys.get(s.systemId) || []).filter(m => typeof m.v !== 'object' || m.v === null).map(m => ({ n: plain(m.n), v: display(m.v, m.n) }))).sort((a, b) => a.n.localeCompare(b.n)).slice(0, 80) })) };
  }).sort((a, b) => (b.bad - a.bad) || (b.warn - a.warn) || a.alias.localeCompare(b.alias));
  const gaps = env.caps.filter(c => c.state === 'gap');
  const covered = env.caps.filter(c => c.systems).length;
  const unmapped = inspectors.filter(i => !i.known).map(i => i.alias);
  const soon = env.expiries.filter(e => e.days <= 90);
  // "Problems 0" and "Nothing to fix first" are only true when the tools that would report a problem were read and are current.
  const ev = evidence(env, s => s.inspector !== 'Roar', { topic: /./, noun: 'problems' });
  const now = env.findings.filter(f => f.sev === 'bad' && !f.old), review = env.findings.filter(f => f.sev === 'warn' && !f.old), oldN = env.findings.filter(f => f.old).length;
  const nothingRead = !ev.current.length;
  const notRead = ev.why ? `${ev.why.charAt(0).toUpperCase()}${ev.why.slice(1)}` : '';
  const worst = now[0], more = now.length - 1;
  const summary = [
    worst ? `${worst.label} on ${worst.system}${typeof worst.value === 'number' && worst.value > 1 ? ` (${worst.value})` : ''}${more ? `, and ${more} more problem${more === 1 ? '' : 's'} reported by this client’s tools` : ''}.`
      : nothingRead ? 'This client’s tools can’t be judged, because none of them returned current data.' : ev.silent.length ? `No problems from the ${ev.current.length} tool${ev.current.length === 1 ? '' : 's'} that reported, but ${ev.silent.length} ${ev.silent.length === 1 ? 'isn’t' : 'aren’t'} returning current data.` : 'Every tool reported, and none of them has a problem to show.',
    ...now.slice(0, 4).map(f => `${f.label}: ${f.value} on ${f.system}. Reported by ${f.inspector}.`),
    soon.some(e => e.days < 0) ? `Renew or retire ${soon.filter(e => e.days < 0).length} expired item${soon.filter(e => e.days < 0).length === 1 ? '' : 's'}. Listed under Renewals.` : '',
    !now.length && ev.silent.length ? `Get ${names(ev.silent, 3)} reporting again. Problems there wouldn’t show until then.` : '',
    gaps.length ? `Not covered: ${gaps.map(c => c.label.toLowerCase()).join(', ')}. No tool of that kind is connected.` : '',
    notRead ? `Couldn’t check everything: ${ev.why}.` : '',
    ...goneLines(env.gone),
  ].filter(Boolean);
  return {
    environment: env.environment, pulledOn: env.pulledOn, summary, gone: env.gone,
    kpis: [
      { k: 'Inspectors in use', v: new Set(live.map(s => s.inspector)).size, s: `${live.length} systems monitored`, sev: 'info' },
      { k: 'Capabilities covered', v: `${covered} / ${env.caps.length}`, s: gaps.length ? `No ${gaps.map(c => c.label.toLowerCase()).join(', ')}` : 'All core capabilities monitored', sev: gaps.length ? 'warn' : 'ok' },
      // Current evidence only, like Cyber security; findings from old evidence are counted separately.
      !now.length && nothingRead ? { k: 'Problems', v: '—', s: [`Not checked${notRead ? `: ${notRead}` : ''}`, oldN ? `${oldN} from older evidence` : ''].filter(Boolean).join('. '), sev: 'none' }
        : { k: 'Problems', v: now.length, s: [`${review.length} more to review`, oldN ? `${oldN} from older evidence` : '', ev.silent.length ? `not checked: ${names(ev.silent, 3)}` : ''].filter(Boolean).join(', '), sev: now.length ? 'bad' : ev.silent.length ? 'info' : 'ok' },
      { k: 'Expired or due in 90 days', v: soon.length, s: soon.filter(e => e.days < 0).length ? `${soon.filter(e => e.days < 0).length} already expired` : 'Licences, warranties, subscriptions, certificates', sev: soon.some(e => e.days < 0) ? 'bad' : soon.length ? 'warn' : nothingRead || ev.silent.length ? 'info' : 'ok' },
      { k: 'Liongard metrics read', print: false, v: env.metricCount, s: 'Across every inspector in use', sev: 'info' },
    ],
    caps: env.caps, findings: env.findings.map(({ key, caps, ...x }) => x), expiries: env.expiries.filter(e => e.days <= 400).map(({ caps, ...x }) => x), drift: env.drift.map(({ caps, ...x }) => x), inspectors, unmapped,
  };
}

module.exports = { evidence, lastKnown, backupJobs, carryFound, goneLines, dayOf, PROFILE_V, hostOf, FEEDS, discoverInstance, pageFeeds, collectEnv, computeEnv, feedFor, stackPage, SIGNALS, current, EVIDENCE_DAYS };
