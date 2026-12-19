// Motion system (js/ui/motion.js + css/motion.css): loaded, works offline, never takes over scrolling, respects reduced
// motion, stays away from the playing board, adds no dependency and keeps its states and tiers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const js = read('js/ui/motion.js'), css = read('css/motion.css');

test('motion: stylesheet and script are loaded and in the offline copy', () => {
  const html = read('index.html'), app = read('js/app.js');
  const pre = JSON.parse(read('precache.json'));
  assert.match(html, /<link rel="stylesheet" href="css\/motion\.css">/);
  assert.match(app, /import \{ startMotion, enterView, leaveView \} from '\.\/ui\/motion\.js'/);
  assert.match(app, /startMotion\(\)/);
  assert.match(app, /leaveView\(\)/);
  assert.match(app, /enterView\(view, r\.name\)/);
  assert.ok(pre.files.includes('css/motion.css') && pre.files.includes('js/ui/motion.js'));
});

test('motion: no new dependency, only the app\'s own modules', () => {
  const imports = [...js.matchAll(/(?:from |import\()\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(imports.sort(), ['../i18n/core.js', './frame-motion.js', './pieces.js']);
});

test('motion: scrolling is never taken over', () => {
  assert.doesNotMatch(js, /addEventListener\(\s*'(wheel|mousewheel|touchmove|touchstart|keydown)'/);
  assert.match(js, /addEventListener\('scroll', onScroll, \{ passive: true \}\)/);
  // every scroll / pointer listener is passive; the only click handler acts on in-page #links
  const calls = [...js.matchAll(/addEventListener\('(scroll|pointermove|pointerdown|pointerleave|resize)'[^\n]*(?:\n(?!\s*(?:document\.|addEventListener|\}\)?;?$))[^\n]*)*/g)];
  assert.ok(calls.length >= 6);
  for (const m of calls) assert.match(m[0], /passive: true/, m[0]);
  assert.doesNotMatch(css, /scroll-behavior/);
  assert.match(js, /IntersectionObserver/);
});

test('motion: element states and device tiers', () => {
  for (const s of ['waiting', 'approaching', 'entering', 'suspended', 'active']) assert.match(js, new RegExp(`'${s}'`));
  for (const tier of ['full', 'tablet', 'mobile', 'lite', 'reduced']) assert.match(js, new RegExp(`'${tier}'`));
  assert.match(js, /if \(reduce\.matches \|\| !\('IntersectionObserver' in window\)\) return 'reduced'/);
  assert.match(js, /root\.classList\.toggle\('mo', on\(\)\)/);
  // big blocks are spaced out, outdated timers are cancelled when the page changes, a page seen before is not replayed
  assert.match(js, /bigGap/);
  assert.match(js, /for \(const id of timers\) clearTimeout\(id\)/);
  assert.match(js, /quick = seen\.has\(key\)/);
});

test('motion: reduced motion and print show everything at once', () => {
  const rm = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(rm, /\.rv, \.rv \*, \.mo-wi, \.mo-ch \{ opacity: 1 !important; transform: none !important; clip-path: none !important; -webkit-mask: none !important; mask: none !important; animation: none !important; \}/);
  assert.match(rm, /animation: none !important/);
  assert.match(css, /@media print/);
  // a hidden reveal state only exists while the script has switched motion on (".mo"), or for a device tier the
  // script never sets with reduced motion
  const hidden = [...css.matchAll(/^([^{}@/\n]*\.rv(?:\[[^\]]*\])?:not\(\.rv-in\)[^{\n]*)\{/gm)].map((m) => m[1]);
  assert.ok(hidden.length >= 8);
  for (const sel of hidden) for (const part of sel.split(/,(?![^(]*\))/)) assert.match(part.trim(), /^(\.mo |\.mo-prop\.mo |\.mo:not\(\.mo-prop\) |:root\[data-mo-tier='lite'\] )/, part);
  // the hero board waits hidden only while motion is on
  assert.match(css, /^\.mo \.mini-board\[data-mo-build='wait'\]/m);
  // never clipped to nothing: IntersectionObserver must still see the element to reveal it
  assert.doesNotMatch(css, /:not\(\.rv-in\)[^{]*\{[^}]*inset\((0 0 100%|100% 0 0 0|0 100% 0 0)/);
  // layer hints only while something is about to move
  for (const m of css.matchAll(/^([^{\n]*)\{[^}]*will-change/gm)) assert.match(m[1], /data-mo-state/);
});

test('motion: every kind of element is assembled, not just faded in', () => {
  const kinds = [...js.matchAll(/^  \['[^']+', '(\w+)', \d\],$/gm)].map((m) => m[1]);
  assert.deepEqual(kinds, ['text', 'checker', 'knight', 'core', 'row', 'shard', 'panel', 'build', 'struct']);
  // each construction has its hidden state and its assembly, and nothing is built by a plain fade (only content the
  // visitor opens in place fades)
  for (const k of kinds) {
    assert.match(css, new RegExp(`\\.rv:not\\(\\.rv-in\\)\\[data-rv='${k}'\\]|data-rv='${k}'\\]:not\\(\\.rv-in\\)|\\.rv\\[data-rv='${k}'\\]`), k);
    if (k !== 'text') assert.match(css, new RegExp(`\\.rv\\.rv-in\\[data-rv='${k}'\\]`), k);
  }
  for (const k of ['rise', 'side', 'scale', 'slide', 'clip']) assert.doesNotMatch(css, new RegExp(`data-rv='${k}'`), k);
  // constructions wait for the launch screen, and everything is finished before the marks are removed
  assert.match(js, /if \(splashUp\(\)\) \{ later\(\(\) => requestAnimationFrame\(runQueue\), 120\); return; \}/);
  assert.match(js, /cleanup: 1500/);
  // no element is added for the constructions: masks, outlines and clip paths only
  assert.doesNotMatch(js, /createElement\('(i|div|span)'\)[^;]*mo-build/);
});

test('motion: the playing board and exercise pages are left alone', () => {
  for (const r of ['computer', 'local', 'online', 'game', 'analysis', 'puzzles', 'lesson']) assert.match(js, new RegExp(`'${r}'`));
  assert.match(js, /NO_REVEAL_IN = '\.board-wrap, \.board,/);
  assert.match(js, /if \(board \|\| !on\(\)\) return;/);
  // board feedback only on the pseudo-elements of the few squares that change, switched off with the board's own setting
  for (const m of css.matchAll(/^(\.sq[^{]*)\{/gm)) assert.match(m[1], /^\.sq\.(target|capture|selected|check)::(after|before) $/, m[1]);
  assert.match(css, /\.board\.no-anim \.sq::before, \.board\.no-anim \.sq::after \{ animation: none; \}/);
  // hover effects and the mouse tilt only for a real pointer
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\)/);
  assert.match(js, /if \(tier !== 'full' \|\| e\.pointerType !== 'mouse'\) return;/);
});
