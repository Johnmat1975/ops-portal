// The MSP's saved work (statuses, marks, notes) survives a step back to an older version and forward again.
// Versions before encryption can't read a sealed store: they rename it <name>.corrupt-<time> and start an empty one.
// So at start-up, sealed files set aside like that are opened, merged back item by item (the newer wins) and archived in
// saved-work/, a folder older versions never touch. The same folder keeps a dated, encrypted copy of everything saved,
// one for each of the last 7 days it changed, used when a store has gone missing. Nothing here is ever written in plain
// text: with no secure storage there are no copies.
const fs = require('node:fs');
const crypto = require('node:crypto');
const DIR = 'saved-work', KEEP = 7, KEEP_ARCHIVES = 20;
const COPY = /^(\d{4}-\d{2}-\d{2})\.lgbak$/, ASIDE = /^(.+\.json)\.corrupt-([\w-]+)$/;

// host: { vault, file(name) → path, write(name, bytes), stores: [sealed store names], extras: [plain documents kept in the
// copies too], parse(name) → value (throws), merge(name, value) → { out, added, replaced } | null, save(name, value), now() }
function createSavedWork({ vault, file, write, stores, extras = [], parse, merge, save, now = () => new Date() }) {
  const ls = d => { try { return fs.readdirSync(file(d)); } catch { return []; } };
  const put = (name, value) => { fs.mkdirSync(file(DIR), { recursive: true, mode: 0o700 }); write(`${DIR}/${name}`, vault.encode(`${DIR}/${name}`, JSON.stringify(value))); };
  const get = name => { try { return JSON.parse(vault.decode(`${DIR}/${name}`, fs.readFileSync(file(`${DIR}/${name}`)))); } catch { return null; } };
  const copies = () => ls(DIR).filter(n => COPY.test(n)).sort();
  const latest = () => { for (const n of copies().reverse()) { const x = get(n); if (x && x.stores) return x; } return null; };
  const items = all => Object.values(all || {}).reduce((n, v) => n + (v && typeof v === 'object' ? Object.values(v).reduce((m, x) => m + (x && typeof x === 'object' ? Object.keys(x).length || 1 : 1), 0) : 1), 0);

  // Stores that are gone (with their .bak) come back from the newest copy that opens. → names restored
  function restore() {
    const gone = [...stores, ...extras].filter(f => !fs.existsSync(file(f)) && !fs.existsSync(file(`${f}.bak`)) && !ls('.').some(n => n.startsWith(`${f}.corrupt-`)));
    if (!gone.length || !vault.on()) return [];
    const last = latest(); if (!last) return [];
    return gone.filter(f => { const v = last.stores[f]; if (!v || typeof v !== 'object' || !Object.keys(v).length) return false; save(f, v); return true; });
  }
  // Sealed stores an older version set aside. One that doesn't open is really damaged, or its key isn't available: left alone.
  function recover() {
    const done = [];
    for (const n of ls('.').sort()) {
      const m = ASIDE.exec(n); if (!m || !stores.includes(m[1]) || vault.plain(n)) continue;
      let value; try { value = JSON.parse(vault.decode(m[1], fs.readFileSync(file(n)))); } catch { continue; }
      const r = merge(m[1], value); if (!r) continue;
      if (r.added || r.replaced) save(m[1], r.out);
      put(`recovered-${m[2]}-${m[1].replace(/\.json$/, '')}.lgbak`, value); fs.unlinkSync(file(n));   // archived first, then removed
      done.push({ store: m[1], items: r.added + r.replaced });
    }
    for (const n of ls(DIR).filter(x => /^recovered-/.test(x)).sort().slice(0, -KEEP_ARCHIVES)) fs.unlinkSync(file(`${DIR}/${n}`));
    return done;
  }
  // One copy a day, when something changed. Later the same day it's brought up to date, unless there's now less in it: then
  // the fuller copy stays, and what's left is copied tomorrow. A store that can't be read keeps its last copy.
  function copy() {
    if (!vault.on()) return false;
    const last = latest(), out = {};
    for (const f of [...stores, ...extras]) { try { out[f] = parse(f); } catch (err) { if (last && last.stores[f] && err.code !== 'ENOENT') out[f] = last.stores[f]; } }
    const sum = crypto.createHash('sha256').update(JSON.stringify(out)).digest('hex'), day = now().toISOString().slice(0, 10), name = `${day}.lgbak`;
    if (!Object.keys(out).length || (last && last.sum === sum)) return false;
    const today = get(name), size = stores.reduce((n, f) => n + items(out[f]), 0);
    if (today && today.items > size) return false;
    put(name, { v: 1, at: now().toISOString(), sum, items: size, stores: out });
    for (const n of copies().slice(0, -KEEP)) fs.unlinkSync(file(`${DIR}/${n}`));
    return true;
  }
  return { restore, recover, copy, copies, DIR };
}
module.exports = { createSavedWork };
