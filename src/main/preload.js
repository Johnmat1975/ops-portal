// Narrow bridge: the pages can ask for data, never for the key or for Node.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('portal', {
  settings: () => ipcRenderer.invoke('settings:get'),
  saveKey: c => ipcRenderer.invoke('settings:saveKey', c),
  clearKey: () => ipcRenderer.invoke('settings:clearKey'),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  updateSettings: patch => ipcRenderer.invoke('settings:update', patch),
  testKey: () => ipcRenderer.invoke('settings:testKey'),
  appInfo: () => ipcRenderer.invoke('app:info'),
  exportData: () => ipcRenderer.invoke('data:export'),
  importData: () => ipcRenderer.invoke('data:import'),
  importApply: () => ipcRenderer.invoke('data:importApply'),
  environments: () => ipcRenderer.invoke('envs:list'),
  selectEnvironment: e => ipcRenderer.invoke('env:select', e),
  stack: (opts = {}) => ipcRenderer.invoke('stack:profile', opts),
  panel: (id, opts = {}) => ipcRenderer.invoke('panel:load', { id, ...opts }),
  cachedPanel: (id, envId) => ipcRenderer.invoke('panel:cached', envId == null ? { id } : { id, envId }),   // cached model (or, with envId, another client's Overview summary) or null; never calls Liongard
  pageTones: () => ipcRenderer.invoke('panel:tones'),   // { page: 'act' | 'review' } from cached pages, for the side menu's dots
  refreshAll: () => ipcRenderer.invoke('client:refreshAll'),
  metricItems: o => ipcRenderer.invoke('metric:items', o),
  icons: () => ipcRenderer.invoke('icons:get'),
  setActionStatus: o => ipcRenderer.invoke('actions:setStatus', o),   // status 'accepted' also needs { approver, until: 'YYYY-MM-DD' }
  setComplianceMark: o => ipcRenderer.invoke('compliance:mark', o),
  itemHistory: (kind, key) => ipcRenderer.invoke('history:get', { kind, key }),   // kind 'action' | 'compliance' → [{ at, by, from, to, until? }]
  // Notes about the client you have open: kind 'maintenance' | 'cyberTriage' | 'aiSeats'. A plain value is kept as { v, at, by }.
  // envId (the client the page shows) is optional: with it, a note can't land on a client picked meanwhile.
  notesGet: kind => ipcRenderer.invoke('notes:get', { kind }),
  notesSet: (kind, key, value, envId) => ipcRenderer.invoke('notes:set', { kind, key, value, envId }),
  reportFault: x => ipcRenderer.invoke('faults:page', x),   // to this computer's own fault log; nothing is sent
  exportDiagnostics: () => ipcRenderer.invoke('diagnostics:export'),
  setComplianceProfile: p => ipcRenderer.invoke('compliance:profile', p),
  addRemediation: items => ipcRenderer.invoke('remediation:add', items),
  updateRemediation: o => ipcRenderer.invoke('remediation:update', o),
  onRefreshProgress: fn => { const h = (_e, p) => fn(p); ipcRenderer.on('client:progress', h); return () => ipcRenderer.removeListener('client:progress', h); },
  // Collecting a client's data: where it's got to, sent about once a second (names and counts only).
  pullStatus: () => ipcRenderer.invoke('client:pullStatus'),
  onPull: fn => { const h = (_e, p) => fn(p); ipcRenderer.on('client:pull', h); return () => ipcRenderer.removeListener('client:pull', h); },
  exportHtml: html => ipcRenderer.invoke('export:html', html),
  setMsp: m => ipcRenderer.invoke('msp:set', m),
  setCoveragePolicy: p => ipcRenderer.invoke('coverage:policy', p),
  exportPdf: o => ipcRenderer.invoke('export:pdf', o),
  exportFile: o => ipcRenderer.invoke('export:file', o),
  exportActions: o => ipcRenderer.invoke('export:actions', o),   // the Action plan as a file for a SharePoint list
  exportCsv: o => ipcRenderer.invoke('export:csv', o),
  // All clients (Command Centre): built from caches on this computer only; never calls Liongard.
  portfolioSummary: (envs, opts) => ipcRenderer.invoke('portfolio:summary', { envs, peek: !!(opts && opts.peek) }),
  setActionStatusFor: o => ipcRenderer.invoke('actions:setStatusFor', o),   // { envId, key, status, ticket, owner, approver, until, count, title }: any client, from the Risk Queue
  setReviewDates: o => ipcRenderer.invoke('qbr:dates', o),   // { envId, next?, renew? }: 'YYYY-MM-DD', or '' to clear; saved with the client's reviews
  reviewsSummary: () => ipcRenderer.invoke('portfolio:reviews'),
  portfolioSeen: () => ipcRenderer.invoke('portfolio:seen'),
  insightDetail: (envId, kind, id) => ipcRenderer.invoke('insight:detail', { envId, kind, id }),
  insightAck: (envId, id, on) => ipcRenderer.invoke('insight:ack', { envId, id, on }),
  warrantyGet: () => ipcRenderer.invoke('warranty:get'),
  warrantySet: (envId, years, hosts) => ipcRenderer.invoke('warranty:set', { envId, years, hosts }),
  standardGet: () => ipcRenderer.invoke('standard:get'),
  standardSet: rules => ipcRenderer.invoke('standard:set', { rules }),
  // Fetch all clients: Refresh all for each client that needs it, one at a time (calls Liongard, read-only). { everything: true }
  // includes clients pulled recently. Stop ends after the current client, and the next run carries on.
  fetchAllClients: o => ipcRenderer.invoke('portfolio:fetchAll', { everything: !!(o && o.everything) }),
  fetchAllPlan: () => ipcRenderer.invoke('portfolio:fetchPlan'),   // { freshHours, nightly, at, running, resume: { startedAt, done } | null, last }; no Liongard call
  stopFetchAll: () => ipcRenderer.invoke('portfolio:fetchStop'),
  fetchAllStatus: () => ipcRenderer.invoke('portfolio:fetchStatus'),
  onFetchAllProgress: fn => { const h = (_e, p) => fn(p); ipcRenderer.on('portfolio:fetch', h); return () => ipcRenderer.removeListener('portfolio:fetch', h); },
  onPortfolioProgress: fn => { const h = (_e, p) => fn(p); ipcRenderer.on('portfolio:progress', h); return () => ipcRenderer.removeListener('portfolio:progress', h); },
});

// QBR builder (src/main/qbr/index.js). Every call names the client the page shows, so a switch can't cross clients.
const qbr = channel => p => ipcRenderer.invoke(`qbr:${channel}`, p);
contextBridge.exposeInMainWorld('qbr', {
  state: qbr('state'), start: qbr('start'), save: qbr('save'), discard: qbr('discard'), finish: qbr('finish'), reopen: qbr('reopen'),
  open: qbr('open'), setup: qbr('setup'), pdf: qbr('pdf'), pptx: qbr('pptx'), fullscreen: qbr('fullscreen'),
});

// Compliance Reports (built in since 0.11.0): window.lgcr has one named function per Compliance Reports IPC channel.
// Its channels are registered in main as cr:<channel> (reports/ipc/handle.js PREFIX), because the Ops Portal already
// uses some of the same names. Keep in step with src/main/reports/ipc/handle.js CHANNELS.
const CR = 'cr:';
const clean = err => {
  const msg = String((err && err.message) || err).replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, '');
  return Promise.reject(new Error(msg));
};
const call = channel => payload => ipcRenderer.invoke(CR + channel, payload).catch(clean);
const none = channel => () => ipcRenderer.invoke(CR + channel).catch(clean);
// Subscribe to a main → renderer event; returns an unsubscribe function. The event object never reaches the page.
const on = channel => fn => { const h = (_e, p) => fn(p); ipcRenderer.on(CR + channel, h); return () => ipcRenderer.removeListener(CR + channel, h); };

contextBridge.exposeInMainWorld('lgcr', {
  conn: {
    settings: none('settings:get'),          // → { instance, env, hasKey, ready, encryption, synth, lastTest, warnings, version, packaged }
    saveKey: call('conn:saveKey'),           // { instance, accessKey, accessSecret } → { environments }
    test: none('conn:test'),                 // → { at, environments }
    clearKey: none('conn:clearKey'),         // → { ok }
  },
  env: {
    list: none('envs:list'),                 // → { items: [{ ID, Name }], truncated }
    select: call('env:select'),              // { ID, Name } → { ID, Name }
  },
  profile: {
    get: call('profile:get'),
    save: call('profile:save'),
    recommend: call('profile:recommend'),
    coverage: call('profile:coverage'),
  },
  run: {
    start: call('run:start'),
    cancel: call('run:cancel'),
    status: call('run:status'),
    onProgress: on('run:progress'),
  },
  report: {
    list: call('report:list'),
    create: call('report:create'),
    open: call('report:open'),
    save: call('report:save'),
    preview: call('report:preview'),
    preflight: call('report:preflight'),
    issue: call('report:issue'),
    correct: call('report:correct'),         // { reportId, reason } → draft v n+1 superseding the issued one (WP10)
    runAgain: call('report:runAgain'),
    diff: call('report:diff'),
    delete: call('report:delete'),
  },
  brand: {
    get: call('brand:get'),                  // { color? } → BrandView (with color: live ratios for it, nothing saved) (WP13)
    save: call('brand:save'),                // partial brand → BrandView
    pickLogo: call('brand:pickLogo'),        // { target: 'msp'|'client' } → BrandView + { canceled }; main opens the dialog
  },
  export: {
    pdf: call('export:pdf'),
    html: call('export:html'),
    csv: call('export:csv'),
  },
  data: {
    info: none('data:info'),
    retention: call('data:retention'),
    deleteClient: call('data:deleteClient'),
    deleteAll: call('data:deleteAll'),
  },
  exclusions: {
    get: none('exclusions:get'),             // → ExclusionsView (L22)
    save: call('exclusions:save'),           // { items: [{ name, reason, note? }] } → ExclusionsView
  },
  annex: {
    status: call('annex:status'),            // { reportId, version? } → { available, reason, message, frameworks, rows, names } (ipc/annex.js)
    export: call('annex:export'),            // { reportId, version?, format, pageSize?, confirmNames } → Saved | null
  },
  drift: {
    get: call('drift:get'),                  // { baseline? } → DriftView (ipc/drift.js)
    export: call('drift:export'),            // { baseline?, format, edition, pageSize?, language?, confirmNames? } → { file } | null
  },
  app: {
    about: none('app:about'),                // → AboutView (ipc/about.js): version, system, engine, packs, instance host
    copyDetails: none('app:copyDetails'),    // → { ok, text }: support details on the clipboard (no key, no client data)
    open: call('app:open'),                  // { target: 'releaseNotes'|'licences' } → { ok, message? }
    onShow: on('app:show'),                  // fn({ screen: 'about' }) when the app menu's About item is chosen
  },
});
