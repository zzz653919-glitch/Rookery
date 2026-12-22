// "A new version is available". The service worker of a new release takes over in the background (sw.js); the page that
// is open keeps running the old one until it is loaded again. The player is told, and decides when: never in the middle
// of a game, never by itself. A long-open app also asks for new releases when it comes back to the front.
import { t } from '../i18n/core.js';
import { icon } from '../ui/icons.js';

const BUSY = new Set(['computer', 'local', 'game', 'online', 'puzzles', 'lesson', 'endgames', 'openings', 'analysis', 'test']);
const EVERY = 30 * 60000;
let ready = false, later = false;

function show() {
  if (!ready || later || document.getElementById('update-bar') || BUSY.has(document.body.dataset.route)) return;
  const bar = document.createElement('div');
  bar.id = 'update-bar'; bar.setAttribute('role', 'status');
  bar.innerHTML = `<span class="ub-mark" aria-hidden="true">${icon('refresh', 20)}</span><div><b>${t('A new version of Mateo is ready')}</b><span>${t('Your progress is saved.')}</span></div>
    <button class="btn primary sm" type="button" data-now>${t('Update')}</button><button class="btn ghost sm" type="button" data-later>${t('Later')}</button>`;
  bar.querySelector('[data-now]').onclick = (e) => { e.currentTarget.disabled = true; bar.classList.add('go'); location.reload(); };
  bar.querySelector('[data-later]').onclick = () => { later = true; bar.remove(); };
  document.body.appendChild(bar);
}

// `register` registers the worker of the newest release (js/app.js). `hadCopy`: this page was served by an earlier copy.
export function watchUpdates(register) {
  if (!('serviceWorker' in navigator)) return;
  let hadCopy = !!navigator.serviceWorker.controller, last = Date.now();
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadCopy) { ready = true; later = false; show(); } hadCopy = true; });
  addEventListener('mateo:route', () => setTimeout(() => { if (BUSY.has(document.body.dataset.route)) document.getElementById('update-bar')?.remove(); else show(); }, 900));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > EVERY) { last = Date.now(); register(); } });
}
