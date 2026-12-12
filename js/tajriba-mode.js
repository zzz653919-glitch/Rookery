// "Tajriba" (the admin's testing centre) on the player site.
//  • testNs(): set while this browser uses a test account (cookie written by the admin's "sign in as"). The browser's
//    own data (progress, settings) is then kept in a separate store, so nothing mixes with the real account's data.
//  • previewMode(): the page was opened from the testing centre (?tajriba=1), usually inside its preview frame.
// A banner says which of these applies, so the admin always knows whether they are on a test or a real account.
// Usage statistics are not sent in either case.
export const testNs = () => { try { return /(?:^|;\s*)rk_tajriba=(\d+)/.exec(document.cookie)?.[1] || null; } catch { return null; } };
export const previewMode = () => { try { return new URLSearchParams(location.search).has('tajriba'); } catch { return false; } };
export const tajribaActive = () => !!testNs() || previewMode();

export function startTajribaBanner({ net, onAuth, t, esc }) {
  let bar = null;
  const draw = () => {
    const u = net.user;
    const test = !!u?.test;
    if (!test && !previewMode()) { bar?.remove(); bar = null; document.documentElement.classList.remove('tajriba-on'); return; }
    const kind = test ? 'test' : u ? 'real' : 'guest';
    const text = kind === 'test' ? `${t('Testing mode')} · ${t('test account')} <b>${esc(u.username)}</b> — ${t('real players cannot see it')}`
      : kind === 'real' ? `${t('Testing preview')} · ${t('real account')} <b>${esc(u.username)}</b> — ${t('actions here are real')}`
        : `${t('Testing preview')} · ${t('signed out')}`;
    if (!bar) { bar = document.createElement('div'); bar.setAttribute('role', 'status'); document.body.prepend(bar); }
    bar.className = 'tajriba-bar ' + kind;
    bar.innerHTML = `<span class="dot" aria-hidden="true"></span><span class="txt">${text}</span>${window.top === window ? `<a href="/admin/#/tajriba">${t('Testing centre')}</a>` : ''}`;
    document.documentElement.classList.add('tajriba-on');
  };
  draw();
  onAuth(draw);
}
