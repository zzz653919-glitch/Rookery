// Designer boards: every design has a board_themes row with the same colours (new databases through the seed,
// existing ones through migration 022), its CSS is complete, and it never overrides a seasonal chess set.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOARD_DESIGNS, DESIGN_IDS, designCss, designFor, ornamentSvg } from '../js/ui/board-designs.js';
import { BOARD_THEMES } from '../js/ui/pieces.js';
import { BUILTIN_BOARD_THEMES } from '../server/defaults.mjs';

test('every design is a built-in board theme with the same colours, on the server and in the offline list', () => {
  const migration = readFileSync(new URL('../server/migrations/022_designer_boards.sql', import.meta.url), 'utf8');
  for (const id of DESIGN_IDS) {
    const d = BOARD_DESIGNS[id];
    for (const list of [BUILTIN_BOARD_THEMES, BOARD_THEMES]) {
      const row = list.find((b) => b.id === id);
      assert.ok(row, `${id} is listed`);
      assert.deepEqual([row.name, row.light, row.dark], [d.name, d.l, d.d], id);
    }
    assert.ok(migration.includes(`('${id}', '${d.name.replace(/'/g, "''")}', '${d.l}', '${d.d}')`), `${id} in migration 022`);
  }
  // the plain boards keep their place and look
  assert.deepEqual(BUILTIN_BOARD_THEMES.slice(0, 5).map((b) => b.id), ['forest', 'walnut', 'slate', 'sand', 'midnight']);
  assert.equal(designFor('forest'), null);
  assert.equal(designFor('__proto__'), null);
});

test('design CSS is complete and stays out of the way of seasonal sets', () => {
  for (const id of DESIGN_IDS) {
    const css = designCss(id);
    assert.doesNotMatch(css, /NaN|undefined|null|Infinity/, id);
    for (const part of ['.sq.light', '.sq.dark', '::after', '::before', '.coord.rank', 'box-shadow']) assert.ok(css.includes(part), `${id}: ${part}`);
    // every rule is scoped to boards without a seasonal set (or that opted out of it)
    for (const rule of css.split('\n')) {
      const sel = rule.slice(0, rule.indexOf('{'));
      for (const one of sel.split(', ')) assert.match(one.trim(), /^(html:not\(\[data-board-skin\]\) \.board|\.board\[data-skin-off\])\[data-board='[a-z-]+'\]/, `${id}: ${one}`);
    }
    // braces balance, so one design can never swallow the rules after it
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, id);
    const svg = ornamentSvg(BOARD_DESIGNS[id]);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 100 100">.*<\/svg>$/, id);
    assert.ok(svg.length < 6000, `${id} ornament stays small (${svg.length})`);
  }
  assert.equal(designCss('forest'), '');
});
