// The MSP's working notes about a client (maintenance ticks and notes, cyber triage, AI seat prices), and the history of
// every status and mark. Pure functions over the stores main.js reads and writes.
//   notes.json:          { "<instance>|<client>": { "<kind>/<key>": { ...value, at, by } } }
//   status-history.json: { "<instance>|<client>": { "action/<key>" | "compliance/<key>": { at, list: [{ at, by, from, to }] } } }
const KINDS = ['maintenance', 'cyberTriage', 'aiSeats'];
const MSP_WIDE = ['aiSeats'];   // one list for the MSP, as before: kept under client 0
const MAX_KEYS = 5000, MAX_VALUE = 8000, KEEP = 20;
const bad = () => { throw new Error('Bad request.'); };

// One value, checked: text, a number or yes/no becomes { v }; an object is kept as it is. at and by are always ours.
function entry(value, { at, by }) {
  const o = value && typeof value === 'object' && !Array.isArray(value) ? value : { v: value };
  let text; try { text = JSON.stringify(o); } catch { bad(); }
  if (text.length > MAX_VALUE) throw new Error('That note is too long to save.');
  const { at: _a, by: _b, ...rest } = JSON.parse(text);
  return { ...rest, at, by: by || '' };
}
function set(mine, kind, key, value, who) {
  if (!KINDS.includes(kind) || typeof key !== 'string' || !key.trim() || key.length > 200 || /[\x00-\x1f]/.test(key) || key === '__proto__') bad();
  const k = `${kind}/${key}`, next = { ...(mine || {}) };
  if (value == null) delete next[k];
  else { if (!(k in next) && Object.keys(next).length >= MAX_KEYS) throw new Error('This client already has the most notes the app can keep.'); next[k] = entry(value, who); }
  return next;
}
const get = (mine, kind) => { if (!KINDS.includes(kind)) bad(); const pre = `${kind}/`; return Object.fromEntries(Object.entries(mine || {}).filter(([k]) => k.startsWith(pre)).map(([k, v]) => [k.slice(pre.length), v])); };

// Add one change to an item's history: never edited, the last 20 kept. Saving the same thing again isn't a change.
function record(mine, id, { at, by, from, to, until }) {
  const next = { ...(mine || {}) }, list = ((next[id] || {}).list || []);
  if (from === to && !until) return next;
  next[id] = { at, list: [...list, { at, by: by || '', from, to, ...(until ? { until } : {}) }].slice(-KEEP) };
  return next;
}

// Import, one item at a time: the newer of the two wins, so an old backup never undoes later work. A date in the future
// (a wrong clock) counts as the moment the backup was made. No date on either: what's here stays.
const when = v => [v && v.upd, v && v.at, v && v.doneAt].map(x => Date.parse(x)).filter(Number.isFinite).sort((a, b) => b - a)[0] || 0;
function merge(have, inc, { exportedAt, now = Date.now() } = {}) {
  const cap = Math.min(now, Date.parse(exportedAt) || now), out = { ...have }; let added = 0, replaced = 0, kept = 0;
  for (const [id, v] of Object.entries(inc)) {
    if (!v || typeof v !== 'object' || id === '__proto__') continue;
    if (!Object.hasOwn(out, id)) { out[id] = v; added++; continue; }
    if (JSON.stringify(out[id]) === JSON.stringify(v)) continue;
    if (Array.isArray(v.list) && Array.isArray(out[id].list)) {   // histories: both, in order
      const all = [...out[id].list, ...v.list.filter(x => x && typeof x.at === 'string' && !out[id].list.some(y => y.at === x.at && y.to === x.to))].sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-KEEP);
      if (all.length !== out[id].list.length || JSON.stringify(all) !== JSON.stringify(out[id].list)) { out[id] = { at: all[all.length - 1].at, list: all }; replaced++; }
      continue;
    }
    if (Math.min(when(v), cap) > when(out[id])) { out[id] = v; replaced++; } else kept++;
  }
  return { out, added, replaced, kept };
}

// Accepting a risk: who approved it, and an end date in the next 12 months.
function acceptance({ approver, until }, today = new Date()) {
  const who = String(approver || '').trim().slice(0, 120), day = d => d.toISOString().slice(0, 10), max = new Date(today); max.setUTCFullYear(max.getUTCFullYear() + 1);
  if (!who) throw new Error('Say who approved accepting this risk.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until || '') || isNaN(new Date(until)) || new Date(until).toISOString().slice(0, 10) !== until) throw new Error('Choose the date this accepted risk ends.');
  if (until <= day(today)) throw new Error('The end date has to be in the future.');
  if (until > day(max)) throw new Error('A risk can be accepted for 12 months at most. Choose an earlier end date.');
  return { approver: who, until };
}
module.exports = { KINDS, MSP_WIDE, set, get, record, merge, acceptance, KEEP };
