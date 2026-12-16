// Profile frames around the avatar. Most frames are pictures (img/frames/<id>.avif, PNG for older browsers), cut from
// the artwork sheets: the avatar sits in the picture's inner circle and the picture may reach a little past the box,
// so lists keep their size. The two beginner frames are small SVG rings.
// Which frames exist and who may show them is decided by the server (server/frames.mjs); this file only shows them.
const C = 50;
let seq = 0;
const n2 = (v) => +v.toFixed(2);
const pol = (r, deg) => { const a = (deg * Math.PI) / 180; return [n2(C + r * Math.sin(a)), n2(C - r * Math.cos(a))]; };

// ---------------------------------------------------------------------------------------------------- beginner rings
const METALS = {
  gold: ['#fff4c4', '#f0cf6a', '#b98a22', '#7a5410', '#e9c35a', '#fff0b0'],
  emerald: ['#9ff0c8', '#2fae74', '#137a4c', '#063d26', '#1f9462', '#7fe0b0'],
  mint: ['#e2fff1', '#9ee8c4', '#5fcf9f', '#2f9c70', '#7fdcb2', '#d4fbe9'],
};
function lin(id, stops, [x1, y1, x2, y2] = [0, 0, 1, 1]) {
  const s = stops.map((c, i) => `<stop offset="${n2(i / (stops.length - 1))}" stop-color="${c}"/>`).join('');
  return `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${s}</linearGradient>`;
}
const ring = (r, w, paint, extra = '') => `<circle cx="${C}" cy="${C}" r="${r}" fill="none" stroke="${paint}" stroke-width="${w}"${extra}/>`;
const SVG_FRAMES = {
  sprout: (p) => ({
    defs: lin(p + 'm', METALS.mint) + lin(p + 'l', ['#c8f7a8', '#5cbf63', '#2f7d3d'], [0, 0, 1, 1]),
    body: ring(43.4, 3.4, `url(#${p}m)`) + ring(46, 0.7, '#7fdcb2', ' opacity=".6"')
      + `<path d="M50 96.5V89" stroke="#3f9a52" stroke-width="1.2" stroke-linecap="round"/>`
      + `<path d="M50 90.5C45 91.5 41 88.5 40.2 84.5C45 83.8 49 86.4 50 90.5Z" fill="url(#${p}l)"/><path d="M50 90.5C55 91.5 59 88.5 59.8 84.5C55 83.8 51 86.4 50 90.5Z" fill="url(#${p}l)"/>`
      + [-14, 0, 14].map((d) => { const [x, y] = pol(44.5, d); return `<circle cx="${x}" cy="${y}" r="${d ? 1.1 : 1.6}" fill="#d4fbe9"/>`; }).join(''),
  }),
  pawn: (p) => ({
    defs: lin(p + 'e', METALS.emerald) + lin(p + 'g', METALS.gold),
    body: ring(46.4, 2.8, `url(#${p}e)`) + ring(41.6, 0.9, `url(#${p}g)`)
      + Array.from({ length: 8 }, (_, i) => { const [x, y] = pol(46.4, i * 45); return `<rect x="${n2(x - 1.6)}" y="${n2(y - 1.6)}" width="3.2" height="3.2" transform="rotate(45 ${x} ${y})" fill="url(#${p}g)" stroke="#6b5118" stroke-width=".4"/>`; }).join(''),
  }),
  // ---- bronze / silver / gold / platinum / diamond
};

// ---------------------------------------------------------------------------------------------------- picture frames
// id → [height / width, centre x, centre y, radius] of the inner circle, as fractions of the picture's width/height.
export const FRAME_IMAGES = {
  bronze: [0.9882, 0.5006, 0.5363, 0.3006], silver: [0.9661, 0.4972, 0.5322, 0.2789], gold: [0.9021, 0.4933, 0.5383, 0.2433],
  platinum: [0.9167, 0.4401, 0.5142, 0.2214], diamond: [0.9301, 0.5704, 0.5179, 0.2131], master: [0.9128, 0.5621, 0.4556, 0.2033],
  grandmaster: [0.9269, 0.5058, 0.4896, 0.2154], legendary: [0.8644, 0.4753, 0.4635, 0.1514],
  elite: [0.988, 0.4685, 0.5246, 0.259], champion: [0.9688, 0.4379, 0.5085, 0.2188], royal: [0.9879, 0.5109, 0.5192, 0.2433],
  legend: [0.9795, 0.4668, 0.4912, 0.2166], podium: [0.9291, 0.4705, 0.4852, 0.1765], 'grand-champion': [0.8622, 0.5385, 0.4873, 0.1869],
  veteran: [0.9114, 0.4863, 0.5174, 0.2274], streak: [0.9617, 0.5027, 0.5369, 0.2282],
  winter: [0.7804, 0.464, 0.4299, 0.209], 'winter-frost': [0.8812, 0.5203, 0.4893, 0.2101], spring: [0.9056, 0.5172, 0.4699, 0.281],
  summer: [0.8817, 0.5909, 0.4811, 0.2233], autumn: [0.877, 0.462, 0.4445, 0.2466], 'new-year': [0.9605, 0.4531, 0.5571, 0.2513],
  christmas: [0.9167, 0.5026, 0.5028, 0.2472], 'valentines-day': [0.901, 0.4849, 0.4254, 0.2746], 'womens-day': [0.9022, 0.5462, 0.4066, 0.2426],
  navruz: [0.914, 0.5199, 0.4159, 0.2576], ramadan: [0.7661, 0.5, 0.4, 0.19], 'ramadan-night': [0.8333, 0.5592, 0.4689, 0.2365],
  'eid-al-fitr': [0.9259, 0.4931, 0.4126, 0.2505], 'eid-al-adha': [0.9291, 0.5519, 0.4032, 0.2322],
};
const IMG_BASE = new URL('../../img/frames/', import.meta.url).href;
// The picture's width as a share of the box: wide enough that the avatar keeps at least ~56 % of the box, at most 1.45.
const artWidth = (r) => Math.min(1.45, Math.max(1.12, 0.56 / (2 * r * 1.06)));
// The avatar's share of the box (slightly larger than the inner circle, so no gap shows under the ring).
export function avatarInFrame(id) {
  const m = FRAME_IMAGES[id];
  return m ? Math.min(0.82, 2 * m[3] * artWidth(m[3]) * 1.06) : AVATAR_IN_FRAME;
}
function picture(id, style = '', imgStyle = '') {
  return `<picture class="avf-pic"${style}><source srcset="${IMG_BASE}${id}.avif" type="image/avif"><img src="${IMG_BASE}${id}.png" alt="" loading="lazy" decoding="async" draggable="false"${imgStyle}></picture>`;
}

// Order and groups of the collection (Settings → Profile frames).
export const FRAME_GROUPS = [
  ['rating', 'Rating Rewards'], ['rank', 'Leaderboard Rewards'], ['special', 'Special Achievements'], ['season', 'Seasons & Holidays'],
];
export const TIER_LABEL = {
  beginner: 'Beginner', bronze: 'Bronze', silver: 'Silver', gold: 'Gold', platinum: 'Platinum', diamond: 'Diamond', master: 'Master', grandmaster: 'Grandmaster', legendary: 'Legendary',
  elite: 'Top 100', champion: 'Top 50', royal: 'Top 25', legend: 'Top 10', podium: 'Top 3', 'grand-champion': 'No. 1', veteran: 'Veteran', streak: 'Streak', season: 'Seasonal',
};

// The frame alone, fitted into a square (admin table, small previews).
export function frameSvg(id) {
  if (FRAME_IMAGES[id]) return picture(id, ' style="display:block;width:100%;height:100%"', ' style="display:block;width:100%;height:100%;object-fit:contain"');
  const design = SVG_FRAMES[id];
  if (!design) return '';
  const p = `fr${++seq}-`;
  const { defs, body } = design(p);
  return `<svg class="avf-art" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><defs>${defs}</defs>${body}</svg>`;
}
// The avatar (already sized to the inner circle, see avatarInFrame) inside its frame, in a box of the full size.
export const AVATAR_IN_FRAME = 0.82;
export function frameWrap(avatar, id, size) {
  const m = FRAME_IMAGES[id];
  if (!m) return `<span class="avf" data-frame="${id}" style="--s:${size}px">${avatar}${frameSvg(id)}</span>`;
  const [ar, hx, hy, r] = m, w = artWidth(r);
  const pos = ` style="width:${n2(w * 100)}%;left:${n2(50 - hx * w * 100)}%;top:${n2(50 - hy * ar * w * 100)}%"`;
  return `<span class="avf avf-img" data-frame="${id}" style="--s:${size}px">${avatar}${picture(id, pos)}</span>`;
}
export const hasFrame = (id) => !!(id && (FRAME_IMAGES[id] || SVG_FRAMES[id]));
