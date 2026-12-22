// Action plan: every problem the other pages find for this client, as one list ranked by risk, each with what it affects,
// how to fix it, who usually owns it, the effort, and the compliance references it fails. Built from the other pages'
// own rules and data (the same numbers they show), so nothing new is pulled from Liongard.
const cyber = require('./cyber');
const identity = require('./identity');
const coverage = require('./coverage');
const email = require('./email');
const network = require('./network');
const inspectors = require('./inspectors');
const licences = require('./licences');
const lifecycle = require('./lifecycle');
const { MAP } = require('./compliance');
const { backupJobs } = require('../stack');
const { names } = require('../hints');
const { createHash } = require('node:crypto');

// Parts in `have` were already pulled (Refresh all); a part that fails becomes { error } and its actions are left out (and said so).
const PARTS = { cy: cyber, id: identity, cov: coverage, mail: email, net: network, insp: inspectors, lic: licences, life: lifecycle };
async function collect(api, env, have = {}) {
  const out = { environment: env };
  await Promise.all(Object.entries(PARTS).map(async ([k, p]) => { out[k] = have[k] || await p.collect(api, env).catch(e => ({ error: e.message })); }));
  return out;
}

// What to do about each kind of network finding, so a lapsed warranty never reads as a security setting.
const NET_DATED = /warranty|support|ended|expired/i, NET_QUICK = /anti-?virus|intrusion|\bips\b|content|filter|geo|botnet|spyware|capture|security|service/i;
const NET_STEPS = [
  [/warranty/i, 'Renew the warranty, or plan the replacement.'],
  [/subscription|licen[cs]e|suite|support/i, 'Renew the subscription or licence. Its protections may stop updating until you do.'],
  [/health/i, 'Open the device’s own event log and health page. For disk or hardware errors, raise a case with the vendor; don’t just clear the alert.'],
  [/firmware/i, 'Update the firmware in a maintenance window.'],
  [/anti-?virus|intrusion|\bips\b|content|filter|geo|botnet|spyware|capture|gateway/i, 'Turn the security service back on, after checking its licence is active.'],
];
// Licence findings are written as the thing to do; the steps say how to do it safely.
const licSteps = a => /renewal/i.test(a.a) ? ['Ask the supplier whether it was renewed, moved or cancelled.', a.a] : ['Agree the change with the client first.', a.a, 'Check the seat count on the Licence reconciliation page after the next inspection.'];
// Microsoft 365 plans that hold a mailbox: only taking one of these away can delete mail.
const MAILBOX_PLAN = /exchange|\b(e1|e3|e5|f1|f3|a1|a3|a5|g3|g5)\b|business (basic|standard|premium|essentials)|office 365|o365/i, NOT_PLAN = /teams|visio|project|power|defender|intune|entra|copilot|phone|audio/i;
const holdsMail = l => MAILBOX_PLAN.test(l) && !NOT_PLAN.test(l);
function netSteps(bad) {
  // A finding with no step of its own still gets something to do, never "Review X: Off".
  const own = r => /^(off|no|disabled|not configured|false)$/i.test(String(r[1]).trim()) ? `Turn on “${r[0]}” in the device’s admin page, or record why it’s off.` : `Open the device’s admin page, find what is behind “${r[0]}” (now ${r[1]}) and put it right, or record why it’s expected.`;
  const out = []; for (const r of bad) { const hit = NET_STEPS.find(([re]) => re.test(r[0])); out.push(hit ? hit[1] : own(r)); }
  return [...new Set(out)];
}
const isHa = r => /high availab|\bha\b|failover/i.test(r[0]);
// ---------- Before you start ----------
// What can go wrong, said before the steps. Only on fixes that can lock people out, lose data or cut a site off.
const BEFORE = {
  licence: 'Taking an Exchange licence away deletes the mailbox after 30 days. Convert it to a shared mailbox or export it first. A shared mailbox over 50 GB, or on hold, still needs a licence.',
  leaver: 'Disable accounts rather than deleting them. Deleting a Microsoft 365 user, or taking its Exchange licence away, removes the mailbox after 30 days.',
  patch: 'Patching restarts devices. Agree a maintenance window for servers and check their last backup first.',
  upgrade: 'Take and test a backup first, and agree a maintenance window.',
  bitlocker: 'Confirm the recovery key is saved (Entra ID, Active Directory or your RMM) before you turn encryption on. Without it, a locked device can’t be recovered.',
  dmarc: 'Moving DMARC to quarantine or reject can block real mail. Check the reports first, and that every service sending for this domain passes SPF or DKIM.',
  parked: 'Make sure nothing sends mail from this domain. These records tell other mail systems to reject all of it.',
  firmware: 'Save the configuration and agree a maintenance window. The update restarts the device and can cut the site’s internet.',
  mfa: 'Keep a break-glass admin account outside any new policy, and test with one person first, so nobody is locked out.',
};
// Where the work is done, for the ticket.
const CONSOLE = { 'Microsoft 365': 'Microsoft 365 and Entra admin centres', 'Google Workspace': 'Google Admin console', 'Active Directory': 'Active Directory Users and Computers', 'Duo Security': 'Duo Admin Panel', Liongard: 'Liongard' };
const consoleOf = systems => [...new Set((systems || []).filter(Boolean).map(x => CONSOLE[x] || (/dashboard|console|portal|admin|host\)/i.test(x) ? x : `${x} console`)))].slice(0, 5).join('; ');
const uniq = l => [...new Set(l.filter(Boolean))];
// Ticket text, in parts so the page can add the Liongard links it knows how to build.
const day = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); };
function ticketParts(a, env, pulledOn, pageName) {
  const cap = t => t ? t[0].toUpperCase() + t.slice(1) : '', refs = Object.entries(a.refs || {}).map(([k, v]) => `${k} ${v.join(', ')}`).join(' · ');
  return {
    head: [`[${cap(a.risk)}] ${a.title}`, `Client: ${env.Name}`, `Ref: OPS-${env.ID}-${a.key}`, `Data as of: ${day(pulledOn) || 'not known'}`, a.systems && a.systems.length ? `System${a.systems.length === 1 ? '' : 's'}: ${a.systems.join(', ')}` : '', a.console ? `Where to do it: ${a.console}` : '', '', a.why, ''],
    items: a.affected.slice(0, 30).map(x => ({ line: `${x.t}${x.d ? ` (${x.d})` : ''}`, link: x.link || null })), count: a.count, more: Math.max(0, a.affected.length - 30),
    tail: ['', ...(a.before ? [`Before you start: ${a.before}`, ''] : []), 'How to fix:', ...a.fix.map((f, i) => `${i + 1}. ${f}`), '', `Owner: ${a.owner} · Effort: ${EFFORT[a.effort]}`, refs ? `Controls: ${refs}` : '', `Source: Liongard Ops Portal, ${pageName}`],
  };
}
const PAGE_NAME = { cyber: 'Cyber security', identity: 'Identity & access', coverage: 'Stack coverage', email: 'Email & domains', network: 'Network & firmware', lifecycle: 'Lifecycle & renewals', licences: 'Licence reconciliation', inspectors: 'Inspector health', wallboard: 'Wallboard', stack: 'Customer stack' };
// The pages each action is found by. If one wasn't read, the action being absent says nothing.
const TILE_OF = { bkfail: 1, bkstale: 1, bkwarn: 1, chg: 1, threats: 1, privmfa: 1, fwd: 1, dark: 1, mfa: 1, edr: 1, patch: 1, encrypt: 1, alerts: 1 };
// One action per backup tool (bkfail-<tool>) and per change window (chg-<time>): the family says which check found it.
const family = k => (/^(bkfail|bkstale|bkwarn|chg|alerts-critical|alerts-high)(?=-|$)/.exec(k) || [k])[0];
const SOURCES = k => /^bk(fail|stale|warn)$/.test(family(k)) ? ['Customer stack'] : family(k) in TILE_OF ? ['Cyber security', ...({ privmfa: ['Identity & access'], mfa: ['Identity & access'], edr: ['Stack coverage'] }[k] || [])]
  : /^alerts-/.test(k) ? ['Cyber security'] : /^(leavers|mspmfa|stale|bypass|licholders|leaverdevices)$/.test(k) ? ['Identity & access']
  : /^(unmanaged|eos-srv|eos-ws|eos-soon|hostfw|avoff|nobackup)$/.test(k) ? ['Stack coverage'] : /^(spoof-|reglock)/.test(k) ? ['Email & domains']
  : /^net-|^netmfa$|^netha$/.test(k) ? ['Network & firmware'] : /^(expired|renewsoon)$/.test(k) ? ['Lifecycle & renewals'] : /^lic-/.test(k) ? ['Licence reconciliation'] : /^(failing|stale-insp|unscheduled)$/.test(k) ? ['Inspector health'] : [];
const canTell = (key, missing, blindTiles) => SOURCES(key).length > 0 && !SOURCES(key).some(p => (missing || []).includes(p)) && !(family(key) in TILE_OF && (blindTiles || []).includes(family(key)));
const RISK = { critical: 100, high: 70, medium: 40, low: 15 };
// Liongard alerts: open = not closed, resolved, completed or silenced (the Wallboard's rule); security = Cyber security's rule.
const alertOpen = a => !/clos|resolv|complete|silenc/i.test(a.status || '');
const alertSec = a => cyber.SEC.test(`${a.name} ${a.inspector}`);
// Alert names in a title: what the alert is, kept short.
const clip = t => { t = String(t || '').trim(); return t.length > 70 ? `${t.slice(0, 67)}…` : t; };
const priKey = a => String(a.priority || '').trim().toLowerCase();
const OWNER = { desk: 'Service desk', sec: 'Security', am: 'Account manager', net: 'Network' };
const EFFORT = { quick: 'Quick fix', medium: 'Some work', project: 'Project' };

function compute(input) {
  const P = input.pulledOn;
  const extra = { pulledOn: P, asOf: input.asOf, stack: input.stack, msp: input.msp, coveragePolicy: input.coveragePolicy, policy: input.coveragePolicy, thresholds: input.thresholds, cyberTriage: input.cyberTriage };
  const ok = r => r && !r.error;
  const safe = (fn, raw) => { try { return ok(raw) ? fn({ ...raw, ...extra }) : null; } catch { return null; } };
  const id = safe(identity.compute, input.id), cov = safe(coverage.compute, input.cov), em = safe(email.compute, input.mail);
  const net = safe(network.compute, input.net), ih = safe(inspectors.compute, input.insp), lic = safe(licences.compute, input.lic), life = safe(lifecycle.compute, input.life);
  // Cyber security with the same identity, coverage and email data as the rest of this page, so the numbers agree.
  const cy = ok(input.cy) ? safe(cyber.compute, { ...input.cy, id: input.id || input.cy.id, cov: input.cov || input.cy.cov, mail: input.mail || input.cy.mail, insp: input.insp || input.cy.insp }) : null;
  const missing = Object.entries({ 'Cyber security': cy, 'Identity & access': id, 'Stack coverage': cov, 'Email & domains': em, 'Network & firmware': net, 'Inspector health': ih, 'Licence reconciliation': lic, 'Lifecycle & renewals': life })
    .filter(([, m]) => !m).map(([n]) => n);

  const actions = [];
  // risk: critical|high|medium|low; affected: [{ t, d, link }] where link = { identityId | deviceId | systemId, systemDetailId }
  const add = a => { if (!a.count) return; const refs = (a.check && MAP[a.check]) || {}; actions.push({ ...a, refs: Object.fromEntries(Object.entries(refs).filter(([, v]) => v.length)) }); };
  // The client's own tools of each kind, so a step can name the console to open.
  const toolsOf = k => cov ? ((cov.cats || []).find(c => c.key === k) || { tools: [] }).tools : [];
  const insOf = items => uniq(items.map(i => i.inspector));
  // Which systems each person has no MFA in. When Liongard only gives an overall "no", the systems the account is in.
  const personOf = i => id && id.rows.find(r => r.id === i.identityId), MFAISH = /microsoft 365|google workspace|duo|jumpcloud|onelogin|okta/i;
  const mfaTools = uniq((input.stack ? input.stack.systems : []).filter(x => x.health !== 'Inactive' && /^(MFA|SSO)/.test(x.role || '')).map(x => x.inspector));
  const mfaIn = r => !r ? [] : (r.mfaMissingIn || []).length ? r.mfaMissingIn : (r.sources || []).filter(x => MFAISH.test(x));
  const mfaSys = items => { const l = uniq(items.flatMap(i => mfaIn(personOf(i)))); return l.length ? l : mfaTools; };
  // Active Directory has no MFA of its own, so an account that lives only there needs an MFA tool in front of it.
  const mfaRow = i => { const r = personOf(i), l = mfaIn(r); return { ...sysRef(i), d: !r ? sysRef(i).d : l.length ? `${(r.mfaMissingIn || []).length ? 'No MFA in' : 'No MFA reported. Check'} ${l.join(', ')}` : `Only in ${(r.sources || []).join(', ') || 'systems with no MFA of their own'}, so it needs ${mfaTools.length ? names(mfaTools, 2) : 'an MFA tool'} in front of it` }; };
  const people = list => list.map(r => ({ t: r.name, d: r.email || r.username || '', link: { identityId: r.id } }));
  const devs = list => list.map(r => ({ t: r.host, d: [r.kind, r.os].filter(Boolean).join(' · '), link: { deviceId: r.id } }));
  const sysRef = i => ({ t: i.t || i.system, d: i.sub || i.d || '', link: { identityId: i.identityId, deviceId: i.deviceId, systemId: i.systemId, systemDetailId: i.systemDetailId, alertId: i.alertId } });

  // ---------- Cyber security: exposure right now ----------
  if (cy) {
    const P = k => cy.posture.find(p => p.key === k && p.count && !p.unknown);
    let p;
    if ((p = P('threats'))) add({ key: 'threats', cat: 'Threats', risk: 'critical', title: `Investigate ${p.count} active threat${p.count === 1 ? '' : 's'}`, why: 'Security tools report threats that are still active.', count: p.count, affected: p.items.map(sysRef), fix: ['Open each detection in the security tool and confirm it is contained or remediated.', 'Isolate any device where the threat is still running.', 'Record the outcome in the client’s ticket.'], systems: insOf(p.items), owner: OWNER.sec, effort: 'medium', page: 'cyber', check: 'malware' });
    if ((p = P('privmfa'))) add({ key: 'privmfa', cat: 'Identity', risk: 'critical', title: `Turn on MFA for ${p.count} admin account${p.count === 1 ? '' : 's'}`, why: 'Admin accounts without MFA are the easiest way into every system they manage.', count: p.count, affected: p.items.filter(i => i.identityId).map(mfaRow), fix: ['Turn on MFA for each account in the systems shown beside it (Conditional Access in Microsoft 365, Duo, or the tool’s own settings).', 'Remove admin rights the account no longer needs.', 'Sign in as one of them, or check the sign-in log, to confirm MFA is asked for.'], before: BEFORE.mfa, systems: mfaSys(p.items), owner: OWNER.desk, effort: 'quick', page: 'identity', check: 'privMfa' });
    if ((p = P('fwd'))) add({ key: 'fwd', cat: 'Email', risk: 'critical', title: `Check ${p.count} external mail forwarding rule${p.count === 1 ? '' : 's'} for a compromised mailbox`, why: `Mail forwarded outside the organisation is a classic sign of a compromised mailbox.${/not reviewed yet/.test(p.detail) ? ' A new rule was added and nobody has reviewed it.' : ''}`, count: p.count, affected: p.items.map(sysRef), fix: cyber.MAILBOX_STEPS.slice(), systems: insOf(p.items).length ? insOf(p.items) : uniq((input.stack ? input.stack.systems : []).filter(x => /Productivity suite/.test(x.role)).map(x => x.inspector)), owner: OWNER.sec, effort: 'quick', page: p.page, check: 'mfa' });
    if ((p = P('dark'))) add({ key: 'dark', cat: 'Identity', risk: 'high', title: 'Reset passwords for credentials exposed on the dark web', why: 'Exposed passwords are used for credential stuffing.', count: p.count, affected: p.items.map(sysRef), fix: ['Reset the password of each person named in the dark web report, and revoke their sessions.', 'Make sure MFA is on for them.', 'Ask them to change it anywhere else they used it.'], systems: insOf(p.items), owner: OWNER.sec, effort: 'quick', page: 'identity', check: 'mfa' });
    if ((p = P('mfa'))) add({ key: 'mfa', cat: 'Identity', risk: 'high', title: `Turn on MFA for ${p.count} user${p.count === 1 ? '' : 's'}`, why: 'These accounts have no MFA, or are missing from an MFA tool you use. Check which on the Identity page: where MFA is missing, a stolen password is enough.', count: p.count, affected: p.items.filter(i => i.identityId).map(mfaRow), fix: ['Enrol each person in the systems shown beside their name.', 'Then require MFA for everyone with a Conditional Access policy, so new people are covered.'], before: BEFORE.mfa, systems: mfaSys(p.items), owner: OWNER.desk, effort: 'quick', page: 'identity', check: 'mfa' });
    if ((p = P('edr'))) add({ key: 'edr', cat: 'Endpoints', risk: 'high', title: `Install EDR on ${p.count} managed device${p.count === 1 ? '' : 's'}`, why: 'Devices without EDR or active antivirus can be compromised without anyone noticing.', count: p.count, affected: p.items.map(sysRef), fix: ['Deploy the client’s EDR to these devices from the RMM.', 'Confirm each one checks in to the EDR console.'], systems: uniq([...(cov ? cov.clientEdr : []), ...toolsOf('rmm')]), owner: OWNER.sec, effort: 'medium', page: 'coverage', check: 'edrAll' });
    // Security alerts Liongard rates Critical or High are on the "Liongard priority" items below (one alert truth,
    // practitioner #3); this item keeps the rest, and its risk is never lower than the highest priority inside it.
    if ((p = P('alerts'))) {
      const allOpen = Array.isArray(input.cy && input.cy.alerts) ? input.cy.alerts.filter(a => alertOpen(a) && alertSec(a)) : null;
      const rest = allOpen ? allOpen.filter(a => !['critical', 'high'].includes(priKey(a))) : null;
      const items = rest ? p.items.filter(i => rest.some(a => a.id === i.alertId)) : p.items;
      const count = rest ? rest.length : p.count;
      if (count) add({ key: 'alerts', cat: 'Threats', risk: 'high', title: `Triage ${count} open security alert${count === 1 ? '' : 's'}${rest ? ' (Liongard priority: Medium or Low)' : ''}`, why: 'Open security alerts in Liongard haven’t been reviewed.', count, affected: items.map(sysRef), fix: ['Review each alert in Liongard; resolve, or record why it’s expected.'], systems: ['Liongard'], owner: OWNER.desk, effort: 'quick', page: 'wallboard', check: 'evidence' });
    }
    if ((p = P('patch'))) add({ key: 'patch', cat: 'Endpoints', risk: 'medium', title: `Fix patching on ${p.count} system${p.count === 1 ? '' : 's'}`, why: 'Failed or missing patches leave known vulnerabilities open.', count: p.count, affected: p.items.map(sysRef), fix: ['Check the patch errors in the RMM and re-run patching.', 'Restart devices that have updates waiting: workstations out of hours, servers in the maintenance window.', 'Check each one shows no updates waiting after its next inspection.'], before: BEFORE.patch, systems: toolsOf('rmm'), owner: OWNER.desk, effort: 'medium', page: 'coverage', check: 'patch' });
    if ((p = P('encrypt'))) add({ key: 'encrypt', cat: 'Endpoints', risk: 'medium', title: `Turn on disk encryption on ${p.count} system${p.count === 1 ? '' : 's'}`, why: 'A lost or stolen device without encryption exposes everything on it.', count: p.count, affected: p.items.map(sysRef), fix: ['Check where the recovery keys are saved, and set the policy that saves them automatically.', 'Turn on BitLocker (or FileVault on Macs).', 'Confirm a recovery key is listed for each device.'], before: BEFORE.bitlocker, systems: toolsOf('rmm'), owner: OWNER.desk, effort: 'medium', page: 'coverage', check: 'encrypt' });
  }

  // ---------- Risky changes nobody has reviewed ----------
  // One action per High change window, with its own "Check this" steps. It closes when the window is marked Expected or
  // Resolved on Cyber security. New forwarding rules are on the mail forwarding action above, and a change an open
  // Critical or High alert already covers isn't listed twice.
  if (cy) {
    const alerts = (Array.isArray(input.cy.alerts) ? input.cy.alerts : []).filter(a => alertOpen(a) && ['critical', 'high'].includes(priKey(a)));
    const TOPICS = [/forward|inbox|mailbox/i, /\bmfa\b|2fa|two.?factor|bypass/i, /conditional access|security defaults/i, /admin|privileg|role/i, /firewall|\bips\b|intrusion|gateway/i, /defender|edr|sensor|anti.?virus|tamper|real.?time/i, /password|lockout/i, /gpo|group policy/i, /user|account/i, /dns|domain|dmarc|spf/i];
    const covered = x => alerts.some(a => a.inspector === x.inspector && Math.abs(new Date(a.created) - new Date(x.at)) <= 3 * 864e5 && TOPICS.some(re => re.test(a.name) && re.test(x.name)));
    const nm = x => String(x.name).replace(/^[^|:]+[|:]\s*/, '').replace(/\s*\|\s*/g, ': ').replace(/\s+(summary|list|count)$/i, '');
    for (const w of cy.clusters.filter(w => w.level === 'High' && !cyber.isReviewed(w.triage))) {
      const items = w.key.filter(x => !x.tech.includes('T1114.003')); if (!items.length || items.every(covered)) continue;
      const what = uniq(items.map(nm)), techs = uniq(items.flatMap(x => x.tech));
      add({ key: `chg-${String(w.start).replace(/[^0-9]/g, '').slice(0, 14)}`, cat: 'Threats', risk: items.some(x => !x.undone && x.critical && x.tech.some(t => /^T1556/.test(t)) || x.tech.includes('T1564.008')) ? 'critical' : 'high', windowStart: w.start,
        title: `Review ${items.length === 1 ? 'a risky change' : `${items.length} risky changes`} from ${day(w.start)}: ${names(what, 2)}`, why: `${cyber.cap1(cyber.reasonFor(items, uniq(items.map(x => x.system))))}. ${w.triage.s === 'Investigating' ? 'Someone is looking into it, but it isn’t closed yet.' : 'Nobody has marked it as expected or resolved.'}`, count: items.length,
        affected: items.map(x => ({ t: nm(x), d: [`${x.system}, ${day(x.at)}`, x.note, ...x.added.slice(0, 3).map(t => `added ${t}`), ...x.removed.slice(0, 3).map(t => `removed ${t}`), ...x.changed.slice(0, 3).map(c => `${c.key} ${c.from} → ${c.to}`)].filter(Boolean).join(' · '), link: { systemId: x.systemId, systemDetailId: x.systemDetailId } })),
        fix: [...cyber.checkFor(techs), 'Mark the window Expected or Resolved on Cyber security. That closes this action.'], systems: uniq(items.map(x => x.inspector)), owner: OWNER.sec, effort: 'medium', page: 'cyber', check: null });
    }
  }

  // ---------- Identity ----------
  if (id) {
    const G = k => (id.groups.find(g => g.key === k) || {}).items || [];
    const rowsOf = items => id.rows.filter(r => items.some(i => i.identityId === r.id));
    const leavers = G('leavers'); if (leavers.length) add({ key: 'leavers', cat: 'Identity', risk: 'high', title: `Remove ${leavers.length} leaver${leavers.length === 1 ? '' : 's'} from the tools they can still reach`, why: 'Disabled in the directory but still present in other tools: their access hasn’t really ended.', count: leavers.length, affected: leavers.map(i => ({ t: i.t, d: i.d, link: { identityId: i.identityId } })), fix: ['Disable each account in the systems shown beside it, and revoke its sessions there.', 'Remove any admin rights and shared mailbox access it still has.', 'Add those systems to the client’s offboarding checklist.'], before: rowsOf(leavers).some(r => r.licences.some(holdsMail) || (r.otherAccess || []).some(x => /microsoft 365|google workspace/i.test(x))) ? BEFORE.leaver : 'Disable accounts rather than deleting them, so nothing they own is lost.', systems: uniq(rowsOf(leavers).flatMap(r => r.otherAccess || [])), owner: OWNER.desk, effort: 'quick', page: 'identity', check: 'leavers' });
    const msp = G('msp'); if (msp.length) add({ key: 'mspmfa', cat: 'Identity', risk: 'critical', title: `Turn on MFA for ${msp.length} of your MSP accounts`, why: 'Your own accounts reach every client, so they need MFA first.', count: msp.length, affected: msp.map(i => ({ t: i.t, d: i.d, link: { identityId: i.identityId } })), fix: ['Turn on MFA for each account in the systems shown beside it.', 'Remove any of these accounts your team no longer uses.'], before: BEFORE.mfa, systems: uniq(rowsOf(msp).flatMap(mfaIn)), owner: OWNER.sec, effort: 'quick', page: 'identity', check: 'privMfa' });
    const stale = G('stale'); if (stale.length) add({ key: 'stale', cat: 'Identity', risk: 'medium', title: `Disable ${stale.length} unused account${stale.length === 1 ? '' : 's'}`, why: 'Accounts nobody uses are an easy, unnoticed way in.', count: stale.length, affected: stale.map(i => ({ t: i.t, d: i.d, link: { identityId: i.identityId } })), fix: ['Ask the client whether anyone still needs each account.', 'Disable the ones nobody needs.', 'Once their mail and files are safe, take the licences back.'], before: rowsOf(stale).some(r => r.licences.some(holdsMail)) ? BEFORE.licence : '', systems: uniq(rowsOf(stale).flatMap(r => r.sources || [])).slice(0, 6), owner: OWNER.desk, effort: 'quick', page: 'identity', check: 'stale' });
    const byp = G('bypass'); if (byp.length) add({ key: 'bypass', cat: 'Identity', risk: 'medium', title: `Review ${byp.length} Duo bypass code${byp.length === 1 ? '' : 's'} and enrolment gap${byp.length === 1 ? '' : 's'}`, why: 'A long-lived bypass code is a way around MFA.', count: byp.length, affected: byp.map(i => ({ t: i.t, d: i.d })), fix: ['Delete bypass codes that are no longer needed; give the rest a short expiry.', 'Finish Duo enrolment for the users listed.'], systems: ['Duo Security'], owner: OWNER.desk, effort: 'quick', page: 'identity', check: 'mfa' });
    const lic2 = G('licence'); if (lic2.length) add({ key: 'licholders', cat: 'Licences', risk: 'low', title: `Reclaim licences from ${lic2.length} account${lic2.length === 1 ? '' : 's'} that don’t need them`, why: 'Disabled, stale and shared accounts holding paid licences cost money every month.', count: lic2.length, affected: lic2.map(i => ({ t: i.t, d: i.d, link: { identityId: i.identityId } })), fix: ['Agree with the client which accounts can lose their licence.', 'Check each account’s mailbox size and whether it’s on hold.', 'Convert mailboxes worth keeping to shared mailboxes.', 'Then take the licences back.'], before: rowsOf(lic2).some(r => r.licences.some(holdsMail)) ? BEFORE.licence : '', systems: uniq(rowsOf(lic2).flatMap(r => r.sources || []).filter(x => /microsoft 365|google workspace/i.test(x))), owner: OWNER.am, effort: 'quick', page: 'licences', check: null });
    const ud = id.userDevices && id.userDevices.exceptions;
    if (ud && ud.leavers.length) add({ key: 'leaverdevices', cat: 'Identity', risk: 'high', title: `Recover devices from ${ud.leavers.length} disabled account${ud.leavers.length === 1 ? '' : 's'}`, why: 'A disabled person is still the user or owner of a device.', count: ud.leavers.length, affected: people(id.rows.filter(r => ud.leavers.includes(r.id))), fix: ['Collect or wipe the device, then reassign it.'], owner: OWNER.desk, effort: 'medium', page: 'identity', check: 'leavers' });
  }

  // ---------- Stack coverage ----------
  if (cov) {
    const live = cov.rows.filter(r => !r.stale && (r.kind === 'Server' || r.kind === 'Workstation'));
    const um = cov.unmanaged.filter(r => !r.stale);
    // Some of the client's tools don't share their device list with Liongard, so a device may be managed there: check first.
    const unsure = um.filter(r => (r.unconfirmed || []).includes('rmm')), where = [...new Set(unsure.flatMap(r => (r.notes || []).map(n => (/^No RMM.*Confirm in (.+)$/.exec(n) || [])[1]).filter(Boolean)))];
    if (um.length) add({ key: 'unmanaged', cat: 'Endpoints', risk: 'high', title: `Bring ${um.length} unmanaged device${um.length === 1 ? '' : 's'} under management`, why: unsure.length ? `No RMM or EDR that reports to Liongard manages these devices. ${unsure.length === um.length ? 'All' : unsure.length} of them may be managed in ${where[0] || 'a tool that doesn’t report its devices'}, so check there first.` : 'Liongard sees these devices, but no RMM or EDR reports managing them, so they may not be patched or protected.', count: um.length, affected: devs(um), fix: [...(unsure.length ? [`First look for these devices in ${where[0] || 'the tools that don’t report devices to Liongard'}: they may already be managed.`] : []), 'Enrol each remaining device in the RMM and EDR, or retire it.'], systems: uniq([...toolsOf('rmm'), ...(cov.clientEdr || [])]), owner: OWNER.desk, effort: 'medium', page: 'coverage', check: 'assets' });
    const eosSrv = live.filter(r => r.eos && r.kind === 'Server'), eosWs = live.filter(r => r.eos && r.kind === 'Workstation');
    if (eosSrv.length) add({ key: 'eos-srv', cat: 'Endpoints', risk: 'high', title: `Upgrade or retire ${eosSrv.length} server${eosSrv.length === 1 ? '' : 's'} on an unsupported OS`, why: 'Unsupported operating systems get no security fixes.', count: eosSrv.length, affected: devs(eosSrv), fix: ['Plan the upgrade or migration; until then, isolate these servers and restrict who can reach them.'], before: BEFORE.upgrade, owner: OWNER.am, effort: 'project', page: 'coverage', check: 'os' });
    if (eosWs.length) add({ key: 'eos-ws', cat: 'Endpoints', risk: 'medium', title: `Replace or upgrade ${eosWs.length} workstation${eosWs.length === 1 ? '' : 's'} on an unsupported OS`, why: 'Unsupported operating systems get no security fixes.', count: eosWs.length, affected: devs(eosWs), fix: ['Upgrade to a supported Windows version, or quote replacements.'], before: BEFORE.upgrade, owner: OWNER.am, effort: 'project', page: 'coverage', check: 'os' });
    const soonOs = live.filter(r => !r.eos && r.supDate && r.supDays != null && r.supDays >= 0 && r.supDays <= 90);
    if (soonOs.length) { const by = soonOs.map(r => r.supDate).sort()[0]; add({ key: 'eos-soon', cat: 'Endpoints', risk: 'low', title: `Plan upgrades for ${soonOs.length} device${soonOs.length === 1 ? '' : 's'} whose operating system loses support from ${new Date(`${by}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`, why: 'After that date they stop getting security fixes.', count: soonOs.length, affected: devs(soonOs), fix: ['Schedule the Windows update or upgrade before the date.'], before: BEFORE.upgrade, owner: OWNER.desk, effort: 'medium', page: 'coverage', check: 'os' }); }
    const fw = live.filter(r => r.firewall === 'bad');
    if (fw.length) add({ key: 'hostfw', cat: 'Endpoints', risk: 'medium', title: `Turn the Windows firewall back on for ${fw.length} device${fw.length === 1 ? '' : 's'}`, why: 'A device firewall that’s off on any profile lets attackers move between machines.', count: fw.length, affected: devs(fw), fix: ['Re-enable Windows Firewall on all profiles, ideally through Group Policy or Intune so it stays on.'], owner: OWNER.desk, effort: 'quick', page: 'coverage', check: 'hostFw' });
    const av = live.filter(r => r.protection === 'off');
    if (av.length) add({ key: 'avoff', cat: 'Endpoints', risk: 'high', title: `Turn antivirus back on for ${av.length} device${av.length === 1 ? '' : 's'}`, why: 'Defender is off and no other antivirus is reported.', count: av.length, affected: devs(av), fix: ['Re-enable Defender real-time protection, or deploy the client’s EDR.'], owner: OWNER.sec, effort: 'quick', page: 'coverage', check: 'malware' });
    const nobk = live.filter(r => (r.missing || []).includes('backup'));
    if (nobk.length) add({ key: 'nobackup', cat: 'Backup', risk: nobk.some(r => r.kind === 'Server') ? 'high' : 'medium', title: `Back up ${nobk.length} device${nobk.length === 1 ? '' : 's'} the coverage policy says need it`, why: 'Without backup, ransomware or a failed disk means lost data.', count: nobk.length, affected: devs(nobk), fix: ['Add these devices to the client’s backup product and confirm the first job succeeds.'], systems: toolsOf('backup'), owner: OWNER.desk, effort: 'medium', page: 'coverage', check: 'backup' });
  }

  // ---------- Backup jobs ----------
  // Failed and overdue jobs from each backup tool's own data (stack.backupJobs): one action per tool, so it goes to the
  // right console. A tool that isn't reporting has no current jobs to list; it's under "Fix failing inspectors".
  const bk = backupJobs(input.stack);
  for (const t of bk.tools) {
    const slug = t.inspector.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (t.failed.n) add({ key: `bkfail-${slug}`, cat: 'Backup', risk: 'high', title: `Fix ${t.failed.n} failed backup job${t.failed.n === 1 ? '' : 's'} in ${t.inspector}`, why: 'The last run failed, so there may be nothing recent to restore from.', count: t.failed.n, affected: t.failed.items,
      fix: [`Open each job in ${t.inspector} and read the error.`, 'Fix the cause: usually credentials, storage space, a locked file or a device that’s offline.', 'Run the job again and confirm it completes.', 'Restore one file to prove the backup works.'], systems: [t.inspector], owner: OWNER.desk, effort: 'medium', page: 'stack', check: 'backup' });
    if (t.overdue.n) add({ key: `bkstale-${slug}`, cat: 'Backup', risk: 'high', title: `Get ${t.overdue.n} overdue backup${t.overdue.n === 1 ? '' : 's'} running again in ${t.inspector}`, why: 'These have no recent backup, even if the last one worked. A failed disk or ransomware would lose everything since then.', count: t.overdue.n, affected: t.overdue.items,
      fix: ['Check whether each device is still in use. If it’s retired, remove its job.', `For the rest, check the schedule and the backup agent in ${t.inspector}, and that the device is online.`, 'Run a backup now and confirm it completes.'], systems: [t.inspector], owner: OWNER.desk, effort: 'medium', page: 'stack', check: 'backup' });
    if (t.warned.n) add({ key: `bkwarn-${slug}`, cat: 'Backup', risk: 'medium', title: `Check ${t.warned.n} backup job${t.warned.n === 1 ? '' : 's'} that finished with warnings in ${t.inspector}`, why: 'The job ran, but some files or settings may have been skipped.', count: t.warned.n, affected: t.warned.items,
      fix: [`Open each job in ${t.inspector} and read the warning.`, 'Fix what was skipped, or record why it’s expected.', 'Check the next run finishes without it.'], systems: [t.inspector], owner: OWNER.desk, effort: 'quick', page: 'stack', check: 'backup' });
  }

  // ---------- Email & domains ----------
  if (em) {
    const spoof = em.domains.filter(d => d.spoofable);
    // Critical only when nothing at all stops a fake: no working SPF (none, or +all) and no DMARC policy.
    const wideOpen = d => /^No SPF record$|\+all\b/i.test(d.spf[1]) && !/quarantine|reject/.test(d.policy || '');
    for (const d of spoof) {
      const recs = em.fixPack.filter(r => r.domain === d.name);
      add({ key: `spoof-${d.name}`, cat: 'Email', risk: d.sends ? (wideOpen(d) ? 'critical' : 'high') : 'medium', title: `Stop ${d.name} being spoofed`, why: d.sends ? 'This domain sends email but doesn’t enforce DMARC, so mail faked in its name can still be delivered.' : 'This domain doesn’t send email and isn’t locked down, so it can be used for convincing phishing.', count: 1,
        affected: [{ t: d.name, d: `Grade ${d.grade} · ${d.dmarc[2] || ''}`, link: d.sys ? { systemId: d.sys.systemId, systemDetailId: d.sys.systemDetailId } : null }],
        // Publishing p=none only turns reports on: the domain stays spoofable until the policy is enforced, so the ticket says both.
        fix: [...recs.map(r => `Publish ${r.type} at ${r.host}: ${r.value}`), ...(d.fix || []).filter(f => /DMARC|SPF|DKIM/i.test(f)), ...(d.sends && !(d.fix || []).some(f => /quarantine/.test(f)) ? ['Move DMARC to p=quarantine, then p=reject, once the reports are clean'] : []), ...(d.sends ? ['Close this only when DMARC is at p=quarantine or p=reject. Monitoring on its own (p=none) doesn’t stop spoofing.'] : [])],
        before: d.sends ? BEFORE.dmarc : BEFORE.parked, systems: [d.dnsHost ? `${d.dnsHost} (DNS host)` : 'DNS host'], console: d.dnsHost ? `${d.dnsHost} DNS settings` : 'The DNS host’s settings page', owner: OWNER.desk, effort: d.sends ? 'medium' : 'quick', page: 'email', check: 'dmarc' });
    }
    const unlocked = em.domains.filter(d => d.locked === 'no');
    if (unlocked.length) add({ key: 'reglock', cat: 'Email', risk: 'low', title: `Turn on registrar lock for ${unlocked.length} domain${unlocked.length === 1 ? '' : 's'}`, why: 'Without a transfer lock a domain can be hijacked.', count: unlocked.length, affected: unlocked.map(d => ({ t: d.name, d: d.registrar || '' })), fix: ['Turn on the transfer lock for each domain at its registrar.'], systems: uniq(unlocked.map(d => d.registrar)), owner: OWNER.desk, effort: 'quick', page: 'email', check: 'dmarc' });
  }

  // ---------- Network ----------
  // Real findings only: an inspector that isn't reporting is a monitoring problem (listed under "Fix failing inspectors"),
  // and a finding from a stale inspector is labelled and listed after the others, since it may already be fixed.
  // A hardware warranty is a renewal: when Lifecycle lists it, it isn't repeated here.
  const key = h => String(h || '').split('.')[0].trim().toLowerCase(), warr = new Set(life ? life.rows.filter(r => r.type === 'Warranty').flatMap(r => r.hosts || String(r.asset || '').split(', ')).map(key) : []);
  if (net) for (const c of net.cards) {
    const bad = c.rows.filter(r => r[2] === 'bad' && r[0] !== 'Inspector' && !isHa(r) && !(/warranty/i.test(r[0]) && warr.has(key(c.site))));
    if (!bad.length) continue;
    const staleSrc = !!c.quiet;
    add({ key: `net-${c.systemId || c.name}`, cat: 'Network', risk: 'high', older: staleSrc, title: `Fix ${c.name} (${c.site}): ${bad.map(r => `${r[0]} ${String(r[1]).toLowerCase()}`).slice(0, 2).join(', ')}`, why: 'This network device has critical findings. The steps below follow what was found.', count: bad.length,
      affected: bad.map(r => ({ t: r[0], d: String(r[1]), link: { systemId: c.systemId, systemDetailId: c.systemDetailId } })), fix: [staleSrc ? 'First confirm it’s still true: this inspector’s data is out of date (fix the inspector, then re-check).' : '', ...netSteps(bad)].filter(Boolean), before: bad.some(r => /firmware/i.test(r[0])) ? BEFORE.firmware : '', systems: [`${c.name} (${c.site})`], console: `${c.name} admin page`, owner: OWNER.net, effort: bad.every(r => NET_QUICK.test(r[0]) && !NET_DATED.test(`${r[0]} ${r[1]}`)) ? 'quick' : 'medium', page: 'network', check: 'boundary' });
  }

  // No failover pair is a design choice that usually means buying a second firewall, not a fault to fix today.
  const noHa = net ? net.cards.filter(c => c.rows.some(r => isHa(r) && (r[2] === 'warn' || r[2] === 'bad') && /not configured|^(off|no|disabled)$/i.test(String(r[1]).trim()))) : [];
  if (noHa.length) add({ key: 'netha', cat: 'Network', risk: 'low', title: `Decide whether ${noHa.length === 1 ? 'a firewall needs' : `${noHa.length} firewalls need`} a failover pair`, why: 'If the firewall fails, the site is offline until it’s replaced. That can be acceptable at a small site.', count: noHa.length, affected: noHa.map(c => ({ t: c.site || c.name, d: `${c.name} · high availability not configured`, link: { systemId: c.systemId, systemDetailId: c.systemDetailId } })),
    fix: ['Ask the client how long each site could work without internet.', 'If that’s less than a replacement takes, quote a second firewall and set up high availability.', 'If not, mark this Risk accepted and note who agreed.'], before: BEFORE.firmware.replace('The update restarts', 'Setting up the pair restarts'), systems: noHa.map(c => c.name), owner: OWNER.am, effort: 'project', page: 'network', check: null });

  // The people who manage the firewalls, switches and Wi-Fi: the same accounts as Network & firmware's "Network admins without MFA".
  const netAdmins = net ? net.admins.filter(a => a.mfa === 'NO' && a.access !== 'None') : [];
  if (netAdmins.length) add({ key: 'netmfa', cat: 'Identity', risk: 'high', title: `Turn on MFA for ${netAdmins.length} network admin account${netAdmins.length === 1 ? '' : 's'}`, why: 'These accounts can change the firewall, switch or Wi-Fi settings, and the device or its dashboard reports no MFA on them.', count: netAdmins.length, affected: netAdmins.map(a => ({ t: a.name, d: [a.where, a.access, a.notes].filter(Boolean).join(' · ') })),
    fix: ['Turn on two-factor sign-in for each account in the device or its cloud dashboard.', 'Remove accounts nobody needs, and any that aren’t in the client’s directory.', 'If someone signs in through single sign-on that already asks for MFA, mark this Not applicable and say so.'], before: 'Keep one tested admin sign-in open while you turn it on, so you can’t lock yourself out of the device.', systems: uniq(netAdmins.map(a => a.where)), console: 'Each device’s admin page, or its cloud dashboard', owner: OWNER.net, effort: 'quick', page: 'network', check: 'privMfa' });

  // ---------- Lifecycle ----------
  if (life) {
    const exp = life.rows.filter(r => r.days < 0 && !/^OS support/.test(r.type));   // still listed however long ago: not renewed is not done (OS support is covered above; Lifecycle drops anything over 2 years old)
    if (exp.length) add({ key: 'expired', cat: 'Renewals', risk: exp.some(r => /certificate|domain/i.test(r.type)) ? 'high' : 'medium', title: `Renew ${exp.length} expired item${exp.length === 1 ? '' : 's'} (certificates, warranties, subscriptions)`, why: 'Expired certificates break services; expired warranties and subscriptions leave gaps in support and protection.', count: exp.length, affected: exp.map(r => ({ t: r.what, d: `${r.asset} · expired ${-r.days} days ago`, link: r.ref || null })), fix: ['Renew or replace each item, or record that it’s no longer needed.'], owner: OWNER.am, effort: 'quick', page: 'lifecycle', check: null });
    const soon = life.rows.filter(r => r.days >= 0 && r.days <= 30 && !/^OS support/.test(r.type));   // an OS losing support is an upgrade, not a renewal (below)
    if (soon.length) add({ key: 'renewsoon', cat: 'Renewals', risk: 'low', title: `Renew ${soon.length} item${soon.length === 1 ? '' : 's'} due in the next 30 days`, why: 'Renewing before expiry avoids outages and support gaps.', count: soon.length, affected: soon.map(r => ({ t: r.what, d: `${r.asset} · in ${r.days} days`, link: r.ref || null })), fix: ['Quote and renew before the date.'], owner: OWNER.am, effort: 'quick', page: 'lifecycle', check: null });
  }

  // ---------- Licences ----------
  if (lic) for (const a of lic.actions.filter(a => a.sev === 'bad'))
    add({ key: `lic-${a.a.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)}`, cat: 'Licences', risk: 'medium', title: a.a.replace(/\.$/, ''), why: a.b, count: 1, affected: [], fix: licSteps(a), before: /^(remove|reclaim|take)/i.test(a.a) && holdsMail(a.a) ? BEFORE.licence : '', owner: OWNER.am, effort: 'quick', page: 'licences', check: null });

  // ---------- Evidence: inspectors that aren't reporting ----------
  if (ih) {
    const failing = ih.rows.filter(r => r.health === 'Failing');
    if (failing.length) add({ key: 'failing', cat: 'Monitoring', risk: 'medium', title: `Fix ${failing.length} Liongard inspector${failing.length === 1 ? '' : 's'} that ${failing.length === 1 ? 'is' : 'are'} failing`, why: 'While an inspector fails, problems in that tool can’t be seen: this list may be missing items.', count: failing.length, affected: failing.map(r => ({ t: r.name, d: r.why, link: { systemId: r.systemId, systemDetailId: r.systemDetailId } })), fix: ['Open each launchpoint in Liongard and fix the credentials or agent it reports.'], systems: ['Liongard'], owner: OWNER.desk, effort: 'quick', page: 'inspectors', check: 'evidence' });
    // stale and unscheduled launchpoints, by Inspector health's own definition (inspectors.freshness).
    const F = inspectors.freshness, staleSched = ih.rows.filter(r => F.stale(r) && !r.unscheduled), unsched = ih.rows.filter(F.unscheduled);
    if (staleSched.length) add({ key: 'stale-insp', cat: 'Monitoring', risk: 'medium', title: `Get ${staleSched.length} Liongard inspector${staleSched.length === 1 ? '' : 's'} reporting on schedule again`, why: 'Their data is older than two scheduled runs, so problems in those tools may be missing from this list.', count: staleSched.length, affected: staleSched.map(r => ({ t: r.name, d: r.why, link: { systemId: r.systemId, systemDetailId: r.systemDetailId } })), fix: ['Run each launchpoint in Liongard and fix whatever stopped it (agent offline, credentials, schedule).'], systems: ['Liongard'], owner: OWNER.desk, effort: 'quick', page: 'inspectors', check: 'evidence' });
    if (unsched.length) add({ key: 'unscheduled', cat: 'Monitoring', risk: 'low', title: `Put ${unsched.length} Liongard launchpoint${unsched.length === 1 ? '' : 's'} on a schedule`, why: 'They only update when someone runs them by hand, so their data goes stale without any alert.', count: unsched.length, affected: unsched.map(r => ({ t: r.name, d: r.why, link: { systemId: r.systemId, systemDetailId: r.systemDetailId } })), fix: ['Set each launchpoint to run daily in Liongard.'], systems: ['Liongard'], owner: OWNER.desk, effort: 'quick', page: 'inspectors', check: 'evidence' });
  }

  // ---------- Liongard alerts rated Critical or High ----------
  // One action per kind of alert ("BitLocker not enabled", 6 devices), so each has one owner and one fix. An alert about
  // something another action already lists is left out here: that action says so, and takes the alert's priority if it's
  // higher (Liongard Critical stays Critical).
  if (ok(input.cy) && Array.isArray(input.cy.alerts)) {
    const open = input.cy.alerts.filter(alertOpen);
    const targetOf = a => (/"([^"]+)"\s*$/.exec(a.name || '') || [])[1] || '', typeOf = a => String(a.name || '').replace(/\s*\|\s*"[^"]*"\s*$/, '').replace(/^[^|]+\|\s*/, '').replace(/\s*\|\s*/g, ': ') || a.name;
    const SAME = [[/bitlocker|encrypt/i, /^encrypt$/], [/\bmfa\b|2fa|two.?factor|multi.?factor/i, /^(privmfa|mspmfa|mfa|netmfa)$/], [/forward/i, /^fwd$/], [/defender|anti.?virus|real.?time/i, /^(avoff|edr)$/], [/patch|updates?\b/i, /^patch$/], [/firewall/i, /^(hostfw|net-.*)$/], [/end of (life|support)|unsupported/i, /^eos-/], [/backup/i, /^bk|^nobackup$/], [/expir|renew|warranty|certificate/i, /^(expired|renewsoon)$/], [/stale|inactive|dormant/i, /^stale$/], [/threat|malware|infect/i, /^threats$/], [/dmarc|spf|spoof/i, /^spoof-/]];
    const words = v => String(v || '').toLowerCase().split(/[^\p{L}\p{N}_.@-]+/u).flatMap(w => [w, w.split('.')[0]]).filter(w => w.length >= 4);
    const coveredBy = a => { const t = targetOf(a).toLowerCase(); if (!t) return null; const tw = new Set(words(t));
      return actions.find(x => SAME.some(([re, k]) => re.test(typeOf(a)) && k.test(x.key)) && x.affected.some(f => { const n = String(f.t || '').toLowerCase(); return n.length >= 4 && (n === t || tw.has(n) || (n.includes(' ') && t.includes(n))); })) || null; };
    for (const [pri, risk] of [['Critical', 'critical'], ['High', 'high']]) {
      const kinds = new Map();
      for (const a of open.filter(a => priKey(a) === risk).sort((a, b) => String(b.created).localeCompare(String(a.created)))) {
        const by = coveredBy(a); if (by) { by.alerts = (by.alerts || 0) + 1; if (RISK[risk] > RISK[by.risk]) by.risk = risk; continue; }
        const t = typeOf(a); (kinds.get(t) || kinds.set(t, []).get(t)).push(a);
      }
      for (const [type, list] of kinds) add({ key: `alerts-${risk}-${createHash('sha256').update(type.toLowerCase()).digest('hex').slice(0, 8)}`, cat: 'Alerts', risk, title: `Resolve ${list.length} open ${pri} alert${list.length === 1 ? '' : 's'}: ${clip(type)}`, why: `Liongard rates ${list.length === 1 ? 'this alert' : 'these alerts'} ${pri}, and ${list.length === 1 ? 'it is' : 'they are'} still open.`, count: list.length, liongardPriority: pri,
        affected: list.slice(0, 200).map(a => ({ t: targetOf(a) || type, d: `Liongard priority: ${pri}${a.inspector ? ` · ${a.inspector}` : ''}${a.created ? ` · raised ${String(a.created).slice(0, 10)}` : ''}`, link: { alertId: a.id } })),
        fix: ['Open each alert in Liongard and fix the cause, or record why it is expected and close it.', 'If an alert keeps coming back, adjust the alert rule rather than ignoring it.'], systems: uniq(list.map(a => a.inspector)), owner: OWNER.desk, effort: 'quick', page: 'wallboard', check: null });
    }
    for (const x of actions) if (x.alerts) x.why = `${x.why} Liongard also has ${x.alerts} open alert${x.alerts === 1 ? '' : 's'} about this.`;
  }

  // ---------- Rank ----------
  // Score = risk + a little for scale (log of what's affected) + a little for quick wins at the same risk.
  for (const a of actions) { a.before = a.before || ''; a.systems = uniq(a.systems || []); if (!a.console) a.console = consoleOf(a.systems); a.ticketParts = ticketParts(a, input.environment, P, PAGE_NAME[a.page] || a.page); }
  for (const a of actions) a.score = RISK[a.risk] + Math.min(15, Math.round(Math.log2(1 + a.count) * 4)) + (a.effort === 'quick' ? 3 : 0) - (a.older ? 10 : 0);   // out-of-date data ranks lower, but a serious finding stays serious until it's checked
  actions.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  // Statuses saved on this computer (done, in progress, accepted risk, not applicable). An item marked done or accepted
  // reopens by itself when it gets worse (more affected than when it was marked), and says so.
  const saved = input.statuses || {};
  actions.forEach(a => {
    a.ownerLabel = a.owner; a.effortLabel = EFFORT[a.effort]; a.quickWin = a.effort === 'quick' && (a.risk === 'critical' || a.risk === 'high');
    const st = saved[a.key];
    a.status = st ? st.status : 'open'; a.statusAt = st ? st.at : null; a.assignee = (st && st.owner) || ''; a.approver = (st && st.approver) || ''; a.until = (st && st.until) || null; a.ticket = st && st.status === 'ticketed' ? st.ticket || '' : '';
    // Marked done before this data was pulled, and Liongard still finds it: say so (it reopens if it got worse, below).
    if (st && st.status === 'done' && P && new Date(P) > new Date(st.at) && family(a.key) !== 'chg') a.verify = 'still';   // a change stays in the history once it's been looked at
    if (st && ['done', 'accepted', 'na'].includes(st.status) && st.count != null && a.count > st.count) { a.status = 'open'; a.reopened = `Reopened: ${a.count} affected now, ${st.count} when it was marked ${st.status === 'done' ? 'done' : st.status === 'accepted' ? 'accepted' : 'not applicable'} on ${String(st.at).slice(0, 10)}`; }
  });
  const isOpen = a => a.status === 'open' || a.status === 'progress' || a.status === 'ticketed';   // ticketed = open, worked in the PSA
  const all = actions, open = all.filter(isOpen);
  // Work done (New 3): items marked done that Liongard no longer finds. Confirmed only by data pulled after the mark;
  // marked after this pull, they wait for the next one. Nothing here is inferred for items nobody marked.
  // "No longer found" only counts when the page that finds it was read this time, and its check could be made.
  // Backup results come only from Liongard's metrics, so they can't be called fixed while a backup tool is quiet.
  const quiet = [...(bk.evidence.ok ? [] : ['bkfail', 'bkwarn']), ...(bk.overdueEvidence.ok ? [] : ['bkstale']), ...(cy && cy.chgRead ? [] : ['chg'])];
  const blindTiles = [...new Set([...(cy ? cy.posture.filter(p => p.unknown).map(p => p.key) : Object.keys(TILE_OF)), ...quiet])];
  const live = new Set(actions.map(a => a.key));
  const fixed = Object.entries(saved).filter(([k, st]) => st && st.status === 'done' && !live.has(k) && family(k) !== 'chg')
    .map(([key, st]) => ({ key, title: st.title || key, markedAt: st.at, unread: !canTell(key, missing, blindTiles), confirmedAt: canTell(key, missing, blindTiles) && P && new Date(P) > new Date(st.at) ? P : null }))
    .sort((a, b) => String(b.markedAt).localeCompare(String(a.markedAt)));
  const n = r => open.filter(a => a.risk === r).length;
  const qw = open.filter(a => a.quickWin);
  // The verdict names what's wrong ("2 domains can be spoofed"), worst first: counts are on the tiles.
  const fam = new Map(); for (const a of open) { const f = a.key.startsWith('spoof-') ? 'spoof' : /^net-/.test(a.key) ? 'net' : family(a.key); fam.set(f, (fam.get(f) || 0) + (f === 'spoof' || f === 'net' || f === 'chg' ? 1 : a.count)); }
  const reasons = [...fam].map(([f, c]) => cyber.problem(f, c)).filter(Boolean), said = cyber.joinAnd(reasons.slice(0, 2));
  const closed = all.filter(a => !isOpen(a));
  // Coming due (All clients board): lifecycle items expired in the last 30 days or due in the next 30, grouped by type.
  // Counts and the first date only: no asset names, so nothing about people or devices leaves this client's pages.
  const due = [];
  if (life) {
    const by = new Map();
    for (const r of life.rows.filter(x => x.days >= -30 && x.days <= 30)) {
      const g = by.get(r.type) || { type: r.type, n: 0, first: r.date, days: r.days };
      g.n++; if (r.days < g.days) { g.days = r.days; g.first = r.date; }
      by.set(r.type, g);
    }
    due.push(...[...by.values()].sort((a, b) => a.days - b.days || a.type.localeCompare(b.type)));
  }
  // Every dated lifecycle item from 30 days ago to 13 months ahead, as date and type only, for the All clients forecast.
  const dates = life ? life.rows.filter(r => r.days >= -30 && r.days <= 400 && r.date).map(r => ({ date: r.date, type: r.type })).slice(0, 500) : [];
  return {
    environment: input.environment, pulledOn: P, source: input.source, actions, missing, blindTiles, reasons, backup: { tools: bk.tools.map(t => ({ inspector: t.inspector, failed: t.failed.n, overdue: t.overdue.n })), evidence: bk.evidence, overdueEvidence: bk.overdueEvidence }, fixed, due, dates,
    // Items added from the Compliance drill-down; their state is what the last Compliance load found (saved with them).
    remediation: Object.entries(input.remediation || {}).map(([id, r]) => ({ id, ...r, state: r.status === 'done' ? (['verified', 'reopened'].includes(r.state) ? r.state : 'awaiting') : r.state === 'fixed' ? 'fixed' : r.status })).sort((a, b) => ['Critical', 'High', 'Medium', 'Low'].indexOf(a.sev) - ['Critical', 'High', 'Medium', 'Low'].indexOf(b.sev)),
    // Tiles count open work (open or in progress); completed, accepted and not-applicable items are counted separately.
    kpis: [
      { k: 'Open actions', v: open.length, s: `${n('critical')} critical · ${n('high')} high · ${n('medium')} medium · ${n('low')} low`, sev: open.length ? (n('critical') ? 'bad' : 'warn') : 'ok' },
      { k: 'Critical', v: n('critical'), s: n('critical') ? 'Fix first' : 'None', sev: n('critical') ? 'bad' : 'ok' },
      { k: 'High', v: n('high'), s: n('high') ? 'Fix this week' : 'None', sev: n('high') ? 'warn' : 'ok' },
      { k: 'Quick wins', v: qw.length, s: 'Critical or high risk, quick to fix', sev: qw.length ? 'warn' : 'ok' },
      { k: 'Completed', v: closed.length, s: closed.length ? `${closed.filter(a => a.status === 'done').length} done · ${closed.filter(a => a.status === 'accepted').length} risk accepted · ${closed.filter(a => a.status === 'na').length} not applicable` : 'Nothing marked yet', sev: 'info' },
    ],
    summary: [
      open.length ? `${said ? `${cyber.cap1(said)}. ` : ''}${open.length} open action${open.length === 1 ? '' : 's'}: ${n('critical')} critical, ${n('high')} high${closed.length ? `; ${closed.length} already completed or accepted` : ''}.` : all.length ? `All ${all.length} actions for ${input.environment.Name} are completed or accepted.` : missing.length ? 'Nothing to fix in the data that could be read, but some pages couldn’t be.' : 'Nothing to fix from the data Liongard has for this client.',
      ...open.slice(0, 4).map(a => `${a.title.replace(/\.\s/g, ', ')}. ${a.why}`),
      all.some(a => a.reopened) ? `${all.filter(a => a.reopened).length} item${all.filter(a => a.reopened).length === 1 ? ' was' : 's were'} reopened because ${all.filter(a => a.reopened).length === 1 ? 'it' : 'they'} got worse since being marked done.` : '',
      qw.length ? `${qw.length} quick win${qw.length === 1 ? '' : 's'}: high-risk items that take minutes, not days.` : '',
      missing.length ? `Not included because the data couldn’t be read: ${missing.join(', ')}.` : '',
    ].filter(Boolean),
  };
}

module.exports = { canTell, ticketParts, BEFORE, id: 'actions', usesStack: true, partsOnly: true, collect, compute };
