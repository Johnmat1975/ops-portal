// Is there a newer version? Once a day at most, asks GitHub's public releases list for this app and takes
// the highest version number, pre-releases included (pilot versions are published that way, and "latest" skips them).
// The request
// carries nothing about the MSP, its clients or this computer: a fixed address and a generic User-Agent. Any problem is
// silent (offline, blocked, rate-limited). Off in Settings. This is the only host here; the pages can't reach the network.
const API = 'https://api.github.com/repos/Johnmat1975/ops-portal/releases?per_page=10';
const PAGE = 'https://github.com/Johnmat1975/ops-portal/releases/tag/v';
const DAY = 864e5, VERSION = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
const parse = v => { const m = VERSION.exec(String(v || '').trim()); return m ? m.slice(1).map(Number) : null; };
function newer(a, b) { const x = parse(a), y = parse(b); if (!x || !y) return false; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; }

// state: { at, latest } as saved. read() / write(state) keep it between starts; on() is the Settings switch.
function createUpdateCheck({ read, write, on, version, now = () => Date.now(), fetchFn = (...a) => fetch(...a) }) {
  let busy = null;
  const view = () => { const s = read() || {}; return { on: on(), checkedAt: s.at || null, available: on() && newer(s.latest, version()) ? s.latest : null }; };
  async function run() {
    const s = read() || {}, last = Date.parse(s.at);
    if (!on() || (last && now() - last < DAY && last <= now())) return view();
    write({ ...s, at: new Date(now()).toISOString() });   // counted even if it fails, so a blocked network isn't asked over and over
    try {
      const res = await fetchFn(API, { headers: { 'User-Agent': 'ops-portal-update-check', Accept: 'application/vnd.github+json' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
      const list = res.ok ? await res.json() : [];
      const best = (Array.isArray(list) ? list : []).filter(x => x && !x.draft && parse(x.tag_name)).map(x => parse(x.tag_name).join('.')).reduce((a, b) => (!a || newer(b, a) ? b : a), '');
      if (best) write({ at: new Date(now()).toISOString(), latest: best });
    } catch { /* silent: this is a courtesy, not a feature anyone should wait for */ }
    return view();
  }
  return { view, check: () => (busy = busy || run().finally(() => { busy = null; })), url: () => { const v = view().available; return v ? PAGE + v : null; } };
}
module.exports = { createUpdateCheck, newer, API, PAGE };
