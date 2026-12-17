// Seasonal & holiday themes. The theme of today is chosen on the server by date (Theme Management in the admin panel
// sets dates, priorities and switches); this page asks every minute, so a new season or holiday appears without a
// reload. Each holiday has its own site design (js/site-theme-art.js, css/site-themes.css) and its own chessboard
// design (css/site-themes.css, html[data-board-skin]), loaded only while a theme is shown.
// "Restore standard board" (Settings) hides the current theme for this player only: it remembers that occurrence
// (theme id @ first day), so the next season or holiday is shown again automatically. Signed-in players keep the
// choice in their account. Everything sits behind the content and never takes clicks.
import { store } from './store.js';
import { remote } from './content.js';
import { t } from './i18n/core.js';
import { net, onAuth, get, put } from './net.js';

const POLL_MS = 60000;
const PREVIEW_PARAM = 'site-theme-preview';
const ROOT_VARS = ['--st-a', '--st-b', '--st-c', '--st-greet', '--st-garland', '--st-gsize', '--st-gh', '--st-fh'];
let state = null, timer = null, token = 0, artModule = null;

const previewId = () => { try { return new URLSearchParams(location.search).get(PREVIEW_PARAM); } catch { return null; } };
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd = (a, b) => a + Math.random() * (b - a);
const loadArt = () => (artModule ||= import('./site-theme-art.js'));

function loadCss() {
  if (document.getElementById('site-themes-css')) return Promise.resolve();
  return new Promise((resolve) => {
    const l = document.createElement('link');
    l.id = 'site-themes-css'; l.rel = 'stylesheet'; l.href = 'css/site-themes.css';
    l.onload = l.onerror = () => resolve();
    document.head.appendChild(l);
  });
}

// The answer of the last visit, shown at once on the next start (no wait for the network before the decorations appear);
// the fresh answer replaces it a moment later. Only this public, visitor-independent state is kept.
const LAST_KEY = 'rk_site_theme_last';
const readLast = () => { try { const s = JSON.parse(localStorage.getItem(LAST_KEY)); return s && typeof s === 'object' && !s.preview ? s : null; } catch { return null; } };
const writeLast = (s) => { try { if (s && !s.preview) localStorage.setItem(LAST_KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ } };
let early = null;
// Start-up asks for today's theme together with the other first requests (app.js); startSiteTheme uses that answer.
export function prefetchSiteTheme() {
  // a theme with a design: its drawing code and stylesheet download meanwhile too, so the decorations appear sooner
  early ||= fetchState().then((s) => { if (s?.theme && !previewId()) { loadArt().catch(() => {}); loadCss(); } return s; });
}

let fetchedAt = 0;
async function fetchState() {
  fetchedAt = Date.now();
  const id = previewId();
  const q = id ? '?preview=' + encodeURIComponent(id) : '';
  if (net.down || (typeof navigator !== 'undefined' && navigator.onLine === false)) return state; // offline: keep the last theme, no failed request
  try {
    const r = await fetch('api/public/site-theme' + q, { headers: { accept: 'application/json' }, cache: 'no-store', credentials: 'same-origin' });
    if (r.ok) { const s = await r.json(); writeLast(s); return s; }
  } catch { /* offline: keep what we have */ }
  return state;
}

// The theme this player sees: the site's theme unless they chose the Standard design (a preview always shows).
export function visibleTheme(s = state, settings = store.get('settings')) {
  if (!s?.theme) return null;
  if (s.preview) return s.theme;
  return s.key && settings.standardFor === s.key ? null : s.theme;
}

// For the Settings page: the theme of today and whether this player restored the standard board for it.
export function themeState() {
  const settings = store.get('settings');
  return { theme: state?.theme || null, key: state?.key || null, standard: !!(state?.theme && state.key && settings.standardFor === state.key) };
}
// Pages that describe the theme (the Settings page) redraw their part when it, or this player's choice, changes.
const announce = () => window.dispatchEvent(new Event('mateo:site-theme'));
async function setStandardFor(value) {
  await store.update('settings', (x) => { x.standardFor = value; x.siteTheme = 'follow'; });
  announce();
  if (net.user) { try { await put('/api/me/theme-pref', { standardFor: value }); } catch { /* kept locally; sent again at the next sign-in */ } }
}
// Only this player's view; other players keep the theme. Not permanent: the next season or holiday shows again.
export const restoreStandardBoard = () => (state?.key ? setStandardFor(state.key) : Promise.resolve());
export const showThemeAgain = () => setStandardFor(null);

// The account keeps the choice: it follows the player to other devices and survives signing out and in again.
let syncedFor = null;
async function syncPref(user) {
  if (!user || user.id === syncedFor) return;
  syncedFor = user.id;
  try {
    const { standardFor } = await get('/api/me/theme-pref');
    const local = store.get('settings').standardFor || null;
    if (standardFor && standardFor !== local) { await store.update('settings', (x) => { x.standardFor = standardFor; }); announce(); }
    else if (!standardFor && local) await put('/api/me/theme-pref', { standardFor: local });
  } catch { /* offline: the local choice stays */ }
}

function clear() {
  document.getElementById('site-decor')?.remove();
  document.getElementById('site-decor-preview')?.remove();
  document.querySelectorAll('.st-badge').forEach((b) => b.remove());
  const root = document.documentElement;
  root.classList.remove('st-on', 'st-deco', 'st-move', 'st-photo', 'st-front');
  for (const v of ROOT_VARS) root.style.removeProperty(v);
  delete root.dataset.siteThemeId;
  delete root.dataset.boardSkin;
  root.dataset.siteTheme = 'standard';
}

function particles(art, moving) {
  const box = document.createElement('div');
  box.className = 'sd-parts';
  const n = Math.round((art.count || 16) * (innerWidth < 600 ? 0.5 : innerWidth < 1000 ? 0.75 : 1));
  for (let i = 0; i < n; i++) {
    const el = document.createElement('i');
    el.className = 'sdp m-' + art.motion;
    el.innerHTML = art.particles[i % art.particles.length];
    const st = el.style;
    st.setProperty('--s', rnd(0.6, 1.2).toFixed(2));
    st.setProperty('--x', rnd(-50, 50).toFixed(0) + 'px');
    if (art.motion === 'drift') {
      st.top = rnd(4, 62).toFixed(1) + '%';
      st.setProperty('--y2', rnd(-60, 60).toFixed(0) + 'px');
      st.setProperty('--d', rnd(22, 38).toFixed(1) + 's');
      st.setProperty('--delay', (-rnd(0, 38)).toFixed(1) + 's');
      if (!moving) st.left = rnd(2, 96).toFixed(1) + '%';
    } else if (art.motion === 'twinkle') {
      st.left = rnd(1, 99).toFixed(1) + '%';
      st.top = rnd(2, 70).toFixed(1) + '%';
      st.setProperty('--d', rnd(2.6, 5.4).toFixed(1) + 's');
      st.setProperty('--delay', (-rnd(0, 5)).toFixed(1) + 's');
    } else {
      st.left = rnd(0, 100).toFixed(2) + '%';
      st.setProperty('--d', (art.motion === 'rise' ? rnd(16, 28) : rnd(11, 22)).toFixed(1) + 's');
      st.setProperty('--delay', (-rnd(0, 28)).toFixed(1) + 's');
      if (!moving) st.top = rnd(3, 70).toFixed(1) + '%'; // still: scattered where they are
    }
    box.appendChild(el);
  }
  return box;
}

async function render() {
  const my = ++token;
  const theme = visibleTheme();
  if (!theme) { clear(); return; }
  const design = theme.design || theme.decoration;
  const [{ designArt }] = await Promise.all([loadArt(), loadCss()]);
  if (my !== token) return; // a newer render started meanwhile
  clear();
  const art = design && design !== 'none' ? designArt(design, theme.accent, theme.accent2) : null;
  const settings = store.get('settings');
  const moving = !!(state.animations && settings.decorAnimations !== false && !reducedMotion());
  const deco = !!(state.decorations && art);
  const root = document.documentElement;
  root.dataset.siteTheme = design || 'none';
  root.dataset.siteThemeId = theme.id;
  root.dataset.boardSkin = design || 'none'; // every chessboard of the site wears the theme's own design
  root.classList.add('st-on');
  root.classList.toggle('st-move', moving);
  root.classList.toggle('st-deco', deco);
  root.classList.toggle('st-photo', deco && art.photo);
  root.style.setProperty('--st-a', theme.accent);
  root.style.setProperty('--st-b', theme.accent2);
  root.style.setProperty('--st-c', art?.P.c || theme.accent2);
  const greet = theme.builtin && art?.greet ? `${art.glyph}  ${t(art.greet)}` : '';
  root.style.setProperty('--st-greet', greet ? JSON.stringify(greet) : 'none');

  const layer = document.createElement('div');
  layer.id = 'site-decor';
  layer.className = 'site-decor';
  layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = '<div class="sd-tint"></div>';
  if (deco) {
    root.style.setProperty('--st-garland', art.garland);
    root.style.setProperty('--st-gsize', art.garlandSize);
    root.style.setProperty('--st-gh', art.garlandH + 'px');
    const pattern = document.createElement('div');
    pattern.className = 'sd-pattern';
    pattern.style.backgroundImage = art.pattern;
    pattern.style.backgroundSize = art.patternSize;
    const scene = document.createElement('div');
    scene.className = art.photo ? 'sd-scene sd-photo' : 'sd-scene';
    scene.innerHTML = art.scene;
    const garland = document.createElement('div');
    garland.className = 'sd-garland';
    if (art.garlandAlt) { const alt = document.createElement('i'); alt.style.backgroundImage = art.garlandAlt; garland.appendChild(alt); }
    layer.append(pattern, scene, particles(art, moving), garland);
    for (const brand of document.querySelectorAll('.sidebar .brand, .topbar .brand')) {
      const b = document.createElement('span');
      b.className = 'st-badge';
      b.setAttribute('aria-hidden', 'true');
      b.innerHTML = art.badge;
      brand.appendChild(b);
    }
  }
  document.body.prepend(layer);
  // low corner pictures stay behind the page like everything else; every page ends with room for them, so they can be
  // seen whole once the page is scrolled to the end (css/site-themes.css)
  if (deco && art.photo && layer.querySelector('.sd-low')) {
    root.style.setProperty('--st-fh', String(art.frontH));
    root.classList.add('st-front');
  }

  if (state.preview) {
    const pill = document.createElement('a');
    pill.id = 'site-decor-preview';
    pill.className = 'site-decor-preview';
    const u = new URL(location.href); u.searchParams.delete(PREVIEW_PARAM);
    pill.href = u.pathname + u.search + u.hash;
    pill.textContent = t('Theme preview: {name}', { name: t(theme.name) }) + ' ✕';
    document.body.appendChild(pill);
  }
}

export async function refreshSiteTheme() {
  const pending = early; early = null;
  const next = await (pending || fetchState());
  const changed = JSON.stringify(next) !== JSON.stringify(state);
  state = next;
  // the old "Standard design" switch was a permanent opt-out; it now means "standard for the theme shown now"
  if (state?.key && store.get('settings').siteTheme === 'standard') await setStandardFor(state.key);
  const shown = document.documentElement.classList.contains('st-on');
  if (changed || shown !== !!visibleTheme()) await render();
  if (changed) announce();
}

export function startSiteTheme() {
  if (!remote.available && !previewId()) { early = null; document.documentElement.dataset.siteTheme = 'standard'; return; } // static hosting: the Standard design
  const last = previewId() ? null : readLast();
  if (last && !state) { state = last; render(); } // last visit's theme right away; refreshSiteTheme corrects it if today differs
  refreshSiteTheme();
  onAuth((n) => { if (!n.user) syncedFor = null; else syncPref(n.user); });
  if (net.user) syncPref(net.user);
  store.onChange((k) => { if (k === 'settings') render(); });
  // the tab coming back into view asks again, but not when the last answer is only seconds old (page load fires it too)
  const tick = () => { if (document.visibilityState === 'visible' && Date.now() - fetchedAt > 15000) refreshSiteTheme(); };
  timer = setInterval(tick, POLL_MS);
  document.addEventListener('visibilitychange', tick);
  let w = innerWidth;
  addEventListener('resize', () => { if (Math.abs(innerWidth - w) < 120) return; w = innerWidth; clearTimeout(render.t); render.t = setTimeout(render, 400); });
}
export const stopSiteTheme = () => clearInterval(timer);
