// About the Ops Portal: one About page for the whole app, modelled on the Compliance
// reports About (reports/about.js): what the app is, who it's for, how it works, every page it has, the built-in
// Compliance reports, the frameworks covered, the evidence rules and what happens to your data. Version, "Copy details
// for support", release notes and licences sit in a footer.
// Opens from Settings › About, the macOS app menu and Help › About on Windows. Works with no key saved.
'use strict';
const tipsOff = () => { try { return localStorage.getItem('lg-tips') === 'off'; } catch { return false; } };   // Settings › Tips and guides (help.js on())

(function () {
  // Frameworks by where they apply (same grouping as reports/about.js). A pack not listed goes under International.
  const REGIONS = [
    ['United Kingdom', ['ce', 'ce-plus']],
    ['European Union and UK', ['nis2', 'dora', 'gdpr32']],
    ['United States', ['hipaa', 'cmmc-l1', 'csf', 'soc2']],
    ['Australia and South Africa', ['e8', 'popia']],
  ];
  const SHORT = {
    ce: 'Cyber Essentials', 'ce-plus': 'Cyber Essentials Plus', nis2: 'NIS2 Art. 21', dora: 'DORA', gdpr32: 'GDPR / UK GDPR Art. 32',
    hipaa: 'HIPAA Security Rule', 'cmmc-l1': 'CMMC Level 1', csf: 'NIST CSF 2.0', soc2: 'SOC 2 readiness', e8: 'Essential Eight',
    popia: 'POPIA', iso: 'ISO/IEC 27001:2022', pci: 'PCI DSS v4.0.1', 'cis-ig1': 'CIS Controls v8.1 IG1', ins: 'Cyber insurance readiness',
  };
  const ICON = n => (window.Shell && Shell.svg) ? Shell.svg(n) : '';
  const e = s => esc(String(s == null ? '' : s));

  const tile = (ic, title, text) => `<div class="ab-tile"><span class="ab-ic" aria-hidden="true">${ICON(ic)}</span><h3>${e(title)}</h3><p>${e(text)}</p></div>`;
  const section = (id, title, sub, body) => `<section class="card ab-sec" aria-labelledby="${id}"><h2 id="${id}">${e(title)}</h2>${sub ? `<p class="ab-sub">${e(sub)}</p>` : ''}${body}</section>`;

  // Every page, from the same list the side menu and Home use, so a new page shows here too.
  function pages() {
    const groups = (window.Shell && Shell.NAV_GROUPS) || [];
    const cc = ((window.Shell && Shell.CC_NAV) || []).map(x => (typeof x === 'string' ? { t: x } : x));
    const col = (name, items) => `<div class="ab-pg"><h3>${e(name)}</h3><ul>${items.map(x => `<li><b>${e(x.t)}</b>${x.s ? `<span>${e(x.s)}</span>` : ''}</li>`).join('')}</ul></div>`;
    return `<div class="ab-pages">${groups.map(g => col(g.g, g.items)).join('')}${cc.length ? col('All clients', cc) : ''}</div>`;
  }

  function frameworks(packs) {
    if (!packs || !packs.length) return '<p class="sub">The framework list loads with Compliance reports.</p>';
    const byId = new Map(packs.map(p => [p.id, p])), used = new Set();
    const groups = REGIONS.map(([name, ids]) => { const here = ids.filter(id => byId.has(id)); here.forEach(id => used.add(id)); return [name, here]; });
    groups.push(['International', packs.map(p => p.id).filter(id => !used.has(id))]);
    return `<div class="ab-fw">${groups.filter(([, ids]) => ids.length).map(([name, ids]) =>
      `<div><h3>${e(name)}</h3><ul>${ids.map(id => `<li title="${e(byId.get(id).name)}">${e(SHORT[id] || byId.get(id).name)}</li>`).join('')}</ul></div>`).join('')}</div>`;
  }

  function render(v, s) {
    const days = (s && s.cacheDays) || null;
    $('aboutBody').innerHTML = `
      <section class="ab-hero">
        <img src="app-icon.png" alt="" width="88" height="88">
        <div>
          <p class="ab-eyebrow">About the app</p>
          <h1 id="aboutTitle" tabindex="-1">${e(v.product || 'Liongard Ops Portal')}</h1>
          <p class="ab-tag">Run every client from the Liongard data you already collect: what to fix today, what changed, and client-ready reports, without building them by hand.</p>
        </div>
      </section>

      ${section('abWhat', 'What it is', null, `
        <p>Liongard Ops Portal is a desktop app for MSPs. It reads your clients’ Liongard data (Microsoft 365, identity, firewalls, endpoints, backup, email, domains and more) through the Liongard API and turns it into one page per job: what needs action now, what changed, who has access, which devices are covered, which licences are wasted and what’s coming up for renewal.</p>
        <p>It also has <b>Compliance reports</b> built in: branded framework pre-assessments for a client, built from the same evidence. They are the groundwork before an audit or certification, not the certificate itself.</p>
        <p class="ab-last">It uses the Liongard REST API directly, so it doesn’t spend MCP credits.</p>`)}

      ${section('abWho', 'Who it’s for', 'One set of data, three audiences.', `<div class="ab-grid">
        ${tile('flag', 'Service desk and NOC engineers', 'A ranked Action plan with owners, effort and ticket text to copy, a monthly maintenance checklist, and the evidence behind every finding.')}
        ${tile('report', 'Account managers and vCIOs', 'A QBR builder, licence reconciliation, renewals and branded compliance reports: the basis for a scoped, billable conversation.')}
        ${tile('shield', 'Your client', 'A clear, honest picture under your brand, with what Liongard proved and what still needs their input.')}</div>`)}

      ${section('abHow', 'How it works', 'From connecting to your first client report.', `<ol class="ab-steps">
        ${[['Connect', 'Add a Liongard access token, made by a read-only Liongard user, once.'],
          ['Pick a client', 'Choose the client’s Liongard environment from the top bar.'],
          ['Start here', 'Overview, Action plan and Monthly maintenance show what matters first.'],
          ['Work the pages', 'Identity, coverage, email, network, licences and renewals, each with its own fix list.'],
          ['Report', 'Build a quarterly review in the QBR builder, export a page as a branded PDF, or build a compliance report in Compliance reports.'],
          ['Keep it current', 'Refresh pulls the latest data; Change pulse and the drift report show what moved.']]
          .map(([t, d]) => `<li><b>${e(t)}</b>${e(d)}</li>`).join('')}</ol>`)}

      ${section('abHelp', 'Learn as you go', null, tipsOff() ? '<p class="ab-last">Tips and guides are turned off on this computer.</p><p class="ab-more"><a class="btn ghost sm" href="settings.html#tips">Turn them on in Settings</a></p>' : `<p class="ab-last">Choose a <b>?</b> or an underlined term to see what it means. Pages also have <b>How this is worked out</b>. Choose <b>Show me around</b> at the top right of any page for a short guide. Guides only point things out: nothing in your work changes. You can turn all of this off in Settings.</p><p class="ab-more"><a class="btn ghost sm" href="qbr.html?tour=1">Take the QBR tour</a> <a class="btn ghost sm" href="settings.html#tips">Tips and guides setting</a></p>`)}

      ${section('abPages', 'Every page', 'The same pages as the side menu and Home.', pages())}

      ${section('abReports', 'Compliance reports, built in', null, `<div class="ab-grid">
        ${tile('report', 'A branded report', 'PDF or HTML per framework, in your colours and logo, in 9 languages.')}
        ${tile('search', 'Technical appendix', 'Every finding with the systems and settings behind it, for your engineers.')}
        ${tile('receipt', 'Evidence annex', 'Each item checked, the value read, its date and a SHA-256 fingerprint, plus a CSV.')}
        ${tile('list', '“Your input” list', 'The controls Liongard can’t see, who completes each one, and what evidence to supply.')}
        ${tile('pulse', 'Drift report', 'What changed since the last report: the basis for a regular compliance review.')}
        ${tile('check', 'One profile, one brand', 'A client’s profile and your brand are set once and used by every page and report.')}</div>
        <p class="ab-more"><a class="btn ghost sm" href="reports/index.html">Open Compliance reports</a></p>`)}

      ${section('abFw', 'Frameworks covered', `${(v.packs || []).length} frameworks. The client profile recommends the ones that fit each client.`, frameworks(v.packs))}

      ${section('abHonest', 'Honest by design', 'So you can put a page or a report in front of a client with confidence.', `<div class="ab-two">
        <div><h3>It always</h3><ul class="ab-list ab-yes">${['Shows the data and the date behind every result', 'Says when Liongard couldn’t read something or doesn’t cover it', 'Labels your commentary and the client’s statements as theirs', 'Keeps internal notes out of client PDFs'].map(t => `<li>${e(t)}</li>`).join('')}</ul></div>
        <div><h3>It never</h3><ul class="ab-list ab-no">${['Treats missing data as all clear', 'Counts an attestation as a technical pass', 'Changes anything in Liongard', 'Gives a single “% compliant” score, or certifies anyone'].map(t => `<li>${e(t)}</li>`).join('')}</ul></div></div>`)}

      ${section('abData', 'Your data stays yours', null, `<p class="ab-last">The app reads Liongard <b>read-only</b> and changes nothing there. Your access key is stored encrypted on this computer. Pulled data is cached on this computer${days ? ` for ${e(days)} days` : ''}, and reports, evidence and your notes stay here too${s && s.sealed ? ', encrypted by the app' : s ? '. This computer’s secure storage isn’t available, so cached pages and notes aren’t encrypted' : ''}. No analytics, no tracking, no cloud copy. Besides Liongard, the app only fetches tool logos from Liongard’s image site and${v.update && v.update.on ? ', once a day, asks GitHub whether there’s a new version' : ' (if you turn it on) asks GitHub about new versions'}: nothing about you or your clients is sent. Manage it in <a href="settings.html#data">Settings › Data and privacy</a>.</p>`)}

      <div class="ab-foot" role="group" aria-label="Version and support">
        <span id="aboutVersion">Version ${e(v.version || '')}${v.pilot ? ' · pilot build' : ''}${v.packaged === false ? ' · development build' : ''}${v.update && v.update.available ? ` · <button type="button" class="linkbtn" id="aboutUpdate">Version ${e(v.update.available)} is available</button>` : ''}</span>
        <span class="ab-foot-acts">
          <button type="button" class="btn sm" id="aboutCopy">Copy details for support</button>
          <button type="button" class="btn ghost sm" id="aboutNotes">What’s new</button>
          <button type="button" class="btn ghost sm" id="aboutLicences">Licences</button>
        </span>
      </div>
      <p class="ab-status" id="aboutStatus" role="status"></p>
      ${v.pilot ? '<p class="ab-pilot"><span class="chip c-warn">Pilot build</span> Not yet code-signed. Share only with named pilot users until Liongard Security approves it, and check the SHA-256 hash of each download.</p>' : ''}
      <p class="ab-legal">© 2026 Liongard. Framework names belong to their owners; SOC 2 criterion names are paraphrased, not the AICPA’s licensed text. Lato and IBM Plex Mono fonts: SIL Open Font License 1.1.</p>`;

    const say = (t, bad) => { const el = $('aboutStatus'); el.textContent = t; el.classList.toggle('bad', !!bad); };
    const app = window.lgcr && window.lgcr.app;
    $('aboutCopy').addEventListener('click', async () => {
      try { await app.copyDetails(); say('Copied: version, system, recent errors, data ages and retry counts. No key, names, client data or report content.'); }
      catch (err) { say(String((err && err.message) || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true); }
    });
    if ($('aboutUpdate')) $('aboutUpdate').addEventListener('click', async () => { try { const r = await app.open({ target: 'update' }); if (r && !r.ok) say(r.message, true); } catch { say('Couldn’t open the page.', true); } });
    $('aboutNotes').addEventListener('click', async () => { try { await app.open({ target: 'releaseNotes' }); } catch (err) { say('Couldn’t open the release notes.', true); } });
    $('aboutLicences').addEventListener('click', async () => {
      try { const r = await app.open({ target: 'licences' }); if (r && !r.ok) say(r.message, true); } catch { say('Couldn’t open the licences.', true); }
    });
  }

  (async () => {
    let s = null;
    try { s = await paintHeader(); } catch {}
    try { $('portalTitle').textContent = s && s.env ? s.env.Name : 'Ops Portal'; } catch {}   // as Settings does: the client's name alone
    try { paintNav('settings', !!(s && s.ready)); } catch {}
    let v = { product: 'Liongard Ops Portal', packs: [] };
    try { v = await window.lgcr.app.about(); } catch {}
    try { if (!v.version) { const info = await window.portal.appInfo(); v.version = info.version; } } catch {}
    render(v, s);
    $('aboutTitle').focus({ preventScroll: true });
  })();
})();
