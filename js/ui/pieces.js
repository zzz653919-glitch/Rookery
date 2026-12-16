// Original vector chess pieces for Mateo (drawn for this project).
// A weighted Staunton set with a sculpted, 3D look: turned parts with layered light (material, volume, specular and
// rim light), engraved rings, contact shadows and a realistic carved knight. Colours come from CSS
// variables so piece themes are pure CSS and need no extra files:
//   --p1 highlight  --p2 mid-tone  --p3 shadow  --pe edge  --pd incised detail  --pg specular
// In the browser every piece is drawn once per page: a hidden sprite (#piece-sprite) holds one <symbol> per piece and
// the gradients of each piece theme, and every square only holds <svg><use href="#pz-n"/></svg>. A full board is then
// a few kilobytes of markup instead of 270 KB, so boards and game lists render and update fast. The theme colours still
// come from CSS: each theme's gradients sit in a context element that the theme's CSS rules match, and pieces pick the
// gradients of their own context through CSS variables (--pzb, --pzs, --pzr, --pzw).

import { store } from '../store.js';
import { activeSkin, setFor } from './chess-sets.js';
import { setPieceSvg, lathe, HORSE } from './set-pieces.js';

let uid = 0;

// ---- the standard Staunton set --------------------------------------------------------------------------------
// Turned parts are drawn from profiles [[y, halfWidth] …] (top to bottom). Every part gets four layers: the material
// (a cylinder gradient with a reflected-light edge), a vertical light-to-shadow overlay for volume, a specular streak
// with a rim light, and the edge. Collars cast a soft contact shadow on the part below them.
const L = (prof) => lathe(prof, true);
// a turned collar seen from slightly above: the far rim bulges up, the near rim curves down
const lens = (y, hw, h) => { const k = hw * 0.34; return `M${50 - hw} ${y} Q50 ${y - k * 0.5} ${50 + hw} ${y} V${y + h} Q50 ${y + h + k} ${50 - hw} ${y + h} Z`; };
const rim = (y, hw) => `M${50 - hw + 1.6} ${y + 0.5} Q50 ${y + hw * 0.34} ${50 + hw - 1.6} ${y + 0.5}`;

const PARTS = {
  p: (P) => `${P.foot()}
    ${P.body(L([[40, 6], [50, 6.2], [58, 7.4], [65, 10.2], [71, 14], [76.2, 17.8]]))}${P.ao(46.6, 6.4)}
    ${P.collar(41, 13.4, 4.6)}${P.groove(`M38 ${43.4} Q50 ${47.6} 62 ${43.4}`, 0.9)}
    ${P.ao(41.2, 9.5, 1.6)}${P.ball(50, 28.4, 12.4)}`,
  r: (P) => `${P.foot()}
    ${P.body(L([[37.5, 14.6], [50, 13.8], [60, 14.4], [68, 16], [76.2, 18]]))}${P.ao(39.9, 14)}
    ${P.collar(33.6, 18.8, 5)}${P.groove(`M33 ${36.4} Q50 ${42.6} 67 ${36.4}`, 0.9)}
    <path d="M34.5 12.6 H65.5 V21 H34.5 Z" fill="var(--p3)" stroke="var(--pe)" stroke-width="1.2"/>
    ${P.body('M32.6 34 C31.2 31.6 30.4 29.6 30.4 27 V11.4 H39.2 V18.4 H45.4 V11.4 H54.6 V18.4 H60.8 V11.4 H69.6 V27 C69.6 29.6 68.8 31.6 67.4 34 Q50 36.4 32.6 34 Z')}
    ${P.groove('M31.2 25.6 Q50 28.4 68.8 25.6', 1.1)}${P.gloss('M33.2 13.6 V24', 1.4, 0.55)}`,
  b: (P) => `${P.foot()}
    ${P.body(L([[60, 6.4], [66, 7.2], [71, 10.6], [76.2, 17.8]]))}${P.ao(62.4, 6.6)}
    ${P.collar(57.2, 12.8, 3.6)}${P.ao(57.4, 10.2, 1.3)}
    ${P.collar(51.6, 15.6, 4.8)}${P.groove('M35.6 54.4 Q50 59.4 64.4 54.4', 0.9)}
    ${P.body('M50 13.4 C59.6 17.6 66.2 27.6 65 37.6 C64.4 42.8 61.6 46.8 58.8 49.6 Q57.6 52.8 50 53.4 Q42.4 52.8 41.2 49.6 C38.4 46.8 35.6 42.8 35 37.6 C33.8 27.6 40.4 17.6 50 13.4 Z')}
    <path d="M45.8 25.8 L58.8 38.2 L57.2 40.6 L44.2 28.2 Z" fill="var(--pd)" stroke="var(--pe)" stroke-width=".8" stroke-linejoin="round"/>${P.gloss('M44.6 29 L57.4 41.2', 0.9, 0.7)}
    ${P.groove('M41.6 47.8 Q50 51.2 58.4 47.8', 1)}
    ${P.body(L([[10.6, 2.4], [13.8, 3.2]]))}${P.ball(50, 8.4, 4.4)}`,
  q: (P) => `${P.foot()}
    ${P.body(L([[55.5, 7.6], [63, 8], [70, 11.8], [76.2, 18]]))}${P.ao(57.8, 7.8)}
    ${P.collar(52.6, 13.8, 3.8)}${P.ao(52.8, 11, 1.3)}
    ${P.collar(46.2, 17.4, 5)}${P.groove('M33.4 49 Q50 55 66.6 49', 0.9)}
    ${P.body(L([[23.4, 16.8], [28, 15], [36, 11.6], [43, 10.6], [46.6, 11.8]]))}
    ${P.body('M38.6 22 C38.8 13.6 61.2 13.6 61.4 22 Z')}
    ${P.body('M32.8 24.6 L30.4 15.4 L36.6 20.6 L37.2 12.6 L43.4 19.6 L45.4 11.4 L50 19.2 L54.6 11.4 L56.6 19.6 L62.8 12.6 L63.4 20.6 L69.6 15.4 L67.2 24.6 Q50 28 32.8 24.6 Z')}
    ${P.groove('M33.2 23.4 Q50 26.6 66.8 23.4', 0.9)}
    ${[[30.4, 14.4, 2.5], [37.2, 11.6, 2.5], [45.4, 10.4, 2.5], [54.6, 10.4, 2.5], [62.8, 11.6, 2.5], [69.6, 14.4, 2.5]].map(([x, y, r]) => P.ball(x, y, r)).join('')}
    ${P.body(L([[9.6, 2.2], [13.6, 3]]))}${P.ball(50, 7.4, 4.4)}`,
  k: (P) => `${P.foot()}
    ${P.body(L([[55, 8], [63, 8.4], [70, 12], [76.2, 18]]))}${P.ao(57.4, 8.2)}
    ${P.collar(52.2, 14, 3.8)}${P.ao(52.4, 11.2, 1.3)}
    ${P.collar(45.8, 17.6, 5)}${P.groove('M33.2 48.6 Q50 54.6 66.8 48.6', 0.9)}
    ${P.body(L([[24.6, 16.4], [30, 14.8], [38, 11.4], [45.8, 11.2]]))}
    ${P.body('M37.4 22.4 C38 14.8 62 14.8 62.6 22.4 Z')}${P.gloss('M41.6 19.2 Q44 16.6 48 16.2', 1.1, 0.55)}
    ${P.collar(21.4, 18.4, 3.8)}${P.groove('M32.4 23.2 Q50 27.6 67.6 23.2', 0.8)}
    ${P.body('M47.7 16.4 L47.9 10.7 L42.5 11.3 L41.4 8.4 L42.5 5.5 L47.9 6.1 L47.5 2.3 L50 1.1 L52.5 2.3 L52.1 6.1 L57.5 5.5 L58.6 8.4 L57.5 11.3 L52.1 10.7 L52.3 16.4 Z')}
    ${P.gloss('M50 2.8 V15.4 M43 8.4 H57', 0.9, 0.6)}`,
  n: (P) => `${P.foot()}
    ${P.body(HORSE.body)}${P.body(HORSE.mane)}
    ${HORSE.strands.map((d) => P.groove(d, 0.85)).join('')}
    ${P.groove(HORSE.cheek, 1)}${P.groove(HORSE.neck, 0.8)}${P.groove(HORSE.jaw, 0.9)}${P.groove(HORSE.mouth, 0.9)}${P.groove(HORSE.brow, 0.9)}${P.groove(HORSE.ear, 0.9)}
    ${P.gloss(HORSE.shine, 1.4, 0.55)}${P.gloss(HORSE.noseShine, 1.1, 0.6)}
    <ellipse cx="35.6" cy="31.8" rx="2.7" ry="1.75" transform="rotate(-24 35.6 31.8)" fill="var(--pd)"/><circle cx="34.9" cy="31.2" r=".75" fill="var(--pg)"/>
    <ellipse cx="24.1" cy="45" rx="1.75" ry="1.1" transform="rotate(-42 24.1 45)" fill="var(--pd)"/>
    ${P.collar(72.8, 23.4, 4)}${P.groove('M28 75.4 Q50 83 72 75.4', 0.8)}`,
};

// `g(k)`: the paint of gradient k (b material, v volume, s specular, r ball, w ball reflection, g contact shadow).
const inlinePaint = (id) => (k) => `url(#${id}${k})`;
const spritePaint = (k) => (k === 'v' || k === 'g' ? `url(#pz-${k})` : `var(--pz${k})`);
function build(g) {
  const body = (d) => `<path d="${d}" fill="${g('b')}" stroke="var(--pe)" stroke-width="1.35" stroke-linejoin="round"/><path d="${d}" fill="${g('v')}"/><path d="${d}" fill="${g('s')}"/>`;
  const ball = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${g('r')}" stroke="var(--pe)" stroke-width="1.35"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${g('w')}"/>`;
  // soft shadow a collar or head casts on the part under it
  const ao = (y, hw, h = 1.5) => `<ellipse cx="50" cy="${y}" rx="${hw}" ry="${h}" fill="#000" opacity=".26"/>`;
  // an engraved line: a dark cut with a lit lower lip
  const groove = (d, w = 1) => `<path d="${d}" stroke="var(--pd)" stroke-width="${w}" fill="none" stroke-linecap="round" opacity=".85"/><path d="${d}" transform="translate(0 .75)" stroke="var(--pg)" stroke-width="${w * 0.6}" fill="none" stroke-linecap="round" opacity=".4"/>`;
  const gloss = (d, w = 1, o = 0.6) => `<path d="${d}" stroke="var(--pg)" stroke-width="${w}" fill="none" stroke-linecap="round" opacity="${o}"/>`;
  const foot = () => `
    <ellipse cx="50" cy="91.2" rx="32.5" ry="3.6" fill="${g('g')}"/>
    ${body(L([[83.2, 25.8], [84.4, 27.8], [87.2, 28.6], [89.6, 27.9], [90.8, 26.4]]))}${groove('M23 87.2 Q50 91 77 87.2', 0.8)}
    <ellipse cx="50" cy="83.6" rx="23.4" ry="1.3" fill="#000" opacity=".22"/>
    ${body(L([[78.6, 21.6], [79.8, 23.6], [81.6, 24.2], [83.6, 23.4]]))}
    <ellipse cx="50" cy="78.9" rx="19.6" ry="1.1" fill="#000" opacity=".2"/>
    ${body(L([[75.8, 17.6], [76.8, 19.4], [78.9, 19.8]]))}`;
  const collar = (y, hw, h) => `${body(lens(y, hw, h))}${gloss(rim(y, hw), 0.9, 0.55)}`;
  return { body, ball, ao, groove, gloss, foot, collar };
}

export const PIECE_SVG = {};
for (const t of Object.keys(PARTS)) PIECE_SVG[t] = PARTS[t];

const st = (o, v, op) => `<stop offset="${o}" style="stop-color:${v}"${op != null ? ` stop-opacity="${op}"` : ''}/>`;
const fixedGradients = (id) => `<linearGradient id="${id}v" x1="0" y1="0" x2="0" y2="1">${st(0, '#fff', 0.2)}${st(0.4, '#fff', 0)}${st(0.72, '#000', 0)}${st(1, '#000', 0.24)}</linearGradient>
    <radialGradient id="${id}g" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity=".45"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>`;
// the four gradients that take the theme colours (resolved where they are defined)
const themeGradients = (id) => `<linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="0">${st(0, 'var(--p3)')}${st(0.12, 'var(--p2)')}${st(0.3, 'var(--p1)')}${st(0.5, 'var(--p2)')}${st(0.8, 'var(--p3)')}${st(0.93, 'var(--p2)')}${st(1, 'var(--p3)')}</linearGradient>
    <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="0">${st(0.16, 'var(--pg)', 0)}${st(0.26, 'var(--pg)', 0.72)}${st(0.34, 'var(--pg)', 0)}${st(0.86, 'var(--pg)', 0)}${st(0.94, 'var(--pg)', 0.3)}${st(1, 'var(--pg)', 0)}</linearGradient>
    <radialGradient id="${id}r" cx=".36" cy=".3" r=".78">${st(0, 'var(--pg)')}${st(0.16, 'var(--p1)')}${st(0.55, 'var(--p2)')}${st(0.92, 'var(--p3)')}</radialGradient>
    <radialGradient id="${id}w" cx=".8" cy=".82" r=".5">${st(0, 'var(--pg)', 0.28)}${st(1, 'var(--pg)', 0)}</radialGradient>`;
const defs = (id) => `<defs>${themeGradients(id)}${fixedGradients(id)}</defs>`;

// ---- the shared sprite (browser only) ----------------------------------------------------------------------------
const NS = 'http://www.w3.org/2000/svg';
let sprite = null, spriteDefs = null, spriteCss = null;
const symbols = new Set(), contexts = new Set();
const safeId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s);
const canShare = () => typeof document !== 'undefined' && typeof document.createElementNS === 'function' && !!(document.body || document.documentElement);
function spriteRoot() {
  if (sprite?.isConnected) return sprite;
  symbols.clear(); contexts.clear();
  sprite = document.createElementNS(NS, 'svg');
  sprite.id = 'piece-sprite';
  sprite.setAttribute('aria-hidden', 'true');
  sprite.setAttribute('focusable', 'false');
  sprite.setAttribute('width', '0'); sprite.setAttribute('height', '0');
  sprite.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  sprite.innerHTML = `<defs>${fixedGradients('pz-')}</defs>`;
  spriteDefs = sprite.firstChild;
  (document.body || document.documentElement).appendChild(sprite);
  spriteCss = document.getElementById('piece-sprite-css') || Object.assign(document.createElement('style'), { id: 'piece-sprite-css' });
  spriteCss.textContent = '';
  document.head.appendChild(spriteCss);
  context(null);
  for (const t of PIECE_THEMES) context(t.id);
  for (const s of SETS.values()) if (s.kind === 'css') context(s.id);
  return sprite;
}
// The gradients of one piece theme (null = outside any board: the default colours), for both colours.
function context(theme) {
  const key = theme == null ? '_' : theme;
  if (contexts.has(key) || (theme != null && !safeId(theme))) return;
  contexts.add(key);
  let html = '', css = '';
  for (const c of ['w', 'b']) {
    const id = `pz-${key}-${c}-`;
    const grads = `<g class="piece-svg ${c}">${themeGradients(id)}</g>`;
    html += theme == null ? grads : `<g class="pz-ctx" data-pieces="${theme}">${grads}</g>`;
    css += `${theme == null ? '' : `.board[data-pieces='${theme}'] `}.piece-svg.${c} { --pzb: url(#${id}b); --pzs: url(#${id}s); --pzr: url(#${id}r); --pzw: url(#${id}w); }\n`;
  }
  spriteDefs.insertAdjacentHTML('beforeend', html);
  spriteCss.textContent += css;
}
function standardSymbol(type) {
  const id = 'pz-' + type;
  if (!symbols.has(id)) { symbols.add(id); sprite.insertAdjacentHTML('beforeend', `<symbol id="${id}" viewBox="0 0 100 100">${PARTS[type](build(spritePaint))}</symbol>`); }
  return id;
}
function setSymbol(type, color, skin, set) {
  const id = `ps-${skin}-${color}${type}`;
  if (!symbols.has(id)) {
    symbols.add(id);
    const inner = setPieceSvg(type, color, set).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
    sprite.insertAdjacentHTML('beforeend', `<symbol id="${id}" viewBox="0 0 100 100">${inner}</symbol>`);
  }
  return id;
}
const useSvg = (cls, id) => `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><use href="#${id}"/></svg>`;

// Piece sets delivered by the optional admin server: `assets` sets are uploaded images, `css` sets just recolour the
// built-in vector pieces (done with CSS variables, see content.js). Built-in sets need no registration.
const SETS = new Map();
export function registerPieceSets(list) {
  SETS.clear(); for (const s of list) SETS.set(s.id, s);
  if (sprite?.isConnected) for (const s of SETS.values()) if (s.kind === 'css') context(s.id);
}
export function pieceSetDef(id) { return SETS.get(id) || null; }
const currentTheme = () => { try { return store.get('settings')?.pieceTheme; } catch { return null; } };

// `skin`: the seasonal / holiday chess set to draw (default: the one shown on the site right now; null = the player's
// own piece set). While a season or holiday is shown, its pieces replace the player's set; "Restore standard board"
// in Settings brings the player's own set back.
export function pieceSvg(type, color, theme = currentTheme(), skin = activeSkin()) {
  const themed = setFor(skin);
  if (themed) {
    if (canShare() && PARTS[type] && /^[wb]$/.test(color)) { spriteRoot(); return useSvg(`piece-svg set-piece ${color}`, setSymbol(type, color, skin, themed)); }
    return setPieceSvg(type, color, themed);
  }
  const set = SETS.get(theme);
  if (set && set.kind === 'assets') {
    const src = set.assets?.[color + type.toUpperCase()];
    if (src) return `<img class="piece-svg piece-img ${color}" src="${src}" alt="" draggable="false" decoding="async">`;
  }
  if (canShare() && PARTS[type] && /^[wb]$/.test(color)) {
    spriteRoot();
    context(theme ?? null);
    return useSvg(`piece-svg ${color}`, standardSymbol(type));
  }
  const id = 'pg' + (++uid) + '-';
  return `<svg class="piece-svg ${color}" viewBox="0 0 100 100" aria-hidden="true" focusable="false">${defs(id)}${PARTS[type](build(inlinePaint(id)))}</svg>`;
}

export const PIECE_NAMES = { p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King' };
export const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export const BOARD_THEMES = [
  { id: 'forest', name: 'Forest', light: '#e6e2cf', dark: '#5a8f6b' },
  { id: 'walnut', name: 'Walnut', light: '#ecd9b8', dark: '#a8764d' },
  { id: 'slate', name: 'Slate', light: '#d8dee6', dark: '#6b7f99' },
  { id: 'sand', name: 'Sand', light: '#f1e6cf', dark: '#c9a56b' },
  { id: 'midnight', name: 'Midnight', light: '#8d9bb0', dark: '#3f4b63' },
  { id: 'noir-marble', name: 'Noir Marble', light: '#ebe9e3', dark: '#26262a' },
  { id: 'lion-gold', name: "Lion's Gold", light: '#9a8d7a', dark: '#1f1a15' },
  { id: 'royal-velvet', name: 'Royal Velvet', light: '#d8c7ee', dark: '#4a1f7a' },
  { id: 'shadow-stone', name: 'Shadow Stone', light: '#8d8d93', dark: '#1b1b1f' },
  { id: 'neon', name: 'Neon', light: '#7a5cf0', dark: '#0c0a1a' },
  { id: 'cosmos', name: 'Cosmos', light: '#4f7fe0', dark: '#0a1030' },
  { id: 'gilded', name: 'Gilded', light: '#e8c468', dark: '#16120a' },
  { id: 'ivory-marble', name: 'Ivory Marble', light: '#f3f0e9', dark: '#c9c3b9' },
];

export const PIECE_THEMES = [
  { id: 'classic', name: 'Classic' },
  { id: 'emerald', name: 'Emerald' },
  { id: 'ink', name: 'Ink & Ivory' },
  { id: 'gold', name: 'Gold & Onyx' },
];

// A saved theme that an administrator has since disabled or removed falls back to the first available one.
export const resolveBoardTheme = (id) => (BOARD_THEMES.some((t) => t.id === id) ? id : BOARD_THEMES[0]?.id ?? id);
export const resolvePieceTheme = (id) => (PIECE_THEMES.some((t) => t.id === id) ? id : PIECE_THEMES[0]?.id ?? id);
