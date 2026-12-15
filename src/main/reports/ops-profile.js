// One client profile for the whole app.
// The Compliance reports profile (clients/<instance>/<envId>/profile.json, plus the frameworks chosen on S4 in
// choices.json, both sealed by the reports data key) is the single source of truth. Compliance at a glance no longer
// asks its own questions: its profile is derived here from the reports answers, with the reports recommender deciding
// which frameworks apply, so both places put the same frameworks in scope for the same client.
//
// What Compliance at a glance still keeps itself (settings.complianceProfile[envId], main.js): only its view settings,
// never profile answers: `target` (the posture target out of 10), and `extra` / `hidden` (frameworks the MSP added
// or took out with + and ×). Those are cards on that page, not answers about the client.
//
// Migration: a client with an Ops profile (industry, region, ticks) and no reports profile has its answers moved into
// the reports store the first time the profile is read. The Ops scope the MSP saw is kept: any framework it put in
// scope that the reports recommender doesn't is added (`extra`), and any the recommender adds that it didn't is
// taken out (`hidden`). The answers are then dropped from settings.complianceProfile, so there is one copy.
const R = require('./report/recommend');
const PROFILE = require('./ipc/profile');

// Reports framework (pack) id → Ops framework key. GDPR Article 32 has no card on Compliance at a glance: it is
// listed as "not on this page" rather than mapped to something else.
const PACK_TO_OPS = {
  ce: 'CE', 'ce-plus': 'CE', 'cis-ig1': 'CIS', csf: 'CSF', iso: 'ISO', pci: 'PCI', hipaa: 'HIPAA', nis2: 'NIS2',
  dora: 'DORA', e8: 'E8', popia: 'POPIA', ins: 'INS', soc2: 'SOC2', 'cmmc-l1': 'CMMCL1',
};
// Reports sector → the Ops page's industry label (display only). Defence and general business have no Ops industry.
const VERTICAL_TO_INDUSTRY = {
  healthcare: 'Healthcare', finance: 'Finance & insurance', retail: 'Retail & hospitality', publicSector: 'Public sector',
  criticalInfra: 'Energy & utilities', legal: 'Legal & professional', education: 'Education', defence: 'Other', general: 'Other',
};
// Ops industry → reports sector (migration). Manufacturing and Technology are "General business" in the reports list.
const INDUSTRY_TO_VERTICAL = {
  Healthcare: 'healthcare', 'Finance & insurance': 'finance', 'Legal & professional': 'legal', 'Retail & hospitality': 'retail',
  Manufacturing: 'general', Education: 'education', 'Public sector': 'publicSector', Technology: 'general',
  'Energy & utilities': 'criticalInfra', Other: 'general',
};
// Ops region → reports countries (migration). "European Union" names no one country, so it migrates as "Not sure"
// (the reports profile asks for the countries next time it is opened); the Ops scope is kept through extra/hidden.
const REGION_TO_COUNTRIES = { 'United States': ['US'], 'United Kingdom': ['GB'], Australia: ['AU'], 'South Africa': ['ZA'], Other: ['OTHER'] };
const REGION_LABEL = { UK: 'United Kingdom', EU: 'European Union', US: 'United States', AU: 'Australia', ZA: 'South Africa', Other: 'Other' };
const ANSWER_FIELDS = ['industry', 'region', 'cards', 'insurance', 'iso', 'fci', 'soc2'];
const INSTANCE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

// An Ops profile record that still holds answers (a legacy profile, not yet migrated).
const hasAnswers = p => !!(p && typeof p === 'object' && ANSWER_FIELDS.some(k => (typeof p[k] === 'string' ? p[k].trim() : p[k])));
// The Ops view settings of a record (what settings.complianceProfile keeps once the reports profile is the source).
const keys = a => [...new Set((Array.isArray(a) ? a : []).map(String).filter(k => /^[A-Z0-9]{2,6}$/.test(k)))];
const overlayOf = p => ({ extra: keys(p && p.extra), hidden: keys(p && p.hidden), target: p && +p.target >= 1 && +p.target <= 10 ? +p.target : 8 });

// Ops profile record (legacy answers) → reports profile answers, normalised. An unticked box is "Not sure", never "No".
function fromOps(legacy, rec) {
  const l = legacy || {};
  const certs = [l.iso && 'iso27001', l.soc2 && 'soc2'].filter(Boolean);
  const yes = v => (v ? 'yes' : 'unsure');
  return R.normaliseProfile({
    countries: REGION_TO_COUNTRIES[l.region] || 'unsure',
    vertical: INDUSTRY_TO_VERTICAL[l.industry] || 'unsure',
    cards: yes(l.cards), insurance: yes(l.insurance),
    certifications: certs.length ? certs : 'unsure',
    usFederalSupplier: yes(l.fci), dodSupplierFci: yes(l.fci),
  }, rec);
}

// Reports profile (+ S4 choices) → the Ops page's profile. Frameworks in scope: the ones chosen for this client's
// reports when there are any, otherwise what the recommender pre-selects plus every Baseline and Likely required one.
// → { industry, region, cards, insurance, iso, fci, soc2, extra, hidden, target, source: 'reports',
//     frameworks: { OPSKEY: why }, notOnPage: [{ id, name }], chosen, updatedAt }
function toOps({ profile, choices, updatedAt } = {}, loaded, overlay = {}) {
  const rec = loaded.recommend;
  const p = R.normaliseProfile(profile, rec);
  const out = R.recommend(p, { loaded, capabilities: null });
  const item = id => out.items.find(i => i.id === id || (i.pack && i.pack.id === id)) || null;
  const chosen = choices && !choices.skip && Array.isArray(choices.frameworks) && choices.frameworks.length ? choices.frameworks : null;
  const picked = chosen || [...new Set([...out.defaults, ...out.items.filter(i => i.tier === 'baseline' || i.tier === 'required').map(i => (i.pack ? i.pack.id : i.id))])];
  const frameworks = {}, notOnPage = [];
  for (const id of picked) {
    const key = PACK_TO_OPS[id], it = item(id);
    if (!key) { notOnPage.push({ id, name: (it && it.name) || ((rec.frameworks || []).find(f => f.id === id) || {}).name || id }); continue; }
    if (frameworks[key]) continue;
    frameworks[key] = chosen ? 'Chosen in Compliance reports' : it ? `${it.tierLabel} in Compliance reports` : 'Compliance reports';
  }
  const regions = R.regionsOf(p, rec) || [];
  const certs = Array.isArray(p.certifications) ? p.certifications : [];
  return {
    industry: VERTICAL_TO_INDUSTRY[p.vertical] || '',
    region: regions.map(r => REGION_LABEL[r] || r).join(' + '),
    cards: p.cards === 'yes', insurance: p.insurance === 'yes', iso: certs.includes('iso27001'), soc2: certs.includes('soc2'), fci: p.dodSupplierFci === 'yes',
    ...overlayOf(overlay),
    source: 'reports', frameworks, notOnPage, chosen: !!chosen, updatedAt: updatedAt || null,
  };
}

// The Ops frameworks a legacy profile put in scope (the rules on Compliance at a glance, then its + and ×).
function legacyScope(legacy) {
  const { RULES } = require('../panels/compliance');
  const l = legacy || {};
  const inScope = new Set(Object.keys(RULES).filter(k => RULES[k](l)));
  for (const k of keys(l.extra)) inScope.add(k);
  for (const k of keys(l.hidden)) inScope.delete(k);
  return inScope;
}

const pinOf = (instance, envId) => (typeof instance === 'string' && INSTANCE.test(instance) && Number.isInteger(envId) && envId > 0 ? { instance, envId } : null);
// The reports store can be read and written here: started, with its cipher installed and secure storage available.
function ready(ctx) {
  try { return !!(ctx && ctx.store && ctx.store.hasCipher && ctx.store.hasCipher() && (!ctx.creds || !ctx.creds.available || ctx.creds.available())); } catch { return false; }
}

// The Ops page's profile for one client. `legacy` is settings.complianceProfile[envId] (view settings, or a legacy
// profile with answers). → { store: 'reports' | 'local', profile, overlay? }
//   store 'local': the reports store isn't usable (not started, no secure storage, no instance): the Ops record is
//                  used as it is, as before.
//   overlay: set when this read migrated a legacy profile; the caller saves it as settings.complianceProfile[envId].
function resolve(ctx, { instance, envId } = {}, legacy = null) {
  const pin = pinOf(instance, envId);
  if (!pin || !ready(ctx)) return { store: 'local', profile: legacy || null };
  let loaded, rec;
  try { loaded = ctx.packs(); rec = ctx.store.read(PROFILE.fileOf(pin), null); } catch { return { store: 'local', profile: legacy || null }; }
  if (!loaded || !loaded.recommend) return { store: 'local', profile: legacy || null };
  let overlay = null;
  if ((!rec || !rec.profile) && hasAnswers(legacy)) {
    try {
      const profile = fromOps(legacy, loaded.recommend);
      const next = { instance: pin.instance, envId: pin.envId, profile, updatedAt: (ctx.now ? ctx.now() : new Date()).toISOString(), migratedFrom: 'compliance-at-a-glance',
        ...(rec && rec.language ? { language: rec.language } : {}) };
      ctx.store.write(PROFILE.fileOf(pin), next);
      rec = next;
      // Keep the scope the MSP saw: the reports recommendation, with the differences as + and ×.
      const was = legacyScope(legacy);
      const now = new Set(Object.keys(toOps({ profile }, loaded).frameworks));
      overlay = { extra: [...was].filter(k => !now.has(k)), hidden: [...now].filter(k => !was.has(k)), target: overlayOf(legacy).target };
    } catch { return { store: 'local', profile: legacy || null }; }
  }
  if (!rec || !rec.profile || rec.instance !== pin.instance || rec.envId !== pin.envId) return { store: 'reports', profile: null, ...(overlay ? { overlay } : {}) };
  let profile;
  try { profile = toOps({ profile: rec.profile, choices: PROFILE.readChoices(ctx, pin), updatedAt: rec.updatedAt }, loaded, overlay || legacy || {}); }
  catch { return { store: 'local', profile: legacy || null }; }
  return { store: 'reports', profile, ...(overlay ? { overlay } : {}) };
}

module.exports = { resolve, toOps, fromOps, legacyScope, hasAnswers, overlayOf, ready, PACK_TO_OPS, VERTICAL_TO_INDUSTRY, INDUSTRY_TO_VERTICAL, REGION_TO_COUNTRIES, ANSWER_FIELDS };
