// Monthly maintenance view: one section per area of a maintenance visit. Each check says
// what's wrong, who or what it affects and what to do, with a "Reviewed" tick and notes for the client per section,
// saved on this computer for this client and month. Monitoring gaps are listed apart from problems in every section.
const MT_STATE = { act: ['c-crit', 'Act now', 'var(--crit)'], review: ['c-warn', 'Review', 'var(--warn)'], ok: ['c-ok', 'Looks fine', 'var(--ok)'], unknown: ['c-blind', 'Couldn’t read', 'var(--blind)'] };
const MT_SEV = { bad: 'c-crit', warn: 'c-warn', ok: 'c-ok', none: 'c-none' };
// Ticks and notes live in the app's notes store (main.js), so they're encrypted, dated, and travel in Export and Import.
// Keys: "<month>|done|<section>:<check>" and "<month>|note|<section>". They come with the page as m.saved.
// Before 0.13.3 they were in this window's browser storage: mtLocal reads that, and mtMigrate moves it across.
const mtPre = ctx => `lg-maint:${(ctx && ctx.instance) || ''}|${(ctx && ctx.envId) || ''}|`;
const mtLocal = ctx => { const out = {}, pre = mtPre(ctx); try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!k || !k.startsWith(pre)) continue; const mo = k.slice(pre.length), v = JSON.parse(localStorage.getItem(k) || '{}') || {};
  for (const [what, o] of [['done', v.done], ['note', v.notes]]) if (o && typeof o === 'object') for (const [id, x] of Object.entries(o)) if (typeof x === 'string') out[`${mo}|${what}|${id}`] = { v: x }; } } catch {} return out; };
const mtLoad = (ctx, m) => { if (m._mt) return m._mt; const st = { done: {}, notes: {}, who: {} };
  for (const [k, x] of Object.entries({ ...mtLocal(ctx), ...(m.saved || {}) })) { const [mo, what, ...id] = k.split('|'); if (mo !== m.month || !x) continue; st[what === 'done' ? 'done' : 'notes'][id.join('|')] = String(x.v ?? ''); if (what === 'done' && x.by) st.who[id.join('|')] = x.by; }
  return (m._mt = st); };
const mtPut = async (ctx, key, v) => { try { await window.portal.notesSet('maintenance', key, v, ctx.envId); } catch (err) { $('statusLine').textContent = `Not saved: ${cleanErr(err)}`; throw err; } };
// Each old value is saved unless the store already has one, and the browser copy goes only once everything is across.
async function mtMigrate(ctx, m) {
  const old = mtLocal(ctx); if (!Object.keys(old).length || !window.portal.notesSet) return;
  try { const have = await window.portal.notesGet('maintenance'); for (const [k, x] of Object.entries(old)) if (!have[k]) await mtPut(ctx, k, x.v);
    const pre = mtPre(ctx); for (const k of Object.keys(localStorage)) if (k.startsWith(pre)) localStorage.removeItem(k); } catch { /* kept where it was, and tried again next time */ }
}
const mtMonth = ym => { const d = new Date(`${ym}-01T00:00:00Z`); return isNaN(d) ? ym : d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); };

window.VIEWS.maintenance = {
  title: 'Monthly maintenance',
  intro: 'Everything checked in a monthly maintenance visit for this client, on one page: identity, security exposure, device coverage, backup jobs, email and domains, firmware, licences, renewals and Liongard monitoring. Each check says what is wrong, who or what it affects and what to do. Numbers come from the pages that own them, with the same data and rules; monitoring gaps are listed separately because they are not problems, only checks Liongard could not make.',
  kpiItems: {
    'Need action': m => m.sections.flatMap(s => s.checks.filter(c => c.count && c.sev === 'bad').map(c => ({ t: `${s.t}: ${c.t} (${c.count})`, d: c.detail, page: c.page, sev: 'bad' }))),
    'To review': m => m.sections.flatMap(s => s.checks.filter(c => c.count && c.sev === 'warn').map(c => ({ t: `${s.t}: ${c.t} (${c.count})`, d: c.detail, page: c.page, sev: 'warn' }))),
    'Monitoring gaps': m => [...m.sections.flatMap(s => s.gaps.map(g => ({ t: `${s.t}: ${g.t}`, d: g.d }))), ...m.notCovered.map(t => ({ t: `${t}: not covered`, d: 'No tool of this kind is connected for this client.' }))],
  },
  render(m, ctx) {
    const st = mtLoad(ctx, m);
    const bar = (v, label) => v == null ? '' : `<div class="cbar"><span>${label}</span><div class="track"><div style="width:${v}%;background:${v >= 95 ? 'var(--ok)' : v >= 75 ? 'var(--warn)' : 'var(--crit)'}"></div></div><span class="mono">${v}%</span></div>`;
    const row = (s, c) => { const id = `${s.key}:${c.key}`;
      return `<details class="mt-check" data-hide-id="chk:${esc(id)}" data-hide-label="${esc(c.t)}">
        <summary>
          <label class="mt-tick" title="${st.done[id] ? `Reviewed${st.who[id] ? ` by ${esc(st.who[id])}` : ''}${st.done[id] ? ` on ${esc(fmtDate(st.done[id], true))}` : ''}` : 'Mark as reviewed this month'}"><input type="checkbox" data-done="${esc(id)}"${st.done[id] ? ' checked' : ''}><span class="sr-only">Reviewed</span></label>
          <span class="chip ${MT_SEV[c.sev] || 'c-none'} mt-n">${c.count === null ? '—' : c.count}</span>
          <span class="mt-t"><b>${esc(c.t)}</b><span class="mt-d">${esc(c.detail)}</span>${c.todo ? `<span class="mt-do">To do: ${esc(c.todo)}</span>` : ''}</span>
        </summary>
        ${c.items.length ? `<ul class="plain mt-items">${c.items.slice(0, 60).map(i => `<li><span><b>${esc(i.t)}</b>${i.d ? ` <span class="sub" style="margin:0">${esc(i.d)}</span>` : ''}</span></li>`).join('')}${c.items.length > 60 ? `<li><span class="sub">and ${c.items.length - 60} more on ${c.page ? pageA(c.page, '', 'the page →') : 'the page'}</span></li>` : ''}</ul>` : ''}
      </details>`; };
    const clear = c => c.count === 0;   // checked and fine: folded, so the page shows the work. A full PDF opens them
    const section = s => { const [chip, label, col] = MT_STATE[s.state];
      const done = s.checks.filter(c => st.done[`${s.key}:${c.key}`]).length;
      return `<section class="card mt-sec" id="mt-${esc(s.key)}" data-hide-id="sec:${esc(s.key)}" data-hide-label="${esc(s.t)}" style="--ov:${col}">
        <div class="ov-h"><h3>${esc(s.t)}</h3><span class="chip ${chip}">${label}</span></div>
        ${s.read ? `<p class="sub mt-prog no-print" data-prog="${esc(s.key)}">${done} of ${s.checks.length} reviewed</p>` : `<p class="sub">${esc(s.note || '')}</p>`}
        ${s.stat ? `<p class="mt-stat"><b>${esc(s.stat.v)}</b> ${esc(s.stat.k)}: ${esc(s.stat.s)}</p>` : ''}
        ${(s.stats || []).length ? `<div class="kpis mt-kpis">${kpiStrip(s.stats)}</div>` : ''}
        ${s.bars && s.bars.length ? `<div class="mt-bars">${s.bars.map(b => `<div class="catrow"><b>${esc(b.label)}</b> <span class="sub" style="margin:0">${esc(b.tools.length <= 3 ? b.tools.join(', ') : `${b.tools.length} tools`)}</span>${bar(b.ws, 'Workstations')}${bar(b.srv, 'Servers')}</div>`).join('')}</div>` : ''}
        ${s.checks.filter(c => !clear(c)).map(c => row(s, c)).join('')}
        ${s.checks.some(clear) ? `<details class="mt-clear"><summary>${s.checks.filter(clear).length} check${s.checks.filter(clear).length === 1 ? '' : 's'} clear</summary>${s.checks.filter(clear).map(c => row(s, c)).join('')}</details>` : ''}
        ${s.gaps.length ? `<div class="mt-gaps"><h4>Monitoring gaps <span class="sub" style="margin:0">(not problems: checks Liongard couldn’t make)</span></h4><ul class="plain">${s.gaps.map(g => `<li><span><b>${esc(g.t)}</b>${g.d ? `. ${esc(g.d)}` : ''}</span></li>`).join('')}</ul></div>` : ''}
        <details class="mt-notes${st.notes[s.key] ? '' : ' empty'}"${st.notes[s.key] ? ' open' : ''}><summary>${st.notes[s.key] ? 'Notes for the client' : 'Add a note for the client'}</summary><label class="sr-only" for="mtn-${esc(s.key)}">Notes for the client: ${esc(s.t)}</label>
          <textarea id="mtn-${esc(s.key)}" class="no-print" data-note="${esc(s.key)}" rows="2" maxlength="2000" placeholder="Anything to add for this month (shown in the report)">${esc(st.notes[s.key] || '')}</textarea>
          <p class="mt-note-print" data-note-print="${esc(s.key)}"${st.notes[s.key] ? '' : ' hidden'}>${esc(st.notes[s.key] || '')}</p></details>
        <div class="ov-go no-print">${pageA(s.page, '', `${esc(s.t)} details →`)}</div>
      </section>`; };
    return `
      ${statusBand(m, { hub: true, fixes: m.sections.flatMap(s => s.checks.filter(c => c.count && c.sev === 'bad').map(c => ({ t: `${c.t} (${c.count})`, why: `${s.t}${c.todo ? `: ${c.todo}` : ''}`, anchor: `mt-${s.key}`, sev: 'bad' }))).slice(0, 4), noFixes: 'Nothing urgent this month.' })}
      <p class="mt-month">Maintenance for <b>${esc(mtMonth(m.month))}</b>${m.dataMonth && m.dataMonth < m.month ? ` <span class="chip c-warn">Data from ${esc(mtMonth(m.dataMonth))}</span> <span class="sub no-print msp">Refresh all before you sign this month off.</span>` : ''}</p>
      ${(n => n ? `<p class="no-print msp"><button type="button" class="btn ghost sm" id="mtClear">Mark ${n} clear check${n === 1 ? '' : 's'} reviewed</button> <span class="sub" style="margin:0">Then only the checks with something in them are left.</span></p>` : '')(m.sections.reduce((n, s) => n + s.checks.filter(c => clear(c) && !st.done[`${s.key}:${c.key}`]).length, 0))}
      ${m.notCovered.length ? `<p class="sub print-only">Not covered by Liongard for this client, so not checked here: ${esc(m.notCovered.join(', '))}.<span class="msp no-print"> Hide a section or check with × if it doesn’t apply.</span></p>` : ''}
      <nav class="mt-jump no-print" aria-label="Areas of this visit">${m.sections.map(s => `<button type="button" data-jump="mt-${esc(s.key)}"><span class="mt-dot" style="background:${MT_STATE[s.state][2]}" aria-hidden="true"></span><b>${esc(s.t)}</b><span class="sub" data-prog2="${esc(s.key)}">${s.read ? `${s.checks.filter(c => st.done[`${s.key}:${c.key}`]).length} of ${s.checks.length}` : MT_STATE[s.state][1]}</span><span class="sr-only">${MT_STATE[s.state][1]}</span></button>`).join('')}</nav>
      <div class="mt-grid">${m.sections.map(section).join('')}</div>`;
  },
  after(m, ctx) {
    const st = mtLoad(ctx, m);
    mtMigrate(ctx, m);
    const prog = key => { const s = m.sections.find(x => x.key === key); const el = document.querySelector(`[data-prog="${key}"]`); const n = s && `${s.checks.filter(c => st.done[`${key}:${c.key}`]).length} of ${s.checks.length}`; if (s && el) el.textContent = `${n} reviewed`; const j = document.querySelector(`[data-prog2="${key}"]`); if (s && j) j.textContent = n; };
    document.querySelectorAll('[data-jump]').forEach(b => b.addEventListener('click', () => { const sec = document.getElementById(b.dataset.jump), h = sec && sec.querySelector('h3'); if (!h) return; sec.scrollIntoView({ behavior: SMOOTH(), block: 'start' }); h.tabIndex = -1; h.focus({ preventScroll: true }); }));
    document.querySelectorAll('[data-done]').forEach(cb => {
      cb.addEventListener('click', e => e.stopPropagation());   // ticking doesn't open the row
      cb.addEventListener('change', async () => {
        const id = cb.dataset.done, day = cb.checked ? new Date().toISOString().slice(0, 10) : null, was = st.done[id];
        if (day) st.done[id] = day; else delete st.done[id]; prog(id.split(':')[0]);
        try { await mtPut(ctx, `${m.month}|done|${id}`, day); } catch { cb.checked = !!was; if (was) st.done[id] = was; else delete st.done[id]; prog(id.split(':')[0]); }   // never shows a tick that wasn't saved
      });
    });
    const all = $('mtClear'); if (all) all.addEventListener('click', async () => {
      all.disabled = true; const day = new Date().toISOString().slice(0, 10);
      for (const s of m.sections) { for (const c of s.checks) { const id = `${s.key}:${c.key}`; if (c.count !== 0 || st.done[id]) continue;
        try { await mtPut(ctx, `${m.month}|done|${id}`, day); } catch { all.disabled = false; prog(s.key); return; }   // says what went wrong; press again to finish
        st.done[id] = day; const cb = [...document.querySelectorAll('[data-done]')].find(x => x.dataset.done === id); if (cb) cb.checked = true; } prog(s.key); }
      all.closest('p').remove();
    });
    document.querySelectorAll('.mt-tick').forEach(l => l.addEventListener('click', e => e.stopPropagation()));
    // A note is saved half a second after you stop typing, and when you leave the box or the page.
    const waiting = new Map(), flush = id => { const w = waiting.get(id); if (!w) return; clearTimeout(w); waiting.delete(id); mtPut(ctx, `${m.month}|note|${id}`, st.notes[id] || null).catch(() => {}); };
    window.addEventListener('pagehide', () => [...waiting.keys()].forEach(flush));
    document.querySelectorAll('[data-note]').forEach(t => t.addEventListener('blur', () => flush(t.dataset.note)));
    document.querySelectorAll('[data-note]').forEach(t => t.addEventListener('input', () => {
      const v = t.value.slice(0, 2000); if (v.trim()) st.notes[t.dataset.note] = v; else delete st.notes[t.dataset.note];
      clearTimeout(waiting.get(t.dataset.note)); waiting.set(t.dataset.note, setTimeout(() => flush(t.dataset.note), 500));
      const p = document.querySelector(`[data-note-print="${t.dataset.note}"]`); if (p) { p.textContent = v; p.hidden = !v.trim(); }
      t.closest('.mt-notes').classList.toggle('empty', !v.trim());
    }));
  },
  how: () => [
    'Built from Identity & access, Cyber security, Stack coverage, Email & domains, Network & firmware, Licence reconciliation, Lifecycle & renewals and Inspector health: the same data and rules, so the numbers match those pages.',
    'Section state: Act now = a check found something urgent; Review = only items to review; Couldn’t read = its data failed; Looks fine = checked and clear.',
    'Reviewed ticks and notes are saved on this computer, per client and month, and go with Settings › Export. × hides a section or check for this client, on screen and in reports.',
    'Rules: src/main/panels/maintenance.js and src/main/maintenance-more.js',
  ].join('\n'),
};
