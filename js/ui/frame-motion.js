// Profile Frames motion (Profile → Profile frames): when and how each part of the collection is built, and the
// animations for the changes the server reports: a frame unlocked, a season or holiday opened or ended, a leaderboard
// frame switched on or off, a frame chosen. The look lives in css/frames-motion.css, loaded with the collection.
//
// Rules it keeps:
//  - It decides nothing. Which frames a player holds comes only from the server (/api/frames); the changes animated
//    here are differences between two server answers (the last one this browser saw for the account, and the new one).
//  - Choosing a frame is never delayed: the request goes out at once and the animation follows the server's answer.
//  - The frame pictures are shown exactly as supplied: masks and clip paths reveal them; nothing redraws, recolours,
//    filters or resamples them (a few designs lower an exact copy of their crown or raise their banner into place).
//  - Cards on screen are built first, the rest as they come near; a card that scrolls away mid-way is finished at
//    once; nothing is replayed in one visit; pressing a card finishes its construction at once.
//  - prefers-reduced-motion gets the final state at once; weak devices a short plain fade.
import { t } from '../i18n/core.js';
import { icon } from './icons.js';
import { esc } from './dom.js';
import { avatarHtml } from './user.js';
import { net, get } from '../net.js';

// ---- the library ------------------------------------------------------------------------------------------------
// Motion families. Every animated element below names the family it uses, so the language stays consistent and no two
// kinds of element share a motion by accident.
export const FAMILIES = Object.freeze({
  A: 'mechanical assembly', B: 'geometric transformation', C: 'circular construction', D: 'sequential drawing',
  E: 'layered unfolding', F: 'mask-based reveal', G: 'morphing', H: 'rotational assembly', I: 'particle formation', J: 'chessboard tiles',
});
// How a card is built. Handed out in this order along the collection, so neighbours (side by side and one row apart
// in grids of 2–5 columns) never share one; the order is fixed, so a card is built the same way on every visit.
export const CARD_VARIANTS = Object.freeze([['corners', 'A'], ['lines', 'D'], ['panels', 'B'], ['iris', 'C'], ['bands', 'E'], ['checker', 'J']]);
// How each design's artwork is revealed, chosen by what the picture shows.
export const ART = Object.freeze({
  sprout: 'draw', pawn: 'draw',                                   // drawn SVG rings: stroke by stroke
  bronze: 'metal', silver: 'laurel', gold: 'crown', platinum: 'seal', diamond: 'shards',
  master: 'wings', grandmaster: 'layers', legendary: 'layers',    // animated exclusives: in layers
  elite: 'shield', champion: 'wings', royal: 'curtain',
  legend: 'ten', podium: 'podium', 'grand-champion': 'summit',    // Top 10 / Top 3 / Top 1: each its own
  veteran: 'laurel', streak: 'flame',
  winter: 'snow', 'winter-frost': 'frost', 'new-year': 'sparkle', christmas: 'wreath', 'valentines-day': 'bloom',
  'womens-day': 'bloom-corner', ramadan: 'crescent', 'ramadan-night': 'crescent', 'eid-al-fitr': 'arch', navruz: 'tulips',
  spring: 'bloom', 'eid-al-adha': 'arch', summer: 'sun', autumn: 'leaves',
});
export const ART_FAMILY = Object.freeze({
  draw: 'D', metal: 'D', laurel: 'E', crown: 'A', seal: 'C', shards: 'B', wings: 'E', layers: 'A', shield: 'G', curtain: 'E',
  ten: 'H', podium: 'A', summit: 'C', flame: 'F', snow: 'I', frost: 'I', sparkle: 'I', wreath: 'H', bloom: 'C', 'bloom-corner': 'C',
  crescent: 'H', arch: 'C', tulips: 'E', sun: 'C', leaves: 'B', iris: 'F',
});
// Bands of the picture lowered or raised into place (an exact copy of that band, removed once it has landed).
const CLONES = { crown: ['top'], layers: ['top', 'bottom'], curtain: ['top'], summit: ['top'] };
// The rest of the section.
export const ELEMENT_MOTION = Object.freeze({
  heading: 'H+D', lock: 'A', status: 'B', progress: 'D', number: 'rolling digits', chip: 'G', requirement: 'E', rankTag: 'H',
  avatar: 'A', preview: 'A', button: 'B', tabs: 'G', notification: 'E', empty: 'D', select: 'D', unlock: 'A', expire: 'C',
});
// Timing profiles (ms): small parts are short, artwork detailed, cards in stages, notifications quick.
export const TIMING = Object.freeze({ icon: 380, status: 400, notification: 550, card: 550, art: 800, section: 1000, stagger: 70, maxStagger: 8 });

// ---- state ------------------------------------------------------------------------------------------------------
const played = new Set();               // frame ids already built in this visit (never replayed)
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let cssReady = null;
// The stylesheet is loaded with the collection; the cards are drawn once it is there, so nothing shows unstyled first.
export function frameMotionStyles() {
  if (cssReady) return cssReady;
  cssReady = new Promise((done) => {
    const href = new URL('../../css/frames-motion.css', import.meta.url).href;
    let l = [...document.querySelectorAll('link[rel=stylesheet]')].find((x) => x.href === href);
    if (l && l.sheet) return done(true);
    if (!l) { l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l); }
    const to = setTimeout(() => done(false), 2500);
    l.addEventListener('load', () => { clearTimeout(to); done(true); }, { once: true });
    l.addEventListener('error', () => { clearTimeout(to); done(false); }, { once: true });
  });
  return cssReady;
}
// full · mobile (shorter) · lite (a plain fade) · off (reduced motion: the final state at once)
function tierNow(styled) {
  if (!styled || reduce.matches || !('IntersectionObserver' in window)) return 'off';
  const site = document.documentElement.dataset.moTier;
  if (site === 'reduced') return 'off';
  if (site === 'lite' || typeof CSS === 'undefined' || typeof CSS.registerProperty !== 'function') return 'lite';
  return site === 'mobile' ? 'mobile' : 'full';
}

// ---- what changed between two server answers ---------------------------------------------------------------------
const seenKey = () => 'rk_frames_seen:' + (net.user?.id || net.user?.username || '');
export function loadSeen() { try { return JSON.parse(localStorage.getItem(seenKey()) || 'null'); } catch { return null; } }
export function saveSeen(frames) { try { localStorage.setItem(seenKey(), JSON.stringify(Object.fromEntries(frames.map((f) => [f.id, f.status])))); } catch { /* private mode */ } }
// prev: { id: status } (or null: nothing seen before, so nothing is announced). Only the server's statuses are compared.
export function frameChanges(prev, frames) {
  if (!prev) return [];
  const out = [];
  for (const f of frames) {
    const was = prev[f.id];
    if (!was || was === f.status) continue;
    const on = f.status === 'unlocked', wasOn = was === 'unlocked';
    if (on && !wasOn) out.push({ id: f.id, was, type: f.kind === 'season' ? 'season' : f.kind === 'rank' ? 'rank-on' : 'unlock' });
    else if (!on && wasOn) out.push({ id: f.id, was, type: f.kind === 'season' ? 'expire' : 'rank-off' });
  }
  return out;
}

// ---- notifications ---------------------------------------------------------------------------------------------
// A short notice with the player's picture in the frame concerned; unfolds from a gold line and folds back into it.
export function frameToast(text, { frame = null, kind = 'good', ms = 3600 } = {}) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast fm-toast fm-note ' + kind;
  el.setAttribute('role', 'status');
  el.innerHTML = `${net.user ? avatarHtml({ ...net.user, frame }, 34) : ''}<span>${esc(text)}</span>`;
  box.appendChild(el);
  dispatchEvent(new CustomEvent('mateo:toast', { detail: { kind } }));
  setTimeout(() => el.classList.add('out'), ms - 450);
  setTimeout(() => el.remove(), ms);
}

// ---- rolling numbers -----------------------------------------------------------------------------------------------
// The digits of the numbers in `el` roll to their value, then the plain text is put back.
export function rollNumbers(el, delay) {
  const nodes = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (/\d/.test(n.nodeValue)) nodes.push(n);
  const undo = [];
  for (const n of nodes) {
    const span = document.createElement('span');
    span.className = 'fm-rolling';
    // split first, then escape: digits inside an escaped character (&#39;) are never touched
    span.innerHTML = n.nodeValue.split(/(\d+)/).map((part, j) => (j % 2 ? `<span class="fm-num" role="text" aria-label="${part}">${[...part].map((d, i) =>
      `<span class="fm-dg" aria-hidden="true" style="--v:${d};--i:${i}"><span><i>0</i><i>1</i><i>2</i><i>3</i><i>4</i><i>5</i><i>6</i><i>7</i><i>8</i><i>9</i></span></span>`).join('')}</span>` : esc(part))).join('');
    span.style.setProperty('--rd', delay + 'ms');
    n.replaceWith(span);
    undo.push(() => span.isConnected && span.replaceWith(n));
  }
  return () => undo.forEach((u) => u());
}

// The artwork's reveal is prepared: drawn rings get unit path lengths, designs with a crown or banner get an exact copy
// of that band of the picture (removed by the returned function).
function prepArt(card) {
  const art = card.dataset.fmArt;
  if (art === 'draw') {
    card.querySelectorAll('.avf-art circle[fill="none"]').forEach((c) => c.setAttribute('pathLength', '1'));
    card.querySelectorAll('.avf-art :is(rect, path, circle:not([fill="none"]))').forEach((p, i) => p.style.setProperty('--k', i));
  }
  const pic = card.querySelector('.avf-pic');
  const clones = (CLONES[art] || []).map((part) => { const c = pic?.cloneNode(true); if (!c) return null; c.classList.add('fm-clone', part); c.setAttribute('aria-hidden', 'true'); pic.after(c); return c; }).filter(Boolean);
  return () => clones.forEach((c) => c.remove());
}

// ---- the controller --------------------------------------------------------------------------------------------
// box: the collection's root (.fc-root). hooks.statusOf(frame) → { cls, text } for a status line.
export function frameMotion(box, { styled = true, statusOf } = {}) {
  const tier = tierNow(styled);
  box.dataset.fmTier = tier;
  const k = tier === 'mobile' ? 0.82 : 1;
  const CARD = TIMING.card * k, ARTMS = TIMING.art * k;
  const timers = new Set();
  const finishing = new Map();          // element → function that finishes it at once
  const events = new Map();             // card → change waiting for the card to be seen
  let enterIO = null, nearIO = null, batch = [], batchQueued = false;

  const alive = () => box.isConnected;
  const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); if (alive()) fn(); else stop(); }, ms); timers.add(id); return id; };
  function stop() { for (const id of timers) clearTimeout(id); timers.clear(); enterIO?.disconnect(); nearIO?.disconnect(); for (const f of finishing.values()) f(); finishing.clear(); }
  // The page's own construction (css/motion.css) and the launch screen go first.
  const blocked = () => {
    const sp = document.getElementById('splash');
    if (sp && !sp.classList.contains('done')) return 'wait';
    const st = box.closest('[data-mo-state]')?.dataset.moState;
    return st === 'waiting' || st === 'approaching' ? 'wait' : st === 'entering' ? 'soon' : '';
  };

  if (tier !== 'off') {
    enterIO = new IntersectionObserver((list) => {
      for (const e of list) {
        if (e.isIntersecting) { enterIO.unobserve(e.target); batch.push(e.target); }
      }
      if (batch.length && !batchQueued) { batchQueued = true; requestAnimationFrame(() => runBatch(false)); }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.12 });
    // Near the screen: the picture is fetched and decoded, so it is ready when its reveal starts.
    nearIO = new IntersectionObserver((list) => {
      for (const e of list) {
        if (!e.isIntersecting) continue;
        nearIO.unobserve(e.target);
        const img = e.target.querySelector('.avf-pic img');
        if (img) { img.loading = 'eager'; img.decode?.().catch(() => {}); }
      }
    }, { rootMargin: '60% 0px 60% 0px' });
  }

  function runBatch(waited) {
    const b = blocked();
    if (b === 'wait' || (b === 'soon' && !waited)) { later(() => runBatch(b === 'soon'), b === 'soon' ? 350 : 120); return; }
    batchQueued = false;
    const list = batch.filter((el) => el.isConnected); batch = [];
    const rects = new Map(list.map((el) => [el, el.getBoundingClientRect()]));
    list.sort((a, b2) => (a.matches('h4') ? 0 : 1) - (b2.matches('h4') ? 0 : 1) || rects.get(a).top - rects.get(b2).top || rects.get(a).left - rects.get(b2).left);
    let slot = 0;
    for (const el of list) {
      const delay = Math.min(slot, TIMING.maxStagger) * TIMING.stagger;
      if (el.matches('h4')) { playHeading(el, delay); continue; }
      slot++;
      if (el.dataset.fm === 'wait') playCard(el, delay + (list[0].matches('h4') ? 120 : 0));
      else if (events.has(el)) later(() => playEvent(el), delay + 120);
    }
  }

  function playHeading(h, delay) {
    h.style.setProperty('--fm-d', delay + 'ms');
    h.dataset.fm = 'go';
    later(() => { delete h.dataset.fm; h.style.removeProperty('--fm-d'); }, delay + TIMING.section + 250);
  }

  // Assign the stable variants (the card's construction and its artwork's reveal).
  function mark(card, i) {
    card.dataset.fmv = CARD_VARIANTS[i % CARD_VARIANTS.length][0];
    card.dataset.fmArt = ART[card.dataset.f] || 'iris';
  }

  // A card is built: structure, then the frame around an empty seat, then the picture is seated, then the words,
  // the bar is drawn, the status plate opens and the lock clicks shut.
  function playCard(card, delay) {
    played.add(card.dataset.f);
    if (tier === 'lite') {
      card.style.setProperty('--fm-d', delay + 'ms'); card.dataset.fm = 'go';
      const end = () => { delete card.dataset.fm; card.style.removeProperty('--fm-d'); finishing.delete(card); };
      finishing.set(card, end); later(end, delay + 400);
      return;
    }
    const A = delay + CARD * 0.35, V = A + ARTMS * 0.92, T = delay + CARD * 0.6, B = delay + CARD * 1.05;
    const vars = { '--fm-d': delay, '--fm-ad': A, '--fm-vd': V, '--fm-td': T, '--fm-bd': B, '--fm-sd': B + 180 * k, '--fm-ld': B + 300 * k };
    for (const [n, v] of Object.entries(vars)) card.style.setProperty(n, Math.round(v) + 'ms');
    const unclone = prepArt(card);
    const unroll = rollNumbers(card.querySelector('.fc-num') || document.createElement('i'), Math.round(B));
    card.dataset.fm = 'go';
    card.dataset.fmPlay = 'text bar status lock art avatar';
    const end = () => {
      delete card.dataset.fm; delete card.dataset.fmPlay;
      for (const n of Object.keys(vars)) card.style.removeProperty(n);
      unclone(); unroll(); finishing.delete(card);
    };
    finishing.set(card, end);
    later(end, Math.max(V + 480 * k, B + 1500) + 120);
  }

  // ---- changes reported by the server -------------------------------------------------------------------------
  const isGold = (card) => card.dataset.kind === 'rank';
  // The card is drawn in its new state; until it is seen it keeps the look it had before.
  function stage(card, ev, frame) {
    const st = card.querySelector('.fc-status');
    const before = statusOf?.({ ...frame, status: ev.was }, true);
    if (st && before) { card._fmStatus = { text: st.textContent, cls: st.className }; st.textContent = before.text; st.className = 'fc-status ' + before.cls; }
    if (ev.type === 'expire' || ev.type === 'rank-off') {
      card.classList.add('fm-was-open', 'fm-nolock'); if (isGold(card)) card.classList.add('fm-gold');
    } else {
      card.classList.add('fm-was-locked', 'fm-bar-wait');
      if (!card.querySelector('.fc-lock')) card.insertAdjacentHTML('afterbegin', `<span class="fc-lock fm-temp">${icon('lock', 14)}</span>`);
    }
    events.set(card, ev);
    played.add(card.dataset.f);
  }
  function swapStatus(card) {
    const st = card.querySelector('.fc-status'), s = card._fmStatus;
    if (!st || !s) return;
    st.textContent = s.text; st.className = s.cls + ' fm-swap'; delete card._fmStatus;
    later(() => st.classList.remove('fm-swap'), 500);
  }
  function playEvent(card) {
    const ev = events.get(card); events.delete(card);
    if (!ev || !card.isConnected) return;
    const quick = tier === 'off' || tier === 'lite';
    if (ev.type === 'expire' || ev.type === 'rank-off') {
      // the highlight fades, a thin ring closes round the picture, the frame settles into its resting look, the lock engages
      const end = () => { card.classList.remove('fm-was-open', 'fm-nolock', 'fm-dim', 'fm-closing', 'fm-engage', 'fm-gold'); swapStatus(card); finishing.delete(card); };
      if (quick) return end();
      finishing.set(card, end);
      later(() => card.classList.add('fm-dim'), 150);
      later(() => card.classList.add('fm-closing'), 450);
      later(() => card.classList.remove('fm-was-open'), 650);
      later(() => { card.classList.remove('fm-nolock'); card.classList.add('fm-engage'); swapStatus(card); }, 1300);
      later(end, 2100);
      return;
    }
    // unlocked / season opened / leaderboard frame on: the lock comes apart, the frame assembles in colour, a light
    // travels round the border (emerald; gold for a leaderboard frame), then the new status opens
    const lock = card.querySelector('.fc-lock.fm-temp');
    let unclone = () => {};
    const end = () => {
      lock?.remove(); unclone();
      card.classList.remove('fm-was-locked', 'fm-bar-wait', 'fm-trace', 'fm-trace-emerald');
      delete card.dataset.fmPlay; for (const n of ['--fm-ad', '--fm-vd', '--fm-bd']) card.style.removeProperty(n);
      swapStatus(card); finishing.delete(card);
    };
    if (quick) return end();
    finishing.set(card, end);
    lock?.classList.add('fm-open');
    later(() => {
      lock?.remove();
      card.classList.remove('fm-was-locked');
      card.style.setProperty('--fm-ad', '0ms'); card.style.setProperty('--fm-vd', Math.round(ARTMS * 0.92) + 'ms');
      unclone = prepArt(card);
      card.dataset.fmPlay = 'art avatar';
    }, 320);
    later(() => card.classList.add('fm-trace', ...(isGold(card) ? [] : ['fm-trace-emerald'])), 320 + ARTMS + 60);
    later(() => { // the new status opens and the progress bar is drawn again
      swapStatus(card);
      card.style.setProperty('--fm-bd', '0ms'); card.dataset.fmPlay += ' bar'; card.classList.remove('fm-bar-wait');
    }, 320 + ARTMS + 380);
    later(end, 320 + ARTMS + 1500);
  }

  // ---- public ------------------------------------------------------------------------------------------------
  return {
    tier,
    // After the whole collection is drawn: mark what is to be built and watch it. changes: [{ id, type, was }].
    prepare(frames, changes = []) {
      const byId = new Map(frames.map((f) => [f.id, f]));
      [...box.querySelectorAll('.fc-card')].forEach((card, i) => {
        mark(card, i);
        const ev = changes.find((c) => c.id === card.dataset.f);
        if (ev) { stage(card, ev, byId.get(ev.id)); if (tier === 'off') playEvent(card); else enterIO.observe(card); return; }
        if (tier === 'off' || played.has(card.dataset.f)) return;
        card.dataset.fm = 'wait';
        enterIO.observe(card); nearIO.observe(card);
      });
      if (tier === 'off') return;
      box.querySelectorAll('.fc-group > h4').forEach((h) => {
        if (box.dataset.fmSeen) return;
        h.dataset.fm = 'wait'; enterIO.observe(h);
      });
      box.dataset.fmSeen = '1';
    },
    // A card was drawn again (its state changed): no construction, the new element is shown as it is.
    replaced(card, i) { mark(card, i); played.add(card.dataset.f); },
    // A change the server reported while the collection is open (a card already on the page).
    change(card, ev, frame) {
      if (!card) return;
      stage(card, ev, frame);
      if (tier === 'off') return playEvent(card);
      const r = card.getBoundingClientRect();
      if (r.bottom > 0 && r.top < innerHeight) later(() => playEvent(card), 60); else enterIO.observe(card);
    },
    // The player picked a frame: the border's parts connect, a gold light travels round it once.
    selected(card) {
      if (!card || tier === 'off' || tier === 'lite') return;
      card.classList.add('fm-select');
      later(() => card.classList.add('fm-trace'), 260);
      later(() => card.classList.remove('fm-select', 'fm-trace'), 1600);
    },
    // The preview at the top: the picture is seated, the frame attached around it, the words and buttons built.
    top(el, { roll = false } = {}) {
      if (!el || tier === 'off' || tier === 'lite') return;
      el.dataset.fm = 'attach';
      const unroll = roll ? rollNumbers(el.querySelector('.fc-place') || document.createElement('i'), 350) : () => {};
      later(() => { if (el.dataset.fm === 'attach') delete el.dataset.fm; unroll(); }, 1700);
    },
    // The player's own picture across the page (top bar, side menu) takes the new frame.
    reattach() {
      if (tier === 'off' || tier === 'lite') return;
      const els = document.querySelectorAll('.top-avatar .avf, .user-card.me .avf');
      els.forEach((a) => a.classList.add('fm-reattach'));
      setTimeout(() => els.forEach((a) => a.classList.remove('fm-reattach')), 700);
    },
    // A press on a card that is still being built finishes it at once (interactions come first).
    finish(el) { finishing.get(el)?.(); },
    stop,
  };
}

// ---- framed avatars anywhere on the site (js/ui/motion.js finds them, this builds them) --------------------------
// A large framed picture (48 px and up: profile header, podium, previews) gets its design's own reveal and the player's
// picture is seated in the finished frame; a small one (lists, tables) has its frame attached with one short move.
export function revealAvatar(a, delay = 0) {
  if (!a.isConnected) return;
  const big = a.dataset.fmWait === 'big' && typeof CSS !== 'undefined' && typeof CSS.registerProperty === 'function';
  const artMs = (document.documentElement.dataset.moTier === 'mobile' ? 0.82 : 1) * TIMING.art;
  a.dataset.fmArt = ART[a.dataset.frame] || 'iris';
  a.style.setProperty('--fm-ad', Math.round(delay) + 'ms');
  a.style.setProperty('--fm-vd', Math.round(delay + artMs * 0.92) + 'ms');
  const unclone = big ? prepArt(a) : () => {};
  a.dataset.fmPlay = big ? 'art avatar' : 'attach';
  delete a.dataset.fmWait;
  setTimeout(() => {
    delete a.dataset.fmPlay; delete a.dataset.fmArt;
    a.style.removeProperty('--fm-ad'); a.style.removeProperty('--fm-vd'); unclone();
  }, delay + (big ? artMs + 700 : 800));
}

// ---- frame news anywhere on the site -----------------------------------------------------------------------------
// What the player has already been told about (kept per account, separate from what the collection has shown).
const toldKey = () => 'rk_frames_told:' + (net.user?.id || net.user?.username || '');
export function frameNews(frames) {
  let told = null;
  try { told = JSON.parse(localStorage.getItem(toldKey()) || 'null'); } catch { /* private mode */ }
  try { localStorage.setItem(toldKey(), JSON.stringify(Object.fromEntries(frames.map((f) => [f.id, f.status])))); } catch { /* private mode */ }
  return frameChanges(told, frames);
}
// Notices for frames unlocked, seasons and holidays opened or ended (leaderboard places have their own notices from
// the server, js/social.js). One notice per kind of change, one after another.
export function announceFrames(changes, frames, { first = 600 } = {}) {
  const by = (type) => changes.filter((c) => c.type === type).map((c) => frames.find((f) => f.id === c.id)).filter(Boolean);
  const names = (l) => l.map((f) => t(f.name)).join(', ');
  [
    [by('unlock'), (l) => t('Frame unlocked: {name}', { name: names(l) }), 'good'],
    [by('season'), (l) => t('Now available: {name}', { name: names(l) }), 'good'],
    [by('expire'), (l) => t('{name}: the season is over. The frame stays in your collection and comes back with its season.', { name: names(l) }), 'expire'],
  ].filter(([l]) => l.length).forEach(([l, text, kind], i) => setTimeout(() => frameToast(text(l), { frame: l[0].id, kind, ms: 4200 }), first + i * 900));
}
// Once per visit, a little after start-up: the server's frame statuses are compared with what the player was told.
export async function checkFrameNews() {
  const key = 'rk_frame_news:' + (net.user?.id || '');
  if (!net.user || !net.available || sessionStorage.getItem(key) || /\/profile\/?$/.test(location.pathname)) return;
  sessionStorage.setItem(key, '1');
  let d;
  try { d = await get('/api/frames'); } catch { return; }
  if (!net.user) return;
  announceFrames(frameNews(d.frames), d.frames);
}

// The empty collection: a frame and its lock are drawn.
export function emptyHtml(text) {
  return `<div class="fm-empty"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="30" r="21" pathLength="1" style="--k:0"/><circle class="fm-g" cx="32" cy="30" r="15" pathLength="1" style="--k:1"/>`
    + `<path class="fm-g" d="M18 55h28" pathLength="1" style="--k:2"/><rect x="26" y="29" width="12" height="9" rx="2" pathLength="1" style="--k:3"/><path d="M28.5 29v-3a3.5 3.5 0 0 1 7 0v3" pathLength="1" style="--k:4"/></svg>`
    + `<p class="muted small" style="margin:0">${esc(text)}</p></div>`;
}
