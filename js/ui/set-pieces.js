// Themed chess sets for the seasonal & holiday designs (drawn for this project, no external assets).
// A set is assembled from three independent layers, all configured per theme in js/ui/chess-sets.js:
//   • a silhouette family  – the bodies, collars, base and knight (regal, faceted, slender, ornate, minaret, chunky,
//                            toy, gothic, deco, pebble);
//   • head styles          – pawn head, bishop head, queen crown, king topper and rook battlement;
//   • materials            – white / black body material (glass, metal, wood, marble, ceramic, …) and accent metals,
//                            optionally glazed (a sharp porcelain highlight), with gold trim on the collars and base
//                            and a hand-painted motif (snowflakes, hearts, flowers, harlequin diamonds …) on the body.
// Every piece keeps the 0 0 100 100 box and the baseline of the standard set, so sizes, hit areas, dragging and
// animations are exactly the same as with the standard pieces.

let uid = 0;
const n = (v) => Math.round(v * 100) / 100;
const pt = (p) => `${n(p[0])} ${n(p[1])}`;

// Catmull-Rom through the points (smooth lathe profiles)
function curve(P) {
  let d = '';
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${pt(c1)} ${pt(c2)} ${pt(p2)}`;
  }
  return d;
}
// a turned (symmetric) body from a profile [[y, halfWidth], …] listed top to bottom
export function lathe(prof, smooth) {
  const R = prof.map(([y, w]) => [50 + w, y]);
  const L = [...prof].reverse().map(([y, w]) => [50 - w, y]);
  if (!smooth) return `M${[...R, ...L].map(pt).join(' L')} Z`;
  return `M${pt(R[0])}${curve(R)} L${pt(L[0])}${curve(L)} Z`;
}
const poly = (P) => `M${P.map(pt).join(' L')} Z`;
const mirror = (P) => [...P, ...[...P].reverse().map(([x, y]) => [100 - x, y])];
export const ellipse = (cx, cy, rx, ry) => `M${n(cx - rx)} ${n(cy)} a${n(rx)} ${n(ry)} 0 1 0 ${n(2 * rx)} 0 a${n(rx)} ${n(ry)} 0 1 0 ${n(-2 * rx)} 0 Z`;
export const rrect = (x, y, w, h, r) => `M${n(x + r)} ${n(y)} H${n(x + w - r)} Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + r)} V${n(y + h - r)} Q${n(x + w)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)} H${n(x + r)} Q${n(x)} ${n(y + h)} ${n(x)} ${n(y + h - r)} V${n(y + r)} Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)} Z`;
function starPath(cx, cy, ro, ri, k, rot = -90) {
  const P = [];
  for (let i = 0; i < k * 2; i++) { const a = (rot + i * 180 / k) * Math.PI / 180, r = i % 2 ? ri : ro; P.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return poly(P);
}
const heartPath = (cx, cy, s) => `M${n(cx)} ${n(cy + s * 0.9)} C${n(cx - s * 1.25)} ${n(cy + s * 0.05)} ${n(cx - s * 0.95)} ${n(cy - s * 0.95)} ${n(cx)} ${n(cy - s * 0.35)} C${n(cx + s * 0.95)} ${n(cy - s * 0.95)} ${n(cx + s * 1.25)} ${n(cy + s * 0.05)} ${n(cx)} ${n(cy + s * 0.9)} Z`;
const leafPath = (x, y, len, w, deg) => {
  const a = deg * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
  const tip = [x + ux * len, y + uy * len], m1 = [x + ux * len * 0.5 + px * w, y + uy * len * 0.5 + py * w], m2 = [x + ux * len * 0.5 - px * w, y + uy * len * 0.5 - py * w];
  return `M${pt([x, y])} Q${pt(m1)} ${pt(tip)} Q${pt(m2)} ${pt([x, y])} Z`;
};

// ------------------------------------------------------------------ painted motifs
// One tile of T×T units with a main motif in its middle and a small one on its corners (a staggered, hand-painted
// look). The tile is placed so a main motif sits on the piece's centre line, drawn 1.3× (ms) its size. c = main colour, c2 = second colour,
// e = outline colour.
const T = 24, H = T / 2;
const MOTIFS = {
  lozenge: (c, c2, e) => `<path d="M${H} ${H - 4.6}L${H + 2.8} ${H}L${H} ${H + 4.6}L${H - 2.8} ${H}Z" fill="${c}" stroke="${e}" stroke-width=".45"/><path d="M${H} ${H - 2}L${H + 1.2} ${H}L${H} ${H + 2}L${H - 1.2} ${H}Z" fill="${c2}"/>`
    + corners((x, y) => `<circle cx="${x}" cy="${y}" r="1.1" fill="${c}"/>`),
  snowflake: (c) => {
    let d = '';
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3, ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
      d += `M${H} ${H}L${n(H + ux * 5)} ${n(H + uy * 5)}`;
      const bx = H + ux * 3, by = H + uy * 3;
      d += `M${n(bx)} ${n(by)}L${n(bx + ux * 1.4 + px * 1.3)} ${n(by + uy * 1.4 + py * 1.3)}M${n(bx)} ${n(by)}L${n(bx + ux * 1.4 - px * 1.3)} ${n(by + uy * 1.4 - py * 1.3)}`;
    }
    return `<path d="${d}" stroke="${c}" stroke-width=".8" stroke-linecap="round" fill="none"/>` + corners((x, y) => `<circle cx="${x}" cy="${y}" r=".9" fill="${c}"/>`);
  },
  heart: (c, c2, e) => `<path d="${heartPath(H, H, 3.6)}" fill="${c}" stroke="${e}" stroke-width=".4"/>` + corners((x, y) => `<path d="${heartPath(x, y, 1.6)}" fill="${c2}"/>`),
  flower: (c, c2, e) => {
    let t = `<path d="${leafPath(H, H, 6.2, 1.6, 140)}" fill="${c2}"/><path d="${leafPath(H, H, 6.2, 1.6, 40)}" fill="${c2}"/>`;
    for (let i = 0; i < 5; i++) { const a = (i * 72 - 90) * Math.PI / 180; t += `<circle cx="${n(H + Math.cos(a) * 2)}" cy="${n(H + Math.sin(a) * 2)}" r="1.75" fill="${c}" stroke="${e}" stroke-width=".3"/>`; }
    return t + `<circle cx="${H}" cy="${H}" r="1.1" fill="#ffd84a"/>` + corners((x, y) => `<circle cx="${x}" cy="${y}" r="1" fill="${c}"/>`);
  },
  tulip: (c, c2, e) => `<path d="M${H} ${H + 6}V${H + 1}" stroke="${c2}" stroke-width=".9"/><path d="${leafPath(H, H + 5, 4, 1.1, 230)}" fill="${c2}"/>`
    + `<path d="M${H - 2.6} ${H - 3}L${H - 1.2} ${H - 1.4}L${H} ${H - 3.4}L${H + 1.2} ${H - 1.4}L${H + 2.6} ${H - 3}Q${H + 2.8} ${H + 1.6} ${H} ${H + 1.6}Q${H - 2.8} ${H + 1.6} ${H - 2.6} ${H - 3}Z" fill="${c}" stroke="${e}" stroke-width=".35"/>`
    + corners((x, y) => `<circle cx="${x}" cy="${y}" r=".9" fill="${c}"/>`),
  maple: (c, c2, e) => `<path d="${starPath(H, H - 0.4, 4.4, 1.9, 5)}" fill="${c}" stroke="${e}" stroke-width=".35" stroke-linejoin="round"/><path d="M${H} ${H + 1}V${H + 4.4}" stroke="${e}" stroke-width=".55"/>`
    + corners((x, y) => `<path d="${starPath(x, y, 1.6, 0.7, 5)}" fill="${c2}"/>`),
  holly: (c, c2) => `<path d="${leafPath(H, H, 5.6, 1.8, 200)}" fill="${c2}"/><path d="${leafPath(H, H, 5.6, 1.8, -20)}" fill="${c2}"/>`
    + [[-1, -0.6], [1, -0.6], [0, 0.9]].map(([dx, dy]) => `<circle cx="${n(H + dx)}" cy="${n(H + dy)}" r="1.15" fill="${c}"/>`).join('')
    + corners((x, y) => `<circle cx="${x}" cy="${y}" r=".95" fill="${c}"/>`),
  harlequin: (c) => `<path d="M${H} 0L${T} ${H}L${H} ${T}L0 ${H}Z" fill="${c}"/>`,
  star: (c, c2, e) => `<path d="${starPath(H, H, 4, 1.7, 5)}" fill="${c}" stroke="${e}" stroke-width=".35" stroke-linejoin="round"/>` + corners((x, y) => `<path d="${starPath(x, y, 1.6, 0.7, 5)}" fill="${c2}"/>`),
  crescent: (c, c2) => `<path d="M${H + 1.4} ${H - 4}A4.2 4.2 0 1 0 ${H + 1.4} ${H + 4}A3.3 3.3 0 1 1 ${H + 1.4} ${H - 4}Z" fill="${c}"/><path d="${starPath(H + 2.4, H - 0.4, 1.5, 0.65, 5)}" fill="${c2}"/>`
    + corners((x, y) => `<circle cx="${x}" cy="${y}" r=".8" fill="${c2}"/>`),
  star8: (c, c2, e) => `<path d="${starPath(H, H, 4.2, 2.6, 8, -90)}" fill="${c}" stroke="${e}" stroke-width=".35"/><circle cx="${H}" cy="${H}" r="1.2" fill="${c2}"/>` + corners((x, y) => `<circle cx="${x}" cy="${y}" r=".9" fill="${c}"/>`),
  globe: (c, c2) => `<path d="M3 7C6 3 11 4 12 7S9 13 6 12S1 10 3 7Z" fill="${c2}"/><path d="M14 14C17 11 22 12 22 16S18 21 15 20S12 16 14 14Z" fill="${c2}"/>`
    + `<path d="M0 ${H + 4}C5 ${H + 1} 9 ${H + 7} 14 ${H + 4}S21 ${H + 6} ${T} ${H + 3}" stroke="${c}" stroke-width="1.6" fill="none"/><path d="M0 3C6 0 10 5 16 2S22 1 ${T} 2" stroke="${c}" stroke-width="1.2" fill="none"/>`,
  sun: (c, c2) => { let t = `<circle cx="${H}" cy="${H}" r="2.3" fill="${c}"/>`; for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; t += `<path d="M${n(H + Math.cos(a) * 3.2)} ${n(H + Math.sin(a) * 3.2)}L${n(H + Math.cos(a) * 4.8)} ${n(H + Math.sin(a) * 4.8)}" stroke="${c}" stroke-width=".8" stroke-linecap="round"/>`; }
    return t + corners((x, y) => `<path d="M${x - 1.6} ${y}q.8-.9 1.6 0t1.6 0" stroke="${c2}" stroke-width=".6" fill="none"/>`); },
};
// the small motif on the four corners of a tile (a quarter on each, which joins into one between tiles)
function corners(f) { return [[0, 0], [T, 0], [0, T], [T, T]].map(([x, y]) => f(x, y)).join(''); }

// ------------------------------------------------------------------ materials
const TEX = {
  grain: (c) => `<pattern id="@t" width="11" height="44" patternUnits="userSpaceOnUse"><path d="M2.5 0 C4.5 11 0.5 22 2.5 44 M7.5 0 C5.5 14 9.5 27 7.5 44 M10 0 C9 18 11 30 10 44" stroke="${c}" stroke-width=".7" fill="none"/></pattern>`,
  veins: (c) => `<pattern id="@t" width="46" height="46" patternUnits="userSpaceOnUse"><path d="M-2 12 C10 8 14 22 26 18 S42 6 48 10 M4 46 C10 34 22 38 28 30 S40 28 46 22 M18 0 C20 6 16 10 22 14" stroke="${c}" stroke-width=".8" fill="none"/></pattern>`,
  frost: (c) => `<pattern id="@t" width="13" height="13" patternUnits="userSpaceOnUse"><path d="M3 2 l1 2 M9 7 l2 1 M5 10 l-1 2" stroke="${c}" stroke-width=".6"/><circle cx="10" cy="3" r=".55" fill="${c}"/><circle cx="2" cy="8" r=".45" fill="${c}"/></pattern>`,
  brushed: (c) => `<pattern id="@t" width="3" height="1.6" patternUnits="userSpaceOnUse"><path d="M0 .4 H3" stroke="${c}" stroke-width=".35"/></pattern>`,
  majolica: (c) => `<pattern id="@t" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="7" cy="7" r="1.7" fill="none" stroke="${c}" stroke-width=".7"/><path d="M7 2.6 v1.6 M7 9.8 v1.6 M2.6 7 h1.6 M9.8 7 h1.6" stroke="${c}" stroke-width=".7"/><circle cx="0" cy="0" r="1" fill="${c}"/><circle cx="14" cy="14" r="1" fill="${c}"/></pattern>`,
  speckle: (c) => `<pattern id="@t" width="17" height="17" patternUnits="userSpaceOnUse"><circle cx="3" cy="4" r=".6" fill="${c}"/><circle cx="11" cy="2" r=".4" fill="${c}"/><circle cx="8" cy="10" r=".7" fill="${c}"/><circle cx="15" cy="13" r=".5" fill="${c}"/><circle cx="2" cy="14" r=".4" fill="${c}"/></pattern>`,
  bands: (c) => `<pattern id="@t" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M-4 30 C2 18 12 14 30 10 M-4 22 C4 12 12 8 30 4 M-4 14 C4 6 10 2 30 -2 M6 32 C10 24 18 20 32 18" stroke="${c}" stroke-width="1.2" fill="none"/></pattern>`,
  pearl: () => '', // drawn as an iridescent gradient overlay instead of a pattern
  chalk: (c) => `<pattern id="@t" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="2" cy="3" r=".5" fill="${c}"/><circle cx="7" cy="6" r=".4" fill="${c}"/><circle cx="5" cy="1" r=".3" fill="${c}"/></pattern>`,
};

function defs(id, m, A, A2) {
  const st = (o, c, op) => `<stop offset="${o}" stop-color="${c}"${op != null ? ` stop-opacity="${op}"` : ''}/>`;
  const [hi, mid, sh] = m.c;
  const metal = (k, c) => `<linearGradient id="${id}${k}" x1="0" y1="0" x2="1" y2="1">${st(0, c[0])}${st(0.35, c[1])}${st(0.55, c[0])}${st(0.8, c[2])}${st(1, c[1])}</linearGradient>
    <radialGradient id="${id}${k}r" cx=".35" cy=".3" r=".8">${st(0, '#fff', 0.95)}${st(0.25, c[0])}${st(0.65, c[1])}${st(1, c[2])}</radialGradient>`;
  let tex = '';
  if (m.tex === 'pearl') tex = `<linearGradient id="${id}t" x1="0" y1="0" x2="1" y2="1">${st(0, '#ffd6ec', 0.45)}${st(0.35, '#d6ecff', 0.4)}${st(0.65, '#fff3cf', 0.45)}${st(1, '#e6d6ff', 0.4)}</linearGradient>`;
  else if (m.tex && TEX[m.tex]) tex = TEX[m.tex](m.tc || sh).replace('@t', `${id}t`);
  return `<defs>
    <linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="0">${st(0, sh)}${st(0.26, hi)}${st(0.52, mid)}${st(0.86, sh)}${st(1, mid)}</linearGradient>
    <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="0">${st(0.06, m.g || '#fff', 0)}${st(0.2, m.g || '#fff', m.gs ?? 0.5)}${st(0.34, m.g || '#fff', 0)}${st(0.84, m.g || '#fff', 0)}${st(0.94, m.g || '#fff', (m.gs ?? 0.5) * 0.4)}${st(1, m.g || '#fff', 0)}</linearGradient>
    <linearGradient id="${id}v" x1="0" y1="0" x2="0" y2="1">${st(0, '#fff', 0.16)}${st(0.4, '#fff', 0)}${st(0.72, '#000', 0)}${st(1, '#000', 0.2)}</linearGradient>
    <radialGradient id="${id}r" cx=".36" cy=".3" r=".8">${st(0, m.g || '#fff', Math.min(1, (m.gs ?? 0.5) + 0.35))}${st(0.24, hi)}${st(0.64, mid)}${st(1, sh)}</radialGradient>
    <radialGradient id="${id}g" cx=".5" cy=".5" r=".5">${st(0, '#000', 0.4)}${st(1, '#000', 0)}</radialGradient>
    ${metal('a', A.c)}${metal('c', (A2 || A).c)}${tex}${m.z ? `
    <linearGradient id="${id}z" x1="0" y1="0" x2="1" y2="0">${st(0.13, '#fff', 0)}${st(0.2, '#fff', m.z)}${st(0.24, '#fff', m.z * 0.85)}${st(0.31, '#fff', 0)}${st(0.8, '#fff', 0)}${st(0.88, '#fff', m.z * 0.3)}${st(0.93, '#fff', 0)}</linearGradient>
    <radialGradient id="${id}zr" cx=".33" cy=".28" r=".22">${st(0, '#fff', m.z)}${st(1, '#fff', 0)}</radialGradient>` : ''}${m.motif && MOTIFS[m.motif] ? `
    <pattern id="${id}m" width="${T}" height="${T}" patternUnits="userSpaceOnUse" patternTransform="translate(50 ${m.my ?? 0}) scale(${m.ms ?? 1.3}) translate(${-H} 0)">${MOTIFS[m.motif](m.mc, m.mc2 || m.mc, m.me || m.e)}</pattern>` : ''}
  </defs>`;
}

// ------------------------------------------------------------------ drawing kit for one piece
function kit(id, m, A, A2, fam) {
  const sw = fam.stroke || 1.5;
  const op = m.op ? ` fill-opacity="${m.op}"` : '';
  const texFill = m.tex && (m.tex === 'pearl' || TEX[m.tex]) ? `url(#${id}t)` : null;
  const motif = m.motif && MOTIFS[m.motif] ? (d) => `<path d="${d}" fill="url(#${id}m)"${m.mo ? ` opacity="${m.mo}"` : ''}/>` : () => '';
  const glaze = m.z ? (d, k = 'z') => `<path d="${d}" fill="url(#${id}${k})"/>` : () => '';
  const P = {
    m, A, A2: A2 || A, fam,
    body: (d) => `<path d="${d}" fill="url(#${id}b)"${op} stroke="${m.e}" stroke-width="${sw}" stroke-linejoin="round"/>`
      + (texFill ? `<path d="${d}" fill="${texFill}"${m.to ? ` opacity="${m.to}"` : ''}/>` : '')
      + motif(d) + `<path d="${d}" fill="url(#${id}v)"/><path d="${d}" fill="url(#${id}s)"/>` + glaze(d),
    round: (d) => `<path d="${d}" fill="url(#${id}r)"${op} stroke="${m.e}" stroke-width="${sw}" stroke-linejoin="round"/>`
      + (texFill ? `<path d="${d}" fill="${texFill}"${m.to ? ` opacity="${m.to}"` : ''}/>` : '') + motif(d) + glaze(d, 'zr'),
    ball: (cx, cy, r) => P.round(ellipse(cx, cy, r, r)),
    acc: (d, k = 'a') => `<path d="${d}" fill="url(#${id}${k})" stroke="${(k === 'c' ? P.A2 : A).e}" stroke-width="${Math.max(0.9, sw - 0.5)}" stroke-linejoin="round"/>`,
    acc2: (d) => P.acc(d, 'c'),
    aball: (cx, cy, r, k = 'a') => `<path d="${ellipse(cx, cy, r, r)}" fill="url(#${id}${k}r)" stroke="${(k === 'c' ? P.A2 : A).e}" stroke-width=".9"/>`,
    line: (d, w = 1.5, c = m.d, o = 1) => `<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ''}/>`,
    gloss: (d, w = 1.1, o = 0.7) => P.line(d, w, m.g || '#fff', o),
    shadow: () => `<ellipse cx="50" cy="90.6" rx="31" ry="3.4" fill="url(#${id}g)"/>`,
    lathe: (prof) => P.body(lathe(prof, fam.smooth !== false)),
  };
  P.collar = (y, hw, h) => COLLARS[fam.collar](P, y, hw, h);
  return P;
}

// ------------------------------------------------------------------ collars (the rings between parts)
const lens = (y, hw, h) => { const k = hw * 0.36; return `M${n(50 - hw)} ${n(y)} Q50 ${n(y + k)} ${n(50 + hw)} ${n(y)} V${n(y + h)} Q50 ${n(y + h + k)} ${n(50 - hw)} ${n(y + h)} Z`; };
const COLLARS = {
  lens: (P, y, hw, h) => P.body(lens(y, hw, h)),
  regal: (P, y, hw, h) => P.body(lens(y, hw, h)) + P.line(`M${n(50 - hw + 1.5)} ${n(y + h * 0.55)} Q50 ${n(y + h * 0.55 + hw * 0.34)} ${n(50 + hw - 1.5)} ${n(y + h * 0.55)}`, 1.1, P.A.c[1]),
  facet: (P, y, hw, h) => P.body(poly([[50 - hw, y + h / 2], [50 - hw * 0.8, y], [50 + hw * 0.8, y], [50 + hw, y + h / 2], [50 + hw * 0.8, y + h], [50 - hw * 0.8, y + h]])) + P.gloss(`M${n(50 - hw * 0.8)} ${n(y + h / 2)} H${n(50 + hw * 0.8)}`, 0.8, 0.6),
  thin: (P, y, hw, h) => P.body(rrect(50 - hw, y, hw * 2, h, h / 2)),
  beads: (P, y, hw, h) => {
    let s = P.body(rrect(50 - hw, y, hw * 2, h, h / 2));
    const k = Math.max(3, Math.round(hw / 3.4));
    for (let i = 0; i < k; i++) s += P.aball(50 - hw + 2.4 + i * (hw * 2 - 4.8) / (k - 1), y - 0.6, 1.35);
    return s;
  },
  banded: (P, y, hw, h) => P.body(lens(y, hw, h)) + P.acc(rrect(50 - hw * 0.86, y + h * 0.38, hw * 1.72, Math.max(1.3, h * 0.3), 0.6)),
  block: (P, y, hw, h) => P.body(poly([[50 - hw, y + 1.2], [50 - hw + 1.2, y], [50 + hw - 1.2, y], [50 + hw, y + 1.2], [50 + hw, y + h - 1.2], [50 + hw - 1.2, y + h], [50 - hw + 1.2, y + h], [50 - hw, y + h - 1.2]])) + P.line(`M${n(50 - hw + 2)} ${n(y + h / 2)} H${n(50 + hw - 2)}`, 0.8, P.m.d, 0.6),
  pill: (P, y, hw, h) => P.body(rrect(50 - hw, y, hw * 2, h, h / 2)) + P.gloss(`M${n(50 - hw + h / 2)} ${n(y + 1.3)} H${n(50 + hw * 0.2)}`, 1.1, 0.75),
  spike: (P, y, hw, h) => {
    const k = 5, w = hw * 2 / k; let d = `M${n(50 - hw)} ${n(y)} H${n(50 + hw)} V${n(y + h * 0.55)}`;
    for (let i = k - 1; i >= 0; i--) d += ` L${n(50 - hw + w * i + w / 2)} ${n(y + h * 1.25)} L${n(50 - hw + w * i)} ${n(y + h * 0.55)}`;
    return P.body(d + ' Z');
  },
  step: (P, y, hw, h) => P.body(`M${n(50 - hw)} ${n(y + h)} V${n(y + h * 0.45)} H${n(50 - hw * 0.82)} V${n(y)} H${n(50 + hw * 0.82)} V${n(y + h * 0.45)} H${n(50 + hw)} V${n(y + h)} Z`) + P.acc(rrect(50 - hw * 0.82, y + h * 0.18, hw * 1.64, 0.9, 0.3)),
  stone: (P, y, hw, h) => P.round(ellipse(50, y + h / 2, hw, h / 2 + 0.6)),
};

// ------------------------------------------------------------------ bases
const BASES = {
  tiered: (P) => P.shadow() + P.body('M22.5 90 Q21 88.6 21.6 86.2 Q22.4 83.6 26.5 83 H73.5 Q77.6 83.6 78.4 86.2 Q79 88.6 77.5 90 z') + P.body('M26.5 83.2 Q26.5 80.4 30.5 79.8 H69.5 Q73.5 80.4 73.5 83.2 z') + P.acc(rrect(24, 85.2, 52, 1.5, 0.7)),
  facet: (P) => P.shadow() + P.body(poly([[21, 90], [23, 84.5], [30, 80], [70, 80], [77, 84.5], [79, 90]])) + P.gloss('M30 80.6 L36 89.4 M70 80.6 L64 89.4 M23.4 84.6 H76.6', 0.8, 0.55),
  disk: (P) => P.shadow() + P.body(rrect(23, 85, 54, 5.4, 2.7)) + P.body('M33 85.2 C38 83.6 42 81 44 78.5 H56 C58 81 62 83.6 67 85.2 Z'),
  beaded: (P) => {
    let s = P.shadow() + P.body(rrect(22, 85, 56, 5.6, 2.8));
    for (let x = 27; x <= 73; x += 4.6) s += P.aball(x, 84.2, 1.3);
    return s + P.body(rrect(27.5, 79.4, 45, 4.4, 2.2));
  },
  minaret: (P) => {
    let s = P.shadow() + P.body(poly([[22, 90], [22, 86], [25, 83.6], [75, 83.6], [78, 86], [78, 90]])) + P.acc(rrect(23.5, 86.2, 53, 1.4, 0.6));
    s += P.body(rrect(28.5, 79.4, 43, 4.6, 1));
    for (let x = 32; x <= 68; x += 6) s += P.line(`M${x - 2.2} 84 Q${x} 81.4 ${x + 2.2} 84`, 0.8, P.A.c[1]);
    return s;
  },
  plinth: (P) => P.shadow() + P.body(poly([[20.5, 90.5], [20.5, 84], [23.5, 81.5], [76.5, 81.5], [79.5, 84], [79.5, 90.5]])) + P.line('M23 86.2 H77', 0.9, P.m.d, 0.55) + P.body(poly([[28.5, 81.8], [28.5, 79.2], [30, 77.8], [70, 77.8], [71.5, 79.2], [71.5, 81.8]])),
  pill: (P) => P.shadow() + P.body(rrect(21.5, 79.5, 57, 11, 5.5)) + P.gloss('M27 82 H60', 1.4, 0.7),
  spiked: (P) => P.shadow() + P.body('M24 82 H76 L78 88 L74 91 L70 88 L64 91 L58 88 L50 91.4 L42 88 L36 91 L30 88 L26 91 L22 88 Z') + P.body(rrect(30, 78.4, 40, 4, 0.8)),
  stepped: (P) => P.shadow() + P.body('M22 90.5 V86.8 H78 V90.5 Z') + P.body('M26 86.8 V83.2 H74 V86.8 Z') + P.body('M30.5 83.2 V79.6 H69.5 V83.2 Z') + P.acc(rrect(26, 86.1, 48, 1.2, 0.4)),
  pebble: (P) => P.shadow() + P.round(ellipse(50, 85.8, 27.5, 5.2)) + P.round(ellipse(50, 80.6, 19.5, 3.8)),
};

// ------------------------------------------------------------------ pawn heads (cx 50, cy, r)
const PAWN = {
  ball: (P, cy, r) => P.ball(50, cy, r),
  crystal: (P, cy, r) => P.body(poly([[50, cy - r * 1.3], [50 + r, cy - r * 0.2], [50 + r * 0.72, cy + r * 0.85], [50 - r * 0.72, cy + r * 0.85], [50 - r, cy - r * 0.2]]))
    + P.gloss(`M50 ${n(cy - r * 1.3)} L${n(50 - r * 0.35)} ${n(cy - r * 0.1)} L50 ${n(cy + r * 0.85)} L${n(50 + r * 0.35)} ${n(cy - r * 0.1)} Z M${n(50 - r)} ${n(cy - r * 0.2)} L${n(50 - r * 0.35)} ${n(cy - r * 0.1)} M${n(50 + r)} ${n(cy - r * 0.2)} L${n(50 + r * 0.35)} ${n(cy - r * 0.1)}`, 0.8, 0.75),
  gem: (P, cy, r) => {
    const H = []; for (let i = 0; i < 6; i++) { const a = (i * 60) * Math.PI / 180; H.push([50 + r * Math.cos(a), cy + r * 0.92 * Math.sin(a)]); }
    const I = H.map(([x, y]) => [50 + (x - 50) * 0.5, cy + (y - cy) * 0.5]);
    return P.body(poly(H)) + P.gloss(`${poly(I)} ${H.map((p, i) => `M${pt(p)} L${pt(I[i])}`).join(' ')}`, 0.7, 0.6);
  },
  bud: (P, cy, r) => P.body(`M50 ${n(cy - r * 1.45)} C${n(50 + r * 0.95)} ${n(cy - r * 0.6)} ${n(50 + r * 1.05)} ${n(cy + r * 0.55)} 50 ${n(cy + r * 0.95)} C${n(50 - r * 1.05)} ${n(cy + r * 0.55)} ${n(50 - r * 0.95)} ${n(cy - r * 0.6)} 50 ${n(cy - r * 1.45)} Z`)
    + P.line(`M50 ${n(cy - r * 1.2)} C${n(50 + r * 0.25)} ${n(cy - r * 0.4)} ${n(50 + r * 0.2)} ${n(cy + r * 0.4)} 50 ${n(cy + r * 0.9)}`, 1, P.m.d, 0.6)
    + P.acc2(leafPath(50, cy + r * 0.95, r * 1.2, r * 0.32, 200)) + P.acc2(leafPath(50, cy + r * 0.95, r * 1.2, r * 0.32, -20)),
  rose: (P, cy, r) => P.ball(50, cy, r) + P.line(`M${n(50 - r * 0.15)} ${n(cy - r * 0.1)} a${n(r * 0.3)} ${n(r * 0.28)} 0 1 1 ${n(r * 0.42)} ${n(r * 0.2)} a${n(r * 0.55)} ${n(r * 0.5)} 0 1 1 ${n(-r * 0.95)} ${n(-r * 0.35)} M${n(50 - r * 0.85)} ${n(cy + r * 0.25)} Q50 ${n(cy + r * 0.95)} ${n(50 + r * 0.85)} ${n(cy + r * 0.25)}`, 1.1, P.m.d, 0.85),
  bauble: (P, cy, r) => P.ball(50, cy + 1, r) + P.line(`M${n(50 - r * 0.95)} ${n(cy + 2)} Q50 ${n(cy + 2 + r * 0.55)} ${n(50 + r * 0.95)} ${n(cy + 2)}`, 1.8, P.A.c[1]) + P.acc(rrect(50 - r * 0.34, cy - r - 2.6, r * 0.68, 3.8, 0.8)) + `<circle cx="50" cy="${n(cy - r - 4.4)}" r="1.9" fill="none" stroke="${P.A.c[1]}" stroke-width="1.3"/>`,
  pomegranate: (P, cy, r) => P.body(poly([[50 - r * 0.42, cy - r * 0.8], [50 - r * 0.55, cy - r * 1.4], [50 - r * 0.2, cy - r * 1.08], [50, cy - r * 1.5], [50 + r * 0.2, cy - r * 1.08], [50 + r * 0.55, cy - r * 1.4], [50 + r * 0.42, cy - r * 0.8]])) + P.ball(50, cy, r) + P.line(`M${n(50 - r * 0.5)} ${n(cy + r * 0.3)} Q50 ${n(cy + r * 0.75)} ${n(50 + r * 0.5)} ${n(cy + r * 0.3)}`, 0.9, P.m.d, 0.6),
  lantern: (P, cy, r) => P.acc(`M${n(50 - r * 0.62)} ${n(cy - r * 0.85)} Q50 ${n(cy - r * 1.7)} ${n(50 + r * 0.62)} ${n(cy - r * 0.85)} Z`) + P.aball(50, cy - r * 1.62, 1.5)
    + P.body(poly([[50 - r * 0.62, cy - r * 0.85], [50 + r * 0.62, cy - r * 0.85], [50 + r * 0.95, cy], [50 + r * 0.62, cy + r * 0.88], [50 - r * 0.62, cy + r * 0.88], [50 - r * 0.95, cy]]))
    + P.line(`M50 ${n(cy - r * 0.8)} V${n(cy + r * 0.82)} M${n(50 - r * 0.42)} ${n(cy - r * 0.6)} Q${n(50 - r * 0.62)} ${n(cy)} ${n(50 - r * 0.42)} ${n(cy + r * 0.6)} M${n(50 + r * 0.42)} ${n(cy - r * 0.6)} Q${n(50 + r * 0.62)} ${n(cy)} ${n(50 + r * 0.42)} ${n(cy + r * 0.6)}`, 1, P.A.c[1]),
  dome: (P, cy, r) => P.body(`M50 ${n(cy - r * 1.55)} C${n(50 + r * 0.18)} ${n(cy - r * 1.1)} ${n(50 + r * 1.12)} ${n(cy - r * 0.62)} ${n(50 + r)} ${n(cy + r * 0.2)} C${n(50 + r * 0.95)} ${n(cy + r * 0.72)} ${n(50 + r * 0.5)} ${n(cy + r * 0.92)} 50 ${n(cy + r * 0.92)} C${n(50 - r * 0.5)} ${n(cy + r * 0.92)} ${n(50 - r * 0.95)} ${n(cy + r * 0.72)} ${n(50 - r)} ${n(cy + r * 0.2)} C${n(50 - r * 1.12)} ${n(cy - r * 0.62)} ${n(50 - r * 0.18)} ${n(cy - r * 1.1)} 50 ${n(cy - r * 1.55)} Z`)
    + P.gloss(`M${n(50 - r * 0.55)} ${n(cy - r * 0.35)} Q${n(50 - r * 0.6)} ${n(cy + r * 0.3)} ${n(50 - r * 0.3)} ${n(cy + r * 0.6)}`, 1.1, 0.6) + P.aball(50, cy - r * 1.62, 1.6),
  amber: (P, cy, r) => P.ball(50, cy, r) + P.acc(ellipse(50, cy + r * 0.1, r * 0.42, r * 0.5)) + `<ellipse cx="${n(50 - r * 0.12)}" cy="${n(cy - r * 0.12)}" rx="${n(r * 0.12)}" ry="${n(r * 0.18)}" fill="#fff" opacity=".8"/>`,
  drop: (P, cy, r) => P.body(`M50 ${n(cy - r * 1.5)} C${n(50 + r * 0.5)} ${n(cy - r * 0.8)} ${n(50 + r * 1.05)} ${n(cy - r * 0.1)} ${n(50 + r)} ${n(cy + r * 0.35)} C${n(50 + r * 0.9)} ${n(cy + r * 0.95)} ${n(50 - r * 0.9)} ${n(cy + r * 0.95)} ${n(50 - r)} ${n(cy + r * 0.35)} C${n(50 - r * 1.05)} ${n(cy - r * 0.1)} ${n(50 - r * 0.5)} ${n(cy - r * 0.8)} 50 ${n(cy - r * 1.5)} Z`) + P.acc(rrect(50 - r * 0.7, cy + r * 0.72, r * 1.4, 2, 0.8)),
  disc: (P, cy, r) => P.ball(50, cy - r * 0.1, r * 0.92) + P.acc(rrect(50 - r * 1.2, cy + r * 0.72, r * 2.4, 2.6, 0.8)),
  pearl: (P, cy, r) => P.ball(50, cy, r) + `<ellipse cx="${n(50 - r * 0.32)}" cy="${n(cy - r * 0.38)}" rx="${n(r * 0.28)}" ry="${n(r * 0.18)}" fill="#fff" opacity=".75"/>` + P.acc(rrect(50 - r * 0.75, cy + r * 0.78, r * 1.5, 2.2, 1.1)),
  bell: (P, cy, r) => P.ball(50, cy, r) + P.line(`M50 ${n(cy - r)} V${n(cy - r - 2.2)}`, 1.4, P.A.e) + P.aball(50, cy - r - 3.8, 2.6) + P.line(`M${n(50 - r * 0.7)} ${n(cy + r * 0.15)} Q50 ${n(cy + r * 0.6)} ${n(50 + r * 0.7)} ${n(cy + r * 0.15)}`, 1.2, P.m.d, 0.7),
  pumpkin: (P, cy, r) => P.acc2(`M49 ${n(cy - r * 0.8)} C48.6 ${n(cy - r * 1.25)} 50.5 ${n(cy - r * 1.5)} 53 ${n(cy - r * 1.55)} L53.4 ${n(cy - r * 1.3)} C51.8 ${n(cy - r * 1.2)} 51.4 ${n(cy - r)} 51.4 ${n(cy - r * 0.8)} Z`)
    + P.body(ellipse(50, cy, r * 1.22, r * 0.9)) + P.line(`M50 ${n(cy - r * 0.86)} V${n(cy + r * 0.86)} M${n(50 - r * 0.55)} ${n(cy - r * 0.82)} Q${n(50 - r * 0.85)} ${n(cy)} ${n(50 - r * 0.55)} ${n(cy + r * 0.82)} M${n(50 + r * 0.55)} ${n(cy - r * 0.82)} Q${n(50 + r * 0.85)} ${n(cy)} ${n(50 + r * 0.55)} ${n(cy + r * 0.82)}`, 0.9, P.m.d, 0.55)
    + `<path d="M${n(50 - r * 0.62)} ${n(cy - r * 0.05)} l${n(r * 0.22)} ${n(-r * 0.32)} l${n(r * 0.22)} ${n(r * 0.32)} Z M${n(50 + r * 0.18)} ${n(cy - r * 0.05)} l${n(r * 0.22)} ${n(-r * 0.32)} l${n(r * 0.22)} ${n(r * 0.32)} Z M${n(50 - r * 0.5)} ${n(cy + r * 0.3)} Q50 ${n(cy + r * 0.62)} ${n(50 + r * 0.5)} ${n(cy + r * 0.3)} Q50 ${n(cy + r * 0.42)} ${n(50 - r * 0.5)} ${n(cy + r * 0.3)} Z" fill="${P.m.d}"/>`,
  pebble: (P, cy, r) => P.round(ellipse(50, cy, r * 1.15, r * 0.82)),
  acorn: (P, cy, r) => P.body(`M${n(50 - r * 0.82)} ${n(cy - r * 0.05)} C${n(50 - r * 0.88)} ${n(cy + r * 0.75)} ${n(50 - r * 0.3)} ${n(cy + r * 1.12)} 50 ${n(cy + r * 1.22)} C${n(50 + r * 0.3)} ${n(cy + r * 1.12)} ${n(50 + r * 0.88)} ${n(cy + r * 0.75)} ${n(50 + r * 0.82)} ${n(cy - r * 0.05)} Z`)
    + P.acc(`M${n(50 - r * 1.02)} ${n(cy + r * 0.05)} C${n(50 - r * 1.08)} ${n(cy - r * 0.95)} ${n(50 + r * 1.08)} ${n(cy - r * 0.95)} ${n(50 + r * 1.02)} ${n(cy + r * 0.05)} Q50 ${n(cy + r * 0.3)} ${n(50 - r * 1.02)} ${n(cy + r * 0.05)} Z`)
    + P.line(`M${n(50 - r * 0.7)} ${n(cy - r * 0.35)} L${n(50 - r * 0.3)} ${n(cy)} M${n(50 - r * 0.25)} ${n(cy - r * 0.6)} L${n(50 + r * 0.2)} ${n(cy - r * 0.1)} M${n(50 + r * 0.25)} ${n(cy - r * 0.6)} L${n(50 + r * 0.65)} ${n(cy - r * 0.15)}`, 0.8, P.A.e, 0.6)
    + P.acc(rrect(49, cy - r * 0.95 - 2.6, 2, 3, 0.8)),
};

// ------------------------------------------------------------------ bishop heads (bottom yb, top yt, half width hw)
function slit(P, yt, h, hw) { return P.line(`M${n(50 - hw * 0.22)} ${n(yt + h * 0.32)} L${n(50 + hw * 0.5)} ${n(yt + h * 0.6)}`, 2.3, P.m.d) + P.gloss(`M${n(50 - hw * 0.12)} ${n(yt + h * 0.29)} L${n(50 + hw * 0.58)} ${n(yt + h * 0.56)}`, 0.9, 0.6); }
const BISHOP = {
  mitre: (P, yb, yt, hw) => { const r = hw * 0.3, t = yt + r * 1.7, h = yb - t;
    return P.body(`M50 ${n(t)} C${n(50 + hw)} ${n(t + h * 0.22)} ${n(50 + hw * 1.12)} ${n(t + h * 0.6)} ${n(50 + hw * 0.78)} ${n(t + h * 0.86)} Q${n(50 + hw * 0.62)} ${n(yb)} ${n(50 + hw * 0.55)} ${n(yb)} H${n(50 - hw * 0.55)} Q${n(50 - hw * 0.62)} ${n(yb)} ${n(50 - hw * 0.78)} ${n(t + h * 0.86)} C${n(50 - hw * 1.12)} ${n(t + h * 0.6)} ${n(50 - hw)} ${n(t + h * 0.22)} 50 ${n(t)} Z`) + slit(P, t, h, hw) + P.ball(50, yt + r, r); },
  teardrop: (P, yb, yt, hw) => { const r = hw * 0.26, t = yt + r * 1.6, h = yb - t;
    return P.body(`M50 ${n(t)} C${n(50 + hw * 0.7)} ${n(t + h * 0.32)} ${n(50 + hw * 1.08)} ${n(yb - h * 0.4)} ${n(50 + hw * 0.72)} ${n(yb)} H${n(50 - hw * 0.72)} C${n(50 - hw * 1.08)} ${n(yb - h * 0.4)} ${n(50 - hw * 0.7)} ${n(t + h * 0.32)} 50 ${n(t)} Z`) + P.line(`M${n(50 - hw * 0.1)} ${n(t + h * 0.3)} C${n(50 + hw * 0.3)} ${n(t + h * 0.42)} ${n(50 + hw * 0.45)} ${n(t + h * 0.55)} ${n(50 + hw * 0.55)} ${n(t + h * 0.7)}`, 2, P.m.d) + P.ball(50, yt + r, r); },
  gem: (P, yb, yt, hw) => { const h = yb - yt;
    return P.body(poly([[50, yt], [50 + hw, yt + h * 0.55], [50 + hw * 0.58, yb], [50 - hw * 0.58, yb], [50 - hw, yt + h * 0.55]])) + P.gloss(`M50 ${n(yt)} L${n(50 - hw * 0.35)} ${n(yt + h * 0.55)} L50 ${n(yb)} L${n(50 + hw * 0.35)} ${n(yt + h * 0.55)} Z M${n(50 - hw)} ${n(yt + h * 0.55)} H${n(50 + hw)}`, 0.8, 0.7) + P.line(`M${n(50 + hw * 0.1)} ${n(yt + h * 0.3)} L${n(50 + hw * 0.55)} ${n(yt + h * 0.5)}`, 1.8, P.m.d); },
  pencil: (P, yb, yt, hw) => { const h = yb - yt, s = yt + h * 0.6;
    return P.body(poly([[50, yt], [50 + hw * 0.85, s], [50 + hw * 0.85, yb], [50 - hw * 0.85, yb], [50 - hw * 0.85, s]]))
      + `<path d="M50 ${n(yt)} L${n(50 + hw * 0.22)} ${n(yt + h * 0.16)} L${n(50 - hw * 0.22)} ${n(yt + h * 0.16)} Z" fill="${P.m.d}"/>`
      + P.line(`M${n(50 - hw * 0.85)} ${n(s)} Q${n(50 - hw * 0.57)} ${n(s - 2.2)} ${n(50 - hw * 0.28)} ${n(s)} Q50 ${n(s - 2.2)} ${n(50 + hw * 0.28)} ${n(s)} Q${n(50 + hw * 0.57)} ${n(s - 2.2)} ${n(50 + hw * 0.85)} ${n(s)} M${n(50 - hw * 0.28)} ${n(s)} V${n(yb)} M${n(50 + hw * 0.28)} ${n(s)} V${n(yb)}`, 0.9, P.m.d, 0.7)
      + P.acc(rrect(50 - hw * 0.85, yb - 4, hw * 1.7, 2.4, 0.4)); },
  leaf: (P, yb, yt, hw) => { const h = yb - yt;
    let s = P.body(`M50 ${n(yt)} C${n(50 + hw * 1.15)} ${n(yt + h * 0.35)} ${n(50 + hw * 0.95)} ${n(yb - h * 0.08)} 50 ${n(yb)} C${n(50 - hw * 0.95)} ${n(yb - h * 0.08)} ${n(50 - hw * 1.15)} ${n(yt + h * 0.35)} 50 ${n(yt)} Z`);
    s += P.line(`M50 ${n(yt + h * 0.12)} V${n(yb - 1)}`, 1.1, P.m.d, 0.8);
    for (const f of [0.35, 0.52, 0.69]) s += P.line(`M50 ${n(yt + h * (f + 0.12))} L${n(50 - hw * 0.55)} ${n(yt + h * f)} M50 ${n(yt + h * (f + 0.12))} L${n(50 + hw * 0.55)} ${n(yt + h * f)}`, 0.8, P.m.d, 0.6);
    return s; },
  flame: (P, yb, yt, hw) => { const h = yb - yt;
    const f = (k, dy) => `M50 ${n(yt + dy)} C${n(50 + hw * 0.3 * k)} ${n(yt + dy + h * 0.25 * k)} ${n(50 + hw * k)} ${n(yt + dy + h * 0.45 * k)} ${n(50 + hw * 0.85 * k)} ${n(yb - h * 0.2 * k)} C${n(50 + hw * 0.75 * k)} ${n(yb)} ${n(50 + hw * 0.3 * k)} ${n(yb)} 50 ${n(yb)} C${n(50 - hw * 0.3 * k)} ${n(yb)} ${n(50 - hw * 0.75 * k)} ${n(yb)} ${n(50 - hw * 0.85 * k)} ${n(yb - h * 0.2 * k)} C${n(50 - hw * k)} ${n(yt + dy + h * 0.45 * k)} ${n(50 - hw * 0.3 * k)} ${n(yt + dy + h * 0.25 * k)} 50 ${n(yt + dy)} Z`;
    return P.body(f(1, 0)) + P.acc(f(0.45, h * 0.42)) + P.line(`M${n(50 - hw * 0.05)} ${n(yt + h * 0.3)} L${n(50 + hw * 0.45)} ${n(yt + h * 0.48)}`, 1.8, P.m.d); },
  dome: (P, yb, yt, hw) => { const h = yb - yt, t = yt + 4.5;
    return P.line(`M50 ${n(yt + 1.4)} V${n(t + 2)}`, 1.4, P.A.e) + P.aball(50, yt + 1.6, 1.7)
      + P.body(`M50 ${n(t)} C${n(50 + hw * 0.2)} ${n(t + h * 0.22)} ${n(50 + hw * 1.1)} ${n(t + h * 0.42)} ${n(50 + hw * 0.95)} ${n(t + h * 0.68)} C${n(50 + hw * 0.88)} ${n(yb - 1)} ${n(50 + hw * 0.55)} ${n(yb)} 50 ${n(yb)} C${n(50 - hw * 0.55)} ${n(yb)} ${n(50 - hw * 0.88)} ${n(yb - 1)} ${n(50 - hw * 0.95)} ${n(t + h * 0.68)} C${n(50 - hw * 1.1)} ${n(t + h * 0.42)} ${n(50 - hw * 0.2)} ${n(t + h * 0.22)} 50 ${n(t)} Z`)
      + P.line(`M${n(50 - hw * 0.15)} ${n(t + h * 0.3)} L${n(50 + hw * 0.5)} ${n(t + h * 0.55)}`, 2, P.m.d) + P.acc(rrect(50 - hw * 0.72, yb - 3.2, hw * 1.44, 1.8, 0.8)); },
  deco: (P, yb, yt, hw) => { const h = yb - yt, cy = yt + h * 0.55;
    return P.acc(`M${n(50 - hw * 0.5)} ${n(yt + h * 0.16)} A${n(hw * 0.5)} ${n(h * 0.16)} 0 0 1 ${n(50 + hw * 0.5)} ${n(yt + h * 0.16)} Z`)
      + P.body(ellipse(50, cy, hw * 0.8, h * 0.42)) + P.line(`M${n(50 + hw * 0.05)} ${n(cy - h * 0.25)} L${n(50 + hw * 0.6)} ${n(cy - h * 0.02)}`, 2.6, P.m.d)
      + P.line(`M${n(50 - hw * 0.45)} ${n(cy - h * 0.2)} V${n(cy + h * 0.25)}`, 0.9, P.A.c[1]); },
  bud: (P, yb, yt, hw) => { const h = yb - yt;
    return P.body(`M50 ${n(yt)} C${n(50 + hw * 0.7)} ${n(yt + h * 0.25)} ${n(50 + hw * 1.05)} ${n(yt + h * 0.62)} ${n(50 + hw * 0.62)} ${n(yb)} H${n(50 - hw * 0.62)} C${n(50 - hw * 1.05)} ${n(yt + h * 0.62)} ${n(50 - hw * 0.7)} ${n(yt + h * 0.25)} 50 ${n(yt)} Z`)
      + P.line(`M50 ${n(yt + h * 0.1)} C${n(50 + hw * 0.4)} ${n(yt + h * 0.4)} ${n(50 + hw * 0.35)} ${n(yt + h * 0.7)} ${n(50 + hw * 0.1)} ${n(yb)}`, 1.6, P.m.d)
      + P.acc2(leafPath(50, yb, h * 0.42, hw * 0.25, 205)) + P.acc2(leafPath(50, yb, h * 0.42, hw * 0.25, -25)); },
  swirl: (P, yb, yt, hw) => { const h = yb - yt, r = Math.min(hw * 0.95, h * 0.42), cy = yt + r + 3;
    return P.line(`M50 ${n(cy + r)} V${n(yb)}`, 3.4, P.m.e) + P.line(`M50 ${n(cy + r)} V${n(yb)}`, 2, P.m.c[1])
      + P.ball(50, cy, r) + P.line(`M50 ${n(cy)} m0 0 a${n(r * 0.18)} ${n(r * 0.18)} 0 1 1 ${n(r * 0.3)} ${n(r * 0.1)} a${n(r * 0.42)} ${n(r * 0.42)} 0 1 1 ${n(-r * 0.75)} ${n(-r * 0.28)} a${n(r * 0.7)} ${n(r * 0.7)} 0 1 1 ${n(r * 1.2)} ${n(r * 0.42)}`, 2.2, P.A.c[1])
      + P.aball(50, cy - r - 1.6, 1.8); },
  hood: (P, yb, yt, hw) => { const h = yb - yt;
    return P.body(`M50 ${n(yt)} C${n(50 + hw * 0.35)} ${n(yt + h * 0.3)} ${n(50 + hw * 1.05)} ${n(yt + h * 0.45)} ${n(50 + hw * 0.92)} ${n(yb)} H${n(50 - hw * 0.92)} C${n(50 - hw * 1.05)} ${n(yt + h * 0.45)} ${n(50 - hw * 0.35)} ${n(yt + h * 0.3)} 50 ${n(yt)} Z`)
      + `<path d="M50 ${n(yt + h * 0.36)} C${n(50 + hw * 0.5)} ${n(yt + h * 0.45)} ${n(50 + hw * 0.55)} ${n(yt + h * 0.7)} ${n(50 + hw * 0.5)} ${n(yb - h * 0.12)} H${n(50 - hw * 0.5)} C${n(50 - hw * 0.55)} ${n(yt + h * 0.7)} ${n(50 - hw * 0.5)} ${n(yt + h * 0.45)} 50 ${n(yt + h * 0.36)} Z" fill="${P.m.e}" opacity=".85"/>`
      + P.aball(50 - hw * 0.2, yt + h * 0.6, 1.3) + P.aball(50 + hw * 0.2, yt + h * 0.6, 1.3); },
  river: (P, yb, yt, hw) => { const h = yb - yt, r = hw * 0.32; // a tall river stone with a groove, topped by a pebble
    return P.round(ellipse(50, yt + r * 2 + (h - r * 2) / 2, hw * 0.82, (h - r * 2) / 2)) + P.line(`M${n(50 - hw * 0.1)} ${n(yt + r * 2 + h * 0.18)} Q${n(50 + hw * 0.35)} ${n(yt + r * 2 + h * 0.26)} ${n(50 + hw * 0.55)} ${n(yt + r * 2 + h * 0.4)}`, 1.8, P.m.d) + P.round(ellipse(50, yt + r + 0.6, r * 1.2, r)); },
  wheat: (P, yb, yt, hw) => { const h = yb - yt;
    let s = P.body(`M50 ${n(yt)} C${n(50 + hw * 0.75)} ${n(yt + h * 0.2)} ${n(50 + hw * 0.95)} ${n(yt + h * 0.65)} ${n(50 + hw * 0.55)} ${n(yb)} H${n(50 - hw * 0.55)} C${n(50 - hw * 0.95)} ${n(yt + h * 0.65)} ${n(50 - hw * 0.75)} ${n(yt + h * 0.2)} 50 ${n(yt)} Z`);
    for (let i = 0; i < 5; i++) { const y = yt + h * (0.2 + i * 0.15); s += P.line(`M${n(50 - hw * 0.55)} ${n(y)} L50 ${n(y + h * 0.08)} L${n(50 + hw * 0.55)} ${n(y)}`, 0.9, P.m.d, 0.7); }
    return s + P.line(`M50 ${n(yt - 3)} V${n(yt + 2)}`, 1, P.A.c[1]); },
};

// ------------------------------------------------------------------ queen crowns (crown bottom yb, top yt, half width at base hb / top ht)
function pointsCrown(P, yb, yt, hb, ht, k = 5, depth = 0.55, sharp = false) {
  const h = yb - yt, tips = [];
  for (let i = 0; i < k; i++) { const f = i / (k - 1) * 2 - 1; tips.push([50 + f * ht, yt + h * (0.06 + Math.abs(f) * 0.2)]); }
  let d = `M${n(50 - hb)} ${n(yb)} L${pt(tips[0])}`;
  for (let i = 1; i < k; i++) { const vx = (tips[i - 1][0] + tips[i][0]) / 2; d += sharp ? ` L${n(vx)} ${n(yt + h * depth)} L${pt(tips[i])}` : ` Q${n(vx)} ${n(yt + h * (depth + 0.1))} ${pt(tips[i])}`; }
  d += ` L${n(50 + hb)} ${n(yb)} Q50 ${n(yb + h * 0.14)} ${n(50 - hb)} ${n(yb)} Z`;
  return { d, tips };
}
const QUEEN = {
  points: (P, yb, yt, hb, ht) => { const c = pointsCrown(P, yb, yt + 3, hb, ht, 5, 0.55, true); return P.body(c.d) + c.tips.map(([x, y], i) => P.ball(x, y - 1, i === 2 ? 4.4 : 3.2)).join(''); },
  starcrown: (P, yb, yt, hb, ht) => { const c = pointsCrown(P, yb, yt + 4, hb, ht, 5, 0.55, true); return P.body(c.d) + P.acc(rrect(50 - hb * 0.95, yb - 4, hb * 1.9, 1.6, 0.6)) + c.tips.map(([x, y], i) => P.acc(starPath(x, y - 1.5, i === 2 ? 4.4 : 3.2, i === 2 ? 1.8 : 1.3, 5))).join(''); },
  spikes: (P, yb, yt, hb, ht) => { const c = pointsCrown(P, yb, yt, hb, ht, 5, 0.72, true); return P.body(c.d) + P.gloss(c.tips.map(([x, y]) => `M${n(x)} ${n(y + 2)} L${n(x + (50 - x) * 0.12)} ${n(yb - 4)}`).join(' '), 0.8, 0.7); },
  thorns: (P, yb, yt, hb, ht) => { const c = pointsCrown(P, yb, yt, hb, ht, 7, 0.68, true); return P.body(c.d) + P.acc(rrect(50 - hb * 0.9, yb - 4.4, hb * 1.8, 1.6, 0.6)); },
  gem: (P, yb, yt, hb, ht) => { const c = pointsCrown(P, yb, yt + 5, hb, ht, 5, 0.6, true); return P.body(c.d) + [-0.55, 0, 0.55].map((f) => P.acc(ellipse(50 + f * hb, yb - 4.5, 1.8, 2.3))).join('') + P.acc(poly([[50, yt - 1], [53.2, yt + 3.4], [50, yt + 7.4], [46.8, yt + 3.4]])); },
  hearts: (P, yb, yt, hb, ht) => { const c = pointsCrown(P, yb, yt + 4, hb, ht, 5, 0.58, false); return P.body(c.d) + c.tips.map(([x, y], i) => P.acc(heartPath(x, y - 1.2, i === 2 ? 4 : 3))).join(''); },
  jester: (P, yb, yt, hb, ht) => { const h = yb - yt;
    const d = `M${n(50 - hb)} ${n(yb)} C${n(50 - hb)} ${n(yb - h * 0.5)} ${n(50 - ht * 1.3)} ${n(yt + h * 0.45)} ${n(50 - ht * 1.1)} ${n(yt + h * 0.2)} C${n(50 - ht * 0.6)} ${n(yt + h * 0.3)} ${n(50 - ht * 0.3)} ${n(yt + h * 0.45)} ${n(50 - 2)} ${n(yt + h * 0.6)} L50 ${n(yt + 3)} L${n(52)} ${n(yt + h * 0.6)} C${n(50 + ht * 0.3)} ${n(yt + h * 0.45)} ${n(50 + ht * 0.6)} ${n(yt + h * 0.3)} ${n(50 + ht * 1.1)} ${n(yt + h * 0.2)} C${n(50 + ht * 1.3)} ${n(yt + h * 0.45)} ${n(50 + hb)} ${n(yb - h * 0.5)} ${n(50 + hb)} ${n(yb)} Q50 ${n(yb + h * 0.14)} ${n(50 - hb)} ${n(yb)} Z`;
    return P.body(d) + P.aball(50 - ht * 1.1, yt + h * 0.2 - 1, 2.8) + P.aball(50 + ht * 1.1, yt + h * 0.2 - 1, 2.8) + P.aball(50, yt + 1.6, 3.2, 'c'); },
  petals: (P, yb, yt, hb, ht) => { const h = yb - yt; let s = '';
    for (const i of [-2, 2, -1, 1, 0]) s += P.body(`M${n(50 + i * ht * 0.3)} ${n(yb - h * 0.2)} C${n(50 + i * ht * 0.3 - ht * 0.42 + i * 1.5)} ${n(yt + h * 0.5 + Math.abs(i) * 2)} ${n(50 + i * ht * 0.42 - ht * 0.1)} ${n(yt + Math.abs(i) * 3.5)} ${n(50 + i * ht * 0.42)} ${n(yt + Math.abs(i) * 3.5)} C${n(50 + i * ht * 0.42 + ht * 0.1)} ${n(yt + Math.abs(i) * 3.5)} ${n(50 + i * ht * 0.3 + ht * 0.42 + i * 1.5)} ${n(yt + h * 0.5 + Math.abs(i) * 2)} ${n(50 + i * ht * 0.3)} ${n(yb - h * 0.2)} Z`);
    return s + P.body(`M${n(50 - hb)} ${n(yb)} L${n(50 - hb * 1.15)} ${n(yb - h * 0.32)} Q50 ${n(yb - h * 0.2)} ${n(50 + hb * 1.15)} ${n(yb - h * 0.32)} L${n(50 + hb)} ${n(yb)} Q50 ${n(yb + h * 0.12)} ${n(50 - hb)} ${n(yb)} Z`) + P.aball(50, yb - h * 0.45, 2.2); },
  tulips: (P, yb, yt, hb, ht) => { const h = yb - yt; const tulip = (x, y, s) => P.body(`M${n(x - s)} ${n(y - s * 1.1)} L${n(x - s * 0.45)} ${n(y - s * 0.5)} L${n(x)} ${n(y - s * 1.35)} L${n(x + s * 0.45)} ${n(y - s * 0.5)} L${n(x + s)} ${n(y - s * 1.1)} C${n(x + s * 1.1)} ${n(y)} ${n(x + s * 0.6)} ${n(y + s * 0.7)} ${n(x)} ${n(y + s * 0.7)} C${n(x - s * 0.6)} ${n(y + s * 0.7)} ${n(x - s * 1.1)} ${n(y)} ${n(x - s)} ${n(y - s * 1.1)} Z`);
    return P.line(`M50 ${n(yb)} V${n(yt + 8)} M${n(50 - ht * 0.68)} ${n(yt + 13)} Q${n(50 - ht * 0.4)} ${n(yb - 3)} 50 ${n(yb - 2)} M${n(50 + ht * 0.68)} ${n(yt + 13)} Q${n(50 + ht * 0.4)} ${n(yb - 3)} 50 ${n(yb - 2)}`, 1.8, P.A2.c[1])
      + tulip(50 - ht * 0.68, yt + 10, 5) + tulip(50 + ht * 0.68, yt + 10, 5) + tulip(50, yt + 6.5, 6)
      + P.body(`M${n(50 - hb)} ${n(yb)} L${n(50 - hb * 1.1)} ${n(yb - h * 0.25)} Q50 ${n(yb - h * 0.15)} ${n(50 + hb * 1.1)} ${n(yb - h * 0.25)} L${n(50 + hb)} ${n(yb)} Q50 ${n(yb + h * 0.12)} ${n(50 - hb)} ${n(yb)} Z`); },
  holly: (P, yb, yt, hb, ht) => { const c = pointsCrown(P, yb, yt + 3, hb, ht, 5, 0.55, true); const h = yb - yt;
    return P.body(c.d) + P.acc2(leafPath(50, yb - h * 0.28, 9, 3.2, 200)) + P.acc2(leafPath(50, yb - h * 0.28, 9, 3.2, -20)) + ['#d4202c', '#e8323e', '#c01824'].map((col, i) => `<circle cx="${48 + i * 2}" cy="${n(yb - h * 0.3 - (i === 1 ? 2.2 : 0))}" r="1.9" fill="${col}" stroke="#5a0008" stroke-width=".6"/>`).join('') + c.tips.map(([x, y]) => P.aball(x, y - 0.8, 2.2)).join(''); },
  domes: (P, yb, yt, hb, ht) => { const h = yb - yt; const dome = (x, y, s) => P.body(`M${n(x)} ${n(y - s * 1.5)} C${n(x + s * 0.2)} ${n(y - s)} ${n(x + s * 1.1)} ${n(y - s * 0.55)} ${n(x + s)} ${n(y + s * 0.4)} H${n(x - s)} C${n(x - s * 1.1)} ${n(y - s * 0.55)} ${n(x - s * 0.2)} ${n(y - s)} ${n(x)} ${n(y - s * 1.5)} Z`) + P.aball(x, y - s * 1.6, 1.3);
    return dome(50 - ht * 0.66, yt + 13, 4.6) + dome(50 + ht * 0.66, yt + 13, 4.6) + dome(50, yt + 9.5, 6.4)
      + P.body(`M${n(50 - hb)} ${n(yb)} L${n(50 - ht * 0.95)} ${n(yt + h * 0.5)} H${n(50 + ht * 0.95)} L${n(50 + hb)} ${n(yb)} Q50 ${n(yb + h * 0.14)} ${n(50 - hb)} ${n(yb)} Z`) + P.acc(rrect(50 - ht * 0.88, yt + h * 0.5 + 1.4, ht * 1.76, 1.8, 0.8)); },
  leaves: (P, yb, yt, hb, ht) => { const h = yb - yt; let s = '';
    for (const [i, a] of [[-2, -128], [2, -52], [-1, -108], [1, -72], [0, -90]]) s += P.body(leafPath(50 + i * ht * 0.22, yb - h * 0.25, h * (i === 0 ? 0.82 : 0.7) - Math.abs(i), 4.4, a));
    return s + P.body(`M${n(50 - hb)} ${n(yb)} L${n(50 - hb * 1.1)} ${n(yb - h * 0.28)} Q50 ${n(yb - h * 0.18)} ${n(50 + hb * 1.1)} ${n(yb - h * 0.28)} L${n(50 + hb)} ${n(yb)} Q50 ${n(yb + h * 0.12)} ${n(50 - hb)} ${n(yb)} Z`) + P.acc(rrect(50 - hb, yb - h * 0.22, hb * 2, 1.6, 0.7)); },
  fan: (P, yb, yt, hb, ht) => { const h = yb - yt, cy = yt + h * 0.55;
    let s = P.body(`M${n(50 - hb)} ${n(yb)} L${n(50 - ht)} ${n(cy)} A${n(ht)} ${n(h * 0.5)} 0 0 1 ${n(50 + ht)} ${n(cy)} L${n(50 + hb)} ${n(yb)} Q50 ${n(yb + h * 0.12)} ${n(50 - hb)} ${n(yb)} Z`);
    for (let i = 1; i < 6; i++) { const a = Math.PI + i * Math.PI / 6; s += P.line(`M50 ${n(yb - 1)} L${n(50 + Math.cos(a) * ht * 0.92)} ${n(cy + Math.sin(a) * h * 0.46)}`, 0.9, P.A.c[1]); }
    return s + P.aball(50, yt + 1.5, 3); },
  tiara: (P, yb, yt, hb, ht) => { const h = yb - yt;
    let s = P.body(`M${n(50 - hb)} ${n(yb)} C${n(50 - ht * 1.15)} ${n(yb - h * 0.35)} ${n(50 - ht * 0.55)} ${n(yt + 2)} 50 ${n(yt + 2)} C${n(50 + ht * 0.55)} ${n(yt + 2)} ${n(50 + ht * 1.15)} ${n(yb - h * 0.35)} ${n(50 + hb)} ${n(yb)} Q50 ${n(yb + h * 0.12)} ${n(50 - hb)} ${n(yb)} Z`);
    s += `<path d="M${n(50 - ht * 0.55)} ${n(yb - 2)} C${n(50 - ht * 0.6)} ${n(yt + h * 0.35)} ${n(50 + ht * 0.6)} ${n(yt + h * 0.35)} ${n(50 + ht * 0.55)} ${n(yb - 2)} Z" fill="${P.m.e}" opacity=".14"/>`;
    for (let i = 0; i < 7; i++) { const a = Math.PI * (1.08 + i * 0.84 / 6); s += P.aball(50 + Math.cos(a) * ht * 0.86, yb - 1 + Math.sin(a) * h * 0.82, 1.6); }
    return s + P.acc(poly([[50, yt - 2.5], [53, yt + 2.5], [50, yt + 6], [47, yt + 2.5]])); },
  stones: (P, yb, yt, hb, ht) => { const h = yb - yt;
    return [[-0.75, 0.42, 3.8], [0.75, 0.42, 3.8], [-0.38, 0.25, 4.4], [0.38, 0.25, 4.4], [0, 0.1, 5]].map(([f, k, r]) => P.round(ellipse(50 + f * ht, yt + h * k + r * 0.4, r, r * 0.85))).join('')
      + P.round(ellipse(50, yb - h * 0.15, hb * 1.05, h * 0.2)); },
};

// ------------------------------------------------------------------ king toppers (sitting on y, size s)
const KING = {
  cross: (P, y, s) => P.body(`M${n(50 - s * 0.26)} ${n(y + 1)} V${n(y - s * 1.05)} H${n(50 - s * 0.8)} V${n(y - s * 1.5)} H${n(50 - s * 0.26)} V${n(y - s * 2)} H${n(50 + s * 0.26)} V${n(y - s * 1.5)} H${n(50 + s * 0.8)} V${n(y - s * 1.05)} H${n(50 + s * 0.26)} V${n(y + 1)} Z`),
  gothic: (P, y, s) => P.body(`M50 ${n(y - s * 2.25)} L${n(50 + s * 0.35)} ${n(y - s * 1.75)} L${n(50 + s * 0.25)} ${n(y - s * 1.45)} L${n(50 + s * 0.65)} ${n(y - s * 1.6)} L${n(50 + s * 1.05)} ${n(y - s * 1.3)} L${n(50 + s * 0.65)} ${n(y - s)} L${n(50 + s * 0.25)} ${n(y - s * 1.15)} L${n(50 + s * 0.3)} ${n(y + 1)} H${n(50 - s * 0.3)} L${n(50 - s * 0.25)} ${n(y - s * 1.15)} L${n(50 - s * 0.65)} ${n(y - s)} L${n(50 - s * 1.05)} ${n(y - s * 1.3)} L${n(50 - s * 0.65)} ${n(y - s * 1.6)} L${n(50 - s * 0.25)} ${n(y - s * 1.45)} L${n(50 - s * 0.35)} ${n(y - s * 1.75)} Z`) + P.aball(50, y - s * 1.3, 1.6),
  starburst: (P, y, s) => P.line(`M50 ${n(y + 1)} V${n(y - s * 0.6)}`, 2.4, P.A.e) + P.acc(starPath(50, y - s * 1.3, s * 1.05, s * 0.42, 8, -90)) + P.aball(50, y - s * 1.3, s * 0.28),
  star: (P, y, s) => P.body(rrect(50 - s * 0.22, y - s * 0.7, s * 0.44, s * 0.8, 0.6)) + P.acc(starPath(50, y - s * 1.35, s * 1.05, s * 0.45, 5)),
  snowflake: (P, y, s) => { const cy = y - s * 1.25, R = s * 1.05; let d = '';
    for (let i = 0; i < 6; i++) { const a = (i * 60 - 90) * Math.PI / 180, ex = 50 + Math.cos(a) * R, ey = cy + Math.sin(a) * R, mx = 50 + Math.cos(a) * R * 0.55, my = cy + Math.sin(a) * R * 0.55;
      d += `M50 ${n(cy)} L${n(ex)} ${n(ey)} `; for (const b of [-50, 50]) { const ab = a + b * Math.PI / 180; d += `M${n(mx)} ${n(my)} L${n(mx + Math.cos(ab) * R * 0.32)} ${n(my + Math.sin(ab) * R * 0.32)} `; } }
    return P.line(`M50 ${n(y + 1)} V${n(cy)}`, 4.2, P.m.e) + P.line(`M50 ${n(y + 1)} V${n(cy)}`, 2.4, P.m.c[1]) + P.line(d, 3.4, P.m.e) + P.line(d, 1.8, P.m.c[0]) + P.ball(50, cy, s * 0.24); },
  heart: (P, y, s) => P.body(rrect(50 - s * 0.2, y - s * 0.6, s * 0.4, s * 0.7, 0.5)) + P.body(heartPath(50, y - s * 1.35, s * 0.95)) + P.gloss(`M${n(50 - s * 0.55)} ${n(y - s * 1.7)} Q${n(50 - s * 0.75)} ${n(y - s * 1.35)} ${n(50 - s * 0.45)} ${n(y - s * 1.05)}`, 1, 0.7),
  flower: (P, y, s) => { const cy = y - s * 1.3; let t = P.acc2(leafPath(50, y, s * 0.9, s * 0.26, 210)) + P.acc2(leafPath(50, y, s * 0.9, s * 0.26, -30));
    for (let i = 0; i < 5; i++) { const a = (i * 72 - 90) * Math.PI / 180; t += P.ball(50 + Math.cos(a) * s * 0.55, cy + Math.sin(a) * s * 0.55, s * 0.42); }
    return t + P.aball(50, cy, s * 0.32); },
  mimosa: (P, y, s) => { const cy = y - s * 1.25; let t = P.line(`M50 ${n(y + 1)} V${n(cy + s * 0.3)} M50 ${n(cy + s * 0.3)} L${n(50 - s * 0.7)} ${n(cy - s * 0.3)} M50 ${n(cy + s * 0.3)} L${n(50 + s * 0.7)} ${n(cy - s * 0.3)}`, 1.8, P.A2.c[2]);
    for (const [dx, dy, r] of [[0, -0.2, 0.42], [-0.6, -0.35, 0.34], [0.6, -0.35, 0.34], [-0.3, -0.85, 0.34], [0.3, -0.85, 0.34], [0, 0.35, 0.3], [-0.85, 0.15, 0.28], [0.85, 0.15, 0.28]]) t += P.aball(50 + dx * s, cy + dy * s, r * s);
    return t; },
  tulip: (P, y, s) => { const cy = y - s * 1.35;
    return P.acc2(leafPath(50, y + 0.5, s * 1.1, s * 0.3, 222)) + P.acc2(leafPath(50, y + 0.5, s * 1.1, s * 0.3, -42)) + P.line(`M50 ${n(y + 1)} V${n(cy + s * 0.5)}`, 2, P.A2.c[2])
      + P.body(`M${n(50 - s * 0.85)} ${n(cy - s * 0.75)} L${n(50 - s * 0.38)} ${n(cy - s * 0.25)} L50 ${n(cy - s * 0.95)} L${n(50 + s * 0.38)} ${n(cy - s * 0.25)} L${n(50 + s * 0.85)} ${n(cy - s * 0.75)} C${n(50 + s * 0.95)} ${n(cy + s * 0.15)} ${n(50 + s * 0.55)} ${n(cy + s * 0.65)} 50 ${n(cy + s * 0.65)} C${n(50 - s * 0.55)} ${n(cy + s * 0.65)} ${n(50 - s * 0.95)} ${n(cy + s * 0.15)} ${n(50 - s * 0.85)} ${n(cy - s * 0.75)} Z`); },
  crescentStar: (P, y, s) => { const cy = y - s * 1.35;
    return P.line(`M50 ${n(y + 1)} V${n(cy + s * 0.8)}`, 2.2, P.A.e) + P.aball(50, y - s * 0.45, s * 0.28)
      + P.acc(`M${n(50 + s * 0.35)} ${n(cy - s * 0.95)} A${n(s)} ${n(s)} 0 1 0 ${n(50 + s * 0.35)} ${n(cy + s * 0.95)} A${n(s * 0.78)} ${n(s * 0.78)} 0 1 1 ${n(50 + s * 0.35)} ${n(cy - s * 0.95)} Z`)
      + P.acc(starPath(50 + s * 0.42, cy, s * 0.42, s * 0.18, 5)); },
  crescent: (P, y, s) => { const cy = y - s * 1.45;
    return P.line(`M50 ${n(y + 1)} V${n(cy + s * 0.9)}`, 2.2, P.A.e) + P.aball(50, y - s * 0.4, s * 0.3) + P.aball(50, y - s * 0.85, s * 0.22)
      + P.acc(`M${n(50 - s * 0.85)} ${n(cy - s * 0.55)} A${n(s)} ${n(s)} 0 1 0 ${n(50 + s * 0.85)} ${n(cy - s * 0.55)} A${n(s * 0.8)} ${n(s * 0.8)} 0 1 1 ${n(50 - s * 0.85)} ${n(cy - s * 0.55)} Z`); },
  octastar: (P, y, s) => { const cy = y - s * 1.3, r = s * 0.82, sq = (rot) => { const Q = []; for (let i = 0; i < 4; i++) { const a = (rot + i * 90) * Math.PI / 180; Q.push([50 + Math.cos(a) * r, cy + Math.sin(a) * r]); } return poly(Q); };
    return P.body(rrect(50 - s * 0.22, y - s * 0.55, s * 0.44, s * 0.7, 0.5)) + P.acc(sq(45)) + P.acc(sq(0)) + `<circle cx="50" cy="${n(cy)}" r="${n(s * 0.34)}" fill="${P.m.c[1]}" stroke="${P.A.e}" stroke-width=".8"/>`; },
  sun: (P, y, s) => { const cy = y - s * 1.3; let t = '';
    for (let i = 0; i < 12; i++) { const a = i * 30 * Math.PI / 180, r1 = s * 0.6, r2 = s * (i % 2 ? 0.95 : 1.1); t += P.acc(poly([[50 + Math.cos(a - 0.16) * r1, cy + Math.sin(a - 0.16) * r1], [50 + Math.cos(a) * r2, cy + Math.sin(a) * r2], [50 + Math.cos(a + 0.16) * r1, cy + Math.sin(a + 0.16) * r1]])); }
    return t + P.ball(50, cy, s * 0.6); },
  balloon: (P, y, s) => { const cy = y - s * 1.45;
    return P.line(`M50 ${n(y + 1)} C${n(48)} ${n(y - s * 0.3)} ${n(52)} ${n(y - s * 0.5)} 50 ${n(cy + s * 0.85)}`, 1.1, P.m.e) + P.acc(`M${n(48.6)} ${n(cy + s * 0.95)} L50 ${n(cy + s * 0.72)} L${n(51.4)} ${n(cy + s * 0.95)} Z`, 'c')
      + `<path d="${ellipse(50, cy, s * 0.72, s * 0.85)}" fill="url(#${P.idc})" stroke="${P.A2.e}" stroke-width="1"/>` + `<ellipse cx="${n(50 - s * 0.25)}" cy="${n(cy - s * 0.32)}" rx="${n(s * 0.16)}" ry="${n(s * 0.26)}" fill="#fff" opacity=".7"/>`; },
  question: (P, y, s) => { const d = `M${n(50 - s * 0.6)} ${n(y - s * 1.6)} C${n(50 - s * 0.6)} ${n(y - s * 2.3)} ${n(50 + s * 0.7)} ${n(y - s * 2.3)} ${n(50 + s * 0.7)} ${n(y - s * 1.6)} C${n(50 + s * 0.7)} ${n(y - s * 1.15)} 50 ${n(y - s * 1.1)} 50 ${n(y - s * 0.55)}`;
    return P.line(d, 4.2, P.m.e) + P.line(d, 2.4, P.m.c[0]) + P.aball(50, y - s * 0.05, s * 0.3); },
  sprout: (P, y, s) => P.line(`M50 ${n(y + 1)} V${n(y - s * 1.1)}`, 2.2, P.A.c[2]) + P.acc(leafPath(50, y - s * 0.9, s * 1.3, s * 0.42, -35)) + P.acc(leafPath(50, y - s * 0.55, s * 1.05, s * 0.36, 210)) + P.aball(50, y - s * 1.2, s * 0.22, 'c'),
  maple: (P, y, s) => { const cy = y - s * 1.2, k = s * 1.05;
    const pts = [[0, -1.1], [0.18, -0.65], [0.5, -0.8], [0.42, -0.35], [0.95, -0.45], [0.7, -0.05], [0.85, 0.15], [0.35, 0.2], [0.35, 0.45], [0.06, 0.35], [0.06, 0.75], [-0.06, 0.75], [-0.06, 0.35], [-0.35, 0.45], [-0.35, 0.2], [-0.85, 0.15], [-0.7, -0.05], [-0.95, -0.45], [-0.42, -0.35], [-0.5, -0.8], [-0.18, -0.65]];
    return P.body(poly(pts.map(([x, yy]) => [50 + x * k, cy + yy * k]))) + P.line(`M50 ${n(cy + k * 0.6)} V${n(cy - k * 0.8)} M50 ${n(cy)} L${n(50 - k * 0.6)} ${n(cy - k * 0.3)} M50 ${n(cy)} L${n(50 + k * 0.6)} ${n(cy - k * 0.3)}`, 0.8, P.A.c[1]); },
  wheat: (P, y, s) => { let t = '';
    for (const a of [-22, 22, 0]) { const r = a * Math.PI / 180, len = s * (a ? 1.75 : 2.05), ex = 50 + Math.sin(r) * len, ey = y - Math.cos(r) * len;
      t += P.line(`M50 ${n(y + 1)} L${n(ex)} ${n(ey)}`, 1.2, P.A.e);
      for (let i = 0; i < 4; i++) { const f = 0.5 + i * 0.15, gx = 50 + Math.sin(r) * len * f, gy = y - Math.cos(r) * len * f; t += P.acc(leafPath(gx, gy, s * 0.42, s * 0.14, a - 90 - 32)) + P.acc(leafPath(gx, gy, s * 0.42, s * 0.14, a - 90 + 32)); }
      t += P.acc(leafPath(ex, ey + 1, s * 0.5, s * 0.15, a - 90)); }
    return P.body(rrect(50 - s * 0.55, y - s * 0.75, s * 1.1, s * 0.5, s * 0.2)) + t; },
  mortarboard: (P, y, s) => { const cy = y - s * 1.2;
    return P.body(`M${n(50 - s * 0.6)} ${n(y + 1)} V${n(cy + s * 0.1)} Q50 ${n(cy + s * 0.4)} ${n(50 + s * 0.6)} ${n(cy + s * 0.1)} V${n(y + 1)} Z`) + P.body(poly([[50 - s * 1.35, cy - s * 0.1], [50, cy - s * 0.65], [50 + s * 1.35, cy - s * 0.1], [50, cy + s * 0.42]]))
      + P.line(`M50 ${n(cy - s * 0.12)} L${n(50 + s * 1.05)} ${n(cy + s * 0.05)} V${n(cy + s * 0.75)}`, 1.1, P.A.c[1]) + P.aball(50 + s * 1.05, cy + s * 0.85, s * 0.2) + P.aball(50, cy - s * 0.12, s * 0.16); },
};

// ------------------------------------------------------------------ rook battlements (top yt, bottom yb, half width hw)
function battlement(yt, yb, hw, top) {
  const W = hw * 2, x0 = 50 - hw, R = [0.222, 0.133, 0.289, 0.133, 0.222], depth = (yb - yt) * 0.4;
  let x = x0, d = `M${n(x0)} ${n(yb - 1.6)}`;
  R.forEach((r, i) => { const w = r * W; if (i % 2 === 0) d += top(x, w, yt); else d += ` L${n(x)} ${n(yt + depth)} L${n(x + w)} ${n(yt + depth)}`; x += w; });
  return d + ` L${n(50 + hw)} ${n(yb - 1.6)} Q${n(50 + hw)} ${n(yb)} ${n(50 + hw - 1.6)} ${n(yb)} H${n(x0 + 1.6)} Q${n(x0)} ${n(yb)} ${n(x0)} ${n(yb - 1.6)} Z`;
}
const ROOK = {
  square: (P, yt, yb, hw) => P.body(battlement(yt, yb, hw, (x, w, y) => ` L${n(x)} ${n(y)} L${n(x + w)} ${n(y)}`)) + P.line(`M${n(50 - hw + 1.5)} ${n(yb - 3)} H${n(50 + hw - 1.5)}`, 1.1, P.m.d, 0.55),
  pointed: (P, yt, yb, hw) => P.body(battlement(yt + 2.5, yb, hw, (x, w, y) => ` L${n(x)} ${n(y)} L${n(x + w / 2)} ${n(y - 4)} L${n(x + w)} ${n(y)}`)) + P.gloss(`M${n(50 - hw + 1.5)} ${n(yb - 3)} H${n(50 + hw - 1.5)}`, 0.8, 0.5),
  round: (P, yt, yb, hw) => P.body(battlement(yt + 2.5, yb, hw, (x, w, y) => ` L${n(x)} ${n(y)} A${n(w / 2)} ${n(w / 2.6)} 0 0 1 ${n(x + w)} ${n(y)}`)) + P.line(`M${n(50 - hw + 1.5)} ${n(yb - 3)} H${n(50 + hw - 1.5)}`, 1.1, P.m.d, 0.5),
  arch: (P, yt, yb, hw) => P.body(battlement(yt + 3, yb, hw, (x, w, y) => ` L${n(x)} ${n(y)} Q${n(x + w * 0.12)} ${n(y - 2.6)} ${n(x + w / 2)} ${n(y - 4.2)} Q${n(x + w * 0.88)} ${n(y - 2.6)} ${n(x + w)} ${n(y)}`)) + P.acc(rrect(50 - hw + 1, yb - 4.4, hw * 2 - 2, 1.6, 0.6)),
  snow: (P, yt, yb, hw) => { const W = hw * 2, R = [0.222, 0.133, 0.289, 0.133, 0.222]; let x = 50 - hw, caps = '';
    R.forEach((r, i) => { const w = r * W; if (i % 2 === 0) caps += `<path d="M${n(x - 0.6)} ${n(yt + 2.2)} Q${n(x - 0.6)} ${n(yt - 1.4)} ${n(x + w / 2)} ${n(yt - 1.6)} Q${n(x + w + 0.6)} ${n(yt - 1.4)} ${n(x + w + 0.6)} ${n(yt + 2.2)} Q${n(x + w * 0.7)} ${n(yt + 3.6)} ${n(x + w * 0.45)} ${n(yt + 2.4)} Q${n(x + w * 0.2)} ${n(yt + 3.8)} ${n(x - 0.6)} ${n(yt + 2.2)} Z" fill="#fff" stroke="#9fb6cc" stroke-width=".8"/>`; x += w; });
    return ROOK.square(P, yt, yb, hw) + caps; },
  stepped: (P, yt, yb, hw) => P.body(`M${n(50 - hw)} ${n(yb)} V${n(yt + 6)} H${n(50 - hw * 0.62)} V${n(yt + 2.6)} H${n(50 - hw * 0.26)} V${n(yt)} H${n(50 + hw * 0.26)} V${n(yt + 2.6)} H${n(50 + hw * 0.62)} V${n(yt + 6)} H${n(50 + hw)} V${n(yb)} Z`) + P.acc(rrect(50 - hw + 1.2, yb - 4.2, hw * 2 - 2.4, 1.4, 0.4)) + P.line(`M${n(50 - hw * 0.62)} ${n(yt + 6)} V${n(yb - 5)} M${n(50 + hw * 0.62)} ${n(yt + 6)} V${n(yb - 5)}`, 0.9, P.A.c[1], 0.8),
  spikes: (P, yt, yb, hw) => { const k = 5, W = hw * 2; let d = `M${n(50 - hw)} ${n(yb)} V${n(yt + 8)}`;
    for (let i = 0; i < k; i++) { const x = 50 - hw + W * i / k; d += ` L${n(x + W / k * 0.5)} ${n(yt - (i === 2 ? 3 : i % 2 ? 0 : 1.5))} L${n(x + W / k)} ${n(yt + 8)}`; }
    return P.body(d + ` V${n(yb)} Z`) + P.aball(50, yb - 5, 1.4); },
  // a cairn tower: one rounded stone block crowned with three pebbles
  stone: (P, yt, yb, hw) => P.round(rrect(50 - hw, yt + 5, hw * 2, yb - yt - 5, hw * 0.42)) + P.line(`M${n(50 - hw * 0.7)} ${n(yt + (yb - yt) * 0.62)} Q50 ${n(yt + (yb - yt) * 0.7)} ${n(50 + hw * 0.7)} ${n(yt + (yb - yt) * 0.62)}`, 1, P.m.d, 0.5)
    + [-0.66, 0, 0.66].map((f) => P.round(ellipse(50 + f * hw, yt + 3.6, hw * 0.3, 3.6))).join(''),
};

// ------------------------------------------------------------------ knights (one per family, facing left like the standard set)
const eye = (P, x, y, r = 2.4) => `<ellipse cx="${x}" cy="${y}" rx="${n(r * 1.15)}" ry="${n(r * 0.9)}" fill="${P.m.d}"/><circle cx="${n(x - r * 0.35)}" cy="${n(y - r * 0.3)}" r="${n(r * 0.33)}" fill="${P.m.g || '#fff'}"/>`;
// A sculpted horse head (facing left) shared by the standard set and the classic seasonal sets: a real muzzle, jaw,
// cheek, two ears and a flowing mane that sits over the crest of the neck.
export const HORSE = {
  body: 'M30 77 C28.4 67.6 30.2 60.4 35.4 55.6 C38.2 53.2 40.6 51.4 40.4 49.6 C36.6 51.6 31.6 53.8 26.8 53.6 C22.4 53.4 19.4 51.4 18.6 48.4 C17.8 45.4 18.6 42.6 20.8 40.6 C25.4 36.4 30.4 30.6 34.8 24.4 C36.6 21.8 38.8 19.4 41.2 17.4 L42.2 8.6 C44.4 10.6 46.6 13.2 47.6 15.4 L51.4 10.4 C53 13.6 53.6 16.4 53.4 18.8 C62.4 22.4 69.6 31 72.2 42 C74.2 51 73.6 63 72.6 77 Z',
  mane: 'M50.6 17.4 C56 16.6 61.4 19 64.8 23.4 C68.4 24.4 70.6 27.6 70.4 30.8 C73.6 32.6 75.2 36.4 74.4 39.8 C77 42.4 77.8 46.6 76.4 50 C78.4 53.4 78.4 58 76.2 61 C77.6 64.6 77 68.6 73.2 72.4 C71.6 63 70.6 54 68.4 46 C65.8 37 61 28.6 52.8 22.6 Z',
  strands: ['M56 20.4 C63 26 67.4 34 69.6 42', 'M60.4 21.4 C67.4 28 71.2 38 72.6 48', 'M67 31 C71.8 39 74 50 73.6 60', 'M70.6 47 C73.2 55 74.2 62 73.4 69'],
  cheek: 'M40.8 48.8 C46 46 48 40 46 34.2',
  neck: 'M44.6 55 C50.6 51 55.4 44.6 57.2 36.4',
  jaw: 'M27.4 53.2 C30 52.4 32.4 51.6 34.6 50.4',
  mouth: 'M18.9 48.3 C21.6 48.7 24 48.3 26 47.3',
  brow: 'M31.6 29.6 C34 27.4 37.4 26.8 40 28.4',
  ear: 'M43.6 12 L45.6 15.8',
  shine: 'M22.6 41.4 C27 37.2 31 32.4 34.6 27.2',
  noseShine: 'M20.2 44.6 C20.4 43.2 21 42.2 21.8 41.6',
};

const KNIGHT = {
  regal: (P) => P.body(HORSE.body) + P.body(HORSE.mane) + HORSE.strands.map((d) => P.line(d, 0.9, P.m.d, 0.6)).join('')
    + P.line(HORSE.cheek, 1.1, P.m.d, 0.7) + P.line(HORSE.neck, 0.9, P.m.d, 0.35) + P.line(HORSE.jaw, 1, P.m.d, 0.7) + P.line(HORSE.mouth, 0.9, P.m.d, 0.7) + P.line(HORSE.brow, 0.9, P.m.d, 0.6)
    + P.gloss(HORSE.shine, 1.3, 0.55) + eye(P, 35.6, 31.8, 2.2) + `<ellipse cx="24.1" cy="45" rx="1.75" ry="1.1" transform="rotate(-42 24.1 45)" fill="${P.m.d}"/>` + P.acc(rrect(30, 73.6, 42, 2, 0.8)),
  faceted: (P) => P.body(poly([[30, 79], [31, 64], [38, 55.5], [33, 54.5], [24, 56], [19, 50.5], [21.5, 44.5], [33, 33.5], [41.5, 23], [42, 10.5], [49.5, 17], [56, 13], [58.5, 19.5], [66.5, 24.5], [72.5, 35], [75.5, 49], [74.5, 63], [72.5, 79]]))
    + P.gloss('M41.5 23 L48 40 L38 55.5 M58.5 19.5 L62 40 L66 63 M48 40 L62 40 M33 33.5 L48 40 M24 56 L33 47', 0.8, 0.65) + `<path d="M36 34 L41 32 L40.5 36 Z" fill="${P.m.d}"/>` + `<path d="M22 50 l3 -1.4" stroke="${P.m.d}" stroke-width="1.4"/>`,
  // the sculpted horse, drawn 10% slimmer; `extra` is drawn in the same space (bridles, tassels)
  slender: (P, extra = '') => `<g transform="translate(50 0) scale(.9 1) translate(-50 0)">${P.body(HORSE.body)}${P.body(HORSE.mane)}`
    + HORSE.strands.map((d) => P.line(d, 0.8, P.m.d, 0.5)).join('') + P.line(HORSE.cheek, 1, P.m.d, 0.6) + P.line(HORSE.mouth, 0.9, P.m.d, 0.6) + P.line(HORSE.brow, 0.8, P.m.d, 0.5)
    + P.gloss(HORSE.shine, 1.2, 0.5) + eye(P, 35.6, 31.8, 2) + `<ellipse cx="24.1" cy="45" rx="1.6" ry="1" transform="rotate(-42 24.1 45)" fill="${P.m.d}"/>${extra}</g>`
    + (P.ornament === 'leaves' ? P.acc2(leafPath(68, 30, 9, 2.6, -40)) + P.acc2(leafPath(70, 42, 8, 2.4, -20)) : ''),
  ornate: (P) => { let s = P.body('M30 79 C29 70 32 62 38 57 C34 58 27 58 23 55 C19 52 20 47 23 45 C27 42 32 37 36 31 C39 26 40 21 41 14.5 L45.5 18 C47.5 14 50.5 12 53.5 12 C60.5 13 64.5 18 66.5 25 C70.5 36 71.5 50 69.5 62 C68.5 69 69.5 74 70.5 79 Z');
    s += P.line('M36.5 31.5 C43 33 49 30 53 25', 1.6, P.A.c[1]) + P.line('M24 47.5 L36.5 31.5', 1.4, P.A.c[1]) + eye(P, 41, 29, 2.3);
    for (let i = 0; i < 7; i++) { const t = i / 6, x = 56 + 12 * Math.sin(t * 1.4), y = 16 + t * 50; s += P.aball(x, y, 1.35); }
    return s + P.aball(36.5, 31.5, 1.6) + P.acc(rrect(31, 73.4, 39, 2, 0.8)); },
  minaret: (P) => KNIGHT.slender(P, P.line('M22.4 40.4 C27 44.2 33.4 45.6 40.4 44.6', 1.5, P.A.c[1]) + P.line('M40.4 44.6 C43.4 38 45.4 29 45.6 19.4', 1.3, P.A.c[1]) + P.aball(40.4, 44.6, 1.6) + P.acc('M40.4 46 l1.6 7.6 l-3.2 0 Z')) + P.acc(rrect(33, 73.6, 34.5, 2, 0.8)),
  chunky: (P) => P.body(poly([[27, 79], [28, 66], [35, 58], [30, 58], [22, 57], [17.5, 52], [18.5, 45.5], [28, 37], [36, 28], [38, 15.5], [45, 20], [50, 13.5], [56, 18.5], [64, 20.5], [71, 30], [76.5, 44], [76.5, 60], [74.5, 79]]))
    + P.line('M56 18.5 L59.5 24 L63.5 23 L65.5 29 L69.5 30 L70.5 37 L74 40 M38 15.5 L41 26', 1.2, P.m.d, 0.7) + P.line('M30.5 37.5 L40 41.5 L44 50', 1.2, P.m.d, 0.55) + `<path d="M34 30 h5 v3.4 h-5 Z" fill="${P.m.d}"/>` + `<path d="M21 49 h3" stroke="${P.m.d}" stroke-width="1.5"/>` + P.acc(rrect(29.5, 72.5, 44, 2.6, 0.5)),
  toy: (P) => P.body('M30 79 C28 70 31 63 37 59 C31 60 22 59 19 53 C16 47 19 41 25 38 C30 35 34 30 36 25 C37 19 41 15 46 15 L45 8.5 L52 14 C62 13 72 22 74 36 C76 50 72 64 72 79 Z')
    + `<circle cx="40.5" cy="29" r="4.4" fill="#fff" stroke="${P.m.e}" stroke-width="1.2"/><circle cx="39.6" cy="29.6" r="2.3" fill="#1a1a2a"/><circle cx="38.8" cy="28.6" r=".8" fill="#fff"/>`
    + `<circle cx="23.5" cy="47.5" r="1.3" fill="${P.m.d}"/><ellipse cx="33" cy="47" rx="3.2" ry="2" fill="#ff8fa3" opacity=".55"/>` + [[57, 17.5], [64.5, 22], [69.5, 30], [72, 39], [73, 48]].map(([x, y]) => P.aball(x, y, 3.2, 'c')).join(''),
  gothic: (P) => P.body('M30 79 C30 70 33 62 39 56 C34 57 26 58 21 54 C18 51 19 46 22 44 C28 39 34 33 38 26 L37 9.5 L45 19 L49 7.5 L54 18 L60.5 11.5 L61.5 21 L68.5 19 L66.5 28 L74.5 29 L70.5 37 L77.5 41 L72.5 47 L77.5 53 L72.5 58 L76.5 66 L72.5 70 L74.5 79 Z')
    + `<path d="M36.5 31 L43 29.5 L41.5 34 Z" fill="${P.A.c[1]}" stroke="${P.A.e}" stroke-width=".6"/>` + P.line('M21.5 49.5 l3 -1.5 M29 54 C31 53 33 52 35 50.5', 1.3) + P.line('M49 21 C55 32 57 46 55 60', 1, P.m.d, 0.5),
  deco: (P) => P.body('M32 79 V62 C32 56.5 35 53.5 40 51.5 H25 C21.5 51.5 19 49 19 46 V44.5 C19 40.5 22.5 37.5 26.5 35.5 L38 28.5 C40 22 44 16.5 50 14.5 L49 7.5 L56.5 13.5 C66 14.5 72 24.5 72 36 V79 Z')
    + P.line('M56.5 18 C63 21 66.5 28 66.5 36 V74 M61 22.5 C61.5 26 61.5 30 61.5 36 V74', 1, P.A.c[1]) + `<path d="M35 36 h6 l-2 3 h-4 Z" fill="${P.m.d}"/>` + `<path d="M22 46 h4" stroke="${P.m.d}" stroke-width="1.4"/>` + P.acc(rrect(32, 66, 40, 1.6, 0.3)),
  pebble: (P) => P.round('M31 79 C29 70 33 62 40 58 C33 60 24 59 21 53 C18 47 23 42 29 38 C34 35 37 29 40 23 C43 17 49 13 56 14 C67 16 74 28 74 44 C74 58 71 68 72 79 Z') + P.round(ellipse(49.5, 13.5, 3, 4.6))
    + eye(P, 40.5, 30.5, 2.1) + P.line('M58 19 C64 26 66 38 64 52', 1.2, P.m.d, 0.45) + `<circle cx="24.5" cy="49" r="1.2" fill="${P.m.d}"/>`,
};

// ------------------------------------------------------------------ silhouette families
// profile: [[y, halfWidth] …] top to bottom; collars: [[y, halfWidth, height] …]
export const FAMILIES = {
  regal: { collar: 'regal', base: 'tiered',
    p: { stem: [[42, 5.5], [50, 5.5], [62, 7], [72, 11], [79.5, 16]], collars: [[40.5, 12, 4.6]], head: [29, 11.5] },
    r: { stem: [[40, 12], [56, 12.5], [70, 14.5], [79.5, 18]], collars: [[35.5, 17.5, 5]], top: [12, 35.5, 19] },
    b: { stem: [[60, 5.5], [67, 6.5], [74, 10], [79.5, 15]], collars: [[56.5, 11.5, 4], [51, 14.5, 4.6]], head: [52, 8, 13] },
    q: { stem: [[55, 7], [64, 7.5], [72, 11], [79.5, 16]], collars: [[52, 13, 4], [46, 16.5, 4.8]], crown: [47, 9, 13.5, 22] },
    k: { stem: [[55, 7.5], [64, 8], [72, 11.5], [79.5, 16.5]], collars: [[52, 13, 4], [46, 16.5, 4.8]], cup: [[23.5, 17.5], [27, 17], [36, 12.5], [46.5, 11]], rim: [20.5, 19.5, 3.6], top: [20.5, 8.6] } },
  faceted: { collar: 'facet', base: 'facet', smooth: false,
    p: { stem: [[40, 6], [52, 5], [66, 8], [80, 14]], collars: [[38.5, 12, 4.5]], head: [26.5, 10.5] },
    r: { stem: [[38, 12], [60, 11.5], [80, 17]], collars: [[34, 17, 5]], top: [12, 34.5, 18] },
    b: { stem: [[60, 5.5], [70, 7], [80, 14]], collars: [[55, 11.5, 4.6]], head: [55.5, 8, 13] },
    q: { stem: [[54, 7], [66, 7.5], [80, 15]], collars: [[50, 13, 4.6], [45, 16, 4.6]], crown: [46, 9, 12, 21] },
    k: { stem: [[54, 7.5], [66, 8], [80, 15.5]], collars: [[50, 13, 4.6], [45, 16, 4.6]], cup: [[24, 17], [36, 11], [45.5, 11]], rim: [21, 19, 3.6], top: [21, 9] } },
  slender: { collar: 'thin', base: 'disk',
    p: { stem: [[38, 4], [48, 3.8], [62, 5], [72, 8.5], [79, 13]], collars: [[36, 9, 3]], head: [25, 9.5] },
    r: { stem: [[36, 9], [55, 9], [70, 11], [79, 14.5]], collars: [[32, 13.5, 3.5]], top: [11, 32, 15] },
    b: { stem: [[58, 4], [68, 5], [75, 8], [79, 12.5]], collars: [[55, 9, 3], [50.5, 11, 3]], head: [51, 6, 11.5] },
    q: { stem: [[52, 5.5], [64, 5.5], [73, 8.5], [79, 13.5]], collars: [[49, 10, 3], [44.5, 13, 3.2]], crown: [45, 8, 10, 19] },
    k: { stem: [[52, 5.5], [64, 6], [73, 9], [79, 14]], collars: [[49, 10, 3], [44.5, 13, 3.2]], cup: [[22, 14], [28, 13], [36, 9], [44.8, 8.5]], rim: [19.5, 15.5, 3], top: [19.5, 8.2] } },
  ornate: { collar: 'beads', base: 'beaded',
    p: { stem: [[42, 6], [50, 8.5], [58, 6], [68, 8], [79.5, 14]], collars: [[40, 12, 4.4]], head: [28, 11] },
    r: { stem: [[39, 12.5], [48, 14.5], [60, 12], [70, 13.5], [79.5, 17]], collars: [[34.5, 18, 5]], top: [12, 34.5, 19] },
    b: { stem: [[60, 6], [66, 8.5], [72, 8], [79.5, 14]], collars: [[56, 12, 4], [50.5, 14.5, 4.6]], head: [51, 8, 14] },
    q: { stem: [[54, 7.5], [60, 10], [67, 8], [73, 10], [79.5, 15]], collars: [[51, 13.5, 4], [45, 17, 5]], crown: [46, 9, 14, 22] },
    k: { stem: [[54, 7.5], [60, 10], [67, 8], [73, 10], [79.5, 15.5]], collars: [[51, 13.5, 4], [45, 17, 5]], cup: [[24, 18], [29, 17], [37, 12], [45.5, 12.5]], rim: [21, 20, 4], top: [21, 9] } },
  minaret: { collar: 'banded', base: 'minaret',
    p: { stem: [[40, 5], [60, 5.5], [70, 8], [79.5, 13]], collars: [[37, 10, 4]], head: [26.5, 10] },
    r: { stem: [[36, 10], [62, 10.5], [72, 12.5], [79.5, 16]], collars: [[32, 15, 4.5], [56, 12.5, 3]], top: [11, 32, 16] },
    b: { stem: [[58, 5], [70, 6], [79.5, 13]], collars: [[54, 10, 3.6], [49, 12, 3.6]], head: [49.5, 5, 12.5] },
    q: { stem: [[52, 6.5], [66, 6.5], [74, 9], [79.5, 14]], collars: [[49, 11.5, 3.6], [43.5, 14.5, 4]], crown: [44, 9, 12, 19] },
    k: { stem: [[52, 6.5], [66, 7], [74, 9.5], [79.5, 14.5]], collars: [[49, 11.5, 3.6], [43.5, 14.5, 4]], cup: [[22, 15.5], [28, 15], [36, 10], [43.8, 10]], rim: [19.5, 17, 3.4], top: [19.5, 8.6] } },
  chunky: { collar: 'block', base: 'plinth', smooth: false,
    p: { stem: [[44, 8], [54, 7.5], [66, 11], [78, 17]], collars: [[40, 14, 5.2]], head: [28, 12.5] },
    r: { stem: [[40, 14.5], [64, 14.5], [78, 19.5]], collars: [[35, 19.5, 5.6]], top: [14, 35.5, 21] },
    b: { stem: [[62, 7.5], [72, 9.5], [78, 15.5]], collars: [[57, 13.5, 5], [51.5, 16, 5]], head: [52, 10, 15] },
    q: { stem: [[56, 9], [68, 9.5], [78, 16.5]], collars: [[52, 15, 4.8], [46, 18.5, 5.4]], crown: [47, 12, 15, 23] },
    k: { stem: [[56, 9.5], [68, 10], [78, 17]], collars: [[52, 15, 4.8], [46, 18.5, 5.4]], cup: [[25, 19], [36, 14], [46.5, 13.5]], rim: [22, 21, 4.4], top: [22, 9.2] } },
  toy: { collar: 'pill', base: 'pill', stroke: 2,
    p: { stem: [[46, 7], [58, 8], [70, 12], [80, 16]], collars: [[42, 12, 5]], head: [29, 13.5] },
    r: { stem: [[40, 14], [66, 15], [80, 18]], collars: [[35.5, 18.5, 5.5]], top: [14, 36, 20] },
    b: { stem: [[62, 7], [72, 10], [80, 15]], collars: [[56, 13, 5.5]], head: [57, 10, 16] },
    q: { stem: [[56, 8.5], [68, 10], [80, 16]], collars: [[51, 16, 5.5]], crown: [52, 12, 14, 23] },
    k: { stem: [[56, 9], [68, 10.5], [80, 16.5]], collars: [[51, 16, 5.5]], cup: [[27, 18], [32, 17], [42, 12.5], [51.5, 12]], rim: [24, 20, 4.4], top: [24, 9.6] } },
  gothic: { collar: 'spike', base: 'spiked', smooth: false,
    p: { stem: [[40, 4.5], [54, 4.5], [66, 7], [74, 10], [79, 14]], collars: [[36.5, 10.5, 4]], head: [25.5, 10.5] },
    r: { stem: [[36, 10], [60, 9.5], [72, 12], [79, 15.5]], collars: [[31.5, 15.5, 4.6]], top: [9, 32, 16] },
    b: { stem: [[58, 4.5], [72, 6], [79, 13]], collars: [[53.5, 10.5, 4]], head: [54, 4, 12.5] },
    q: { stem: [[52, 5.5], [66, 6], [75, 9], [79, 14]], collars: [[48, 11.5, 4]], crown: [48.5, 7, 11, 19] },
    k: { stem: [[52, 6], [66, 6.5], [75, 9.5], [79, 14.5]], collars: [[48, 11.5, 4]], cup: [[25, 14], [31, 13], [40, 8.5], [48.5, 8.5]], rim: [22, 16, 3.4], top: [22, 8.6] } },
  deco: { collar: 'step', base: 'stepped', smooth: false, stroke: 1.3,
    p: { stem: [[40, 6], [70, 6], [75, 9], [79.6, 13]], collars: [[36.5, 12, 3.6]], head: [26.5, 10] },
    r: { stem: [[38, 12], [74, 12], [79.6, 16]], collars: [[33, 16, 5]], top: [11, 33.5, 17] },
    b: { stem: [[56, 5.5], [74, 5.5], [79.6, 12.5]], collars: [[52, 11, 3.6], [48, 13, 3.2]], head: [48.5, 7, 12] },
    q: { stem: [[50, 7], [74, 7], [79.6, 13.5]], collars: [[47, 12, 3.4], [43, 15, 3.6]], crown: [43.5, 9, 12, 21] },
    k: { stem: [[50, 7.5], [74, 7.5], [79.6, 14]], collars: [[47, 12, 3.4], [43, 15, 3.6]], cup: [[23.5, 15], [34, 12], [43.5, 12]], rim: [20.5, 17, 3], top: [20.5, 8.8] } },
  pebble: { collar: 'stone', base: 'pebble',
    p: { stones: [[70.5, 14, 8], [56.5, 10, 6.5]], head: [40, 10] },
    r: { stones: [[71, 17.5, 8.5]], top: [17, 64, 15.5] },
    b: { stones: [[70.5, 14, 8], [58, 10, 5.5]], head: [53.5, 11, 12] },
    q: { stones: [[70.5, 15, 8.5], [57, 11.5, 6], [47.5, 13, 4]], crown: [45, 13, 13, 20] },
    k: { stones: [[70.5, 15, 8.5], [57, 11.5, 6], [47.5, 13, 4], [38, 10.5, 5.2]], top: [33, 9.2] } },
};

function stemOf(P, g) {
  if (g.stones) return g.stones.map(([cy, rx, ry]) => P.round(ellipse(50, cy, rx, ry))).join('');
  return P.lathe(g.stem) + (g.collars || []).map(([y, hw, h]) => P.collar(y, hw, h)).join('');
}
// spring's botanical set: a pair of leaves sweeping out of the stem
const leaves = (P, y, len) => P.acc2(leafPath(50, y, len, len * 0.28, 200)) + P.acc2(leafPath(50, y, len, len * 0.28, -20));

function draw(type, P, F, S) {
  const g = F[type], base = BASES[F.base](P.baseKit || P), orn = F.ornament === 'leaves' || S.ornament === 'leaves';
  if (type === 'n') return base + KNIGHT[S.knight || F.name](P);
  if (type === 'p') return base + stemOf(P, g) + (orn ? leaves(P, 66, 10) : '') + PAWN[S.pawn](P, g.head[0], g.head[1]);
  if (type === 'r') return base + stemOf(P, g) + ROOK[S.rook](P, g.top[0], g.top[1], g.top[2]);
  if (type === 'b') return base + stemOf(P, g) + (orn ? leaves(P, 66, 11) : '') + BISHOP[S.bishop](P, g.head[0], g.head[1], g.head[2]);
  if (type === 'q') return base + stemOf(P, g) + (orn ? leaves(P, 64, 12) : '') + QUEEN[S.queen](P, g.crown[0], g.crown[1], g.crown[2], g.crown[3]);
  // king: stem, cup and rim, then the theme's emblem on top
  let s = base + stemOf(P, g) + (orn ? leaves(P, 64, 12) : '');
  if (g.cup) s += P.body(lathe(g.cup, F.smooth !== false)) + P.collar(g.rim[0], g.rim[1], g.rim[2]);
  return s + KING[S.king](P, g.top[0], g.top[1]);
}

export const PIECE_PARTS = { PAWN, BISHOP, QUEEN, KING, ROOK, KNIGHT, BASES, COLLARS };

// One themed piece as an inline SVG (same element and classes as the standard pieces).
export function setPieceSvg(type, color, set) {
  const F = { ...FAMILIES[set.family], name: set.family };
  const S = set.pieces;
  const m = S[color === 'w' ? 'white' : 'black'];
  const id = 'ps' + (++uid) + '-';
  const P = kit(id, m, S.accent, S.accent2, F);
  P.idc = `${id}cr`;
  P.ornament = S.ornament;
  // gold trim: the collars (and with trim 'all' the base too) are drawn in the accent metal instead of the body
  if (S.trim) {
    const G = { ...P, body: (d) => P.acc(d), round: (d) => P.acc(d), ball: (cx, cy, r) => P.aball(cx, cy, r) };
    P.collar = (y, hw, h) => COLLARS[F.collar](G, y, hw, h);
    if (S.trim === 'all') P.baseKit = G;
  }
  return `<svg class="piece-svg set-piece ${color}" viewBox="0 0 100 100" aria-hidden="true" focusable="false">${defs(id, m, S.accent, S.accent2)}${draw(type, P, F, S)}</svg>`;
}
