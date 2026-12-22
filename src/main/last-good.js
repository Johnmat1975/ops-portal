// A failed read never replaces good data. When part of a page can't be read on a refresh, the copy already on this
// computer is kept, with its own date, and the page is told: raw.partial = [{ key, part, why, since }]. A part that has
// never been read stays an honest error. Pure functions: main.js passes in what's cached.
const LABEL = { changes: 'Change pulse', identity: 'Identity & access', coverage: 'Stack coverage', inspectors: 'Inspector health', email: 'Email & domains', network: 'Network & firmware', licences: 'Licence reconciliation',
  lifecycle: 'Lifecycle & renewals', cyber: 'Cyber security', ai: 'AI usage', stack: 'Inspector metrics', overview: 'Overview', actions: 'Action plan', compliance: 'Compliance at a glance', maintenance: 'Monthly maintenance', wallboard: 'Wallboard', lookup: 'Lookup' };

// Why a read failed, in words. Never the raw message: it can hold IDs or part of Liongard's answer.
function plainWhy(e) {
  const m = String((e && e.message) || e || ''), code = (/failed: (\d{3})\b/.exec(m) || /\((\d{3})\)/.exec(m) || [])[1];
  if (/refused the API key \(401\)/.test(m)) return 'Liongard refused the API key';
  if (code === '403') return (/isn’t allowed to read (.+?) \(403\)/.exec(m) || [])[1] ? `The API key isn’t allowed to read ${/isn’t allowed to read (.+?) \(403\)/.exec(m)[1]}` : 'The API key isn’t allowed to read it';
  if (code === '429') return 'Liongard was too busy to answer';
  if (/took too long/.test(m)) return 'Liongard took too long to answer';
  if (/could not reach/.test(m)) return 'Liongard couldn’t be reached';
  if (code) return `Liongard answered with an error (${code})`;
  return 'It couldn’t be read from Liongard';
}

// Rows and values read one dataprint at a time, marked { _error } when that read failed: where they are, and which system.
const ROWS = {
  coverage: [['windows', r => r.systemId, r => r._error, r => `Windows settings from ${r.name || 'a computer'}`]],
  email: ['dns', 'tls'].map(k => [k, r => (r._sys || {}).systemId, r => r._error, r => `${r._lpName || (k === 'dns' ? 'A domain' : 'A certificate')}`]),
  network: [['fw', r => r.systemId, r => (r.d || {})._error, r => r.system || r.inspector]],
};
const VALUES = { ai: [['anthropic', 'Claude (Anthropic)'], ['openai', 'ChatGPT (OpenAI)'], ['duo', 'Duo enrolment']], cyber: [['alerts', 'Liongard alerts']], wallboard: [['alerts', 'Liongard alerts']], lookup: [['alerts', 'Liongard alerts']] };

// keep(id, raw, { cached, parts, maxAgeDays, now }) → raw with failed parts replaced by their last good copy.
//   cached(page) → that page's saved raw, or null.  parts: main.js PARTS.  A copy older than maxAgeDays is never used,
//   so data is never kept longer than Settings says.
function keep(id, raw, { cached, parts = {}, maxAgeDays = 30, now = Date.now() } = {}) {
  const prev = cached(id), partial = [];
  const young = at => at && now - Date.parse(at) < maxAgeDays * 864e5;
  // When a field was itself carried over last time, its date is the older one.
  const since = (key, sub) => { const p = prev && (prev.partial || []).find(x => x.key === key && (sub == null || x.sub === sub)); return (p && p.since) || (prev && prev.pulledOn) || null; };
  // A field whose earlier read never worked (since: null) isn't a good copy.
  const neverRead = (key, sub) => !!(prev && (prev.partial || []).some(x => x.key === key && (sub == null || x.sub === sub) && !x.since));
  const note = (key, part, why, at, sub) => partial.push({ key, ...(sub == null ? {} : { sub }), part, why: plainWhy(why), since: at || null });
  let out = { ...raw };

  // Parts that are pages of their own (Identity inside Overview): the newest good copy, from that page or this one.
  for (const [k, page] of Object.entries(parts[id] || {})) {
    if (!out[k]) continue;
    if (!out[k].error) { if (!out[k].pulledOn) out[k] = keep(page, out[k], { cached, parts, maxAgeDays, now }); continue; }   // (a part with a date was already checked)
    const own = cached(page), mine = prev && prev[k] && !prev[k].error ? { pulledOn: prev.pulledOn, ...prev[k] } : null;
    const good = [own, mine].filter(x => x && !x.error && young(x.pulledOn)).sort((a, b) => String(b.pulledOn).localeCompare(String(a.pulledOn)))[0];
    if (good) { note(k, LABEL[page] || page, out[k].error, good.pulledOn); out[k] = good; }
  }
  if (id === 'lifecycle' && out.mail && !out.mail.error) {   // Lifecycle reads email itself, not as a shared part
    const mail = keep('email', out.mail, { cached: p => (p === 'email' ? prev && prev.mail && { pulledOn: prev.pulledOn, ...prev.mail } : null), maxAgeDays, now });
    for (const x of mail.partial || []) partial.push({ ...x, key: `mail.${x.key}` });
    out.mail = { ...mail }; delete out.mail.partial;
  }
  // Reads a collector caught itself and reported in `failed`: whole fields, or one system's rows in a list.
  for (const f of out.failed || []) {
    if (f.keys) {
      const good = prev && young(since(f.keys[0])) && !neverRead(f.keys[0]) && f.keys.every(k => prev[k] != null);
      if (good) for (const k of f.keys) out[k] = prev[k];
      note(f.keys[0], f.part, f.why, good ? since(f.keys[0]) : null);
    } else {
      const old = prev && young(since(f.key, f.id)) && !neverRead(f.key, f.id) && Array.isArray(prev[f.key]) ? prev[f.key].filter(r => r && r[f.by] === f.id) : [];
      if (old.length) out[f.key] = [...(out[f.key] || []).filter(r => !r || r[f.by] !== f.id), ...old];
      note(f.key, f.part, f.why, old.length ? since(f.key, f.id) : null, f.id);
    }
  }
  delete out.failed;
  // Rows whose own dataprint couldn't be read.
  for (const [key, sys, bad, label] of ROWS[id] || []) if (Array.isArray(out[key])) out[key] = out[key].map(r => {
    const why = r && bad(r); if (!why) return r;
    const old = prev && Array.isArray(prev[key]) && prev[key].find(x => x && sys(x) === sys(r) && !bad(x)), at = since(key, sys(r));
    if (!old || !young(at)) return r;   // still { _error }: the page says it couldn't be read
    note(key, label(old), why, at, sys(r)); return old;
  });
  for (const [key, label] of VALUES[id] || []) {
    const v = out[key], why = v && !Array.isArray(v) && (v._error || v.error); if (!why) continue;
    const old = prev && prev[key], at = since(key);
    if (old && !old._error && !old.error && young(at)) { note(key, label, why, at); out[key] = old; }
  }
  for (const [systemId, v] of Object.entries((id === 'licences' && out.seatData) || {})) {
    if (!v || !v.error) continue;
    const old = prev && prev.seatData && prev.seatData[systemId], at = since('seatData', systemId);
    if (old && !old.error && young(at)) { note('seatData', `Seat count from ${v.name || v.inspector}`, v.error, at, systemId); out = { ...out, seatData: { ...out.seatData, [systemId]: old } }; }
  }
  if (partial.length) out.partial = partial; else delete out.partial;
  return out;
}

// Everything a page should own up to: its own kept parts, then those of the pages it's built from. One line each.
// Groups many failed reads of one kind, so 40 unread computers are one line, not 40.
function problems(id, raw, parts = {}, depth = 0, above = new Set()) {
  // A part the page above supplies itself is judged there: its copy is the one shown (Coverage inside Cyber inside Overview).
  const mineOf = parts[id] || {}, own = ((raw && raw.partial) || []).filter(p => !above.has(mineOf[p.key])), groups = new Map();
  for (const p of own) { const g = `${p.key}|${p.since}|${p.why}`; (groups.get(g) || groups.set(g, []).get(g)).push(p); }
  const mine = [...groups.values()].map(l => ({ part: l.length === 1 ? l[0].part : `${l[0].part} and ${l.length - 1} more`, why: l[0].why, since: l[0].since }));
  const nested = depth > 3 ? [] : Object.entries(mineOf).filter(([, page]) => !above.has(page)).flatMap(([k, page]) => (raw && raw[k] && !raw[k].error ? problems(page, raw[k], parts, depth + 1, new Set([...above, ...Object.values(mineOf)])) : []));
  const seen = new Set();
  return [...mine, ...nested].filter(p => { const k = `${p.part}|${p.since}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
// Lists cut short anywhere in what a page is built from.
const cutLists = (id, raw, parts = {}, depth = 0) => [...new Set([...((raw && raw.truncated) || []), ...(depth > 3 ? [] : Object.entries(parts[id] || {}).flatMap(([k, page]) => (raw && raw[k] ? cutLists(page, raw[k], parts, depth + 1) : [])))])];

// When a part on show is a kept copy (its last read failed), the date that copy is from; else null. A zero in a kept copy
// says what was true then, so the rules never show it as clear now. Also true when one part is hours older than the rest.
const LAG = 6 * 36e5;
function keptAt(raw, key) {
  if (!raw) return null;
  const p = (raw.partial || []).find(x => x.key === key && x.since); if (p) return p.since;
  const at = raw[key] && !Array.isArray(raw[key]) && raw[key].pulledOn; if (!at) return null;
  const ref = Math.max(...[raw.pulledOn, ...Object.values(raw).map(v => v && !Array.isArray(v) && typeof v === 'object' ? v.pulledOn : null)].map(x => Date.parse(x) || 0));
  return ref - Date.parse(at) > LAG ? at : null;
}

module.exports = { keptAt, keep, problems, cutLists, plainWhy, LABEL };
