// Pages (and the metrics, as 'stack') whose last refresh failed, kept so the page still says so after a restart.
// "<instance>|<client ID>|<page>" → { at, why }: IDs, page names and a plain reason, never a client's name. It's saved
// as one more cached page (sealed like them, and gone when they're cleared).
const FILE = 'cache-fails.json';
function createFails({ read, write }) {
  let map = null;
  const all = () => map || (map = new Map(Object.entries(read(FILE, {}) || {}).filter(([k, v]) => k.split('|').length === 3 && v && typeof v.at === 'string')));
  const save = () => { try { write(FILE, Object.fromEntries(map)); } catch { /* it's still true until the app closes */ } };
  return { get: k => all().get(k), set: (k, v) => { all().set(k, v); save(); }, delete: k => { if (all().delete(k)) save(); }, clear: () => { map = new Map(); }, [Symbol.iterator]: () => all()[Symbol.iterator]() };
}
module.exports = { createFails, FILE };
