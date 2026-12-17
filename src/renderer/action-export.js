// "Export for SharePoint": the Action plan as one file for a SharePoint list, for this client or every client with data
// on this computer (main/action-export.js builds it). Nothing is sent anywhere: it saves a file where you choose.
'use strict';
(function (root) {
  const e = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // o: { client (name, or null when none is picked), all: start on every client, say(text) }
  function open(o = {}) {
    const doc = root.document, back = doc.activeElement; doc.getElementById('spDlg')?.remove();
    const d = doc.createElement('dialog'); d.id = 'spDlg'; d.className = 'sp-dlg no-print'; d.setAttribute('aria-labelledby', 'spT');
    d.innerHTML = `<h2 id="spT">Export actions for SharePoint</h2><p>Saves one file with a row for each action. It’s saved on your computer; nothing is sent to SharePoint.</p>
      <fieldset><legend>Which clients?</legend>${o.client ? `<label><input type="radio" name="spScope" value="one"${o.all ? '' : ' checked'}> ${e(o.client)} only</label>` : ''}<label><input type="radio" name="spScope" value="all"${o.all || !o.client ? ' checked' : ''}> Every client with data on this computer</label></fieldset>
      <fieldset><legend>What to include</legend><label><input type="checkbox" id="spDone"> Completed actions too</label><label><input type="checkbox" id="spNames"> Names of the client’s people and devices</label><p class="sub">Leave names out if people outside your team can open the list. Titles that contain a name are then replaced with a plain one. Domain names stay.</p></fieldset>
      <details><summary>How to add it to SharePoint</summary><ol><li>In your SharePoint site, choose <b>New</b>, <b>List</b>, then <b>From CSV</b>, and pick the file.</li><li>Set <b>Why it matters</b>, <b>Affected</b> and <b>How to fix</b> to “Multiple lines of text”, and <b>Due date</b> to “Date and time”.</li><li>Next time, use <b>Reference</b> to match items already in your list. Importing again makes a new list.</li></ol></details>
      <p class="sp-msg" id="spMsg" role="status"></p><div class="sp-b"><button type="button" class="btn ghost" id="spNo">Close</button><button type="button" class="btn" id="spGo">Save the file</button></div>`;
    doc.body.append(d); const q = s => d.querySelector(s), say = t => { q('#spMsg').textContent = t; };
    d.addEventListener('close', () => { d.remove(); if (back && back.isConnected) back.focus(); }); q('#spNo').addEventListener('click', () => d.close());
    q('#spGo').addEventListener('click', async () => {
      q('#spGo').disabled = true; say('Getting the actions ready…');
      try {
        const r = await root.portal.exportActions({ all: q('[name=spScope]:checked').value === 'all', done: q('#spDone').checked, names: q('#spNames').checked }), n = (x, w) => `${x} ${w}${x === 1 ? '' : 's'}`;
        if (!r.rows) say('There are no actions to export with these choices.'); else if (!r.path) say('Not saved.');
        else { say(`Saved ${n(r.rows, 'action')} for ${n(r.clients, 'client')}. ${r.skipped ? `${n(r.skipped, 'client')} left out: some of their pages aren’t on this computer yet. ` : ''}Next: in SharePoint, New, List, From CSV.`); if (o.say) o.say('Actions saved for SharePoint'); }
      } catch (err) { say(`Not saved: ${String((err && err.message) || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`); }
      q('#spGo').disabled = false;
    });
    d.showModal();
  }
  root.ActionExport = { open };
})(window);
