// Monthly maintenance view: one section per area of a maintenance visit. Each check says
// what's wrong, who or what it affects and what to do, with a "Reviewed" tick and notes for the client per section,
// saved on this computer for this client and month. Monitoring gaps are listed apart from problems in every section.
const MT_STATE = { act: ['c-crit', 'Act now', 'var(--crit)'], review: ['c-warn', 'Review', 'var(--warn)'], ok: ['c-ok', 'Looks fine', 'var(--ok)'], unknown: ['c-blind', 'Couldn’t read', 'var(--blind)'] };
const MT_SEV = { bad: 'c-crit', warn: 'c-warn', ok: 'c-ok', none: 'c-none' };
const mtKey = (ctx, m) => `lg-maint:${(ctx && ctx.instance) || ''}|${(ctx && ctx.envId) || ''}|${m.month}`;
const mtLoad = (ctx, m) => { try { const v = JSON.parse(localStorage.getItem(mtKey(ctx, m)) || '{}'); return { done: v.done && typeof v.done === 'object' ? v.done : {}, notes: v.notes && typeof v.notes === 'object' ? v.notes : {} }; } catch { return { done: {}, notes: {} }; } };
const mtSave = (ctx, m, st) => { try { localStorage.setItem(mtKey(ctx, m), JSON.stringify(st)); } catch {} };
const mtMonth = ym => { const d = new Date(`${ym}-01T00:00:00Z`); return isNaN(d) ? ym : d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); };

window.VIEWS.maintenance = {
  title: 'Monthly maintenance',
  intro: 'Everything checked in a monthly maintenance visit for this client, on one page: identity, security exposure, device coverage, licences, renewals and Liongard monitoring. Each check says what is wrong, who or what it affects and what to do. Numbers come from the pages that own them, with the same data and rules; monitoring gaps are listed separately because they are not problems, only checks Liongard could not make.',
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
          <label class="mt-tick" title="Mark as reviewed this month"><input type="checkbox" data-done="${esc(id)}"${st.done[id] ? ' checked' : ''}><span class="sr-only">Reviewed</span></label>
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
      <p class="mt-month">Maintenance for <b>${esc(mtMonth(m.month))}</b></p>
      ${m.notCovered.length ? `<p class="sub print-only">Not covered by Liongard for this client, so not checked here: ${esc(m.notCovered.join(', '))}.<span class="msp no-print"> Hide a section or check with × if it doesn’t apply.</span></p>` : ''}
      <nav class="mt-jump no-print" aria-label="Areas of this visit">${m.sections.map(s => `<button type="button" data-jump="mt-${esc(s.key)}"><span class="mt-dot" style="background:${MT_STATE[s.state][2]}" aria-hidden="true"></span><b>${esc(s.t)}</b><span class="sub" data-prog2="${esc(s.key)}">${s.read ? `${s.checks.filter(c => st.done[`${s.key}:${c.key}`]).length} of ${s.checks.length}` : MT_STATE[s.state][1]}</span><span class="sr-only">${MT_STATE[s.state][1]}</span></button>`).join('')}</nav>
      <div class="mt-grid">${m.sections.map(section).join('')}</div>`;
  },
  after(m, ctx) {
    const st = mtLoad(ctx, m);
    const prog = key => { const s = m.sections.find(x => x.key === key); const el = document.querySelector(`[data-prog="${key}"]`); const n = s && `${s.checks.filter(c => st.done[`${key}:${c.key}`]).length} of ${s.checks.length}`; if (s && el) el.textContent = `${n} reviewed`; const j = document.querySelector(`[data-prog2="${key}"]`); if (s && j) j.textContent = n; };
    document.querySelectorAll('[data-jump]').forEach(b => b.addEventListener('click', () => { const sec = document.getElementById(b.dataset.jump), h = sec && sec.querySelector('h3'); if (!h) return; sec.scrollIntoView({ behavior: SMOOTH(), block: 'start' }); h.tabIndex = -1; h.focus({ preventScroll: true }); }));
    document.querySelectorAll('[data-done]').forEach(cb => {
      cb.addEventListener('click', e => e.stopPropagation());   // ticking doesn't open the row
      cb.addEventListener('change', () => { if (cb.checked) st.done[cb.dataset.done] = new Date().toISOString().slice(0, 10); else delete st.done[cb.dataset.done]; mtSave(ctx, m, st); prog(cb.dataset.done.split(':')[0]); });
    });
    document.querySelectorAll('.mt-tick').forEach(l => l.addEventListener('click', e => e.stopPropagation()));
    document.querySelectorAll('[data-note]').forEach(t => t.addEventListener('input', () => {
      const v = t.value.slice(0, 2000); if (v.trim()) st.notes[t.dataset.note] = v; else delete st.notes[t.dataset.note]; mtSave(ctx, m, st);
      const p = document.querySelector(`[data-note-print="${t.dataset.note}"]`); if (p) { p.textContent = v; p.hidden = !v.trim(); }
      t.closest('.mt-notes').classList.toggle('empty', !v.trim());
    }));
  },
  how: () => [
    'Built from Identity & access, Cyber security, Stack coverage, Licence reconciliation, Lifecycle & renewals and Inspector health: the same data and rules, so the numbers match those pages.',
    'Section state: Act now = a check found something urgent; Review = only items to review; Couldn’t read = its data failed; Looks fine = checked and clear.',
    'Reviewed ticks and notes are saved on this computer, per client and month. × hides a section or check for this client, on screen and in reports.',
    'Rules: src/main/panels/maintenance.js',
  ].join('\n'),
};
