// The Download window (and the /download page, js/views/download.js): what this device is, the one right way to get
// Mateo on it, and a QR code for the next device. What to offer is decided in js/install/device.js.
//
// Rules it keeps: a web app is always called a web app (PWA) and a store app a store app; a store button appears only
// for an app the administrator has published; there is no invented progress — while the browser installs, the window
// says so and waits for the browser's own "installed" signal.
import { modal, esc, toast } from './dom.js';
import { icon } from './icons.js';
import { t, getLang } from '../i18n/core.js';
import { pageUrl } from '../url.js';
import { osName, BROWSER_NAME, manualGuide } from '../install/device.js';
import { device, plan, appsConfig, askBrowser, onInstallChange, confirmedInstalled } from '../install/state.js';
import { qrSvg } from '../install/qr.js';

// “…” in an instruction is a button or menu item of the browser: shown in bold
const say = (s) => esc(s).replace(/“([^”]*)”/g, '<b>$1</b>');

const guides = {
  'iphone-26': () => [t('Tap “•••” next to the address bar'), t('Tap “Share”'), t('Scroll down and tap “Add to Home Screen”'), t('Leave “Open as Web App” on and tap “Add”')],
  iphone: () => [t('Tap “Share” at the bottom of the screen'), t('Scroll down and tap “Add to Home Screen”'), t('Tap “Add”')],
  ipad: () => [t('Tap “Share” at the top of the screen'), t('Choose “Add to Home Screen”'), t('Tap “Add”')],
  'open-in-safari': () => [t('Copy the link below'), t('Open “Safari” and paste the link into the address bar'), t('Press “Download app” there')],
  'android-chrome': () => [t('Tap “⋮” in the top right corner'), t('Choose “Add to Home screen”'), t('Tap “Install”')],
  'android-samsung': () => [t('Tap “☰” at the bottom of the screen'), t('Choose “Add to”, then “Home screen”'), t('Confirm with “Add”')],
  'android-firefox': () => [t('Tap “⋮” to open the menu'), t('Choose “Add app to Home screen” or “Install”'), t('Confirm with “Add”')],
  'android-other': () => [t('Open the browser menu'), t('Choose “Add to Home screen” or “Install app”'), t('No such item? Copy the link below and open it in “Chrome”')],
  'open-in-chrome': () => [t('Copy the link below'), t('Open “Chrome” and paste the link into the address bar'), t('Press “Download app” there')],
  'desktop-chrome': () => [t('Click the install icon at the right end of the address bar, or open the “⋮” menu'), t('In the menu choose “Cast, save, and share”, then “Install page as app”'), t('Click “Install”')],
  'desktop-edge': () => [t('Open the “⋯” menu in the top right corner'), t('Choose “Apps”, then “Install this site as an app”'), t('Click “Install”')],
  'mac-safari': () => [t('In the menu bar at the top open “File”'), t('Choose “Add to Dock”'), t('Click “Add”')],
  'windows-firefox': () => [t('Click the web apps icon at the right end of the address bar'), t('Add Mateo to the taskbar'), t('Open Mateo from the taskbar or the Start menu')],
  'open-in-chrome-desktop': () => [t('Copy the link below'), t('Open it in “Chrome” or “Edge”'), t('Press “Download app” there')],
};
const why = (d, guide) => (guide === 'open-in-safari' ? (d.browser === 'inapp' ? t('This page is open inside another app. On iPhone and iPad, install Mateo from Safari.') : t('On iPhone and iPad, install Mateo from Safari.'))
  : guide === 'open-in-chrome' ? t('This page is open inside another app, which cannot install Mateo. Chrome can.')
    : guide === 'open-in-chrome-desktop' ? t('This browser cannot install web apps. You can keep playing here, or install Mateo from another browser.') : '');

const deviceName = (d) => ({ ios: d.form === 'tablet' ? 'iPad' : 'iPhone', android: d.form === 'tablet' ? t('Android tablet') : t('Android phone'), windows: 'Windows', macos: 'Mac', linux: 'Linux', chromeos: 'Chromebook' }[d.os] || t('this device'));
const formName = (d) => (d.form === 'phone' ? t('Phone') : d.form === 'tablet' ? t('Tablet') : t('Computer'));
const pageLink = () => location.origin + pageUrl('/download');
const own = (kind, group) => { const v = appsConfig()?.[kind]?.[group]; return (v?.[getLang()] || v?.en || '').trim(); };

// ---- drawing: the visitor's own kind of device, with the icon landing on its screen
const ART = {
  desktop: '<svg viewBox="0 0 220 140" aria-hidden="true"><path pathLength="1" d="M34 12h152a8 8 0 0 1 8 8v90H26V20a8 8 0 0 1 8-8z"/><path pathLength="1" d="M8 110h204l-7 14a6 6 0 0 1-5 3H20a6 6 0 0 1-5-3z"/><path pathLength="1" d="M92 110q2 6 8 6h20q6 0 8-6"/></svg>',
  tablet: '<svg viewBox="0 0 170 140" aria-hidden="true"><rect pathLength="1" x="6" y="8" width="158" height="124" rx="14"/><path pathLength="1" d="M66 124h38"/><circle pathLength="1" cx="85" cy="15" r="1.6"/></svg>',
  phone: '<svg viewBox="0 0 90 170" aria-hidden="true"><rect pathLength="1" x="6" y="5" width="78" height="160" rx="16"/><path pathLength="1" d="M35 14h20"/><path pathLength="1" d="M33 157h24"/></svg>',
};
const art = (d) => `<div class="ins-art" data-form="${d.form}" aria-hidden="true">${ART[d.form]}<div class="ins-screen">${'<i></i>'.repeat(d.form === 'phone' ? 12 : d.form === 'tablet' ? 20 : 24)}<img src="icons/icon-192.png" width="64" height="64" alt=""></div></div>`;

const steps = (d, guide) => {
  const mine = own('steps', d.group).split('\n').map((x) => x.trim()).filter(Boolean);
  const list = mine.length && !guide.startsWith('open-in-') ? mine : guides[guide]();
  return `<ol class="ins-steps">${list.map((s, i) => `<li style="--i:${i}"><span class="ins-n" aria-hidden="true">${i + 1}</span><span>${say(s)}</span></li>`).join('')}</ol>`;
};
const copyBtn = (cls = '') => `<button class="btn ${cls}" type="button" data-ins="copy">${icon('link', 16)} ${t('Copy the link')}</button>`;

const kindTag = (m) => (m.kind === 'store' ? `<span class="ins-kind store">${icon('check', 14)} ${t('Native app')} · ${esc(m.store)}</span>` : `<span class="ins-kind">${icon('globe', 14)} ${t('Web app (PWA)')}</span>`);
const what = (m) => (m.kind === 'store' ? t('The official Mateo app from {store}. It is installed and updated by the store.', { store: m.store })
  : t('The Mateo website installed as an app: its own icon and window, and puzzles and games against the computer without internet. It is not a download from an app store.'));

function method(d, m, { flow = null } = {}) {
  if (m.kind === 'store') return `<a class="btn primary lg ins-go" href="${esc(m.url)}" target="_blank" rel="noopener">${icon('download', 20)} <span>${t('Open in {store}', { store: m.store })}</span></a>`;
  if (m.kind === 'browser') return `<p class="ins-why">${t('Mateo cannot be installed right now. Everything works here in the browser.')}</p>`;
  if (m.how === 'prompt') return `<button class="btn primary lg ins-go" type="button" data-ins="install">${icon('download', 20)} <span>${t('Install')}</span></button><p class="ins-small">${t('Your browser asks you to confirm.')}</p>`;
  const w = why(d, m.guide);
  return `${flow === 'dismissed' ? `<p class="ins-why">${t('Not installed. You can do it any time with these steps:')}</p>` : ''}${w ? `<p class="ins-why">${icon('info', 16)} <span>${w}</span></p>` : ''}
    ${steps(d, m.guide)}${/^open-in-|android-other/.test(m.guide) ? copyBtn('primary ins-copy') : ''}`;
}

function body(d, p, flow) {
  const title = (s) => `<h2 id="ins-title">${s}</h2>`;
  if (flow === 'installing') return `${kindTag({ kind: 'pwa' })}${title(t('Installing…'))}<div class="ins-wait" role="status"><span class="ins-hop" aria-hidden="true">${'<i></i>'.repeat(6)}</span><p>${t('Your browser is installing Mateo. This window tells you when it is done.')}</p></div>`;
  if (flow === 'unconfirmed') return `${kindTag({ kind: 'pwa' })}${title(t('Almost there'))}<p role="status">${t('The browser has not reported the end of the installation. Look for the Mateo icon on your home screen or in the list of apps.')}</p>`;
  if (flow === 'done') return `${kindTag({ kind: 'pwa' })}${title(t('Mateo is installed'))}<div class="ins-done" role="status"><svg viewBox="0 0 64 64" aria-hidden="true"><path class="sq" d="M4 4h18.7v18.7H4zM41.3 4H60v18.7H41.3zM22.7 22.7h18.6v18.6H22.7zM4 41.3h18.7V60H4zM41.3 41.3H60V60H41.3z"/><path class="l" pathLength="1" d="M13 13v37.500h18.700"/></svg><p>${opening(d)}</p></div>`;
  if (p.state === 'native') return `${title(t('You are in the Mateo app'))}<p>${t('Nothing to install here. Scan the code to open Mateo on another device.')}</p>`;
  if (p.state === 'running') return `${kindTag({ kind: 'pwa' })}${title(t('Mateo is running as an app'))}<p>${t('It is already installed on this device. Scan the code to open Mateo on another one.')}</p>`;
  if (p.state === 'installed') {
    // Chromium on a computer can start an installed web app from a link (protocol_handlers in the manifest)
    const canOpen = confirmedInstalled() && d.group === 'desktop' && p.main.kind !== 'store';
    return `${kindTag({ kind: 'pwa' })}${title(t('Mateo is already installed'))}<p id="ins-opening">${opening(d)}</p>
      ${canOpen ? `<a class="btn primary lg ins-go" href="web+mateo:open" data-ins="open">${icon('arrow', 20)} <span>${t('Open app')}</span></a>` : ''}
      ${p.main.kind === 'store' ? `<div class="ins-alt-store">${kindTag(p.main)}<p class="ins-what">${what(p.main)}</p>${method(d, p.main)}</div>` : p.main.kind === 'pwa' ? `<details class="ins-more"><summary>${t('Removed it? Install again')}</summary>${method(d, { ...p.main, how: 'guide', guide: manualGuide(d) })}</details>` : ''}`;
  }
  const note = own('notes', d.group);
  return `${p.main.kind === 'browser' ? '' : kindTag(p.main)}${title(t('Mateo for {device}', { device: deviceName(d) }))}
    ${p.main.kind === 'browser' ? '' : `<p class="ins-what">${what(p.main)}</p>`}${note ? `<p class="ins-note">${icon('info', 16)} <span>${esc(note)}</span></p>` : ''}
    ${method(d, p.main, { flow })}
    ${p.alt ? `<details class="ins-more"><summary>${t('Or install the web app (PWA)')}</summary><p class="ins-what">${what(p.alt)}</p>${method(d, p.alt)}</details>` : ''}`;
}
const opening = (d) => (d.group === 'desktop' ? t('Open it from the list of apps on your computer, or from its icon in the Dock or the taskbar.') : t('Open it with the Mateo icon on your home screen.'));

function qrBlock(d) {
  const url = pageLink();
  const inner = `<div class="ins-qr">${qrSvg(url, t('QR code: the Mateo download page'))}</div>
    <div class="ins-qr-txt"><b>${t('Another device?')}</b><span>${t('Scan the code with its camera: the page there shows the right way for that device.')}</span>
    <div class="row">${navigator.share ? `<button class="btn sm" type="button" data-ins="share">${icon('share', 16)} ${t('Share')}</button>` : ''}${copyBtn('sm')}</div></div>`;
  return d.form === 'phone' ? `<details class="ins-other"><summary>${icon('monitor', 18)} ${t('Install on another device')}</summary><div class="ins-other-in">${inner}</div></details>` : `<aside class="ins-other">${inner}</aside>`;
}

// The layout follows the device: a computer gets a lit stage beside the text, a tablet an open two-page spread, a phone
// one column with the button under the thumb. A narrow computer window uses the phone's column.
const layoutOf = (d, w = innerWidth) => (d.form === 'desktop' ? (w < 760 ? 'phone' : 'desktop') : d.form === 'tablet' ? (w < 640 ? 'phone' : 'tablet') : (w >= 760 ? 'tablet' : 'phone'));

// Draws the installer into `host` and keeps it current. Returns a clean-up function.
export function mountInstaller(host) {
  const d = device();
  let flow = null, timer = null, gone = false;
  host.innerHTML = `<div class="ins" data-form="${d.form}" data-os="${d.os}"><div class="ins-stage">${art(d)}
    <p class="ins-device"><span>${t('Your device')}</span><b>${[formName(d), osName(d), BROWSER_NAME[d.browser]].filter(Boolean).map(esc).join(' · ')}</b></p></div>
    <div class="ins-main"></div>${qrBlock(d)}</div>`;
  const root = host.firstElementChild, main = root.querySelector('.ins-main');
  const draw = () => { if (gone) return; const p = plan(); root.dataset.state = flow || p.state; root.dataset.kind = p.main.kind; main.innerHTML = body(d, p, flow); };
  const size = () => { root.dataset.layout = layoutOf(d); };
  const setFlow = (f) => { flow = f; clearTimeout(timer); draw(); };
  size(); draw();

  async function install(btn) {
    btn.classList.add('is-busy'); btn.disabled = true;
    const r = await askBrowser();
    if (gone) return;
    if (r === 'accepted') { if (flow !== 'done') { setFlow('installing'); timer = setTimeout(() => setFlow('unconfirmed'), 60000); } }
    else setFlow(r === 'dismissed' ? 'dismissed' : null);
  }
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ins]'); if (!b) return;
    const a = b.dataset.ins;
    if (a === 'install') install(b);
    else if (a === 'copy') { try { await navigator.clipboard.writeText(pageLink()); toast(t('Link copied'), 'good'); } catch { prompt(t('Copy the link'), pageLink()); } }
    else if (a === 'share') navigator.share({ title: 'Mateo', url: pageLink() }).catch(() => {});
    else if (a === 'open') setTimeout(() => { if (!gone && document.hasFocus()) main.querySelector('#ins-opening')?.classList.add('ins-look'); }, 1600); // the app did not come forward: point to its icon
  });
  const off = onInstallChange(() => { if (!flow || flow === 'dismissed') draw(); });
  const done = () => setFlow('done');
  addEventListener('mateo:installed', done); addEventListener('resize', size);
  return () => { gone = true; clearTimeout(timer); off(); removeEventListener('mateo:installed', done); removeEventListener('resize', size); };
}

// The window's own styles come with it, not with the first page.
let styles = null;
export const installStyles = () => (styles ||= new Promise((resolve) => {
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/install-window.css';
  l.onload = resolve; l.onerror = () => { styles = null; l.remove(); resolve(); };
  document.head.appendChild(l);
}));

let open = null;
export async function openInstaller() {
  if (open) return;
  open = true;
  await installStyles();
  let stop = () => {};
  const m = modal(`<button class="icon-btn ins-x" type="button" aria-label="${t('Close')}">${icon('x', 20)}</button><div class="ins-host"></div>`, { onClose: () => { stop(); open = null; } });
  m.el.classList.add('ins-dlg'); m.el.dataset.layout = layoutOf(device()); m.back.classList.add('ins-back');
  m.el.setAttribute('aria-labelledby', 'ins-title');
  stop = mountInstaller(m.el.querySelector('.ins-host'));
  m.el.querySelector('.ins-x').onclick = () => m.close();
}
