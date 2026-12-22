// The Action plan as one tidy file for a SharePoint list (or Planner, or a ticketing tool that takes CSV): one row per
// action, one fact per column, the same columns for every client, so several clients can share a list. Pure: no files,
// no Liongard calls. Built from the page's own model, so it never says anything the Action plan doesn't.
'use strict';
const { createHash } = require('node:crypto');

const STATUS = { open: 'Open', progress: 'In progress', ticketed: 'Ticketed', done: 'Done', accepted: 'Risk accepted', na: 'Not applicable' };
const OPEN = ['open', 'progress', 'ticketed'];
// "Title" comes first because it's the column every SharePoint list starts with.
const COLUMNS = ['Title', 'Client', 'Reference', 'Risk', 'Status', 'Owner', 'Effort', 'Quick win', 'Due date', 'Ticket', 'Area', 'Affected count', 'Affected', 'Why it matters', 'How to fix', 'Data as of', 'List'];
const DATES = ['Due date', 'Data as of'];
const cap = s => (s ? String(s)[0].toUpperCase() + String(s).slice(1) : '');
const day = v => { const d = v ? new Date(v) : null; return d && !Number.isNaN(+d) ? d.toISOString().slice(0, 10) : ''; };   // 2026-12-17: read the same way in every region
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const short = s => createHash('sha256').update(String(s)).digest('hex').slice(0, 10);
const steps = l => (l || []).map((x, i, a) => (a.length > 1 ? `${i + 1}. ${x}` : x)).join(' ');

// Actions whose own title is only a count and a problem, so it's safe without names. A domain isn't a person or a device.
const PLAIN = /^(threats|privmfa|fwd|dark|mfa|edr|alerts|patch|encrypt|leavers|mspmfa|stale|bypass|licholders|leaverdevices|unmanaged|eos-srv|eos-ws|eos-soon|hostfw|avoff|nobackup|reglock|netmfa|expired|renewsoon|failing|stale-insp|unscheduled|spoof-.+|bkfail-.+|bkstale-.+|bkwarn-.+|netha)$/;
// Without names: licence, network and alert actions can carry a person or device in the title, the steps and even the
// key, so they're said plainly. Anything new and unlisted is said plainly too, rather than risk a name.
function unnamed(a) {
  if (PLAIN.test(a.key)) return { title: a.title, why: a.why, fix: steps(a.fix) };
  const see = 'Open the Action plan in the Ops Portal for the detail.';
  if (/^alerts-/.test(a.key)) return { title: String(a.title).split(': ')[0], why: a.why, fix: see };
  if (/^chg-/.test(a.key)) return { title: String(a.title).split(': ')[0], why: 'Security settings changed close together and nobody has reviewed them yet.', fix: see };   // the rest names what changed, and where
  if (/^net-/.test(a.key)) return { title: 'Fix a network device with critical findings', why: 'This network device has critical findings.', fix: see };
  if (/^lic-/.test(a.key)) return { title: 'Review a licence change', why: 'Licence reconciliation suggests a change that could save money or close a gap.', fix: see };
  return { title: `${a.cat || 'Other'} action`, why: '', fix: see };
}
const refOf = (env, a) => `OPS-${env}-${/^(lic-|net-(?!\d+$))/.test(a.key) || !(PLAIN.test(a.key) || /^(alerts|net)-/.test(a.key)) ? `${a.key.split('-')[0]}-${short(a.key)}` : a.key}`;

// model: the Action plan page. opts: { names, done }. → [{ column: value }]
function rows(model, { names = false, done = false } = {}) {
  const env = (model.environment && model.environment.ID) || model.envId, client = (model.environment && model.environment.Name) || `Client ${env}`, asOf = day(model.pulledOn), out = [];
  for (const a of model.actions || []) {
    const status = a.status || 'open'; if (!done && !OPEN.includes(status)) continue;
    const t = names ? { title: a.title, why: a.why, fix: steps(a.fix) } : unnamed(a), who = (a.affected || []).slice(0, 50).map(x => (x.d ? `${x.t} (${x.d})` : x.t)), more = (a.count || 0) - who.length;
    out.push({ Title: clip(t.title, 250), Client: client, Reference: refOf(env, a), Risk: cap(a.risk), Status: STATUS[status] || status, Owner: a.owner || '', Effort: a.effortLabel || '', 'Quick win': a.quickWin ? 'Yes' : 'No', 'Due date': '', Ticket: status === 'ticketed' ? a.ticket || '' : '', Area: a.cat || '', 'Affected count': a.count ?? '', Affected: names && who.length ? who.join('; ') + (more > 0 ? `; and ${more} more` : '') : '', 'Why it matters': t.why || '', 'How to fix': t.fix, 'Data as of': asOf, List: 'Action plan' });
  }
  for (const r of model.remediation || []) {
    const status = r.status || 'open'; if (!done && status === 'done') continue;
    const problem = r.checkName || 'Item to fix';
    out.push({ Title: clip(names ? `${problem}: ${r.t}` : problem, 250), Client: client, Reference: `OPS-${env}-item-${short(r.id || `${r.check}|${r.t}`)}`, Risk: cap(r.sev), Status: STATUS[status] || status, Owner: r.owner || '', Effort: '', 'Quick win': '', 'Due date': r.due || '', Ticket: '', Area: 'Compliance', 'Affected count': 1, Affected: names ? (r.d ? `${r.t} (${r.d})` : r.t) : '', 'Why it matters': '', 'How to fix': '', 'Data as of': asOf, List: 'Remediation list' });
  }
  return out;
}
// One safe cell: never a formula when it's opened in Excel, quoted when it needs to be.
function cell(v) { let s = String(v ?? '').replace(/\s+/g, ' ').trim(); if (/^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
const csv = list => [COLUMNS.join(','), ...list.map(r => COLUMNS.map(c => cell(r[c])).join(','))].join('\r\n');
module.exports = { rows, csv, COLUMNS, DATES };
