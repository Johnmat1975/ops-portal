# Changelog

## 0.14.0

Seven specialists reviewed the app, twice. This version fixes what they found, starting with anything that could say "fine" when it wasn't.

**Before you update:** saved work and client pages are now encrypted on your computer. Older versions can't read them, so don't go back to one. If you do, this version finds and restores your work when you return.

### Fixed: things that could mislead

- **No more false all-clears.** If a tool has stopped reporting, its tile says "Not checked", why, and the last known value. It used to show a green 0.
- **Firewall rule changes.** When several rules changed at once, only one was listed. Every added, removed and changed rule now shows.
- **Security switched off and back on** is no longer set aside as noise. It says how long it was off.
- **Insurance report.** The suggested answers to "Is any end-of-life software in use?" and "Is a firewall in place at every site?" could be wrong. Each question now has its own reviewed answers, or says "Client to answer". If you've issued an insurance report, issue a new version.
- **Supported operating systems.** A device whose version isn't known no longer counts as supported.
- **Licence approval PDF.** It listed every licence a person had when only one was unused. It now names the unused licence only, with the evidence.
- **MFA** isn't a pass when Microsoft 365 is known not to enforce it.
- **A failed refresh** no longer replaces good data. The last good data stays, with its date.

### New

- **Backup actions.** Failed, overdue and never-run backups appear on the Action plan, Overview and the Risk Queue.
- **Risky changes become actions**, with what to check.
- **Reviews & maintenance** (All clients): last and next review, contract renewal, and this month's maintenance.
- **Risk Queue** groups the same fix across clients, with search, filters, and status, ticket and owner for several at once.
- **Lookup** shows a person's or device's recent changes, alerts and open actions, with a ticket to copy and a leaver checklist.
- **A price list for each client**, used in licence savings and the QBR.
- **Opportunities**: renewals, hardware refresh, spare seats and missing services, priced only where you've set a price.
- **Fetch all clients** starts with the oldest data, skips recent clients, carries on if interrupted, and can run every night while the app is open.
- **An all-clients wallboard** for the service-desk screen.
- **Update notice.** Once a day the app asks GitHub if there's a newer version. It sends nothing about you or your clients. Turn it off in Settings.
- **Export diagnostics** in Settings, with names and keys left out. Nothing is sent automatically.

### Changed

- **Present mode** hides names, your team's notes and Liongard housekeeping, shows the date of the data, and lets you move between client pages.
- **Fix steps** say what to check before you start. The compromised-mailbox steps are complete and in a safe order.
- **Tickets** include the date of the data, the system and the console.
- **First QBRs** are shorter, with the rest in an appendix.
- **Accepting a risk** needs who approved it and an end date, 12 months at most.
- **The side menu** shows red only for critical items and amber for high, with a count.
- **Compliance at a glance** leaves out checks it couldn't read instead of marking them down, so scores aren't comparable with earlier ones.

## 0.13.2

The 20 inspectors Liongard released between October and December 2026 now show up properly. This version also includes everything in 0.13.1.

### New inspectors

- **Every new inspector has its place.** ThreatDown OneView, Blackpoint Cyber, Microsoft Intune, Mosyle, Proofpoint Essentials, SonicWall NSM, WatchGuard Cloud, Fortinet FortiNAC and FortiSIEM, HPE Aruba Central, Aruba EdgeConnect, Cisco Business Dashboard, Proxmox VE, Axcient x360Cloud, Redstor, ScalePad Lifecycle Manager X, Bitwarden, 1Password, Palo Alto Prisma Browser and RingCentral each appear under the job they do, instead of "Not mapped yet".
- **Their findings come through.** Examples:
  - Guests with no backup, failed backups, storage running low and old snapshots.
  - End-of-life versions, end-of-sale notices and hardware without a warranty.
  - Non-compliant Intune devices and a lapsed Intune licence.
  - Security services or two-step login turned off.
  - More users than licences.
  - Isolated endpoints and endpoints waiting for a reboot.
- **ThreatDown OneView** counts as the EDR on Stack coverage. It links each device to its last user, and has a row in Licences.

### Changed

- Vulnerabilities on CISA's known-exploited list are now shown as a problem, not a warning.
- Offline laptops and phones are now a warning, not a problem, because they're often just switched off. Offline firewalls and servers are still a problem.
- Non-compliant devices that Microsoft Entra reports are now flagged.
- Microsoft 365 backup (Axcient x360Cloud), Proxmox and ScalePad no longer count as a device's backup or RMM tool on Stack coverage.

## 0.13.1

One client's data now collects quickly and visibly, actions export to a SharePoint list, and every page has help and a short guide.

### Export actions for SharePoint

- **One file, ready for a SharePoint list**, for one client or every client with data on this computer. Each action is a row, with its client, reference, risk, status, owner, effort, due date, ticket and fix steps. Find it on the Action plan and the Risk Queue.
- **Names are left out unless you tick them**, so the list can be shared more widely. The app saves a file; it doesn't send anything to SharePoint.

### Collecting one client's data

- **Pick a client and its data starts arriving.** You no longer need to open each page, or go to All clients, to get it going. Every page fills in by itself.
- **Pages no longer stay empty when you click around.** Each page used to start its own collection, and opening it again started another, so a new client could take several minutes. All pages now share one collection.
- **You can see it working.** A "Collecting data" count shows in the top bar of every page. A waiting page says what's being read, how long it's taken and how many requests it's made. It also says when it's pausing for Liongard's limit, or when Liongard is slow to answer.
- **Switching client** stops collecting the one you left and starts the new one. If something couldn't be read, Portal home says what, with a Try again button.
- A network that blocks Liongard's tool icons no longer holds pages up.

### New

- **Show me around.** A button at the top right of each page (except About) opens a short guide to what's on your screen. It covers Portal home, every client page, All clients, Compliance reports, the QBR builder and Settings. Each guide is offered once, the first time you open a page, and you can stop the offers. Guides only point things out: they change nothing.
- **Help with the words.** Choose a "?" or an underlined term, such as Not covered, Managed or Quote first, to see what it means. In Compliance reports, every status word is explained in the same sentence its reports print.
- **Turn it all off** in Settings, under Your MSP, Tips and guides.
- Help works from the keyboard. It never shows while presenting, or in a PDF, web page or PowerPoint file.

### Fixed

- Report data said drafts you never issue are removed after 30 days. It's their evidence that is removed. The draft and your text stay.
- Settings no longer runs off the side of a narrow window, and the QBR goals no longer get squashed in one.

## 0.12.0

A QBR builder: turn a client's live data into a quarterly review you can present, share and follow up.

### New: QBR builder (QBR & commercial)

- **A drafted review, ready to edit.** Summary, goals, what you did for the client, scorecard with trend, what's running well and what isn't, risks, patching, insurer questions, a three-year equipment outlook, a 90-day plan, decisions and questions to ask. Opening it makes no Liongard calls.
- **The detail behind each number.** Your technology at a glance, every service Liongard can see by the job it does, and every licence with how many are paid for, used and spare.
- **Edit any slide.** Point at a slide to enlarge it, or open it to change it and add your own context. Add your own sections: text, bullets, tables, big numbers, two columns, pictures and headers.
- **Your look and templates.** Accent colour, font, cover, services and prices, planning rules and templates are set once for every client. Six ready-made templates, including a short review, one for small clients and one with the detail in an **appendix**.
- **Talking points** on every slide, with space for your own notes. They're for your team only.
- **Present, PDF or PowerPoint.** The PowerPoint file has real text and tables you can edit. Choose a copy for the client (slides only) or one to present from, with talking points in the speaker notes.
- **After the meeting:** record each decision and who made it, send a recap that's ready to email, and update the Action plan. The next review shows what changed.

### How it stays honest

- A serious finding can't be left out, reworded or closed without a reason. A figure Liongard can't confirm isn't shown as good news.
- Work with no price can't be approved: the client can ask for a quote. No price is ever invented.
- Possible threats and outside email forwarding need an outcome, and the client told, before you can present. If newer data changes them, you're asked again.
- Private notes have their own box and never reach the recap, the slides or a file for the client.
- Reviews are encrypted on your computer with your report data. They're leads for a person to check, not a certification or advice on an insurance policy.

### Also improved

- **Expiry dates count from today**, not from the last refresh. Anything that lapses after a refresh shows as expired, and stays on the Action plan until it's renewed.
- **A page that couldn't be read is never counted as a fix**, and threats already resolved no longer count as active.
- **Network admins without MFA** are on the Action plan. An operating system losing support is now an upgrade action of its own.
- **Better ticket steps** for spoofing, firewalls and unmanaged devices.
- **Menu dots** show every page whose own verdict is "Act now".
- **Easier pages:** Home descriptions are no longer cut off, Compliance at a glance has five tabs instead of nine, and Monthly maintenance has an area list and folds checks that are clear.

### Not included yet

- A list of reviews due across all clients, and ticket or satisfaction figures (you can type these in).
- The QBR builder is new: check the wording and figures against what you know about a client before you present.

## 0.11.0

Compliance Reports is now part of the Ops Portal, and the whole app has a calmer, simpler design. One app, one key, one client picker, one client profile, one brand.

### New

- **Compliance reports, built in.** Open **Compliance reports** from Home or the side menu to build branded framework pre-assessments for a client (Cyber Essentials and Cyber Essentials Plus, CIS Controls IG1, NIST CSF, ISO 27001, HIPAA, PCI DSS, DORA, NIS2, Essential Eight, POPIA, GDPR Article 32, CMMC Level 1, SOC 2 readiness and cyber insurance). Drafts, issued versions, drift reports, an evidence annex with SHA-256 fingerprints and 9 report languages. It opens inside the Ops Portal, with tabs for Overview, Drafts, Report history, Drift and Brand.
- **One connection, one profile, one brand.** Compliance reports use the key, instance and client you set in the Ops Portal. A client's profile (where they operate, sector, what they handle) is set once and decides the frameworks on both Compliance at a glance and Compliance reports. Your brand (name, logo, colour, disclaimer, prepared by) is edited on the Brand screen and used by every PDF and report.
- **Compliance at a glance** is now the live view for your team. Client documents come from Compliance reports; you can still record evidence or an attestation per control.
- **Monthly maintenance** page in Today, with a reviewed tick and notes per section.
- **About** page (app menu or Settings › About): what the app does, every page, the frameworks covered, and "Copy details for support".

### Redesign

- **Slimmer top bar** with a search box (or ⌘K / Ctrl K), the data age once, Present and one theme button.
- **Home** shows a "Start here" row (Overview, Action plan, Monthly maintenance), this client's pages in four columns and All clients below, on one screen.
- **Every page opens with a status band**: a one-line verdict, compact number tiles, "Do first" and "About this data". The Summary tab is gone, so pages open on the work itself.
- **Tables** are tidier: one line per row, numbers right-aligned and a Columns menu for wide tables.
- Flat cards, six text sizes and severity shown once, as a coloured edge.

### Fixes

- Workstations that Liongard files under "network" are now counted as endpoints, so device, unmanaged and out-of-support counts agree with Lifecycle.
- Encryption and patching counts now agree on Cyber security, Monthly maintenance and Compliance.
- Monthly maintenance no longer says "No device data" above a device list, and its inspector checks match Inspector health (out of date and not scheduled).
- A part that fails to load shows "Couldn't read" or "Not covered", never an all-clear.
- Email & domains no longer suggests a "no mail accepted" (null MX) record for a domain that's in use.
- Your disclaimer prints on every client sign-off PDF, and the Overview PDF no longer shows internal notes.
- Connect screen: the right place for the key (Account Settings › Access Tokens), and the instance can be pasted as a full address.
- The All clients page loads again.

Upgrading keeps your key, settings and saved Ops Portal work; existing client profiles move across automatically. Reports made in the separate Compliance Reports app stay in that app. Removing your key now also removes saved compliance reports and client profiles from this computer.

## 0.9.1

A security update. Nothing changes in how the app looks or works.

### Security

- **Electron 44.12.2.** Up from 44.4.5, with the latest Electron and Chromium security fixes.
- **Your API key stays with Liongard.** If a redirect ever pointed somewhere other than your Liongard instance, the app would have followed it and sent the key along. It now follows redirects only within your instance and refuses any other, with an error.
- **Safer backup import.** Coverage policies, client profiles and MSP settings in a backup file now go through the same checks as the pages that set them.
- **Save dialogs.** A suggested file name can no longer point the dialog at another folder, and every text export has the same 5 MB limit.
- **Key check.** The access key and secret are checked before anything is sent.
- **Stricter page security policy** on every page and on saved HTML.
- **Build tools.** electron-builder 26.18.1, with build-tool advisories fixed.

Upgrading from 0.9.0 keeps your key, settings and saved data.

## 0.9.0

### New

- **CMMC Level 1.** The 15 FAR 52.204-21 requirements, each with its NIST SP 800-171 r2 match. Tick **Holds US federal contracts** in the client profile to bring it into scope.
- **SOC 2 readiness (Security).** The 33 Common Criteria, CC1 to CC9. Tick **Customers ask for a SOC 2 report** in the client profile. Readiness only, not a SOC 2 report.
- **Where each result came from.** In the evidence pack, every control lists each source behind it with its own read date, and says when a source only lists the people or devices rather than giving the result.
- **Notes on controls.** Framework rows that need a caveat (for example, MFA is read as registration, not enforcement) show it under what Liongard tested.
- **Client profile applies as you change it.** The frameworks in scope follow the profile the moment you change it, with no separate save, and the profile card lists them with the reason each applies. Ticking an option brings its framework back if you had removed it.

### Changed: stricter results

Compliance now uses the same scoring rules as Liongard Compliance Reports. Each rule can only make a result less certain, never better:

- A passing backup check is **in part** ("job recency not verified") until each job's last success date can be read.
- Evidence 31 to 90 days old is labelled **AGING**; over 90 days, or never collected, is **No evidence · STALE**. Old sources beside current ones are set aside, and a pass becomes in part.
- A check that couldn't read every device or account in scope, or that leaves unmanaged endpoints unchecked, is **in part**.
- A check with nothing to evaluate (0 of 0) is **No evidence**.
- A patching failure is **in part** ("updates waiting; age and severity unknown"): Liongard can't see update age or severity.
- Where a framework requires MFA on every account (Cyber Essentials, PCI DSS, Essential Eight), any gap fails.
- Attestations and accepted risks last 12 months at most.

Each control that isn't a pass says why.

## 0.8.1

### Improved

- **Client profile always in view.** On Compliance, the client profile is always open, framed in gold and tagged **Required: not set yet** until it's saved, because it decides which frameworks every other tab shows.

## 0.8.0

### New

- **Tabs on every long page.** Each page's sections are now tabs along the top, and only the one you pick is shown, so there's far less scrolling. The first tab, **Summary**, holds the page's overview: "In short", the KPI tiles and, on Compliance, the client profile. A page opened from the menu always starts on Summary. Refresh and the UTC/Local switch keep you on the tab you're on. PDF exports still include every section.

### Improved

- **Compliance is more honest about what Liongard tests.** Each framework now reads "Liongard tests part of 5 of 37 requirements", because no control is fully tested by data alone. Controls outside what Liongard can see show as **Not tested by Liongard**, kept apart from **No evidence** (a tool that didn't report), in the framework cards, the counts and the evidence pack.
- **Framework mapping corrections**, from the specialist reviews for Liongard Compliance Reports:
  - DORA Article 15 is removed. It mandates the technical standards and puts no obligation on the firm.
  - DORA Art 8(4) and 8(7), PCI DSS 1.2.1, 12.3.4 and 12.5.1, and CIS 1.1 are now attestations. Liongard's data supports them but can't show the review or standard itself.
  - CE A8.R1, CIS 10.1 and the insurance questions on anti-malware and email are rated partial: unmanaged devices and DKIM aren't tested.
  - The boundary firewall and asset checks no longer score requirements they don't test (CE A4.R1, PCI 1 and 12, NIS2 21(2)(e), POPIA 19(2)(a), NIST CSF ID.RA-01).
  - NIST CSF control names now match CSWP 29 word for word.
- **Faster, clearer pulls.** Licence reads run together instead of one after another, and the app no longer looks up past runs for inspectors that have never produced data.
- **Data-age banner.** "This page shows data pulled N days ago" now appears on Overview only. Every page still shows the data age in the top bar.

## 0.7.1

### Fixed

Compliance results no longer look worse than the evidence:

- **Old, unrelated inspectors.** A check is now aged only by the inspectors that reported its devices, accounts or systems. Before, a printer inspector that hadn't run for months could make current endpoint checks show no evidence. Printers, NAS and UPS inspectors never count towards endpoint checks.
- **Backups and firewalls.** An inspector that's behind its schedule is no longer a backup or firewall failure; its age is shown beside the result. A backup check fails only when the backup data reports failed jobs. If the backup inspector is failing in Liongard, the check shows no evidence and says to fix the inspector.
- **MFA.** "MFA for all users" counts only people with MFA data, and people with no data are listed separately. An admin with no MFA data is never counted as passing. A directory with no MFA field, such as on-premises Active Directory, no longer counts against someone who has MFA in their one MFA-capable system.
- **Yes/no values.** Values such as "False" or "FALSE" from Duo enrolment and the Windows agent are read as no, and a missing value is unknown, never yes. Lookup now says "In Duo, enrolment not reported" for these people.

### Improved

- Compliance explains a "No evidence" result: no inspector, inspector failing, no data, or couldn't be read. It never says to connect a tool you already have.
- When a check passes only in part, Compliance gives the reason and a fix to match, for example "accounts with no sign-in recorded".
- Network & firmware greys out devices whose inspector is failing and marks them "Couldn't be read", instead of showing them as healthy.

## 0.7.0

### New

- **All clients.** A board across every client whose data is on your computer, built from that saved data only, so opening it makes no Liongard calls. It has seven views:
  - **Today:** what needs you first across all clients, and what's new since your last visit.
  - **Changes you didn't make:** risky changes in the last 30 days, such as a user without MFA, admin or conditional access changes, RDP or SSH turned on, built-in accounts enabled, or password and lockout rules weakened. Each is ranked by severity and direction, with its MITRE ATT&CK technique. Mark a change as **Ours: expected** to set it aside.
  - **Doesn't add up:** places where a client's systems disagree, such as a leaver still active in another system, admin MFA on in some places only, devices in the RMM with no EDR or backup, or servers with no backup. Names load one client at a time and never go into a CSV or PDF.
  - **Our standard:** your own baseline of 10 rules, which you can edit, scored for every client. A client needs at least 6 rules checked to get a score. A rule that can't be measured shows as "Can't check", never as a pass.
  - **Risk Queue**, **Client 360** and a 12-month **Lifecycle forecast**.
- **Fetch all clients.** One click refreshes every client, one at a time, with progress and **Stop after this client**. It's read-only, and it stops after 3 clients in a row return nothing. It suits up to about 100 clients.
- **Warranty extensions.** If you sell extended hardware warranties (often 2 or 3 years), set 1 to 5 extra years as a default for every client, per client, or for one line of devices. Renewals, the Action plan and the forecast then use the extended date, and the vendor's date stays in the note. Set the default on All clients › Lifecycle forecast, and a client or its devices on Lifecycle & renewals.

### Improved

- **One menu and one look.** The side menu has **All clients** and **This client** sections that fold away. The home page has a card for every page, and one navy-and-gold theme is used throughout the app.
- "New since your last visit" counts a change you haven't seen before, even if the change itself is older.
- Your standard, the changes marked as expected, and warranty extensions are kept with a backup copy, and they're included in **Export** and **Import**.
- Removing your key or clearing saved data first stops any refresh in progress, so nothing is written back afterwards.
- Better colour contrast for High severity, a clearer keyboard focus ring in the side menu, and one screen-reader announcement per client during Fetch all clients.

## 0.6.0

### New

- **Redesigned app.** A client switcher in the top bar (Ctrl K or ⌘K also jumps to any page), a health ribbon for the current client, data age at a glance, and Light, System or Dark themes.
- **New home page.** Same-size tiles grouped by job (Today, Security, QBR & commercial, Estate & tools), in a layout that stays steady when you resize or maximise the window.
- **Present mode.** A client-safe view for QBRs: internal pages and MSP-only controls are hidden, and the Action plan becomes read-only.
- **Products found automatically.** Licence reconciliation adds a row for every inspector a client runs (73 products across RMM, EDR, backup, MDM, firewalls, SaaS and more), with seats in use and, where Liongard has it, seats purchased. A new tool appears after its next refresh. Each row shows the monthly cost of seats in use once you add a price.
- **Licences per person.** Pick anyone to see every licence and device product tied to them (Microsoft 365, training, MFA, AI, RMM, EDR/AV, backup, app control) with a monthly and yearly cost. A shared device is counted once.
- **MITRE ATT&CK v20.0.** The Cyber security matrix now covers 46 techniques, grouped by tactic, with filters.
- **Work done view** on the Action plan for QBRs, and a **Ticketed** status with a reference to paste into your PSA.
- **Currency setting** for seat prices and licence costs.

### Improved

- One alert count across the Wallboard, Overview and Action plan.
- Compliance asks you to set the client's profile before showing results, and never counts a device with no protection data as a pass.
- Prices typed with a decimal comma (12,50) are read correctly.
- PDF executive summaries start with the cover page and leave out empty sections.
- Better keyboard focus, screen-reader labels and colour contrast in both themes.
- AI usage shows Anthropic spend in US dollars, correctly converted from the cost report.
