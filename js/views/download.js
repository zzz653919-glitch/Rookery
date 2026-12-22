// /download — the page behind the QR code: the same installer as the Download window, and what an account carries over.
import { t } from '../i18n/core.js';
import { icon } from '../ui/icons.js';
import { net } from '../net.js';
import { openAuth } from '../auth-ui.js';
import { mountInstaller, installStyles } from '../ui/install.js';

export async function mount(root) {
  await installStyles();
  const row = (ic, title, text) => `<li>${icon(ic, 22)}<div><b>${title}</b><span>${text}</span></div></li>`;
  root.innerHTML = `<div class="page-head"><div><p class="eyebrow">${t('Download')}</p><h1>${t('Mateo on all your devices')}</h1></div></div>
    <section class="card ins-page"></section>
    <section class="card stack ins-sync" aria-labelledby="h-sync"><h3 id="h-sync">${t('One account everywhere')}</h3>
      <ul>${row('user', t('Sign in with the same account'), t('A phone, a tablet and a computer all open the same profile. There is no separate account for each device.'))}
      ${row('refresh', t('Everything moves with you'), t('Online games, rating, friends, achievements, lessons and settings are kept in your account.'))}
      ${row('wifioff', t('Without internet too'), t('Puzzles and games against the computer work offline and sync later.'))}</ul>
      ${net.available && !net.user ? `<div class="btn-row"><button class="btn" type="button" id="ins-signin">${icon('user', 16)} ${t('Sign in')}</button></div>` : ''}</section>`;
  const b = root.querySelector('#ins-signin'); if (b) b.onclick = () => openAuth('login');
  return mountInstaller(root.querySelector('.ins-page'));
}
