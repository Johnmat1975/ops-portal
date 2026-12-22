// The guide for each Ops Portal page ("Show me around" at the top right, help.js guide()). A guide only points at what's
// on the page: it never ticks, saves, refreshes or sends anything. `at` is the real control; a step whose control isn't
// there for this client is left out. Compliance reports has its own list (reports/guides.js), the QBR builder its tour.
'use strict';
(function (root, make) { const m = make(root); if (typeof module === 'object' && module.exports) module.exports = m; else root.Guides = m; })(typeof window !== 'undefined' ? window : globalThis, function (root) {
  const HEAD = '#panelBody .sb-head', DO = '#panelBody .sb-more', tab = id => `#sec-${id}-tab`, EXP = '#exportMenu > summary';
  const GUIDES = {
    home: [
      { t: 'The client you’re working on', at: '#sourceBar', d: 'Everything under This client is about this one. Change client here, or from the name in the top bar.' },
      { t: 'Start here', at: '#startBand', d: 'Overview shows what’s wrong, Action plan says what to do about it, and Monthly maintenance walks you through the regular checks.' },
      { t: 'Every page for this client', at: '#clientBand', d: 'Grouped by job. A coloured label on a card means something there needs a look.' },
      { t: 'All your clients together', at: '.cc-band', d: 'Which client needs you first, what changed, and what’s coming up for renewal.' },
    ],
    overview: [
      { t: 'The short answer', at: HEAD, d: 'How many areas need action now. Choose the “?” to see what the label means.' },
      { t: 'Do these first', at: DO, d: 'The most important fixes, with a link to the page that has the detail. How old the data is shows here too.' },
      { t: 'Area by area', at: '#panelBody .ov-grid', d: 'Worst first, each with its top problem. Open one to see who or what it affects.' },
      { t: 'Keep it current', at: '#refreshBtn', d: 'Refresh all reads this client again from Liongard, for every page. It only reads, so nothing in Liongard changes.' },
    ],
    maintenance: [
      { t: 'This month’s visit', at: HEAD, d: 'What needs action before you sign off the month.' },
      { t: 'Jump to a check', at: '.mt-jump', d: 'Each check shows how many items you’ve reviewed so far.' },
      { t: 'Work through each one', at: '.mt-grid', d: 'Each says what’s wrong, who or what it affects and what to do. Mark items as reviewed as you go.' },
      { t: 'Share the result', at: EXP, d: 'Save the page as a PDF or a web page when the month is done.' },
    ],
    actions: [
      { t: 'What’s open', at: HEAD, d: 'Every fix for this client in one list, ranked by risk.' },
      { t: 'Work the list', at: tab('actions'), d: 'Each action has the steps, an owner and the effort. Copy the ticket text into your PSA, then add the ticket number and status here.' },
      { t: 'Show what you’ve done', at: tab('work-done'), d: 'Finished work moves here. It’s useful for showing a client what they’re paying for.' },
      { t: 'Build a list for the client', at: tab('remediation-list'), d: 'The items you’ve picked for this client’s plan, ready to share.' },
    ],
    changes: [
      { t: 'What changed', at: HEAD, d: 'Real configuration changes over the last 90 days.' },
      { t: 'Cut out the noise', at: '#hideRoutine', d: 'Hides routine changes that happen all the time. Turn it off if you’re looking for something specific.' },
      { t: 'Pick a period', at: '#chRange', d: 'Shorten it to the days around an incident to see what happened just before.' },
      { t: 'Find a change', at: '#chTable', d: 'Filter by system or search, then open the change in Liongard for the full detail.' },
    ],
    inspectors: [
      { t: 'Can you trust the data?', at: HEAD, d: 'If an inspector is failing or stale, the other pages are working from old information.' },
      { t: 'Fix these first', at: '#panelBody .two', d: 'The ones that need attention, and why. Most are a sign-in or permission that needs updating in Liongard.' },
      { t: 'Find the gaps', at: '#lpH', d: 'Not scheduled means it won’t run again by itself. Set a schedule in Liongard.' },
    ],
    identity: [
      { t: 'The main risk', at: HEAD, d: 'What matters most about this client’s accounts right now.' },
      { t: 'Start with these', at: tab('needs-attention'), d: 'Admins without MFA, leavers who still have access, and accounts nobody is using.' },
      { t: 'Who has the keys', at: tab('who-can-administer-what'), d: 'Everyone with admin rights, across every tool Liongard can read.' },
      { t: 'Get it signed off', at: EXP, d: 'The user access review is a PDF the client can check and sign.' },
    ],
    coverage: [
      { t: 'Is every device protected?', at: HEAD, d: 'How many devices have every tool this client’s policy asks for.' },
      { t: 'Set the policy', at: tab('coverage-and-policy'), d: 'Choose what workstations and servers must have. Get this right first, because everything here is judged against it.' },
      { t: 'When tools disagree', at: tab('do-the-tools-agree'), d: 'Devices one tool knows about and another doesn’t. It may be a gap, or an old record.' },
      { t: 'Find a device', at: tab('devices'), d: 'Every device with the RMM, antivirus and backup found on it.' },
    ],
    email: [
      { t: 'Can someone fake their email?', at: HEAD, d: 'How this client’s domains are protected.' },
      { t: 'Domain by domain', at: tab('domains'), d: 'SPF, DKIM and DMARC for each one, and whether the domain is locked against transfer.' },
      { t: 'Copy the fix', at: tab('records-to-publish'), d: 'The exact DNS records to publish. Check nothing else sends email for the domain before you change them.' },
      { t: 'Expiring certificates', at: tab('certificates'), d: 'Renew these before they run out and visitors start seeing warnings.' },
    ],
    cyber: [
      { t: 'Where they’re exposed', at: HEAD, d: 'The security problems that are open right now.' },
      { t: 'Open now', at: tab('exposure-right-now'), d: 'Pulled together from every security, identity and device tool.' },
      { t: 'What changed', at: tab('what-changed'), d: 'Changes that matter for security, matched to the MITRE ATT&CK technique they could be part of.' },
      { t: 'What you can’t see', at: tab('what-liongard-can-see-for-this-client'), d: 'Be clear about this with a client. Liongard can’t spot every technique, so other tools have to.' },
    ],
    compliance: [
      { t: 'Where they stand', at: HEAD, d: 'A live check for your team. To send the client a report, use Compliance reports instead.' },
      { t: 'By framework', at: tab('frameworks'), d: 'The same checks matched to Cyber Essentials, CIS, PCI DSS, HIPAA, NIS2 and DORA.' },
      { t: 'What to fix', at: tab('fix-once-improve-many'), d: 'One fix often improves several frameworks, so start with the ones that count most.' },
      { t: 'Your part', at: tab('questions-liongard-can-t-answer'), d: 'Questions only you or the client can answer, such as whether there’s a written policy.' },
    ],
    licences: [
      { t: 'Are they paying too much?', at: HEAD, d: 'Seats bought against seats in use, and people who are missing one.' },
      { t: 'Add your prices', at: tab('subscriptions'), d: 'Enter what you charge per seat each month. Use “This client” when their contract has a different price from your list.' },
      { t: 'What each person costs', at: tab('licences-per-person'), d: 'Every seat and device product tied to one person. Handy when someone joins or leaves.' },
      { t: 'Paid for, not used', at: tab('dormant-and-stale-licensed-users'), d: 'Export has a PDF for the client to approve, one line per unused licence. Someone may only be on leave, so ask first.' },
    ],
    lifecycle: [
      { t: 'What’s run out', at: HEAD, d: 'Anything already expired, such as a warranty, a licence or Windows support.' },
      { t: 'The next 12 months', at: '#panelBody .lane-wrap', d: 'See the busy months early, so renewals never surprise the client.' },
      { t: 'Warranties you’ve extended', at: '#panelBody .card.no-print', d: 'Liongard only knows the maker’s warranty. Add the ones you’ve sold, so the dates are right.' },
      { t: 'Take it with you', at: EXP, d: 'Save a PDF for the client, or use the CSV button above the table.' },
    ],
    ai: [
      { t: 'Who’s using AI', at: HEAD, d: 'The people using Claude and ChatGPT in this client’s accounts. It can’t see personal accounts.' },
      { t: 'What it costs', at: tab('usage-and-cost-per-person'), d: 'Spend over the days the tool reports, so it won’t match a monthly bill. Old API keys are listed here too.' },
      { t: 'Person by person', at: tab('people'), d: 'Who has an account, and whether it’s protected.' },
    ],
    network: [
      { t: 'The network at a glance', at: HEAD, d: 'How many devices Liongard is watching, and what’s wrong with them.' },
      { t: 'Each device', at: tab('network-devices'), d: 'Health, security services and licences for every firewall, switch and access point.' },
      { t: 'Out-of-step firmware', at: tab('firmware-by-model'), d: 'Two devices of the same model on different versions usually means an update was missed.' },
      { t: 'Who can change it', at: tab('network-admin-accounts'), d: 'Check every name here still needs access.' },
    ],
    stack: [
      { t: 'What they run', at: HEAD, d: 'Every tool Liongard inspects for this client.' },
      { t: 'By the job it does', at: tab('capabilities'), d: 'A quick way to spot what’s missing, or two tools doing the same job.' },
      { t: 'What each tool says', at: tab('what-liongard-reports'), d: 'The problems and gaps Liongard finds in each one.' },
      { t: 'What’s due', at: '[id^="sec-renewals"][id$="-tab"]', d: 'Renewals that have expired or are coming up.' },
    ],
    lookup: [
      { t: 'Find anyone or anything', at: '.lk-controls', d: 'Type a name, device or domain, or pick one from a list. Useful when a ticket comes in.' },
      { t: 'See everywhere it appears', at: '#lkOut', d: 'Every system that knows about it, side by side. If one is missing, that’s often the problem.' },
    ],
    wallboard: [
      { t: 'For the big screen', at: '#panelBody .wall', d: 'Open alerts, inspector health and exposed domains for this client.' },
      { t: 'Keep it fresh', at: '#wbAuto', d: 'Choose how often it refreshes by itself. It’s off until you pick a time.' },
    ],
    register: [
      { t: 'Where the figures come from', at: '#panelBody .tw', d: 'What each page asks Liongard, and the data it uses. Helpful if someone questions a number.' },
      { t: 'For one page', at: EXP, d: 'On any page, Export has “Show how this page is built”, with the exact calls it made.' },
    ],
    settings: [
      { t: 'Your connection', at: '#conn', d: 'The Liongard instance and access token. Test the connection here if pages stop loading.' },
      { t: 'Your MSP', at: '#msp', d: 'Add your own domains and shared account names, so your staff aren’t counted as the client’s people.' },
      { t: 'Tips and guides', at: '#tipsSeg', d: 'Turn guides like this one off, or back on to be offered them again.' },
      { t: 'For new clients', at: '#def', d: 'What a client starts with until you change it on their page. Clients you’ve already set don’t change.' },
    ],
    qbr: [
      { t: 'Start a review', at: '#qbBody .qb-card', d: 'The draft is written from this client’s data. You check it, agree the plan and present. Nothing is sent to anyone.' },
      { t: 'What it looks like', at: '#qbBody .qb-home .qb-zoom', d: 'A real slide from the draft. Choose it to see it larger.' },
      { t: 'Set it up once', at: '#qbBody [data-a=cust]', d: 'Your slide style, services and prices. These apply to every client, so they’re worth doing first.' },
    ],
    // All clients (command.html?v=…)
    'cc-today': [
      { t: 'How complete is this?', at: '#ccBody .cc-status', d: 'It only covers clients whose data is on this computer. Fetch all clients brings in the rest.' },
      { t: 'What needs you', at: '#ccBody .cc-brief', d: 'The main points across every client, written from the data.' },
      { t: 'Fix first', at: '#ccBody .cc-ff', d: 'The most urgent actions at any client, critical ones first.' },
      { t: 'Every client at once', at: '#ccBody .cc-heat-card', d: 'Worst first. Choose a square to open that page for that client.' },
    ],
    'cc-changes': [
      { t: 'Changes nobody told you about', at: '#ccBody .card', d: 'Security-related changes at every client, most urgent first. Open one, then ask who made it and why.' },
    ],
    'cc-mismatch': [
      { t: 'When systems disagree', at: '#ccBody .card, #ccBody .cc-mm', d: 'The same person or device, described differently by two tools. Often a leaver who still has access somewhere.' },
    ],
    'cc-standard': [
      { t: 'Your baseline, every client', at: '#ccBody .card', d: 'Each client is scored against the rules you set. Choose a client to see what it’s missing.' },
    ],
    'cc-queue': [
      { t: 'Filter the list', at: '#ccBody .cc-qf', d: 'Narrow it to what you can do now, such as critical items or quick wins.' },
      { t: 'One list for everyone', at: '#ccBody .card', d: 'Every open action at every client, ranked. Good for planning the team’s week.' },
    ],
    'cc-client': [
      { t: 'Pick a client', at: '#ccClient', d: 'This page shows one client at a time.' },
      { t: 'Before a call', at: '#ccBody .card', d: 'Their areas, fixes, recent changes and next 12 months on one page.' },
    ],
    'cc-lifecycle': [
      { t: 'What’s coming up', at: '#ccBody .card', d: 'Renewals and expiry dates across every client for 12 months, so you can quote early.' },
    ],
    'cc-wall': [
      { t: 'For the big screen', at: '#ccBody .cc-wall', d: 'Which clients to act on, fixes several of them share, and dates coming up. It never names people or devices.' },
      { t: 'Keep it fresh', at: '#ccwAuto', d: 'How often to re-read the data saved on this computer. It never calls Liongard.' },
    ],
    'cc-reviews': [
      { t: 'Whose review is due', at: '#ccBody .card', d: 'Each client’s next review and this month’s maintenance, so nobody is missed. Open a client to carry on.' },
    ],
  };
  const mount = (id, opts = {}) => { const H = root.Help, doc = root.document, l = GUIDES[id]; if (!H || !l) return; H.guide({ id, acts: doc.querySelector(opts.acts || '.page-acts'), head: doc.querySelector(opts.head || '.page-head'), steps: () => H.guideSteps(l), ...opts.with }); };
  return { GUIDES, mount };
});
