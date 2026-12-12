// Seasonal & holiday themes. The administrator decides which theme is active (Theme Management in the admin panel);
// the server tells this page. Each holiday has its own design (js/site-theme-art.js, css/site-themes.css), loaded only
// while a theme is shown. The player can always choose the Standard design or still decorations in Settings.
// Everything sits behind the content or around the logo and never takes clicks, so the board and every control work as before.
import { store } from './store.js';
import { remote } from './content.js';
import { t } from './i18n/core.js';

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

async function fetchState() {
  const id = previewId();
  const q = id ? '?preview=' + encodeURIComponent(id) : '';
  try {
    const r = await fetch('api/public/site-theme' + q, { headers: { accept: 'application/json' }, cache: 'no-store', credentials: 'same-origin' });
    if (r.ok) return await r.json();
  } catch { /* offline: keep what we have */ }
  return state;
}

// The theme this player sees: the site's theme unless they chose the Standard design (a preview always shows).
export function visibleTheme(s = state, settings = store.get('settings')) {
  if (!s?.theme) return null;
  if (s.preview) return s.theme;
  return settings.siteTheme === 'standard' ? null : s.theme;
}

// A picture in front of the page steps aside (fades) while the pointer or keyboard focus is on what lies under it.
let stopDodging = null;
function dodge(front) {
  const PAD = 24;
  let frame = 0, x = -1, y = -1;
  const hit = (r, px, py) => px >= r.left - PAD && px <= r.right + PAD && py >= r.top - PAD && py <= r.bottom + PAD;
  const update = () => {
    frame = 0;
    // keyboard focus on a control (not the page itself, which the router focuses after each navigation)
    const el = document.activeElement;
    let f = el && el !== document.body && el.matches(':focus-visible') ? el.getBoundingClientRect() : null;
    if (f && f.width * f.height > innerWidth * innerHeight / 3) f = null;
    for (const img of front.children) {
      const r = img.getBoundingClientRect();
      const focused = f && f.right > r.left && f.left < r.right && f.bottom > r.top && f.top < r.bottom;
      img.classList.toggle('sd-away', hit(r, x, y) || !!focused);
    }
  };
  const later = () => { if (!frame) frame = requestAnimationFrame(update); };
  const move = (e) => { x = e.clientX; y = e.clientY; later(); };
  const out = () => { x = y = -1; later(); };
  document.addEventListener('pointermove', move, { passive: true });
  document.addEventListener('pointerleave', out);
  document.addEventListener('focusin', later);
  addEventListener('scroll', later, { passive: true });
  stopDodging = () => {
    document.removeEventListener('pointermove', move); document.removeEventListener('pointerleave', out);
    document.removeEventListener('focusin', later); removeEventListener('scroll', later);
    if (frame) cancelAnimationFrame(frame);
    stopDodging = null;
  };
}

function clear() {
  stopDodging?.();
  document.getElementById('site-decor')?.remove();
  document.getElementById('site-decor-front')?.remove();
  document.getElementById('site-decor-preview')?.remove();
  document.querySelectorAll('.st-badge').forEach((b) => b.remove());
  const root = document.documentElement;
  root.classList.remove('st-on', 'st-deco', 'st-move', 'st-photo', 'st-front');
  for (const v of ROOT_VARS) root.style.removeProperty(v);
  delete root.dataset.siteThemeId;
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
  // low corner pictures: a copy in front of the page for wide screens (css/site-themes.css chooses which copy shows)
  const low = deco && art.photo ? layer.querySelectorAll('.sd-low') : [];
  if (low.length) {
    const front = document.createElement('div');
    front.id = 'site-decor-front';
    front.className = 'site-decor-front sd-photo';
    front.setAttribute('aria-hidden', 'true');
    for (const img of low) front.appendChild(img.cloneNode(true));
    root.style.setProperty('--st-fh', String(art.frontH));
    root.classList.add('st-front');
    layer.after(front);
    dodge(front);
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
  const next = await fetchState();
  const changed = JSON.stringify(next) !== JSON.stringify(state);
  state = next;
  const shown = document.documentElement.classList.contains('st-on');
  if (changed || shown !== !!visibleTheme()) await render();
}

export function startSiteTheme() {
  if (!remote.available && !previewId()) { document.documentElement.dataset.siteTheme = 'standard'; return; } // static hosting: the Standard design
  refreshSiteTheme();
  store.onChange((k) => { if (k === 'settings') render(); });
  const tick = () => { if (document.visibilityState === 'visible') refreshSiteTheme(); };
  timer = setInterval(tick, POLL_MS);
  document.addEventListener('visibilitychange', tick);
  let w = innerWidth;
  addEventListener('resize', () => { if (Math.abs(innerWidth - w) < 120) return; w = innerWidth; clearTimeout(render.t); render.t = setTimeout(render, 400); });
}
export const stopSiteTheme = () => clearInterval(timer);
