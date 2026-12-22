// Mateo app shell: layout, page router (real addresses: /uz/play, see url.js), theme, offline status.
import { store, currentStreak } from './store.js';
import { icon, LOGO } from './ui/icons.js';
import { $, $$, esc, toast, modal } from './ui/dom.js';
import { engineClient } from './engine-client.js';
import { loadRemoteContent, remote } from './content.js';
import { net, onAuth, loadSession, prefetchSession, logout, get, isOffline, serverSeen, onConnection, watchConnection, checkConnection } from './net.js';
import { connect, reconnect, onNotify } from './realtime.js';
import { startSocial, onSocial } from './social.js';
import { startSync, reconcileLevel, syncNow, syncPending, onSyncState } from './sync.js';
import { localGamesCount } from './local-games.js';
import { startNative } from './push.js';
import { startSiteTheme, prefetchSiteTheme } from './site-theme.js';
import { openAuth, showAuthPrompt } from './auth-ui.js';
import { avatarHtml, flag } from './ui/user.js';
import { installErrorReporting, track } from './telemetry.js';
import { t, tn, LANGS, getLang } from './i18n/core.js';
import { initLanguage, earlyLanguage, reconcileLanguage, changeLanguage } from './i18n/runtime.js';
import { applyBundledTranslations, preloadBundledTranslations } from './i18n/content-runtime.js';
import { go, appPath, startRouter } from './url.js';
import { routeMeta } from './page-meta.js';
import { startMotion, enterView, leaveView } from './ui/motion.js';
import { startInstall } from './install/state.js';
import { watchUpdates } from './install/updates.js';

// labels are English dictionary keys, translated where they are displayed
const NAV = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'play', label: 'Play', icon: 'play', main: true },
  { id: 'puzzles', label: 'Puzzles', icon: 'puzzle', main: true },
  { id: 'learn', label: 'Learn', icon: 'book', main: true },
  { id: 'world', label: 'Chess World', icon: 'globe' },
  { id: 'watch', label: 'Watch', icon: 'eye' },
  { id: 'tournaments', label: 'Tournaments', icon: 'trophy' },
  { id: 'leaderboard', label: 'Leaderboards', icon: 'crown' },
  { id: 'library', label: 'Game Library', icon: 'book' },
  { id: 'friends', label: 'Friends', icon: 'users', badge: 'friends' },
  { id: 'profile', label: 'Profile', icon: 'user' },
  { id: 'settings', label: 'Settings', icon: 'gear' },
];
const langSelect = (id) => `<select class="lang-select" id="${id}" aria-label="${t('Language')}">${LANGS.map((l) => `<option value="${l.id}" ${getLang() === l.id ? 'selected' : ''}>${l.short} · ${l.name}</option>`).join('')}</select>`;

const VIEWS = {
  home: () => import('./views/home.js'),
  play: () => import('./views/play-hub.js'),
  computer: () => import('./views/play.js'),
  local: () => import('./views/local.js'),
  online: () => import('./views/online.js'),
  game: () => import('./views/game.js'),
  watch: () => import('./views/watch.js'),
  world: () => import('./views/world.js'),
  news: () => import('./views/news.js'),
  tournaments: () => import('./views/tournaments.js'),
  leaderboard: () => import('./views/leaderboard.js'),
  library: () => import('./views/library.js'),
  friends: () => import('./views/friends.js'),
  profile: () => import('./views/profile.js'),
  openings: () => import('./views/openings.js'),
  endgames: () => import('./views/endgames.js'),
  analysis: () => import('./views/analysis.js'),
  learn: () => import('./views/learn.js'),
  lesson: () => import('./views/lesson.js'),
  puzzles: () => import('./views/puzzles.js'),
  progress: () => import('./views/progress.js'),
  settings: () => import('./views/settings.js'),
  download: () => import('./views/download.js'),
  welcome: () => import('./views/welcome.js'),
  test: () => import('./views/placement.js'),
};
const FOCUS_ROUTES = new Set(['welcome', 'test']);
// Pages that work without a connection (they run on this device). Every other page needs the server: while offline it
// shows a short "needs the internet" card instead of a broken page, and opens by itself when the connection is back.
const OFFLINE_VIEWS = new Set(['home', 'welcome', 'test', 'play', 'computer', 'local', 'puzzles', 'learn', 'lesson', 'openings', 'endgames', 'analysis', 'library', 'progress', 'settings', 'download']);
// Pages left alone when the connection comes back (a game or an exercise in progress); the others are drawn again
// with the server's data.
const KEEP_ON_RECONNECT = new Set(['computer', 'local', 'analysis', 'puzzles', 'openings', 'endgames', 'test', 'welcome', 'game', 'stream']);
// view name → which sidebar item is highlighted
const NAV_OF = { news: 'world', computer: 'play', local: 'play', online: 'play', game: 'play', lesson: 'learn', openings: 'learn', endgames: 'learn', progress: 'profile', analysis: 'learn' };

let cleanup = null;
let navToken = 0;
const appEl = () => document.getElementById('app');

export function navigate(path, opts) { go(path, opts); }

export function parseRoute() {
  const raw = appPath();
  const parts = raw.split('?')[0].split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  let name = parts[0] || 'home';
  const sub = parts[1];
  if (name === 'learn' && sub) return { name: 'lesson', params: { id: sub }, nav: 'learn' };
  if (name === 'puzzles' && sub) return { name: 'puzzles', params: { mode: sub }, nav: 'puzzles' };
  if (name === 'play' && ['computer', 'local', 'online'].includes(sub)) return { name: sub, params: { mode: parts[2] }, nav: 'play' };
  if (name === 'play' && sub === 'friend') return { name: 'online', params: { mode: 'friend' }, nav: 'play' };
  if (name === 'world') return { name, params: { page: sub || 'hub', id: parts[2] }, nav: 'world' };
  if (['game', 'news', 'tournaments', 'profile', 'endgames', 'openings', 'library'].includes(name)) return { name, params: { id: sub, name: sub, rest: parts.slice(2) }, nav: NAV_OF[name] || name };
  if (!VIEWS[name]) return { name: 'home', params: {}, nav: 'home' };
  return { name, params: { id: sub }, nav: NAV_OF[name] || name };
}

const userCard = () => {
  if (!net.available) return `<div class="user-card offline">${icon('wifioff', 18)}<div><b>${t('Offline mode')}</b><small>${isOffline() ? t('Online features need the internet') : t('Online features need the Mateo server')}</small></div></div>`;
  if (!net.user) return `<div class="user-card guest"><div class="row"><button class="btn primary sm grow" id="btn-signin" type="button">${t('Sign in')}</button><button class="btn sm grow" id="btn-signup" type="button">${t('Sign up')}</button></div></div>`;
  const r = net.ratings; const best = r ? Math.max(r.bullet.rating, r.blitz.rating, r.rapid.rating, r.classical.rating) : 1200;
  return `<a class="user-card me" href="#/profile" title="${t('Profile')}">${avatarHtml(net.user, 40)}<div><b>${esc(net.user.username)}</b><small>${flag(net.user.country)} ${t('Rating')} ${best}</small></div></a>`;
};

function bindUserCard() {
  $('#btn-signin') && ($('#btn-signin').onclick = () => openAuth('login'));
  $('#btn-signup') && ($('#btn-signup').onclick = () => openAuth('register'));
  const box = $('#user-box'); if (!box) return;
  const out = document.getElementById('btn-signout'); if (out) out.onclick = async () => { await logout(); navigate('/home'); };
}
function renderUser() {
  const box = $('#user-box'); if (box) { box.innerHTML = userCard() + (net.user ? `<button class="btn ghost sm block" id="btn-signout" type="button">${icon('x', 16)} ${t('Sign out')}</button>` : ''); bindUserCard(); }
  const top = $('#top-user'); if (top) { top.innerHTML = net.available ? (net.user ? `<a href="#/profile" class="top-avatar" aria-label="${t('Profile')}">${avatarHtml(net.user, 34)}</a>` : `<button class="btn primary sm" id="btn-signin-m" type="button">${t('Sign in')}</button>`) : ''; $('#btn-signin-m') && ($('#btn-signin-m').onclick = () => openAuth('login')); }
  updateBadges();
}

let badges = { friends: 0 };
async function pollBadges() {
  if (!net.user) { badges = { friends: 0 }; updateBadges(); return; }
  try { const n = await get('/api/me/notifications'); badges.friends = n.friendRequests + n.challenges; } catch { /* offline */ }
  updateBadges();
}
function updateBadges() {
  $$('[data-badge]').forEach((el) => {
    const n = badges[el.dataset.badge] || 0, before = +el.dataset.n || 0;
    el.textContent = n > 9 ? '9+' : String(n); el.hidden = !n; el.dataset.n = n;
    // a new request or challenge arrived: the badge gives one small bounce
    if (n > before) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  });
}

function moreSheet() {
  const m = modal(`<h2>${t('Menu')}</h2><div class="more-grid">${NAV.filter((n) => !n.main && n.id !== 'home').map((n) => `<a class="more-item" href="#/${n.id}" data-close>${icon(n.icon, 24)}<span>${t(n.label)}</span></a>`).join('')}</div>
    ${downloadLink('block dl-sheet')}
    <div class="row spread" style="margin-top:14px">${langSelect('lang-sel-sheet')}<button class="btn" id="sheet-theme" type="button"></button></div>`);
  m.el.querySelectorAll('[data-close], [data-install]').forEach((a) => a.addEventListener('click', () => m.close()));
  const tb = m.el.querySelector('#sheet-theme'); const dark = store.get('settings').theme === 'dark';
  tb.innerHTML = `${icon(dark ? 'sun' : 'moon', 18)} ${dark ? t('Light theme') : t('Dark theme')}`; tb.onclick = async () => { await toggleTheme(); m.close(); };
  m.el.querySelector('#lang-sel-sheet').onchange = (e) => changeLanguage(e.target.value);
}

// Phones and small tablets: the sidebar becomes a drawer opened from the top bar's menu button.
const LOGO_TOP = LOGO.replace('id="lg"', 'id="lg-top"').replace('url(#lg)', 'url(#lg-top)'); // unique gradient id: the sidebar copy may be hidden
function setDrawer(open) {
  document.body.classList.toggle('nav-open', open);
  const btn = $('#menu-btn'), scrim = $('#nav-scrim'), side = $('#sidebar');
  if (btn) { btn.setAttribute('aria-expanded', String(open)); btn.innerHTML = icon(open ? 'x' : 'menu', 22); btn.setAttribute('aria-label', open ? t('Close menu') : t('Menu')); }
  if (scrim) scrim.hidden = !open;
  if (open) side?.querySelector('.nav a, a, button')?.focus({ preventScroll: true });
}

// The Admin links are shown only while this browser holds a valid administrator session, as the server reports it
// (GET /api/admin/session checks the HttpOnly admin cookie and that its owner is ADMIN_EMAIL). Nothing on the page can
// switch them on; and hiding them is only cosmetic: every /api/admin endpoint is protected on the server.
let adminCheckedAt = 0;
async function refreshAdminLinks(force = false) {
  const links = document.querySelectorAll('.admin-link');
  if (!links.length) return;
  if (!net.available) { links.forEach((a) => { a.hidden = true; }); return; }
  if (!force && Date.now() - adminCheckedAt < 30000) return;
  adminCheckedAt = Date.now();
  let admin = false;
  try { admin = (await get('/api/admin/session')).authenticated === true; } catch { admin = false; }
  document.querySelectorAll('.admin-link').forEach((a) => { a.hidden = !admin; });
}

// The Download button: a link to /download that opens the install window in place (js/ui/install.js, loaded when used).
const downloadLink = (cls = '', short = false) => `<a class="btn dl-btn ${cls}" href="#/download" data-install ${short ? `aria-label="${t('Download app')}" title="${t('Download app')}"` : ''}><span class="dl-ic" aria-hidden="true"><i></i>${icon('download', 18)}</span>${short ? '' : `<span class="dl-t">${t('Download app')}</span>`}</a>`;
function bindDownload() {
  document.addEventListener('click', async (e) => {
    const a = e.target.closest?.('[data-install]');
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (parseRoute().name === 'download') { setDrawer(false); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (a.classList.contains('is-busy')) return;
    a.classList.add('is-busy'); a.setAttribute('aria-busy', 'true');
    try { await (await import('./ui/install.js')).openInstaller(); } catch (err) { console.warn(err); navigate('/download'); } finally { a.classList.remove('is-busy'); a.removeAttribute('aria-busy'); }
  });
}
const siteFooter = () => `<footer class="site-foot" id="site-foot"><div class="sf-rank" aria-hidden="true"></div><div class="sf-in">
      <a class="sf-brand" href="#/home">${LOGO.replace('id="lg"', 'id="lg-foot"').replace('url(#lg)', 'url(#lg-foot)')}<span><b>Mateo</b><small>${t('Chess platform')}</small></span></a>
      <nav aria-label="${t('Footer')}">${['play', 'learn', 'puzzles', 'world', 'leaderboard'].map((id) => NAV.find((n) => n.id === id)).map((n) => `<a href="#/${n.id}">${t(n.label)}</a>`).join('')}</nav>
      <div class="sf-app"><small>${t('Phone, tablet, computer')}</small>${downloadLink()}</div></div></footer>`;

function buildShell() {
  const app = appEl();
  app.hidden = false;
  const item = (n, size) => `<a href="#/${n.id}" data-nav="${n.id}">${icon(n.icon, size)}<span>${t(n.label)}</span>${n.badge ? `<i class="nav-badge" data-badge="${n.badge}" hidden></i>` : ''}</a>`;
  app.innerHTML = `
    <aside class="sidebar" id="sidebar" aria-label="${t('Main')}">
      <a class="brand" href="#/home" aria-label="${t('Mateo home')}">${LOGO}<div><div class="brand-name">Mateo</div><div class="brand-sub">${t('Chess platform')}</div></div></a>
      <a class="btn primary lg block play-cta" href="#/play">${icon('play', 20)} ${t('Play chess')}</a>
      ${downloadLink('block dl-side')}
      <nav class="nav" aria-label="${t('Primary')}">${NAV.map((n) => item(n, 20)).join('')}</nav>
      <div class="sidebar-foot">
        <div id="user-box"></div>
        <div class="streak-chip" id="streak-chip">${icon('flame', 22)}<div><span id="streak-n">0</span><small id="streak-sub">${t('Learn something today')}</small></div></div>
        <a class="btn sm block admin-link" href="/admin/" id="admin-link" hidden>${icon('lock', 16)} ${t('Admin')}</a>
        <div class="row foot-tools">${langSelect('lang-sel')}<button class="theme-toggle" id="theme-btn" type="button"></button></div>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="btn icon-btn ghost menu-btn" id="menu-btn" type="button" aria-label="${t('Menu')}" aria-controls="sidebar" aria-expanded="false">${icon('menu', 22)}</button>
        <a class="brand" href="#/home">${LOGO_TOP}<div class="brand-name">Mateo</div></a>
        <div class="grow"></div>
        <a class="btn sm ghost admin-link" href="/admin/" hidden>${t('Admin')}</a>
        ${downloadLink('icon-btn ghost dl-top', true)}
        <div id="top-user"></div>
        <button class="btn icon-btn ghost" id="theme-btn-m" type="button" aria-label="${t('Switch theme')}"></button>
      </header>
      <main id="view" tabindex="-1"></main>
      ${siteFooter()}
    </div>
    <div class="nav-scrim" id="nav-scrim" hidden></div>
    <nav class="bottomnav" aria-label="${t('Primary mobile')}">
      ${NAV.filter((n) => n.id === 'home' || n.main).map((n) => item(n, 22)).join('')}
      <button type="button" id="more-btn" data-nav="more">${icon('menu', 22)}<span>${t('More')}</span><i class="nav-badge" data-badge="friends" hidden></i></button>
    </nav>`;
  bindDownload();
  $('#theme-btn').onclick = $('#theme-btn-m').onclick = toggleTheme;
  $('#lang-sel').onchange = (e) => changeLanguage(e.target.value);
  $('#more-btn').onclick = moreSheet;
  $('#menu-btn').onclick = () => setDrawer(!document.body.classList.contains('nav-open'));
  $('#nav-scrim').onclick = () => setDrawer(false);
  $('#sidebar').addEventListener('click', (e) => { if (e.target.closest('a[href]')) setDrawer(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('nav-open')) { setDrawer(false); $('#menu-btn').focus(); } });
  matchMedia('(min-width: 901px)').addEventListener('change', (e) => { if (e.matches) setDrawer(false); });
  updateThemeButtons();
  updateStreak();
  renderUser();
  onAuth(() => { renderUser(); pollBadges(); refreshAdminLinks(); });
  refreshAdminLinks();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAdminLinks(); });
  onNotify((m) => { if (m.kind === 'challenge') toast(t('{name} challenged you to a game', { name: m.from }), 'good'); pollBadges(); });
  onSocial((s, news) => { if (news.length) pollBadges(); });
  setInterval(pollBadges, 45000);
  store.onChange((k) => { if (k === 'activity') updateStreak(); if (k === 'settings') applyTheme(); }); // settings can also arrive from another device
}

export function applyTheme() {
  const theme = store.get('settings').theme;
  document.documentElement.setAttribute('data-theme', theme);
  try { localStorage.setItem('rookery:theme-hint', theme); } catch { /* ignore */ }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0c1311' : '#f5f2ea');
  updateThemeButtons();
}

function updateThemeButtons() {
  const dark = store.get('settings').theme === 'dark';
  const b = $('#theme-btn'), m = $('#theme-btn-m');
  if (b) b.innerHTML = `${icon(dark ? 'sun' : 'moon', 18)}<span>${dark ? t('Light theme') : t('Dark theme')}</span>`;
  if (m) m.innerHTML = icon(dark ? 'sun' : 'moon', 20);
}

async function toggleTheme() {
  const s = { ...store.get('settings') };
  s.theme = s.theme === 'dark' ? 'light' : 'dark';
  await store.set('settings', s);
  applyTheme();
}

function updateStreak() {
  const n = currentStreak();
  const el = $('#streak-n');
  if (!el) return;
  el.textContent = tn(n, '{n} day streak|{n} day streak');
  $('#streak-sub').textContent = n ? t('Keep it going!') : t('Learn something today');
}

// ---- offline mode ----------------------------------------------------------------------------------------------
// A slim bar at the top says the app is offline (and whether changes wait to be synced); tapping it lists what works
// without the internet. When the connection is back the bar turns green while the data syncs, then disappears.
let netBarTimer = null;
function netBar() {
  let bar = document.getElementById('offline-bar');
  if (!bar) {
    bar = document.createElement('button'); bar.id = 'offline-bar'; bar.type = 'button'; bar.setAttribute('role', 'status'); bar.setAttribute('aria-live', 'polite'); bar.hidden = true;
    bar.onclick = () => { if (isOffline()) offlineSheet(); };
    document.body.appendChild(bar);
  }
  return bar;
}
const showBar = (bar, on) => { bar.hidden = !on; document.documentElement.toggleAttribute('data-netbar', on); };
function syncOffline() {
  const off = isOffline();
  document.documentElement.toggleAttribute('data-offline', off);
  const bar = netBar();
  if (off) {
    clearTimeout(netBarTimer);
    showBar(bar, true); bar.dataset.state = 'off';
    const note = net.user && syncPending() ? t('Will sync when the internet is back') : t('You are working offline');
    bar.innerHTML = `${icon('wifioff', 15)}<b>${t('No internet connection')}</b><span>${note}</span><u>${t('Details')}</u>`;
  } else if (bar.dataset.state === 'off') { showBar(bar, false); bar.dataset.state = ''; }
}
// state: 'syncing' | 'synced' | 'failed' | 'online' (connection back, nothing to sync)
function showOnlineBar(state) {
  if (isOffline()) return;
  const bar = netBar();
  clearTimeout(netBarTimer);
  document.documentElement.removeAttribute('data-offline');
  const text = { syncing: t('Syncing…'), synced: t('Synced'), failed: t('Sync failed — will try again'), online: '' }[state] || '';
  showBar(bar, true); bar.dataset.state = state === 'failed' ? 'warn' : 'on';
  bar.innerHTML = `${icon(state === 'syncing' ? 'refresh' : 'check', 15)}<b>${t('Back online')}</b>${text ? `<span>${text}</span>` : ''}`;
  if (state !== 'syncing') netBarTimer = setTimeout(() => { if (!isOffline()) { showBar(bar, false); bar.dataset.state = ''; } }, state === 'failed' ? 6000 : 3000);
}
function offlineSheet() {
  const saved = (store.get('games') || []).length + localGamesCount();
  const ok = [['cpu', t('Play the computer'), '#/play/computer'], ['users', t('Two players, one device'), '#/play/local'], ['puzzle', t('Puzzles'), '#/puzzles'], ['target', t('Analysis board'), '#/analysis'], ['book', t('Saved games'), '#/library?source=computer'], ['gear', t('Settings'), '#/settings']];
  const no = [t('Online play'), t('Friends and online players'), t('Tournaments'), t('Leaderboards and ratings'), t('Live games and broadcasts'), t('Sign in and registration'), t('Lessons')];
  const m = modal(`<div class="offline-sheet"><div class="os-head">${icon('wifioff', 22)}<div><h2>${t('No internet connection')}</h2><p>${t('You are working offline')}</p></div></div>
    ${saved ? `<p class="os-note">${icon('book', 16)} ${t('Saved games are available')} · ${t('{n} games', { n: saved })}</p>` : ''}
    ${net.user && syncPending() ? `<p class="os-note">${icon('refresh', 16)} ${t('Will sync when the internet is back')}</p>` : ''}
    <h3>${t('Works offline')}</h3><div class="os-list">${ok.map(([ic, l, href]) => `<a href="${href}" data-close>${icon(ic, 18)}<span>${esc(l)}</span></a>`).join('')}</div>
    <h3>${t('Needs the internet')}</h3><ul class="os-off">${no.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    <div class="btn-row"><button class="btn primary" id="os-retry" type="button">${icon('refresh', 16)} ${t('Check the connection')}</button><button class="btn ghost" type="button" data-close>${t('Close')}</button></div></div>`);
  m.el.querySelectorAll('[data-close]').forEach((a) => a.addEventListener('click', () => m.close()));
  m.el.querySelector('#os-retry').onclick = async (e) => { e.currentTarget.disabled = true; const ok2 = await checkConnection(); if (ok2) m.close(); else { e.currentTarget.disabled = false; toast(t('Still no connection'), 'bad'); } };
}
// shown instead of a page that needs the server
function offlinePage() {
  return `<div class="empty offline-page"><div class="big">📡</div><h3>${t('This page needs an internet connection')}</h3>
    <p>${t('It opens by itself as soon as the connection is back. Meanwhile you can play the computer, solve puzzles and review your saved games.')}</p>
    <div class="btn-row" style="justify-content:center"><button class="btn primary" type="button" data-net-retry>${icon('refresh', 16)} ${t('Try again')}</button><a class="btn" href="#/play/computer">${t('Play the computer')}</a><a class="btn" href="#/puzzles">${t('Puzzles')}</a><a class="btn ghost" href="#/library?source=computer">${t('Saved games')}</a></div></div>`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('[data-net-retry]'); if (!b) return;
  b.disabled = true; if (!(await checkConnection())) { b.disabled = false; toast(t('Still no connection'), 'bad'); }
});

// Online features (live updates, account sync, friends) start once, at start-up or when an app that opened offline
// meets the server for the first time.
let onlineStarted = false;
function startOnline() {
  if (onlineStarted) return;
  onlineStarted = true;
  connect(); startSync(); startSocial();
  let uid = net.user?.id ?? null;
  onAuth(() => { const n = net.user?.id ?? null; if (n !== uid) { uid = n; reconnect(); } });
}
let levelHook = false;
async function startLevelSync() {
  await reconcileLevel();
  if (levelHook) return;
  levelHook = true;
  onAuth(async () => {
    if (!net.user) return;
    const before = !!store.get('profile').onboarded;
    const done = await reconcileLevel();
    if (!before && done && (FOCUS_ROUTES.has(parseRoute().name) || parseRoute().name === 'home')) navigate('/home', { replace: true }); // signed in to an account that already has a level
  });
}
// The connection is back: no page reload (a game in progress stays as it is). The session is asked for again, live
// updates reconnect, pages that needed the server are drawn again, and what was done offline is synced.
let reconnecting = false;
async function backOnline() {
  if (reconnecting) return;
  reconnecting = true;
  try {
    const first = !net.available;
    if (first) { remote.available = true; remote.down = false; } // the app opened offline: the server is there after all
    await loadSession();
    if (!net.available || isOffline()) { syncOffline(); return; }
    if (first) { await startLevelSync(); startOnline(); } else reconnect();
    renderUser(); pollBadges(); refreshAdminLinks(true);
    const r = parseRoute();
    if (!KEEP_ON_RECONNECT.has(r.name) && !FOCUS_ROUTES.has(r.name)) route();
    if (!net.user) { showOnlineBar('online'); return; }
    showOnlineBar('syncing');
    const res = await syncNow();
    showOnlineBar(res === false ? 'failed' : 'synced');
  } finally { reconnecting = false; }
}
function wentOffline() {
  syncOffline();
  renderUser();
}

async function route() {
  const token = ++navToken;
  const r = parseRoute();
  const profile = store.get('profile');
  // A visitor who has never chosen a level (in this browser or on their account) sees the level step on the home page,
  // at the home page's own address. Other pages open directly, so shared links (a lesson, a game) and search results
  // show what they promise.
  if (!profile.onboarded && !net.user?.onboarded && r.name === 'home') { r.name = 'welcome'; r.params = {}; }

  const app = appEl();
  const focus = FOCUS_ROUTES.has(r.name);
  app.classList.toggle('focus', focus);
  const sidebar = $('.sidebar'), topbar = $('.topbar'), bottom = $('.bottomnav');
  [sidebar, topbar, bottom].forEach((el) => { if (el) el.style.display = focus ? 'none' : ''; });
  app.style.gridTemplateColumns = focus ? '1fr' : '';

  setDrawer(false);
  const mount = $('#view');
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  leaveView();
  // placeholder while the page's code loads: shown only if that takes a moment (css/motion.css), shaped like a page
  mount.innerHTML = `<div class="view"><div class="view-loading" role="status"><div class="row" style="justify-content:center;padding:28px 0 18px;color:var(--muted)"><span class="spinner"></span><span>${t('Loading')}<span class="dots"></span></span></div><div class="sk-page" aria-hidden="true"><div class="skeleton sk-title"></div><div class="skeleton sk-line"></div><div class="sk-grid"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div></div></div></div>`;
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === r.nav));
  const navLabel = NAV.find((n) => n.id === r.nav)?.label;
  routeMeta(r.name, appPath(), navLabel && t(navLabel));
  document.body.dataset.route = r.name;

  try {
    if (isOffline() && !OFFLINE_VIEWS.has(r.name)) {
      const view = document.createElement('div'); view.className = 'view';
      view.innerHTML = offlinePage(); mount.innerHTML = ''; mount.appendChild(view);
      window.scrollTo({ top: 0 });
      enterView(view, 'offline');
      return;
    }
    const mod = await VIEWS[r.name]();
    if (token !== navToken) return; // a newer navigation started
    const view = document.createElement('div');
    view.className = 'view';
    mount.innerHTML = '';
    mount.appendChild(view);
    cleanup = (await mod.mount(view, { params: r.params, navigate })) || null;
    if (token !== navToken && cleanup) { cleanup(); cleanup = null; }
    window.scrollTo({ top: 0 });
    mount.focus({ preventScroll: true });
    if (token === navToken) enterView(view, r.name);
  } catch (err) {
    console.error(err);
    mount.innerHTML = `<div class="view"><div class="empty"><div class="big">⚠️</div><h3>${t('Something went wrong')}</h3><p>${esc(err.message || err)}</p><a class="btn" href="#/home">${t('Back to Home')}</a></div></div>`;
  }
}

async function registerSW() {
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  if (window.top !== window) return; // inside the admin's testing-centre preview: the real tab installs the offline copy
  try {
    // The browser only reinstalls a worker whose script changed, and sw.js stays the same between releases: the
    // release version in its address makes every new precache.json install a fresh offline copy (old one deleted).
    // Offline, the installed worker keeps serving the last copy.
    const res = await fetch('precache.json', { cache: 'no-store' }).catch(() => null);
    const version = res?.ok ? (await res.json().catch(() => ({}))).version : null;
    if (!version && navigator.serviceWorker.controller) return;
    await navigator.serviceWorker.register(version ? `sw.js?v=${encodeURIComponent(version)}` : 'sw.js');
  } catch (e) {
    console.warn('Service worker registration failed (offline install unavailable):', e);
  }
}

// The page's own view starts downloading while start-up still waits for the server, instead of after it. On the home
// address that is the level step (what a first visit shows; a returning visitor's files come from the offline cache).
function warmView() {
  try { const name = parseRoute().name; VIEWS[name === 'home' ? 'welcome' : name]?.().catch(() => {}); } catch { /* the router loads it later anyway */ }
}

async function boot() {
  // Everything start-up needs that does not depend on each other is asked for at once (a returning visitor's session and
  // today's theme too), so the first screen waits for the slowest request instead of the sum of all of them.
  const lang = earlyLanguage();
  prefetchSession();
  if (serverSeen()) prefetchSiteTheme();
  preloadBundledTranslations(lang);
  warmView();
  await Promise.all([
    initLanguage(lang),            // dictionary for the remembered / browser language, before anything is rendered
    // optional: admin-managed lessons, puzzles, themes and settings (no-op without the server). On a first visit the
    // session and theme requests start as soon as the server has answered the probe.
    loadRemoteContent({ lang, onServer: () => { prefetchSession(true); prefetchSiteTheme(); } }),
  ]);
  await store.init();              // after the content: the admin's default appearance settings become this store's defaults
  await loadSession();
  if (net.available) await startLevelSync();
  startNative(); // inside the Android / iOS / desktop app: deep links, back button, keeping notifications registered
  if (net.available) startOnline();
  if (reconcileLanguage()) { location.reload(); return; } // saved language differs from the early hint (e.g. restored backup)
  await applyBundledTranslations(getLang());
  installErrorReporting();
  try { if (!sessionStorage.getItem('rk_visit')) { sessionStorage.setItem('rk_visit', '1'); track('visit', null, getLang()); } } catch { /* storage blocked */ }
  applyTheme();
  startInstall();
  buildShell();
  startMotion();
  startSiteTheme();
  syncOffline();
  watchConnection();
  onConnection((online) => { if (online) backOnline(); else wentOffline(); });
  onSyncState(() => { if (isOffline()) syncOffline(); });
  engineClient.start();
  startRouter(route);
  await route();
  closeSplash().then(() => setTimeout(showAuthPrompt, 600));
  watchUpdates(registerSW);
  registerSW();
  if (store.mode === 'memory') toast(t('Storage is unavailable in this browser — progress will not be saved.'), 'bad');
}

// The launch screen (index.html) keeps playing while start-up runs underneath; the page is already drawn behind it. It
// closes when Mateo has finished being built (the last part, marked data-sp-end, about 4.1 s after it first shows),
// never earlier than the page is ready and never later than needed: a tap closes it at once, a hidden tab or reduced
// motion has nothing to wait for, and a stalled animation cannot hold it past ~5.5 s from launch.
function closeSplash() {
  const splash = document.getElementById('splash');
  window.__mateoSplash?.ready();
  if (!splash) return Promise.resolve();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.visibilityState === 'hidden';
  const last = splash.querySelector('[data-sp-end]');
  const built = still || !last?.getAnimations ? Promise.resolve()
    : Promise.all(last.getAnimations().map((a) => a.finished)).catch(() => {});
  const cap = Math.max(800, 5500 - performance.now());
  return new Promise((resolve) => {
    let closed = false;
    const close = () => {
      if (closed) return; closed = true;
      splash.classList.add('done');
      setTimeout(() => { splash.remove(); resolve(); }, still ? 300 : 650);
    };
    splash.addEventListener('pointerdown', close, { once: true });
    Promise.race([built, new Promise((r) => setTimeout(r, cap))]).then(close);
  });
}

boot().catch((e) => {
  console.error(e);
  if (window.__mateoSplash) window.__mateoSplash.fail(String(e?.message || e).slice(0, 160));
  else document.getElementById('splash').innerHTML = `<div class="splash-inner"><div>${t('Mateo could not start: {error}', { error: esc(e.message || e) })}</div></div>`;
});
