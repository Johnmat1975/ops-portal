// Fetch all clients: who's next. Never pulled first, then the oldest data; clients pulled recently are left alone, and a
// run that was stopped or cut off carries on where it was. Pure functions, IDs and times only.
const HOUR = 36e5, DAY = 864e5, FRESH_CHOICES = [6, 12, 24, 48, 72];
const AT = /^([01]\d|2[0-3]):[0-5]\d$/;

// The Settings choices, checked. at: local time, "HH:MM".
function clean(f) {
  f = f && typeof f === 'object' ? f : {};
  return { freshHours: FRESH_CHOICES.includes(+f.freshHours) ? +f.freshHours : 12, nightly: !!f.nightly, at: AT.test(f.at || '') ? f.at : '02:00' };
}
// An interrupted "fetch everything" run from the last day: the clients it had already done.
const resumable = (run, now) => (run && run.everything && !run.finished && now - Date.parse(run.startedAt) < DAY && Array.isArray(run.done) ? run : null);

// dataAt(id) → when that client's pages were last pulled (ms), 0 for never.  tried: { id: { at, ok } } from earlier runs.
function plan(envs, { everything = false, freshHours = 12, dataAt, tried = {}, run = null, now = Date.now() }) {
  const carry = everything ? resumable(run, now) : null, done = new Set(carry ? carry.done.map(Number) : []);
  // Only a complete refresh is fresh: a client whose last one was missing something stays due. It goes to the back for a
  // day, so a few broken ones can't stop every run.
  const whole = id => !tried[id] || tried[id].ok;
  const failed = id => { const t = tried[id]; return !!(t && !t.ok && now - Date.parse(t.at) < DAY); };
  const rows = envs.map((env, i) => ({ env, i, at: dataAt(env.ID) || 0 })), fresh = r => !everything && r.at && whole(r.env.ID) && now - r.at < freshHours * HOUR;
  const todo = rows.filter(r => !fresh(r) && !done.has(+r.env.ID)).sort((a, b) => failed(a.env.ID) - failed(b.env.ID) || a.at - b.at || a.i - b.i).map(r => r.env);
  return { todo, fresh: rows.filter(fresh).length, resumed: carry ? rows.filter(r => done.has(+r.env.ID)).length : 0, carry };
}

// Is it time for the nightly run? Within the hour after its time, once a night. Later than that (the app was closed, or
// the computer asleep) it waits for the next night rather than starting in the middle of the working day.
function nightlyDue(f, lastDay, now = new Date()) {
  const c = clean(f); if (!c.nightly) return null;
  const [h, m] = c.at.split(':').map(Number), start = new Date(now); start.setHours(h, m, 0, 0);
  if (now < start) start.setDate(start.getDate() - 1);   // 00:10 can still belong to a 23:50 run
  const day = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
  return now - start < HOUR && lastDay !== day ? day : null;
}
module.exports = { clean, plan, resumable, nightlyDue, FRESH_CHOICES };
