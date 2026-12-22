// The saved stores, read once per change. Building 200 clients' boards reads the same few stores thousands of times, and
// each read used to decrypt and parse the whole file. Also what changed for one client only, so saving a status
// recalculates that client and leaves the others' results alone.
function createMarks({ stamp, read }) {   // stamp(file) → changes whenever the file does; read(file) → its value
  const seen = new Map();
  function load(f) {
    const s = stamp(f), hit = seen.get(f); if (hit && hit.s === s) return hit;
    const x = { s, v: read(f), keys: new Map() }; seen.set(f, x); return x;
  }
  return {
    // To read only: everyone gets the same object, so anything that edits a store uses readStore instead.
    peek: f => load(f).v || {},
    // One client's part of a store, as text to compare.
    of: (f, key) => { const x = load(f); if (!x.keys.has(key)) x.keys.set(key, JSON.stringify((x.v || {})[key]) || ''); return x.keys.get(key); },
  };
}
module.exports = { createMarks };
