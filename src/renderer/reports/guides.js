// A short guide for each Compliance reports tab and New report step (help.js tour): "Show me around" in the page header.
// A guide only points at what's on the screen. It never clicks, ticks, saves, collects or issues anything.
//
//   LGCR_GUIDES.GUIDES[screenId] → [{ t, d, at, none? }]
//       at    a selector for the real control. With nothing there the step is left out, unless it has `none`:
//       none  what to say instead while that part is empty (no drafts yet, one pull so far). The card sits by the tabs.
//   LGCR_GUIDES.button(screenId), .offer(screenId) → the header button and the one-time offer, or null.
'use strict';

(function () {
  const TAB = '#tabs [aria-current="page"], #tabs [aria-current="step"], #tabs nav';
  const GUIDES = {
    home: [
      { t: 'Where this client stands', at: '#inShort', d: 'Whether this client has a report, how many drafts are open, and when evidence was last collected. Review means the evidence is newer than the last report.' },
      { t: 'Start a report', at: '#navNew', d: 'Five steps: client, profile, frameworks, evidence and build. You can stop part way and carry on later from Drafts.' },
      { t: 'Pick up where you left off', at: '.app-launcher', d: 'Continue a draft, open an issued report, or set up your brand. Do the brand first: you can’t issue a report without your MSP name.' },
      { t: 'What’s kept on this computer', at: '#reportDataBtn', d: 'See what’s stored for each client, how long it’s kept, and delete it.' },
      { t: 'Your first report, step by step', at: '#gettingStarted', d: 'Each step ticks itself off as you do it. Hide it once you know your way around.' },
    ],
    drafts: [
      { t: 'This client or all of them', at: '.app-filterbar .app-seg', d: 'All clients lists every draft on this computer. Opening one switches the app to that client.' },
      { t: 'Open a draft', at: '.app-dt', d: 'Choose its name to carry on. Everything saves as you go, so there’s nothing to lose by stopping.', none: 'Drafts appear here once you start a report. Everything saves as you go, so you can stop and carry on later.' },
      { t: 'Evidence doesn’t last for ever', at: '.app-dt', d: 'The draft and your text stay, but evidence you haven’t issued is deleted 30 days after it was collected. After that, collect again to carry on.', none: 'The draft and your text stay, but evidence you haven’t issued is deleted 30 days after it was collected. After that, collect again to carry on.' },
    ],
    history: [
      { t: 'This client or all of them', at: '.app-filterbar .app-seg', d: 'All clients lists every issued report on this computer, newest first.' },
      { t: 'Issued versions', at: '.app-hist-card, .app-dt', d: 'Open any version to see exactly what the client received. It can’t be edited. To change something, start a correction.', none: 'Reports appear here once they’re issued. Each version stays exactly as the client received it.' },
      { t: 'Next quarter', at: '.app-hist-card .app-actions', d: 'Run again makes a new draft with the same frameworks and your text, on fresh evidence. You confirm the old text before it’s used, then compare the two.', none: 'Next quarter, Run again makes a new draft with the same frameworks and your text, on fresh evidence.' },
    ],
    drift: [
      { t: 'Start with fresh evidence', at: '#driftCollect', d: 'Drift compares two evidence pulls, so collect a new one when you want to know what’s changed. It only reads from Liongard.' },
      { t: 'Choose what to compare with', at: '#driftBase', d: 'It starts with the last issued report. You can pick an older version, a draft or another evidence pull.', none: 'Once there are two evidence pulls, you can choose which report or pull to compare with.' },
      { t: 'What changed', at: '.app-drift-kpis', d: 'Better and worse count only when there was evidence both times. Something Liongard can now see isn’t a fix, so it’s listed on its own.', none: 'Better and worse will count only when there was evidence both times. Something Liongard can now see isn’t a fix, so it’s listed on its own.' },
      { t: 'Share it', at: '[aria-labelledby="driftExp"]', d: 'The client edition has counts only. The technical edition names devices and accounts, so keep it for people who need the names.' },
    ],
    brand: [
      { t: 'Your company', at: '[aria-labelledby="brCompanyT"]', d: 'Your MSP name goes on every report. You can’t issue one without it.' },
      { t: 'Your logo and colour', at: '[aria-labelledby="brColourT"]', d: 'The colour is checked so the text stays readable. PASS and FAIL keep their own colours, so they always mean the same thing.' },
      { t: 'Disclaimer and sign-off', at: '[aria-labelledby="brSignT"]', d: 'Filled in on new reports to save typing. You can change the names on each report.' },
      { t: 'Save when you’re done', at: '#brSave', d: 'This page doesn’t save as you go. Reports already issued keep the brand they had.' },
    ],
    profile: [
      { t: 'About this client', at: '#profileForm .app-q', d: 'These answers decide which frameworks are recommended, and why. They never change a result.' },
      { t: 'Not sure is fine', at: '[data-q="cards"]', d: 'Leave anything you don’t know and come back later. Your answers are kept for this client’s next report.' },
      { t: 'Report language', at: '.app-lang-sec', d: 'New reports for this client start in this language. You can change it on any report.' },
    ],
    frameworks: [
      { t: 'What’s suggested, and why', at: '#tier-baseline', d: 'Each framework gives its reason. It’s a starting point: confirm what applies with the client.' },
      { t: 'How much Liongard can test', at: '.app-tier .app-fw-cov', d: 'Each one shows how many controls Liongard can evidence. The client has to answer for the rest. Choose one to four.' },
      { t: 'One report or several', at: '#fwLayout', d: 'Each framework gets its own report by default. Combine them if one person will read them all.' },
    ],
    collect: [
      { t: 'Collect evidence', at: '#startRun', d: 'Reads this client’s data from Liongard and keeps it as it was read. Nothing in Liongard changes.' },
      { t: 'Check what it could see', at: '.app-collect table', d: 'Anything stale or not covered will show as NO EVIDENCE. Fix it in Liongard and collect again before you build.', none: 'After collecting, a table shows how fresh each area is. Anything stale or not covered will show as NO EVIDENCE.' },
      { t: 'Then build', at: '#buildReport', d: 'Makes the draft from this evidence. You add your own words next.' },
    ],
    builder: [
      { t: 'The outline', at: '#outlineTitle', d: 'Every section and control. Turn sections on or off, and filter to see just the fails or the ones that need you.' },
      { t: 'Your words', at: '#bldEditor', d: 'Liongard’s results are locked. Add your own commentary beside them. It saves as you go.' },
      { t: 'What only the client can answer', at: '#yiProgress', d: 'Controls Liongard can’t see. Record what the client tells you, or they stay as AWAITING ATTESTATION.' },
      { t: 'As it will print', at: '#previewTitle', d: 'The preview is the real report, so check it here before you issue.' },
      { t: 'Issue and export', at: '#openIssue', d: 'Goes to the final checks. Nothing is issued until you confirm it there.' },
    ],
    issue: [
      { t: 'Fix these first', at: '#viewBody .app-card', d: 'Must-fix items stop you issuing. Check the rest too: each one could mislead whoever reads it.' },
      { t: 'Who’s going to read it?', at: '#viewBody .app-card:has(fieldset)', d: 'The client report has counts only. The technical appendix names people and devices.' },
      { t: 'Try a draft first', at: '#xpPdf', d: 'Export one with the DRAFT watermark for a colleague to check. You can do this as often as you like.' },
      { t: 'Issue it', at: '#issueBtn', d: 'This freezes the version for good, so leave it until last. If something’s wrong later, you make a correction.' },
    ],
  };

  // The steps that fit what's on the screen right now. An empty part's card sits by the tab.
  const stepsFor = id => window.Help.guideSteps(GUIDES[id] || [], TAB);
  const of = id => ({ id: `rep-${id}`, steps: () => stepsFor(id) });
  // The header's "Show me around" and the one-time offer under it (help.js, the same on every page), or null: no guide
  // for this screen, or tips and guides are off.
  const button = id => (window.Help && window.Help.on() && GUIDES[id] ? window.Help.guideButton(of(id)) : null);
  const offer = id => (window.Help && GUIDES[id] ? window.Help.guideOffer(of(id)) : null);
  window.LGCR_GUIDES = Object.freeze({ GUIDES, stepsFor, button, offer });
})();
