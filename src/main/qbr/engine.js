// QBR builder, main process: the facts for one client's review, from the same page models the rest of the app shows, and
// the checks on everything the page sends back. Pure: no Liongard calls, no files, no clock.
//
// Rules (the app's "never a false all-clear"):
//   - a figure whose source couldn't be read, or with nothing to count (0 of 0), is left out, never shown as 0 or 100%;
//   - a win is claimed only when Liongard's data shows it: a figure that improved since the last finished review, or an
//     item marked done that Liongard no longer finds. Marked done but not re-checked yet: the MSP must confirm it;
//   - our own housekeeping (failing inspectors, alerts to triage, the MSP's own accounts) is for the team, not the client;
//   - no price is ever invented: costs start blank.
const Q = require('../../renderer/qbr/slides');
const { utcDate } = require('../metric-signals');
const { canTell } = require('../panels/actions');
const { computeEnv, EVIDENCE_DAYS } = require('../stack');
const { profileOf } = require('../stack-catalog');
const { seatPlan } = require('../panels/licences-rules');
const { parsePrice } = require('../validate');
const { pl } = Q;

const has = (n, one = 'has', many = 'have') => (n === 1 ? one : many);
const it = (n, one, many) => (n === 1 ? one : many);
// Client-facing wording per Action plan item. t: the finding, b: why it matters, a: the action, w: the win once fixed.
// i: what happens if the decision waits. now: can't wait for a meeting (deal with it, and tell the client, first).
// ask: the client decides (money, scope or disruption). pin: always starts in the review. days: suggested time after the meeting.
// THE RULE: a sentence here may say no more than the data behind it. "No MFA", "no protection" and "not managed" are only
// for records that show exactly that; anything partial or unconfirmed has its own wording (see split below).
// checks these claims against the evidence and bars absolute words.
const WORDS = {
  threats: { t: n => `Our security tools list ${pl(n, 'possible threat')} to check`, b: 'Each one needs to be looked at and confirmed as cleared.', a: n => `Check and clear ${pl(n, 'possible threat')}`, w: 'The possible threats we raised are no longer listed', now: true, done: n => pl(n, 'possible threat') },
  privmfa: { t: n => `${pl(n, 'administrator account')} ${has(n)} no second sign-in step`, b: 'Administrators can change settings for everyone, so these accounts are valuable targets.', a: n => `Turn on a second sign-in step for ${pl(n, 'administrator account')}`, w: 'The administrator sign-in gaps we raised have been closed' },
  'privmfa-part': { t: (n, x) => `${pl(n, 'administrator account')} ${it(n, 'isn’t', 'aren’t')} set up for the second sign-in step in ${x || 'every system'}`, b: 'Any system without it relies on the password alone, and these accounts can change settings for everyone.', a: (n, x) => `Turn on the second sign-in step for ${pl(n, 'administrator account')} in ${x || 'every system'}`, w: 'The administrator sign-in gaps we raised have been closed' },
  mfa: { t: n => `${pl(n, 'account')} ${has(n)} no second sign-in step`, b: 'A stolen password could be enough to get in.', a: n => `Turn on a second sign-in step for ${pl(n, 'account')}`, w: 'The sign-in gaps we raised have been closed' },
  'mfa-part': { t: (n, x) => `${pl(n, 'account')} ${it(n, 'isn’t', 'aren’t')} set up for the second sign-in step in ${x || 'every system'}`, b: 'Any system without it relies on the password alone.', a: (n, x) => `Turn on the second sign-in step for ${pl(n, 'account')} in ${x || 'every system'}`, w: 'The sign-in gaps we raised have been closed', days: 30 },
  fwd: { t: n => `${pl(n, 'email rule')} ${it(n, 'forwards', 'forward')} mail outside the business`, b: 'Some are set up on purpose, but it can also be a sign of a break-in, so each one should be checked.', a: n => `Check ${pl(n, 'email forwarding rule')} with the mailbox ${it(n, 'owner', 'owners')}`, w: 'Outside email forwarding was checked', now: true, done: n => `${pl(n, 'email rule')} forwarding mail outside the business` },
  dark: { t: () => 'Company sign-in details appear in known data breaches', b: 'Criminals try leaked passwords on other systems.', a: () => 'Reset the passwords named in the breach report', w: 'Passwords named in breach reports were reset' },
  edr: { t: n => `${pl(n, 'managed device')} ${has(n)} no threat protection that we can see`, b: 'An attack on one of these could go unnoticed.', a: n => `Install our standard threat protection on ${pl(n, 'device')}`, w: 'The threat protection gaps we raised have been closed', ask: true, i: 'An attack on one of these could go unnoticed.' },
  'edr-basic': { t: n => `${pl(n, 'managed device')} ${it(n, 'has', 'have')} basic antivirus, not our standard threat protection`, b: 'They have antivirus, but not the closer monitoring your other devices have.', a: n => `Install our standard threat protection on ${pl(n, 'device')}`, w: 'The threat protection gaps we raised have been closed', ask: true, days: 30, i: 'They keep basic antivirus, without the closer monitoring.' },
  avoff: { t: n => `Antivirus is reported as off on ${pl(n, 'device')}`, b: 'An infection on these devices could go unnoticed.', a: n => `Turn antivirus back on for ${pl(n, 'device')}`, w: 'Antivirus was turned back on' },
  unmanaged: { t: n => `${pl(n, 'device')} on your network ${it(n, 'isn’t', 'aren’t')} in our management tools`, b: 'We can’t see whether they’re kept updated and protected.', a: n => `Agree which of ${pl(n, 'device')} we should look after, and set them up`, w: 'Devices outside our management tools were dealt with', ask: true, pin: true, days: 45, i: 'We still can’t see whether they’re updated or protected.' },
  'unmanaged-check': { t: n => `We can’t yet confirm that ${pl(n, 'device')} ${it(n, 'is', 'are')} managed`, b: 'Not every tool shares its device list, so some or all of these may be fine. We’re checking, and will bring you any that need a decision.', a: n => `Match ${pl(n, 'device')} against our records and report back`, w: 'Devices we couldn’t confirm were checked', pin: true, days: 30 },
  patch: { t: n => `${pl(n, 'system')} ${it(n, 'reports', 'report')} missing or failed updates`, b: 'Updates often fix security weaknesses, so gaps should be closed.', a: n => `Fix updates on ${pl(n, 'system')}`, w: 'The update problems we raised have cleared', on: true, days: 45 },
  encrypt: { t: n => `${pl(n, 'device')} ${it(n, 'reports', 'report')} that disk encryption is off`, b: 'If one is lost or stolen, its files could be read.', a: n => `Turn on disk encryption for ${pl(n, 'device')}`, w: 'The encryption gaps we raised have been closed', on: true, days: 45 },
  hostfw: { t: n => `The built-in firewall is off, for at least one type of network, on ${pl(n, 'device')}`, b: 'It makes it easier for an attacker to move from one computer to the next.', a: n => `Turn the firewall fully on for ${pl(n, 'device')}`, w: 'The device firewall settings we raised were corrected', days: 45 },
  'eos-srv': { t: n => `${pl(n, 'server')} ${it(n, 'runs', 'run')} software past its support date`, b: 'Unless extended support is bought, new weaknesses aren’t repaired.', a: n => `Upgrade or replace ${pl(n, 'server')} on unsupported software`, w: 'Servers on unsupported software were dealt with', ask: true, pin: true, days: 75, i: 'They keep running without security fixes, and an insurer may ask about them.' },
  'eos-ws': { t: n => `${pl(n, 'computer')} ${it(n, 'runs', 'run')} a Windows version past its support date`, b: 'Unless extended support is bought, new weaknesses aren’t repaired.', a: n => `Upgrade or replace ${pl(n, 'computer')} on unsupported Windows`, w: 'Computers on unsupported Windows were dealt with', ask: true, pin: true, days: 75, i: 'They keep running without security fixes, and an insurer may ask about them.' },
  // An old release of Windows 11 needs an update, not a new computer: our work, so it's never put to the client as a purchase.
  'eos-ver': { t: n => `${pl(n, 'computer')} ${it(n, 'runs', 'run')} a Windows 11 release that no longer gets updates`, b: 'A newer release of Windows 11 is available. It’s an update, not a replacement.', a: n => `Update Windows 11 on ${pl(n, 'computer')}`, w: 'Windows 11 was updated on the computers we raised', pin: true, days: 30 },
  'eos-soon': { t: n => `${pl(n, 'device')} ${it(n, 'needs', 'need')} a Windows upgrade soon`, b: 'Their current version is close to its support date.', a: n => `Schedule Windows upgrades for ${pl(n, 'device')}`, w: 'Windows upgrades were completed before the support date', days: 60 },
  nobackup: { t: n => `${pl(n, 'device')} our policy says to back up ${it(n, 'isn’t', 'aren’t')} in a backup tool we can see`, b: 'If there’s no other copy, a failed disk or ransomware could mean losing that data.', a: n => `Add ${pl(n, 'device')} to backup and test it`, w: 'The backup gaps we raised have been closed', ask: true, days: 30, i: 'If one fails, its data may not be recoverable.' },
  bkfail: { t: n => `${pl(n, 'backup job')} ${it(n, 'reports', 'report')} a failed last run`, b: 'There may be nothing recent to restore from if something goes wrong.', a: n => `Fix ${pl(n, 'failed backup job')}, then test a restore`, w: 'The backup failures we raised were fixed', days: 7 },
  bkstale: { t: n => `${pl(n, 'backup')} ${it(n, 'is', 'are')} overdue`, b: 'Work done since the last backup could be lost.', a: n => `Get ${pl(n, 'overdue backup')} running again`, w: 'The overdue backups we raised are running again', days: 7 },
  bkwarn: { t: n => `${pl(n, 'backup job')} finished with a warning`, b: 'Some files may not have been copied.', a: n => `Check ${pl(n, 'backup warning')}, then test a restore`, w: 'The backup warnings we raised were cleared', days: 30 },
  chg: { t: n => `${pl(n, 'security setting change')} ${it(n, 'hasn’t', 'haven’t')} been confirmed as planned`, b: 'Most changes are routine, but an unplanned one can open a way in.', a: n => `Confirm ${pl(n, 'security setting change')} with whoever made ${it(n, 'it', 'them')}`, w: 'The setting changes we raised were checked' },
  netha: { t: n => `${pl(n, 'firewall')} ${has(n)} no standby`, b: 'If it fails, that office is offline until it’s replaced. That can be acceptable at a small site.', a: n => `Decide whether ${pl(n, 'firewall')} ${it(n, 'needs', 'need')} a standby`, w: 'Standby firewalls were decided on', ask: true, days: 75, i: 'An office goes offline if its firewall fails.' },
  leavers: { t: n => `${pl(n, 'closed account')} ${it(n, 'is', 'are')} still listed in other systems`, b: 'When someone leaves, they should be removed or blocked in every system.', a: n => `Remove ${pl(n, 'closed account')} from the other systems`, w: 'Closed accounts were cleared from other systems' },
  leaverdevices: { t: n => `${pl(n, 'closed account')} ${it(n, 'is', 'are')} still linked to a device`, b: 'They may still have it, or have been the last to sign in. It’s worth checking who holds it now.', a: n => `Find out who has the devices linked to ${pl(n, 'closed account')}`, w: 'Devices linked to closed accounts were dealt with', days: 30 },
  stale: { t: n => `${pl(n, 'account')} ${it(n, 'shows', 'show')} no recent sign-in`, b: 'Some may be unused. An unused account can be misused without being noticed.', a: n => `Check ${pl(n, 'account')} with no recent sign-in, and close any not needed`, w: 'The accounts with no recent sign-in were dealt with', days: 45 },
  bypass: { t: n => `${pl(n, 'sign-in bypass code')} ${it(n, 'is', 'are')} still valid`, b: 'A bypass code lets someone skip the second sign-in step.', a: n => `Review ${pl(n, 'sign-in bypass code')}`, w: 'Sign-in bypass codes were reviewed', on: true, days: 30 },
  spoof: { t: n => `${it(n, 'One of your domains', `${n} of your domains`)} could be used to send fake email in your name`, b: 'The email settings don’t yet make other mail systems block the fakes.', a: n => `Protect ${pl(n, 'domain')} from being faked (takes several weeks to do safely)`, w: 'The domains we raised are now set to block fake email', days: 60 },
  reglock: { t: n => `${pl(n, 'domain name')} ${it(n, 'has', 'have')} no transfer lock`, b: 'A lock makes it harder for someone to take the domain, which carries your email and website.', a: n => `Turn on transfer lock for ${pl(n, 'domain name')}`, w: 'Domain names were locked', days: 75 },
  // Firewalls and network controllers, one per thing we inspect: not the count of network devices, which includes every switch.
  net: { t: n => `${pl(n, 'network system')} ${it(n, 'needs', 'need')} attention`, b: 'They connect or protect your offices, so a fault can affect everyone there.', a: n => `Fix the issues on ${pl(n, 'network system')}`, w: 'The network issues we raised were fixed', days: 30 },
  netmfa: { t: n => `${pl(n, 'account')} that ${it(n, 'manages', 'manage')} your network equipment ${has(n)} no second sign-in step there`, b: 'These accounts can change your firewall and network settings.', a: n => `Turn on a second sign-in step for ${pl(n, 'network admin account')}`, w: 'The network admin sign-in gaps we raised have been closed' },
  expired: { t: n => `${pl(n, 'certificate, warranty or subscription', 'certificates, warranties or subscriptions')} ${has(n)} passed the end date we hold`, b: 'Some may have been renewed since we last checked. If not, services can stop working and faults may not be covered.', a: n => `Check ${pl(n, 'item')} past ${it(n, 'its', 'their')} end date, and bring you any that need renewing`, w: 'The expired items we raised were renewed or retired', pin: true, days: 14 },
  renewsoon: { t: n => `${pl(n, 'renewal')} due in the next 30 days`, b: 'Renewing in time avoids interruptions.', a: n => `Renew ${pl(n, 'item')} due soon`, w: 'Renewals were completed in time', ask: true, days: 21, i: 'The service could lapse on its end date.' },
  lic: { t: n => `${pl(n, 'licence change')} could save money or fill a gap`, b: 'The right licences keep costs down and people working.', a: n => `Go through ${pl(n, 'licence change')} with you`, w: 'Licences were tidied up', on: true, days: 45 },
};
const MAIN = /microsoft 365|office ?365|entra|azure ad|google workspace/i;   // the sign-in that opens email and files
const PARTS_OF = { 'mfa-part': 'mfa', 'privmfa-part': 'privmfa', 'edr-basic': 'edr', 'unmanaged-check': 'unmanaged', 'eos-ver': 'eos-ws' };
// One Action plan item can mix strong and weak evidence. Split it, so each sentence covers only the records that support it.
// Returns [{ id, n, aff, x, sev? }]. With no page model to check against, the weaker wording is used.
function split(f, worst, list, M) {
  const aff = list.flatMap(a => a.affected || []), n = PER_ITEM.has(f) ? list.length : SUMMED.has(f) ? list.reduce((t, a) => t + (a.count || 0), 0) : worst.count;
  if (f === 'mfa' || f === 'privmfa') {
    const by = new Map(((M.identity && M.identity.rows) || []).map(r => [r.id, r])), row = a => by.get((a.link || {}).identityId);
    const none = aff.filter(a => (row(a) || {}).mfa === 'NO' ), part = aff.filter(a => !none.includes(a)), where = [...new Set(part.flatMap(a => (row(a) || {}).mfaMissingIn || []))];
    const rest = Math.max(0, n - none.length);   // anyone the list didn't name counts as partial, never as "none"
    return [...(none.length ? [{ id: f, n: none.length, aff: none }] : []), ...(rest ? [{ id: `${f}-part`, n: rest, aff: part, x: where.length === 1 ? where[0] : '', ...(f === 'mfa' && part.length === rest && part.every(a => (row(a) || {}).mfa === 'YES') && !where.some(w => MAIN.test(w)) ? { sev: 'Medium' } : {}) }] : [])];   // Medium only when every record says they have it, and not in the main sign-in
  }
  if (f === 'edr') {
    const by = new Map(((M.coverage && M.coverage.rows) || []).flatMap(r => [[r.id, r], [r.host, r]])), row = a => by.get((a.link || {}).deviceId) || by.get(a.t);
    const basic = aff.filter(a => ['av', 'edr'].includes((row(a) || {}).protection)), other = aff.filter(a => !basic.includes(a)), rest = Math.max(0, n - basic.length);
    return [...(rest ? [{ id: f, n: rest, aff: other }] : []), ...(basic.length ? [{ id: 'edr-basic', n: basic.length, aff: basic, sev: 'Medium' }] : [])];
  }
  if (f === 'unmanaged') {
    const by = new Map(((M.coverage && M.coverage.rows) || []).map(r => [r.id, r])), unsure = aff.filter(a => { const r = by.get((a.link || {}).deviceId); return !r || (r.unconfirmed || []).length; }), sure = aff.filter(a => !unsure.includes(a)), rest = Math.max(0, n - sure.length);
    return [...(sure.length ? [{ id: f, n: sure.length, aff: sure }] : []), ...(rest ? [{ id: 'unmanaged-check', n: rest, aff: unsure, sev: 'Medium' }] : [])];
  }
  if (f === 'eos-ws') {
    const by = new Map(((M.coverage && M.coverage.rows) || []).flatMap(r => [[r.id, r], [r.host, r]])), ver = aff.filter(a => { const r = by.get((a.link || {}).deviceId) || by.get(a.t); return r && /win(dows)?\s*11\b/i.test(`${r.os}`); }), rest = Math.max(0, n - ver.length);
    return [...(rest ? [{ id: f, n: rest, aff: aff.filter(a => !ver.includes(a)) }] : []), ...(ver.length ? [{ id: 'eos-ver', n: ver.length, aff: ver }] : [])];
  }
  if (f === 'bypass') { const codes = aff.filter(a => /bypass code/i.test(a.d || '')); return codes.length ? [{ id: f, n: codes.length, aff: codes }] : []; }   // people not enrolled are counted under sign-in
  return [{ id: f, n, aff }];
}
// What an urgent finding is made of: how many, and which. An outcome recorded against one set never covers another.
const sigOf = (n, aff) => require('node:crypto').createHash('sha256').update(JSON.stringify([n, (aff || []).map(a => `${a.t || ''}|${a.d || ''}|${JSON.stringify(a.link || '')}`).sort()])).digest('hex').slice(0, 24);
const INTERNAL = /^(alerts|alerts-critical|alerts-high|mspmfa|failing|stale-insp|unscheduled)$/;
const familyOf = key => /^alerts-(critical|high)-/.test(key) ? key.split('-').slice(0, 2).join('-') : /^(bkfail|bkstale|bkwarn|chg)-/.test(key) ? key.split('-')[0] : (key.startsWith('spoof-') ? 'spoof' : key.startsWith('net-') ? 'net' : key.startsWith('lic-') || key === 'licholders' ? 'lic' : key);
const SEV = { critical: 'High', high: 'High', medium: 'Medium', low: 'Low' };
const RANK = { critical: 0, high: 1, medium: 2, low: 3 };
const SUMMED = new Set(['bkfail', 'bkstale', 'bkwarn', 'chg']);   // one Action plan item per tool or time: add up what's inside them
const PER_ITEM = new Set(['spoof', 'net', 'lic']);   // families made of one Action plan item per thing: count the items, not what's inside them

// The app's own names for the source pages.
const PAGE = { identity: 'Identity & access', coverage: 'Stack coverage', email: 'Email & domains', network: 'Network & firmware', cyber: 'Cyber security', lifecycle: 'Lifecycle & renewals', licences: 'Licence reconciliation', inspectors: 'Inspector health', wallboard: 'Wallboard', stack: 'Customer stack' };

// ---------- Figures ----------
// Each comes from the page that owns it, by that page's own rule. k is stable: it's how one review compares with the last.
// "Can't confirm" is neither good nor bad: those devices are left out of the count, and when they're more than UNSURE of the
// total the whole figure is left out and `notes` (if given) says why, for the MSP.
const UNSURE = 0.2;
function metrics({ id, cov, em, lic, equip, today, notes = [] }) {
  const judged = (list, known, good, what, put) => { const k = list.filter(known), out = list.length - k.length; if (!list.length) return; if (out / list.length > UNSURE) notes.push(`${what}: Liongard can’t confirm ${out} of ${list.length} devices, so this figure is left out.`); else put(k.filter(good).length, k.length); };
  const out = [], add = (k, v, of, title, label, page) => { if (Number.isFinite(v) && (of == null || of > 0)) out.push({ k, v, of: of ?? null, title, label, page }); };
  if (id && id.mfa && Array.isArray(id.mfa.judged)) {
    const no = new Set([...(id.mfa.admins || []), ...(id.mfa.users || [])]), J = [...new Set([...id.mfa.judged, ...no])];   // anyone flagged is counted, so this figure and the findings always add up
    // "Somewhere" needs a system that says so by name (Duo enrolment). An overall "yes" beside a gap in the same system is a
    // contradiction in the source, not proof.
    const duo = new Set((id.rows || []).filter(r => r.duo === 'enrolled').map(r => r.id)), some = J.filter(x => !no.has(x) || duo.has(x)).length;
    add('mfa', J.filter(x => !no.has(x)).length, J.length, 'Second sign-in step everywhere', 'accounts with a second sign-in step in every system we check', 'identity');
    const me = out.find(x => x.k === 'mfa'); if (me && some > me.v) me.some = some;   // most of a low figure is often "has it, but not everywhere": say so
  }
  if (cov) {
    const ends = cov.rows.filter(r => !r.stale && (r.kind === 'Server' || r.kind === 'Workstation'));
    const cat = k => (cov.catCoverage || []).find(c => c.key === k && (c.tools || []).length);
    const managed = ends.filter(r => r.managed);
    if (cat('edr')) judged(managed, r => r.tools && (r.tools.edr === 'ok' || r.tools.edr === 'bad'), r => r.tools.edr === 'ok', 'Threat protection', (v, of) => add('edr', v, of, 'Managed devices on our standard protection', 'managed devices on our standard threat protection', 'coverage'));
    const srv = ends.filter(r => r.kind === 'Server');
    if (cat('backup')) judged(srv, r => r.tools && (r.tools.backup === 'ok' || r.tools.backup === 'bad'), r => r.tools.backup === 'ok', 'Server backup', (v, of) => add('bak', v, of, 'Servers in a backup product', 'servers in a backup product (restore not tested here)', 'coverage'));
    judged(ends, r => r.eos || r.supDate, r => !r.eos, 'Supported software', (v, of) => add('os', v, of, 'Devices on supported software', 'devices on software still in support', 'coverage'));
  }
  if (em) add('dom', em.domains.filter(d => !d.spoofable).length, em.domains.length, 'Domains with fake-email blocking on', 'domains with fake-email blocking switched on', 'email');   // every domain, sending or not: the same ones the finding counts
  const dated = Object.values(equip || {}).flat().filter(d => d.w);
  add('war', dated.filter(d => d.w >= today).length, dated.length, 'Equipment in warranty', 'devices still in warranty, where a date is known', 'lifecycle');
  if (lic) { const k = (lic.kpis || []).find(x => x.k === 'Spare paid M365 seats'); if (k && typeof k.v === 'number' && k.v > 0) add('lic', k.v, null, 'Unused licences', 'paid Microsoft 365 licences not assigned', 'licences'); }
  return out;
}

// ---------- Equipment ----------
// Only devices the MSP has accepted into the client's Inventory, never Discovery finds; virtual machines have no hardware age.
const VIRTUAL = /virtual machine|vmware|virtualbox|\bkvm\b|qemu|standard pc|hyper-?v|\bxen\b|parallels/i;
const LAPTOP = /laptop|notebook|latitude|elitebook|probook|thinkpad|macbook|surface (pro|laptop|book|go)|zbook|\bxps\b|travelmate|lifebook|portable/i;
function typeOf(d) {
  const t = String(d.type || '').toLowerCase(), m = `${d.manufacturer || ''} ${d.model || ''}`;
  if (/firewall/.test(t)) return 'Firewalls';
  if (/switch/.test(t)) return 'Switches';
  if (/access.?point|wireless_access|^ap$/.test(t)) return 'Access points';
  if (/server/.test(t)) return VIRTUAL.test(m) ? null : 'Servers';
  if (/laptop|notebook|workstation|desktop|^pc$|^mac$/.test(t)) return VIRTUAL.test(m) ? null : /laptop|notebook/.test(t) || LAPTOP.test(m) ? 'Laptops' : 'Desktops';
  return null;
}
const date = v => { if (!v) return null; const d = utcDate(v); return !d || isNaN(d) || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100 ? null : d.toISOString().slice(0, 10); };
function equipOf(devices, today) {
  const out = Object.fromEntries(Q.TYPES.map(t => [t, []]));
  for (const d of devices || []) {
    if (d.state && d.state !== 'Inventory') continue;
    const t = typeOf(d); if (!t) continue;
    const p = date(d.purchased);
    out[t].push({ p: p && p <= today ? p : null, w: date(d.warranty), e: date(d.eol) });   // dates only: no names leave the page models
  }
  return out;
}

// ---------- The wider picture: what the client has, what's in good shape, common security questions, licences ----------
// Same rule as everywhere: only what a page that was read shows. "In place" needs evidence; anything we can't see is
// "To confirm", never a pass. A backup is never "In place" here, because nothing in this data proves a restore.
// Every service Liongard can see for the client, by the job it does. Liongard's own agents and scans aren't services. One that
// hasn't returned data for 90 days isn't listed as in use: the team is told instead.
const JOBS = [['office', 'Email, files and office apps'], ['identity', 'Accounts and sign-in'], ['security', 'Protecting devices'], ['watch', 'Security monitoring'], ['management', 'Managing and updating devices'], ['backup', 'Backup and recovery'], ['network', 'Firewalls, network and Wi-Fi'], ['email', 'Domains, certificates and email security'], ['servers', 'Servers and storage'], ['cloud', 'Cloud services'], ['monitoring', 'Monitoring'], ['awareness', 'Staff training and leaked passwords'], ['ai', 'AI tools'], ['voice', 'Phones'], ['business', 'Service desk and records'], ['other', 'Other']];
const CORE_JOBS = ['office', 'identity', 'security', 'management', 'backup', 'network'];
const OURS = /^(Roar|Liongard.*|Network Discovery|Network IP)$/i, CALL = { 'Internet Domain/DNS': 'Domain names', 'TLS/SSL': 'Website certificates', 'Dark Web Monitoring': 'Leaked password checks', 'Addigy (Legacy)': 'Addigy' };
const SERVICE_DAYS = 90;
function servicesOf(st, extra = {}) {
  const by = new Map(), quiet = new Set(), add = (k, n) => { if (n) (by.get(k) || by.set(k, new Set()).get(k)).add(String(n).slice(0, 40)); };
  for (const s of (st && st.systems) || []) {
    if (s.health === 'Inactive' || s.role === 'Liongard agent' || OURS.test(s.inspector)) continue;
    const n = CALL[s.inspector] || s.inspector, age = s.lastGood ? (Date.parse(st.now) - Date.parse(s.lastGood)) / 864e5 : Infinity;
    if (!(age <= SERVICE_DAYS) || (s.inspector === 'Dark Web Monitoring' && !['Fresh', 'Due'].includes(s.health))) { quiet.add(n); continue; }   // a check that isn't running isn't "in place"
    add(s.role === 'Productivity suite' ? 'office' : /SIEM/.test(s.role) ? 'watch' : s.caps[0] || 'other', n);
  }
  for (const [k, l] of Object.entries(extra)) for (const n of l) if (![...by.values()].some(q => q.has(n))) add(k, n);
  const seen = new Set([...by.values()].flatMap(q => [...q]));
  // A missing core job is worth saying, but only when we could have seen it: the client's systems were read.
  // Microsoft 365 and Google Workspace are also how people sign in, so that job isn't missing when one is in place.
  return { list: JOBS.filter(([k]) => by.has(k) || (st && CORE_JOBS.includes(k) && !(k === 'identity' && by.has('office')))).map(([k, t]) => ({ k, t, l: [...(by.get(k) || [])].sort((a, b) => a.localeCompare(b)) })), n: seen.size, quiet: [...quiet].filter(n => !seen.has(n)) };
}

// ---------- Patching ----------
// Two kinds of evidence: each device's own list of waiting updates (the managed devices the Action plan counts), and the totals
// the client's tools report. Only current evidence, from a system that's reporting. With neither there is nothing to show.
const PATCHED = [   // [metric name, what it counts, each system is one device?, over what number it's a problem]
  [/devices with failed os patches/i, 'Devices with a failed system update'], [/devices with failed software patches/i, 'Devices with a failed app update'], [/devices missing patches count/i, 'Devices missing updates'], [/devices with pending patches count/i, 'Devices with updates waiting to install'],
  [/devices with patch errors count/i, 'Devices with update errors'], [/devices requiring reboot count/i, 'Devices waiting for a restart'], [/computers with updates disabled/i, 'Computers with updates turned off'],
  [/mandatory updates not installed count/i, 'Computers missing a required update', 1, 0], [/^windows: failed patches count/i, 'Servers with a failed update on record', 1, 0], [/windows server: days since last reboot count/i, 'Servers not restarted for over 30 days', 1, 30]];
function patchOf(cov, st, net) {
  const ends = cov ? cov.rows.filter(r => !r.stale) : [], mine = cov ? cov.managed || [] : [];
  const kinds = [['Servers', 'Server'], ['Computers', 'Workstation']].map(([t, k]) => { const all = ends.filter(r => r.kind === k).length, l = mine.filter(r => r.kind === k && !r.stale && r.pending != null), wait = l.filter(r => r.pending > 0).length; return { t, all, ok: l.length - wait, wait, dark: Math.max(0, all - l.length), most: Math.max(0, ...l.map(r => r.pending)) }; }).filter(k => k.all);
  const known = kinds.reduce((n, k) => n + k.ok + k.wait, 0), tools = [];
  if (st) for (const [re, t, each, over] of PATCHED) {
    const hit = st.systems.filter(s => s.systemId && ['Fresh', 'Due'].includes(s.health)).flatMap(s => (st.metricsBySys.get(s.systemId) || []).filter(m => re.test(m.n) && Number.isFinite(+m.v) && m.v !== '' && typeof m.v !== 'boolean' && (!m.at || (Date.parse(st.now) - Date.parse(m.at)) / 864e5 <= EVIDENCE_DAYS)).map(m => ({ s, v: +m.v })));
    if (!hit.length) continue;
    if (each) { const d = new Map(hit.map(h => [h.s.systemId, h.v])); tools.push({ t, v: [...d.values()].filter(v => v > over).length, of: d.size, src: hit[0].s.role === 'Liongard agent' ? 'Device check' : hit[0].s.inspector }); }
    else for (const i of new Set(hit.map(h => h.s.inspector))) tools.push({ t, v: hit.filter(h => h.s.inspector === i).reduce((n, h) => n + h.v, 0), of: null, src: i });
  }
  const dated = ends.filter(r => ['Server', 'Workstation'].includes(r.kind) && (r.eos || r.supDate)), drift = net && (net.kpis || []).find(k => k.k === 'Models with firmware drift');
  if (known || tools.length) {
    if (dated.length) tools.push({ t: 'Devices on software past its support date', v: dated.filter(r => r.eos).length, of: dated.length, src: `Device list${ends.filter(r => ['Server', 'Workstation'].includes(r.kind)).length > dated.length ? `. ${ends.filter(r => ['Server', 'Workstation'].includes(r.kind)).length - dated.length} more not known` : ''}` });
    if (drift && Number.isFinite(+drift.v)) tools.push({ t: 'Network models running mixed firmware', v: +drift.v, of: null, src: 'Network devices' });
  }
  return { kinds, known, tools };
}
// ---------- The detail behind each number ----------
const more = (l, max, sep = ', ') => (l.length > max ? `${l.slice(0, max).join(sep)} and ${l.length - max} more` : l.join(sep));
const tally = l => [...l.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
const counted = (l, max) => more(tally(l).map(([t, n]) => `${t} (${n})`), max);
// Liongard passes on Microsoft's own product codes when it has no name for one.
const SKU = { DEVELOPERPACK_V2_E5: 'Microsoft 365 E5 Developer', DEVELOPERPACK_E5: 'Microsoft 365 E5 Developer', Win10_VDA_E3: 'Windows Enterprise E3' };
const product = p => SKU[p] || String(p).replace(/\s*\((billed per [^)]*|per [^)]*|VCSP workloads|host licence)\)\s*$/i, '').slice(0, 80);
// Every licence and subscription the Licences page counts, except free ones and Liongard's own.
const paidFor = lic => { const held = new Map(); for (const p of ((lic && lic.perPerson) || {}).people || []) for (const s of p.seats || []) { const k = product(s.product); (held.get(k) || held.set(k, []).get(k)).push(String(p.name || p.email || '').slice(0, 60)); } return ((lic && lic.subs) || []).filter(s => Number.isFinite(s.use) && (s.use > 0 || s.buy > 0) && !/\bfree\b|^liongard|\(managed (endpoint|server)\)|windows store for business/i.test(s.product)).map(s => ({ p: product(s.product), from: String(s.source || '').slice(0, 40), who: [...new Set(held.get(product(s.product)) || [])].filter(Boolean).sort((a, b) => a.localeCompare(b)).slice(0, 40), buy: Number.isFinite(s.buy) ? s.buy : null, use: s.use, ours: !Number.isFinite(s.buy) && ['security', 'management', 'monitoring', 'backup', 'business', 'network'].includes((profileOf(s.source, '').caps || [])[0]), mixed: /purchased includes/i.test(s.note || ''), unit: s.unit || '', renews: ((/renews (\d{1,2} \w{3,9} \d{4})/i.exec(s.note || '') || [])[1]) || '' })).sort((a, b) => (b.from === 'Microsoft 365') - (a.from === 'Microsoft 365') || b.use - a.use || a.p.localeCompare(b.p)).slice(0, 60); };
// Sell prices for one client: its own (settings.clientPrices), else the MSP's list. product → monthly price. Unknown stays
// out. Keep in step with sellPrice in src/renderer/shared.js.
function priceMap(s, envId) {
  const own = Object.prototype.hasOwnProperty.call((s && s.clientPrices) || {}, String(envId)) ? s.clientPrices[String(envId)] : null, out = new Map();
  for (const l of [s && s.prices, own]) for (const [k, v] of Object.entries(l || {})) { const n = parsePrice(v); if (n != null) out.set(k, n); }
  return out;
}
// Licences paid for and not used: spare seats, what can be cut once people missing a seat have theirs, and seats assigned to
// someone who doesn't use them (a count, never names). Only `cut` is offered as a saving.
function seatsOf(lic, prices) {
  const idle = new Map(); for (const u of (lic && lic.unused) || []) idle.set(u.product, (idle.get(u.product) || 0) + 1);
  return ((lic && lic.subs) || []).filter(s => Number.isFinite(s.buy) && Number.isFinite(s.use) && s.sev !== 'none' && !/\bfree\b/i.test(s.product) && !/purchased includes/i.test(s.note || ''))
    .map(s => { const x = s.cut == null ? seatPlan(s) : s; return { p: product(s.product), buy: s.buy, use: s.use, spare: Math.max(0, s.buy - s.use), need: x.need || 0, cut: x.cut || 0, idle: idle.get(s.product) || 0, price: prices.get(s.product) ?? null }; })
    .filter(s => s.spare > 0 || (s.idle > 0 && s.buy === s.use)).sort((a, b) => (b.price || 0) * b.cut - (a.price || 0) * a.cut || b.spare - a.spare).slice(0, 12);
}
// What kind of setting changed, from the name of the list that changed. The first match wins.
const CHANGE = [[/forward/i, 'email forwarding'], [/mfa|multifactor|conditional access|authentication/i, 'sign-in protection'], [/role|admin/i, 'administrator rights'], [/licen[cs]e|subscription|seat/i, 'licences'], [/defender|policy|policies/i, 'security policies'], [/firewall|vlan|interface|ip summary|network/i, 'network settings'], [/cert/i, 'website certificates'], [/group|team/i, 'groups and teams'], [/user|account|member/i, 'user accounts'], [/device|host|computer|endpoint|agent/i, 'devices'], [/backup|job/i, 'backups']];
const changeOf = f => (CHANGE.find(([re]) => re.test(f.name || '')) || [0, 'other settings'])[1];
const KIND = k => c => (c || []).find(x => x.key === k);
// The firewalls the Network page inspects, one card each; monitoring consoles and controllers aren't devices.
const WATCH = /monitoring|management/i;
const firewallsOf = net => ((net && net.cards) || []).filter(c => !WATCH.test(c.role || '') && (!c.generic || /firewall/i.test(c.role || '')));
function wider({ models, M, items, missing, blindTiles, st = null, kitN = 0, today = '', equip = {}, prices = new Map() }) {
  const { identity: id, coverage: cov, email: em, network: net, licences: lic, changes: ch, ai, lifecycle: life, cyber: cy } = models;
  const read = p => !missing.includes(PAGE[p]), m = k => M.find(x => x.k === k && x.of), n = (...ids) => items.filter(i => ids.includes(i.id.replace(/^closed:/, ''))).reduce((t, i) => t + (i.n || 0), 0);
  const cats = (cov && cov.catCoverage) || [], tools = k => ((KIND(k)(cats) || {}).tools || []), dark = k => blindTiles.includes(k);
  // "Checked" needs something to judge: people whose sign-in we can see, devices in a management tool. A page that opened but
  // holds next to nothing isn't an all-clear.
  const some = !!id && read('identity') && id.rows.some(r => r.kind === 'Person'), systems = new Set(some ? id.rows.flatMap(r => r.sources || []) : []).size;
  const areas = { people: some && ((id.mfa && id.mfa.judged) || []).length > 0, device: !!cov && read('coverage') && cov.rows.some(r => !r.stale && r.managed), email: !!em && em.domains.length > 0 && read('email'), backup: tools('backup').length > 0, net: !!net && (net.cards || []).length > 0 && read('network'), renew: !!life && kitN > 0 && M.some(x => x.k === 'war') && read('lifecycle') };   // a domain or certificate date alone says nothing about equipment

  // What we can see. "In our management tools" is counted from the records, beside the total, so the two are never confused.
  const ends = cov ? cov.rows.filter(r => !r.stale) : [], kind = k => ends.filter(r => r.kind === k), seen = k => { const l = kind(k), g = l.filter(r => r.managed).length; return [l.length, tools('rmm').length && g < l.length ? `, ${g} confirmed as managed` : '']; };
  const people = id ? id.rows.filter(r => r.kind === 'Person' && r.enabled === true && !r.msp).length : 0, [ws, wsm] = seen('Workstation'), [sv, svm] = seen('Server');
  // A network monitoring or management console isn't a device, so it isn't counted as one.
  const consoles = net ? (net.cards || []).filter(c => WATCH.test(c.role || '')).length : 0;
  const checked = net ? Math.max(0, (+(((net.kpis || []).find(k => k.k === 'Network devices') || {}).v) || 0) - consoles) : 0;   // what the Network page inspects: a firewall, or a controller for many devices
  // Network devices are counted from the same records as the equipment slides, so the two never disagree (facts() adds a
  // firewall we inspect that isn't in the inventory to those records).
  const fwc = areas.net ? firewallsOf(net) : [], E = k => (equip[k] || []).length;
  const hw = [[Math.max(E('Firewalls'), fwc.length), 'firewall'], [E('Switches'), 'switch', 'switches'], [E('Access points'), 'access point']].filter(([c]) => c), nets = hw.reduce((t, [c]) => t + c, 0);
  const fwNames = fwc.length === (hw.find(q => q[1] === 'firewall') || [0])[0] ? more(tally(fwc.map(c => c.name)).map(([t, c]) => (c > 1 ? `${c} × ${t}` : t)), 4) : '';
  // Windows 11 and Server 2019, not every build of each. A device whose version isn't reported is counted as that, never guessed.
  const family = r => { const o = `${r.os || ''}`, m = /server\s*(\d{4})/i.exec(o) || /win(?:dows)?\s*(11|10|8\.1|8|7|xp)\b/i.exec(o); return m ? (/server/i.test(m[0]) ? `Windows Server ${m[1]}` : `Windows ${m[1]}`) : /mac|os x/i.test(o) ? 'macOS' : /linux|ubuntu|debian|centos|red ?hat/i.test(o) ? 'Linux' : ''; };
  const osOf = l => { const t = l.map(family).filter(Boolean), u = l.length - t.length; return [...tally(t).map(([o, c]) => `${o} (${c})`), ...(u ? [`version not reported (${u})`] : [])]; };
  const dev = k => { const l = kind(k), o = osOf(l), g = l.filter(r => r.managed).length; return [more(o, 5), tools('rmm').length ? (g < l.length ? `${g} confirmed as managed` : 'All managed') : 'No device management tool seen'].filter(Boolean).join('. '); };
  const staff = id ? id.rows.filter(r => r.kind === 'Person' && r.enabled === true && !r.msp) : [], act = k => (id ? id.rows.filter(r => r.kind === k && r.enabled === true && !r.msp).length : 0), adm = staff.filter(r => r.privileged).length;
  const detail = { people: [adm && `${adm} with administrator rights`, act('Admin account') && `plus ${pl(act('Admin account'), 'separate admin account')}`, act('Guest') && `${pl(act('Guest'), 'guest')}`, act('Service') && `${pl(act('Service'), 'account')} used by systems`].filter(Boolean).join(', '), ws: dev('Workstation'), sv: dev('Server') };
  const month = d => Q.fmt(d, { day: 'numeric', month: 'short', year: 'numeric' });
  const scope = [people && [people, `${people === 1 ? 'person' : 'people'} with an active account`], ws && [ws, `${ws === 1 ? 'computer' : 'computers'} seen${wsm}`], sv && [sv, `${sv === 1 ? 'server' : 'servers'} seen${svm}`], nets && [nets, `network ${nets === 1 ? 'device' : 'devices'}`], areas.email && [em.domains.length, `internet ${em.domains.length === 1 ? 'domain' : 'domains'}`]].filter(Boolean).map(([v, t]) => ({ v, t }));
  const mail = k => ((((em && em.mailTools) || []).find(x => x.k === k) || {}).tools || []), names = l => [...new Set(l.map(x => (typeof x === 'string' ? x : x && (x.t || x.name)) || '').filter(Boolean))].map(x => x.slice(0, 40)).slice(0, 4);
  const train = names([...mail('Security training'), ...(lic && lic.systems && lic.systems.KnowBe4 ? ['KnowBe4'] : [])]);
  const paid = read('licences') ? paidFor(lic) : [];
  const mob = kind('Mobile').length, certs = areas.email ? (em.certs || []).filter(c => c.exists !== false).length : 0, theirs = paid.filter(s => !s.ours), seatN = theirs.reduce((n, s) => n + s.use, 0);
  scope.push(...[mob && [mob, `mobile ${mob === 1 ? 'device' : 'devices'} seen`], certs && [certs, `website ${certs === 1 ? 'certificate' : 'certificates'}`], seatN && [seatN, 'licences in use']].filter(Boolean).map(([v, t]) => ({ v, t })));
  const jobs = [['Managing devices', tools('rmm')], ['Protecting devices', tools('edr')], ['Controlling which apps run', tools('control')], ['Backup', tools('backup')], ['Filtering email', mail('Email filtering')], ['Filtering websites', mail('DNS filtering')], ['Staff security training', train]].map(([t, l]) => ({ t, l: names(l) })).filter(x => x.l.length);
  const services = servicesOf(st, { email: names(mail('Email filtering')), security: [...names(mail('DNS filtering')), ...(st ? [] : [...tools('edr'), ...tools('control')])], awareness: train, ...(st ? {} : { management: tools('rmm'), backup: tools('backup') }) });
  const inJob = k => (services.list.find(j => j.k === k) || { l: [] }).l, baks = inJob('backup'), trainers = [...new Set([...train, ...inJob('awareness').filter(x => x !== CALL['Dark Web Monitoring'])])].slice(0, 4);
  const patch = patchOf(read('coverage') ? cov : null, st, areas.net ? net : null);
  const feed = (ch && ch.feed) || [], changes = ch && read('changes') && feed.length ? { n: feed.length, sys: new Set(feed.map(f => f.source)).size, days: ch.windowDays || 90 } : null;

  const judged0 = ((id && id.mfa && id.mfa.judged) || []).length;
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const glance = [
    people && ['people', people, people === 1 ? 'Staff account' : 'Staff accounts', `${cap(detail.people)}${judged0 && judged0 !== people ? `. Sign-in checks cover ${judged0} accounts, including admin accounts` : ''}`.replace(/^\. /, '')], ws && ['ws', ws, ws === 1 ? 'Computer' : 'Computers', detail.ws], sv && ['sv', sv, sv === 1 ? 'Server' : 'Servers', detail.sv],
    mob && ['mob', mob, 'Phones and tablets', cap(counted(kind('Mobile').map(r => (/ios|iphone|ipad/i.test(`${r.os} ${r.hw}`) ? 'Apple' : /android/i.test(`${r.os} ${r.hw}`) ? 'Android' : 'type not reported')).sort((a, b) => (a === 'type not reported') - (b === 'type not reported')), 3))],
    nets && ['net', nets, nets === 1 ? 'Network device' : 'Network devices', hw.map(([c, one, many]) => `${pl(c, one, many)}${one === 'firewall' && fwNames ? ` (${fwNames})` : ''}`).join(', ')],
    seatN && ['lic', seatN, 'Licences in use', more(theirs.map(s => `${s.p} (${s.use})`), 4)],
    services.n && ['serv', services.n, 'Services connected', more(services.list.flatMap(j => j.l), 7)],
    areas.email && ['dom', em.domains.length, em.domains.length === 1 ? 'Internet domain' : 'Internet domains', more(em.domains.map(d => `${d.name}${d.regExpires ? ` (renews ${Q.fmt(d.regExpires, { month: 'short', year: 'numeric' })})` : ''}`), 3)],
    certs && ['cert', certs, certs === 1 ? 'Website certificate' : 'Website certificates', more((em.certs || []).filter(c => c.exists !== false).sort((a, b) => a.days - b.days).map(c => `${c.site} (${today && String(c.expires).slice(0, 10) < today ? 'ended' : 'ends'} ${month(c.expires)})`), 3)],
    changes && ['chg', changes.n, `Changes in ${changes.days} days`, `${cap(counted(feed.map(changeOf), 8))}. Routine changes aren’t counted`],
  ].filter(Boolean).map(([k, v, t, d]) => ({ k, v, t, d: String(d || '').slice(0, 260) }));

  // Questions that commonly appear on cyber insurance and customer security forms, answered only as far as the data goes.
  //   yes  every record shows it.   clear  we looked and found no gap, which isn't proof.   no  some records show a gap: the honest
  //   answer on a form is "not yet", however many are done.   ask  too little data, or something this data can't prove.
  const frac = (x, what, c = 0, bad = '') => (!x && c ? ['no', bad] : x ? [x.v === x.of ? 'yes' : 'no', `${x.v} of ${x.of} ${what}`] : ['ask', 'We don’t hold enough data to say']);
  const none = (ok, c, bad, good, enough = true) => (c ? ['no', bad(c)] : !ok ? ['ask', 'We don’t hold this data yet'] : !enough ? ['ask', 'No gap found, but too few devices report it to be sure'] : ['clear', good]);
  const un = n('unmanaged', 'unmanaged-check'), gapE = n('edr', 'edr-basic', 'avoff'), edr = frac(m('edr'), 'managed devices', gapE, `${pl(gapE, 'device')} with a gap`), bak = m('bak'), old = n('eos-srv', 'eos-ws', 'eos-ver');
  const judged = ((id && id.mfa && id.mfa.judged) || []), admins = id ? id.rows.filter(r => judged.includes(r.id) && (r.privileged || (r.admin || []).length)).length : 0;
  const machines = ends.filter(r => ['Server', 'Workstation'].includes(r.kind)), share = l => machines.length > 0 && l / machines.length >= 1 - UNSURE, encN = machines.filter(r => r.bitlocker && r.bitlocker !== 'none').length;
  const basics = [
    ['mfa', 'Does everyone use a second sign-in step?', ...frac(m('mfa'), 'accounts, in every system we check', n('mfa', 'mfa-part', 'privmfa', 'privmfa-part'), 'Some accounts have a gap')],
    ['adm', 'Do all administrators use one?', ...none(areas.people && admins > 0, n('privmfa', 'privmfa-part'), c => `${pl(c, 'administrator account')} with a gap`, 'No gap found in the systems we check')],
    ['edr', 'Is every computer and server protected?', un && edr[0] === 'yes' ? 'ask' : edr[0], `${edr[0] === 'ask' && un ? 'Not known' : edr[1]}${un ? `. ${un} more to confirm as managed` : ''}`],
    ['bak', 'Are backups running and tested?', (bak && bak.v < bak.of) || n('bkfail', 'bkstale') ? 'no' : 'ask', n('bkfail', 'bkstale') ? `${pl(n('bkfail', 'bkstale'), 'backup')} failed or overdue` : bak ? `${bak.v} of ${bak.of} servers in a backup product. Restore test to confirm` : baks.length ? `${baks.slice(0, 2).join(' and ')} in place. What it covers, and a restore test, to confirm` : 'We can’t see a backup product'],
    ['upd', 'Are updates installed promptly?', ...none(areas.device && !dark('patch'), n('patch'), c => `${pl(c, 'system')} ${it(c, 'reports', 'report')} missing or failed updates`, 'No missing or failed updates reported', share(patch.known))],
    ['os', 'Is all software still supported?', ...frac(m('os'), 'devices run a supported version', old, `${pl(old, 'device')} on software past its support date`)],
    ['enc', 'Are devices encrypted?', ...none(areas.device && !dark('encrypt'), n('encrypt'), c => `${pl(c, 'device')} ${it(c, 'reports', 'report')} encryption off`, 'No device reports encryption off', share(encN))],
    ['lea', 'Is access removed when people leave?', ...none(some && systems > 1, n('leavers'), c => `${pl(c, 'closed account')} still listed elsewhere`, 'No closed account found in other systems. Your process to confirm')],
    ['dom', 'Is fake email in your name blocked?', ...frac(m('dom'), 'domains block it', n('spoof'), `${pl(n('spoof'), 'domain')} not blocking it yet`)],
    ['trn', 'Do staff get security training?', 'ask', trainers.length ? `${trainers.join(', ')} in place. Completion to confirm` : 'We can’t see a training tool'],
  ].map(([k, q, s, d]) => ({ k, q, s, d }));

  // In good shape: complete, or nearly (nine in ten), by the figures' own rules. Never a share of only the devices we manage when
  // there are others we can't confirm, and never warranty cover when most equipment has no date.
  const dated = M.find(x => x.k === 'war'), allEq = kitN, whole = x => (x.k === 'edr' ? !un : x.k === 'war' ? !!dated && allEq > 0 && dated.of / allEq >= 1 - UNSURE : true), tail = x => (x.k === 'edr' && un ? ` (${un} more to confirm as managed)` : '');
  // Praise needs current evidence too: at least one system of that kind reporting on schedule, when we know how each one is.
  const fresh = (...caps) => !st || st.systems.some(s => ['Fresh', 'Due'].includes(s.health) && (Date.parse(st.now) - Date.parse(s.lastGood)) / 864e5 <= EVIDENCE_DAYS && s.caps.some(c => caps.includes(c)));   // an unscheduled inspector never turns stale, so its age counts too
  const LIVE = { mfa: ['identity'], edr: ['security'], bak: ['backup'], os: ['management', 'security'], dom: ['email'] };
  const good = M.filter(x => x.of && x.k !== 'lic'), fine = good.filter(x => x.v / x.of >= 0.9 && whole(x) && (!LIVE[x.k] || fresh(...LIVE[x.k]))).map(x => ({ t: x.v === x.of ? `All ${x.of} ${x.label}`.replace(/^All 1 (\w+?)s\b/, 'The one $1') : `${x.v} of ${x.of} ${x.label}`, b: { mfa: 'A stolen password alone is less likely to be enough to get in.', edr: 'They get our closer monitoring.', bak: 'There’s a backup product in place on them.', os: 'They can still get security fixes.', dom: 'Other mail systems are told to block fakes.', war: 'A hardware fault should be covered.' }[x.k] || '', src: PAGE[x.page] }));
  const said = { adm: ['No administrator sign-in gap found in the systems we check', 'These accounts can change settings for everyone.'], upd: ['No missing or failed updates reported', 'Updates close known security weaknesses.'], enc: ['No device reports that disk encryption is off', 'Encryption protects files if a device is lost.'], lea: ['No closed account found still listed in other systems', 'We check this each time we review.'] };
  for (const b of basics) if (b.s === 'clear' && said[b.k] && fresh(...(b.k === 'adm' || b.k === 'lea' ? ['identity'] : ['management', 'security']))) fine.push({ t: said[b.k][0], b: said[b.k][1], src: b.k === 'adm' || b.k === 'lea' ? PAGE.identity : PAGE.coverage });

  // Running well: those strengths, plus checks that came back empty. "Nothing found" counts only when a current reading says so:
  // a page with no reading at all looks just the same, so each needs a metric from a system that's reporting.
  const reads = (re, caps) => [...new Set(((st && st.systems) || []).filter(s => ['Fresh', 'Due'].includes(s.health) && (!caps || s.caps.includes(caps)) && (st.metricsBySys.get(s.systemId) || []).some(x => re.test(x.n))).map(s => s.inspector))];
  const well = fine.map(x => x.t), mid = [], zero = k => { const t = ((cy && cy.posture) || []).find(p => p.key === k); return !!t && read('cyber') && !t.unknown && !dark(k) && t.count === 0; };
  const guard = zero('threats') ? reads(/threat|malware|infect|incident|active detection/i, 'security') : [];
  if (guard.length) well.push(`No active threats reported by ${more(guard, 2)}`); if (zero('fwd') && reads(/forward/i, 'email').length) well.push('No email rules forwarding mail outside the business'); if (zero('dark') && reads(/./, 'awareness').includes('Dark Web Monitoring')) well.push('No leaked passwords found in breach checks');
  for (const x of good) if (x.v / x.of >= 0.7 && (x.v / x.of < 0.9 || !whole(x)) && x.k !== 'war') mid.push(`${x.v} of ${x.of} ${x.label}${tail(x)}`);
  const ok = patch.kinds.reduce((n, k) => n + k.ok, 0); if (patch.known && share(patch.known) && ok / patch.known >= 0.7) (ok / patch.known >= 0.9 ? well : mid).push(`${ok} of ${patch.known} devices we can check have no updates waiting`);
  const iss = net && (net.kpis || []).find(k => k.k === 'With issues'); if (areas.net && checked && !consoles && !net.cards.some(c => c.unread) && iss && Number.isFinite(+iss.v) && (checked - iss.v) / checked >= 0.7) ((checked - iss.v) / checked >= 0.9 ? well : mid).push(+iss.v ? `${checked - iss.v} of ${checked} network systems we inspect have no reported issues` : `No issues reported on the ${checked === 1 ? 'network system' : `${checked} network systems`} we inspect`);
  // Records that show it for every one of them, whatever else is wrong.
  if (sv && kind('Server').every(r => r.managed) && tools('rmm').length && fresh('management')) well.push(sv === 1 ? 'The server is in our management tools' : `All ${sv} servers are in our management tools`);
  const D = areas.email ? em.domains : []; if (D.length && D.every(d => d.regDays > 60 && d.locked && d.locked !== 'no')) well.push(D.length === 1 ? 'The domain name is locked against transfer and paid up for at least 60 days' : `All ${D.length} domain names are locked against transfer and paid up for at least 60 days`);
  if (certs && em.certs.every(c => c.exists === false || c.days > 30)) well.push(certs === 1 ? 'The website certificate is in date' : `All ${certs} website certificates are in date`)   /* with 30 days or more to go */;

  const seats = read('licences') ? seatsOf(lic, prices) : [];
  // Services worth raising: a job no tool does, where we'd have seen one. Suggestions for the MSP, never added by themselves.
  const ends2 = ws + sv, gaps = [
    ends2 && read('coverage') && !tools('edr').length && !inJob('security').length && 'edr',
    ends2 && read('coverage') && !tools('backup').length && !baks.length && 'backup',
    areas.email && Array.isArray(em.mailTools) && !mail('Email filtering').length && 'filter',
    people && (st || read('licences')) && !trainers.length && 'training',
  ].filter(Boolean);
  const bots = ai && (ai.rows || []).length ? { n: ai.rows.length, t: names((ai.platforms || []).map(p => p.label)).join(' or ') } : null;
  return { mid: [...new Set(mid)].slice(0, 8), glance, paid, well: [...new Set(well)].slice(0, 12), services, patch, areas, scope: scope.slice(0, 8), jobs, changes, basics, fine: fine.slice(0, 6), seats, gaps, ai: bots };
}

// Shortened between words, never through one.
const short = (v, n) => { const t = String(v || ''); if (t.length <= n) return t; const i = t.lastIndexOf(' ', n - 1); return `${(i > n / 2 ? t.slice(0, i) : t.slice(0, n - 1)).replace(/[\s,;:(-]+$/, '')}…`; };

// ---------- Facts ----------
const names = list => { const t = [...new Set((list || []).map(a => String(a.t || '').trim()).filter(Boolean))]; return t.length ? `${t.slice(0, 8).join(', ')}${t.length > 8 ? ` and ${t.length - 8} more` : ''}` : ''; };
// input: { client, today, models: { identity, coverage, email, licences, lifecycle, actions }, devices, prev }
//   prev: the last finished review ({ period, date, metrics, acts: [{ id, keys, t, out, own, eq }] }) or null
function facts({ client, today, models = {}, devices, prev, stack = null, prices = new Map() }) {
  const A = models.actions, equip = equipOf(devices, today);
  // A firewall we inspect but that isn't in the inventory is still theirs: it joins the equipment records with no date.
  if (!((A && A.missing) || []).includes(PAGE.network)) for (let i = firewallsOf(models.network).length - equip.Firewalls.length; i > 0; i--) equip.Firewalls.push({ p: null, w: null, e: null });
  const notes = [], M = metrics({ notes, id: models.identity, cov: models.coverage, em: models.email, lic: models.licences, equip, today });
  const isOpen = a => ['open', 'progress', 'ticketed'].includes(a.status);
  const live = A ? A.actions : [], fam = new Map();
  // Marked done, accepted or not applicable on the Action plan, but the data still finds it: kept apart, hidden, and (when
  // serious) not droppable without a reason. Otherwise changing a status would quietly take it out of the review.
  for (const a of live) { const shut = !isOpen(a), f = familyOf(a.key), id = shut ? `closed:${f}` : f, g = fam.get(id) || { f, list: [], shut }; g.list.push(a); fam.set(id, g); }
  const items = [], acts = [];
  for (const { f, list, shut } of fam.values()) {
    const worst = [...list].sort((x, y) => RANK[x.risk] - RANK[y.risk])[0], internal = INTERNAL.test(f);
    const src = PAGE[worst.page] || 'Action plan';
    for (const g of split(f, worst, list, models)) {
      const G = WORDS[g.id], n = g.n, sev = g.sev || SEV[worst.risk] || 'Medium';
      const ev = `${list.length > 1 ? list.map(a => a.title).join('. ') : G && PARTS_OF[g.id] ? '' : worst.why}${names(g.aff) ? ` Affects: ${names(g.aff)}.` : ''}`.trim().slice(0, 900);
      const must = !internal && (worst.risk === 'critical' || worst.risk === 'high' || !!(G && G.pin));   // the Action plan's own rating, so a softer wording never skips the check
      if (shut) {
        const st = { done: 'Done', accepted: 'Risk accepted', na: 'Not applicable' }[worst.status] || 'closed', on = Q.long(worst.statusAt);
        if (!internal) items.push({ id: `closed:${g.id}`, g: 'risk', sev, t: G ? G.t(n, g.x) : worst.title, b: G ? G.b : worst.why, src, page: worst.page, n, on: false, must, shut: st, ev: `Marked “${st}”${on ? ` on ${on}` : ''}, but the latest data still finds it. ${ev}`.slice(0, 900), ...(worst.status === 'accepted' ? { why: `Risk accepted on the Action plan${on ? ` on ${on}` : ''}` } : {}) });
        continue;
      }
      items.push({ id: g.id, g: 'risk', sev, must, t: G ? G.t(n, g.x) : worst.title, b: G ? G.b : worst.why, src, page: worst.page, ev, n, ...(internal ? { internal: true } : {}), ...(G && G.pin ? { pin: true } : {}), ...(G && G.now ? { now: true, sig: sigOf(n, g.aff), short: G.done(n) } : {}), on: must || (!internal && sev !== 'Low') });
      if (!internal) acts.push({ id: g.id, must, r: sev, t: G ? G.a(n, g.x) : worst.title, src, page: worst.page, on: must || !!(G && G.on), ask: !!(G && G.ask), ...(G && G.now ? { now: true } : {}), ...(G && G.i ? { wait: G.i } : {}), ...(G && G.ask ? { names: [...new Set(g.aff.map(a => String(a.t || '').split(':')[0].slice(0, 60)).filter(Boolean))].slice(0, 40) } : {}), days: (G && G.days) || (sev === 'High' ? 14 : sev === 'Medium' ? 45 : 75),
        keys: list.map(a => ({ key: a.key, count: a.count, title: a.title.slice(0, 200) })), status: list.some(a => a.status !== 'open') ? 'progress' : 'open' });
    }
  }
  acts.sort((a, b) => !!b.now - !!a.now || Q.SEVS.indexOf(a.r) - Q.SEVS.indexOf(b.r));

  // An executive review stays short: every High item, then Medium ones only up to FOCUS. The rest start hidden, one click away.
  items.sort((a, b) => Q.SEVS.indexOf(a.sev) - Q.SEVS.indexOf(b.sev) || !!b.now - !!a.now);
  let shownN = items.filter(i => i.on && i.must).length;
  for (const i of items) if (i.on && !i.must) { if (shownN < Q.FOCUS) shownN++; else i.on = false; }

  // Wins: done and no longer found (confirmed by a later pull), or a figure that went up since the last review.
  const since = prev && prev.finishedAt, won = new Map();
  for (const x of (A && A.fixed) || []) {
    if (since && x.markedAt && x.markedAt < since) continue;   // already reported last time
    const f = familyOf(x.key); if (INTERNAL.test(f)) continue;
    if (x.unread) continue;                                     // the page that finds it wasn't read: absence proves nothing
    if (fam.has(f) || fam.has(`closed:${f}`)) continue;         // some of it is still found: not a finished job
    const w = won.get(f) || { f, ok: true, titles: [] }; w.ok = w.ok && !!x.confirmedAt; w.titles.push(x.title); won.set(f, w);
  }
  const wins = [...won.values()].map(w => ({ id: `won:${w.f}`, g: 'win', t: (WORDS[w.f] && WORDS[w.f].w) || w.titles[0], b: (WORDS[w.f] && 'The gap we raised has been closed.') || 'This work is complete.', src: 'Action plan', page: 'actions',
    ev: `Marked done: ${w.titles.join('; ')}. ${w.ok ? 'Liongard’s later data no longer finds it.' : 'Liongard hasn’t pulled data since it was marked, so it can’t confirm it yet.'}`.slice(0, 900), ...(w.ok ? {} : { cf: true }) }));
  if (prev) for (const m of M.filter(x => x.of)) {
    const o = (prev.metrics || []).find(x => x.k === m.k && x.of); if (!o) continue;
    if (m.v / m.of > o.v / o.of && m.v > o.v) wins.push({ id: `up:${m.k}`, g: 'win', t: `${m.title}: ${m.v} of ${m.of}, up from ${o.v} of ${o.of}`, b: { mfa: 'A stolen password is less likely to be enough to get in.', edr: 'More of your devices have our closer monitoring.', bak: 'More of your servers are in a backup tool.', os: 'More of your devices are on supported software.', dom: 'It’s harder to send fake email in your name.', war: 'More of your equipment is covered if it fails.' }[m.k] || 'An improvement since our last review.',
      src: PAGE[m.page], page: m.page, ev: `Compared with the review finished on ${Q.long(prev.finishedAt)}. The same rule counted both.` });
  }
  items.push(...wins);

  // What was agreed last time, with a suggested status from today's data. The MSP can change each one.
  const readable = !!A;
  const last = ((prev && prev.acts) || []).map(a => {
    const keys = (a.keys || []).map(k => k.key), d = (a.out || {}).s;
    const now = live.filter(x => keys.includes(x.key)), part = !!PARTS_OF[a.id] || Object.values(PARTS_OF).includes(a.id), openNow = part && !acts.some(x => x.id === a.id) ? [] : now.filter(isOpen);   // a split item is finished when its own part has gone
    const told = readable && keys.every(k => canTell(k, A.missing, A.blindTiles));
    const s = d === 'Declined' || d === 'Deferred' ? d : d === 'Quote first' && (!told || openNow.length || !keys.length) ? 'Waiting for quote' : !keys.length || !told ? 'To confirm' : !openNow.length ? (now.some(x => x.status === 'accepted' || x.status === 'na') ? 'No longer needed' : 'Done') : openNow.some(x => x.status !== 'open') ? 'In progress' : 'Not started';
    return { id: a.id, t: a.t, s, found: told && openNow.length > 0, ev: !keys.length ? 'Liongard can’t check this one. Set its status yourself.' : !told ? 'The page that checks this couldn’t be read, so Liongard can’t tell.' : s === 'Done' ? 'Liongard no longer finds it.' : '' };
  });

  const rows = (models.lifecycle && models.lifecycle.rows) || [];
  const renewals = rows.filter(r => r.date >= today && Date.parse(r.date) <= Date.parse(today) + 365 * 864e5 && r.type !== 'OS support').map(r => ({ what: short(r.what, 110), asset: short(r.asset, 90), date: r.date }));
  // Past the date we hold: quoted first, newest first. OS support is its own finding.
  const overdue = rows.filter(r => r.date < today && r.type !== 'OS support').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40).map(r => ({ what: short(r.what, 110), asset: short(r.asset, 90), date: r.date }));
  const missing = [...((A && A.missing) || []), ...(A ? [] : ['Action plan'])];
  const BLIND = { threats: 'active threats', fwd: 'outside email forwarding', dark: 'leaked passwords', patch: 'updates', encrypt: 'disk encryption', bkfail: 'backup results', bkstale: 'backup results', chg: 'risky changes' }, blind = [...new Set(((A && A.blindTiles) || []).map(k => BLIND[k]).filter(Boolean))];
  if (A && blind.length) notes.push(`Not checked: Liongard has no data on ${blind.join(', ')} for this client. The review says nothing about ${blind.length > 1 ? 'them' : 'it'}; silence isn’t an all-clear.`);
  let st = null; if (stack && Array.isArray(stack.rows)) { try { st = computeEnv({ metrics: [], ...stack }); } catch {} }
  const F0 = wider({ st, today, equip, prices, kitN: Object.values(equip).flat().length, models, M, items, missing, blindTiles: (A && A.blindTiles) || [] });
  const rowsC = (models.coverage && models.coverage.catCoverage) || [];
  const bk = F0.services.list.find(j => j.k === 'backup'), unseen = !rowsC.some(c => c.key === 'backup' && (c.tools || []).length) && !items.some(i => i.id === 'nobackup');
  if (unseen && bk && bk.l.length) notes.push(`Backup: ${bk.l.join(', ')} is in place, but Liongard can’t tell which devices it covers. Check before the meeting, or add the Backup services section.`);
  else if (unseen) notes.push('Backup: Liongard sees no backup tool for this client, so the review says nothing about backups. Add the Backup services section, or be ready for the question.');
  const F = { client, pulledOn: (A && A.pulledOn) || null, metrics: M, notes, items, acts, equip, renewals, overdue, missing,
    counts: { devices: models.coverage ? models.coverage.rows.filter(r => !r.stale && (r.kind === 'Server' || r.kind === 'Workstation')).length : 0, people: models.identity && models.identity.mfa ? (models.identity.mfa.judged || []).length : 0 },
    prev: prev ? { period: prev.period, date: prev.date, finishedAt: prev.finishedAt, metrics: prev.metrics || [], areas: prev.areas || null, heard: prev.heard || '', priv: prev.priv || '', own: prev.own || [] } : null, last, blind };
  F.wide = F0;
  const w0 = M.find(x => x.k === 'war'), kit = Object.values(equip).flat().length; if (w0 && w0.of / kit < 1 - UNSURE) w0.thin = true;   // most equipment has no date: not a headline figure
  const un = items.filter(i => /^(closed:)?unmanaged/.test(i.id)).reduce((t, i) => t + (i.n || 0), 0), e0 = M.find(x => x.k === 'edr'); if (un && e0) e0.more = `${un} more to confirm as managed`;   // the share of managed devices never stands alone when others exist
  const none = F0.services.list.filter(j => !j.l.length).map(j => j.t.toLowerCase()); if (none.length > 2) notes.push(`Nothing seen for: ${none.join(', ')}. The client isn’t shown these gaps unless you switch them on in the Services section. Find out what they use first.`);
  if (F.wide.services.quiet.length) notes.push(`Services not listed, because they haven’t sent data for ${SERVICE_DAYS} days: ${F.wide.services.quiet.slice(0, 12).join(', ')}${F.wide.services.quiet.length > 12 ? ` and ${F.wide.services.quiet.length - 12} more` : ''}. Add any still in use to the Services slide.`);
  if (!F.wide.patch.known && !F.wide.patch.tools.length) notes.push('Patching: Liongard holds no current update data for this client, so the Patching slide isn’t shown. Connect the RMM or a Windows agent, or type the figures into that section.');
  F.summary = summary(F);
  return F;
}

// The first draft of the summary is worked out with the slides (slides.js), because it depends on what's been dealt with since.
const summary = F => Q.summary(F);

// ---------- Checks on what the page sends ----------
const bad = (m = 'Bad request.') => { throw new Error(m); };
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, n);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dt = v => (typeof v === 'string' && DATE.test(v) && !isNaN(Date.parse(v)) ? v : '');
const n0 = (v, max = 1e9) => (v === '' || v == null || !Number.isFinite(+v) ? null : Math.min(max, Math.max(0, +v)));
const ID = /^[\w:. @&'()-]{1,160}$/;
const IMG = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;
const IMG_MAX = 2.8e6;   // about 2 MB of picture
const image = (v, what = 'picture') => { if (!v) return ''; if (typeof v !== 'string' || !IMG.test(v) || v.length > IMG_MAX) bad(`A ${what} must be a PNG or JPEG under about 2 MB.`); return v; };
const OWNERS = ['msp', 'client', 'both'], LAST = ['Done', 'In progress', 'Not started', 'No longer needed', 'Declined', 'Deferred', 'To confirm', 'Waiting for quote'];
const entries = (v, max, fn) => Object.fromEntries(Object.entries(obj(v)).filter(([k]) => ID.test(k) && !['__proto__', 'constructor', 'prototype'].includes(k)).slice(0, max).map(([k, x]) => [k, fn(obj(x), x)]).filter(([, x]) => x !== undefined));
const opt = (o, k, f) => (o[k] === undefined ? {} : { [k]: f(o[k]) });
const cleanItem = e => ({ ...opt(e, 'rw', v => str(v, 300)), ...opt(e, 'on', v => !!v), ...opt(e, 't', v => str(v, 120)), ...opt(e, 'b', v => str(v, 280)), ...opt(e, 'ok', v => !!v), ...opt(e, 'why', v => str(v, 300)) });
const cleanAct = e => ({ ...opt(e, 'rw', v => str(v, 300)), ...opt(e, 'on', v => !!v), ...opt(e, 't', v => str(v, 120)), ...opt(e, 'o', v => (OWNERS.includes(v) ? v : 'msp')), ...opt(e, 'd', dt), ...opt(e, 'by', dt), ...opt(e, 'c', v => n0(v)), ...opt(e, 'ask', v => !!v), ...opt(e, 'why', v => str(v, 300)) });
function cleanSecs(list, { text = true } = {}) {
  const seen = new Set(), out = [];
  for (const x of (Array.isArray(list) ? list : []).slice(0, 40)) {
    const L = Q.LIB[x && x.t]; if (!L || !/^[\w-]{1,40}$/.test(x.id || '') || seen.has(x.id) || (!L.many && out.some(o => o.t === x.t))) continue;
    seen.add(x.id);
    const v = {};
    for (const [k, , kind, , opts] of L.f || []) {
      const y = obj(x.v)[k]; if (y === undefined) continue;
      if (kind === 'figs') { if (Array.isArray(y)) v[k] = y.map(String).filter(s => /^\w{1,12}$/.test(s)).slice(0, 4); }
      else if (kind === 'bool') v[k] = !!y;
      else if (kind === 'hide') { if (text && Array.isArray(y)) v[k] = y.map(s => str(s, 80)).filter(Boolean).slice(0, 150); }
      else if (kind === 'pick') v[k] = opts.includes(y) ? y : opts[0];
      else if (!text) continue;                       // a template keeps display choices only, never what was typed or uploaded
      else if (kind === 'image') v[k] = image(y);
      else if (kind === 'date') v[k] = dt(y);
      else if (kind === 'num') v[k] = n0(y) ?? '';
      else v[k] = str(y, kind === 'area' ? 4000 : 200);
    }
    out.push({ id: x.id, t: x.t, on: x.on !== false, title: str(x.title, 80) || L.n, ...(text && x.sub ? { sub: str(x.sub, 160) } : {}), ...(x.app === true ? { app: true } : {}), v });
  }
  return out;
}
function cleanDraft(d) {
  d = obj(d);
  const own = obj(d.own), list = v => (Array.isArray(v) ? v : []).slice(0, 60).filter(x => x && /^o:[\w-]{1,40}$/.test(x.id || ''));
  const secs = cleanSecs(d.secs);
  if (!secs.length) bad('Keep at least one section in the review.');
  return {
    id: /^[\w-]{1,40}$/.test(d.id || '') ? d.id : bad(), createdAt: str(d.createdAt, 30), period: str(d.period, 30), date: dt(d.date), who: str(d.who, 200), sum: d.sum == null ? null : str(d.sum, 480), prices: d.prices !== false, tpl: str(d.tpl, 40), secs,
    edits: { items: entries(obj(d.edits).items, 300, cleanItem), acts: entries(obj(d.edits).acts, 300, cleanAct) },
    own: { items: list(own.items).map(i => ({ id: i.id, g: i.g === 'win' ? 'win' : 'risk', sev: Q.SEVS.includes(i.sev) ? i.sev : 'Medium', ...cleanItem({ t: '', b: '', ...i }) })), acts: list(own.acts).map(a => ({ id: a.id, ...cleanAct({ t: '', ...a }) })) },
    why: { risk: str(obj(d.why).risk, 300), plan: str(obj(d.why).plan, 300), dec: str(obj(d.why).dec, 300), age: str(obj(d.why).age, 300), unread: str(obj(d.why).unread, 300) }, agreed: str(d.agreed, 120),
    lastWhy: entries(d.lastWhy, 200, (_o, v) => (typeof v === 'string' ? str(v, 300) : undefined)),
    notes: entries(d.notes, 60, (_o, v) => (typeof v === 'string' && v.trim() ? str(v, 1500) : undefined)), heard: str(d.heard, 1500), rev: [2, 3, 4, 5].includes(d.rev) ? d.rev : 1,
    urgent: entries(d.urgent, 20, x => ({ s: Q.DEALT.includes(x.s) ? x.s : '', note: str(x.note, 300), sig: str(x.sig, 40), on: str(x.on, 40) })),
    ctx: entries(d.ctx, 120, x => (String(x.t || '').trim() ? { t: str(x.t, 900), own: !!x.own } : undefined)),
    priv: str(d.priv, 1500), next: dt(d.next), renew: dt(d.renew),
    last: entries(d.last, 200, (_o, v) => (LAST.includes(v) ? v : undefined)),
    svc: entries(d.svc, 100, x => ({ on: !!x.on, q: n0(x.q, 1e6) })),
    out: entries(d.out, 300, o => ({ s: Q.DECISIONS.includes(o.s) ? o.s : '', who: str(o.who, 120), note: str(o.note, 400), to: dt(o.to) })),
  };
}

// ---------- MSP-wide setup (look, planning rules, services, templates) ----------
const SERVICES = [['Managed threat response', 'A team watches every device around the clock', 'A person responds when something looks wrong, day or night', 'device'], ['Email filtering', 'Stops fake and harmful email before it arrives', 'Fewer risky messages for your staff to judge', 'person'], ['Security awareness training', 'Short lessons and practice emails', 'Your staff spot scams sooner', 'person'], ['Web filtering', 'Blocks known harmful websites', 'Stops many infections at the first click', 'person'], ['Security advisor', 'A named advisor joins each review', 'Security decisions follow a plan', 'month'], [Q.GAPS.backup.n, Q.GAPS.backup.w, Q.GAPS.backup.v, 'device']]
  .map(([n, w, v, u], i) => ({ id: `svc${i + 1}`, n, w, v, u, c: null, m: null }));
const defaultSetup = () => ({ look: { accent: '#e8a900', font: 'Modern', cover: 'Solid', photo: '', foot: '{{company}} for {{client}}' }, rules: structuredClone(Q.RULES), services: structuredClone(SERVICES), templates: [], def: '' });
function cleanSetup(s) {
  const D = defaultSetup(); s = obj(s);
  const L = obj(s.look), R = obj(s.rules);
  const years = (v, d) => (Number.isInteger(+v) && +v >= 1 && +v <= 15 ? +v : d);
  const templates = (Array.isArray(s.templates) ? s.templates : []).slice(0, 30).filter(t => t && /^t[\w-]{1,40}$/.test(t.id || '') && str(t.n, 60).trim())
    .map(t => ({ id: t.id, n: str(t.n, 60).trim(), secs: cleanSecs(t.secs, { text: false }).filter(x => x.t !== 'img') })).filter(t => t.secs.length);   // your own sections and headers are kept as empty frames
  return {
    look: { accent: Q.HEX.test(L.accent || '') ? L.accent.toLowerCase() : D.look.accent, font: Q.FONTS[L.font] ? L.font : 'Modern', cover: ['Solid', 'Light', 'Photo'].includes(L.cover) ? L.cover : 'Solid', photo: image(L.photo, 'cover photo'), foot: L.foot === undefined ? D.look.foot : str(L.foot, 120) },
    rules: Object.fromEntries(Q.TYPES.map(t => { const r = obj(R[t]); return [t, { y: years(r.y, D.rules[t].y), w: years(r.w, D.rules[t].w), c: n0(r.c, 1e7) }]; })),
    services: (Array.isArray(s.services) ? s.services : D.services).slice(0, 60).filter(x => x && /^[\w-]{1,40}$/.test(x.id || '')).map(x => ({ id: x.id, n: str(x.n, 80) || 'Service', w: str(x.w, 120), v: str(x.v, 120), u: ['device', 'person', 'month'].includes(x.u) ? x.u : 'month', c: n0(x.c, 1e7), m: n0(x.m, 1e6) })),
    templates, def: [...templates, ...Q.BUILT].some(t => t.id === s.def) ? s.def : '',
  };
}

const KEEP = { agr: ['sta', 'sco', 'val'], back: ['pro', 'sco', 'ret'], proj: ['rows'], serv: ['hide', 'more'], scope: ['hide', 'more'], lics: ['hide', 'more', 'ours'], ins: ['hide'] };
// The MSP's own sections, offered back next time (never added by themselves: the words may be out of date).
const ownOf = secs => (secs || []).filter(x => x.on && ['text', 'head'].includes(x.t)).slice(0, 12).map(x => ({ t: x.t, title: x.title, ...(x.sub ? { sub: x.sub } : {}), ...(x.app ? { app: true } : {}), v: x.v }));
const keepOf = secs => Object.fromEntries((secs || []).filter(x => x.on && KEEP[x.t]).map(x => [x.t, Object.fromEntries(KEEP[x.t].filter(k => x.v[k] != null && x.v[k] !== '').map(k => [k, x.v[k]]))]).filter(([, v]) => Object.keys(v).length));
// The calendar quarter a date falls in ("Q4 2026"): the starting suggestion for a new review's period.
const quarter = today => `Q${Math.floor((+today.slice(5, 7) - 1) / 3) + 1} ${today.slice(0, 4)}`;
function newDraft({ id, at, today, setup, prev }) {
  const tpl = (setup.templates || []).find(t => t.id === setup.def), built = Q.BUILT.find(t => t.id === (setup.def || (prev ? Q.FULL : Q.FIRST))) || Q.BUILT[0];   // no default chosen: a first review is the short one, with the detail in an appendix
  const secs = !tpl ? Q.defaultSecs(built.secs) : tpl ? tpl.secs.map((x, i) => { const n = Q.newSec(x.t, `s${i + 1}`, x.on); return { ...n, title: x.title, ...(x.app ? { app: true } : {}), v: { ...n.v, ...x.v } }; }) : Q.defaultSecs();
  // Agreed last time, not finished, and not something Liongard's data would bring back by itself: carry it forward.
  const carry = ((prev && prev.acts) || []).filter(a => !(a.keys || []).length && !a.eq && (a.out || {}).s !== 'Declined').map((a, i) => ({ id: `o:carry-${i + 1}`, t: a.t, o: a.o, c: a.c ?? null, ask: ['Deferred', 'Quote first'].includes((a.out || {}).s), on: ['Deferred', 'Quote first'].includes((a.out || {}).s), d: '', by: '' }));
  const goal = secs.find(x => x.t === 'goal'); if (goal && prev && prev.goals) goal.v = { ...goal.v, rows: prev.goals };   // the client's goals carry on until someone changes them
  // What the MSP typed that's still true next time. Dates, counts and this quarter's work are left behind on purpose.
  for (const x of secs) if (prev && prev.keep && prev.keep[x.t] && KEEP[x.t]) x.v = { ...x.v, ...prev.keep[x.t] };
  for (const t of ['agr', 'back', 'proj']) if (prev && prev.keep && prev.keep[t] && !secs.some(x => x.t === t)) secs.push({ ...Q.newSec(t, `k-${t}`), v: { ...Q.newSec(t, 'x').v, ...prev.keep[t] } });
  return cleanDraft({ rev: 5, renew: (prev && prev.renew) || '', id, createdAt: at, period: quarter(today), date: '', who: '', sum: null, prices: true, tpl: tpl ? tpl.id : built.id, secs, own: { items: [], acts: carry } });
}

module.exports = { priceMap, seatsOf, split, ownOf, keepOf, KEEP, wider, servicesOf, patchOf, PARTS_OF, facts, metrics, equipOf, typeOf, familyOf, summary, cleanDraft, cleanSetup, cleanSecs, defaultSetup, newDraft, quarter, WORDS, INTERNAL, LAST };
