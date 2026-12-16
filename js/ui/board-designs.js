// Designer boards a player can choose in Settings → Board, all year round: marble, gold, velvet, stone, neon and
// space, each with its own square materials, frame, outer rings, glow and small corner ornaments.
// A board theme is a row of board_themes (id, name, light, dark; the admin can rename or disable it). When its id has
// a design here, the board wears that design; light/dark stay the flat colours used by mini boards and coordinates.
// Everything is CSS gradients and one small inline SVG per design: no pictures to download, and nothing here touches
// a square's size or position, so moves, dragging and arrows work exactly as on the plain boards.
// A seasonal or holiday chess set (html[data-board-skin], js/ui/chess-sets.js) still takes precedence while it is shown.

const GOLD = ['#fff3c4', '#c9962c', '#f9e29a', '#8f6414'];
const SILVER = ['#f4f4f8', '#6e6e76', '#c9c9d0', '#34343a'];

// board:  l / d   flat colours (= the board_themes row)      lsq / dsq  light / dark square materials
//         bg      what shows under the squares (designs with see-through squares paint the whole board here)
//         lt      light over the squares                     frame / fw  frame band and its width (% of the board)
//         ring    rings outside the board                    glow  coloured glow     rad  corner radius (px)
//         cl / cd coordinate colours on light / dark squares darkSq  dark squares are near black (move dots turn light)
//         orn     corner ornament: [kind, colours]           sq  extra rule for every square (optional)
export const BOARD_DESIGNS = {
  'noir-marble': {
    name: 'Noir Marble', l: '#ebe9e3', d: '#26262a',
    lsq: 'linear-gradient(118deg, transparent 38%, rgba(120,120,132,.3) 39.4%, transparent 41.2%), linear-gradient(32deg, transparent 63%, rgba(140,140,150,.22) 64%, transparent 65.4%), radial-gradient(circle at 28% 22%, #ffffff, #e2e1db 78%)',
    dsq: 'linear-gradient(122deg, transparent 44%, rgba(232,190,92,.4) 45%, transparent 46.4%), linear-gradient(28deg, transparent 66%, rgba(210,210,220,.14) 67%, transparent 68.4%), radial-gradient(circle at 30% 25%, #48484f, #1e1e22 84%)',
    frame: gradient(GOLD), fw: 1.6, rad: 8,
    ring: '0 0 0 1px #2a1d04, 0 0 0 5px #111114, 0 0 0 6px #c9962c, 0 0 0 7px #2a1d04',
    glow: 'rgba(230,180,60,.32)', cl: '#5b5b63', cd: '#e9d39a', darkSq: true, orn: ['filigree', GOLD],
  },
  'lion-gold': {
    name: "Lion's Gold", l: '#9a8d7a', d: '#1f1a15',
    lsq: 'linear-gradient(125deg, transparent 40%, rgba(255,214,120,.38) 41%, transparent 42.4%), radial-gradient(circle at 30% 25%, #ab9d88, #74685a 86%)',
    dsq: 'linear-gradient(118deg, transparent 52%, rgba(255,200,90,.32) 53%, transparent 54.2%), radial-gradient(circle at 30% 25%, #3c3227, #1a1511 88%)',
    lt: 'radial-gradient(ellipse at 50% 0%, rgba(255,205,110,.2), transparent 62%)',
    frame: gradient(GOLD), fw: 1.7, rad: 8,
    ring: '0 0 0 1px #2a1d04, 0 0 0 4px #f0c862, 0 0 0 6px #8f6414, 0 0 0 7px #2a1d04',
    glow: 'rgba(255,190,80,.5)', cl: '#2a2118', cd: '#f0cf7a', darkSq: true, orn: ['lion', GOLD],
  },
  'royal-velvet': {
    name: 'Royal Velvet', l: '#d8c7ee', d: '#4a1f7a',
    lsq: 'radial-gradient(circle at 30% 25%, #f3ebfc, #cbb5e8 88%)',
    dsq: 'linear-gradient(160deg, rgba(255,255,255,.13), transparent 46%), radial-gradient(circle at 35% 30%, #6c36aa, #32114e 92%)',
    frame: gradient(GOLD), fw: 1.6, rad: 10,
    ring: '0 0 0 1px #2a0d40, 0 0 0 5px #5a1f86, 0 0 0 6px #d4a83a, 0 0 0 7px #2a0d40',
    glow: 'rgba(150,90,220,.45)', cl: '#4a1f7a', cd: '#eadcff', orn: ['crown', GOLD],
  },
  'shadow-stone': {
    name: 'Shadow Stone', l: '#8d8d93', d: '#1b1b1f',
    lsq: 'linear-gradient(130deg, transparent 45%, rgba(255,255,255,.2) 46%, transparent 47.4%), radial-gradient(circle at 30% 25%, #a8a8ae, #6b6b72 86%)',
    dsq: 'linear-gradient(112deg, transparent 58%, rgba(178,34,46,.32) 59%, transparent 60.4%), radial-gradient(circle at 30% 25%, #3a3a40, #18181c 88%)',
    frame: gradient(SILVER), fw: 1.5, rad: 6,
    ring: '0 0 0 1px #000, 0 0 0 5px #19191c, 0 0 0 6px #8a1c26, 0 0 0 7px #000',
    glow: 'rgba(170,30,40,.38)', cl: '#1b1b1f', cd: '#c9c9cf', darkSq: true, orn: ['thorn', SILVER],
  },
  neon: {
    name: 'Neon', l: '#7a5cf0', d: '#0c0a1a',
    bg: 'linear-gradient(135deg, #c04dff, #6c5cff 46%, #1fa8ff)',
    lsq: 'linear-gradient(135deg, rgba(255,255,255,.2), rgba(255,255,255,0) 58%)',
    dsq: 'radial-gradient(circle at 50% 50%, #1e1840, #0e0b20)',
    sq: 'box-shadow: inset 0 0 0 1px rgba(170,130,255,.28);',
    frame: 'linear-gradient(135deg, #f06cff, #7a5cff 40%, #36c2ff 70%, #f06cff)', fw: 1.2, rad: 12,
    ring: '0 0 0 1px #d07cff, 0 0 0 4px #0a0816, 0 0 0 5px #3ab0ff, 0 0 0 6px #0a0816',
    glow: 'rgba(150,90,255,.75)', cl: '#0c0a1a', cd: '#cdbbff', darkSq: true, orn: ['neon', ['#ffffff', '#e07cff', '#ffffff', '#36c2ff']],
  },
  cosmos: {
    name: 'Cosmos', l: '#4f7fe0', d: '#0a1030',
    bg: `${stars()}, radial-gradient(ellipse at 28% 32%, rgba(90,125,255,.6), transparent 56%), radial-gradient(ellipse at 76% 72%, rgba(175,85,255,.5), transparent 56%), #050818`,
    lsq: 'linear-gradient(140deg, rgba(130,180,255,.5), rgba(40,85,225,.42))',
    dsq: 'rgba(3,6,22,.58)',
    frame: 'linear-gradient(135deg, #d6e4ff, #4a6fd8 30%, #a6bdff 52%, #22357a 75%, #bcd0ff)', fw: 1.4, rad: 12,
    ring: '0 0 0 1px #0a1240, 0 0 0 5px #070b22, 0 0 0 6px #7f9cff, 0 0 0 7px #0a1240',
    glow: 'rgba(90,130,255,.55)', cl: '#06102e', cd: '#bcd0ff', darkSq: true, orn: ['star', ['#ffffff', '#9fb8ff', '#ffffff', '#4a6fd8']],
  },
  gilded: {
    name: 'Gilded', l: '#e8c468', d: '#16120a',
    lsq: 'linear-gradient(125deg, transparent 40%, rgba(255,255,255,.42) 46%, transparent 52%), linear-gradient(135deg, #f8e08e, #d9a93c 56%, #b8862a)',
    dsq: 'radial-gradient(circle at 30% 25%, #3a3020, #17130b 88%)',
    frame: gradient(GOLD), fw: 2, rad: 8,
    ring: '0 0 0 1px #3a2a08, 0 0 0 4px #f3d27a, 0 0 0 6px #9a6e14, 0 0 0 7px #2a1d04',
    glow: 'rgba(240,190,70,.5)', cl: '#3a2a08', cd: '#f3d27a', darkSq: true, orn: ['crown', GOLD],
  },
  'ivory-marble': {
    name: 'Ivory Marble', l: '#f3f0e9', d: '#c9c3b9',
    lsq: 'linear-gradient(120deg, transparent 42%, rgba(205,160,60,.48) 43%, transparent 44.2%), linear-gradient(28deg, transparent 64%, rgba(190,190,195,.35) 65%, transparent 66.4%), radial-gradient(circle at 30% 25%, #ffffff, #eeeae2 86%)',
    dsq: 'linear-gradient(112deg, transparent 52%, rgba(200,150,50,.45) 53%, transparent 54.2%), radial-gradient(circle at 30% 25%, #d9d4cb, #b4aea4 86%)',
    frame: 'linear-gradient(135deg, #fffaf0, #d9b45a 30%, #fff4d6 52%, #b8913a 75%, #f6e6be)', fw: 1.6, rad: 8,
    ring: '0 0 0 1px #b8a888, 0 0 0 5px #f4f0e8, 0 0 0 6px #d4ad55, 0 0 0 7px #a89878',
    glow: 'rgba(255,236,190,.4)', cl: '#8a7650', cd: '#ffffff', orn: ['filigree', GOLD],
  },
};

export const DESIGN_IDS = Object.keys(BOARD_DESIGNS);
export const designFor = (id) => (id && Object.prototype.hasOwnProperty.call(BOARD_DESIGNS, id) ? BOARD_DESIGNS[id] : null);

function gradient([a, b, c, d]) { return `linear-gradient(135deg, ${a}, ${b} 25%, ${c} 48%, ${d} 72%, ${a})`; }

// a fixed sky of small stars (the same on every visit, so the board never "flickers" between pages)
function stars() {
  const out = [];
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 26; i++) {
    const x = Math.round(rnd() * 1000) / 10, y = Math.round(rnd() * 1000) / 10, big = rnd() > 0.8;
    out.push(`radial-gradient(circle at ${x}% ${y}%, rgba(255,255,255,${big ? 0.95 : 0.7}) 0 ${big ? 1.4 : 0.8}px, transparent ${big ? 2.2 : 1.4}px)`);
  }
  return out.join(', ');
}

// ---- ornaments: an emblem in the middle of the top frame band (a crown, a lion's head, a star …) with engraved
// flourishes along the band, repeated upside down at the bottom for the other player. Drawn in the board's own
// 0–100 box, above the frame and under the pieces; nothing reaches the corners, where the coordinates are.
function emblem(kind, fw) {
  const c = r2(fw / 2), x = 50;
  const lines = (from, to, col = '#3a2a08', op = 0.55) => `<path d="M${x - from} ${c}H${x - to}M${x + from} ${c}H${x + to}" fill="none" stroke="${col}" stroke-width=".16" stroke-linecap="round" opacity="${op}"/>`;
  const dots = (at, r = 0.3, fill = 'url(#g)') => `<circle cx="${x - at}" cy="${c}" r="${r}" fill="${fill}"/><circle cx="${x + at}" cy="${c}" r="${r}" fill="${fill}"/>`;
  switch (kind) {
    case 'filigree': return `${lines(2.4, 13)}${dots(14, 0.34)}<path d="M${x - 2.3} ${c}q.9-1.3 2.3-.2q1.4-1.1 2.3.2q-.9 1.3-2.3.2q-1.4 1.1-2.3-.2z" fill="url(#g)" stroke="#5a3e06" stroke-width=".08"/><path d="M${x} ${r2(c - 0.75)}l.75.75l-.75.75l-.75-.75z" fill="#fff6d0" stroke="#5a3e06" stroke-width=".08"/>`;
    case 'crown': return `${lines(2.6, 12)}${dots(13)}<path d="M${x - 1.6} ${r2(c + 1.1)}l-.35-2.25l1.15.9l.8-1.5l.8 1.5l1.15-.9l-.35 2.25z" fill="url(#g)" stroke="#5a3e06" stroke-width=".1"/><circle cx="${x}" cy="${r2(c - 0.95)}" r=".22" fill="#fff6d0"/>`;
    case 'lion': {
      const m = r2(c + 0.35);
      const mane = Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6; return `<circle cx="${r2(x + Math.cos(a) * 1.05)}" cy="${r2(m + Math.sin(a) * 1.05)}" r=".38"/>`; }).join('');
      return `${lines(2.2, 12)}${dots(13)}<g fill="url(#g)" stroke="#5a3e06" stroke-width=".06">${mane}</g><circle cx="${x}" cy="${m}" r=".85" fill="#f6dc8a" stroke="#6a4a0c" stroke-width=".08"/><g fill="#5a3e06"><circle cx="${r2(x - 0.3)}" cy="${r2(m - 0.17)}" r=".1"/><circle cx="${r2(x + 0.3)}" cy="${r2(m - 0.17)}" r=".1"/><path d="M${r2(x - 0.24)} ${r2(m + 0.2)}h.48l-.24.28z"/></g>`;
    }
    case 'thorn': return `<path d="M${x - 2} ${c}l-.5-.5l-.5.5l-.5-.5l-.5.5l-.5-.5l-.5.5l-.5-.5l-.5.5l-.5-.5l-.5.5M${x + 2} ${c}l.5-.5l.5.5l.5-.5l.5.5l.5-.5l.5.5l.5-.5l.5.5l.5-.5l.5.5" fill="none" stroke="#1a1a1e" stroke-width=".18" stroke-linejoin="round"/><circle cx="${x}" cy="${c}" r="1" fill="#9a1f2b" stroke="#2a0508" stroke-width=".14"/><path d="M${x - 0.55} ${c}a.55.55 0 0 1 1.1 0" fill="none" stroke="#ff8a95" stroke-width=".14" opacity=".8"/>`;
    case 'neon': return `<path d="M${x - 14} ${c}H${x + 14}" stroke="url(#g)" stroke-width=".3" stroke-linecap="round" filter="url(#f)"/><circle cx="${x}" cy="${c}" r=".6" fill="#fff" filter="url(#f)"/>`;
    case 'star': return `${lines(2.2, 9, '#ffffff', 0.35)}${dots(11, 0.22, '#ffffff')}${dots(14, 0.15, '#cfe0ff')}<path d="M${x} ${r2(c - 0.75)}l.4 1.1l1.1.4l-1.1.4l-.4 1.1l-.4-1.1l-1.1-.4l1.1-.4z" transform="translate(0 .35)" fill="url(#g)"/>`;
    default: return '';
  }
}
const r2 = (v) => Math.round(v * 100) / 100;

export function ornamentSvg(design) {
  if (!design.orn) return '';
  const [kind, [a, b, c, d]] = design.orn;
  const one = emblem(kind, design.fw);
  const defs = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".35" stop-color="${b}"/><stop offset=".6" stop-color="${c}"/><stop offset="1" stop-color="${d}"/></linearGradient>${kind === 'neon' ? '<filter id="f" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation=".3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' : ''}</defs>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${defs}${one}<g transform="matrix(-1 0 0 -1 100 100)">${one}</g></svg>`;
}

// ---- CSS ------------------------------------------------------------------------------------------------------
// Only while no seasonal set is shown (or on boards that opt out of it with data-skin-off).
const scope = (id, tail = '') => `html:not([data-board-skin]) .board[data-board='${id}']${tail}, .board[data-skin-off][data-board='${id}']${tail}`;

export function designCss(id) {
  const b = designFor(id); if (!b) return '';
  const fwq = `${r2(b.fw * 8 + 4)}%`; // coordinates move in past the frame
  const svg = ornamentSvg(b);
  const rules = [
    [scope(id), `--light: ${b.l}; --dark: ${b.d}; border-radius: ${b.rad}px; background: ${b.bg || b.d}; box-shadow: ${b.ring}, 0 0 24px ${b.glow}, 0 18px 40px rgba(0,0,0,.38);`],
    [scope(id, ' .sq.light'), `background: ${b.lsq};${b.sq ? ' ' + b.sq : ''}`],
    [scope(id, ' .sq.dark'), `background: ${b.dsq};${b.sq ? ' ' + b.sq : ''}`],
    [scope(id, ' .board-squares::after'), `content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 1; background: ${b.lt || 'none'};`],
    [scope(id, '::after'), `content: ''; position: absolute; inset: 0; z-index: 3; pointer-events: none; border-radius: inherit; padding: ${b.fw}%; background: ${b.frame}; -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); box-shadow: inset 0 0 0 1px rgba(255,255,255,.22);`],
    [scope(id, ' .sq.light .coord'), `color: ${b.cl};`],
    [scope(id, ' .sq.dark .coord'), `color: ${b.cd};`],
    [scope(id, ' .coord.rank'), `left: calc(5% + ${fwq}); top: calc(4% + ${fwq} * .6);`],
    [scope(id, ' .coord.file'), `right: calc(6% + ${fwq} * .6); bottom: calc(4% + ${fwq});`],
  ];
  if (svg) rules.push([scope(id, '::before'), `content: ''; position: absolute; inset: 0; z-index: 4; pointer-events: none; background: url("data:image/svg+xml,${encodeURIComponent(svg)}") center / 100% 100% no-repeat;`]);
  if (b.darkSq) {
    rules.push([scope(id, ' .sq.dark.target::after'), 'background: rgba(255,255,255,.34);']);
    rules.push([scope(id, ' .sq.dark.capture::after'), 'border-color: rgba(255,255,255,.38);']);
  }
  return rules.map(([sel, decl]) => `${sel} { ${decl} }`).join('\n');
}

// the swatch in Settings: one light and one dark square of the design on its frame colour
export const swatchStyle = (id) => { const b = designFor(id); return b ? { light: b.lsq, dark: b.dsq, frame: b.frame, bg: b.bg || '' } : null; };

// All designs together are a few kilobytes of CSS; it is added once, the first time a board module loads.
export function installBoardDesigns() {
  if (typeof document === 'undefined' || document.getElementById('board-designs-css')) return;
  const style = document.createElement('style');
  style.id = 'board-designs-css';
  style.textContent = DESIGN_IDS.map(designCss).join('\n');
  document.head.appendChild(style);
}
