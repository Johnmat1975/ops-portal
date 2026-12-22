// Monthly maintenance: backup jobs, email & domains and firmware. Three short sections built from pages that already
// exist (Email, Network and the backup rules in stack.js), so nothing extra is read from Liongard and the numbers match.
// A clean result needs a tool that reported on schedule; otherwise it's a monitoring gap, never "0".
const STACK = require('./stack');
const { names } = require('./hints');
const s1 = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);

// input: { stack (computeEnv), mail, net (page models or null) } → sections in the page's own shape.
function sections({ stack, mail, net }) {
  const out = [], base = (key, t, page) => ({ key, t, page, checks: [], gaps: [], bars: null, read: true });
  // A check with a count; or, when it found nothing and `ev` can't vouch for that, a gap saying why.
  const put = (s, key, t, count, sev, detail, items, todo, ev) => {
    if (!count && ev && !ev.ok) { s.gaps.push({ t, d: `Not checked: ${ev.why}.` }); return; }
    s.checks.push({ key, t, count, sev: count ? sev : 'ok', detail, items: items.slice(0, 200), page: s.page, todo: count ? todo : '' });
  };

  // ---------- Backup jobs ----------
  const b = base('backup', 'Backup jobs', 'coverage'), jobs = stack && STACK.backupJobs(stack);
  if (!jobs) { b.read = false; b.note = 'Couldn’t read the backup tools from Liongard. Refresh to try again.'; out.push(b); }
  else if (jobs.tools.length) {
    const all = k => jobs.tools.flatMap(t => t[k].items.map(i => ({ t: i.t, d: `${t.inspector}: ${i.d || ''}` }))), n = k => jobs.tools.reduce((x, t) => x + t[k].n, 0);
    put(b, 'bkfail', 'Failed backup jobs', n('failed'), 'bad', n('failed') ? names(all('failed').map(i => i.t)) : 'No failed jobs reported', all('failed'), 'Open each job in the backup tool, fix the cause and run it again.', jobs.evidence);
    put(b, 'bkstale', 'Backups that are overdue', n('overdue'), 'bad', n('overdue') ? names(all('overdue').map(i => i.t)) : 'Every job with a last-run date ran on time', all('overdue'), 'Find out why each one stopped running, then run it and check it finishes.', jobs.overdueEvidence);
    if (n('warned')) put(b, 'bkwarn', 'Backup jobs that finished with warnings', n('warned'), 'warn', names(all('warned').map(i => i.t)), all('warned'), 'Read each warning: files may have been skipped.', jobs.evidence);
    out.push(b);
  }

  // ---------- Email & domains ----------
  const e = base('email', 'Email & domains', 'email');
  if (!mail) { e.read = false; e.note = 'Couldn’t read the domains and certificates from Liongard. Refresh to try again.'; out.push(e); }
  else if ((mail.domains || []).length || (mail.certs || []).length || (mail.unread || []).length) {
    const ev = re => (stack ? STACK.evidence(stack, s => re.test(s.inspector), { any: false }) : { ok: false, why: 'Inspector health couldn’t be read' });
    const dns = ev(/^Internet Domain\/DNS$/), tls = ev(/^TLS\/SSL$/), D = mail.domains || [], C = mail.certs || [];
    const spoof = D.filter(d => d.spoofable), due = C.filter(t => t.state === 'fail' || (t.days != null && t.days <= 30)), reg = D.filter(d => d.regDays != null && d.regDays <= 60);
    if (D.length || !dns.none) put(e, 'spoof', 'Domains that can be spoofed', spoof.length, spoof.some(d => d.sends) ? 'bad' : 'warn', spoof.length ? names(spoof.map(d => d.name)) : 'Every domain is protected', spoof.map(d => ({ t: d.name, d: d.sends ? 'Sends email' : 'Doesn’t send email' })), 'Publish the DNS records in the Email page’s fix pack.', dns);
    if (C.length || !tls.none) put(e, 'certs', 'Certificates expired or due in 30 days', due.length, due.some(t => t.state === 'fail') ? 'bad' : 'warn', due.length ? names(due.map(t => t.site || t.name)) : 'No certificate is due', due.map(t => ({ t: t.site || t.name, d: t.days == null ? '' : t.days < 0 ? `Expired ${s1(-t.days, 'day')} ago` : `${s1(t.days, 'day')} left` })), 'Renew these certificates, or confirm they renew by themselves.', tls);
    if (D.length) put(e, 'reg', 'Domain registrations due in 60 days', reg.length, 'warn', reg.length ? names(reg.map(d => d.name)) : 'No registration is due', reg.map(d => ({ t: d.name, d: d.regDays < 0 ? 'Expired' : `${s1(d.regDays, 'day')} left` })), 'Check auto-renew is on, or renew them.', dns);
    if ((mail.unread || []).length) e.gaps.push({ t: `${mail.unread.length} ${mail.unread.length === 1 ? 'domain or certificate' : 'domains or certificates'} couldn’t be read`, d: `${names(mail.unread.map(u => u.name))}.` });
    out.push(e);
  }

  // ---------- Firmware ----------
  const f = base('firmware', 'Firmware', 'network');
  if (!net) { f.read = false; f.note = 'Couldn’t read the network devices from Liongard. Refresh to try again.'; out.push(f); }
  else if ((net.cards || []).length || (net.firmware || []).length) {
    const drift = (net.firmware || []).filter(x => x.status === 'Drift'), old = stack ? stack.findings.filter(x => !x.old && (x.caps || []).includes('network') && /firmware|software version/i.test(x.label)) : [];
    const ev = stack ? STACK.evidence(stack, s => (s.caps || []).includes('network')) : { ok: false, why: 'Inspector health couldn’t be read' };
    if ((net.firmware || []).length) put(f, 'fwdrift', 'Models on mixed firmware versions', drift.length, 'warn', drift.length ? names(drift.map(x => x.model)) : 'Matching devices run the same version. Liongard doesn’t say whether it’s the newest', drift.map(x => ({ t: x.model, d: `${x.versions.join(', ')} on ${names(x.devices)}` })), 'Bring each model to one supported version, in a maintenance window.', ev);
    if (old.length) put(f, 'fwold', 'Firmware problems reported', old.length, old.some(x => x.sev === 'bad') ? 'bad' : 'warn', names(old.map(x => x.system)), old.map(x => ({ t: x.system, d: `${x.label}: ${x.value}` })), 'Update the firmware in a maintenance window, after a configuration backup.', ev);
    out.push(f);
  }
  for (const s of out) { const open = s.checks.filter(c => c.count); s.open = open.length; s.state = !s.read || (!s.checks.length && s.gaps.length) ? 'unknown' : open.some(c => c.sev === 'bad') ? 'act' : open.length ? 'review' : 'ok'; }
  return out;
}

// The page with the three sections in place (after Devices & coverage) and its tiles and summary counting them.
function add(model, input) {
  const more = sections(input), at = model.sections.findIndex(s => s.key === 'devices') + 1, all = [...model.sections.slice(0, at), ...more, ...model.sections.slice(at)];
  const n = sev => all.reduce((x, s) => x + s.checks.filter(c => c.count && c.sev === sev).length, 0), named = st => all.filter(s => s.state === st).map(s => s.t);
  const set = { 'Checks run': { v: all.reduce((x, s) => x + s.checks.filter(c => c.count !== null).length, 0), s: `Across ${all.filter(s => s.read).length} areas` },
    'Need action': { v: n('bad'), s: named('act').join(', ') || 'Nothing urgent', sev: n('bad') ? 'bad' : 'ok' }, 'To review': { v: n('warn'), s: named('review').join(', ') || (n('warn') ? 'In the areas that need action' : 'Nothing to review'), sev: n('warn') ? 'warn' : 'ok' },
    'Monitoring gaps': { v: all.reduce((x, s) => x + s.gaps.length, 0) + (model.notCovered || []).length } };
  const act = more.filter(s => s.state === 'act'), unread = more.filter(s => !s.read);
  const summary = (model.summary || []).filter(l => !(act.length && /^Nothing needs urgent action/.test(l)));
  if (act.length) summary.splice(1, 0, `${summary.length && /^Needs action/.test(summary[0]) ? 'Also needs action' : 'Needs action this month'}: ${act.map(s => `${s.t.toLowerCase()} (${s.checks.filter(c => c.count && c.sev === 'bad').map(c => c.t.toLowerCase()).join(', ')})`).join('; ')}.`);
  if (unread.length) summary.push(`${cap(names(unread.map(s => s.t.toLowerCase())))} couldn’t be read. Refresh to try again.`);
  return { ...model, sections: all, missing: [...(model.missing || []), ...unread.map(s => s.t)], kpis: model.kpis.map(k => (set[k.k] ? { ...k, ...set[k.k] } : k)), summary };
}
module.exports = { sections, add };
