// The chess set of every season and holiday: its own board (plain square colours without patterns, frame, lighting)
// and its own pieces (silhouette family, head styles and materials, drawn by js/ui/set-pieces.js).
// Board and pieces switch together: while html[data-board-skin] names one of these sets, the rules of that set are
// injected once (only the active set, so nothing else is downloaded or parsed) and every board redraws its pieces.

// ---- materials for the pieces ---------------------------------------------------------------------------------
const GOLD = { c: ['#fff4c4', '#e0b44a', '#9a6e14'], e: '#5a3e06' };
const SILVER = { c: ['#ffffff', '#c9d1db', '#7e8896'], e: '#3a424e' };
const ROSE_GOLD = { c: ['#ffe9df', '#e3a48c', '#a8634c'], e: '#6a3326' };
const BRASS = { c: ['#fff0b8', '#d9a43a', '#8f5f12'], e: '#4f3306' };
const BRONZE = { c: ['#ffd9a0', '#c0803a', '#6a3e10'], e: '#3a1e04' };
const LEAF = { c: ['#d8f0c0', '#78b85c', '#3a6e2c'], e: '#22451a' };

// ---- the sets ---------------------------------------------------------------------------------------------------
// board: l/d base colours (also used by mini boards and coordinates), lsq/dsq plain square colours (no patterns), optional mat full-board
// texture (blend, opacity), lt light, frame (fw = its width in % of the board), ring outer rings, rad corner radius.
export const CHESS_SETS = {
  winter: {
    name: 'Frost Crystal', about: 'Frosted ice-glass board with frozen crystal pieces.',
    board: { l: '#eaf2fb', d: '#7d9fc6', g: 'rgba(160,210,255,.5)',
      lsq: 'radial-gradient(circle at 30% 22%, rgba(255,255,255,.85), transparent 55%), linear-gradient(135deg, #f4f9fe, #dbe8f5)',
      dsq: 'linear-gradient(205deg, rgba(255,255,255,.16), transparent 45%), linear-gradient(160deg, #95b6db, #6084b0)',
      lt: 'linear-gradient(160deg, rgba(255,255,255,.22), transparent 40%, rgba(30,60,120,.18))',
      frame: 'linear-gradient(135deg, #ffffff, #c6d8ed 25%, #f6faff 45%, #a8c1de 70%, #eef5fc)', fw: 1.3,
      ring: '0 0 0 1px #7f9fc4, 0 0 0 4px rgba(225,238,252,.95), 0 0 0 5px #7f9fc4, 0 0 30px rgba(160,210,255,.55)', rad: 10 },
    family: 'faceted',
    pieces: { pawn: 'crystal', bishop: 'gem', queen: 'spikes', king: 'snowflake', rook: 'pointed',
      white: { c: ['#ffffff', '#e2eefa', '#a6c3e2'], e: '#33557c', d: '#5f84ae', g: '#ffffff', gs: 0.8, op: 0.95, tex: 'frost', tc: '#ffffff', to: 0.9 },
      black: { c: ['#7393c4', '#2d4b7d', '#0b1a35'], e: '#020a1a', d: '#a8c8ee', g: '#d6e8ff', gs: 0.65, op: 0.97, tex: 'frost', tc: '#cfe4ff', to: 0.55 },
      accent: { c: ['#ffffff', '#d4e6f8', '#8fb0d6'], e: '#33557c' } } },

  spring: {
    name: 'Botanical Garden', about: 'Linen and moss board; porcelain and cherry-wood pieces with leaves.',
    board: { l: '#f5f2e6', d: '#7fa77a', g: 'rgba(160,210,140,.4)',
      lsq: 'linear-gradient(135deg, #f8f5ec, #ede8d8)',
      dsq: 'radial-gradient(circle at 30% 25%, rgba(255,255,255,.18), transparent 60%), linear-gradient(150deg, #8db887, #6b9667)',
      lt: 'radial-gradient(circle at 20% 10%, rgba(255,255,235,.22), transparent 60%)',
      frame: 'linear-gradient(135deg, #8fb87a, #6f9a5e 45%, #86b072 70%, #5e8a4f)', fw: 1.4,
      ring: '0 0 0 1px #4f7a45, 0 0 0 5px #f4cfdb, 0 0 0 6px #4f7a45, 0 0 24px rgba(160,210,140,.4)', rad: 14 },
    family: 'slender',
    pieces: { pawn: 'bud', bishop: 'leaf', queen: 'petals', king: 'flower', rook: 'round', ornament: 'leaves',
      white: { c: ['#ffffff', '#f6f1e4', '#c9bc9b'], e: '#55613a', d: '#7d8f52', g: '#ffffff', gs: 0.6 },
      black: { c: ['#a25d72', '#5c2639', '#200810'], e: '#120306', d: '#f6bccd', g: '#ffd9e4', gs: 0.55 },
      accent: { c: ['#ffe3ec', '#f29bb5', '#b8577a'], e: '#7a2a48' }, accent2: LEAF } },

  summer: {
    name: 'Riviera Brass', about: 'Travertine and turquoise ceramic tiles with art-deco brass pieces.',
    board: { l: '#f3e6cc', d: '#2f9c9a', g: 'rgba(242,181,68,.45)',
      lsq: 'linear-gradient(135deg, #f7ecd6, #ecdcbb)',
      dsq: 'radial-gradient(circle at 28% 22%, rgba(255,255,255,.4), transparent 42%), linear-gradient(145deg, #3db3b0, #1f7d86)',
      lt: 'radial-gradient(circle at 85% 5%, rgba(255,214,120,.32), transparent 55%)',
      frame: 'linear-gradient(135deg, #fff0b8, #d9a43a 30%, #fff3c9 50%, #b07a1d 75%, #f1cf6e)', fw: 1.4,
      ring: '0 0 0 1px #8a5d12, 0 0 0 3px #f2c86a, 0 0 28px rgba(242,181,68,.45)', rad: 6 },
    family: 'deco',
    pieces: { pawn: 'disc', bishop: 'deco', queen: 'fan', king: 'sun', rook: 'stepped',
      white: { c: ['#ffffff', '#f5ecd8', '#cbb588'], e: '#5e4620', d: '#9a7a3c', g: '#ffffff', gs: 0.75 },
      black: { c: ['#41638a', '#152b4a', '#050d1c'], e: '#000000', d: '#f2c86a', g: '#a8d8ff', gs: 0.7 },
      accent: BRASS } },

  autumn: {
    name: 'Amber Woodcarver', about: 'Hand-carved maple and walnut board with chunky wooden pieces and amber inlays.',
    board: { l: '#ebc995', d: '#86502e', g: 'rgba(217,138,43,.4)',
      lsq: 'linear-gradient(180deg, #efd2a2, #e2bc86)',
      dsq: 'linear-gradient(180deg, #94603a, #774325)',
      lt: 'linear-gradient(170deg, rgba(255,190,110,.16), transparent 50%, rgba(80,30,10,.18))',
      frame: 'linear-gradient(180deg, #6b3a1c, #4a2410)', fw: 1.6,
      ring: '0 0 0 2px #e0922e, 0 0 0 3px #3a1a08, 0 0 26px rgba(217,138,43,.42)', rad: 8 },
    family: 'chunky',
    pieces: { pawn: 'amber', bishop: 'mitre', queen: 'leaves', king: 'maple', rook: 'square',
      white: { c: ['#fff6e2', '#f1d8ac', '#b98d52'], e: '#43260a', d: '#7a4a1c', g: '#fff8ea', gs: 0.45, tex: 'grain', tc: '#a06a2c', to: 0.35 },
      black: { c: ['#8f5d3c', '#4e2a16', '#1c0c04'], e: '#0a0402', d: '#f0a850', g: '#f4c79a', gs: 0.4, tex: 'grain', tc: '#140700', to: 0.5 },
      accent: { c: ['#ffe28e', '#f0a020', '#a85a08'], e: '#5a2a00' } } },

  'new-year': {
    name: 'Midnight Crystal', about: 'Polished silver and midnight-crystal board with silver and champagne-gold pieces.',
    board: { l: '#e9edf2', d: '#22325a', g: 'rgba(230,200,110,.5)',
      lsq: 'linear-gradient(135deg, #f7f8fa, #d0d7df 50%, #f1f3f6)',
      dsq: 'radial-gradient(circle at 35% 30%, rgba(160,190,255,.16), transparent 60%), linear-gradient(135deg, #2e4374, #16213f)',
      lt: 'radial-gradient(circle at 50% 0%, rgba(255,230,160,.18), transparent 60%)',
      frame: 'linear-gradient(135deg, #ffffff, #aeb7c3 30%, #ffffff 50%, #8892a0 75%, #e8ecf0)', fw: 1.2,
      ring: '0 0 0 1px #6e7886, 0 0 0 3px #e6c86e, 0 0 0 4px #6e7886, 0 0 34px rgba(230,200,110,.45)', rad: 10 },
    family: 'regal',
    pieces: { pawn: 'ball', bishop: 'mitre', queen: 'starcrown', king: 'starburst', rook: 'square',
      white: { c: ['#ffffff', '#d6dce4', '#858fa0'], e: '#2a313c', d: '#535c6a', g: '#ffffff', gs: 0.95, tex: 'brushed', tc: '#ffffff', to: 0.45 },
      black: { c: ['#e3bc5e', '#94681a', '#3a2604'], e: '#1a1002', d: '#3a2804', g: '#fff3c4', gs: 0.85 },
      accent: GOLD } },

  christmas: {
    name: 'Velvet Ornament', about: 'Cream and evergreen velvet board in a red lacquer frame; pearl and ruby-glass ornament pieces.',
    board: { l: '#f6eedd', d: '#21603f', g: 'rgba(200,57,63,.45)',
      lsq: 'linear-gradient(135deg, #f9f2e3, #efe3c8)',
      dsq: 'radial-gradient(circle at 50% 40%, rgba(255,255,255,.12), transparent 65%), linear-gradient(160deg, #287350, #164430)',
      lt: 'radial-gradient(circle at 50% 100%, rgba(255,200,120,.2), transparent 60%)',
      frame: 'linear-gradient(180deg, #c22a36, #7d121b)', fw: 1.6,
      ring: '0 0 0 1px #4a0a10, 0 0 0 3px #e3c06a, 0 0 0 4px #4a0a10, 0 0 28px rgba(200,57,63,.42)', rad: 12 },
    family: 'ornate',
    pieces: { pawn: 'bauble', bishop: 'flame', queen: 'holly', king: 'star', rook: 'snow',
      white: { c: ['#ffffff', '#f4ead6', '#c6b086'], e: '#54401c', d: '#a8862e', g: '#ffffff', gs: 0.7, tex: 'pearl' },
      black: { c: ['#e8505f', '#9a1426', '#3a0208'], e: '#1a0004', d: '#ffd6a6', g: '#ffccd3', gs: 0.85, op: 0.98 },
      accent: GOLD, accent2: { c: ['#bfe8b0', '#2f8a4a', '#12452a'], e: '#0a2a14' } } },

  'valentines-day': {
    name: 'Rose Quartz', about: 'Rose-quartz and crimson lacquer board with rose-gold trim; porcelain and onyx pieces with hearts.',
    board: { l: '#f9e4e8', d: '#b23a55', g: 'rgba(220,80,110,.45)',
      lsq: 'linear-gradient(135deg, #fdf0f3, #f3d2da)', dsq: 'linear-gradient(135deg, rgba(255,255,255,.2), transparent 42%), linear-gradient(160deg, #c2405e, #8c1c36)',
      lt: 'radial-gradient(circle at 50% 30%, rgba(255,200,215,.2), transparent 65%)',
      frame: 'linear-gradient(135deg, #ffe3d6, #d9967e 30%, #fff0e8 50%, #b8735c 75%, #f3c4b1)', fw: 1.3,
      ring: '0 0 0 1px #8a3f3a, 0 0 26px rgba(220,80,110,.45)', rad: 16 },
    family: 'slender',
    pieces: { pawn: 'rose', bishop: 'teardrop', queen: 'hearts', king: 'heart', rook: 'round',
      white: { c: ['#ffffff', '#fbe7ed', '#d7a0b0'], e: '#64253a', d: '#b45a74', g: '#ffffff', gs: 0.7 },
      black: { c: ['#6e5c66', '#2a2026', '#08050a'], e: '#000000', d: '#f3b3a0', g: '#ffd6e0', gs: 0.75 },
      accent: ROSE_GOLD } },

  'womens-day': {
    name: 'Pearl & Mimosa', about: 'Mother-of-pearl and lilac silk board; pearl and amethyst art-deco pieces.',
    board: { l: '#f8f3ee', d: '#a982bd', g: 'rgba(200,140,210,.42)',
      lsq: 'linear-gradient(120deg, rgba(255,220,240,.55), rgba(220,240,255,.5) 50%, rgba(255,245,215,.55)), #f8f4ef',
      dsq: 'linear-gradient(150deg, #b48cc6, #85599c)',
      lt: 'radial-gradient(circle at 15% 15%, rgba(255,240,180,.22), transparent 60%)',
      frame: 'linear-gradient(135deg, #fff6cf, #e2b84b 35%, #fff3c2 55%, #c4962c)', fw: 1.1,
      ring: '0 0 0 1px #8b6a1f, 0 0 0 4px #f6e7f4, 0 0 0 5px #8b6a1f, 0 0 26px rgba(200,140,210,.4)', rad: 18 },
    family: 'deco',
    pieces: { pawn: 'pearl', bishop: 'bud', queen: 'tiara', king: 'mimosa', rook: 'round',
      white: { c: ['#ffffff', '#f3eef5', '#c4b2c9'], e: '#55366a', d: '#9a7aa8', g: '#ffffff', gs: 0.8, tex: 'pearl' },
      black: { c: ['#a274c0', '#5a2a7a', '#1e0a30'], e: '#0a0012', d: '#f6e3ff', g: '#f0dcff', gs: 0.7 },
      accent: { c: ['#fff6b0', '#f2cc2a', '#b08a08'], e: '#5a4200' }, accent2: LEAF } },

  navruz: {
    name: 'Samarkand Majolica', about: 'Turquoise and lapis ceramic board; white ceramic and pomegranate-glaze pieces with tulips.',
    board: { l: '#f6efdc', d: '#1f6fa0', g: 'rgba(60,170,200,.45)',
      lsq: 'linear-gradient(135deg, #faf4e4, #efe4c8)', dsq: 'radial-gradient(circle at 30% 25%, rgba(255,255,255,.2), transparent 55%), linear-gradient(150deg, #2a82b6, #17587f)',
      lt: 'radial-gradient(circle at 30% 0%, rgba(230,255,240,.2), transparent 60%)',
      frame: 'linear-gradient(135deg, #3cb0cc, #1f7f9c 45%, #2a9bb8 70%, #17647c)', fw: 1.5,
      ring: '0 0 0 1px #0f3d5a, 0 0 0 3px #e9c46a, 0 0 0 4px #0f3d5a, 0 0 24px rgba(60,170,200,.42)', rad: 8 },
    family: 'ornate',
    pieces: { pawn: 'pomegranate', bishop: 'dome', queen: 'tulips', king: 'tulip', rook: 'pointed',
      white: { c: ['#ffffff', '#f2efe6', '#bfb49b'], e: '#1d4a6e', d: '#2a7ab0', g: '#ffffff', gs: 0.75, tex: 'majolica', tc: '#2a8ab8', to: 0.55 },
      black: { c: ['#e8665e', '#a82a2a', '#4a0a0a'], e: '#1a0202', d: '#ffe6b0', g: '#ffe0d6', gs: 0.75, tex: 'majolica', tc: '#ffe0a0', to: 0.4 },
      accent: GOLD, accent2: { c: ['#c8f0c0', '#3a9a5a', '#165a2e'], e: '#0a3018' } } },

  'april-fools': {
    name: 'Pop-Art Jester', about: 'Bright pop-art board in a candy-colour frame; candy-gloss toy pieces in jester caps.',
    board: { l: '#fff4c2', d: '#3ec1d3', g: 'rgba(255,93,143,.45)',
      lsq: 'linear-gradient(135deg, #fff6c8, #ffeea0)',
      dsq: 'linear-gradient(135deg, #4fd0e0, #2aa3b8)',
      frame: 'linear-gradient(90deg, #ff5d8f, #ffd23f 50%, #7b5cff)', fw: 1.6,
      ring: '0 0 0 2px #1a1a1a, 6px 6px 0 2px #1a1a1a', rad: 14 },
    family: 'toy',
    pieces: { pawn: 'bell', bishop: 'swirl', queen: 'jester', king: 'question', rook: 'round',
      white: { c: ['#ffffff', '#fff1a8', '#e0b440'], e: '#2a1e00', d: '#ff3d7f', g: '#ffffff', gs: 0.85 },
      black: { c: ['#a98cff', '#6a46f0', '#2a1080'], e: '#100040', d: '#ffd23f', g: '#ece4ff', gs: 0.85 },
      accent: { c: ['#ffe9f0', '#ff5d8f', '#b8194e'], e: '#6a0a2a' }, accent2: { c: ['#fff6c0', '#ffd23f', '#c09000'], e: '#5a4200' } } },

  'earth-day': {
    name: 'River Stone', about: 'Moss and recycled-paper board; smooth river-stone pieces with sprouts.',
    board: { l: '#ebe6d6', d: '#5d7f4f', g: 'rgba(76,184,106,.42)',
      lsq: 'linear-gradient(135deg, #efebdc, #e2dcc8)', dsq: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.12), transparent 60%), linear-gradient(150deg, #678a57, #4f6f43)',
      lt: 'radial-gradient(circle at 50% 50%, rgba(80,160,230,.10), transparent 70%)',
      frame: 'linear-gradient(135deg, #7a6a52, #5a4c38 40%, #8b7a5e 60%, #4d4030)', fw: 1.6,
      ring: '0 0 0 2px #3c7fb8, 0 0 24px rgba(76,184,106,.42)', rad: 22 },
    family: 'pebble',
    pieces: { pawn: 'pebble', bishop: 'river', queen: 'stones', king: 'sprout', rook: 'stone',
      white: { c: ['#fbfaf5', '#ddd7c8', '#988f7e'], e: '#36362e', d: '#5a6a4a', g: '#ffffff', gs: 0.5, tex: 'speckle', tc: '#6e6452', to: 0.45 },
      black: { c: ['#717671', '#34383a', '#0e1012'], e: '#000000', d: '#9ad08a', g: '#e4ece4', gs: 0.45, tex: 'speckle', tc: '#d0d0c8', to: 0.35 },
      accent: LEAF, accent2: { c: ['#d6ecff', '#4a9ad8', '#1a5a90'], e: '#0a3050' } } },

  'childrens-day': {
    name: 'Toy Box', about: 'Rainbow toy-block board with a crayon frame; glossy plastic toy pieces with balloons.',
    board: { l: '#fff8e6', d: '#ff9a8a', g: 'rgba(255,95,109,.42)',
      lsq: 'radial-gradient(circle at 30% 25%, rgba(255,255,255,.9), transparent 50%), #fff8e6', dsq: 'radial-gradient(circle at 30% 25%, rgba(255,255,255,.45), transparent 50%), #ff9a8a',
      frame: 'linear-gradient(90deg, #ff5f6d, #ffc93c, #5ad17a, #3fa9f5, #a66cff)', fw: 1.8,
      ring: '0 0 0 3px #ffffff, 0 0 0 5px #3fa9f5, 0 0 24px rgba(255,201,60,.45)', rad: 22,
      extra: (s) => `${s} .sq { box-shadow: inset 0 -3px 0 rgba(0,0,0,.12), inset 0 2px 0 rgba(255,255,255,.6); }
        ${['#ff8a8a', '#ffb86b', '#ffe066', '#7fd88f', '#6cc4ff', '#b28cff', '#ff9ad5', '#7fe0d0'].map((c, i) => `${s} .board-squares > .sq.dark:nth-child(n+${i * 8 + 1}):nth-child(-n+${i * 8 + 8}) { background: radial-gradient(circle at 30% 25%, rgba(255,255,255,.45), transparent 50%), ${c}; }`).join('\n')}` },
    family: 'toy',
    pieces: { pawn: 'ball', bishop: 'teardrop', queen: 'points', king: 'balloon', rook: 'round',
      white: { c: ['#ffffff', '#f4f4f8', '#b6bacb'], e: '#262a48', d: '#ff5f6d', g: '#ffffff', gs: 0.95 },
      black: { c: ['#6684ff', '#2a3ed0', '#0e1660'], e: '#060a30', d: '#ffc93c', g: '#e0e8ff', gs: 0.9 },
      accent: { c: ['#fff6c8', '#ffc93c', '#d08a00'], e: '#5a3c00' }, accent2: { c: ['#ffd0d6', '#ff4d5e', '#b0101e'], e: '#5a0008' } } },

  'world-chess-day': {
    name: 'Grandmaster Marble', about: 'White and rosso stone board with gold inlay; tournament boxwood and ebony pieces with gold crowns.',
    board: { l: '#f2efea', d: '#8a3e34', g: 'rgba(230,200,110,.55)',
      lsq: 'linear-gradient(135deg, #fbfaf7, #e6e2db)', dsq: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.12), transparent 60%), linear-gradient(150deg, #9a4a3e, #74302a)',
      lt: 'linear-gradient(160deg, rgba(255,235,180,.16), transparent 45%, rgba(0,0,0,.14))',
      frame: 'linear-gradient(180deg, #6a2b1a, #42170c)', fw: 1.6,
      ring: '0 0 0 1px #000, 0 0 0 3px #e6c86e, 0 0 0 4px #000, 0 0 32px rgba(230,200,110,.5)', rad: 6,
      extra: (s) => `${s} .sq { box-shadow: inset 0 0 0 1px rgba(214,178,84,.55); }` },
    family: 'regal',
    pieces: { pawn: 'ball', bishop: 'mitre', queen: 'points', king: 'cross', rook: 'square',
      white: { c: ['#fff5d9', '#ebcf9c', '#ad854c'], e: '#33220a', d: '#6a4a1a', g: '#fff8e6', gs: 0.55, tex: 'grain', tc: '#9a7034', to: 0.3 },
      black: { c: ['#5e4e44', '#241a14', '#050302'], e: '#000000', d: '#e6c86e', g: '#e8dcc8', gs: 0.6, tex: 'grain', tc: '#000000', to: 0.4 },
      accent: GOLD } },

  'world-teachers-day': {
    name: 'Chalk & Pencil', about: 'Chalkboard-green and paper-white board in a wooden frame; hexagonal pencil-cut chalk and graphite pieces.',
    board: { l: '#fbfaf2', d: '#3c5e50', g: 'rgba(127,196,239,.4)',
      lsq: 'linear-gradient(135deg, #fdfcf6, #f2f0e2)',
      dsq: 'radial-gradient(ellipse at 40% 35%, rgba(255,255,255,.12), transparent 65%), linear-gradient(160deg, #43685a, #30503f)',
      lt: 'radial-gradient(circle at 20% 0%, rgba(255,250,220,.18), transparent 60%)',
      frame: 'linear-gradient(180deg, #c08e55, #8c5e2f)', fw: 1.8,
      ring: '0 0 0 1px #5a3a18, 0 0 24px rgba(127,196,239,.35)', rad: 6 },
    family: 'faceted',
    pieces: { pawn: 'gem', bishop: 'pencil', queen: 'gem', king: 'mortarboard', rook: 'square',
      white: { c: ['#ffffff', '#f1efe6', '#bab5a5'], e: '#28352e', d: '#3d5a4c', g: '#ffffff', gs: 0.35, tex: 'chalk', tc: '#a8a494', to: 0.6 },
      black: { c: ['#6e7684', '#2f353e', '#0b0e12'], e: '#000000', d: '#ffd34d', g: '#dde3ec', gs: 0.55 },
      accent: { c: ['#fff3a8', '#f5c518', '#b08a00'], e: '#5a4200' } } },

  halloween: {
    name: 'Haunted Manor', about: 'Aged parchment and plum board in an iron frame; bone and obsidian gothic pieces.',
    board: { l: '#e8d6ad', d: '#4e2c63', g: 'rgba(255,140,26,.5)',
      lsq: 'radial-gradient(circle at 50% 50%, transparent 55%, rgba(90,50,15,.18)), linear-gradient(135deg, #eedfb9, #dcc595)',
      dsq: 'radial-gradient(circle at 50% 45%, rgba(170,100,210,.32), transparent 70%), linear-gradient(160deg, #5a3472, #3a1f4c)',
      lt: 'radial-gradient(circle at 50% 50%, transparent 50%, rgba(20,0,30,.38))',
      frame: 'linear-gradient(135deg, #3a3440, #1a161e 50%, #4a4250)', fw: 1.5,
      ring: '0 0 0 1px #000, 0 0 0 3px #ff8c1a, 0 0 34px rgba(255,140,26,.55)', rad: 4 },
    family: 'gothic',
    pieces: { pawn: 'pumpkin', bishop: 'hood', queen: 'thorns', king: 'gothic', rook: 'spikes',
      white: { c: ['#fffaf0', '#ece0c6', '#a8946e'], e: '#241a0c', d: '#5e4628', g: '#ffffff', gs: 0.45 },
      black: { c: ['#5e4c74', '#22162e', '#050208'], e: '#000000', d: '#ff9a3c', g: '#bda4e4', gs: 0.6 },
      accent: { c: ['#ffd08a', '#ff8c1a', '#b04a00'], e: '#4a1a00' }, accent2: { c: ['#b8d890', '#5a8a3a', '#2a4a18'], e: '#16280a' } } },

  thanksgiving: {
    name: 'Harvest Table', about: 'Oat and sage board in a honey-wood frame; oat-cream and copper pottery pieces with acorns and wheat.',
    board: { l: '#ecd9b0', d: '#66763f', g: 'rgba(217,130,43,.42)',
      lsq: 'linear-gradient(135deg, #f0dfba, #e6d0a2)',
      dsq: 'radial-gradient(circle at 35% 30%, rgba(255,240,200,.14), transparent 60%), linear-gradient(150deg, #73844a, #56652f)',
      lt: 'linear-gradient(170deg, rgba(255,210,140,.18), transparent 55%)',
      frame: 'linear-gradient(135deg, #d2a060, #a8743a 45%, #c8944f 70%, #8e5f2c)', fw: 1.7,
      ring: '0 0 0 2px #6b3d17, 0 0 26px rgba(217,130,43,.42)', rad: 12 },
    family: 'pebble',
    pieces: { pawn: 'acorn', bishop: 'wheat', queen: 'points', king: 'wheat', rook: 'round',
      white: { c: ['#fffaec', '#efdcb2', '#b6935c'], e: '#43290c', d: '#8a5a20', g: '#ffffff', gs: 0.5 },
      black: { c: ['#cf7a3e', '#7c3a14', '#2a1004'], e: '#120600', d: '#ffd9a0', g: '#ffd0a0', gs: 0.65 },
      accent: { c: ['#ffe6a8', '#d6a046', '#8a5a12'], e: '#4a2e04' } } },

  ramadan: {
    name: 'Lantern Night', about: 'Ivory and night-indigo board in a gold frame; ivory and onyx minaret pieces with lanterns and crescents.',
    board: { l: '#f3ead3', d: '#1d3f66', g: 'rgba(230,200,110,.5)',
      lsq: 'linear-gradient(135deg, #f8f1de, #eadfc2)', dsq: 'radial-gradient(circle at 50% 40%, rgba(120,160,230,.18), transparent 70%), linear-gradient(160deg, #24497a, #142d4f)',
      lt: 'radial-gradient(circle at 50% 0%, rgba(255,215,130,.24), transparent 60%)',
      frame: 'linear-gradient(135deg, #fff1b8, #d4a93f 30%, #fff4c8 50%, #a8801f 75%, #ecd07a)', fw: 1.5,
      ring: '0 0 0 1px #5a420c, 0 0 0 4px #0d1a38, 0 0 0 5px #d4a93f, 0 0 32px rgba(230,200,110,.45)', rad: 10 },
    family: 'minaret',
    pieces: { pawn: 'lantern', bishop: 'dome', queen: 'domes', king: 'crescent', rook: 'arch',
      white: { c: ['#fffdf4', '#f1e8d0', '#baa476'], e: '#3a2e10', d: '#a8862e', g: '#ffffff', gs: 0.6, tex: 'veins', tc: '#cdb682', to: 0.6 },
      black: { c: ['#5e5e6c', '#202028', '#050507'], e: '#000000', d: '#e6c86e', g: '#eeeef6', gs: 0.75 },
      accent: GOLD } },

  'eid-al-fitr': {
    name: 'Emerald Palace', about: 'Champagne satin and burgundy velvet board in a gold frame; white-marble and malachite pieces with pearls and a crescent.',
    board: { l: '#f4e6bf', d: '#6e1a32', g: 'rgba(243,210,122,.55)',
      lsq: 'linear-gradient(135deg, rgba(255,255,255,.5), transparent 45%, rgba(255,255,255,.3) 60%, transparent 70%), linear-gradient(135deg, #f7ebc8, #ead6a2)',
      dsq: 'radial-gradient(circle at 50% 40%, rgba(255,255,255,.1), transparent 65%), linear-gradient(160deg, #7e2240, #551026)',
      lt: 'radial-gradient(circle at 50% 10%, rgba(255,240,190,.24), transparent 60%)',
      frame: 'linear-gradient(135deg, #fff1b8, #e0b44a 30%, #fff4c8 50%, #a8801f 75%, #ecd07a)', fw: 1.3,
      ring: '0 0 0 1px #5a420c, 0 0 0 4px #0e6a44, 0 0 0 5px #e0b44a, 0 0 34px rgba(243,210,122,.5)', rad: 14 },
    family: 'ornate',
    pieces: { pawn: 'pearl', bishop: 'dome', queen: 'gem', king: 'crescentStar', rook: 'arch',
      white: { c: ['#ffffff', '#f2efe8', '#bcb39e'], e: '#463a18', d: '#b8902e', g: '#ffffff', gs: 0.7, tex: 'veins', tc: '#c9a24a', to: 0.65 },
      black: { c: ['#3fc085', '#0e6a44', '#022a18'], e: '#00140a', d: '#f3d27a', g: '#c8ffe4', gs: 0.7, tex: 'bands', tc: '#013a20', to: 0.5 },
      accent: GOLD } },

  'eid-al-adha': {
    name: 'Desert Sandstone', about: 'Sand and teal stone board in a bronze frame; alabaster and bronze carved pieces.',
    board: { l: '#efe0c0', d: '#2f6b62', g: 'rgba(217,169,74,.45)',
      lsq: 'linear-gradient(135deg, #f3e6c8, #e4d0a6)',
      dsq: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.12), transparent 60%), linear-gradient(150deg, #37796f, #255650)',
      lt: 'linear-gradient(180deg, rgba(255,225,160,.18), transparent 55%)',
      frame: 'linear-gradient(135deg, #f0c98a, #a8702c 35%, #e8b86f 55%, #7a4b18)', fw: 1.5,
      ring: '0 0 0 1px #4a2a0a, 0 0 26px rgba(217,169,74,.42)', rad: 8 },
    family: 'chunky',
    pieces: { pawn: 'disc', bishop: 'dome', queen: 'gem', king: 'octastar', rook: 'arch',
      white: { c: ['#ffffff', '#f4ecdc', '#c4ae88'], e: '#4a3010', d: '#8a5a28', g: '#ffffff', gs: 0.55, tex: 'speckle', tc: '#a8865a', to: 0.35 },
      black: { c: ['#d89c5c', '#8a5420', '#2e1804'], e: '#140a00', d: '#ffe0a8', g: '#ffdcae', gs: 0.85 },
      accent: BRONZE } },
};

export const SET_IDS = Object.keys(CHESS_SETS);
export const setFor = (id) => (id && Object.prototype.hasOwnProperty.call(CHESS_SETS, id) ? CHESS_SETS[id] : null);

// The set shown on the boards right now (null: standard pieces and board).
export function activeSkin() {
  if (typeof document === 'undefined') return null;
  const id = document.documentElement.dataset.boardSkin;
  return setFor(id) ? id : null;
}

// CSS of one set: the variables read by the generic board rules in css/site-themes.css plus a few set-only rules.
export function setCss(id) {
  const set = setFor(id); if (!set) return '';
  const b = set.board, sel = `html[data-board-skin='${id}']`;
  const vars = { '--sk-l': b.l, '--sk-d': b.d, '--sk-g': b.g, '--sk-f': 'transparent', '--sk-lsq': b.lsq, '--sk-dsq': b.dsq, '--sk-mat': b.mat || 'none', '--sk-blend': b.blend || 'normal',
    '--sk-mo': b.mo ?? 0, '--sk-lt': b.lt || 'none', '--sk-frame': b.frame, '--sk-fw': `${b.fw}%`, '--sk-fwq': `${b.fw * 8}%`, '--sk-ring': b.ring, '--sk-rad': `${b.rad}px`, '--sk-tex': 'none' };
  const decl = Object.entries(vars).map(([k, v]) => `${k}: ${v};`).join(' ');
  return `${sel} { ${decl} }\n${b.extra ? b.extra(`${sel} .board:not([data-skin-off])`) : ''}`;
}

// ---- switching: inject the active set's CSS and tell the boards ---------------------------------------------------
const listeners = new Set();
export function onSkinChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
let current;
function sync() {
  const id = activeSkin();
  if (id === current) return;
  current = id;
  let style = document.getElementById('chess-set-css');
  if (id) {
    if (!style) { style = document.createElement('style'); style.id = 'chess-set-css'; document.head.appendChild(style); }
    style.textContent = setCss(id);
  } else style?.remove();
  for (const fn of [...listeners]) { try { fn(id); } catch (e) { console.error(e); } }
}
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-board-skin'] });
  sync();
}
