// Mateo motion system. css/motion.css holds the looks and the shared tokens (durations, easings, stagger); this file
// decides WHEN things move. It is an orchestrator, not an animation library: it only sets classes, data attributes and
// a few custom properties, and the browser animates transform / opacity / clip-path / mask.
//
// Construction language (shared with the launch screen): nothing simply fades in. Each kind of element is assembled
// from its parts with masks, outlines and clip paths, no extra elements: cards grow in from their four corners with
// gold corner guides, list items are laid in bands, numbers get their frame built around them, pictures come together
// from diagonal panels, rows are set cell by cell, headings lock word by word, buttons form their surface before the
// label, sections draw a guide and fill from it, and the hero board's squares fly into place like the launch board.
//
// Element life cycle (data-mo-state):
//   waiting      marked for a reveal, hidden, nothing running
//   approaching  within about a third of a screen of the viewport: layer hint on, direction decided
//   entering     in the viewport: queued by priority and started with a short stagger (big blocks one after another)
//   (done)       every mark removed again, so the element's own hover and transition styles apply untouched
//   active / suspended   looping decoration inside / outside the viewport (paused outside)
// Tiers (html[data-mo-tier]): full (desktop with a mouse) · tablet · mobile · lite (weak device, data saver or slow
// frames) · reduced (prefers-reduced-motion: nothing moves, everything is simply shown).
//
// Rules the system keeps: scrolling is never taken over (no wheel / touch handlers, passive listeners only);
// navigation and clicks are never delayed; the playing board is never touched (board pages get no reveals, no
// parallax, and the seasonal particles pause there); a page already seen in this visit is shown at once, not replayed.
import { t } from '../i18n/core.js';
import { revealAvatar, rollNumbers } from './frame-motion.js';

// ---- tokens ----------------------------------------------------------------------------------------------------
export const MOTION = Object.freeze({
  stagger: 55,          // ms between related elements
  maxStagger: 8,        // later elements of one batch share the last slot
  bigGap: 170,          // ms between two large blocks, so two big animations rarely run together
  maxDelay: 700,
  cleanup: 1500,        // ms after the start when an element's marks are removed (every construction is done by then)
  approach: '35% 0px 35% 0px',
  enter: '0px 0px -7% 0px',
  draw: 0.35,           // share of a chart / bar that must be visible before it draws
});

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const fine = matchMedia('(hover: hover) and (pointer: fine)');
const wide = matchMedia('(min-width: 1024px)');
const mid = matchMedia('(min-width: 700px)');
const root = document.documentElement;

// pages built around a live board or an exercise
const BOARD_ROUTES = new Set(['computer', 'local', 'online', 'game', 'analysis', 'puzzles', 'lesson', 'openings', 'endgames', 'test', 'welcome', 'stream']);
const NO_REVEAL_IN = '.board-wrap, .board, .play-layout, .bb-board, .modal, [data-no-motion]';

// what is built and how: [selector, construction, priority]. First match wins; an element inside one already marked
// is assembled together with its parent. Different content is built differently (css/motion.css "construction"):
//   text     heading blocks: words lock in from alternating sides, the keyword letter by letter, a gold rule is drawn
//   checker  the lead picture: chess squares fill in, every other square first
//   knight   the most important card arrives along a knight's L
//   core     numbers and achievements: the frame is built outwards from the middle, around the value
//   row      table rows: a guide line, then the cells are set left to right
//   shard    pictures: diagonal panels close up
//   panel    list items and mode cards: laid in three bands from the side they sit on
//   build    cards: grow in from the four corners along gold corner guides, then their content layers settle
//   struct   plain sections and notices: a guide frame is drawn and the content fills in from the top
const RULES = [
  ['.page-head, .home-hero > div:first-child, .cp-head', 'text', 4],
  ['.fx-stage, .wcard.lead', 'checker', 3],
  ['.fx-mode.gold, .lb-pod.p1', 'knight', 3],
  ['.ach', 'medal', 2],
  ['.empty', 'spiral', 2],
  ['.lb-pod, .stat, .cp-stat', 'core', 2],
  ['.table tbody tr', 'row', 1],
  ['.wimg, .card img.cover, .news-img', 'shard', 2],
  ['.fx-mode, .t-card, .wcard, .more-item, .game-row, .gl-item', 'panel', 2],
  ['.card, .wsec', 'build', 1],
  ['.notice, section', 'struct', 1],
];
// Every page has its own motion identity, and each of its main components its own construction (css/motion.css,
// "page identities"); they are looked up before the shared rules above. [selector, construction, priority, variant?]
//   move      play modes arrive the way pieces move: rook (straight), bishop (diagonal), knight (an L), queen (a corner)
//   signal    live broadcasts switch on: a bright line opens into the picture, or the picture is interlaced in
//   unfold    editorial sections and questions open fold by fold, like a folded sheet (or sideways)
//   press     news cards are printed by a soft roller passing over them
//   bracket   tournament cards: the bracket stem is drawn, then the card is pulled out of it (pairs face each other)
//   podium    the podium places and your rank rise from the floor
//   notation  game history: each game is written square by square, white's from the left, black's from the right
//   link      friends: the card grows out of the person's picture (or from the other side, as connections meet)
//   flip      collectible cards (ratings, the daily puzzle) are turned over
//   deal      lessons are dealt like cards from a deck
//   rack      settings panels: a rail is laid, then the panel drops into it
//   graph     analysis and progress: a measuring grid is drawn, then the data fills up from its base line
//   iris      personal cards open from their middle; medal achievements are struck like a medal
//   file      feature cards: pieces run down the files, one column after another
const PAGE_RULES = {
  home: [['.fx-world', 'unfold', 2, 'x'], ['.fx-player', 'iris', 2], ['.card.daily', 'flip', 2, 'x'], ['.card.feat', 'file', 2]],
  play: [['.mode-card', 'move', 2]],
  watch: [['.live-card', 'signal', 2]],
  world: [['.wsec', 'unfold', 1]],
  news: [['.wcard.news:not(.lead)', 'press', 2]],
  tournaments: [['.t-card', 'bracket', 2]],
  leaderboard: [['.lb-pod.p2, .lb-pod.p3', 'podium', 2], ['.lb-me', 'iris', 2]],
  library: [['.game-row, .gl-item', 'notation', 2], ['.gl-filters', 'rack', 1]],
  friends: [['.player-card, .friend-row', 'link', 2], ['.req-sec', 'iris', 2]],
  profile: [['.rating-card', 'flip', 2], ['.cp-rank', 'podium', 2]],
  learn: [['.lesson-card', 'deal', 2], ['details.card', 'unfold', 1]],
  progress: [['section.card, .card:not(.stat)', 'graph', 1]],
  settings: [['section.card', 'rack', 1]],
  analysis: [['.card', 'graph', 1]],
};
// containers left as they are on a page, so the components inside them are built one by one
const PAGE_SKIP = { friends: '.social-panel, .player-grid' };
// how many variants a construction has: neighbours (by their place among their siblings) never get the same one
const VARIANTS = { build: 4, panel: 2, core: 2, struct: 2, row: 2, move: 4, signal: 3, unfold: 2, press: 2, bracket: 2, notation: 2, link: 2, flip: 2, deal: 2, rack: 2, graph: 2 };
// each page's headings have their own typography motion (css/motion.css "headings")
const HEADINGS = { home: 'lock', play: 'march', watch: 'tune', world: 'press', news: 'press', tournaments: 'meet', leaderboard: 'rise',
  library: 'type', analysis: 'type', friends: 'link', learn: 'deal', progress: 'deal', settings: 'rack' };
// constructions whose direct children (the content layers) settle one after another once the frame stands
const LAYERED = new Set(['text', 'build', 'panel', 'struct', 'core', 'move', 'signal', 'bracket', 'podium', 'link', 'rack', 'graph', 'iris', 'medal']);
const SELECTOR = RULES.map(([s]) => s).join(', ');
// study boards (not the ones games are played on) are set up once when they first come into view
const STUDY = new Set(['analysis', 'openings', 'endgames', 'lesson']);
// board routes whose panels around the board are still built (the board itself never)
const PANEL_ROUTES = new Set(['analysis']);
let pageRules = [], pageSel = '', pageSkip = '';
const SPLIT = '.page-head h1, .home-hero h1';
const DRAW = '.ring, .progress, .cp-bar, .cp-days, .cp-chart';
const COUNT = '.stat b, .cp-stat b, .cp-rating b, .lb-pod .val, [data-count]';
const DECO = '.fx-mode .art';
const TILT = '.fx-mode, .t-card, .wcard, .lb-pod, .ach, .cp-stat, .more-item, .card.hover';
const MAX_ROWS = 40;

let tier = 'reduced', slowFrames = false;
let enterIO = null, nearIO = null, drawIO = null, countIO = null, decoIO = null, avfIO = null, boardIO = null, mo = null;
const segs = new Set(); // tab rows with a moving indicator
let route = '', view = null, mountedAt = 0, quick = false;
const pending = new Set(), queue = [], timers = new Set(), seen = new Set();
let scanQueued = false, queueQueued = false, lastBigStart = 0;
let navBack = false, scrollDir = 'down', lastY = 0;
let lastClick = { el: null, at: -1e9, cut: null };
const SCROLL_TIMELINE = typeof CSS !== 'undefined' && !!CSS.supports?.('animation-timeline: scroll()');

const on = () => tier !== 'reduced';
// the launch screen is still up (first load): constructions wait for it, so the visitor sees them and they do not run
// unseen underneath
const splashUp = () => { const sp = document.getElementById('splash'); return !!sp && !sp.classList.contains('done'); };
const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; };

function decideTier() {
  if (reduce.matches || !('IntersectionObserver' in window)) return 'reduced';
  const c = navigator.connection;
  if (slowFrames || c?.saveData || (navigator.deviceMemory && navigator.deviceMemory <= 2) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2)) return 'lite';
  if (fine.matches && wide.matches) return 'full';
  return mid.matches ? 'tablet' : 'mobile';
}
function applyTier() {
  root.classList.toggle('mo-prop', typeof CSS !== 'undefined' && typeof CSS.registerProperty === 'function');
  tier = decideTier();
  root.dataset.moTier = tier;
  root.classList.toggle('mo', on());
  if (!on()) revealAll();
  if (tier !== 'full') endTilt();
}

export function startMotion() {
  applyTier();
  for (const q of [reduce, fine, wide, mid]) q.addEventListener?.('change', applyTier);
  if ('IntersectionObserver' in window) {
    nearIO = new IntersectionObserver(onNear, { rootMargin: MOTION.approach });
    enterIO = new IntersectionObserver(onEnter, { rootMargin: MOTION.enter });
    drawIO = new IntersectionObserver(onDraw, { threshold: MOTION.draw });
    countIO = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) { countIO.unobserve(e.target); countUp(e.target); } }), { threshold: .6 });
    decoIO = new IntersectionObserver((list) => list.forEach((e) => { e.target.dataset.moState = e.isIntersecting ? 'active' : 'suspended'; }));
    avfIO = new IntersectionObserver(onAvatars, { rootMargin: MOTION.enter, threshold: .3 });
    boardIO = new IntersectionObserver(onBoardSeen, { threshold: .25 });
  }
  addEventListener('beforeprint', revealAll);
  // Back / Forward: the next page comes in from the side it was left on
  addEventListener('popstate', () => { navBack = true; });
  addEventListener('mateo:route', () => { root.dataset.navdir = navBack ? 'back' : 'fwd'; navBack = false; });
  buildChrome();
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', () => { onScroll(); placeNavIndicators(); segs.forEach((g) => (g.isConnected ? g._moSeg(false) : segs.delete(g))); }, { passive: true });
  document.addEventListener('click', onClick);
  document.addEventListener('pointerdown', (e) => { const el = e.target.closest?.('button, .btn, a') || null; lastClick = { el, at: performance.now(), cut: cutSource(el) }; }, { passive: true, capture: true });
  startTilt();
  watchBusyButtons();
  addEventListener('mateo:toast', (e) => { if (e.detail?.kind === 'good') flashDone(); });
  // the drawer's links arrive one after another when it opens (phones)
  document.querySelectorAll('.sidebar .nav-group').forEach((g, i) => g.style.setProperty('--ni', i));
  addEventListener('mateo:nav', placeNavIndicators); // the menu's rows moved (ui/sidebar.js)
}

// ---- page changes ------------------------------------------------------------------------------------------------
// A page is about to be replaced: stop everything that belongs to the old one.
export function leaveView() {
  endMoments(); bigUntil = 0;
  mo?.disconnect(); mo = null; pending.clear(); queue.length = 0; scanQueued = false; queueQueued = false;
  for (const id of timers) clearTimeout(id);
  timers.clear();
  for (const io of [enterIO, nearIO, drawIO, countIO, decoIO, avfIO, boardIO]) io?.disconnect();
  view = null; tiltEl = null; tiltRect = null;
}

// A page has been drawn in `el` (route `name`).
export function enterView(el, name) {
  route = name; view = el; mountedAt = performance.now();
  pageRules = PAGE_RULES[name] || []; pageSel = pageRules.map(([s]) => s).join(', '); pageSkip = PAGE_SKIP[name] || '';
  const key = location.pathname + location.search;
  quick = seen.has(key); seen.add(key);
  const board = BOARD_ROUTES.has(name);
  root.dataset.boardRoute = String(board);
  placeNavIndicators();
  parallaxEls = !SCROLL_TIMELINE && tier === 'full' ? [...el.querySelectorAll('.home-hero .fx-stage')] : [];
  if (name === 'home' && (tier === 'full' || tier === 'tablet')) buildAtmosphere();
  else document.querySelector('.mo-atmo')?.remove();
  onScroll();
  if (!on()) return;
  if (board) {
    if (STUDY.has(name) && !quick) setUpBoard(el, 0);
    if (!PANEL_ROUTES.has(name)) return;   // the boards games are played on: nothing else moves on these pages
  }
  if (name === 'home' && !quick) buildBoard(el.querySelector('.fx-board3d .mini-board'));
  scan(el, true);
  matchCut(el);
  startMoment(name, el);
  watchFrames();
  if ('MutationObserver' in window) {
    mo = new MutationObserver((list) => {
      for (const m of list) m.addedNodes.forEach((n) => { if (n.nodeType === 1) pending.add(n); });
      if (pending.size && !scanQueued) { scanQueued = true; later(flush, 80); }
    });
    mo.observe(el, { childList: true, subtree: true });
  }
}

// The hero board is put together like the launch board: each square flies in from outside the board towards its place
// (further out the further it sits from the centre, turned a quarter), then the pieces are built from the base up.
function buildBoard(b) {
  if (!b) return;
  [...b.children].forEach((sq, i) => {
    const r = i >> 3, c = i & 7;
    sq.style.setProperty('--si', r + c);
    sq.style.setProperty('--fx', ((c - 3.5) * 9).toFixed(1) + 'px');
    sq.style.setProperty('--fy', ((r - 3.5) * 9).toFixed(1) + 'px');
    sq.style.setProperty('--fr', ((r + c) % 2 ? 90 : -90) + 'deg');
  });
  b.querySelectorAll(':scope > span > *').forEach((p, i) => p.style.setProperty('--pi', i));
  b.dataset.moBuild = 'wait';
  boardBusyUntil = Infinity;
  const go = () => { if (splashUp()) later(go, 120); else { b.dataset.moBuild = 'go'; boardBusyUntil = performance.now() + 1800; } };
  go();
}

// ---- match cuts ------------------------------------------------------------------------------------------------------
// The link the visitor presses is remembered with its picture and its title. When the next page shows the same person
// (a profile opened from a list) or the same title (a card opened into its own page), that picture or heading starts
// exactly where it was and travels into its new place, so the two pages are joined by one continuous movement.
function cutSource(el) {
  if (!el?.matches?.('a[href]')) return null;
  const av = el.querySelector('.avf, .avatar-img'), ti = el.querySelector('h3, h2, .ulink b, b');
  return { av: av ? av.getBoundingClientRect() : null, title: ti ? { r: ti.getBoundingClientRect(), text: ti.textContent.trim().toLowerCase() } : null };
}
function matchCut(el) {
  const c = lastClick.cut;
  if (!c) return;
  if (performance.now() - lastClick.at > 2500 || tier === 'lite' || quick) { lastClick.cut = null; return; }
  const av = c.av?.width && el.querySelector('.cp-head .avf, .cp-head .avatar-img');
  if (av) { lastClick.cut = null; travel(av, c.av, c.av.width); return; }
  const h = c.title?.r.width && el.querySelector('.page-head h1');
  const name = h?.textContent.trim().toLowerCase();
  if (h && name && (name === c.title.text || (c.title.text.length > 8 && name.startsWith(c.title.text.slice(0, 24))))) { lastClick.cut = null; travel(h, c.title.r, 0); }
}
function travel(target, from, width) {
  const r = target.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const s = width ? width / r.width : from.height / r.height;
  target.style.setProperty('--mc-x', Math.round(from.left - r.left + (width ? (from.width - r.width) / 2 : 0)) + 'px');
  target.style.setProperty('--mc-y', Math.round(from.top - r.top + (width ? (from.height - r.height) / 2 : 0)) + 'px');
  target.style.setProperty('--mc-s', Math.max(.2, Math.min(4, s)).toFixed(3));
  target.dataset.moCut = width ? 'picture' : 'title';
  later(() => { delete target.dataset.moCut; for (const k of ['--mc-x', '--mc-y', '--mc-s']) target.style.removeProperty(k); }, 1400);
}

// The pieces on the home page's mode cards are assembled from their own parts: the base is set first, then the body
// from one side, then the head from the other, each locking into place. The drawing itself is never changed: each
// height band of the piece is an exact copy of the picture showing only that band's parts, laid over the original
// (which waits hidden), so the browser draws every band once and only moves it. Afterwards the copies are removed.
const PART_FROM = [['0px', '20px', '0deg'], ['-24px', '2px', '-9deg'], ['18px', '-22px', '7deg']];
const SVGNS = 'http://www.w3.org/2000/svg';
let boardBusyUntil = 0; // the hero board is being built: one big construction at a time, so pieces seen then stay whole
// one big moment at a time: a second one waits until the first is over
let bigUntil = 0;
// (a device that has stepped down to lite meanwhile gets none: `skip` runs instead)
function whenFree(run, dur, skip) {
  const go = () => {
    if (tier === 'lite') { skip?.(); return; }
    const wait = bigUntil - performance.now(); if (wait > 0) { later(go, wait + 80); return; }
    bigUntil = performance.now() + dur; run();
  };
  go();
}
// An exact copy of a piece picture; a piece drawn from the shared set (<use> of a symbol) is expanded into a copy of the
// symbol's own parts. The picture on the page is never changed.
function pieceCopy(svg) {
  const tpl = svg.cloneNode(true);
  tpl.removeAttribute('style'); tpl.removeAttribute('data-mo-piece');
  const use = tpl.querySelector(':scope > use');
  if (use) {
    const sym = document.getElementById((use.getAttribute('href') || use.getAttribute('xlink:href') || '').slice(1));
    if (!sym || (sym.getAttribute('viewBox') || '') !== (svg.getAttribute('viewBox') || '')) return null;
    const g = document.createElementNS(SVGNS, 'g');
    for (const c of sym.children) if (c.tagName.toLowerCase() !== 'defs') g.append(c.cloneNode(true));
    use.replaceWith(g);
  }
  return tpl;
}
function assemblePiece(svg) {
  const art = svg?.parentElement;
  if (!art || svg.dataset.moPiece || tier !== 'full' || performance.now() < boardBusyUntil) return; // computers only
  svg.dataset.moPiece = '1';
  const tpl = pieceCopy(svg);
  if (!tpl) return;
  const box = document.createElement('span');
  box.className = 'mo-asm'; box.setAttribute('aria-hidden', 'true');
  box.append(tpl); art.append(box);
  let parts = [...tpl.children].filter((c) => c.tagName.toLowerCase() !== 'defs');
  while (parts.length === 1 && parts[0].tagName.toLowerCase() === 'g') parts = [...parts[0].children];
  const bands = new Set();
  parts.forEach((p) => {
    let k = 0;
    try { const b = p.getBBox(), mid = b.y + b.height / 2; k = mid > 74 ? 0 : mid > 42 ? 1 : 2; } catch { /* not drawn */ }
    p.dataset.moB = k; bands.add(k);
  });
  if (bands.size < 2) { box.remove(); return; }
  for (const k of [...bands].sort()) {
    const layer = tpl.cloneNode(true);
    layer.querySelectorAll('[data-mo-b]').forEach((p) => { if (p.dataset.moB !== String(k)) p.setAttribute('visibility', 'hidden'); });
    const [x, y, r] = PART_FROM[k];
    layer.classList.add('mo-part');
    layer.style.cssText = `--pk:${k};--px:${x};--py:${y};--pr:${r}`;
    box.append(layer);
  }
  tpl.remove();
  svg.dataset.moPiece = 'wait';
}
// The main mode card's piece is drawn by light instead: its outline is traced in thin construction lines, then the
// picture fills in from the base up and the lines go out. It waits for the hero board, so the two never run together.
function drawPiece(svg) {
  const art = svg?.parentElement;
  if (!art || svg.dataset.moPiece || (tier !== 'full' && tier !== 'tablet')) return;
  svg.dataset.moPiece = 'draw';
  const show = () => { if (svg.dataset.moPiece === 'draw') svg.dataset.moPiece = 'done'; };
  later(show, 9000); // whatever happens, the piece is never left hidden
  const go = () => whenFree(() => {
    const tpl = svg.isConnected && pieceCopy(svg);
    if (!tpl) { svg.dataset.moPiece = 'done'; return; }
    const box = document.createElement('span');
    box.className = 'mo-draw'; box.setAttribute('aria-hidden', 'true');
    const fill = tpl.cloneNode(true); fill.classList.add('mo-fill');
    tpl.classList.add('mo-lines');
    box.append(tpl, fill); art.append(box);
    const shapes = [...tpl.querySelectorAll('path, ellipse, circle, rect, polygon')].map((p) => { let a = 0; try { const b = p.getBBox(); a = b.width * b.height; } catch { /* not drawn */ } return [p, a]; });
    const keep = new Set(shapes.slice().sort((a, b) => b[1] - a[1]).slice(0, 16).map(([p]) => p));
    let i = 0;
    for (const [p] of shapes) {
      if (!keep.has(p)) { p.setAttribute('visibility', 'hidden'); continue; }
      p.setAttribute('pathLength', '1');
      p.style.setProperty('--li', i++);
    }
    later(() => { box.remove(); svg.dataset.moPiece = 'done'; }, 2100);
  }, 1750, show);
  later(go, Math.max(0, boardBusyUntil - performance.now()) + 120);
}

// the copies go and the original picture is shown again once its card is built (finish below)
function unassemble(el) {
  el.querySelectorAll?.('.mo-asm').forEach((b) => b.remove());
  el.querySelectorAll?.("svg[data-mo-piece='wait']").forEach((s) => { s.dataset.moPiece = 'done'; });
}

// ---- wow moments ----------------------------------------------------------------------------------------------------
// Each of these pages has one moment of its own, a different idea every time: on the home page a piece rises out of the
// small board as a giant and sinks back into its square; on Learn a board bursts into its squares, which rain onto the
// lessons; on Tournaments a bracket is drawn in light from the heading to every event; on the leaderboard a spotlight
// searches the stage and finds the champion; on World the headline is decoded out of chess notation.
// A moment plays once per visit of a page (never on a quick return), only where the device carries it, takes no clicks,
// and never changes the real board, pieces or text for good: copies are laid over them and removed. Scrolling or leaving
// the page ends it at once.
const MOMENTS = { home: [momentGiant, 'big'], learn: [momentShatter, 'big'], tournaments: [momentBracket, 'any'], leaderboard: [momentSpotlight, 'any'], world: [momentDecode, 'any'] };
let stage = null, endings = [];
function startMoment(name, el) {
  const m = MOMENTS[name];
  if (!m || quick || tier === 'lite' || (m[1] === 'big' && tier !== 'full' && tier !== 'tablet')) return;
  m[0](el);
}
function momentStage() {
  if (!stage) {
    stage = document.createElement('div'); stage.className = 'mo-moment'; stage.setAttribute('aria-hidden', 'true');
    document.body.append(stage);
    const y0 = scrollY, onS = () => { if (Math.abs(scrollY - y0) > 6) endMoments(); };
    addEventListener('scroll', onS, { passive: true });
    endings.push(() => removeEventListener('scroll', onS));
  }
  return stage;
}
function endMoments() {
  const list = endings; endings = [];
  for (const f of list) { try { f(); } catch { /* already gone */ } }
  stage?.remove(); stage = null;
}
// the content a moment needs may still be loading: look again for a few seconds, then let it go
function whenReady(test, run, tries = 30) {
  const v = view;
  const step = (n) => { if (view !== v || tier === 'lite') return; const got = !splashUp() && test(); if (got) run(got); else if (n > 0) later(() => step(n - 1), 120); };
  step(tries);
}
const inView = (el) => { const r = el?.getBoundingClientRect(); return r && r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth ? r : null; };
const el$ = (tag, cls, css) => { const e = document.createElement(tag); e.className = cls; if (css) e.style.cssText = css; return e; };

function momentGiant(el) {
  whenReady(() => performance.now() > boardBusyUntil + 150 && el.querySelector(".mini-board[data-mo-build='go']"), (board) => whenFree(() => {
    const whites = [...board.querySelectorAll('span > svg.piece-svg.w')];
    const src = whites.find((s) => /#pz-q$/.test(s.querySelector('use')?.getAttribute('href') || '')) || whites[whites.length - 1];
    const r = inView(src), st = inView(el.querySelector('.fx-stage'));
    if (!r || !st || r.height < 8) return;
    const big = Math.round(Math.min(st.height * .74, 400)), cx = r.left + r.width / 2;
    const g = el$('div', 'mo-giant', `left:${Math.round(cx - big / 2)}px;top:${Math.round(r.bottom - big)}px;width:${big}px;height:${big}px;--s0:${(r.height / big).toFixed(4)};--gx:${Math.round(st.left + st.width / 2 - cx)}px;--gy:${Math.round(st.top + st.height / 2 + big / 2 - r.bottom)}px`);
    g.append(src.cloneNode(true));
    const ring = el$('div', 'mo-ring', `left:${Math.round(cx - r.height)}px;top:${Math.round(r.top + r.height / 2 - r.height)}px;width:${Math.round(r.height * 2)}px;height:${Math.round(r.height * 2)}px`);
    momentStage().append(g, ring);
    src.style.visibility = 'hidden';
    endings.push(() => { src.style.visibility = ''; });
    later(endMoments, 2700);
  }, 2600), 100);
}

function momentShatter(el) {
  whenReady(() => {
    const head = inView(el.querySelector('.page-head')), cards = [...el.querySelectorAll('.lesson-card')].map(inView).filter(Boolean);
    return head && cards.length >= 2 ? { head, cards } : null;
  }, ({ head, cards }) => {
    const sq = Math.max(12, Math.min(18, Math.round(head.height / 8))), size = sq * 8;
    const x0 = Math.round(Math.min(head.right - size - 24, innerWidth - size - 16)), y0 = Math.round(head.top + (head.height - size) / 2);
    if (x0 < head.left + head.width * .45) return; // no free room beside the heading: no board over the text
    const box = el$('div', 'mo-shatter', `left:${x0}px;top:${y0}px;width:${size}px;height:${size}px`);
    for (let i = 0; i < 64; i++) {
      const r = i >> 3, c = i & 7, card = cards[(r * 3 + c) % cards.length];
      const tx = card.left + 12 + ((i * 37) % 100) / 100 * (card.width - 24) - (x0 + c * sq + sq / 2);
      const ty = card.top + 12 + ((i * 53) % 100) / 100 * (card.height - 24) - (y0 + r * sq + sq / 2);
      const d = Math.hypot(c - 3.5, r - 3.5);
      box.append(el$('i', (r + c) % 2 ? 'd' : 'l', `left:${c * sq}px;top:${r * sq}px;width:${sq}px;height:${sq}px;--tx:${Math.round(tx)}px;--ty:${Math.round(ty)}px;--tr:${((i * 97) % 540) - 270}deg;--fd:${Math.round(d * 22)}ms`));
    }
    momentStage().append(box);
    later(endMoments, 2000);
  });
}

function momentBracket(el) {
  whenReady(() => {
    const head = inView(el.querySelector('.page-head h1')), cards = [...el.querySelectorAll('.t-card')].map(inView).filter(Boolean);
    return head && cards.length >= 2 ? { head, cards } : null;
  }, ({ head, cards }) => {
    const rows = [];
    for (const c of cards) { const row = rows.find((r) => Math.abs(r.top - c.top) < 8); if (row) row.cards.push(c); else rows.push({ top: c.top, cards: [c] }); }
    rows.sort((a, b) => a.top - b.top);
    const first = rows[0].cards.sort((a, b) => a.left - b.left);
    const tx = first.length > 1 ? Math.round((first[0].right + first[1].left) / 2) : Math.round(first[0].left - 8);
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'mo-bracket'); svg.setAttribute('width', innerWidth); svg.setAttribute('height', innerHeight);
    const V = 1.5; // px per ms: one speed, so the light reads as one current through the whole bracket
    let end = 0;
    const line = (d, len, at) => {
      for (const k of ['glow', 'core']) {
        const p = document.createElementNS(SVGNS, 'path');
        p.setAttribute('d', d); p.setAttribute('pathLength', '1'); p.setAttribute('class', k);
        p.style.cssText = `animation-delay:${Math.round(at)}ms;animation-duration:${Math.max(120, Math.round(len / V))}ms`;
        svg.append(p);
      }
      end = Math.max(end, at + len / V);
    };
    const y0 = Math.round(head.bottom + 6), last = rows[rows.length - 1], yEnd = Math.round(Math.min(last.top - 10, innerHeight - 4));
    line(`M${tx} ${y0}V${yEnd}`, yEnd - y0, 0);
    for (const row of rows) {
      const y = Math.round(row.top - 10); if (y > innerHeight) break;
      const at = (y - y0) / V, xs = row.cards.map((c) => Math.round(c.left + c.width / 2));
      const lo = Math.min(tx, ...xs), hi = Math.max(tx, ...xs);
      if (lo < tx) line(`M${tx} ${y}H${lo}`, tx - lo, at);
      if (hi > tx) line(`M${tx} ${y}H${hi}`, hi - tx, at);
      for (const x of xs) {
        const t = at + Math.abs(x - tx) / V;
        line(`M${x} ${y}V${y + 9}`, 9, t);
        const n = document.createElementNS(SVGNS, 'circle');
        n.setAttribute('cx', x); n.setAttribute('cy', y + 10); n.setAttribute('r', 3.5); n.setAttribute('class', 'node');
        n.style.animationDelay = Math.round(t + 6 / V) + 'ms';
        svg.append(n);
      }
    }
    svg.style.setProperty('--out', Math.round(end + 380) + 'ms');
    momentStage().append(svg);
    later(endMoments, end + 900);
  });
}

function momentSpotlight(el) {
  whenReady(() => {
    const p1 = inView(el.querySelector('.lb-pod.p1')), pod = inView(el.querySelector('.lb-podium'));
    return p1 && pod ? { p1, pod } : null;
  }, ({ p1, pod }) => {
    const sx = pod.left + pod.width / 2, sy = Math.max(4, pod.top - 60), px = p1.left + p1.width / 2, py = p1.top + p1.height * .45;
    const len = Math.hypot(px - sx, py - sy) + p1.height * .6, ang = Math.atan2(sx - px, py - sy) * 180 / Math.PI;
    const veil = el$('div', 'mo-veil', `left:${pod.left - 16}px;top:${pod.top - 16}px;width:${pod.width + 32}px;height:${pod.height + 32}px;--hx:${Math.round(px - pod.left + 16)}px;--hy:${Math.round(py - pod.top + 16)}px;--hr:${Math.round(p1.width * .62)}px`);
    const beam = el$('div', 'mo-beam', `left:${Math.round(sx - p1.width * .6)}px;top:${Math.round(sy)}px;width:${Math.round(p1.width * 1.2)}px;height:${Math.round(len)}px;--ang:${ang.toFixed(1)}deg`);
    const flare = el$('div', 'mo-flare', `left:${Math.round(px - p1.width * .7)}px;top:${Math.round(py - p1.width * .7)}px;width:${Math.round(p1.width * 1.4)}px;height:${Math.round(p1.width * 1.4)}px`);
    momentStage().append(veil, beam, flare);
    later(endMoments, 2300);
  });
}

// The headline is "decoded": every letter starts as a square name, a piece letter or a capture sign and settles into
// the real text from left to right. Screen readers get the real headline throughout; nothing moves the layout.
const NOTATION = 'abcdefgh12345678KQRBNx+#=';
function momentDecode(el) {
  whenReady(() => { const h = el.querySelector('.whero h1, .page-head h1'); return h && inView(h) && h.textContent.length < 90 ? h : null; }, (h) => {
    // a headline that is not split into words yet gets word wrappers for the moment; its own nodes are put back after
    let own = null;
    if (!h.querySelector('.mo-wi')) {
      own = [...h.childNodes];
      const walk = (n) => {
        for (const c of [...n.childNodes]) {
          if (c.nodeType === 3 && c.textContent.trim()) {
            const frag = document.createDocumentFragment();
            for (const part of c.textContent.split(/(\s+)/)) { if (!part) continue; if (/^\s+$/.test(part)) frag.append(part); else { const w = document.createElement('span'); w.className = 'mo-wi'; w.textContent = part; frag.append(w); } }
            c.replaceWith(frag);
          } else if (c.nodeType === 1 && !c.matches('svg, img, .sr-only')) walk(c);
        }
      };
      const copy = h.cloneNode(true); walk(copy); h.replaceChildren(...copy.childNodes);
    }
    const words = [...h.querySelectorAll('.mo-wi')].filter((w) => !w.children.length && w.textContent.trim());
    if (!words.length) { if (own) h.replaceChildren(...own); return; }
    const real = h.getAttribute('aria-label');
    h.setAttribute('aria-label', h.textContent.replace(/\s+/g, ' ').trim());
    const items = words.map((w, wi) => { const b = w.getBoundingClientRect(); const it = { w, text: w.textContent, at: wi * 110, css: w.style.cssText }; w.style.display = 'inline-block'; w.style.width = b.width + 'px'; w.style.whiteSpace = 'nowrap'; w.classList.add('mo-dec'); return it; });
    const t0 = performance.now(); let tm = 0;
    const done = () => {
      clearTimeout(tm);
      for (const it of items) { it.w.textContent = it.text; it.w.style.cssText = it.css; it.w.classList.remove('mo-dec', 'mo-dec-done'); }
      if (own) { h.replaceChildren(...own); own = null; }
      if (real == null) h.removeAttribute('aria-label'); else h.setAttribute('aria-label', real);
    };
    const tick = () => {
      const t = performance.now() - t0; let busy = false;
      for (const it of items) {
        let s = '', open = 0;
        for (let i = 0; i < it.text.length; i++) { if (t >= it.at + 180 + i * 42) s += it.text[i]; else { open++; s += NOTATION[(Math.random() * NOTATION.length) | 0]; } }
        if (it.w.textContent !== s) it.w.textContent = s;
        if (!open && it.w.classList.contains('mo-dec')) { it.w.classList.remove('mo-dec'); it.w.classList.add('mo-dec-done'); }
        busy ||= open > 0;
      }
      if (busy) tm = setTimeout(tick, 55); else tm = setTimeout(() => { done(); endings = endings.filter((f) => f !== done); }, 450);
    };
    endings.push(done);
    tick();
  }, 70);
}

// A study board is set up once when it first comes into view: the squares and pieces appear in a diagonal wave from
// a1 to h8. It stays usable the whole time (only a mask changes), never on the boards games are played on, and not
// when the board's own animation setting is off.
function setUpBoard(el, tries) {
  const b = el.querySelector('.board');
  if (!b) { if (tries < 12) later(() => setUpBoard(el, tries + 1), 150); return; }
  if (b.classList.contains('no-anim') || b.dataset.moSet || tier === 'lite') return;
  b.dataset.moSet = 'wait'; boardIO.observe(b);
}
function onBoardSeen(entries) {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    const b = e.target; boardIO.unobserve(b);
    const go = () => { if (splashUp()) { later(go, 120); return; } b.dataset.moSet = 'go'; later(() => delete b.dataset.moSet, 900); };
    go();
  }
}

function flush() {
  scanQueued = false;
  if (!view) { pending.clear(); return; }
  const nodes = [...pending]; pending.clear();
  for (const n of nodes) if (n.isConnected && view.contains(n)) scan(n, false);
  if (lastClick.cut) matchCut(view); // a page whose contents arrive after it opens (a profile) still gets its cut
  onScroll(); // the page may have grown
}

// ---- marking -------------------------------------------------------------------------------------------------------
function scan(scope, first) {
  if (!on() || !enterIO) return;
  const fresh = performance.now() - mountedAt < 1500;
  const userOpened = performance.now() - lastClick.at < 900; // a tab or section the visitor just opened
  const found = [];
  if (!quick) {
    const sel = pageSel ? pageSel + ', ' + SELECTOR : SELECTOR;
    if (scope.matches?.(sel)) found.push(scope);
    scope.querySelectorAll?.(sel).forEach((x) => found.push(x));
  }
  // 1) choose and measure (reads only: nothing is written while the layout is being measured)
  const picked = []; let rows = 0;
  const vw = innerWidth, vh = innerHeight;
  for (const el of found) {
    if (el.dataset.moState || el.classList.contains('fade-in') || el.closest(NO_REVEAL_IN) || (pageSkip && el.matches(pageSkip))) continue;
    if (el.parentElement?.closest('.rv') || picked.some((p) => p.el.contains(el))) continue;
    if (el.matches('.card') && el.querySelector('.table')) continue;   // a table card: its rows are revealed instead
    if (el.tagName === 'TR' && ++rows > MAX_ROWS) continue;
    const r = el.getBoundingClientRect();
    if (el.tagName === 'IMG' && r.width < 120) continue;
    const onScreen = r.top < vh && r.bottom > 0;
    const own = pageRules.find(([s]) => el.matches(s));
    let [, kind, prio, fixed] = own || RULES.find(([s]) => el.matches(s));
    if (!first && !fresh && onScreen) {
      if (!userOpened) continue;          // refreshed in place (live lists, clocks): no flicker
      // just opened by the visitor (a tab, "show more"): the page's own components keep their construction, anything
      // else gets a light fade
      if (!own) { kind = 'fade'; prio = 2; }
    }
    picked.push({ el, kind, prio, fixed, rect: r, big: r.width * r.height > vw * vh * .18 });
  }
  // 2) mark
  for (const p of picked) {
    const { el, kind } = p;
    el.dataset.rv = kind; el.dataset.moState = 'waiting'; el.classList.add('rv');
    el._mo = p;
    if (kind === 'panel') el.dataset.from = p.rect.left + p.rect.width / 2 < vw / 2 ? 'left' : 'right';
    // the variant comes from the element's place among its siblings, so neighbours are built differently
    if (p.fixed) el.dataset.rvv = p.fixed;
    else if (VARIANTS[kind] && el.parentElement) el.dataset.rvv = String(Array.prototype.indexOf.call(el.parentElement.children, el) % VARIANTS[kind]);
    if (kind === 'text' && HEADINGS[route]) el.dataset.moH = HEADINGS[route];
    if (LAYERED.has(kind)) {
      let i = 0;
      for (const c of el.querySelectorAll(kind === 'text' ? ':scope > *, :scope > div > *' : ':scope > *')) { if (i > 5) break; c.style.setProperty('--rv-i', i++); }
    }
    if (kind === 'text') el.querySelectorAll(SPLIT).forEach((h) => { p.extra = Math.max(p.extra || 0, splitHeading(h)); });
    if (el.matches('tr.me, tr.rk1, .fx-mode.gold, .t-card.s-live, .lb-pod.p1')) { el.classList.add('rv-emph'); p.extra = Math.max(p.extra || 0, 900); } // the pulse ends first
    if (el.matches('.cp-head')) p.extra = Math.max(p.extra || 0, 900); // the frame is built inside it, then glows once
    nearIO.observe(el); enterIO.observe(el);
  }
  segments(scope);
  // 3) data: charts and bars draw, numbers roll, decorations pause off screen, pictures fade in when loaded, framed
  //    pictures are built
  if (quick) return;
  const draws = [...(scope.querySelectorAll?.(DRAW) || [])];
  if (scope.matches?.(DRAW)) draws.push(scope);
  for (const d of draws) {
    if (d.dataset.moDraw || d.closest(NO_REVEAL_IN)) continue;
    if (d.matches('.cp-days')) { if (!d.children.length) continue; [...d.children].forEach((b, i) => b.style.setProperty('--i', i)); }
    if (d.matches('.cp-chart')) d.querySelectorAll('path.line').forEach((l) => l.setAttribute('pathLength', '1'));
    d.dataset.moDraw = 'wait'; drawIO.observe(d);
  }
  scope.querySelectorAll?.(COUNT).forEach((b) => { if (!b.dataset.counted && !b.closest(NO_REVEAL_IN)) countIO.observe(b); });
  scope.querySelectorAll?.(DECO).forEach((d) => decoIO.observe(d));
  scope.querySelectorAll?.('.wimg img, img.cover, .news-img').forEach(smoothImage);
  if (tier !== 'lite') frames(scope, first || fresh);
}

// Framed pictures (profile frames) anywhere on the page are built like in the frame collection (js/ui/frame-motion.js):
// each design its own reveal, the player's picture seated in the finished frame; small ones have the frame attached.
// The top bar, the side menu, notices and the collection itself look after their own.
const AVF_SKIP = NO_REVEAL_IN + ', .fc-root, #toasts, .top-avatar, .user-card, .toast';
function frames(scope, early) {
  const list = [...(scope.querySelectorAll?.('.avf') || [])];
  if (scope.matches?.('.avf')) list.push(scope);
  const vh = innerHeight;
  for (const a of list) {
    if (a.dataset.fmWait || a.dataset.fmSeen || a.closest(AVF_SKIP) || !a.querySelector(':scope > :is(.avf-pic, .avf-art)')) continue;
    const r = a.getBoundingClientRect();
    if (!r.width) continue;
    // already on screen and not part of something being built: it stays as it is (no flicker)
    if (!early && r.top < vh && r.bottom > 0 && !a.closest('.rv')) continue;
    a.dataset.fmSeen = '1';
    a.dataset.fmWait = r.width >= 48 ? 'big' : 'small';
    avfIO.observe(a);
  }
}
function onAvatars(entries) {
  const go = entries.filter((e) => e.isIntersecting).map((e) => e.target);
  go.forEach((a) => avfIO.unobserve(a));
  go.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  go.forEach((a, i) => startAvatar(a, Math.min(i, MOTION.maxStagger) * 40));
}
// After the launch screen, and after the block around it has been assembled (it is masked until then).
function startAvatar(a, delay) {
  if (!a.isConnected) return;
  const host = a.closest('.rv'), st = host?.dataset.moState;
  if (splashUp() || st === 'waiting' || st === 'approaching') { later(() => startAvatar(a, delay), 120); return; }
  const base = st === 'entering' ? (parseFloat(host.style.getPropertyValue('--rv-d')) || 0) + 300 : 0;
  revealAvatar(a, base + delay);
}

// Tab rows (.segmented, .cp-chips): the highlight is one piece that moves to the chosen tab; on its way it stretches
// over both tabs, then settles on the new one.
function segments(scope) {
  const list = [...(scope.querySelectorAll?.('.segmented, .cp-chips') || [])];
  if (scope.matches?.('.segmented, .cp-chips')) list.push(scope);
  for (const g of list) {
    if (g._moSeg || g.closest(NO_REVEAL_IN)) continue;
    const ind = document.createElement('i');
    ind.className = 'mo-seg-ind'; ind.setAttribute('aria-hidden', 'true');
    let cur = null, settle = 0;
    const put = (x, y, w, h) => { ind.style.transform = `translate(${x}px, ${y}px)`; ind.style.width = w + 'px'; ind.style.height = h + 'px'; };
    const place = (animate = true) => {
      if (!ind.isConnected) g.prepend(ind);
      const b = g.querySelector(":scope > button[aria-pressed='true'], :scope > button.on, :scope > a.active, :scope > a[aria-current='page']");
      if (!b || b.offsetParent === null) { ind.classList.remove('on'); g.classList.remove('mo-seg-ready'); cur = null; return; }
      const x = b.offsetLeft, y = b.offsetTop, w = b.offsetWidth, h = b.offsetHeight;
      ind.style.borderRadius = getComputedStyle(b).borderRadius;
      clearTimeout(settle);
      if (animate && cur && cur.y === y && cur.x !== x && tier !== 'lite') {
        const x0 = Math.min(cur.x, x), x1 = Math.max(cur.x + cur.w, x + w);
        put(x0, y, x1 - x0, h);
        settle = setTimeout(() => put(x, y, w, h), 170);
      } else put(x, y, w, h);
      cur = { x, y, w };
      ind.classList.add('on');
      if (!g.classList.contains('mo-seg-ready')) requestAnimationFrame(() => g.classList.add('mo-seg-ready'));
    };
    g._moSeg = place;
    g.classList.add('mo-seg');
    place(false);
    new MutationObserver((list) => { if (list.some((m) => m.target !== ind && !(m.type === 'attributes' && m.target === g))) place(true); })
      .observe(g, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'class', 'aria-current'] });
    segs.add(g);
  }
}

// Headings: words rise through a mask one after another; a highlighted keyword (<em>) arrives letter by letter and
// settles from emerald into its own colour. Screen readers get the plain text.
function splitHeading(h) {
  if (h.dataset.moSplit || h.textContent.length > 90 || tier === 'lite') return 0;
  h.dataset.moSplit = '1';
  let wi = 0, ci = 0;
  const words = (text, chars) => {
    const frag = document.createDocumentFragment();
    for (const part of text.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) { frag.append(part); continue; }
      const w = document.createElement('span'); w.className = 'mo-w';
      const inner = document.createElement('span'); inner.className = chars ? 'mo-wi mo-chars' : 'mo-wi';
      inner.style.setProperty('--wi', wi++);
      if (chars) for (const ch of part) { const c = document.createElement('span'); c.className = 'mo-ch'; c.textContent = ch; c.style.setProperty('--ci', ci++); inner.append(c); }
      else inner.textContent = part;
      w.append(inner); frag.append(w);
    }
    return frag;
  };
  const walk = (node, chars) => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 3 && n.textContent.trim()) {
        if (chars) {
          const sr = document.createElement('span'); sr.className = 'sr-only'; sr.textContent = n.textContent;
          const vis = document.createElement('span'); vis.setAttribute('aria-hidden', 'true'); vis.append(words(n.textContent, true));
          n.replaceWith(sr, vis);
        } else n.replaceWith(words(n.textContent, false));
      } else if (n.nodeType === 1 && !n.matches('svg, img, .mo-w, .sr-only')) walk(n, chars || n.tagName === 'EM');
    }
  };
  walk(h, false);
  return wi * 60 + ci * 28;
}

// ---- life cycle --------------------------------------------------------------------------------------------------
function onNear(entries) {
  for (const e of entries) {
    const el = e.target;
    if (!e.isIntersecting || el.dataset.moState !== 'waiting') continue;
    el.dataset.moState = 'approaching';
    // coming into view from above (scrolling back up): it arrives from the top instead
    if (e.boundingClientRect.bottom <= 0 || (scrollDir === 'up' && e.boundingClientRect.top < 0)) el.dataset.above = '1';
  }
}
function onEnter(entries) {
  for (const e of entries) {
    const el = e.target;
    if (!e.isIntersecting || el.dataset.moState === 'entering') continue;
    enterIO.unobserve(el); nearIO.unobserve(el);
    el.dataset.moState = 'approaching';
    queue.push({ el, rect: e.boundingClientRect });
  }
  if (queue.length && !queueQueued) { queueQueued = true; requestAnimationFrame(runQueue); }
}
// One batch per frame: the most important visible element first, then top to bottom, left to right. Small things
// share a short stagger; large blocks wait for each other so two big animations rarely overlap.
function runQueue() {
  if (splashUp()) { later(() => requestAnimationFrame(runQueue), 120); return; }
  queueQueued = false;
  const batch = queue.splice(0).filter((q) => q.el.isConnected && q.el.classList.contains('rv'));
  batch.sort((a, b) => (b.el._mo?.prio || 0) - (a.el._mo?.prio || 0) || a.rect.top - b.rect.top || a.rect.left - b.rect.left);
  const now = performance.now();
  batch.forEach(({ el }, i) => {
    let delay = Math.min(i, MOTION.maxStagger) * MOTION.stagger;
    if (el._mo?.big) { const start = Math.max(now + delay, lastBigStart + MOTION.bigGap); delay = Math.round(Math.min(MOTION.maxDelay, start - now)); lastBigStart = now + delay; }
    el.style.setProperty('--rv-d', delay + 'ms');
    el.dataset.moState = 'entering';
    if (el.matches('.fx-mode')) (el.matches('.gold') ? drawPiece : assemblePiece)(el.querySelector('.art svg'));
    el.classList.add('rv-in');
    later(() => finish(el), delay + MOTION.cleanup + (el._mo?.extra || 0));
  });
}
function finish(el) {
  el.classList.remove('rv', 'rv-in', 'rv-emph');
  for (const k of ['rv', 'rvv', 'moState', 'from', 'above', 'moH']) delete el.dataset[k];
  el.style.removeProperty('--rv-d');
  unassemble(el);
  delete el._mo;
}
function revealAll() {
  document.querySelectorAll('.rv').forEach(finish);
  document.querySelectorAll('[data-mo-draw]').forEach((d) => delete d.dataset.moDraw);
}

function onDraw(entries) {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    const d = e.target; drawIO.unobserve(d);
    d.dataset.moDraw = 'go';
    later(() => { delete d.dataset.moDraw; d.querySelectorAll('path.line[pathLength]').forEach((l) => l.removeAttribute('pathLength')); }, 1900);
  }
}

// a picture fades in once it has loaded, instead of popping in line by line
function smoothImage(img) {
  if (img.complete || img.dataset.moImg) return;
  img.dataset.moImg = 'wait';
  const done = () => { img.dataset.moImg = 'in'; };
  img.addEventListener('load', done, { once: true });
  img.addEventListener('error', done, { once: true });
}

// "1 234", "12,345", "1500", "70%" → counts up to it and ends on exactly the original text
function countUp(el) {
  el.dataset.counted = '1';
  if (!on() || el.children.length) return;
  const text = el.textContent.trim();
  const m = /^([+\-−]?)(\d{1,3}(?:([ ,.\u00a0\u202f])\d{3})+|\d{2,6})(%?)$/.exec(text);
  if (!m) return;
  const target = parseInt(m[2].replace(/\D/g, ''), 10);
  if (!(target >= 10)) return;
  // the digits roll to their value (js/ui/frame-motion.js), then the plain text is put back
  const undo = rollNumbers(el, 0);
  setTimeout(undo, 900 + String(target).length * 70 + 150);
}

// ---- performance guard: slow frames while things animate → the decorative layer steps down for this visit -------
let frameWatch = 0;
function watchFrames() {
  if (slowFrames || frameWatch > 2 || tier === 'lite' || document.visibilityState !== 'visible') return;
  frameWatch++;
  const deltas = []; let prev = 0; const t0 = performance.now();
  const step = (now) => {
    if (prev && now - prev < 250) deltas.push(now - prev); // longer gaps: the tab was hidden or throttled, not slow
    prev = now;
    if (now - t0 < 2500) { requestAnimationFrame(step); return; }
    if (deltas.length < 40) return;
    deltas.sort((a, b) => a - b);
    if (deltas[Math.floor(deltas.length * .75)] > 30) { slowFrames = true; applyTier(); }
  };
  requestAnimationFrame(step);
}

// ---- in-page links, button feedback ---------------------------------------------------------------------------
function onClick(e) {
  const a = e.target.closest?.('a[href^="#"]:not([href^="#/"])');
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const id = decodeURIComponent(a.getAttribute('href').slice(1)); const el = id && document.getElementById(id);
  if (!el) return;
  e.preventDefault();
  el.scrollIntoView({ behavior: on() ? 'smooth' : 'auto', block: 'start' });
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
}
// A button the visitor just pressed that the page disables while it works shows a small spinner, only if the work
// takes longer than a moment, so quick actions do not flash.
function watchBusyButtons() {
  if (!('MutationObserver' in window)) return;
  new MutationObserver((list) => {
    for (const m of list) {
      const b = m.target;
      if (!b.matches?.('.btn, .icon-btn')) continue;
      if (b.disabled && b === lastClick.el?.closest?.('.btn, .icon-btn') && performance.now() - lastClick.at < 1000) {
        setTimeout(() => { if (b.disabled && b.isConnected) b.classList.add('is-busy'); }, 260);
      } else if (!b.disabled) b.classList.remove('is-busy');
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['disabled'] });
}
// A success message right after a button press (copied, saved, sent): that button confirms with a short emerald flash.
function flashDone() {
  const b = lastClick.el?.closest?.('.btn, .icon-btn');
  if (!b || !b.isConnected || performance.now() - lastClick.at > 2500 || !on()) return;
  b.classList.remove('is-done'); void b.offsetWidth; b.classList.add('is-done');
  setTimeout(() => b.classList.remove('is-done'), 900);
}

// ---- cards that follow the mouse (desktop only) ------------------------------------------------------------------
let tiltEl = null, tiltRect = null, tiltEv = null, tiltRaf = 0;
function startTilt() {
  document.addEventListener('pointermove', (e) => {
    if (tier !== 'full' || e.pointerType !== 'mouse') return;
    tiltEv = e;
    if (!tiltRaf) tiltRaf = requestAnimationFrame(tiltFrame);
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', endTilt, { passive: true });
  addEventListener('scroll', () => { tiltRect = null; }, { passive: true });
}
function tiltFrame() {
  tiltRaf = 0;
  const e = tiltEv; if (!e || tier !== 'full') return;
  const card = e.target.closest?.(TILT) || null;
  if (card !== tiltEl) {
    endTilt();
    if (!card || card.classList.contains('rv') || card.closest(NO_REVEAL_IN)) return;
    tiltEl = card; card.classList.add('mo-tilt');
  }
  if (!tiltEl) return;
  if (!tiltRect) tiltRect = tiltEl.getBoundingClientRect();
  if (!tiltRect.width || !tiltRect.height) return;
  const x = Math.min(1, Math.max(0, (e.clientX - tiltRect.left) / tiltRect.width)), y = Math.min(1, Math.max(0, (e.clientY - tiltRect.top) / tiltRect.height));
  const max = tiltRect.width > 420 ? 1.2 : 3; // big blocks barely lean
  const s = tiltEl.style;
  s.setProperty('--mo-ry', ((x - .5) * 2 * max).toFixed(2) + 'deg');
  s.setProperty('--mo-rx', ((.5 - y) * 2 * max).toFixed(2) + 'deg');
  s.setProperty('--mo-mx', (x * 100).toFixed(1) + '%');
  s.setProperty('--mo-my', (y * 100).toFixed(1) + '%');
}
function endTilt() {
  if (!tiltEl) return;
  tiltEl.classList.remove('mo-tilt');
  for (const p of ['--mo-rx', '--mo-ry', '--mo-mx', '--mo-my']) tiltEl.style.removeProperty(p);
  tiltEl = null; tiltRect = null;
}

// ---- chrome: scroll progress, back to top, navigation indicators, home atmosphere --------------------------------
let bar = null, topBtn = null, navInd = null, bnInd = null, parallaxEls = [], ticking = false;
function buildChrome() {
  bar = document.createElement('div'); bar.className = 'mo-progress'; bar.setAttribute('aria-hidden', 'true'); bar.innerHTML = '<i></i>';
  topBtn = document.createElement('button'); topBtn.type = 'button'; topBtn.className = 'mo-top';
  topBtn.setAttribute('aria-label', t('Back to top')); topBtn.title = t('Back to top');
  topBtn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  topBtn.onclick = () => {
    scrollTo({ top: 0, behavior: on() ? 'smooth' : 'auto' });
    document.getElementById('view')?.focus({ preventScroll: true });
  };
  document.body.append(bar, topBtn);
  const nav = document.querySelector('.sidebar .nav');
  if (nav) { navInd = document.createElement('i'); navInd.className = 'mo-nav-ind'; navInd.setAttribute('aria-hidden', 'true'); nav.append(navInd); }
  const bn = document.querySelector('.bottomnav');
  if (bn) { bnInd = document.createElement('i'); bnInd.className = 'mo-bn-ind'; bnInd.setAttribute('aria-hidden', 'true'); bn.append(bnInd); }
}
// the active-page marker glides to the new page's link
function placeNavIndicators() {
  if (navInd) {
    const box = navInd.parentElement, link = box.querySelector('a.active'), group = link?.closest('.nav-group');
    const a = group && !group.classList.contains('open') ? group.querySelector('.nav-cat') : link; // a closed category carries the marker
    const show = !!a && a.offsetParent !== null;
    navInd.classList.toggle('on', show);
    if (show) { const r = a.getBoundingClientRect(); navInd.style.transform = `translateY(${r.top - box.getBoundingClientRect().top + box.scrollTop}px)`; navInd.style.height = r.height + 'px'; }
  }
  if (bnInd) {
    const a = bnInd.parentElement.querySelector('a.active, button.active');
    const show = !!a && a.offsetParent !== null;
    bnInd.classList.toggle('on', show);
    if (show) bnInd.style.transform = `translate(${a.offsetLeft + a.offsetWidth / 2 - 3}px, ${a.offsetTop + a.offsetHeight - 7}px)`;
  }
}
// Home only, desktop and tablet: two original pieces and soft emerald light drift behind the page at different speeds
// while it scrolls, and a few emerald squares assemble into a small checkerboard (CSS scroll timelines: no script runs
// per frame). Browsers without scroll timelines simply do not get this layer.
function buildAtmosphere() {
  if (!SCROLL_TIMELINE || document.querySelector('.mo-atmo')) return;
  const box = document.createElement('div'); box.className = 'mo-atmo'; box.setAttribute('aria-hidden', 'true');
  const sq = Array.from({ length: 6 }, (_, i) => `<i class="mo-sq" style="--k:${i}"></i>`).join('');
  box.innerHTML = `<b class="mo-glow a"></b><b class="mo-glow b"></b><div class="mo-squares">${sq}</div>`;
  import('./pieces.js').then(({ pieceSvg }) => {
    if (box.isConnected) box.insertAdjacentHTML('beforeend', `<span class="mo-pc n">${pieceSvg('n', 'w')}</span><span class="mo-pc r">${pieceSvg('r', 'b')}</span>`);
  }).catch(() => {});
  document.body.prepend(box);
}
function onScroll() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    const y = scrollY, max = document.documentElement.scrollHeight - innerHeight;
    if (y !== lastY) { scrollDir = y > lastY ? 'down' : 'up'; lastY = y; }
    const board = BOARD_ROUTES.has(route);
    const long = max > innerHeight * .35 && !board;
    if (bar.classList.contains('on') !== long) bar.classList.toggle('on', long);
    if (long && !SCROLL_TIMELINE) bar.firstChild.style.transform = `scaleX(${Math.min(1, Math.max(0, y / max)).toFixed(4)})`;
    const showTop = !board && y > innerHeight * 1.2;
    if (topBtn.classList.contains('on') !== showTop) topBtn.classList.toggle('on', showTop);
    for (const el of parallaxEls) el.style.translate = `0 ${(-Math.min(y, innerHeight) * .06).toFixed(1)}px`;
  });
}
