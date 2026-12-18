// Motion: how pages come alive while browsing (css/motion.css has the looks).
// - Scroll reveals: after a page is drawn, its sections, cards, headings, table rows and pictures are marked with a
//   reveal style (rise, fade, scale, slide, clip, text) and shown as they enter the screen, a few at a time in a short
//   sequence. One IntersectionObserver for the whole app; the marks are removed again once an element has appeared,
//   so its own hover and transition styles are untouched afterwards.
// - Scroll progress (a thin emerald line at the top), a back-to-top button, smooth scrolling to in-page sections and a
//   light parallax on the home page's board (desktop with a mouse only). All from one passive scroll listener, at most
//   once per frame. Scrolling itself is never taken over: no wheel / touch handlers, no preventDefault.
// - Numbers in statistics count up the first time they are seen.
// - Page transitions: the new page fades in at once (never delayed); going Back slides it in from the other side.
// Pages with a playing board are left as they are (no reveals, no parallax), so moves, drag-and-drop and clocks are
// never touched. With reduced motion nothing moves: everything is simply shown.
import { t } from '../i18n/core.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const desktop = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 1024px)');
// pages built around a live board or an exercise: no reveals there
const BOARD_ROUTES = new Set(['computer', 'local', 'online', 'game', 'analysis', 'puzzles', 'lesson', 'openings', 'endgames', 'test', 'welcome', 'stream']);
const NO_REVEAL_IN = '.board-wrap, .board, .play-layout, .bb-board, .modal, [data-no-motion]';

// what gets revealed, and how (first match wins; an element inside one already marked is left to its parent)
const RULES = [
  ['.page-head, .home-hero > div:first-child, .cp-head', 'text'],
  ['.fx-stage, .stat, .cp-stat, .ach', 'scale'],
  ['.table tbody tr', 'slide'],
  ['.wimg, .card img.cover, .news-img', 'clip'],
  ['.fx-mode, .t-card, .wcard, .more-item, .game-row', 'rise'],
  ['.card, .wsec, .notice, .empty, section', 'rise'],
];
const SELECTOR = RULES.map(([s]) => s).join(', ');
const MAX_ROWS = 40;        // long tables: only the first rows take part, the rest just appear
const STEP = 55;            // ms between elements that appear together
const MAX_STAGGER = 8;

let io = null, mo = null, cio = null;
let route = '', view = null, mountedAt = 0, pending = new Set(), scanQueued = false;
let navBack = false;

const on = () => !reduce.matches && 'IntersectionObserver' in window;

export function startMotion() {
  const root = document.documentElement;
  root.classList.toggle('mo', on());
  reduce.addEventListener?.('change', () => { root.classList.toggle('mo', on()); if (!on()) revealAll(); });
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(onSeen, { rootMargin: '0px 0px -6% 0px', threshold: 0 });
    cio = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) { cio.unobserve(e.target); countUp(e.target); } }), { threshold: .6 });
  }
  addEventListener('beforeprint', revealAll);
  // Back / Forward: the next page slides in from the left instead of rising
  addEventListener('popstate', () => { navBack = true; });
  addEventListener('mateo:route', () => { root.dataset.navdir = navBack ? 'back' : 'fwd'; navBack = false; });
  buildChrome();
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll, { passive: true });
  // in-page links (#section) scroll smoothly instead of jumping; app links (#/page) are the router's
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="#"]:not([href^="#/"])');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const id = decodeURIComponent(a.getAttribute('href').slice(1)); const el = id && document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ behavior: reduce.matches ? 'auto' : 'smooth', block: 'start' });
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
  });
}

// A page is about to be replaced: stop watching the old one.
export function leaveView() {
  mo?.disconnect(); mo = null; pending.clear();
  io?.disconnect(); cio?.disconnect();
  view = null;
}

// A page has been drawn in `el` (route name `name`): mark what should be revealed, and keep watching for content that
// arrives later (lists loaded from the server).
export function enterView(el, name) {
  route = name; view = el; mountedAt = performance.now();
  document.documentElement.dataset.boardRoute = String(BOARD_ROUTES.has(name));
  parallaxEls = desktop.matches && !reduce.matches ? [...el.querySelectorAll('.home-hero .fx-stage')] : [];
  onScroll();
  if (BOARD_ROUTES.has(name)) return;
  if (name === 'home') el.querySelectorAll('.fx-board3d .mini-board > span > *').forEach((p, i) => p.style.setProperty('--pi', i));
  scan(el, true);
  if ('MutationObserver' in window) {
    mo = new MutationObserver((list) => {
      for (const m of list) m.addedNodes.forEach((n) => { if (n.nodeType === 1) pending.add(n); });
      if (pending.size && !scanQueued) { scanQueued = true; setTimeout(flush, 80); }
    });
    mo.observe(el, { childList: true, subtree: true });
  }
}

function flush() {
  scanQueued = false;
  if (!view) { pending.clear(); return; }
  const nodes = [...pending]; pending.clear();
  for (const n of nodes) if (n.isConnected && view.contains(n)) scan(n, false);
  onScroll(); // the page may have grown
}

// Mark the elements under `root`. On the first pass everything takes part; content that arrives later is only revealed
// when it is not on screen yet, so lists that refresh in place (live games, clocks) never flicker.
function scan(root, first) {
  if (!on() || !io) return;
  const settled = !first && performance.now() - mountedAt > 1500;
  const found = [];
  if (root.matches?.(SELECTOR)) found.push(root);
  root.querySelectorAll?.(SELECTOR).forEach((x) => found.push(x));
  // 1) choose (reads only: no style is changed while the layout is being measured)
  const picked = new Set(); let rows = 0;
  for (const el of found) {
    if (el.classList.contains('rv') || el.classList.contains('fade-in') || el.closest(NO_REVEAL_IN)) continue;
    let up = el.parentElement, inside = false;                          // its parent is revealed already
    while (up && up !== view) { if (picked.has(up) || up.classList.contains('rv')) { inside = true; break; } up = up.parentElement; }
    if (inside) continue;
    if (el.matches('.card') && el.querySelector('.table')) continue;   // a table card: its rows are revealed instead
    if (el.tagName === 'TR' && ++rows > MAX_ROWS) continue;
    if (el.tagName === 'IMG' && el.getBoundingClientRect().width < 120) continue;
    if (settled) { const r = el.getBoundingClientRect(); if (r.top < innerHeight && r.bottom > 0) continue; }
    picked.add(el);
  }
  // 2) mark
  for (const el of picked) {
    const kind = RULES.find(([s]) => el.matches(s))[1];
    el.classList.add('rv'); el.dataset.rv = kind;
    if (kind === 'text') [...el.querySelectorAll(':scope > *, :scope > div > *')].slice(0, 6).forEach((c, i) => c.style.setProperty('--rv-i', i));
    if (el.matches('tr.me, tr.rk1, .fx-mode.gold, .t-card.s-live')) el.classList.add('rv-emph');
    io.observe(el);
  }
  // statistics that count up when first seen
  root.querySelectorAll?.('.stat b, .cp-stat b, .cp-rating b, [data-count]').forEach((b) => { if (!b.dataset.counted && !b.closest(NO_REVEAL_IN)) cio?.observe(b); });
}

function onSeen(entries) {
  const show = entries.filter((e) => e.isIntersecting).map((e) => e.target)
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left);
  show.forEach((el, i) => {
    io.unobserve(el);
    const delay = Math.min(i, MAX_STAGGER) * STEP;
    el.style.setProperty('--rv-d', delay + 'ms');
    el.classList.add('rv-in'); // the hidden state has been drawn already (the observer runs after layout)
    // once it has arrived, remove every trace so the element's own styles (hover, transitions) apply again
    setTimeout(() => { el.classList.remove('rv', 'rv-in', 'rv-emph'); delete el.dataset.rv; el.style.removeProperty('--rv-d'); }, delay + 1100);
  });
}

function revealAll() {
  document.querySelectorAll('.rv').forEach((el) => { el.classList.add('rv-in'); });
  document.documentElement.classList.remove('mo');
}

// "1 234", "12,345", "1500" → counts up to it (same digit count all the way, so the width barely moves)
function countUp(el) {
  el.dataset.counted = '1';
  if (reduce.matches) return;
  const text = el.textContent.trim();
  const m = /^([+\-−]?)(\d{1,3}(?:([ ,.\u00a0\u202f])\d{3})+|\d{2,6})$/.exec(text);
  if (!m) return;
  const sep = m[3] || '', sign = m[1];
  const target = parseInt(m[2].replace(/\D/g, ''), 10);
  if (!(target >= 10)) return;
  const floor = 10 ** (String(target).length - 1);
  const from = Math.max(floor, Math.round(target * .55));
  const fmt = (n) => sign + (sep ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep) : String(n));
  const t0 = performance.now(), dur = 900;
  const step = (now) => {
    if (!el.isConnected) return;
    const k = Math.min(1, (now - t0) / dur), e = 1 - (1 - k) ** 3;
    el.textContent = k < 1 ? fmt(Math.round(from + (target - from) * e)) : text;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---- scroll progress, back-to-top, parallax ------------------------------------------------------------------------
let bar = null, topBtn = null, parallaxEls = [], ticking = false;
function buildChrome() {
  bar = document.createElement('div'); bar.className = 'mo-progress'; bar.setAttribute('aria-hidden', 'true'); bar.innerHTML = '<i></i>';
  topBtn = document.createElement('button'); topBtn.type = 'button'; topBtn.className = 'mo-top';
  topBtn.setAttribute('aria-label', t('Back to top')); topBtn.title = t('Back to top');
  topBtn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  topBtn.onclick = () => {
    scrollTo({ top: 0, behavior: reduce.matches ? 'auto' : 'smooth' });
    document.getElementById('view')?.focus({ preventScroll: true });
  };
  document.body.append(bar, topBtn);
}
function onScroll() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    const y = scrollY, max = document.documentElement.scrollHeight - innerHeight;
    const board = BOARD_ROUTES.has(route);
    const long = max > innerHeight * .35 && !board;
    bar.classList.toggle('on', long);
    if (long) bar.firstChild.style.transform = `scaleX(${Math.min(1, Math.max(0, y / max)).toFixed(4)})`;
    const showTop = !board && y > innerHeight * 1.2;
    if (topBtn.classList.contains('on') !== showTop) topBtn.classList.toggle('on', showTop);
    for (const el of parallaxEls) {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) continue;
      el.style.translate = `0 ${(-y * .06).toFixed(1)}px`;
    }
  });
}
