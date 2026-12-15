// S0 Connect (first run). Since the unified app (0.11.0) the key is entered in the Ops Portal, not here.
// History: S0 Connect (first run, and Settings › Change key). The Ops Portal's 3-step card (OP:renderer/index.html steps 1-3,
// home.js setMode), with step 3 changed to "Start your first report" (UX §2, Step 0).
//   No key:                 only this screen opens (AC-01). No demo mode.
//   Encryption unavailable: the reason is shown up front; main refuses to save the key, and says why (Screens S0).
//   Connected:              steps 1 and 2 collapse to a tick and a one-line summary; step 3 is the obvious next thing.
// The access secret is never kept in the page after the attempt, and the key never comes back from main (AC-02).
// v0.1 review B4 (security S4): the access key is masked like the secret, so it can't be read off a screen share during
// onboarding. Each field has a Show/Hide button (aria-pressed); both go back to masked after every attempt.
'use strict';

(function () {
  const { h, btn, icon, go, put } = window.App;

  // Unified app (0.11.0): the Liongard key lives in the Ops Portal (one key for the whole app). This screen no longer
  // takes a key: with none it sends the user to the Ops Portal's setup (its Settings page needs a key first, so the
  // Ops Portal home holds the connect steps); once connected it is the "You're connected" next-steps card.
  const OPS_SETUP = '../index.html';            // first run: the Ops Portal's Connect to Liongard steps
  const OPS_SETTINGS = '../settings.html#conn';  // connected: Ops Portal Settings › Connection

  async function render(view, params, nav) {
    const s = nav.settings;
    const connected = !!s.hasKey;
    if (!connected) {
      put(view, h('section', { class: 'app-setup', 'aria-labelledby': 'screenTitle' },
        h('div', { class: 'app-setup-h' }, h('h1', { id: 'screenTitle', tabindex: '-1', text: 'Connect to Liongard first' }),
          h('p', { class: 'app-lead', text: 'Compliance reports use the Liongard connection you set up in the Ops Portal. Add your instance and an access token (made by a read-only Liongard user) there, then come back here.' }),
          h('div', { class: 'app-actions' },
            btn('Connect in the Ops Portal', () => { location.href = OPS_SETUP; }, { kind: 'primary', id: 'openOpsSetup', icon: 'settings' })))));
      return;
    }
    // U9: an MSP who already has drafts or reports here isn't starting out: Home is the primary next step.
    let returning = false;
    try { returning = ((await window.lgcr.data.info()) || {}).clients.some(c => c.reports > 0); } catch {}
    if (!nav.alive()) return;
    const lastTest = s.lastTest ? ` ${s.lastTest.environments} client${s.lastTest.environments === 1 ? '' : 's'} visible when last tested, ${window.LGCR_STATUS.ageText(s.lastTest.at)}.` : '';
    const done = (title, text) => h('li', { class: 'app-step' }, h('span', { class: 'app-step-n', 'aria-hidden': 'true' }, icon('check')),
      h('div', { class: 'app-step-b' }, h('h2', { text: title }), h('p', { class: 'app-step-done', text })));
    const startBtn = btn(returning ? 'Start a new report' : 'Start your first report', () => window.App.newReport(), { kind: returning ? 'secondary' : 'primary', id: 'startFirst', icon: 'plus' });
    const homeBtn = btn('Go to Overview', () => go('home'), { kind: returning ? 'primary' : 'secondary', id: 'goHome', icon: returning ? 'home' : null });
    const step3 = h('li', { class: `app-step is-next${returning ? ' is-plain' : ''}`, id: 'step3' },
      returning ? h('span', { class: 'app-step-n', 'aria-hidden': 'true' }, icon('check')) : h('span', { class: 'app-step-n', 'aria-hidden': 'true', text: '3' }),
      h('div', { class: 'app-step-b' },
        h('h2', { text: returning ? 'Ready to work' : 'Start your first report' }),
        h('p', { class: 'app-hint', id: 'step3Help', text: returning ? 'Your drafts and issued reports are on Home. Start a new report from there or from the menu.'
          : 'Pick a client (a Liongard environment), answer a few questions about it, and the app recommends the frameworks to report on.' }),
        h('div', { class: 'app-actions' }, returning ? [homeBtn, startBtn] : [startBtn, homeBtn])));
    put(view, h('section', { class: 'app-setup is-connected', 'aria-labelledby': 'screenTitle' },
      h('div', { class: 'app-setup-h' }, h('h1', { id: 'screenTitle', tabindex: '-1', text: 'You’re connected' }),
        h('p', { class: 'app-lead', text: returning ? 'Liongard is connected, and your reports are on this computer.' : 'Liongard is connected. Next: pick a client and start a report.' })),
      h('ol', { class: 'app-setup-steps' },
        done('Your Liongard instance', s.synth ? 'Synthetic data (development only): no Liongard instance is used.' : `${s.instance}.app.liongard.com`),
        done('Access token', s.synth ? 'No key needed for synthetic data.' : `Managed in Ops Portal Settings.${lastTest}`),
        step3),
      s.synth ? null : h('div', { class: 'app-setup-h' }, h('div', { class: 'app-actions' }, btn('Open Ops Portal Settings', () => { location.href = OPS_SETTINGS; }, { id: 'openOpsSettings', icon: 'settings' })))));
  }

  window.App.register('connect', { title: 'Connect to Liongard', needs: 'none', render });
})();
