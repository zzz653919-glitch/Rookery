// Seasonal & holiday chess sets: every design has its own complete set (board + pieces), all twelve pieces draw
// cleanly in the standard 100×100 box, and no two sets are the same design with other colours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHESS_SETS, SET_IDS, setCss, setFor } from '../js/ui/chess-sets.js';
import { setPieceSvg, FAMILIES, PIECE_PARTS } from '../js/ui/set-pieces.js';
import { HOLIDAY_DESIGNS, SEASON_DESIGNS } from '../server/site-themes.mjs';

const TYPES = ['k', 'q', 'r', 'b', 'n', 'p'];

test('every holiday and season design has its own chess set; custom themes keep the standard pieces', () => {
  assert.deepEqual([...SET_IDS].sort(), [...HOLIDAY_DESIGNS, ...SEASON_DESIGNS].sort());
  assert.equal(setFor('none'), null);
  assert.equal(setFor('__proto__'), null);
  assert.equal(setFor(undefined), null);
});

test('all twelve pieces of every set draw in the standard box with valid values', () => {
  for (const id of SET_IDS) for (const c of ['w', 'b']) for (const t of TYPES) {
    const svg = setPieceSvg(t, c, CHESS_SETS[id]);
    assert.match(svg, /^<svg class="piece-svg set-piece [wb]" viewBox="0 0 100 100"/, `${id} ${c}${t}`);
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/, `${id} ${c}${t}`);
    assert.ok(svg.length < 16000, `${id} ${c}${t} stays light (${svg.length} bytes)`);
  }
  // gradient ids are unique per piece, so 32 pieces on one board never share or lose their materials
  const a = setPieceSvg('p', 'w', CHESS_SETS.winter), b = setPieceSvg('p', 'w', CHESS_SETS.winter);
  assert.notEqual(a.match(/id="([^"]+)b"/)[1], b.match(/id="([^"]+)b"/)[1]);
});

test('every set uses existing parts, and no two sets share the same pieces and board', () => {
  const seen = new Set(), boards = new Set();
  for (const id of SET_IDS) {
    const s = CHESS_SETS[id], p = s.pieces;
    assert.ok(FAMILIES[s.family], `${id}: family ${s.family}`);
    assert.ok(PIECE_PARTS.PAWN[p.pawn] && PIECE_PARTS.BISHOP[p.bishop] && PIECE_PARTS.QUEEN[p.queen] && PIECE_PARTS.KING[p.king] && PIECE_PARTS.ROOK[p.rook], `${id}: head styles exist`);
    assert.ok(p.white?.c?.length === 3 && p.black?.c?.length === 3 && p.accent?.c?.length === 3, `${id}: materials`);
    assert.notEqual(p.pawn, p.bishop, `${id}: pawn and bishop heads must look different`);
    const shape = [s.family, p.pawn, p.bishop, p.queen, p.king, p.rook].join('/');
    assert.ok(!seen.has(shape), `${id}: the same piece shapes as another set (${shape})`); seen.add(shape);
    const look = [s.board.lsq, s.board.dsq, s.board.frame].join('|');
    assert.ok(!boards.has(look), `${id}: the same board as another set`); boards.add(look);
    assert.ok(s.name && s.about, `${id}: name and description for the Settings preview`);
  }
});

test('the CSS of a set only targets that set and feeds the generic board rules', () => {
  for (const id of SET_IDS) {
    const css = setCss(id);
    assert.ok(css.startsWith(`html[data-board-skin='${id}'] {`), id);
    for (const v of ['--sk-l', '--sk-d', '--sk-lsq', '--sk-dsq', '--sk-frame', '--sk-fw', '--sk-ring', '--sk-rad']) assert.ok(css.includes(`${v}: `), `${id} ${v}`);
    assert.doesNotMatch(css, /undefined|NaN/, id);
  }
  assert.equal(setCss('none'), '');
  const generic = readFileSync(new URL('../css/site-themes.css', import.meta.url), 'utf8');
  assert.match(generic, /\.sq\.dark \{ background: var\(--sk-dsq, var\(--dark\)\); \}/);
  assert.match(generic, /\.board:not\(\[data-skin-off\]\)::after \{[^}]*pointer-events: none/, 'the frame never catches a click or drag');
  assert.match(generic, /\.board:not\(\[data-skin-off\]\)::after \{[^}]*z-index: 4;/, 'the frame stays under the pieces (z-index 5)');
});

test('the set names and descriptions are translated', () => {
  const rows = readFileSync(new URL('../scripts/i18n/ui.rows.txt', import.meta.url), 'utf8').split('\n').map((l) => l.split(' ||| ')[0].trim());
  for (const id of SET_IDS) for (const s of [CHESS_SETS[id].name, CHESS_SETS[id].about]) assert.ok(rows.includes(s), `${id}: "${s}"`);
});

test('the twelve standard pieces draw cleanly in every piece theme; avatars and swatches skip the seasonal set', async () => {
  const { pieceSvg, PIECE_THEMES } = await import('../js/ui/pieces.js');
  for (const th of PIECE_THEMES) for (const c of ['w', 'b']) for (const t of TYPES) {
    const svg = pieceSvg(t, c, th.id, null);
    assert.match(svg, /^<svg class="piece-svg [wb]" viewBox="0 0 100 100"/, `${th.id} ${c}${t}`);
    assert.doesNotMatch(svg, /NaN|undefined|Infinity|set-piece/, `${th.id} ${c}${t}`);
    assert.ok(svg.length < 16000, `${th.id} ${c}${t} stays light`);
  }
  assert.match(pieceSvg('n', 'w', 'classic', 'winter'), /set-piece/, 'an active seasonal skin swaps in its own set');
});

test('every release reaches returning visitors: the worker is registered with the release version', () => {
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /register\(version \? `sw\.js\?v=\$\{encodeURIComponent\(version\)\}` : 'sw\.js'\)/);
  assert.match(app, /fetch\('precache\.json', \{ cache: 'no-store' \}\)/);
});

test('glazed holiday sets: painted motifs and gold trim draw for every piece', () => {
  const glazed = SET_IDS.filter((id) => CHESS_SETS[id].pieces.white.motif);
  assert.ok(glazed.length >= 15, `${glazed.length} sets have painted pieces`);
  for (const id of glazed) for (const c of ['w', 'b']) {
    const m = CHESS_SETS[id].pieces[c === 'w' ? 'white' : 'black'];
    assert.ok(m.motif && m.mc && m.z > 0 && m.z <= 1, `${id} ${c}: motif, colour and glaze`);
    for (const t of TYPES) {
      const svg = setPieceSvg(t, c, CHESS_SETS[id]);
      const pid = svg.match(/id="(ps\d+-)b"/)[1];
      assert.ok(svg.includes(`<pattern id="${pid}m"`) && svg.includes(`url(#${pid}m)`), `${id} ${c}${t}: motif painted`);
      assert.ok(svg.includes(`url(#${pid}z)`) || svg.includes(`url(#${pid}zr)`), `${id} ${c}${t}: glazed`);
      assert.doesNotMatch(svg, /NaN|undefined|Infinity/, `${id} ${c}${t}`);
    }
  }
  // gold trim: collars in the accent metal; trim 'all' also the base
  const k = setPieceSvg('k', 'w', CHESS_SETS['new-year']);
  assert.ok((k.match(/url\(#ps\d+-a\)/g) || []).length >= 4, 'new-year king has gold collars, rim and base');
});
