// Lookup: one search across people, devices and domains, with a card per system that knows about the item
// and a one-line plain-English summary. Built from the same data as the other panels, so answers agree.
const identity = require('./identity');
const UDM = require('./user-devices');
const coverage = require('./coverage');
const email = require('./email');
const ai = require('./ai');
const actions = require('./actions');
const changes = require('./changes');
const { evidence } = require('../stack');
const { keptAt } = require('../last-good');

async function collect(api, env, have = {}) {
  const keys = ['id', 'cov', 'mail', 'ai'];
  // Recent changes and open alerts, so a card says what happened to this person or device, not only what they are.
  const chgP = have.chg || changes.collect(api, env).catch(e => ({ error: e.message }));
  const alertsP = api.alerts(env.ID).then(rows => rows.map(a => ({ id: a.ID, name: a.Name, priority: a.Priority && a.Priority.Name, status: a.Status && a.Status.Name, inspector: a.Inspector && a.Inspector.Alias, created: a.CreatedOn }))).catch(e => ({ error: e.message }));
  const [id, cov, mail, aiRaw, devices] = await Promise.all([identity, coverage, email, ai].map((p, i) => have[keys[i]] || p.collect(api, env).catch(e => ({ error: e.message })))
    .concat(api.inventory('devices', env.ID).catch(() => [])));
  return {
    environment: env, id, cov, mail, ai: aiRaw, chg: await chgP, alerts: await alertsP,
    devices: devices.filter(d => d.InventoryState !== 'Archive').map(d => ({ host: d.Hostname, os: d.OperatingSystem, type: d.Type, model: d.Model, manufacturer: d.Manufacturer, serial: d.SerialNumber,
      ip: d.InternalIP, mac: d.MACAddress, lastSeen: d.LastSeen, lastUser: d.LastLoginUser, warranty: d.WarrantyExpiration, state: d.InventoryState, location: d.Location,
      inspectors: (d.Inspectors || []).map(i => i.Alias) })),
  };
}

const short = h => String(h || '').split('.')[0].toUpperCase();
const lc = s => String(s || '').toLowerCase();
const fmt = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); };
const ipText = v => String(v || '').replace(/[{}"]/g, '');

function compute(input) {
  const P = input.pulledOn, ok = r => r && !r.error;
  const extra = { pulledOn: P, stack: input.stack, policy: input.coveragePolicy, msp: input.msp, thresholds: input.thresholds };   // same inputs as the other pages, so answers agree
  const id = ok(input.id) ? identity.compute({ ...input.id, ...extra }) : null;
  const cov = ok(input.cov) ? coverage.compute({ ...input.cov, ...extra }) : null;
  const em = ok(input.mail) ? email.compute({ ...input.mail, ...extra }) : null;
  const aiM = ok(input.ai) ? ai.compute({ ...input.ai, pulledOn: P }) : null;
  const covBy = new Map(cov ? (cov.rows || [...cov.managed, ...cov.unmanaged]).map(r => [r.host, r]) : []);
  // A device "needs attention" only when an open Critical or High action covers it (practitioner #7: 79 of 89 flagged
  // carried no signal). Same rules as the Action plan, plus Cyber security's "no EDR on a managed endpoint" (High).
  const hotDevices = new Set();
  let plan = null;
  const cy = ok(input.chg) || Array.isArray(input.alerts) ? { environment: input.environment, chg: input.chg || { error: 'not read' }, id: input.id, cov: input.cov, mail: input.mail, insp: { error: 'not read here' }, net: { error: 'not read here' }, alerts: input.alerts } : null;
  try {
    plan = actions.compute({ environment: input.environment, pulledOn: P, asOf: input.asOf, source: input.source, id: input.id, cov: input.cov, mail: input.mail, cy, stack: input.stack, msp: input.msp, coveragePolicy: input.coveragePolicy, thresholds: input.thresholds, statuses: input.statuses, cyberTriage: input.cyberTriage });
    for (const a of plan.actions) if (['critical', 'high'].includes(a.risk)) for (const x of a.affected) if (x.link && x.link.deviceId != null) hotDevices.add(String(x.link.deviceId));
  } catch {}
  if (cov) for (const r of cov.managed || []) if (r.tools && r.tools.edr === 'bad' && !r.stale) hotDevices.add(String(r.id));
  const items = [];

  // ---------- What happened to this person or device ----------
  const openActs = plan ? plan.actions.filter(a => ['open', 'progress', 'ticketed'].includes(a.status)) : [];
  const RANK = { critical: 0, high: 1, medium: 2, low: 3 };
  // By link, or named in the item: a forwarding rule or an alert gives an email or username, not the person's record.
  const actWords = new Map(openActs.map(a => [a.key, new Set(a.affected.flatMap(x => `${x.t} ${x.d || ''}`.toLowerCase().match(/[\p{L}\p{N}_.@-]{4,}/gu) || []))]));
  const TOO_COMMON = /^(admin|administrator|guest|user|users|support|info|sales|office|test|mail|help)$/;
  const actsFor = (k, v, said = []) => { const w = said.map(lc).filter(x => x.length >= 4 && !TOO_COMMON.test(x));
    return openActs.filter(a => a.affected.some(x => x.link && x.link[k] != null && String(x.link[k]) === String(v)) || w.some(x => actWords.get(a.key).has(x))).sort((a, b) => RANK[a.risk] - RANK[b.risk]).map(a => a.key); };
  const urgent = keys => openActs.find(a => a.risk === 'critical' && keys.includes(a.key));
  // Every word in a change or alert that could name someone, once, so each card is a lookup and not a search of everything.
  const indexOf = (list, textOf) => { const m = new Map(); list.forEach((x, n) => { for (const w of new Set(textOf(x).toLowerCase().match(/[\p{L}\p{N}_.@-]{3,}/gu) || [])) for (const k of w.includes('@') || w.includes('.') ? [w, w.split(/[@.]/)[0]] : [w]) (m.get(k) || m.set(k, new Set()).get(k)).add(n); }); return m; };
  const chgList = ok(input.chg) ? changes.compute({ ...input.chg, pulledOn: P, withLines: true }).feed.map(f => ({ ...f, text: [...f.lines, f.source].join(' ') })) : null;
  const alertList = Array.isArray(input.alerts) ? input.alerts.filter(a => !/clos|resolv|complete|silenc/i.test(a.status || '')).map(a => ({ ...a, text: String(a.name || '') })) : null;
  const chgIx = chgList && indexOf(chgList, x => x.text), alertIx = alertList && indexOf(alertList, x => x.text);
  const plainName = n => String(n || '').replace(/^[^|:]+[|:]\s*/, '').replace(/\s*\|\s*/g, ': ');
  // exact: whole words that are only theirs (email, username, hostname). full: a name of two words or more, matched whole.
  const about = (list, ix, exact, full) => {
    if (!list) return null;
    const hit = new Set(); for (const w of exact.map(lc).filter(w => w.length >= 4 && !/^(admin|administrator|guest|user|support|info|sales|office|test)$/.test(w))) for (const n of ix.get(w) || []) hit.add(n);
    const f = lc(full); if (/\S\s+\S/.test(f)) { const last = f.split(/\s+/).pop(); for (const n of ix.get(last) || []) if (list[n].text.toLowerCase().includes(f)) hit.add(n); }
    return [...hit].map(n => list[n]);
  };
  const history = (exact, full) => {
    const said = x => { const w = [...exact, full].map(lc).filter(v => v.length >= 4), l = x.lines.find(t => w.some(v => t.toLowerCase().includes(v))); return l ? (l.length > 140 ? `${l.slice(0, 137)}…` : l) : x.summary ? x.summary.text : ''; };   // the line about them, not "50 added"
    let c = about(chgList, chgIx, exact, full), a = about(alertList, alertIx, exact, full);
    // Nothing found in a copy kept from an earlier pull says nothing about now.
    if (c && !c.length && keptAt(input, 'chg')) c = null; if (a && !a.length && keptAt(input, 'alerts')) a = null;
    return { changes: c && c.sort((x, y) => String(y.at).localeCompare(String(x.at))).slice(0, 8).map(x => ({ t: plainName(x.name), d: `${fmt(x.at)} · ${x.source} · ${said(x)}`, sev: x.summary && x.summary.tone === 'risk' ? 'bad' : '', link: { systemId: x.systemId, systemDetailId: x.systemDetailId } })), changesN: c ? c.length : 0,
      alerts: a && a.sort((x, y) => String(y.created).localeCompare(String(x.created))).slice(0, 8).map(x => ({ t: plainName(x.name), d: `${x.priority ? `Liongard priority: ${x.priority} · ` : ''}raised ${fmt(x.created)}`, link: { alertId: x.id } })), alertsN: a ? a.length : 0 };
  };

  // ---------- Leaver checklist ----------
  // For someone who is disabled: each place access or cost can be left behind. "Not checked" whenever Liongard can't say.
  const st = input.stack, sysCur = re => st ? evidence(st, s => re.test(s.inspector)) : { ok: false, none: false, why: 'inspector health wasn’t read' };
  const fwdEv = st ? evidence(st, s => /Productivity suite/.test(s.role || ''), { topic: /forward/i, noun: 'mail forwarding' }) : { ok: false, none: false, why: 'Liongard’s metrics weren’t read' };
  const fwdVals = st ? st.systems.filter(s => /Productivity suite/.test(s.role || '')).flatMap(s => (st.metricsBySys.get(s.systemId) || []).filter(m => /forward/i.test(m.n))) : [];
  const fwdText = JSON.stringify(fwdVals.map(m => m.v)).toLowerCase(), fwdCount = Math.max(0, ...fwdVals.map(m => Array.isArray(m.v) ? 0 : +m.v || 0)), fwdNamed = fwdVals.some(m => Array.isArray(m.v) && m.v.length && !(m.len > m.v.length));
  const leaverOf = p => {
    const out = [], put = (k, state, v) => out.push({ k, state, v }), no = why => `Not checked: ${why}`;
    for (const [name, re] of [['Active Directory', /^active directory/i], ['Microsoft 365', /^microsoft 365/i]]) {
      const k = `Sign-in in ${name}`, has = p.sources.some(x => re.test(x)), only = p.sources.filter(x => /^(active directory|microsoft 365)/i.test(x)).length === 1, ev = sysCur(re);
      if ((p.disabledIn || []).some(x => re.test(x)) || (has && only)) put(k, 'ok', ev.ok || !ev.why ? 'Disabled' : `Disabled when last read. ${ev.why.charAt(0).toUpperCase()}${ev.why.slice(1)}`);
      else if ((p.otherAccess || []).some(x => re.test(x))) put(k, 'bad', 'Still enabled');
      else if (has) put(k, 'none', no(p.leaverNote ? p.leaverNote.charAt(0).toLowerCase() + p.leaverNote.slice(1) : `Liongard doesn’t say whether the ${name} account is disabled`));
      else if (ev.none) put(k, 'none', no(`${name} isn’t connected for this client`)); else put(k, ev.ok ? 'ok' : 'none', ev.ok ? 'No account found' : no(ev.why));
    }
    const m365 = sysCur(/^(microsoft 365|google workspace)/i);
    put('Licences', p.licences.length ? 'bad' : m365.ok ? 'ok' : 'none', p.licences.length ? `Still holds ${p.licences.join(', ')}` : m365.ok ? 'None' : no(m365.none ? 'no Microsoft 365 or Google Workspace is connected' : m365.why));
    const mine = [p.email, p.username].map(lc).filter(x => x.length > 3), fwd = mine.some(x => fwdText.includes(x));
    put('Mail forwarding', fwd ? 'bad' : fwdEv.ok && (fwdNamed || !fwdCount) ? 'ok' : 'none', fwd ? 'A forwarding rule names this mailbox' : !fwdEv.ok ? no(fwdEv.none ? 'no Microsoft 365 or Google Workspace is connected' : fwdEv.why) : fwdNamed || !fwdCount ? 'No rule found' : no(`${fwdCount} rule${fwdCount === 1 ? '' : 's'} reported, but Liongard doesn’t say whose`));
    const linked = id && id.userDevices && id.userDevices.linked > 0, devs = (p.devices || []).filter(d => !d.shared);
    put('Devices', devs.length ? 'bad' : linked ? 'ok' : 'none', devs.length ? `Still linked to ${devs.map(d => short(d.host)).join(', ')}` : linked ? 'None linked' : no('no tool links people to devices for this client'));
    const adm = p.admin || [];
    put('Admin rights', adm.length || p.privileged ? 'bad' : id.admins.length ? 'ok' : 'none', adm.length ? `Still listed in ${[...new Set(adm.map(a => `${a.inspector}${a.role ? ` (${a.role})` : ''}`))].join(', ')}` : p.privileged ? 'Still marked as privileged' : id.admins.length ? `None in the ${id.admins.length} system${id.admins.length === 1 ? '' : 's'} that list admins` : no('no system lists its admins'));
    const other = (p.otherAccess || []).filter(x => !/^(active directory|microsoft 365)/i.test(x));
    put('Other tools', other.length ? 'bad' : 'ok', other.length ? `Still in ${other.join(', ')}` : 'Not seen in any other tool that reports accounts');
    return out;
  };

  for (const p of id ? id.rows : []) {
    // Devices from every tool that records a user (Identity's People & devices), strongest link first.
    const devs = (p.devices || []).map(d => `${short(d.host)} (${d.strength === 'assigned' ? 'owner' : 'last sign-in'}${d.shared ? ', shared' : ''} · ${d.sources.join(', ')})`);
    const aiRow = aiM && aiM.rows.find(r => r.email === lc(p.email));
    const sections = [
      { h: 'Directory', kv: [['Email', p.email || '—'], ['Status', p.enabled ? 'Enabled' : 'Disabled'], ['Activity', p.activity || '—'], ['Last sign-in', p.lastLogin ? `${fmt(p.lastLogin)} (${p.days} days ago)` : '—'], ['Seen by', p.sources.join(', '), p.sources]] },
      { h: 'Security', kv: [['MFA', p.mfa || 'Not reported'], ['Duo', p.duo === 'enrolled' ? 'Enrolled' : p.duo === 'not-enrolled' ? 'Not enrolled' : p.duo === 'unknown' ? 'In Duo, enrolment not reported' : 'Not in Duo'], ['Privileged', p.privileged ? 'Yes' : 'No']] },
      { h: 'Licences', kv: p.licences.length ? p.licences.map(l => ['Licence', l]) : [['Licences', 'None']] },
    ];
    if (aiRow) sections.push({ h: 'AI platforms', kv: Object.entries(aiRow.platforms).map(([k, v]) => [k === 'anthropic' ? 'Claude' : 'ChatGPT', `${v.role}, ${v.keys} API key${v.keys === 1 ? '' : 's'}`]) });
    if (devs.length) sections.push({ h: 'Devices', kv: devs.map((d, i) => ['Device', d, p.devices[i].sources]) });
    const risks = [p.privileged && p.mfa === 'NO' && 'privileged with no MFA', p.duo === 'not-enrolled' && 'not enrolled in Duo', !p.enabled && p.licences.length && 'disabled but licensed', /dormant/i.test(p.activity) && 'dormant'].filter(Boolean);
    if (p.admin && p.admin.length) sections.push({ h: 'Admin rights', kv: p.admin.map(a => [a.inspector, a.role || 'Admin']) });
    if ((p.mfaMissingIn || []).length || (p.otherAccess || []).length || p.stale) sections.push({ h: 'To check', kv: [
      ...((p.mfaMissingIn || []).length ? [['No MFA in', p.mfaMissingIn.join(', ')]] : []), ...((p.otherAccess || []).length ? [['Disabled, still in', p.otherAccess.join(', ')]] : []),
      ...(p.stale ? [['Stale', p.lastLogin ? `Last sign-in ${fmt(p.lastLogin)}` : 'Never signed in']] : [])] });
    const leaver = !p.enabled && ['Person', 'Admin account'].includes(p.kind) ? leaverOf(p) : null, left = leaver ? leaver.filter(x => x.state === 'bad').length : 0;
    const acts = actsFor('identityId', p.id, [p.email, p.username]), hot = acts.some(k => ['critical', 'high'].includes((openActs.find(a => a.key === k) || {}).risk)), first = urgent(acts);
    items.push({ ...history([p.email, p.username], p.name), acts, leaver, kind: 'Person', key: p.email || p.name, label: p.name, sub: [p.email, p.kind !== 'Person' && p.kind, p.msp && 'MSP'].filter(Boolean).join(' · '), sections, link: p.id ? { identityId: p.id } : null, page: 'identity',
      answer: `${first ? `Critical and still open: ${first.title}. ` : ''}${p.name} is ${p.enabled ? 'an active' : 'a disabled'} account seen by ${p.sources.length} system${p.sources.length === 1 ? '' : 's'}${p.licences.length ? `, licensed for ${p.licences.length} product${p.licences.length > 1 ? 's' : ''}` : ''}${p.mfa === 'YES' ? ', with MFA' : p.mfa === 'NO' ? ', with no MFA' : ''}.${risks.length ? ` Watch: ${risks.join(', ')}.` : ''}${leaver ? left ? ` ${left} leaver check${left === 1 ? '' : 's'} still to finish.` : leaver.some(x => x.state === 'none') ? ' Some leaver checks couldn’t be made.' : ' Every leaver check is clear.' : ''}`,
      risk: risks.length > 0 || hot });
  }

  for (const d of input.devices.filter(d => d.host)) {
    const c = covBy.get(short(d.host));
    const sections = [
      { h: 'Device', kv: [['Hostname', d.host], ['Type', [d.type, d.manufacturer, d.model].filter(Boolean).join(' · ') || '—'], ['OS', (c && c.osRaw) || d.os || '—'], ['IP', ipText(d.ip) || '—'], ['Serial', d.serial || '—'], ['Location', d.location || '—']] },
      { h: 'Seen by', kv: [['Inspectors', d.inspectors.join(', ') || '—', d.inspectors], ['Last seen', d.lastSeen ? fmt(d.lastSeen) : '—'], ['Last user', d.lastUser || '—'], ['Inventory state', d.state]] },
    ];
    // Who uses it, from every tool that records a user.
    const ud = id && id.userDevices && id.userDevices.devices.find(x => UDM.hostKey(x.host) === UDM.hostKey(d.host));
    if (ud && ud.links.length) sections.push({ h: 'Used by', kv: ud.links.slice(0, 8).map(l => [l.source, `${l.personId ? (id.rows.find(r => r.id === l.personId) || {}).name || l.user : l.user}${l.strength === 'assigned' ? ' (owner)' : ' (last sign-in)'}${l.kind === 'builtin' ? ', built-in account' : l.kind === 'account' ? ', admin account' : ''}`, [l.source]]) });
    if (c) sections.push({ h: 'Protection and tools', kv: [['Protection', `${coverage.PROTECTION[c.protection] || 'Unknown'}${(c.products || []).length ? `: ${c.products.map(p => p.name).join(', ')}` : ''}`, (c.products || []).map(p => p.name)],
      ['RMM / MDM', (c.rmm || []).map(x => x.name).join(', ') || '—', (c.rmm || []).map(x => x.name)], ['Backup', (c.backups || []).map(x => x.name).join(', ') || '—', (c.backups || []).map(x => x.name)], ['Other tools', [...(c.control || []), ...(c.agent || [])].map(x => x.name).join(', ') || '—', [...(c.control || []), ...(c.agent || [])].map(x => x.name)],
      ['Managed', c.managed ? 'Yes' : 'No'], ['Notes', c.notes.join('. ') || 'Meets the coverage policy']] });
    if (d.warranty) sections.push({ h: 'Lifecycle', kv: [['Warranty', fmt(d.warranty)]] });
    items.push({ ...history([short(d.host), d.host], ''), acts: c && c.id ? actsFor('deviceId', c.id) : [], kind: 'Device', key: d.host, label: short(d.host), link: c && c.id ? { deviceId: c.id } : null, page: 'coverage', sub: [d.type, (c && c.os) || d.os].filter(Boolean).join(' · '), sections,
      answer: `${short(d.host)} is ${c ? (c.managed ? 'a managed' : 'an unmanaged') : 'a'} ${d.type || 'device'} seen by ${d.inspectors.length} inspector${d.inspectors.length === 1 ? '' : 's'}${d.lastSeen ? `, last seen ${fmt(d.lastSeen)}` : ''}.${c && c.notes.length ? ` ${c.notes[0]}.` : ''}`,
      // Flag real problems only (unmanaged, a required tool missing, unsupported OS, protection off); every note still shows in the profile.
      risk: !!(c && hotDevices.has(String(c.id))) });
  }

  for (const d of em ? em.domains : []) {
    items.push({ kind: 'Domain', key: d.name, label: d.name, sub: `Grade ${d.grade}`, link: d.sys ? { systemId: d.sys.systemId, systemDetailId: d.sys.systemDetailId } : null, page: 'email', sections: [
      { h: 'Email security', kv: [['Sends email', d.sends ? `Yes${d.mailVendor ? ` (${d.mailVendor})` : ''}` : 'Not detected'], ['SPF', d.spf[2]], ['DKIM', d.dkim[2]], ['DMARC', d.dmarc[2]], ['DNSSEC', d.dnssec === 'pass' ? 'On' : 'Off']] },
      { h: 'Registration and certificate', kv: [['Registrar', d.registrar || '—'], ['Renews', d.regExpires ? fmt(d.regExpires) : '—'], ['Certificate', d.cert[1]]] },
      { h: 'What to fix', kv: d.fix.length ? d.fix.map(f => ['Fix', f]) : [['Fix', 'Nothing']] },
    ], answer: `${d.name} grades ${d.grade}: DMARC ${d.dmarc[2].toLowerCase()}, SPF ${d.spf[2].toLowerCase()}.${d.fix[0] ? ` First fix: ${d.fix[0]}.` : ''}`, risk: d.grade !== 'A' });
  }
  items.sort((a, b) => a.label.localeCompare(b.label));
  // The tickets behind the cards, once each (a card lists their keys).
  const used = new Set(items.flatMap(i => i.acts || [])), tickets = Object.fromEntries(openActs.filter(a => used.has(a.key)).map(a => [a.key, { title: a.title, risk: a.risk, page: a.page, parts: a.ticketParts }]));
  const nR = k => items.filter(i => i.kind === k && i.risk).length, part = [['Person', 'account', 'accounts'], ['Device', 'device', 'devices'], ['Domain', 'domain', 'domains']].filter(([k]) => nR(k)).map(([k, one, many]) => `${nR(k)} ${nR(k) === 1 ? one : many}`);
  const lost = [[id, 'identity data'], [cov, 'device coverage'], [em, 'domains']].filter(([m]) => !m).map(([, t]) => t);
  const reasons = plan ? plan.reasons.slice(0, 2) : [], cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const summary = [part.length ? `${reasons.length ? `${cap(reasons.join(' and '))}. ` : ''}${part.join(', ')} marked as needing attention.` : lost.length ? 'Nothing is marked as needing attention, but not everything could be read.' : 'No account, device or domain is marked as needing attention.', lost.length ? `Couldn’t read: ${lost.join(', ')}.` : ''].filter(Boolean);
  return { environment: input.environment, pulledOn: P, source: input.source, items, tickets, summary, windowDays: changes.WINDOW_DAYS,
    // "Accounts", not "People": every account is searchable here (disabled, service, shared, guests), while "People" on
    // Identity & access counts active people and admin accounts only.
    kpis: ['Person', 'Device', 'Domain'].map(k => ({ k: `${k === 'Person' ? 'Accounts' : k + 's'}`, v: items.filter(i => i.kind === k).length,
      s: k === 'Person' && id ? `${id.rows.filter(r => r.enabled && (r.kind === 'Person' || r.kind === 'Admin account')).length} active people (as on Identity) · ${items.filter(i => i.kind === k && i.risk).length} need attention`
        : k === 'Device' ? `${items.filter(i => i.kind === k && i.risk).length} with a critical or high action` : `${items.filter(i => i.kind === k && i.risk).length} need attention`, sev: 'info' })) };
}

module.exports = { id: 'lookup', usesStack: true, collect, compute };
