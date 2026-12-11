// Artwork for the seasonal & holiday site themes: one complete design per holiday and season. Almost everything is
// vector (inline SVG strings), so a design costs a few kilobytes and is only loaded while a theme is shown. A design
// listed in PHOTOS also has picture files (transparent WebP in img/themes/<design>/), fetched only while it is shown.
// Used by the player site (js/site-theme.js) and the admin previews (admin/js/views/site-themes.js); no DOM access here.
//
// A design has:
//   c        extra colours (a and b come from the theme's two admin-editable colours)
//   greet    greeting shown in the home page hero (English source text, translated by the i18n files)
//   glyph    small symbol in front of the greeting
//   motion   how its particles move: fall | sway | rise | drift | twinkle | tumble
//   particles(P)  small shapes (viewBox -12 -12 24 24)
//   pattern  { w, h, svg(P) }  faint background tile
//   garland  { w, h, svg(P), alt?(P) }  strip along the top of the page (alt = second layer that blinks)
//   badge(P) small ornament on the Mateo logo (viewBox 0 0 24 24)
//   scene(P, id)  the illustration (viewBox 0 0 400 300), always with chess pieces
//
// PHOTOS[design] (optional) replaces the illustration, top strip, particles and logo ornament with pictures:
//   left / right  [file, width, height]  the two bottom corners (drawn to the same scale)
//   strip         [file, width, height]  repeating top strip       flakes  falling particles       badge  logo ornament

const r2 = (v) => Math.round(v * 100) / 100;
const pts = (list) => list.map(([x, y]) => `${r2(x)} ${r2(y)}`).join(' ');

// ---- chess pieces (silhouettes of Mateo's own piece set, js/ui/pieces.js) --------------------------------------
const FOOT = '<path d="M22.5 90Q21 88.6 21.6 86.2Q22.4 83.6 26.5 83H73.5Q77.6 83.6 78.4 86.2Q79 88.6 77.5 90z"/><path d="M26.5 83.2Q26.5 80.4 30.5 79.8H69.5Q73.5 80.4 73.5 83.2z"/><path d="M31 80Q31 77.2 34.5 76.6H65.5Q69 77.2 69 80z"/>';
const PIECE = {
  p: '<path d="M44 47C45 58 43 68 36 79H64C57 68 55 58 56 47z"/><path d="M35.5 41Q50 46.4 64.5 41V45.4Q50 51 35.5 45.4z"/><circle cx="50" cy="28" r="11.5"/>',
  r: '<path d="M37 40C38 54 37 68 31 79H69C63 68 62 54 63 40z"/><path d="M32.5 35H67.5L66.5 41H33.5z"/><path d="M27.5 14h10v8h6v-8h13v8h6v-8h10v19.4q0 1.6-1.6 1.6H29.1q-1.6 0-1.6-1.6z"/>',
  b: '<path d="M43.5 62C44.5 69 42 74.5 34 79H66C58 74.5 55.5 69 56.5 62z"/><path d="M38.5 58.6Q50 62.4 61.5 58.6V62.4Q50 66.4 38.5 62.4z"/><path d="M35.5 52.4Q50 57.8 64.5 52.4V56.6Q50 62 35.5 56.6z"/><path d="M50 17C63 24 68.5 36 63.5 45C61.5 48.6 59.5 50 58.8 52.8Q50 55.6 41.2 52.8C40.5 50 38.5 48.6 36.5 45C31.5 36 37 24 50 17z"/><circle cx="50" cy="13" r="4.6"/>',
  q: '<path d="M42 55C43 66 40 73 32 79H68C60 73 57 66 58 55z"/><path d="M38 52.4Q50 56.2 62 52.4V56.2Q50 60 38 56.2z"/><path d="M33 44Q50 50.2 67 44V48.4Q50 54.8 33 48.4z"/><path d="M30.5 44L25 24.5L33 31.5L38.5 19.5L44.5 30L50 18L55.5 30L61.5 19.5L67 31.5L75 24.5L69.5 44Q50 49.2 30.5 44z"/><circle cx="25" cy="22.6" r="3.4"/><circle cx="38.5" cy="17" r="3.4"/><circle cx="61.5" cy="17" r="3.4"/><circle cx="75" cy="22.6" r="3.4"/><circle cx="50" cy="12.4" r="5.4"/>',
  k: '<path d="M41.5 55C42.5 66 39.5 73 31.5 79H68.5C60.5 73 57.5 66 58.5 55z"/><path d="M37.5 52.6Q50 56.4 62.5 52.6V56.4Q50 60.2 37.5 56.4z"/><path d="M33.5 45Q50 51 66.5 45V49.4Q50 55.6 33.5 49.4z"/><path d="M38 45.4C36 38.5 32.5 31.5 31 24.5Q50 29.5 69 24.5C67.5 31.5 64 38.5 62 45.4Q50 49.4 38 45.4z"/><path d="M29.5 21.4Q50 27 70.5 21.4V25.2Q50 31 29.5 25.2z"/><path d="M47.4 3.6h5.2q1.2 0 1.2 1.2V9H58.4q1.2 0 1.2 1.2v2.8q0 1.2-1.2 1.2H53.8V22.6H46.2V14.2H41.6q-1.2 0-1.2-1.2v-2.8q0-1.2 1.2-1.2H46.2V4.8q0-1.2 1.2-1.2z"/>',
  n: '<path d="M28.5 79C27 69 30 59.5 37.2 53.6C40 51.4 42 50.2 41.4 48.6C37.8 51.4 32.2 56.6 27.4 55.6C23 54.8 19.8 51.8 20.8 48C21.8 44.4 27.2 40.4 33.2 33.2C37.6 28 41.6 24.2 43.6 21L42.8 10.6L50.4 16.4L55 13.2L56.6 18.6L61.6 16L62.2 22L67.2 20.4L67 26.6L71.8 26L70.6 33L75.2 34L72.6 41L76.6 44L73.6 51L77 55L74.2 62.5L76.2 70L74.6 79z"/>',
};
const DETAIL = { b: '<path d="M47.2 29.4L57.2 40" stroke-width="2.6" stroke-linecap="round" fill="none"/>', n: '<ellipse cx="39" cy="34.4" rx="2.8" ry="2.3"/>' };

// A piece standing on (x, y) — y is the bottom of its foot — `h` pixels tall. o: { rot, flip, stroke, sw, detail, op }
export function piece(t, x, y, h, fill, o = {}) {
  const s = h / 88;
  let tf = `translate(${r2(x - 50 * s)} ${r2(y - 90 * s)}) scale(${r2(s)})`;
  if (o.flip) tf = `translate(${r2(x + 50 * s)} ${r2(y - 90 * s)}) scale(${r2(-s)} ${r2(s)})`;
  const rot = o.rot ? ` transform="rotate(${o.rot} ${r2(x)} ${r2(y - h / 2)})"` : '';
  const stroke = o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw ?? 1.6}" stroke-linejoin="round"` : '';
  const det = o.detail && DETAIL[t] ? `<g fill="${o.detail}" stroke="${o.detail}">${DETAIL[t]}</g>` : '';
  return `<g${rot}${o.op != null ? ` opacity="${o.op}"` : ''}><g transform="${tf}" fill="${fill}"${stroke}>${PIECE[t]}${FOOT}${det}</g></g>`;
}

// ---- drawing primitives ------------------------------------------------------------------------------------------
const starPts = (cx, cy, ro, ri, n, rot = -90) => {
  const out = [];
  for (let i = 0; i < n * 2; i++) { const r = i % 2 ? ri : ro, a = ((rot + (i * 180) / n) * Math.PI) / 180; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return out;
};
const star = (cx, cy, r, fill, n = 5, inner = 0.42, rot = -90, extra = '') => `<polygon points="${pts(starPts(cx, cy, r, r * inner, n, rot))}" fill="${fill}"${extra}/>`;
const sparkle = (cx, cy, r, fill, op = 1) => `<path d="M${r2(cx)} ${r2(cy - r)}Q${r2(cx)} ${r2(cy)} ${r2(cx + r)} ${r2(cy)}Q${r2(cx)} ${r2(cy)} ${r2(cx)} ${r2(cy + r)}Q${r2(cx)} ${r2(cy)} ${r2(cx - r)} ${r2(cy)}Q${r2(cx)} ${r2(cy)} ${r2(cx)} ${r2(cy - r)}z" fill="${fill}" opacity="${op}"/>`;
function snowflake(cx, cy, r, stroke, w = 1.4, op = 1) {
  let d = '';
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a);
    const tx = cx + r * c, ty = cy + r * s, bx = cx + r * 0.58 * c, by = cy + r * 0.58 * s;
    d += `M${r2(cx)} ${r2(cy)}L${r2(tx)} ${r2(ty)}`;
    for (const sg of [-1, 1]) { const b = a + (sg * Math.PI) / 4; d += `M${r2(bx)} ${r2(by)}L${r2(bx + r * 0.3 * Math.cos(b))} ${r2(by + r * 0.3 * Math.sin(b))}`; }
  }
  return `<path d="${d}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" fill="none" opacity="${op}"/>`;
}
const HEART = 'M12 21.6C5.4 16.4 1.5 12.6 1.5 8.1 1.5 5 3.9 2.6 7 2.6c2 0 3.8 1 5 2.7 1.2-1.7 3-2.7 5-2.7 3.1 0 5.5 2.4 5.5 5.5 0 4.5-3.9 8.3-10.5 13.5z';
const heart = (cx, cy, s, fill, op = 1, rot = 0) => `<path d="${HEART}" fill="${fill}" opacity="${op}" transform="translate(${r2(cx)} ${r2(cy)}) rotate(${rot}) scale(${r2(s)}) translate(-12 -12)"/>`;
const heartLine = (cx, cy, s, stroke, w = 1.4) => `<path d="${HEART}" fill="none" stroke="${stroke}" stroke-width="${r2(w / s)}" transform="translate(${r2(cx)} ${r2(cy)}) scale(${r2(s)}) translate(-12 -12)"/>`;
function tulip(x, base, h, cup, stem, s = 1, leaf = true) {
  const top = base - h;
  return `<path d="M${r2(x)} ${r2(base)}C${r2(x - 2)} ${r2(base - h * 0.4)} ${r2(x + 2)} ${r2(top + h * 0.3)} ${r2(x)} ${r2(top)}" stroke="${stem}" stroke-width="${r2(2.2 * s)}" fill="none" stroke-linecap="round"/>`
    + (leaf ? `<path d="M${r2(x)} ${r2(base - h * 0.25)}C${r2(x - 14 * s)} ${r2(base - h * 0.45)} ${r2(x - 16 * s)} ${r2(base - h * 0.7)} ${r2(x - 12 * s)} ${r2(base - h * 0.85)}C${r2(x - 8 * s)} ${r2(base - h * 0.6)} ${r2(x - 4 * s)} ${r2(base - h * 0.45)} ${r2(x)} ${r2(base - h * 0.35)}z" fill="${stem}"/>` : '')
    + `<g transform="translate(${r2(x)} ${r2(top)}) scale(${r2(s)})"><path d="M-8 0C-10-9-7-15-5-18L-1.5-12 0-19 1.5-12 5-18C7-15 10-9 8 0 5 4-5 4-8 0z" fill="${cup}"/><path d="M0-19 1.5-12 0-2-1.5-12z" fill="#000" opacity=".12"/></g>`;
}
const leaf = (cx, cy, s, rot, fill, vein) => `<g transform="translate(${r2(cx)} ${r2(cy)}) rotate(${rot}) scale(${r2(s)})"><path d="M0-10C7-6 7 6 0 10-7 6-7-6 0-10z" fill="${fill}"/>${vein ? `<path d="M0-8V8" stroke="${vein}" stroke-width=".9" fill="none"/>` : ''}</g>`;
const MAPLE_R = [[0, -12], [2.2, -7.4], [6.4, -9.6], [5.4, -4.4], [11.4, -5.6], [8.6, -1.2], [11.8, 1.2], [5.6, 2.6], [6.8, 6.4], [1.2, 5.2], [0.8, 12]];
const MAPLE = 'M' + pts([...MAPLE_R, ...MAPLE_R.slice(1).reverse().map(([x, y]) => [-x, y])]) + 'z';
const maple = (cx, cy, s, rot, fill, op = 1) => `<path d="${MAPLE}" fill="${fill}" opacity="${op}" transform="translate(${r2(cx)} ${r2(cy)}) rotate(${rot}) scale(${r2(s)})"/>`;
function crescent(cx, cy, r, fill, rot = 0, op = 1) {
  const a1 = (-50 * Math.PI) / 180, a2 = (50 * Math.PI) / 180;
  const p1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)], p2 = [cx + r * Math.cos(a2), cy + r * Math.sin(a2)];
  return `<path d="M${r2(p1[0])} ${r2(p1[1])}A${r} ${r} 0 1 0 ${r2(p2[0])} ${r2(p2[1])}A${r2(r * 0.82)} ${r2(r * 0.82)} 0 1 1 ${r2(p1[0])} ${r2(p1[1])}z" fill="${fill}" opacity="${op}" transform="rotate(${rot} ${r2(cx)} ${r2(cy)})"/>`;
}
function lantern(x, y, s, body, glow, line) {
  return (line ? `<path d="M${r2(x)} 0V${r2(y)}" stroke="${body}" stroke-width="1" opacity=".7"/>` : '')
    + `<g transform="translate(${r2(x)} ${r2(y)}) scale(${r2(s)})"><circle cx="0" cy="3" r="3" fill="none" stroke="${body}" stroke-width="1.4"/>`
    + `<path d="M-7 6H7L4 11H-4z" fill="${body}"/><path d="M-10 11H10Q15 26 10 42H-10Q-15 26-10 11z" fill="${body}"/>`
    + `<path d="M-6.5 14H6.5Q10 26 6.5 39H-6.5Q-10 26-6.5 14z" fill="${glow}"/><path d="M0 14V39M-6.5 26.5H6.5" stroke="${body}" stroke-width="1.2" opacity=".8"/>`
    + `<path d="M-7 42H7L4 47H-4z" fill="${body}"/><path d="M0 47V55" stroke="${body}" stroke-width="1.6"/><circle cx="0" cy="56" r="1.8" fill="${body}"/></g>`;
}
const balloon = (cx, cy, r, fill, len = 60, sx = 0) => `<path d="M${r2(cx)} ${r2(cy + r * 1.2)}c-4 ${r2(len * 0.3)} 4 ${r2(len * 0.5)} ${r2(sx)} ${r2(len)}" stroke="#e9e4d6" stroke-width="1" fill="none" opacity=".7"/><ellipse cx="${r2(cx)}" cy="${r2(cy)}" rx="${r}" ry="${r2(r * 1.2)}" fill="${fill}"/><ellipse cx="${r2(cx - r * 0.35)}" cy="${r2(cy - r * 0.45)}" rx="${r2(r * 0.22)}" ry="${r2(r * 0.34)}" fill="#fff" opacity=".45"/><path d="M${r2(cx - 3)} ${r2(cy + r * 1.28)}h6l-3-4z" fill="${fill}"/>`;
const book = (x, y, w, h, cover, page = '#f3ead2') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2.5" fill="${cover}"/><rect x="${x + 4}" y="${y + 2}" width="${w - 6}" height="${h - 5}" rx="1.5" fill="${page}"/><path d="M${x + 6} ${y + 5}H${x + w - 4}M${x + 6} ${y + 8.5}H${x + w - 4}" stroke="#000" stroke-width=".6" opacity=".12"/><rect x="${x}" y="${y + h - 3}" width="${w}" height="3" rx="1.5" fill="${cover}"/>`;
const flower = (cx, cy, r, petal, center, n = 5, op = 1) => {
  let s = `<g opacity="${op}">`;
  for (let i = 0; i < n; i++) s += `<ellipse cx="${r2(cx)}" cy="${r2(cy - r * 0.55)}" rx="${r2(r * 0.36)}" ry="${r2(r * 0.55)}" fill="${petal}" transform="rotate(${r2((360 / n) * i)} ${r2(cx)} ${r2(cy)})"/>`;
  return s + `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(r * 0.26)}" fill="${center}"/></g>`;
};
const mimosa = (cx, cy, r, col) => [[0, 0], [1.6, -1.2], [-1.7, -1], [0.2, -2.4], [2.2, 1.2], [-2, 1.4], [0.4, 2.3]].map(([dx, dy]) => `<circle cx="${r2(cx + dx * r)}" cy="${r2(cy + dy * r)}" r="${r2(r * 0.95)}" fill="${col}"/>`).join('');
const rosette = (cx, cy, r, stroke, w = 1.5, fill = 'none') => `<polygon points="${pts(starPts(cx, cy, r, r * 0.77, 8, -90))}" fill="${fill}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round"/><polygon points="${pts(starPts(cx, cy, r * 0.62, r * 0.48, 8, -67.5))}" fill="none" stroke="${stroke}" stroke-width="${r2(w * 0.8)}"/><circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(r * 0.26)}" fill="none" stroke="${stroke}" stroke-width="${r2(w * 0.8)}"/>`;
function pumpkin(cx, cy, r, fill, face) {
  return `<rect x="${r2(cx - 2)}" y="${r2(cy - r * 1.05)}" width="4" height="${r2(r * 0.4)}" rx="1.5" fill="#4b6b2a"/>`
    + `<ellipse cx="${r2(cx - r * 0.45)}" cy="${r2(cy)}" rx="${r2(r * 0.62)}" ry="${r2(r * 0.8)}" fill="${fill}"/><ellipse cx="${r2(cx + r * 0.45)}" cy="${r2(cy)}" rx="${r2(r * 0.62)}" ry="${r2(r * 0.8)}" fill="${fill}"/>`
    + `<ellipse cx="${r2(cx)}" cy="${r2(cy)}" rx="${r2(r * 0.55)}" ry="${r2(r * 0.84)}" fill="${fill}"/><ellipse cx="${r2(cx)}" cy="${r2(cy)}" rx="${r2(r * 0.55)}" ry="${r2(r * 0.84)}" fill="#000" opacity=".1"/>`
    + (face ? `<path d="M${r2(cx - r * 0.5)} ${r2(cy - r * 0.15)}l${r2(r * 0.18)}-${r2(r * 0.3)} ${r2(r * 0.18)} ${r2(r * 0.3)}zM${r2(cx + r * 0.14)} ${r2(cy - r * 0.15)}l${r2(r * 0.18)}-${r2(r * 0.3)} ${r2(r * 0.18)} ${r2(r * 0.3)}zM${r2(cx - r * 0.5)} ${r2(cy + r * 0.2)}q${r2(r * 0.5)} ${r2(r * 0.45)} ${r2(r)} 0l-${r2(r * 0.16)} ${r2(r * 0.08)}-${r2(r * 0.17)}-${r2(r * 0.1)}-${r2(r * 0.17)} ${r2(r * 0.12)}-${r2(r * 0.17)}-${r2(r * 0.12)}-${r2(r * 0.17)} ${r2(r * 0.1)}z" fill="${face}"/>` : '');
}
const BAT = 'M0-2C2-6 6-7 10-5 8-3 9-1 12 0 9 0 7 2 6 4 4 2 2 2 0 4-2 2-4 2-6 4-7 2-9 0-12 0-9-1-8-3-10-5-6-7-2-6 0-2zM-1.6-3.4-2.4-6-.6-4.2zM1.6-3.4 2.4-6 .6-4.2z';
const bat = (cx, cy, s, fill, rot = 0) => `<path d="${BAT}" fill="${fill}" transform="translate(${r2(cx)} ${r2(cy)}) rotate(${rot}) scale(${r2(s)})"/>`;
const firework = (cx, cy, r, col, n = 14, op = 0.9) => {
  let d = '', dots = '';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    d += `M${r2(cx + c * r * 0.3)} ${r2(cy + s * r * 0.3)}L${r2(cx + c * r * 0.88)} ${r2(cy + s * r * 0.88)}`;
    dots += `<circle cx="${r2(cx + c * r)}" cy="${r2(cy + s * r)}" r="1.6" fill="${col}"/>`;
  }
  return `<g opacity="${op}"><path d="${d}" stroke="${col}" stroke-width="1.3" stroke-linecap="round"/>${dots}</g>`;
};
const ornament = (cx, cy, r, fill, cap = '#e6c86e', len = 0) => (len ? `<path d="M${r2(cx)} ${r2(cy - r - len)}V${r2(cy - r)}" stroke="${cap}" stroke-width="1" opacity=".8"/>` : '')
  + `<rect x="${r2(cx - r * 0.28)}" y="${r2(cy - r - 3)}" width="${r2(r * 0.56)}" height="4" rx="1" fill="${cap}"/><circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r}" fill="${fill}"/><path d="M${r2(cx - r)} ${r2(cy)}Q${r2(cx)} ${r2(cy + r * 0.35)} ${r2(cx + r)} ${r2(cy)}" stroke="${cap}" stroke-width="1.3" fill="none" opacity=".8"/><circle cx="${r2(cx - r * 0.35)}" cy="${r2(cy - r * 0.38)}" r="${r2(r * 0.22)}" fill="#fff" opacity=".45"/>`;
const gift = (x, y, w, h, box, ribbon) => `<rect x="${x}" y="${y + 8}" width="${w}" height="${h - 8}" rx="2" fill="${box}"/><rect x="${x - 3}" y="${y}" width="${w + 6}" height="10" rx="2" fill="${box}"/><rect x="${x - 3}" y="${y}" width="${w + 6}" height="10" rx="2" fill="#000" opacity=".12"/><rect x="${r2(x + w / 2 - 3)}" y="${y}" width="6" height="${h}" fill="${ribbon}"/><path d="M${r2(x + w / 2)} ${y}c-10-12-20-4-12 0zM${r2(x + w / 2)} ${y}c10-12 20-4 12 0z" fill="none" stroke="${ribbon}" stroke-width="3"/>`;
const holly = (cx, cy, s, lf, berry) => `<g transform="translate(${r2(cx)} ${r2(cy)}) scale(${r2(s)})"><path d="M0 0C-3-4-8-5-11-3L-9-1-12 1-9 2-10 5C-6 5-3 3 0 0z" fill="${lf}"/><path d="M0 0C3-4 8-5 11-3L9-1 12 1 9 2 10 5C6 5 3 3 0 0z" fill="${lf}"/><circle cx="-1.6" cy="-2" r="2" fill="${berry}"/><circle cx="1.8" cy="-1.6" r="2" fill="${berry}"/><circle cx="0" cy="1" r="2" fill="${berry}"/></g>`;
function fir(x, base, h, fill, lights) {
  const w = h * 0.62;
  let s = `<rect x="${r2(x - h * 0.05)}" y="${r2(base - h * 0.1)}" width="${r2(h * 0.1)}" height="${r2(h * 0.1)}" fill="#5a3a22"/>`;
  [[0, 1], [0.28, 0.8], [0.52, 0.58]].forEach(([t, k]) => {
    const top = base - h * 0.1 - h * (0.42 + t * 0.8), bw = w * k;
    s += `<path d="M${r2(x)} ${r2(top)}L${r2(x + bw / 2)} ${r2(base - h * 0.1 - h * t * 0.9)}Q${r2(x)} ${r2(base - h * 0.04 - h * t * 0.9)} ${r2(x - bw / 2)} ${r2(base - h * 0.1 - h * t * 0.9)}z" fill="${fill}"/>`;
  });
  if (lights) lights.forEach(([lx, ly, c]) => { s += `<circle cx="${r2(x + lx * w)}" cy="${r2(base - ly * h)}" r="2.6" fill="${c}"/><circle cx="${r2(x + lx * w)}" cy="${r2(base - ly * h)}" r="6" fill="${c}" opacity=".18"/>`; });
  return s;
}
const apple = (cx, cy, r, fill) => `<path d="M${r2(cx)} ${r2(cy - r * 0.7)}C${r2(cx - r * 0.4)} ${r2(cy - r * 1.05)} ${r2(cx - r * 1.1)} ${r2(cy - r * 0.9)} ${r2(cx - r * 1.05)} ${r2(cy - r * 0.1)}C${r2(cx - r)} ${r2(cy + r * 0.7)} ${r2(cx - r * 0.4)} ${r2(cy + r)} ${r2(cx)} ${r2(cy + r * 0.8)}C${r2(cx + r * 0.4)} ${r2(cy + r)} ${r2(cx + r)} ${r2(cy + r * 0.7)} ${r2(cx + r * 1.05)} ${r2(cy - r * 0.1)}C${r2(cx + r * 1.1)} ${r2(cy - r * 0.9)} ${r2(cx + r * 0.4)} ${r2(cy - r * 1.05)} ${r2(cx)} ${r2(cy - r * 0.7)}z" fill="${fill}"/><path d="M${r2(cx)} ${r2(cy - r * 0.7)}q1-${r2(r * 0.4)} 3-${r2(r * 0.55)}" stroke="#5a3a22" stroke-width="1.6" fill="none"/><path d="M${r2(cx + 1)} ${r2(cy - r * 0.9)}c4-6 10-5 12-2-4 3-9 4-12 2z" fill="#4c9a45"/><ellipse cx="${r2(cx - r * 0.45)}" cy="${r2(cy - r * 0.2)}" rx="${r2(r * 0.16)}" ry="${r2(r * 0.3)}" fill="#fff" opacity=".35"/>`;
const trophy = (cx, y, s, fill, dark) => `<g transform="translate(${r2(cx)} ${r2(y)}) scale(${r2(s)})"><path d="M-18-40H18V-30C18-14 10-6 4-4V4H10V10H-10V4H-4V-4C-10-6-18-14-18-30z" fill="${fill}"/><path d="M-18-34C-28-34-29-20-16-16M18-34C28-34 29-20 16-16" stroke="${fill}" stroke-width="3" fill="none"/><rect x="-14" y="10" width="28" height="6" rx="1.5" fill="${dark}"/><rect x="-17" y="15" width="34" height="5" rx="1.5" fill="${fill}"/><path d="M-12-36C-12-22-6-12 0-10" stroke="#fff" stroke-width="2" fill="none" opacity=".35"/>${star(0, -25, 6, dark)}</g>`;
function laurel(cx, cy, r, col, from = 110, to = 250, n = 8) {
  let s = '';
  for (const side of [-1, 1]) {
    s += `<path d="M${r2(cx + side * r * Math.cos((from * Math.PI) / 180))} ${r2(cy + r * Math.sin((from * Math.PI) / 180))}A${r} ${r} 0 0 ${side < 0 ? 1 : 0} ${r2(cx + side * r * Math.cos((to * Math.PI) / 180))} ${r2(cy + r * Math.sin((to * Math.PI) / 180))}" stroke="${col}" stroke-width="1.6" fill="none"/>`;
    for (let i = 0; i < n; i++) {
      const a = ((from + ((to - from) * (i + 0.5)) / n) * Math.PI) / 180, x = cx + side * r * Math.cos(a), y = cy + r * Math.sin(a);
      const deg = (Math.atan2(Math.sin(a), side * Math.cos(a)) * 180) / Math.PI + 90 + side * 35;
      s += `<ellipse cx="${r2(x)}" cy="${r2(y)}" rx="2.8" ry="7" fill="${col}" transform="rotate(${r2(deg)} ${r2(x)} ${r2(y)})"/>`;
    }
  }
  return s;
}
const wheat = (x, base, h, col, lean = 0) => {
  let s = `<path d="M${r2(x)} ${r2(base)}Q${r2(x + lean * 0.4)} ${r2(base - h * 0.6)} ${r2(x + lean)} ${r2(base - h)}" stroke="${col}" stroke-width="1.6" fill="none"/>`;
  for (let i = 0; i < 6; i++) {
    const t = 0.62 + i * 0.065, px = x + lean * t, py = base - h * t;
    s += `<ellipse cx="${r2(px - 3)}" cy="${r2(py)}" rx="2.2" ry="5" fill="${col}" transform="rotate(-28 ${r2(px - 3)} ${r2(py)})"/><ellipse cx="${r2(px + 3)}" cy="${r2(py)}" rx="2.2" ry="5" fill="${col}" transform="rotate(28 ${r2(px + 3)} ${r2(py)})"/>`;
  }
  return s;
};
const sun = (cx, cy, r, fill, rays = 12, op = 1) => {
  let s = `<g opacity="${op}">`;
  for (let i = 0; i < rays; i++) { const a = (i / rays) * 360; s += `<path d="M${r2(cx - 3)} ${r2(cy - r * 1.25)}L${r2(cx)} ${r2(cy - r * 1.62)}L${r2(cx + 3)} ${r2(cy - r * 1.25)}z" fill="${fill}" transform="rotate(${a} ${r2(cx)} ${r2(cy)})"/>`; }
  return s + `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r}" fill="${fill}"/></g>`;
};
const board = (x, y, cell, cols, rows, light, dark, op = 1) => {
  let s = `<g opacity="${op}">`;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) s += `<rect x="${r2(x + i * cell)}" y="${r2(y + j * cell)}" width="${cell}" height="${cell}" fill="${(i + j) % 2 ? dark : light}"/>`;
  return s + '</g>';
};
const glow = (id, col, op = 0.5) => `<radialGradient id="${id}"><stop offset="0" stop-color="${col}" stop-opacity="${op}"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></radialGradient>`;
const vgrad = (id, top, bottom) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`;
const hgrad = (id, left, mid, right) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${left}"/><stop offset=".45" stop-color="${mid}"/><stop offset="1" stop-color="${right}"/></linearGradient>`;
const swag = (w, y0, sag, stroke, sw = 1.2, op = 0.8) => `<path d="M0 ${y0}Q${w / 2} ${y0 + sag} ${w} ${y0}" stroke="${stroke}" stroke-width="${sw}" fill="none" opacity="${op}"/>`;
const swagY = (w, y0, sag, x) => { const t = x / w; return y0 + 2 * sag * t * (1 - t); };
const text = (x, y, s, size, fill, o = '') => `<text x="${x}" y="${y}" font-family="Cormorant Garamond, Georgia, serif" font-size="${size}" font-weight="600" fill="${fill}" text-anchor="middle"${o}>${s}</text>`;

// ---- the designs -------------------------------------------------------------------------------------------------
export const DESIGNS = {
  'new-year': {
    c: { c: '#f3e2a6', d: '#0f3b2a', e: '#fff7dc' },
    greet: 'Happy New Year!', glyph: '✦', motion: 'fall', count: 22,
    particles: (P) => [sparkle(0, 0, 10, P.a), sparkle(0, 0, 8, P.c), '<circle r="3.4" fill="#fff" opacity=".85"/>', sparkle(0, 0, 9, P.b)],
    pattern: { w: 96, h: 96, svg: (P) => sparkle(20, 22, 5, P.a, 0.5) + sparkle(70, 66, 3.5, P.c, 0.45) + `<circle cx="64" cy="18" r="1.4" fill="${P.a}" opacity=".5"/><circle cx="24" cy="76" r="1.2" fill="${P.b}" opacity=".6"/>` },
    garland: { w: 144, h: 46, svg: (P) => swag(144, 2, 14, P.a, 1.6) + [12, 36, 60, 84, 108, 132].map((x) => `<circle cx="${x}" cy="${r2(swagY(144, 2, 14, x))}" r="2.6" fill="${P.c}"/>`).join('') + ornament(72, 32, 7, P.b, P.a, 12) + sparkle(26, 30, 5, P.a) + sparkle(118, 30, 5, P.a),
      alt: (P) => [24, 48, 96, 120].map((x) => `<circle cx="${x}" cy="${r2(swagY(144, 2, 14, x))}" r="3.4" fill="${P.e}" opacity=".9"/>`).join('') },
    badge: (P) => sparkle(17, 7, 7, P.a) + sparkle(7, 4, 3, P.c) + `<circle cx="21" cy="15" r="1.4" fill="${P.b}"/>`,
    scene: (P, id) => `<defs>${vgrad(id + 'g', P.c, P.a)}${vgrad(id + 'e', '#3fcf98', P.d)}${glow(id + 'h', P.a, 0.35)}</defs>`
      + `<ellipse cx="270" cy="200" rx="170" ry="110" fill="url(#${id}h)"/>`
      + firework(300, 70, 50, P.a) + firework(196, 48, 30, P.b) + firework(366, 150, 26, P.c, 12)
      + ornament(70, 92, 14, P.b, P.a, 92) + ornament(118, 58, 10, P.a, P.c, 58) + ornament(160, 108, 12, '#c8393f', P.a, 108)
      + board(150, 262, 25, 10, 1, P.a, P.d, 0.5) + `<rect x="150" y="262" width="250" height="25" fill="url(#${id}h)" opacity=".5"/>`
      + piece('k', 255, 268, 160, `url(#${id}g)`, { stroke: P.d, sw: 1.2 }) + piece('q', 330, 268, 135, `url(#${id}e)`, { stroke: P.d, sw: 1.2 })
      + sparkle(220, 130, 7, P.c) + sparkle(380, 96, 5, P.c) + sparkle(130, 180, 5, P.a),
  },
  christmas: {
    c: { c: '#2e7d4f', d: '#f4f1e6', e: '#ffe9a8' },
    greet: 'Merry Christmas!', glyph: '❄', motion: 'fall', count: 26,
    particles: (P) => [snowflake(0, 0, 10, P.d, 1.6), snowflake(0, 0, 8, P.d, 1.4), '<circle r="3" fill="#fff" opacity=".9"/>', '<circle r="2.2" fill="#fff" opacity=".7"/>'],
    pattern: { w: 110, h: 110, svg: (P) => snowflake(28, 30, 8, P.d, 1, 0.45) + snowflake(82, 84, 6, P.d, 1, 0.35) + `<circle cx="80" cy="26" r="1.4" fill="${P.d}" opacity=".4"/>` },
    garland: { w: 120, h: 38, svg: (P) => swag(120, 3, 14, '#1d3b2a', 1.6, 0.95) + [15, 45, 75, 105].map((x, i) => { const y = swagY(120, 3, 14, x) + 2; const c = [P.a, P.b, '#3fae5a', '#5aa9e6'][i]; return `<rect x="${x - 2}" y="${r2(y - 2)}" width="4" height="4" fill="#1d3b2a"/><ellipse cx="${x}" cy="${r2(y + 6)}" rx="3.6" ry="5.4" fill="${c}"/>`; }).join(''),
      alt: (P) => [15, 45, 75, 105].map((x, i) => { const y = swagY(120, 3, 14, x) + 8; const c = [P.a, P.b, '#3fae5a', '#5aa9e6'][i]; return `<circle cx="${x}" cy="${r2(y)}" r="9" fill="${c}" opacity=".35"/>`; }).join('') },
    badge: (P) => holly(13, 9, 0.85, P.c, P.a),
    scene: (P, id) => `<defs>${vgrad(id + 't', '#3c9a62', P.c)}${glow(id + 'h', P.e, 0.4)}${vgrad(id + 'w', '#ffffff', P.d)}</defs>`
      + `<ellipse cx="280" cy="150" rx="140" ry="150" fill="url(#${id}h)"/><ellipse cx="250" cy="292" rx="190" ry="18" fill="#fff" opacity=".22"/>`
      + fir(285, 288, 250, `url(#${id}t)`, [[-0.22, 0.32, P.b], [0.18, 0.36, P.a], [-0.08, 0.5, '#5aa9e6'], [0.12, 0.58, P.b], [-0.12, 0.7, P.a], [0.05, 0.78, P.b], [0.2, 0.2, '#5aa9e6'], [-0.28, 0.18, P.a]])
      + star(285, 62, 15, P.b) + `<circle cx="285" cy="62" r="24" fill="${P.b}" opacity=".18"/>`
      + piece('p', 248, 160, 26, P.a, { op: 0.95 }) + piece('p', 318, 200, 24, P.b) + piece('p', 270, 238, 22, P.d)
      + gift(186, 244, 42, 42, P.a, P.b) + gift(338, 252, 40, 34, P.b, P.a)
      + piece('p', 120, 288, 96, `url(#${id}w)`, { stroke: '#c9c3b2', sw: 1 })
      + `<path d="M104 198L122 160 140 198z" fill="${P.a}"/><rect x="100" y="194" width="44" height="7" rx="3.5" fill="#fff"/><circle cx="122" cy="158" r="5" fill="#fff"/>`
      + snowflake(60, 70, 12, P.d, 1.4, 0.6) + snowflake(170, 40, 9, P.d, 1.2, 0.5),
  },
  'valentines-day': {
    c: { c: '#6d1a2b', d: '#ffd6de', e: '#e8c76a' },
    greet: "Happy Valentine's Day!", glyph: '♥', motion: 'rise', count: 18,
    particles: (P) => [heart(0, 0, 0.9, P.a), heart(0, 0, 0.75, P.b), heart(0, 0, 0.6, P.d), heartLine(0, 0, 0.8, P.b, 1.6)],
    pattern: { w: 84, h: 84, svg: (P) => heartLine(22, 22, 0.55, P.b, 1) + heartLine(64, 64, 0.42, P.a, 1) },
    garland: { w: 110, h: 40, svg: (P) => swag(110, 2, 10, P.e, 1, 0.7) + [[18, 14, P.a], [55, 22, P.b], [92, 14, P.a]].map(([x, len, c]) => { const y = swagY(110, 2, 10, x); return `<path d="M${x} ${r2(y)}V${r2(y + len)}" stroke="${P.e}" stroke-width=".8" opacity=".7"/>` + heart(x, y + len + 6, 0.5, c); }).join('') },
    badge: (P) => heart(12, 12, 0.86, P.a) + `<ellipse cx="8" cy="8.5" rx="1.6" ry="2.2" fill="#fff" opacity=".45"/>`,
    scene: (P, id) => `<defs>${vgrad(id + 'k', '#9b2c45', P.c)}${vgrad(id + 'q', P.d, P.a)}${glow(id + 'h', P.a, 0.45)}</defs>`
      + `<ellipse cx="255" cy="150" rx="150" ry="130" fill="url(#${id}h)"/>` + heart(255, 128, 6.4, P.b, 0.16)
      + piece('k', 200, 285, 168, `url(#${id}k)`, { stroke: P.e, sw: 1 }) + piece('q', 305, 285, 150, `url(#${id}q)`, { stroke: P.e, sw: 1 })
      + `<path d="M232 120C246 96 266 96 278 116" stroke="${P.e}" stroke-width="1.4" fill="none" stroke-dasharray="3 4" opacity=".8"/>`
      + heart(255, 84, 1.3, P.a) + heart(228, 52, 0.8, P.b, 0.9) + heart(290, 40, 0.6, P.d, 0.9) + heart(150, 90, 0.7, P.b, 0.6) + heart(370, 110, 0.9, P.a, 0.7)
      + `<path d="M130 292Q170 270 210 292M290 292Q340 268 390 292" stroke="${P.c}" stroke-width="10" fill="none" opacity=".35"/>`,
  },
  'womens-day': {
    c: { c: '#b9a7e6', d: '#5fae6e', e: '#fff1f6' },
    greet: "Happy International Women's Day!", glyph: '✿', motion: 'sway', count: 20,
    particles: (P) => [`<ellipse rx="5" ry="8" fill="${P.a}" transform="rotate(30)"/>`, `<ellipse rx="4" ry="7" fill="${P.c}" transform="rotate(-20)"/>`, mimosa(0, 0, 2.4, P.b), `<ellipse rx="4.4" ry="7" fill="${P.e}" transform="rotate(10)"/>`],
    pattern: { w: 96, h: 96, svg: (P) => flower(26, 26, 9, 'none', P.a, 5, 0.5).replace(/fill="none"/g, `fill="none" stroke="${P.a}" stroke-width=".9"`) + mimosa(72, 70, 1.6, P.b).replace(/<circle/g, '<circle opacity=".35"') },
    garland: { w: 120, h: 36, svg: (P) => `<path d="M0 6C30 18 40 0 60 6S90 18 120 6" stroke="${P.d}" stroke-width="1.6" fill="none"/>` + leaf(20, 10, 0.6, 60, P.d) + leaf(80, 12, 0.6, -60, P.d) + flower(40, 10, 8, P.a, P.b) + mimosa(64, 9, 2, P.b) + flower(100, 12, 7, P.c, P.b) + mimosa(10, 8, 1.6, P.b) },
    badge: (P) => mimosa(12, 8, 2.1, P.b) + `<path d="M12 13V23" stroke="${P.d}" stroke-width="1.6"/>` + leaf(8, 19, 0.45, -50, P.d) + leaf(16, 18, 0.45, 50, P.d),
    scene: (P, id) => `<defs>${vgrad(id + 'q', P.e, P.a)}${glow(id + 'h', P.a, 0.4)}</defs>`
      + `<ellipse cx="270" cy="160" rx="150" ry="130" fill="url(#${id}h)"/>` + text(300, 250, '8', 290, P.b, ' opacity=".14" font-style="italic"')
      + piece('q', 305, 288, 175, `url(#${id}q)`, { stroke: '#8e4b67', sw: 1 })
      + tulip(178, 288, 120, P.a, P.d, 1.5) + tulip(205, 288, 140, P.c, P.d, 1.4) + tulip(228, 288, 112, '#e86a92', P.d, 1.4, false)
      + mimosa(160, 160, 4, P.b) + mimosa(190, 140, 3.6, P.b) + mimosa(246, 166, 3.6, P.b) + mimosa(150, 196, 3.2, P.b)
      + `<path d="M186 246C196 236 214 236 222 246L206 262z" fill="${P.b}"/><path d="M206 252c-12-10-22-2-14 2zM206 252c12-10 22-2 14 2z" fill="none" stroke="${P.b}" stroke-width="3"/>`
      + flower(110, 272, 10, P.e, P.b) + flower(380, 270, 9, P.c, P.b) + flower(360, 120, 7, P.a, P.b, 5, 0.7),
  },
  navruz: {
    c: { c: '#f4c95d', d: '#2f7d3f', e: '#1f5a8a' },
    greet: 'Happy Navruz!', glyph: '❀', motion: 'sway', count: 20,
    particles: (P) => [`<path d="M0-8C6-4 6 4 0 8-6 4-6-4 0-8z" fill="${P.b}"/>`, leaf(0, 0, 0.8, 30, P.a), `<path d="M0-8C6-4 6 4 0 8-6 4-6-4 0-8z" fill="${P.c}"/>`, leaf(0, 0, 0.7, -40, P.d)],
    pattern: { w: 100, h: 100, svg: (P) => rosette(50, 50, 18, P.c, 1, 'none') + `<path d="M0 50H32M68 50H100M50 0V32M50 68V100" stroke="${P.c}" stroke-width=".9"/>` + `<rect x="-6" y="-6" width="12" height="12" transform="rotate(45)" fill="none" stroke="${P.a}" stroke-width=".9"/><rect x="94" y="94" width="12" height="12" fill="none" stroke="${P.a}" stroke-width=".9" transform="rotate(45 100 100)"/>`.replace(/<svg/g, '') },
    garland: { w: 120, h: 34, svg: (P) => `<rect width="120" height="9" fill="${P.e}"/>` + [0, 1, 2, 3].map((i) => `<path d="M${i * 30} 4.5L${i * 30 + 15} 0 ${i * 30 + 30} 4.5 ${i * 30 + 15} 9z" fill="${i % 2 ? P.b : P.c}"/><circle cx="${i * 30 + 15}" cy="4.5" r="1.6" fill="${P.e}"/>`).join('') + `<path d="M0 9.5H120" stroke="${P.c}" stroke-width="1"/>` + tulip(30, 34, 14, P.b, P.a, 0.65, false) + tulip(90, 30, 10, P.c, P.a, 0.6, false) },
    badge: (P) => tulip(12, 23, 12, P.b, P.a, 0.72),
    scene: (P, id) => `<defs>${glow(id + 's', P.c, 0.55)}${vgrad(id + 'h', '#4fbf6a', P.d)}${vgrad(id + 'k', '#7ad18a', P.d)}</defs>`
      + `<circle cx="300" cy="96" r="110" fill="url(#${id}s)"/>` + rosette(300, 96, 52, P.c, 2.2) + rosette(300, 96, 30, P.b, 1.4) + sun(300, 96, 12, P.c, 16)
      + `<path d="M100 300C170 230 260 236 400 262V300z" fill="url(#${id}h)" opacity=".85"/><path d="M180 300C260 252 330 258 400 280V300z" fill="${P.d}"/>`
      + piece('n', 236, 262, 118, `url(#${id}k)`, { stroke: '#1f5a2c', sw: 1, detail: P.d }) + piece('p', 292, 270, 76, P.c, { stroke: '#a6842a', sw: 1 })
      + [[140, 296, 60, P.b], [168, 300, 74, P.c], [330, 300, 62, P.b], [356, 300, 80, P.b], [384, 300, 58, P.c], [200, 300, 50, P.b]].map(([x, b, h, c]) => tulip(x, b, h, c, P.a, 1.05)).join('')
      + `<path d="M40 60Q70 40 100 60" stroke="${P.c}" stroke-width="1.4" fill="none" opacity=".6"/>`,
  },
  'april-fools': {
    c: { c: '#2dd4bf', d: '#f4f1e6', e: '#ffd23f' },
    greet: "Happy April Fools' Day!", glyph: '?!', motion: 'tumble', count: 16,
    particles: (P) => [piece('n', 0, 11, 22, P.a), piece('p', 0, 11, 20, P.c), text(0, 7, '?', 22, P.b), text(0, 7, '!', 22, P.e)],
    pattern: { w: 90, h: 90, svg: (P) => `<g transform="rotate(14 45 45)" opacity=".5"><rect x="10" y="10" width="14" height="14" fill="none" stroke="${P.a}" stroke-width="1"/><rect x="56" y="56" width="14" height="14" fill="none" stroke="${P.b}" stroke-width="1"/></g>` + text(70, 30, '?', 16, P.c, ' opacity=".45"') },
    garland: { w: 100, h: 42, svg: (P) => swag(100, 3, 8, P.d, 1, 0.7) + [[10, P.a, -12], [35, P.b, 8], [60, P.c, -6], [85, P.e, 14]].map(([x, c, r]) => { const y = swagY(100, 3, 8, x); return `<path d="M${x - 9} ${r2(y)}H${x + 9}L${x} ${r2(y + 22)}z" fill="${c}" transform="rotate(${r} ${x} ${r2(y)})"/>`; }).join('') + text(35, 22, '?', 11, P.d, ' transform="rotate(8 35 18)"') },
    badge: (P) => `<path d="M3 18L7 5 12 14 17 5 21 18z" fill="${P.a}"/><path d="M12 14L17 5 21 18H12z" fill="${P.b}"/><circle cx="7" cy="4.5" r="2" fill="${P.e}"/><circle cx="17" cy="4.5" r="2" fill="${P.e}"/><rect x="3" y="17" width="18" height="4" rx="1.5" fill="${P.c}"/>`,
    scene: (P, id) => `<defs>${vgrad(id + 'n', '#ffb27a', P.a)}${vgrad(id + 'k', '#b9a8ff', P.b)}${glow(id + 'h', P.c, 0.3)}</defs>`
      + `<ellipse cx="270" cy="170" rx="150" ry="120" fill="url(#${id}h)"/>`
      + `<g transform="rotate(-9 270 270)">${board(150, 250, 24, 10, 2, P.d, P.c, 0.35)}</g>`
      + piece('k', 200, 160, 130, `url(#${id}k)`, { rot: 168, stroke: '#4a3aa8', sw: 1 })
      + piece('n', 318, 262, 140, `url(#${id}n)`, { rot: -14, stroke: '#a24d12', sw: 1, detail: '#7a3a0e' })
      + `<g transform="rotate(-14 318 192)"><path d="M290 148L300 112 318 136 336 112 346 148z" fill="${P.b}"/><path d="M318 136L336 112 346 148H318z" fill="${P.c}"/><circle cx="300" cy="110" r="5" fill="${P.e}"/><circle cx="336" cy="110" r="5" fill="${P.e}"/></g>`
      + piece('p', 112, 238, 60, P.e, { rot: 24 }) + `<path d="M84 262q10 14 24 4M78 250q-6 10 4 20" stroke="${P.d}" stroke-width="1.4" fill="none" opacity=".6"/>`
      + text(372, 80, '?!', 60, P.b, ' font-style="italic"') + text(150, 70, '!?', 36, P.c, ' font-style="italic" transform="rotate(-10 150 60)"') + text(250, 40, '??', 26, P.a, ' opacity=".8"'),
  },
  'earth-day': {
    c: { c: '#a7d676', d: '#1d5f8f', e: '#e7f6ff' },
    greet: 'Happy Earth Day!', glyph: '❦', motion: 'sway', count: 18,
    particles: (P) => [leaf(0, 0, 0.9, 20, P.a, P.c), leaf(0, 0, 0.7, -30, P.c), '<path d="M0-7C4-2 5 2 0 6-5 2-4-2 0-7z" fill="#8fd0ff" opacity=".85"/>', leaf(0, 0, 0.8, 60, '#2f8f4e')],
    pattern: { w: 140, h: 140, svg: (P) => `<g fill="none" stroke="${P.b}" stroke-width=".9" opacity=".45"><path d="M10 70C30 40 60 50 70 30S120 10 130 40"/><path d="M0 100C30 80 50 96 80 76S120 70 140 90"/><path d="M20 130C40 116 70 126 90 110"/></g>` },
    garland: { w: 120, h: 36, svg: (P) => `<path d="M0 5C20 14 40 -2 60 6S100 14 120 5" stroke="#2f8f4e" stroke-width="1.6" fill="none"/>` + [[12, 9, 40], [32, 8, -30], [52, 6, 50], [72, 8, -40], [92, 11, 30], [110, 8, -50]].map(([x, y, r], i) => leaf(x, y + 5, 0.75, r + 180, i % 2 ? P.a : P.c, '#2f8f4e')).join('') + `<path d="M60 14C64 19 65 22 60 25 55 22 56 19 60 14z" fill="${P.b}" opacity=".8"/>` },
    badge: (P) => `<circle cx="12" cy="12" r="9" fill="${P.b}"/><path d="M6 8c3-2 6 0 5 3s-4 2-5 5c-2-2-2-6 0-8zM14 5c3 1 5 3 5 6-2 0-3-2-5-1s-1-3 0-5zM13 16c2-1 5 0 5 2-2 2-4 2-6 2 0-2 0-3 1-4z" fill="${P.a}"/>`,
    scene: (P, id) => `<defs><clipPath id="${id}c"><circle cx="300" cy="128" r="84"/></clipPath>${vgrad(id + 'o', '#5ab0f0', P.d)}${glow(id + 'h', P.b, 0.45)}${vgrad(id + 'p', P.c, P.a)}</defs>`
      + `<circle cx="300" cy="128" r="130" fill="url(#${id}h)"/><circle cx="300" cy="128" r="84" fill="url(#${id}o)"/>`
      + `<g clip-path="url(#${id}c)" fill="${P.a}"><path d="M226 90c20-18 50-10 56 8s-18 22-14 40-26 10-38-6-18-30-4-42z"/><path d="M300 52c26-6 52 10 60 32-14 6-20-8-34-2s-12 22-30 14-14-38 4-44z"/><path d="M290 170c18-8 40 0 44 18s-10 30-30 26-28-34-14-44z"/></g>`
      + `<ellipse cx="300" cy="128" rx="84" ry="30" fill="none" stroke="${P.e}" stroke-width="1" opacity=".35"/><path d="M300 44V212" stroke="${P.e}" stroke-width="1" opacity=".3"/>`
      + [[220, 210, 140], [236, 226, 160], [254, 238, 180], [346, 238, 0], [364, 226, 20], [380, 210, 40]].map(([x, y, r], i) => leaf(x, y, 1.3, r, i % 2 ? P.a : P.c, '#2f8f4e')).join('')
      + `<path d="M100 300C160 262 240 270 400 286V300z" fill="#2f8f4e" opacity=".7"/>`
      + piece('p', 160, 292, 108, `url(#${id}p)`, { stroke: '#2f6b3a', sw: 1 }) + `<path d="M160 186C160 170 162 160 166 150" stroke="#2f8f4e" stroke-width="2.4" fill="none"/>` + leaf(176, 152, 1.2, 60, P.a, '#2f8f4e') + leaf(152, 160, 1, -60, P.c, '#2f8f4e'),
  },
  'childrens-day': {
    c: { c: '#3bb2f6', d: '#7ed957', e: '#b07cff' },
    greet: "Happy Children's Day!", glyph: '★', motion: 'rise', count: 16,
    particles: (P) => [balloon(0, -3, 6, P.a, 10), balloon(0, -3, 6, P.c, 10), balloon(0, -3, 6, P.b, 10), star(0, 0, 8, P.d), star(0, 0, 7, P.e)],
    pattern: { w: 70, h: 70, svg: (P) => `<circle cx="14" cy="16" r="3.4" fill="${P.a}" opacity=".45"/><circle cx="50" cy="28" r="2.6" fill="${P.b}" opacity=".5"/><circle cx="30" cy="54" r="3" fill="${P.c}" opacity=".45"/><circle cx="62" cy="62" r="2.2" fill="${P.d}" opacity=".5"/>` },
    garland: { w: 100, h: 34, svg: (P) => swag(100, 2, 8, '#f4f1e6', 1, 0.6) + [P.a, P.b, P.c, P.d, P.e].map((c, i) => { const x = 10 + i * 20, y = swagY(100, 2, 8, x); return `<path d="M${x - 8} ${r2(y)}H${x + 8}L${x} ${r2(y + 18)}z" fill="${c}"/>`; }).join('') },
    badge: (P) => balloon(13, 8, 6, P.a, 10, -3),
    scene: (P, id) => `<defs>${glow(id + 'h', P.b, 0.4)}</defs><ellipse cx="270" cy="150" rx="150" ry="130" fill="url(#${id}h)"/>`
      + balloon(222, 60, 20, P.a, 92, 18) + balloon(262, 44, 22, P.c, 104, -2) + balloon(300, 70, 18, P.b, 80, -36)
      + piece('p', 262, 238, 80, P.d, { stroke: '#3f8f2a', sw: 1 })
      + board(140, 268, 26, 10, 1, '#f4f1e6', P.c, 0.4)
      + piece('r', 340, 270, 88, P.a, { stroke: '#b33842', sw: 1 }) + piece('n', 382, 270, 78, P.e, { stroke: '#6a3fbf', sw: 1, detail: '#4a2a8f', flip: true }) + piece('b', 170, 270, 84, P.b, { stroke: '#b38a1a', sw: 1, detail: '#b38a1a' })
      + star(120, 70, 12, P.b) + star(370, 40, 10, P.d) + star(160, 30, 8, P.e) + star(380, 150, 7, P.a)
      + `<path d="M60 120q20-30 40 0t40 0" stroke="${P.c}" stroke-width="3" fill="none" stroke-linecap="round" opacity=".6"/>`,
  },
  'world-chess-day': {
    c: { c: '#1f6b4a', d: '#0b1410', e: '#fff4cc' },
    greet: 'Happy World Chess Day!', glyph: '♛', motion: 'fall', count: 18,
    particles: (P) => [piece('k', 0, 11, 22, P.a), piece('q', 0, 11, 20, P.b), sparkle(0, 0, 9, P.a), '<rect x="-4" y="-2.5" width="8" height="5" fill="#e6c86e"/>'],
    pattern: { w: 64, h: 64, svg: (P) => `<rect width="32" height="32" fill="${P.a}" opacity=".07"/><rect x="32" y="32" width="32" height="32" fill="${P.a}" opacity=".07"/>` },
    garland: { w: 64, h: 22, svg: (P) => board(0, 0, 8, 8, 2, P.a, P.d) + `<path d="M0 17H64" stroke="${P.a}" stroke-width="1.4"/><path d="M0 20H64" stroke="${P.a}" stroke-width=".7" opacity=".6"/>` },
    badge: (P) => `<path d="M3 18L2 7 7.5 11 12 4 16.5 11 22 7 21 18z" fill="${P.a}"/><rect x="3" y="18" width="18" height="3" rx="1" fill="${P.a}"/><circle cx="12" cy="4" r="1.6" fill="${P.e}"/><circle cx="2" cy="7" r="1.3" fill="${P.e}"/><circle cx="22" cy="7" r="1.3" fill="${P.e}"/>`,
    scene: (P, id) => `<defs>${vgrad(id + 'g', P.e, P.a)}${vgrad(id + 'i', '#ffffff', P.b)}${vgrad(id + 'm', '#3fae7a', P.c)}<linearGradient id="${id}l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.e}" stop-opacity=".35"/><stop offset="1" stop-color="${P.e}" stop-opacity="0"/></linearGradient></defs>`
      + `<path d="M190 0L150 300H250z" fill="url(#${id}l)"/><path d="M330 0L290 300H390z" fill="url(#${id}l)"/>`
      + board(130, 264, 27, 10, 1, P.a, P.c, 0.55) + `<rect x="196" y="196" width="104" height="68" rx="3" fill="${P.c}" stroke="${P.a}" stroke-width="1.4"/>` + text(248, 240, '1', 34, P.a)
      + trophy(248, 168, 1.35, `url(#${id}g)`, P.c) + laurel(248, 130, 62, P.a, 100, 250, 9)
      + piece('k', 162, 292, 160, `url(#${id}i)`, { stroke: '#a69e86', sw: 1 }) + piece('k', 345, 292, 150, `url(#${id}m)`, { stroke: P.a, sw: 1.2 })
      + sparkle(248, 40, 9, P.a) + sparkle(200, 70, 5, P.e) + sparkle(300, 64, 6, P.e) + sparkle(110, 120, 5, P.a),
  },
  'independence-day': {
    c: { c: '#ffffff', d: '#ce1126', e: '#0f5d86' },
    greet: 'Happy Independence Day!', glyph: '☾', motion: 'fall', count: 20,
    particles: (P) => ['<rect x="-4" y="-2.5" width="8" height="5" fill="' + P.a + '"/>', '<rect x="-4" y="-2.5" width="8" height="5" fill="' + P.b + '"/>', '<rect x="-4" y="-2.5" width="8" height="5" fill="#ffffff"/>', star(0, 0, 6, '#ffffff')],
    pattern: { w: 80, h: 80, svg: (P) => star(20, 20, 4, P.c, 5, 0.42, -90, ' opacity=".35"') + star(60, 60, 3, P.a, 5, 0.42, -90, ' opacity=".45"') },
    garland: { w: 120, h: 38, svg: (P) => swag(120, 2, 10, P.c, 1, 0.7) + [P.a, P.c, P.b, P.a, P.c, P.b].map((c, i) => { const x = 10 + i * 20, y = swagY(120, 2, 10, x); return `<path d="M${x - 8} ${r2(y)}H${x + 8}L${x} ${r2(y + 20)}z" fill="${c}"/><path d="M${x - 8} ${r2(y + 1.6)}H${x + 8}" stroke="${P.d}" stroke-width="1"/>`; }).join('') },
    badge: (P) => crescent(8, 10, 6.5, P.c, 180) + star(15, 6, 2.2, P.c) + star(19.5, 6, 2.2, P.c) + star(15, 11, 2.2, P.c) + star(19.5, 11, 2.2, P.c) + `<rect x="2" y="18" width="20" height="2.5" fill="${P.a}"/><rect x="2" y="20.5" width="20" height="2.5" fill="${P.b}"/>`,
    scene: (P, id) => {
      let stars = '';
      [[3, 66], [4, 82], [5, 98]].forEach(([n, y], row) => { for (let i = 0; i < n; i++) stars += star(160 + (5 - n) * 8 + i * 16 + row * 0, y - 20, 5.2, P.c); });
      return `<defs>${vgrad(id + 'r', '#59c3ea', P.e)}${vgrad(id + 'k', '#4fd36a', '#14802a')}${glow(id + 'h', P.a, 0.4)}</defs>`
        + `<ellipse cx="270" cy="150" rx="160" ry="140" fill="url(#${id}h)"/>`
        + crescent(118, 62, 26, P.c, 180) + stars
        + `<path d="M60 178C140 150 220 206 400 170V196C220 232 140 176 60 204z" fill="${P.a}" opacity=".85"/><path d="M60 204C140 176 220 232 400 196V200C220 236 140 180 60 208z" fill="${P.d}"/><path d="M60 208C140 180 220 236 400 200V222C220 258 140 202 60 230z" fill="${P.c}" opacity=".9"/><path d="M60 230C140 202 220 258 400 222V226C220 262 140 206 60 234z" fill="${P.d}"/><path d="M60 234C140 206 220 262 400 226V250C220 286 140 230 60 258z" fill="${P.b}" opacity=".85"/>`
        + piece('r', 286, 296, 150, `url(#${id}r)`, { stroke: P.c, sw: 1 }) + piece('k', 356, 296, 170, `url(#${id}k)`, { stroke: P.c, sw: 1 })
        + firework(330, 60, 40, P.c, 14, 0.8) + firework(238, 34, 24, P.b, 12, 0.8) + firework(390, 130, 22, P.a, 10, 0.8);
    },
  },
  'teachers-day': {
    c: { c: '#f3ead2', d: '#8a5a2b', e: '#c0392b' },
    greet: "Happy Teachers' Day!", glyph: '✎', motion: 'drift', count: 12,
    particles: (P) => [text(0, 6, 'A', 18, P.a), text(0, 6, 'Б', 18, P.b), book(-8, -6, 16, 12, P.d, P.c), text(0, 6, 'a', 18, P.c)],
    pattern: { w: 120, h: 30, svg: (P) => `<path d="M0 29.5H120" stroke="${P.b}" stroke-width=".8" opacity=".35"/><path d="M18 0V30" stroke="${P.e}" stroke-width=".7" opacity=".25"/>` },
    garland: { w: 120, h: 40, svg: (P) => swag(120, 2, 10, P.c, 1, 0.6) + [[20, 12, P.b], [60, 18, P.d], [100, 12, P.e]].map(([x, len, c]) => { const y = swagY(120, 2, 10, x); return `<path d="M${x} ${r2(y)}V${r2(y + len)}" stroke="${P.c}" stroke-width=".8" opacity=".6"/>` + book(x - 8, y + len, 16, 12, c, P.c); }).join('') + `<g transform="translate(40 14) rotate(70)"><rect x="-2.5" y="-14" width="5" height="22" fill="${P.a}"/><path d="M-2.5 8h5L0 14z" fill="${P.c}"/></g>` },
    badge: (P) => `<path d="M12 4L23 9 12 14 1 9z" fill="${P.b}"/><path d="M6 11.5V16c3 2.5 9 2.5 12 0v-4.5L12 14z" fill="${P.b}"/><path d="M21 9.5V16" stroke="${P.a}" stroke-width="1.2"/><circle cx="21" cy="17" r="1.5" fill="${P.a}"/>`,
    scene: (P, id) => `<defs>${vgrad(id + 'b', '#ffffff', P.c)}${glow(id + 'h', P.a, 0.4)}</defs><ellipse cx="260" cy="170" rx="150" ry="120" fill="url(#${id}h)"/>`
      + laurel(250, 116, 70, P.a, 110, 250, 8)
      + book(150, 270, 190, 22, P.d, P.c) + book(164, 250, 160, 20, P.b, P.c) + book(178, 232, 132, 18, P.e, P.c)
      + piece('b', 244, 232, 140, `url(#${id}b)`, { stroke: '#a69e86', sw: 1, detail: '#8a7f62' })
      + apple(126, 272, 16, P.e)
      + `<path d="M350 290h40c0-26-6-32-20-32s-20 6-20 32z" fill="#20304a"/><rect x="356" y="252" width="28" height="8" rx="3" fill="#2f4466"/><path d="M370 254C380 210 394 172 398 140 388 168 374 200 366 252z" fill="${P.c}" stroke="${P.a}" stroke-width="1"/>`
      + text(108, 120, 'e4', 30, P.a, ' font-style="italic" opacity=".8"') + text(370, 90, 'Nf3', 24, P.b, ' font-style="italic" opacity=".8"'),
  },
  'world-teachers-day': {
    c: { c: '#e8eef5', d: '#1e3b2f', e: '#8a5a2b' },
    greet: "Happy World Teachers' Day!", glyph: '✏', motion: 'drift', count: 12,
    particles: (P) => [text(0, 6, 'e4', 15, P.c), text(0, 6, 'Nf3', 13, P.a), text(0, 6, 'O-O', 12, P.b), text(0, 6, '♞', 18, P.c)],
    pattern: { w: 40, h: 40, svg: (P) => `<path d="M0 .5H40M.5 0V40" stroke="${P.a}" stroke-width=".7" opacity=".28"/>` },
    garland: { w: 160, h: 26, svg: (P) => `<path d="M2 5Q80 9 158 5" stroke="${P.c}" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".75"/>` + 'abcdefgh'.split('').map((ch, i) => text(10 + i * 20, 21, ch, 13, i % 2 ? P.a : P.c, ' font-style="italic" opacity=".85"')).join('') },
    badge: (P) => apple(12, 13.5, 8, '#d94c3d'),
    scene: (P, id) => {
      let grid = '';
      for (let i = 0; i <= 4; i++) grid += `<path d="M${180 + i * 22} 92V180M180 ${92 + i * 22}H268" stroke="${P.c}" stroke-width="1.1" opacity=".7"/>`;
      return `<defs>${glow(id + 'h', P.a, 0.35)}${vgrad(id + 'p', '#b8e2ff', P.a)}</defs><ellipse cx="270" cy="150" rx="160" ry="130" fill="url(#${id}h)"/>`
        + `<rect x="150" y="60" width="240" height="160" rx="6" fill="${P.e}"/><rect x="158" y="68" width="224" height="144" rx="3" fill="${P.d}"/>`
        + grid + `<rect x="202" y="114" width="22" height="22" fill="${P.c}" opacity=".18"/><rect x="224" y="136" width="22" height="22" fill="${P.c}" opacity=".18"/>`
        + `<path d="M213 169Q230 140 235 125" stroke="${P.b}" stroke-width="2" fill="none"/><path d="M229 126l7-4 0 8z" fill="${P.b}"/>`
        + `<g fill="none" stroke="${P.c}" stroke-width="1.2" opacity=".8">${piece('n', 330, 172, 70, 'none', { stroke: P.c, sw: 2 })}</g>`
        + text(320, 100, '1. e4 e5', 18, P.c, ' font-style="italic" opacity=".85"') + text(318, 200, '2. Nf3', 14, P.a, ' font-style="italic"')
        + `<rect x="158" y="214" width="224" height="6" fill="${P.e}" opacity=".9"/><rect x="190" y="210" width="16" height="4" rx="1" fill="#fff"/><rect x="214" y="210" width="12" height="4" rx="1" fill="${P.b}"/>`
        + piece('p', 112, 292, 100, `url(#${id}p)`, { stroke: '#3b7fae', sw: 1 })
        + `<g transform="rotate(-24 330 270)"><rect x="270" y="262" width="110" height="12" fill="${P.b}"/><rect x="270" y="262" width="12" height="12" fill="#e8a0a0"/><path d="M380 262l18 6-18 6z" fill="#f3d9b0"/><path d="M392 266l6 2-6 2z" fill="#333"/></g>`;
    },
  },
  halloween: {
    c: { c: '#1b1028', d: '#f4e9c8', e: '#ffd27a' },
    greet: 'Happy Halloween!', glyph: '☾', motion: 'drift', count: 10,
    particles: (P) => [bat(0, 0, 1, '#2a1838'), bat(0, 0, 0.8, P.b), bat(0, 0, 0.9, '#120a1c')],
    pattern: { w: 120, h: 120, svg: (P) => `<g fill="none" stroke="${P.b}" stroke-width=".8" opacity=".35"><path d="M0 0L40 40M0 20Q20 20 20 0M0 34Q34 34 34 0"/></g>` + bat(84, 80, 0.5, P.b).replace('fill="', 'opacity=".35" fill="') },
    garland: { w: 140, h: 58, svg: (P) => `<path d="M0 1H140" stroke="#3b2a4a" stroke-width="1.4"/>` + [[22, 22], [70, 34], [116, 16]].map(([x, len], i) => `<path d="M${x} 1V${len}" stroke="#c9bfd8" stroke-width=".7" opacity=".6"/>` + (i === 1 ? `<circle cx="${x}" cy="${len + 4}" r="4" fill="#120a1c"/><circle cx="${x}" cy="${len + 10}" r="5.4" fill="#120a1c"/><path d="M${x - 5} ${len + 7}l-6-4M${x - 5} ${len + 10}h-7M${x - 5} ${len + 13}l-6 4M${x + 5} ${len + 7}l6-4M${x + 5} ${len + 10}h7M${x + 5} ${len + 13}l6 4" stroke="#120a1c" stroke-width="1.2"/>` : bat(x, len + 5, 0.75, i ? P.b : '#2a1838'))).join('') + pumpkin(46, 10, 5, P.a, P.e) },
    badge: (P) => pumpkin(12, 14, 8.5, P.a, P.e),
    scene: (P, id) => `<defs>${glow(id + 'm', P.d, 0.5)}<radialGradient id="${id}v"><stop offset=".55" stop-color="${P.c}" stop-opacity="0"/><stop offset="1" stop-color="${P.c}" stop-opacity=".6"/></radialGradient></defs>`
      + `<circle cx="300" cy="140" r="130" fill="url(#${id}m)"/><circle cx="300" cy="140" r="78" fill="${P.d}"/><circle cx="276" cy="118" r="12" fill="#000" opacity=".06"/><circle cx="326" cy="166" r="16" fill="#000" opacity=".06"/><circle cx="320" cy="104" r="7" fill="#000" opacity=".05"/>`
      + `<path d="M150 300C210 262 300 270 400 252V300z" fill="#120a1c"/>`
      + piece('n', 300, 292, 200, '#120a1c', { stroke: P.a, sw: 0.8, detail: P.e })
      + bat(240, 86, 1.6, '#120a1c', -10) + bat(350, 70, 1.2, '#120a1c', 12) + bat(196, 130, 1, P.b, -6)
      + pumpkin(178, 272, 24, P.a, P.e) + `<ellipse cx="178" cy="272" rx="40" ry="26" fill="${P.e}" opacity=".12"/>` + pumpkin(222, 282, 15, '#e0701a', P.e)
      + `<path d="M110 0V120" stroke="#c9bfd8" stroke-width=".8" opacity=".6"/><circle cx="110" cy="126" r="5" fill="${P.b}"/><circle cx="110" cy="134" r="6.6" fill="${P.b}"/><path d="M104 130l-8-5M104 134h-9M104 138l-8 5M116 130l8-5M116 134h9M116 138l8 5" stroke="${P.b}" stroke-width="1.4"/>`,
  },
  thanksgiving: {
    c: { c: '#8b5a2b', d: '#c0392b', e: '#f6dfae' },
    greet: 'Happy Thanksgiving!', glyph: '❧', motion: 'sway', count: 18,
    particles: (P) => [maple(0, 0, 0.9, 20, P.a), maple(0, 0, 0.8, -30, P.b), maple(0, 0, 0.75, 60, P.d), leaf(0, 0, 0.8, 40, P.c)],
    pattern: { w: 100, h: 100, svg: (P) => maple(26, 28, 0.55, 20, P.a, 0.35) + leaf(74, 72, 0.55, -40, P.b).replace('<g ', '<g opacity=".35" ') },
    garland: { w: 120, h: 34, svg: (P) => swag(120, 3, 10, P.c, 1.6, 0.9) + [12, 34, 56, 78, 100].map((x, i) => maple(x, swagY(120, 3, 10, x) + 9, 0.7, (i * 37) % 60 - 30, [P.a, P.b, P.d, P.a, P.b][i])).join('') + wheat(118, 30, 26, P.b, -6) },
    badge: (P) => wheat(9, 23, 21, P.b, 3) + wheat(15, 23, 20, P.a, -3),
    scene: (P, id) => `<defs>${glow(id + 'h', P.a, 0.45)}${vgrad(id + 'r', '#b07a45', P.c)}</defs><ellipse cx="270" cy="200" rx="170" ry="110" fill="url(#${id}h)"/>`
      + wheat(150, 292, 150, P.b, -14) + wheat(162, 292, 160, P.e, 0) + wheat(174, 292, 148, P.b, 16) + `<path d="M146 236h34" stroke="${P.c}" stroke-width="5" stroke-linecap="round"/>`
      + piece('r', 340, 292, 140, `url(#${id}r)`, { stroke: '#5a3a1a', sw: 1 })
      + maple(324, 140, 1.4, -20, P.a) + maple(356, 140, 1.2, 30, P.d) + maple(340, 128, 1.1, 5, P.b)
      + pumpkin(248, 266, 30, P.a) + pumpkin(292, 280, 18, P.b) + pumpkin(212, 284, 14, '#d96a1f')
      + maple(110, 80, 1.6, -30, P.d, 0.9) + maple(220, 50, 1.2, 40, P.b, 0.9) + maple(390, 60, 1.1, 10, P.a, 0.8) + leaf(80, 180, 1.4, 50, P.c),
  },
  'constitution-day': {
    c: { c: '#f4f1e6', d: '#16305e', e: '#fff2c2' },
    greet: 'Happy Constitution Day!', glyph: '✧', motion: 'twinkle', count: 22,
    particles: (P) => [sparkle(0, 0, 7, P.b), sparkle(0, 0, 5, P.e), '<circle r="1.8" fill="#fff"/>'],
    pattern: { w: 80, h: 80, svg: (P) => `<g fill="none" stroke="${P.b}" stroke-width=".8" opacity=".35"><circle cx="40" cy="40" r="22"/><circle cx="18" cy="18" r="22"/><circle cx="62" cy="62" r="22"/></g>` },
    garland: { w: 90, h: 24, svg: (P) => `<rect width="90" height="12" fill="${P.d}"/><path d="M0 12.5H90M0 1H90" stroke="${P.b}" stroke-width="1.2"/>` + rosette(22, 6.5, 5, P.b, 0.9) + rosette(67, 6.5, 5, P.b, 0.9) + `<path d="M34 6.5h22" stroke="${P.b}" stroke-width=".8" stroke-dasharray="2 2"/>` + `<path d="M45 13v6" stroke="${P.b}" stroke-width="1"/><circle cx="45" cy="20" r="2" fill="${P.b}"/>` },
    badge: (P) => laurel(12, 13, 9, P.b, 120, 250, 4) + star(12, 11, 5, P.b),
    scene: (P, id) => {
      let rays = '';
      for (let i = 0; i < 13; i++) { const a = -160 + i * 11.6; rays += `<path d="M270 132L${r2(270 + 260 * Math.cos((a * Math.PI) / 180))} ${r2(132 + 260 * Math.sin((a * Math.PI) / 180))}" stroke="${P.b}" stroke-width="10" opacity=".07"/>`; }
      return `<defs>${vgrad(id + 'k', '#6fa0f0', P.a)}${glow(id + 'h', P.b, 0.45)}${hgrad(id + 'p', '#e6dfc8', P.c, '#e6dfc8')}</defs>${rays}<circle cx="270" cy="132" r="110" fill="url(#${id}h)"/>`
        + laurel(270, 118, 48, P.b, 100, 250, 8) + `<circle cx="270" cy="118" r="32" fill="${P.d}" stroke="${P.b}" stroke-width="2"/>` + rosette(270, 118, 22, P.b, 1.4) + star(270, 118, 7, P.b)
        + `<path d="M180 262Q225 240 270 256Q315 240 360 262V286Q315 266 270 282Q225 266 180 286z" fill="url(#${id}p)" stroke="${P.b}" stroke-width="1.6"/><path d="M270 256V282" stroke="${P.b}" stroke-width="1.4"/>`
        + `<g stroke="${P.d}" stroke-width="1" opacity=".35"><path d="M196 260Q226 250 258 260M196 266Q226 256 258 266M284 260Q314 250 344 260M284 266Q314 256 344 266"/></g>`
        + piece('k', 140, 292, 160, `url(#${id}k)`, { stroke: P.b, sw: 1.4 }) + piece('r', 394, 292, 120, `url(#${id}k)`, { stroke: P.b, sw: 1.4 })
        + sparkle(206, 70, 6, P.b) + sparkle(338, 64, 5, P.e);
    },
  },
  ramadan: {
    c: { c: '#1b2f5a', d: '#ffd98a', e: '#f7f2e4' },
    greet: 'Ramadan Mubarak!', glyph: '☪', motion: 'twinkle', count: 26,
    particles: (P) => [star(0, 0, 5, P.a), sparkle(0, 0, 6, P.d), '<circle r="1.6" fill="#fff"/>'],
    pattern: { w: 90, h: 90, svg: (P) => `<g fill="none" stroke="${P.a}" stroke-width=".9" opacity=".32"><path d="M45 6C60 20 60 34 45 45 30 34 30 20 45 6z"/><path d="M45 84C60 70 60 56 45 45 30 56 30 70 45 84z"/><path d="M6 45C20 30 34 30 45 45 34 60 20 60 6 45z"/><path d="M84 45C70 30 56 30 45 45 56 60 70 60 84 45z"/></g>` },
    garland: { w: 150, h: 64, svg: (P) => `<path d="M0 1H150" stroke="${P.a}" stroke-width="1"/>` + lantern(30, 10, 0.62, P.a, P.d, true) + `<path d="M75 1V14" stroke="${P.a}" stroke-width=".8"/>` + star(75, 19, 5, P.a) + lantern(120, 4, 0.5, P.a, P.d, true) + `<path d="M98 1V30" stroke="${P.a}" stroke-width=".7" opacity=".7"/>` + crescent(98, 35, 5, P.a, 160),
      alt: (P) => `<circle cx="30" cy="26" r="13" fill="${P.d}" opacity=".35"/><circle cx="120" cy="18" r="11" fill="${P.d}" opacity=".35"/>` },
    badge: (P) => crescent(10, 12, 8, P.a, 200) + star(18, 7, 3.4, P.a),
    scene: (P, id) => {
      let lattice = '';
      for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) lattice += `<polygon points="${pts(starPts(215 + i * 22, 150 + j * 26, 8, 6, 8, -90))}" fill="none" stroke="${P.a}" stroke-width=".9" opacity=".5"/>`;
      return `<defs>${glow(id + 'h', P.d, 0.4)}<clipPath id="${id}a"><path d="M200 292V168Q200 110 260 84 320 110 320 168V292z"/></clipPath>${vgrad(id + 's', '#2b4a86', P.c)}</defs>`
        + `<circle cx="300" cy="80" r="120" fill="url(#${id}h)"/>` + crescent(330, 70, 36, P.a, 200) + star(362, 52, 8, P.a)
        + `<path d="M200 292V168Q200 110 260 84 320 110 320 168V292" fill="${P.c}" fill-opacity=".55" stroke="${P.a}" stroke-width="2"/><g clip-path="url(#${id}a)">${lattice}</g>`
        + lantern(120, 70, 1.3, P.a, P.d, true) + lantern(170, 120, 1.05, P.a, P.d, true) + lantern(390, 150, 0.9, P.a, P.d, true)
        + `<circle cx="120" cy="105" r="30" fill="${P.d}" opacity=".18"/><circle cx="170" cy="148" r="24" fill="${P.d}" opacity=".18"/>`
        + piece('r', 150, 296, 92, `url(#${id}s)`, { stroke: P.a, sw: 1.2 }) + piece('k', 260, 296, 112, `url(#${id}s)`, { stroke: P.a, sw: 1.2 }) + piece('r', 360, 296, 100, `url(#${id}s)`, { stroke: P.a, sw: 1.2 })
        + star(230, 40, 3, P.e) + star(260, 20, 2.4, P.e) + star(80, 30, 2.6, P.e);
    },
  },
  'eid-al-fitr': {
    c: { c: '#f7f2e4', d: '#e07a5f', e: '#fff4c4' },
    greet: 'Eid Mubarak!', glyph: '✧', motion: 'fall', count: 20,
    particles: (P) => [sparkle(0, 0, 8, P.a), '<rect x="-3.5" y="-2" width="7" height="4" fill="' + P.b + '"/>', star(0, 0, 6, P.a), '<rect x="-3.5" y="-2" width="7" height="4" fill="' + P.d + '"/>'],
    pattern: { w: 100, h: 100, svg: (P) => `<g fill="${P.a}" opacity=".4">${[[10, 10], [30, 10], [50, 10], [70, 10], [90, 10], [10, 50], [90, 50], [10, 90], [50, 90], [90, 90]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.2"/>`).join('')}</g>` + crescent(50, 50, 8, P.a, 200, 0.35) + star(57, 45, 2.4, P.a, 5, 0.42, -90, ' opacity=".35"') },
    garland: { w: 120, h: 40, svg: (P) => swag(120, 2, 16, P.a, 1, 0.75) + [12, 36, 60, 84, 108].map((x, i) => `<circle cx="${x}" cy="${r2(swagY(120, 2, 16, x) + 4)}" r="3.4" fill="${[P.a, P.c, P.b, P.c, P.a][i]}"/>`).join('') + `<path d="M60 18V24" stroke="${P.a}" stroke-width=".8"/>` + crescent(60, 30, 5.5, P.a, 200),
      alt: (P) => [12, 36, 60, 84, 108].map((x) => `<circle cx="${x}" cy="${r2(swagY(120, 2, 16, x) + 4)}" r="8" fill="${P.e}" opacity=".35"/>`).join('') },
    badge: (P) => lantern(12, 1, 0.42, P.a, P.e, false),
    scene: (P, id) => `<defs>${glow(id + 'h', P.a, 0.45)}${vgrad(id + 'q', P.e, P.a)}</defs><ellipse cx="270" cy="150" rx="160" ry="140" fill="url(#${id}h)"/>`
      + `<path d="M100 30Q250 110 400 30" stroke="${P.a}" stroke-width="1.2" fill="none" opacity=".8"/>` + [130, 170, 210, 250, 290, 330, 370].map((x, i) => { const t = (x - 100) / 300, y = 30 + 2 * 80 * t * (1 - t) + 4; return `<circle cx="${x}" cy="${r2(y)}" r="4" fill="${[P.a, P.c, P.b, P.d][i % 4]}"/><circle cx="${x}" cy="${r2(y)}" r="10" fill="${P.e}" opacity=".25"/>`; }).join('')
      + lantern(250, 74, 1.5, P.a, P.e, true).replace(`<path d="M250 0V74"`, `<path d="M250 70V74"`) + `<circle cx="250" cy="130" r="40" fill="${P.e}" opacity=".18"/>`
      + piece('q', 170, 292, 150, `url(#${id}q)`, { stroke: '#a6842a', sw: 1 })
      + gift(300, 236, 52, 50, P.b, P.a) + gift(356, 256, 34, 30, P.d, P.c)
      + crescent(370, 120, 20, P.a, 200) + star(388, 108, 4.4, P.a) + firework(90, 120, 30, P.a, 12, 0.7) + sparkle(220, 220, 6, P.a),
  },
  'eid-al-adha': {
    c: { c: '#7a4a2a', d: '#f4ead2', e: '#0f5a3a' },
    greet: 'Eid al-Adha Mubarak!', glyph: '✵', motion: 'rise', count: 14,
    particles: (P) => [`<polygon points="${pts(starPts(0, 0, 8, 6, 8))}" fill="${P.a}"/>`, `<polygon points="${pts(starPts(0, 0, 6, 4.6, 8))}" fill="none" stroke="${P.a}" stroke-width="1.3"/>`, '<circle r="2" fill="' + P.d + '"/>'],
    pattern: { w: 90, h: 90, svg: (P) => `<g fill="none" stroke="${P.b}" stroke-width="1" opacity=".38"><polygon points="${pts(starPts(45, 45, 20, 15, 8))}"/><polygon points="${pts(starPts(0, 0, 20, 15, 8))}"/><polygon points="${pts(starPts(90, 0, 20, 15, 8))}"/><polygon points="${pts(starPts(0, 90, 20, 15, 8))}"/><polygon points="${pts(starPts(90, 90, 20, 15, 8))}"/></g>` },
    garland: { w: 100, h: 28, svg: (P) => `<rect width="100" height="12" fill="${P.e}"/><path d="M0 12.5H100M0 .8H100" stroke="${P.a}" stroke-width="1.2"/>` + `<polygon points="${pts(starPts(25, 6.5, 5, 3.8, 8))}" fill="${P.a}"/><polygon points="${pts(starPts(75, 6.5, 5, 3.8, 8))}" fill="${P.a}"/><path d="M38 6.5L50 2 62 6.5 50 11z" fill="none" stroke="${P.a}" stroke-width=".9"/>` + `<path d="M50 13v7" stroke="${P.a}" stroke-width="1"/><path d="M47 20h6l-1 7h-4z" fill="${P.a}"/>` },
    badge: (P) => `<polygon points="${pts(starPts(12, 12, 10, 7.6, 8))}" fill="${P.a}"/><circle cx="12" cy="12" r="3.4" fill="${P.e}"/>`,
    scene: (P, id) => {
      let ring = '';
      for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; ring += `<polygon points="${pts(starPts(290 + 76 * Math.cos(a), 128 + 76 * Math.sin(a), 9, 6.8, 8))}" fill="none" stroke="${P.a}" stroke-width="1.1" opacity=".75"/>`; }
      return `<defs>${glow(id + 'h', P.a, 0.4)}${vgrad(id + 'k', '#3fcf8a', P.e)}</defs><circle cx="290" cy="128" r="140" fill="url(#${id}h)"/>`
        + `<polygon points="${pts(starPts(290, 128, 62, 47, 8))}" fill="${P.e}" fill-opacity=".55" stroke="${P.a}" stroke-width="2"/>` + rosette(290, 128, 40, P.a, 1.6) + `<polygon points="${pts(starPts(290, 128, 16, 12, 8))}" fill="${P.a}"/>` + ring
        + `<circle cx="290" cy="128" r="96" fill="none" stroke="${P.a}" stroke-width="1.2" opacity=".6"/><circle cx="290" cy="128" r="56" fill="none" stroke="${P.d}" stroke-width=".8" opacity=".5"/>`
        + `<path d="M90 296V196Q90 150 135 130 180 150 180 196V296" fill="none" stroke="${P.a}" stroke-width="1.6" opacity=".8"/>`
        + piece('k', 135, 292, 150, `url(#${id}k)`, { stroke: P.a, sw: 1.4 })
        + crescent(372, 40, 16, P.a, 200) + `<rect x="180" y="284" width="220" height="10" fill="${P.e}"/>` + [200, 240, 280, 320, 360].map((x) => `<polygon points="${pts(starPts(x, 289, 4, 3, 8))}" fill="${P.a}"/>`).join('');
    },
  },
  winter: {
    c: { c: '#5b8fb9', d: '#d94c3d', e: '#ffffff' },
    greet: '', glyph: '❄', motion: 'fall', count: 24,
    particles: (P) => ['<circle r="3.2" fill="#fff" opacity=".9"/>', '<circle r="2.2" fill="#fff" opacity=".75"/>', snowflake(0, 0, 8, P.b, 1.4)],
    pattern: { w: 100, h: 100, svg: (P) => snowflake(30, 30, 6, P.a, 0.9, 0.35) + `<circle cx="76" cy="72" r="1.3" fill="${P.b}" opacity=".4"/>` },
    garland: { w: 90, h: 30, svg: (P) => `<path d="M0 1H90" stroke="${P.b}" stroke-width="2" opacity=".7"/>` + [[6, 14], [18, 22], [30, 10], [44, 26], [58, 12], [70, 20], [82, 9]].map(([x, h]) => `<path d="M${x - 3} 1L${x} ${h}L${x + 3} 1z" fill="${P.b}" opacity=".75"/>`).join('') },
    badge: (P) => snowflake(12, 12, 9, P.a, 1.6),
    scene: (P, id) => `<defs>${glow(id + 'h', P.a, 0.4)}${vgrad(id + 'w', '#ffffff', '#cfe3f3')}</defs><ellipse cx="270" cy="170" rx="160" ry="130" fill="url(#${id}h)"/>`
      + fir(340, 262, 120, P.c) + fir(380, 252, 90, '#4a7aa3') + fir(130, 262, 80, '#4a7aa3')
      + `<path d="M80 300C160 250 280 254 400 262V300z" fill="url(#${id}w)" opacity=".9"/>`
      + piece('p', 236, 286, 120, `url(#${id}w)`, { stroke: '#a9c3d8', sw: 1 })
      + `<path d="M213 225Q236 236 259 225V233Q236 244 213 233z" fill="${P.d}"/><path d="M252 230l6 22-8 0z" fill="${P.d}"/><circle cx="231" cy="196" r="2" fill="#2a3a4a"/><circle cx="241" cy="196" r="2" fill="#2a3a4a"/><path d="M236 201l10 3-10 2z" fill="#f08a3c"/>`
      + snowflake(110, 70, 16, P.b, 1.6, 0.7) + snowflake(300, 50, 12, P.b, 1.4, 0.6) + snowflake(380, 120, 9, P.b, 1.2, 0.5),
  },
  spring: {
    c: { c: '#fff4f7', d: '#7a5236', e: '#4c9a45' },
    greet: '', glyph: '✿', motion: 'sway', count: 18,
    particles: (P) => [`<ellipse rx="4.6" ry="7" fill="${P.b}" transform="rotate(25)"/>`, `<ellipse rx="4" ry="6.4" fill="${P.c}" transform="rotate(-30)"/>`, leaf(0, 0, 0.7, 30, P.a)],
    pattern: { w: 90, h: 90, svg: (P) => flower(24, 24, 6, P.b, P.c, 5, 0.3) + `<ellipse cx="68" cy="66" rx="2.4" ry="4" fill="${P.a}" opacity=".35" transform="rotate(30 68 66)"/>` },
    garland: { w: 120, h: 34, svg: (P) => `<path d="M0 6C30 2 50 14 80 8S110 2 120 6" stroke="${P.d}" stroke-width="2" fill="none"/>` + flower(22, 9, 7, P.b, '#f6d365') + flower(58, 12, 6, P.c, '#f6d365') + flower(96, 7, 7, P.b, '#f6d365') + leaf(40, 14, 0.6, 140, P.a) + leaf(80, 13, 0.6, 220, P.a) },
    badge: (P) => flower(12, 12, 10, P.b, '#f6d365'),
    scene: (P, id) => `<defs>${glow(id + 'h', P.b, 0.35)}${vgrad(id + 'b', '#c8f0c0', P.a)}</defs><ellipse cx="270" cy="160" rx="160" ry="130" fill="url(#${id}h)"/>`
      + `<path d="M400 20C340 40 300 70 270 120M330 52C320 30 300 22 280 22M300 80C280 76 262 84 250 96" stroke="${P.d}" stroke-width="5" fill="none" stroke-linecap="round"/>`
      + [[380, 30], [346, 46], [318, 64], [296, 86], [276, 112], [290, 26], [262, 96], [356, 22], [330, 80]].map(([x, y], i) => flower(x, y, i % 3 ? 9 : 11, i % 2 ? P.c : P.b, '#f6d365')).join('')
      + leaf(306, 56, 1, 120, P.a) + leaf(268, 104, 0.9, 200, P.a)
      + `<path d="M100 300C180 262 280 266 400 276V300z" fill="${P.e}" opacity=".8"/>`
      + piece('b', 200, 290, 130, `url(#${id}b)`, { stroke: '#3f7a3a', sw: 1, detail: '#3f7a3a' }) + piece('p', 262, 292, 82, P.b, { stroke: '#c07a90', sw: 1 })
      + `<path d="M150 150q-8-10-16-2 8 4 16 2zM150 150q8-10 16-2-8 4-16 2z" fill="#f6d365"/>`,
  },
  summer: {
    c: { c: '#e9c98b', d: '#fff1c1', e: '#1f7f8f' },
    greet: '', glyph: '☀', motion: 'rise', count: 12,
    particles: (P) => ['<circle r="4" fill="none" stroke="#fff" stroke-width="1.2" opacity=".7"/>', sparkle(0, 0, 7, P.d), '<circle r="2.4" fill="#fff" opacity=".6"/>'],
    pattern: { w: 120, h: 40, svg: (P) => `<path d="M0 20Q15 10 30 20T60 20 90 20 120 20" stroke="${P.b}" stroke-width="1" fill="none" opacity=".35"/>` },
    garland: { w: 120, h: 22, svg: (P) => `<path d="M0 8Q15 0 30 8T60 8 90 8 120 8" stroke="${P.b}" stroke-width="2" fill="none" opacity=".8"/><path d="M0 14Q15 6 30 14T60 14 90 14 120 14" stroke="${P.a}" stroke-width="1.2" fill="none" opacity=".7"/>` + sun(60, 8, 3, P.a, 8) },
    badge: (P) => sun(12, 12, 5, P.a, 10),
    scene: (P, id) => `<defs>${glow(id + 'h', P.a, 0.5)}${vgrad(id + 's', '#5fd0dc', P.e)}${vgrad(id + 'c', P.d, P.c)}</defs>`
      + `<circle cx="320" cy="76" r="120" fill="url(#${id}h)"/>` + sun(320, 76, 34, P.a, 16)
      + `<path d="M60 214Q100 204 140 214T220 214 300 214 400 214V250H60z" fill="url(#${id}s)" opacity=".85"/><path d="M60 226Q100 216 140 226T220 226 300 226 400 226" stroke="#fff" stroke-width="1.4" fill="none" opacity=".5"/>`
      + `<path d="M40 300C120 246 280 244 400 252V300z" fill="${P.c}"/>`
      + piece('r', 220, 290, 112, `url(#${id}c)`, { stroke: '#b89150', sw: 1 }) + `<path d="M220 176V150" stroke="#8a6a3a" stroke-width="2"/><path d="M220 150l18 6-18 6z" fill="${P.b}"/>`
      + `<circle cx="330" cy="272" r="16" fill="#fff"/><path d="M314 272a16 16 0 0 1 32 0z" fill="${P.a}"/><path d="M330 256a16 16 0 0 1 0 32" fill="none" stroke="${P.b}" stroke-width="4"/>`
      + `<path d="M120 90q8-8 16 0 8-8 16 0M170 60q6-6 12 0 6-6 12 0" stroke="#fff" stroke-width="1.6" fill="none" opacity=".7"/>`,
  },
  autumn: {
    c: { c: '#8a3b1e', d: '#5a3a22', e: '#f2c36b' },
    greet: '', glyph: '❧', motion: 'sway', count: 18,
    particles: (P) => [maple(0, 0, 0.85, 10, P.a), maple(0, 0, 0.75, -20, P.b), leaf(0, 0, 0.8, 40, P.c), maple(0, 0, 0.7, 50, P.e)],
    pattern: { w: 110, h: 110, svg: (P) => maple(30, 32, 0.5, -15, P.a, 0.3) + maple(80, 80, 0.4, 25, P.c, 0.35) },
    garland: { w: 120, h: 32, svg: (P) => `<path d="M0 3C40 10 80 10 120 3" stroke="${P.d}" stroke-width="1.6" fill="none"/>` + [14, 38, 62, 86, 110].map((x, i) => maple(x, 12 + (i % 2) * 3, 0.65, (i * 29) % 50 - 25, [P.a, P.b, P.c, P.e, P.a][i])).join('') },
    badge: (P) => maple(12, 12, 0.85, -10, P.a),
    scene: (P, id) => `<defs>${glow(id + 'h', P.a, 0.4)}${vgrad(id + 'n', '#d98a52', P.c)}</defs><ellipse cx="290" cy="150" rx="150" ry="140" fill="url(#${id}h)"/>`
      + `<path d="M330 300C334 240 330 190 320 150M322 190C300 170 280 160 260 156M326 170C346 150 360 130 370 110" stroke="${P.d}" stroke-width="9" fill="none" stroke-linecap="round"/>`
      + [[260, 150], [290, 130], [320, 110], [350, 100], [372, 120], [300, 160], [340, 140], [380, 90], [280, 110], [330, 80], [360, 150]].map(([x, y], i) => maple(x, y, 1.5 + (i % 3) * 0.3, (i * 37) % 70 - 35, [P.a, P.b, P.c, P.e][i % 4])).join('')
      + `<path d="M80 300C160 270 280 272 400 280V300z" fill="${P.c}" opacity=".7"/>`
      + piece('n', 196, 292, 140, `url(#${id}n)`, { stroke: '#5a2a12', sw: 1, detail: '#4a2210' })
      + maple(120, 280, 1.2, 20, P.b) + maple(260, 286, 1, -30, P.a) + maple(140, 120, 1.2, 40, P.e, 0.8) + `<path d="M60 150q40-20 80 0t80 0" stroke="${P.e}" stroke-width="1.2" fill="none" opacity=".5"/>`,
  },
};

export const DESIGN_IDS = Object.keys(DESIGNS);

// ---- picture designs ---------------------------------------------------------------------------------------------
// Every part is optional; what a design leaves out stays vector.
//   left / right  [file, width, height, shown width at 1440px, cut?]  bottom corners (cut: the picture is cut off at its
//                 left edge, so that edge fades out)
//   strip  [file, width, height]  repeating top strip     flakes  files of falling particles     badge  logo ornament
const PHOTO_BASE = new URL('../img/themes/', import.meta.url).href;
const R = 'corner-right.webp';
export const PHOTOS = {
  'new-year': {
    left: ['corner-left.webp', 466, 700, 320, true], right: [R, 338, 482, 232], strip: ['icicles.webp', 644, 104],
    flakes: ['flake1.webp', 'flake2.webp', 'flake3.webp'], badge: 'bauble.webp',
  },
  christmas: { left: ['corner-left.webp', 145, 78, 170], right: [R, 418, 108, 440], badge: 'badge.webp' },
  'valentines-day': { flakes: ['balloon.webp'] },
  navruz: { right: [R, 683, 150, 600] },
  'april-fools': { right: [R, 159, 129, 180], badge: 'badge.webp' },
  'earth-day': { right: [R, 253, 120, 280] },
  'childrens-day': { right: [R, 237, 156, 270] },
  'world-chess-day': { right: [R, 342, 137, 380] },
  'independence-day': { right: [R, 268, 134, 300] },
  'teachers-day': { right: [R, 225, 146, 260] },
  'world-teachers-day': { right: [R, 265, 121, 300] },
  halloween: { right: [R, 225, 137, 260] },
  thanksgiving: { right: [R, 271, 109, 300] },
  'constitution-day': { right: [R, 422, 116, 440] },
};
export const photoUrl = (design, file) => PHOTO_BASE + design + '/' + file;
// every picture file a design uses (for tests and checks)
export const photoFiles = (ph) => [ph.left?.[0], ph.right?.[0], ph.strip?.[0], ph.badge, ...(ph.flakes || [])].filter(Boolean);
const photoImg = (design, [file, w, h, shown, cut], side) =>
  `<img class="sd-ph sd-ph-${side}${cut ? ' sd-cut' : ''}" src="${photoUrl(design, file)}" alt="" width="${w}" height="${h}" style="--w:${shown}" decoding="async" draggable="false">`;
const plainImg = (design, file) => `<img src="${photoUrl(design, file)}" alt="" decoding="async" draggable="false">`;

// Colours for a theme: the two admin colours plus the design's own.
export const palette = (design, a, b) => ({ ...(DESIGNS[design]?.c || {}), a, b });

const svgDoc = (w, h, inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${inner}</svg>`;
export const dataUri = (svg) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

let uid = 0;
// Everything the page needs for one design, as strings: CSS backgrounds (pattern, garland) and inline SVG markup.
export function designArt(design, a, b) {
  const D = DESIGNS[design];
  if (!D) return null;
  const P = palette(design, a, b), id = 'st' + (++uid) + '-';
  const art = {
    P, motion: D.motion, count: D.count, greet: D.greet, glyph: D.glyph,
    pattern: dataUri(svgDoc(D.pattern.w, D.pattern.h, D.pattern.svg(P))), patternSize: `${D.pattern.w}px ${D.pattern.h}px`,
    garland: dataUri(svgDoc(D.garland.w, D.garland.h, D.garland.svg(P))), garlandAlt: D.garland.alt ? dataUri(svgDoc(D.garland.w, D.garland.h, D.garland.alt(P))) : null,
    garlandSize: `${D.garland.w}px ${D.garland.h}px`, garlandH: D.garland.h,
    badge: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${D.badge(P)}</svg>`,
    scene: `<svg viewBox="0 0 400 300" preserveAspectRatio="xMaxYMax meet" aria-hidden="true" focusable="false">${D.scene(P, id)}</svg>`,
    particles: D.particles(P).map((s) => `<svg viewBox="-12 -12 24 24" aria-hidden="true" focusable="false">${s}</svg>`),
    photo: false,
  };
  const ph = PHOTOS[design];
  if (!ph) return art;
  const out = { ...art, photo: !!(ph.left || ph.right) };
  if (out.photo) out.scene = (ph.left ? photoImg(design, ph.left, 'l') : '') + (ph.right ? photoImg(design, ph.right, 'r') : '');
  if (ph.strip) Object.assign(out, { garland: `url("${photoUrl(design, ph.strip[0])}")`, garlandAlt: null, garlandSize: 'auto 100%', garlandH: 64 });
  if (ph.badge) out.badge = plainImg(design, ph.badge);
  // pictured particles, plus two of the design's own
  if (ph.flakes) out.particles = [...ph.flakes.map((f) => plainImg(design, f)), ...art.particles.slice(0, 2)];
  return out;
}

// A self-contained picture of the whole design (background, pattern, garland, illustration) for the admin previews.
export function previewSvg(design, a, b, { dark = true } = {}) {
  const D = DESIGNS[design];
  const bg = dark ? ['#0d1d16', '#08130e'] : ['#f7f2e4', '#efe6cf'];
  if (!D) {
    return `<svg viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>${vgrad('pvn', bg[0], bg[1])}${glow('pvng', a, 0.5)}</defs><rect width="400" height="240" fill="url(#pvn)"/><ellipse cx="200" cy="0" rx="260" ry="160" fill="url(#pvng)"/></svg>`;
  }
  const P = palette(design, a, b), id = 'pv' + (++uid) + '-';
  const ph = PHOTOS[design] || {};
  // corners at the page's proportions (shown width at 1440px → 400px wide preview, a little larger so they read)
  const corner = ([file, w, h, shown], side) => {
    const cw = r2(Math.min(shown * 0.42, 170)), ch = r2(cw * h / w);
    return `<image href="${photoUrl(design, file)}" x="${side === 'l' ? 0 : r2(400 - cw)}" y="${r2(240 - ch)}" width="${cw}" height="${ch}"/>`;
  };
  const sh = 28, sw = ph.strip ? r2(ph.strip[1] * sh / ph.strip[2]) : 0;
  return `<svg viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><defs>${vgrad(id + 'bg', bg[0], bg[1])}${glow(id + 'ga', P.a, 0.45)}${glow(id + 'gb', P.b, 0.32)}`
    + `<pattern id="${id}pt" width="${D.pattern.w}" height="${D.pattern.h}" patternUnits="userSpaceOnUse">${D.pattern.svg(P)}</pattern>`
    + (ph.strip ? `<pattern id="${id}gl" width="${sw}" height="${sh}" patternUnits="userSpaceOnUse"><image href="${photoUrl(design, ph.strip[0])}" width="${sw}" height="${sh}"/></pattern></defs>`
      : `<pattern id="${id}gl" width="${D.garland.w}" height="${D.garland.h}" patternUnits="userSpaceOnUse">${D.garland.svg(P)}${D.garland.alt ? D.garland.alt(P) : ''}</pattern></defs>`)
    + `<rect width="400" height="240" fill="url(#${id}bg)"/><ellipse cx="400" cy="20" rx="260" ry="170" fill="url(#${id}ga)"/><ellipse cx="0" cy="240" rx="230" ry="150" fill="url(#${id}gb)"/>`
    + `<rect width="400" height="240" fill="url(#${id}pt)" opacity=".9"/>`
    + (ph.left || ph.right ? (ph.left ? corner(ph.left, 'l') : '') + (ph.right ? corner(ph.right, 'r') : '') : `<g transform="translate(110 4) scale(.78)">${D.scene(P, id + 's')}</g>`)
    + `<rect width="400" height="${ph.strip ? sh : D.garland.h}" fill="url(#${id}gl)"/></svg>`;
}
