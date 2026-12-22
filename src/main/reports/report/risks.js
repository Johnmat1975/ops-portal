// One accepted-risk register (22 Dec 2026). A risk can be accepted in two places: on a control in a report (the client
// register, register.json) and on Compliance at a glance (compliance-status.json, main.js compliance:mark), on a control
// ("c:PCI:5.4.1") or on a whole check ("os"). Each place keeps its own record and its own history; this module lets each
// one show the other's, so a risk accepted once is accepted everywhere, with the same approver and end date.
//
//   fromPage(marks)               the page's accepted risks as register entries: { risks, checkRisks }
//   withPage(register, marks)     the register plus those entries (`from: 'page'`), for building a report; never stored
//   own(register)                 the register without them, for storing
//   toPage(register, marks)       the page's marks plus the register's risks (`from: 'report'`), for compute()
//   expand(register, base, now)   a risk on a whole check covers a control when every open check behind it is accepted
//   record(register, key, entry)  adds to the register's history (kept, never edited)
//
// An entry needs an approver and an end date; without them the page's old record isn't carried across. Expiry (12 months
// at most) is applied by the roll-up, as for any other accepted risk. Pure: no clock, no I/O.
'use strict';

const HISTORY_MAX = 50;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CONTROL = /^c:[A-Z0-9]+:.+$/;
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const whole = m => !!(m && m.state === 'exception' && m.at && String(m.by || '').trim() && DATE.test(String(m.until || '').slice(0, 10)));

const entryOf = m => ({ approver: String(m.by).trim(), reason: String(m.note || ''), until: String(m.until).slice(0, 10), compensating: String(m.ref || ''), by: '', at: m.at, from: 'page' });
function fromPage(marks) {
  const risks = {}, checkRisks = {};
  for (const [k, m] of Object.entries(obj(marks))) if (whole(m) && m.from !== 'report') (CONTROL.test(k) ? risks : /^[A-Za-z0-9]{1,40}$/.test(k) ? checkRisks : {})[k] = entryOf(m);
  return { risks, checkRisks };
}
// The report's own entry wins when both places have one: it carries the client approver the report prints.
function withPage(register, marks) {
  if (!register) return register;
  const p = fromPage(marks), mine = own(register);
  if (!Object.keys(p.risks).length && !Object.keys(p.checkRisks).length) return mine;
  return { ...mine, risks: { ...p.risks, ...mine.risks }, checkRisks: p.checkRisks };
}
function own(register) {
  if (!register) return register;
  const { checkRisks, ...rest } = register;
  return { ...rest, risks: Object.fromEntries(Object.entries(obj(register.risks)).filter(([, r]) => !(r && r.from === 'page'))) };
}
function toPage(register, marks) {
  const out = { ...obj(marks) };
  for (const [k, r] of Object.entries(obj(register && register.risks))) {
    if (!r || r.from === 'page' || (out[k] && out[k].state === 'exception')) continue;
    out[k] = { state: 'exception', at: r.at, by: r.approver, note: r.reason || '', ref: r.compensating || '', until: r.until, from: 'report' };
  }
  return out;
}
function expand(register, base, now) {
  const all = obj(register && register.checkRisks), t = Date.parse(now);
  const live = Object.fromEntries(Object.entries(all).filter(([, r]) => Date.parse(`${r.until}T00:00:00.000Z`) >= t));
  if (!Object.keys(live).length) return register;
  const by = new Map(base.checks.map(c => [c.key, c])), risks = { ...register.risks };
  for (const f of base.frameworks) for (const c of f.controls) {
    if (!['fail', 'partial'].includes(c.status) || risks[c.key]) continue;
    const open = c.checks.filter(k => by.get(k) && !by.get(k).unread && ['fail', 'partial'].includes(by.get(k).status));
    if (open.length && open.every(k => live[k])) risks[c.key] = open.map(k => live[k]).sort((a, b) => a.until.localeCompare(b.until))[0];   // the first to end speaks for it
  }
  return { ...register, risks };
}
function record(register, key, entry) {
  const h = obj(register.riskHistory);
  register.riskHistory = { ...h, [key]: [...(Array.isArray(h[key]) ? h[key] : []), entry].slice(-HISTORY_MAX) };
}

module.exports = { fromPage, withPage, own, toPage, expand, record, HISTORY_MAX };
