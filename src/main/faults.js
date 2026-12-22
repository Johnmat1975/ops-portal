// Fault log: the last 200 things that went wrong on this computer, for support. It is never sent anywhere: the user
// copies or exports it. It can't hold client, person or device names, IDs or keys, because it only ever keeps:
//   - for a failed call: the method, the path with its numbers removed, the area in words, the status and the tries;
//   - for an error in the app: its type, where in the app's own code it happened, and its message only when that is one
//     of the JavaScript engine's own fixed sentences. Any other message is withheld, since it could quote client data.
const fs = require('node:fs');
const MAX = 200;
const ENGINE = [/^Cannot (?:read|set) propert(?:y|ies) of (?:undefined|null)/, /^(?:Assignment to constant variable|Maximum call stack size exceeded|Invalid time value|Invalid array length|Invalid string length|Illegal invocation|Out of memory|Script error)\.?/i, /^Unexpected (?:token|end of (?:JSON )?input)/, /^Failed to fetch/, /^ResizeObserver loop/];
const NAME = /^[A-Z][A-Za-z]{2,30}$/, CODE = /^E[A-Z0-9_]{2,24}$/;
const KINDS = ['refused', 'forbidden', 'timeouts', 'failed', 'page', 'crash', 'error'];
const WORD = v => (typeof v === 'string' && /^[a-z][a-zA-Z:-]{0,40}$/.test(v) ? v : undefined);

// "TypeError at views/identity.js:42" from a stack: file names inside the app and line numbers only.
function framesOf(stack) {
  const out = [];
  for (const m of String(stack || '').matchAll(/(?:src\/|\\src\\|renderer\/|main\/)([\w/\\.-]+\.js):(\d+)(?::\d+)?/g)) { const f = `${m[1].replace(/\\/g, '/').replace(/^.*(?:renderer|main)\//, '')}:${m[2]}`; if (out[out.length - 1] !== f) out.push(f); if (out.length >= 5) break; }
  return out;
}
function errorOf(err) {
  const e = err || {}, msg = String(e.message || (typeof err === 'string' ? err : '')).replace(/^(?:Uncaught )?(?:\(in promise\) )?(?:[A-Z][A-Za-z]*Error: )?/, '');
  const hit = ENGINE.map(re => re.exec(msg)).find(Boolean);
  return { type: NAME.test(e.name || '') ? e.name : 'Error', message: hit ? hit[0] : 'Message withheld (it may name a client)', ...(CODE.test(e.code || '') ? { code: e.code } : {}), src: framesOf(e.stack) };
}

function createFaults({ file, now = () => new Date() }) {
  let list = null, timer = null;
  const load = () => { if (!list) { try { const x = JSON.parse(fs.readFileSync(file, 'utf8')); list = Array.isArray(x) ? x.slice(-MAX) : []; } catch { list = []; } } return list; };
  const flush = () => { clearTimeout(timer); timer = null; if (!list) return; try { fs.writeFileSync(`${file}.tmp`, JSON.stringify(list), { mode: 0o600 }); fs.renameSync(`${file}.tmp`, file); } catch { /* a full disk must not stop the app */ } };
  const later = () => { if (!timer) { timer = setTimeout(flush, 1000); if (timer.unref) timer.unref(); } };
  function add(e) {
    const l = load(), last = l[l.length - 1], at = now().toISOString();
    // The same fault again within a minute is counted, not repeated, so one bad loop can't push out everything else.
    const same = x => x && ['kind', 'where', 'path', 'status', 'type', 'message', 'reason'].every(k => x[k] === e[k]) && String(x.src) === String(e.src);
    if (same(last) && Date.parse(at) - Date.parse(last.at) < 60000) { last.n = (last.n || 1) + 1; last.at = at; } else { l.push({ at, ...e }); if (l.length > MAX) l.splice(0, l.length - MAX); }
    later();
  }
  const kindOf = k => (KINDS.includes(k) ? k : 'failed');
  return {
    MAX, flush,
    // A Liongard call that failed for good (api.js onFault: already without IDs).
    call: f => add({ kind: kindOf(f.kind), path: `${f.method === 'POST' ? 'POST' : 'GET'} ${String(f.path).replace(/\/\d+/g, '/{id}').slice(0, 80)}`, area: f.area, ...(f.status ? { status: +f.status } : {}), tries: +f.tries || 1 }),
    // An error in the app. where: a page or channel name from the app's own list.
    error: (kind, where, err) => add({ kind: kindOf(kind), where: WORD(where), ...errorOf(err) }),
    crash: (what, d) => add({ kind: 'crash', where: WORD(what), reason: WORD(d && d.reason), ...(Number.isFinite(d && d.exitCode) ? { exitCode: d.exitCode } : {}) }),
    list: () => load().map(x => ({ ...x })),
    clear: () => { list = []; flush(); },
  };
}
// One fault as a line of text.
const line = f => `${f.at.slice(0, 19).replace('T', ' ')} ${f.path ? `${f.path}: ${f.status || (f.kind === 'timeouts' ? 'timed out' : 'no answer')}, ${f.tries} tr${f.tries === 1 ? 'y' : 'ies'}` : f.kind === 'crash' ? `${f.where || 'window'} stopped: ${f.reason || 'unknown'}` : `${f.where ? `${f.where}: ` : ''}${f.type}: ${f.message}${f.code ? ` (${f.code})` : ''}${(f.src || []).length ? ` at ${f.src.join(' < ')}` : ''}`}${f.n > 1 ? ` ×${f.n}` : ''}`;
module.exports = { createFaults, line, errorOf, framesOf, MAX };
