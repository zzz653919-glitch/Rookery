// The site's navigation: five categories, their pages, and how the menu behaves.
//   computer          a card on the left: categories open and close on their own; a button turns it into a narrow
//                     column of icons (the pages of a category then appear next to its icon)
//   phone, tablet     the same menu as a drawer (app.js: setDrawer)
// The category of the current page opens by itself. What the visitor opened, closed or narrowed is remembered in this
// browser (rk_nav). Looks and movement: css/nav.css.
import { t, getLang } from '../i18n/core.js';
import { icon } from './icons.js';

// At most five categories: a new page goes into one of them (tests/navigation.test.mjs).
// Labels are English dictionary keys. `own`: the menu's own word where the dictionary uses another one for the page.
// `bar`: also in the phone's bottom bar.
export const NAV_GROUPS = [
  { id: 'main', label: 'Main', own: { ru: 'Главное' }, icon: 'coords', items: [
    { id: 'home', label: 'Home', icon: 'home', bar: true },
  ] },
  { id: 'chess', label: 'Play & Learn', icon: 'rook', open: true, items: [
    { id: 'play', label: 'Play', icon: 'play', bar: true },
    { id: 'puzzles', label: 'Puzzles', own: { uz: 'Masalalar' }, icon: 'puzzle', bar: true },
    { id: 'learn', label: 'Training', icon: 'book', bar: true },
  ] },
  { id: 'discover', label: 'Discover', icon: 'compass', items: [
    { id: 'world', label: 'Chess World', icon: 'globe' },
    { id: 'watch', label: 'Watch Live', icon: 'eye' },
    { id: 'tournaments', label: 'Tournaments', icon: 'trophy' },
    { id: 'leaderboard', label: 'Leaderboard', own: { uz: 'Liderlar jadvali', ru: 'Таблица лидеров' }, icon: 'crown' },
    { id: 'library', label: 'Game Library', own: { uz: 'Partiyalar kutubxonasi' }, icon: 'archive' },
  ] },
  { id: 'community', label: 'Community', icon: 'handshake', items: [
    { id: 'friends', label: 'Friends', icon: 'users', badge: 'friends' },
  ] },
  { id: 'account', label: 'Account', icon: 'idcard', items: [
    { id: 'profile', label: 'Profile', icon: 'user' },
    { id: 'settings', label: 'Settings', icon: 'gear' },
  ] },
];
export const NAV = NAV_GROUPS.flatMap((g) => g.items);
export const navLabel = (n) => n.own?.[getLang()] || t(n.label);
const groupOf = (navId) => NAV_GROUPS.find((g) => g.items.some((n) => n.id === navId)) || null;
const badge = (n, cls = '') => (n?.badge ? `<i class="nav-badge ${cls}" data-badge="${n.badge}" hidden></i>` : '');
export const navLink = (n, size, i = 0) => `<a href="#/${n.id}" data-nav="${n.id}" style="--i:${i}">${icon(n.icon, size)}<span>${navLabel(n)}</span>${badge(n)}</a>`;

// ---- what the visitor chose ----------------------------------------------------------------------------------------
const KEY = 'rk_nav', wide = matchMedia('(min-width: 901px)');
let pref = { open: {}, rail: false };
try { const p = JSON.parse(localStorage.getItem(KEY)); if (p && typeof p === 'object') pref = { open: p.open && typeof p.open === 'object' ? p.open : {}, rail: p.rail === true }; } catch { /* nothing saved */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch { /* storage blocked: works until the page is closed */ } };
const wanted = (g) => (typeof pref.open[g.id] === 'boolean' ? pref.open[g.id] : !!g.open);
const isRail = () => pref.rail && wide.matches;
const moves = () => document.documentElement.classList.contains('mo') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.toggleAttribute('data-rail', pref.rail); // before the first drawing: no jump on load

export const navHtml = () => `<nav class="nav" id="side-nav" aria-label="${t('Primary')}">${NAV_GROUPS.map((g) => {
  const on = wanted(g), one = g.items.length === 1 ? g.items[0] : null, b = g.items.find((n) => n.badge);
  return `<div class="nav-group ${on ? 'open' : ''}" data-group="${g.id}">
    <button class="nav-cat" type="button" aria-expanded="${on}" aria-controls="nav-g-${g.id}"><span class="nc-ic">${icon(g.icon, 18)}${one ? icon(one.icon, 20, 'nc-one') : ''}</span><span class="lbl">${navLabel(g)}</span>${badge(b, 'nc-badge')}${icon('chevron', 14, 'nc-chev')}</button>
    <div class="nav-sub" id="nav-g-${g.id}" role="group" aria-label="${navLabel(g)}" ${on ? '' : 'inert'}><div class="nav-sub-in">${g.items.map((n, i) => navLink(n, 17, i)).join('')}</div></div>
  </div>`;
}).join('')}</nav>`;
export const railButton = () => `<button class="side-toggle" id="side-toggle" type="button" aria-controls="sidebar">${icon('panel', 18)}</button>`;

// ---- categories ----------------------------------------------------------------------------------------------------
let side = null, nav = null, current, auto = null, settle = 0;
const el = (id) => nav?.querySelector(`[data-group="${id}"]`);
const isOpen = (id) => !!el(id)?.classList.contains('open');
// the glowing marker of the current page waits until the rows have stopped moving (motion.js places it)
function settled(ms) {
  nav.classList.add('is-moving'); clearTimeout(settle);
  settle = setTimeout(() => { nav.classList.remove('is-moving'); dispatchEvent(new Event('mateo:nav')); }, ms);
}
function setOpen(id, open, animate = true) {
  const g = el(id); if (!g || g.classList.contains('open') === open) return;
  const play = animate && moves() && !isRail();
  g.classList.remove('opening', 'closing');
  if (play) { void g.offsetWidth; g.classList.add(open ? 'opening' : 'closing'); }
  g.classList.toggle('open', open);
  g.querySelector('.nav-sub').inert = !open;
  if (!isRail()) g.querySelector('.nav-cat').setAttribute('aria-expanded', String(open));
  settled(play ? 380 : 0);
  clearTimeout(g._t);
  g._t = setTimeout(() => {
    g.classList.remove('opening', 'closing');
    if (!open || isRail()) return;
    const over = g.getBoundingClientRect().bottom - nav.getBoundingClientRect().bottom; // a short screen: show the opened pages
    if (over > 0) nav.scrollBy({ top: Math.min(over + 4, g.offsetTop - nav.scrollTop), behavior: moves() ? 'smooth' : 'auto' });
  }, play ? 720 : 0);
}
function toggleGroup(id) {
  const open = !isOpen(id);
  pref.open[id] = open; save();
  if (auto === id) auto = null;
  setOpen(id, open);
}

// Called on every page change: marks the page's link and its category, and opens that category.
export function setActiveNav(navId) {
  for (const a of document.querySelectorAll('[data-nav]')) {
    if (a.closest('#nav-fly') || a.dataset.nav === 'more' || !a.matches('.nav a, .bottomnav a')) continue;
    const on = a.dataset.nav === navId;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const g = groupOf(navId), first = current === undefined;
  document.getElementById('more-btn')?.classList.toggle('active', !!g && !g.items.find((n) => n.id === navId).bar);
  for (const x of NAV_GROUPS) el(x.id)?.classList.toggle('has-active', x === g);
  hideFly();
  if ((g?.id ?? null) === current) return; // the same category: if the visitor closed it, it stays closed
  current = g?.id ?? null;
  if (auto && auto !== current) { const old = NAV_GROUPS.find((x) => x.id === auto); auto = null; if (!wanted(old)) setOpen(old.id, false, !first); }
  if (g && !isOpen(g.id)) { auto = g.id; setOpen(g.id, true, !first); }
}

// The drawer opens with the current page in sight, however small the screen.
export function showCurrent() {
  const a = nav.querySelector('.nav-group.open a.active'); if (!a) return;
  const r = a.getBoundingClientRect(), box = nav.getBoundingClientRect(), over = r.bottom + 56 - box.bottom;
  if (over > 0) nav.scrollTop += over; else if (r.top < box.top) nav.scrollTop += r.top - box.top - 56;
}

// ---- icons only ----------------------------------------------------------------------------------------------------
function labelRail() {
  const rail = isRail(), b = document.getElementById('side-toggle');
  if (b) { const s = rail ? t('Expand menu') : t('Collapse menu'); b.setAttribute('aria-label', s); b.setAttribute('aria-expanded', String(!rail)); if (rail) { b.dataset.tip = s; b.removeAttribute('title'); } else { delete b.dataset.tip; b.title = s; } }
  for (const g of NAV_GROUPS) {
    const c = el(g.id)?.querySelector('.nav-cat'); if (!c) continue;
    const one = g.items.length === 1;
    if (rail && one) { c.removeAttribute('aria-expanded'); c.setAttribute('aria-label', navLabel(g.items[0])); } else { c.removeAttribute('aria-label'); c.setAttribute('aria-expanded', String(rail ? false : isOpen(g.id))); }
    if (rail && !one) c.setAttribute('aria-haspopup', 'true'); else c.removeAttribute('aria-haspopup');
  }
}
function setRail(on) {
  const main = document.querySelector('.main'), root = document.documentElement;
  const x0 = main.getBoundingClientRect().left, w0 = side.offsetWidth;
  hideFly();
  pref.rail = on; save();
  root.toggleAttribute('data-rail', on);
  labelRail();
  // The page takes its new width once; what moves is only the menu's edge and the page sliding after it.
  const dx = x0 - main.getBoundingClientRect().left, w1 = side.offsetWidth;
  if (moves() && w0 !== w1) {
    const how = { duration: 360, easing: 'cubic-bezier(.3, .9, .25, 1)' };
    side.dataset.turn = on ? 'in' : 'out';
    side.animate([{ width: w0 + 'px' }, { width: w1 + 'px' }], how);
    main.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], how);
    clearTimeout(side._t); side._t = setTimeout(() => { delete side.dataset.turn; }, 700);
  }
  settled(380);
  dispatchEvent(new Event('resize')); // everything that measures itself measures again
}

// The note next to an icon: a word for a button, the pages for a category.
let fly = null, flyFor = null, flyTimer = 0;
function hideFly(focusBack = false) {
  clearTimeout(flyTimer);
  if (!fly || fly.hidden) return;
  if (focusBack) flyFor?.focus();
  fly.hidden = true; if (flyFor?.hasAttribute('aria-haspopup')) flyFor.setAttribute('aria-expanded', 'false'); flyFor = null;
}
function showFly(a, enter = false) {
  clearTimeout(flyTimer);
  if (!isRail()) return;
  if (!fly) {
    fly = document.createElement('div'); fly.id = 'nav-fly'; fly.hidden = true;
    fly.addEventListener('pointerenter', () => clearTimeout(flyTimer));
    fly.addEventListener('pointerleave', () => laterHide());
    fly.addEventListener('click', (e) => { if (e.target.closest('a')) hideFly(); });
    fly.addEventListener('focusout', (e) => { if (e.relatedTarget && !fly.contains(e.relatedTarget) && e.relatedTarget !== flyFor) hideFly(); });
    document.body.append(fly);
  }
  if (flyFor !== a || fly.hidden) {
    hideFly();
    const g = NAV_GROUPS.find((x) => x.id === a.closest('.nav-group')?.dataset.group), list = g && g.items.length > 1;
    fly.className = list ? 'pages' : 'word'; fly.setAttribute('role', list ? 'group' : 'tooltip');
    if (list) { fly.innerHTML = `<b>${navLabel(g)}</b>${el(g.id).querySelector('.nav-sub-in').innerHTML}`; fly.setAttribute('aria-label', navLabel(g)); }
    else { fly.removeAttribute('aria-label'); fly.textContent = g ? navLabel(g.items[0]) : a.dataset.tip || a.getAttribute('aria-label') || ''; }
    fly.hidden = false; flyFor = a;
    if (list) a.setAttribute('aria-expanded', 'true');
    const r = a.getBoundingClientRect(), h = fly.offsetHeight, mid = r.top + r.height / 2, top = Math.max(8, Math.min(innerHeight - h - 8, list ? r.top - 6 : mid - h / 2));
    fly.style.left = `${side.getBoundingClientRect().right + 6}px`; fly.style.top = `${top}px`; fly.style.setProperty('--at', `${mid - top}px`);
  }
  if (enter) fly.querySelector('a')?.focus({ preventScroll: true });
}
const laterHide = () => { clearTimeout(flyTimer); flyTimer = setTimeout(hideFly, 220); };
const TIPS = '.nav-cat, [data-tip]';

export function startSidebar() {
  side = document.getElementById('sidebar'); nav = document.getElementById('side-nav');
  labelRail();
  document.getElementById('side-toggle').onclick = () => setRail(!pref.rail);
  nav.addEventListener('click', (e) => {
    const c = e.target.closest('.nav-cat'); if (!c) return;
    const id = c.closest('.nav-group').dataset.group;
    if (!isRail()) { toggleGroup(id); return; }
    const g = NAV_GROUPS.find((x) => x.id === id);
    if (g.items.length === 1) { hideFly(); el(id).querySelector('a').click(); } else showFly(c, e.detail === 0); // detail 0: the keyboard
  });
  side.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse' || !isRail()) return;
    const a = e.target.closest(TIPS);
    if (!a) { laterHide(); return; }
    if (a === flyFor) { clearTimeout(flyTimer); return; }
    clearTimeout(flyTimer); flyTimer = setTimeout(() => showFly(a), fly && !fly.hidden ? 90 : 60);
  });
  side.addEventListener('pointerleave', laterHide);
  side.addEventListener('focusin', (e) => { const a = e.target.closest(TIPS); if (a && isRail() && a.matches(':focus-visible')) showFly(a); });
  side.addEventListener('focusout', (e) => { if (!fly?.contains(e.relatedTarget)) laterHide(); });
  nav.addEventListener('scroll', () => hideFly(), { passive: true });
  document.addEventListener('pointerdown', (e) => { if (fly && !fly.hidden && !fly.contains(e.target) && !side.contains(e.target)) hideFly(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && fly && !fly.hidden) hideFly(fly.contains(document.activeElement)); });
  wide.addEventListener('change', () => { hideFly(); labelRail(); settled(0); });
}
