// Lifecycle & renewals: warranties, OS support, security subscriptions, licences, certificates and domains on one timeline.
const { pMap } = require('../api');
const { osSupport } = require('../catalog');
const { utcDate } = require('../metric-signals');
const email = require('./email');

// Vendor subscription dates, by inspector alias. Each returns rows of {n, exp, status?}.
const SUBS = {
  // Liongard's JMESPath doesn't flatten a multiselect list here, so SonicWall returns two lists that are merged below.
  'SonicWall': '{a: LicenseStatus.SecuritySuite[?Expiration].{n: SecurityService, exp: Expiration, status: SecurityStatus}, b: LicenseStatus.SecurityServices[?Expiration].{n: SecurityService, exp: Expiration, status: SecurityStatus}}',
  'Barracuda Firewall': 'SecuritySubscriptions[?expires > `0`].{n: description, exp: expiresOn, status: status}',
  'Cisco Meraki': '[LicensingOverview.{n: \'Meraki co-term licence\', exp: expirationDate, counts: licensedDeviceCounts}]',
  'KnowBe4': '[AccountInfo.{n: join(\' \', [\'KnowBe4\', subscription_level]), exp: subscription_end_date, seats: number_of_seats}]',
};

async function collect(api, env) {
  const [devices, sys, mail] = await Promise.all([api.inventory('devices', env.ID), api.systems(env.ID), email.collect(api, env)]);
  const subSys = sys.filter(s => s.enabled && s.systemDetailId && SUBS[s.inspector]);
  const failed = [];   // reads that failed, so their last good dates are kept (last-good.js) instead of vanishing
  const subs = await pMap(subSys, 6, async s => ({ inspector: s.inspector, system: s.name, systemId: s.systemId, systemDetailId: s.systemDetailId,
    rows: flat(await api.evaluate(s.systemDetailId, SUBS[s.inspector]).catch(err => { failed.push({ part: `Renewal dates from ${s.name || s.inspector}`, key: 'subs', by: 'systemId', id: s.systemId, why: String(err.message || err) }); return []; })) }));
  return {
    environment: env, mail, subs,
    devices: devices.filter(d => d.InventoryState !== 'Archive').map(d => ({ host: d.Hostname, os: d.OperatingSystem, type: d.Type, model: d.Model, manufacturer: d.Manufacturer,
      warranty: d.WarrantyExpiration, eol: d.EOLDate, licence: d.LicenseExpiration, purchased: d.PurchaseDate || null, state: d.InventoryState })),
    ...(failed.length ? { failed } : {}),
  };
}

const flat = v => Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v).flatMap(x => Array.isArray(x) ? x : []) : [];
const parseDate = s => { if (!s) return null; const d = utcDate(s); return !d || d.getUTCFullYear() < 2000 ? null : d.toISOString().slice(0, 10); };
const short = h => String(h || '').split('.')[0];
const list = (a, n = 4) => a.length > n ? `${a.slice(0, n).join(', ')} and ${a.length - n} more` : a.join(', ');

function compute(input) {
  const now = input.asOf ? new Date(input.asOf) : input.pulledOn ? new Date(input.pulledOn) : new Date();   // asOf: today, so dates don't go stale with the cache
  const ev = [];
  const add = (date, type, what, asset, source, note = '', ref = null) => { const d = parseDate(date); if (!d) return null; const e = { date: d, type, what, asset, source, note, ref }; ev.push(e); return e; };

  // Warranties the MSP extended (2 or 3 years is common): a device's own setting, else the client's, else the MSP default.
  const wx = warrantyYears(input.warrantyExt);
  let extended = 0, dated = 0;   // warranties extended, of all dated warranties (inventory and agent-reported)
  const devices = input.devices.map(d => {
    const y = wx(d.host), base = parseDate(d.warranty), own = extOf(input.warrantyExt, hostKey(d.host));
    if (base) dated++;
    if (!y || !base) return { ...d, extOwn: own };
    extended++;
    return { ...d, warranty: addYears(base, y), extYears: y, warrantyWas: base, extOwn: own };
  });

  // Hardware warranty and vendor end-of-life, grouped by date + model so a fleet shows as one line.
  const group = (field, type, label) => {
    const g = new Map();   // one line per date (and extension), listing the models, so a fleet renewal shows once
    for (const d of devices) { const dt = parseDate(d[field]); if (!dt) continue; const k = field === 'warranty' ? `${dt}|${d.extYears || 0}` : dt; g.set(k, [...(g.get(k) || []), d]); }
    for (const [k, ds] of g) {
      const dt = k.split('|')[0], models = [...new Set(ds.map(d => d.model).filter(Boolean))], y = field === 'warranty' ? ds[0].extYears || 0 : 0;
      const was = y ? [...new Set(ds.map(d => d.warrantyWas))].sort() : [];
      const e = add(dt, type, `${label}${y ? ` (extended ${y} year${y > 1 ? 's' : ''})` : ''}${models.length ? ` (${list(models, 5)})` : ''}`, list(ds.map(d => short(d.host))), 'Device inventory',
        [ds.length > 1 ? `${ds.length} devices` : '', y ? `Vendor warranty ended ${was.length > 1 ? `${fmt(was[0])} to ${fmt(was[was.length - 1])}` : fmt(was[0])}` : ''].filter(Boolean).join(' · '));
      if (e && field === 'warranty') Object.assign(e, { hosts: ds.map(d => short(d.host)).slice(0, 500), extYears: y, extOwn: ds.every(d => d.extOwn === ds[0].extOwn) ? ds[0].extOwn : 'mixed' });   // so the page can extend this line's devices
    }
  };
  group('warranty', 'Warranty', 'Hardware warranty');
  group('eol', 'End of life', 'Vendor end of life');
  group('licence', 'Licence', 'Device licence');

  // OS support, grouped by OS release.
  const os = new Map();
  for (const d of devices) { if (!/workstation|server/i.test(d.type || '') && !/windows|^10\.0/i.test(d.os || '')) continue; const s = osSupport(d.os); if (!s) continue; const k = `${s.label}|${s.entDate || s.date}`; os.set(k, { s, hosts: [...((os.get(k) || {}).hosts || []), short(d.host)] }); }
  for (const { s, hosts } of os.values()) add(s.entDate || s.date, 'OS support', `${s.label} end of support${s.entDate ? ' (Enterprise/Education; Home/Pro ended ' + fmt(s.date) + ')' : ''}`, list(hosts), 'Microsoft lifecycle', `${hosts.length} device${hosts.length > 1 ? 's' : ''}`);

  // Vendor subscriptions, grouped by system + date.
  for (const s of input.subs) {
    const byDate = new Map();
    for (const r of (s.rows || []).filter(Boolean)) { const d = parseDate(r.exp); if (!d || /not (licensed|purchased)/i.test(r.status || '')) continue; byDate.set(d, [...(byDate.get(d) || []), r]); }
    for (const [d, rows] of byDate) add(d, s.inspector === 'KnowBe4' ? 'Licence' : 'Subscription', rows.length > 1 ? `${s.inspector} subscriptions: ${list(rows.map(r => r.n), 5)}` : rows[0].n, s.system, `${s.inspector} dataprint`,
      rows[0].seats ? `${rows[0].seats} seats` : rows[0].counts ? Object.entries(rows[0].counts).map(([k, v]) => `${v} ${k}`).join(', ') : '', { systemId: s.systemId, systemDetailId: s.systemDetailId });
  }

  // A device-licence line on the same date as a vendor licence (e.g. Meraki co-term) is the same renewal: keep the vendor line.
  const subDates = new Set(ev.filter(e => e.source.endsWith('dataprint')).map(e => e.date));
  for (let i = ev.length - 1; i >= 0; i--) if (ev[i].type === 'Licence' && ev[i].source === 'Device inventory' && subDates.has(ev[i].date)) ev.splice(i, 1);

  // Certificates and domains, from the email panel's data.
  const m = email.compute({ ...input.mail, pulledOn: input.pulledOn, asOf: input.asOf });
  for (const d of m.domains) {
    const certExp = (input.mail.tls || []).find(t => String(t.name).toLowerCase() === d.name);
    if (certExp && certExp.expires) add(certExp.expires, 'Certificate', 'TLS certificate', d.name, 'TLS/SSL inspector', certExp.issuer || '');
    if (d.regExpires) add(d.regExpires, 'Domain', 'Domain registration', d.name, 'Internet Domain/DNS', d.registrar);
  }

  // Renewal dates from every other inspector, read from Liongard's metrics (licences, warranties, subscriptions on any vendor).
  if (input.stack) {
    const have = new Set(ev.map(e => `${e.date}|${String(e.asset).toLowerCase()}`));
    const DEEP = new Set(['TLS/SSL', 'Internet Domain/DNS', ...Object.keys(SUBS)]);
    const byKey = new Map();
    for (const x0 of input.stack.expiries.filter(x => !DEEP.has(x.inspector))) {
      const type = /warranty/i.test(x0.label) ? 'Warranty' : /licen[cs]e/i.test(x0.label) ? 'Licence' : /cert/i.test(x0.label) ? 'Certificate' : 'Subscription';
      // A warranty an agent reports (e.g. Windows Workstation) is extended like the device inventory's, by the system's name.
      const y = type === 'Warranty' && parseDate(x0.date) ? wx(x0.system) : 0, own = type === 'Warranty' ? extOf(input.warrantyExt, hostKey(x0.system)) : null;
      const x = y ? { ...x0, date: addYears(parseDate(x0.date), y), was: parseDate(x0.date) } : x0;
      if (type === 'Warranty' && parseDate(x0.date)) dated++;
      if (y) extended++;
      const k = `${x.date}|${x.inspector}|${type}|${y}`;   // one line per tool, date, type and extension, so many devices on one date show once
      const g = byKey.get(k) || byKey.set(k, { x, type, y, labels: new Set(), systems: [], own: [] }).get(k);
      g.own.push(own);
      g.labels.add(x.label.replace(/^days until\s+/i, '').replace(/\s+expiration$/i, ' expiry')); g.systems.push(x);
    }
    for (const g of byKey.values()) {
      const asset = list([...new Set(g.systems.map(y => y.system))]);
      if (have.has(`${g.x.date}|${asset.toLowerCase()}`)) continue;
      const was = g.y ? [...new Set(g.systems.map(s => s.was))].sort() : [];
      const e = add(g.x.date, g.type, `${g.x.inspector}: ${list([...g.labels], 3)}${g.y ? ` (extended ${g.y} year${g.y > 1 ? 's' : ''})` : ''}`, asset, `${g.x.inspector} (Liongard metric)`,
        g.y ? `Vendor warranty ended ${was.length > 1 ? `${fmt(was[0])} to ${fmt(was[was.length - 1])}` : fmt(was[0])}` : '', g.systems.length === 1 ? { systemId: g.x.systemId, systemDetailId: g.x.systemDetailId } : null);
      if (e && g.type === 'Warranty') Object.assign(e, { hosts: [...new Set(g.systems.map(s => short(s.system)))].slice(0, 500), extYears: g.y, extOwn: g.own.every(o => o === g.own[0]) ? g.own[0] : 'mixed' });
    }
  }

  // Whole days from today's date (never from the pull, and not from the time of day): everything on the page counts from here.
  const today = now.toISOString().slice(0, 10), days = d => Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
  const bucket = n => n < 0 ? 'Expired' : n <= 90 ? 'Next 90 days' : n <= 365 ? 'Next 12 months' : 'Later';
  const rows = ev.map(e => ({ ...e, days: days(e.date), bucket: bucket(days(e.date)) })).sort((a, b) => a.date.localeCompare(b.date));
  // Expired more than 2 years ago is history, not a renewal (keep OS support, which still matters).
  const shown = rows.filter(r => r.days > -730 || r.type === 'OS support');
  const c = b => shown.filter(r => r.bucket === b).length;
  const by = b => shown.filter(r => r.bucket === b);
  const types = arr => [...new Set(arr.map(r => r.type.replace(/^(?!OS\b)\w/, c => c.toLowerCase())))].join(', ');   // keep "OS" upper case
  // MSP review (17 Nov 2026): name the expired and 90-day items (what, on which asset, when), not just how many,
  // and say plainly how much of the hardware (servers, firewalls, switches, access points) has a support date in Liongard.
  const item = r => `${r.what.split(':')[0].replace(/\s*\(.*\)$/, '')}${r.asset ? ` on ${list(String(r.asset).split(', '), 2)}` : ''} (${fmt(r.date)})`;
  const HW = /server|firewall|switch|router|access point|wireless|^ap$|nas|storage|ups/i;
  const hw = devices.filter(d => HW.test(`${d.type || ''} ${d.os || ''}`));
  const hwDated = hw.filter(d => parseDate(d.warranty) || parseDate(d.eol));
  // Already past the date: the easiest quotes, so they lead the page, the renewal PDF and the QBR. Newest first.
  const overdue = by('Expired').sort((a, b) => b.date.localeCompare(a.date));
  const summary = [
    c('Expired') ? `${c('Expired')} item${c('Expired') > 1 ? 's have' : ' has'} expired: ${by('Expired').slice(0, 5).map(item).join('; ')}${c('Expired') > 5 ? `; and ${c('Expired') - 5} more` : ''}.` : 'Nothing has expired.',
    c('Next 90 days') ? `${c('Next 90 days')} due in the next 90 days: ${by('Next 90 days').slice(0, 5).map(item).join('; ')}${c('Next 90 days') > 5 ? `; and ${c('Next 90 days') - 5} more` : ''}.` : 'Nothing renews in the next 90 days.',
    c('Next 12 months') ? `${c('Next 12 months')} more within 12 months, to quote and budget now.` : '',
    hw.length ? `Hardware support: ${hwDated.length} of ${hw.length} servers and network devices have a warranty or end-of-life date in Liongard${hw.length - hwDated.length ? `; ${hw.length - hwDated.length} have none, so check those with the vendor` : ''}.` : '',
    extended ? `${extended} device warrant${extended === 1 ? 'y is' : 'ies are'} shown with the extension you set, not the vendor date.` : '',
  ].filter(Boolean);
  return {
    environment: input.environment, pulledOn: input.pulledOn, source: input.source, summary, today, overdue,
    kpis: [
      { k: 'Expired', v: c('Expired'), s: c('Expired') ? 'Overdue: quote or renew now' : 'Nothing past its date', ps: c('Expired') ? 'Past the end date we hold' : 'Nothing past its date', sev: c('Expired') ? 'bad' : 'ok' },
      { k: 'Next 90 days', v: c('Next 90 days'), s: 'Act this quarter', sev: c('Next 90 days') ? 'warn' : 'ok' },
      { k: 'Next 12 months', v: c('Next 12 months'), s: 'Budget and quote now', sev: 'info' },
      { k: 'Later', v: c('Later'), s: 'Tracked for planning', sev: 'info' },
    ],
    types: ['All', ...new Set(shown.map(r => r.type))],
    rows: shown,
    warrantyExt: { client: extOf(input.warrantyExt, '*'), msp: extOf(input.warrantyExt, 'msp'), extended, devices: dated },
  };
}

// Warranty extensions: { msp: {years}, '*': {years}, 'h:<host>': {years} }. A client or device set to 0 years overrides
// the default with "no extension". Years are whole, 0 to 5.
const EXT_MAX = 5;
const extOf = (x, k) => { const v = x && x[k]; const y = v && Number.isInteger(v.years) ? v.years : null; return y != null && y >= 0 && y <= EXT_MAX ? y : null; };
const hostKey = h => `h:${short(h).toLowerCase()}`;
function warrantyYears(x) {
  const client = extOf(x, '*'), msp = extOf(x, 'msp');
  return host => { const own = extOf(x, hostKey(host)); return own != null ? own : client != null ? client : msp || 0; };
}
function addYears(iso, y) {
  const [Y, M, D] = iso.split('-').map(Number), d = new Date(Date.UTC(Y + y, M - 1, D));
  if (d.getUTCMonth() !== M - 1) d.setUTCDate(0);   // 29 Feb plus a year is 28 Feb
  return d.toISOString().slice(0, 10);
}

function fmt(d) { return new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); }

module.exports = { id: 'lifecycle', usesStack: true, collect, compute, warrantyYears, addYears, hostKey, EXT_MAX };
