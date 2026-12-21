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
  // never clipped to nothing: IntersectionObserver must still see the element to reveal it (the observed element is
  // the .rv block itself; text lines inside it may wait clipped, the block stays visible to the observer)
  for (const m of css.matchAll(/^([^{}\n]*:not\(\.rv-in\)[^{\n]*)\{([^}]*)\}/gm)) {
    if (!/inset\((0 0 100%|100% 0 0 0|0 100% 0 0)/.test(m[2])) continue;
    // every hidden state here applies to something inside the block (a descendant), never to the block itself
    for (const n of m[1].matchAll(/:not\(\.rv-in\)(\[[^\]]*\])*/g)) assert.match(m[1].slice(n.index + n[0].length), /^\s+\S/, 'the observed block itself would be clipped: ' + m[1]);
  }
  // layer hints only while something is about to move
  for (const m of css.matchAll(/^([^{\n]*)\{[^}]*will-change/gm)) assert.match(m[1], /data-mo-state/);
});

test('motion: every kind of element is assembled, not just faded in', () => {
  const kinds = [...js.matchAll(/^  \['[^']+', '(\w+)', \d\],$/gm)].map((m) => m[1]);
  assert.deepEqual(kinds, ['text', 'checker', 'knight', 'medal', 'spiral', 'core', 'row', 'shard', 'panel', 'build', 'struct']);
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
  assert.match(js, /if \(!PANEL_ROUTES\.has\(name\)\) return;/);
  assert.match(js, /const PANEL_ROUTES = new Set\(\['analysis'\]\)/);
  // only study boards are set up (once, by a mask, never while the board's own animations are off); never the boards
  // games are played on
  assert.match(js, /const STUDY = new Set\(\['analysis', 'openings', 'endgames', 'lesson'\]\)/);
  for (const r of ['computer', 'local', 'online', 'game', 'puzzles', 'test', 'welcome', 'stream']) assert.doesNotMatch(js.match(/const STUDY = [^\n]*/)[0], new RegExp(`'${r}'`));
  assert.match(js, /if \(b\.classList\.contains\('no-anim'\) \|\| b\.dataset\.moSet \|\| tier === 'lite'\) return;/);
  const boardRules = [...css.matchAll(/^([^{}\n]*\.board\[data-mo-set[^{]*)\{([^}]*)\}/gm)];
  assert.ok(boardRules.length >= 3);
  for (const [, , body] of boardRules) assert.doesNotMatch(body, /pointer-events|transform|translate|scale/);
  // board feedback only on the pseudo-elements of the few squares that change, switched off with the board's own setting
  for (const m of css.matchAll(/^(\.sq[^{]*)\{/gm)) assert.match(m[1], /^\.sq\.(target|capture|selected|check)::(after|before) $/, m[1]);
  assert.match(css, /\.board\.no-anim \.sq::before, \.board\.no-anim \.sq::after \{ animation: none; \}/);
  // hover effects and the mouse tilt only for a real pointer
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\)/);
  assert.match(js, /if \(tier !== 'full' \|\| e\.pointerType !== 'mouse'\) return;/);
});

test('motion: every page has its own identity, and neighbours are never built the same way', () => {
  const block = js.slice(js.indexOf('const PAGE_RULES = {'), js.indexOf('};', js.indexOf('const PAGE_RULES = {')));
  const pages = [...block.matchAll(/^  ([a-z]+): \[(.*)\],$/gm)].map((m) => [m[1], [...m[2].matchAll(/\['[^']+', '(\w+)', \d(?:, '\w+')?\]/g)].map((x) => x[1])]);
  assert.ok(pages.length >= 13, pages.length);
  for (const p of ['home', 'play', 'watch', 'world', 'news', 'tournaments', 'leaderboard', 'library', 'friends', 'profile', 'learn', 'progress', 'settings', 'analysis'])
    assert.ok(pages.some(([n]) => n === p), p);
  // the main component of each page is built by its own construction: no two pages share their lead construction
  const lead = new Map();
  for (const [p, kinds] of pages) { const k = kinds[0]; assert.ok(!lead.has(k) || ['iris', 'unfold', 'graph'].includes(k), `${p} and ${lead.get(k)} both lead with ${k}`); lead.set(k, p); }
  const kinds = new Set(pages.flatMap(([, k]) => k));
  assert.ok(kinds.size >= 13, [...kinds].join(','));
  for (const k of kinds) {
    assert.match(css, new RegExp(`\\.rv:not\\(\\.rv-in\\)\\[data-rv='${k}'\\]`), k + ' hidden state');
    assert.match(css, new RegExp(`\\.rv\\.rv-in\\[data-rv='${k}'\\]`), k + ' assembly');
  }
  // variants by place among siblings; each declared variant has its own look
  assert.match(js, /el\.dataset\.rvv = String\(Array\.prototype\.indexOf\.call\(el\.parentElement\.children, el\) % VARIANTS\[kind\]\)/);
  const variants = Object.fromEntries([...js.match(/const VARIANTS = \{([^}]*)\}/)[1].matchAll(/(\w+): (\d)/g)].map((m) => [m[1], +m[2]]));
  for (const [k, n] of Object.entries(variants)) for (let v = 1; v < n; v++) assert.match(css, new RegExp(`data-rv='${k}'\\][^{]*\\[data-rvv='${v}'\\]|data-rv='${k}'\\]:is\\(\\[data-rvv='${v}'\\]`), `${k} variant ${v}`);
  // each page's headings have their own motion
  const heads = Object.fromEntries([...js.match(/const HEADINGS = \{([^}]*)\}/)[1].matchAll(/(\w+): '(\w+)'/g)].map((m) => [m[1], m[2]]));
  assert.ok(new Set(Object.values(heads)).size >= 9);
  for (const h of new Set(Object.values(heads))) if (h !== 'lock') assert.match(css, new RegExp(`\\[data-mo-h='${h}'\\]`), h);
  // the marks are all removed when an element is done
  assert.match(js, /for \(const k of \['rv', 'rvv', 'moState', 'from', 'above', 'moH'\]\) delete el\.dataset\[k\]/);
  // weak devices: every construction, variants included, becomes a plain appearance
  assert.match(css, /:root\[data-mo-tier='lite'\] \.rv\.rv-in\[data-rv\] \{ animation: none !important; -webkit-mask: none !important; mask: none !important;/);
});

test('motion: every page arrives with its own cut, pieces are built from copies, dialogs fold away without blocking', () => {
  const css = readFileSync(new URL('../css/motion.css', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../js/ui/motion.js', import.meta.url), 'utf8');
  const dom = readFileSync(new URL('../js/ui/dom.js', import.meta.url), 'utf8');
  // one arrival per page, each a different keyframe with a different body; Back keeps its own slide
  const cuts = [...css.matchAll(/^html:not\(\[data-navdir='back'\]\) body\[data-route='([\w-]+)'\] \.view \{ animation: ([\w-]+) /gm)].map((m) => [m[1], m[2]]);
  assert.ok(cuts.length >= 12, 'pages with their own arrival: ' + cuts.length);
  assert.equal(new Set(cuts.map(([r]) => r)).size, cuts.length, 'a page is given two arrivals');
  const bodies = cuts.map(([, k]) => { const m = css.match(new RegExp('@keyframes ' + k + ' \\{(.*)\\}\\s*$', 'm')); assert.ok(m, 'missing @keyframes ' + k); return m[1].replace(/\s+/g, ''); });
  assert.equal(new Set(bodies).size, bodies.length, 'two pages arrive the same way');
  // arrivals are short and never hold the page back
  for (const m of css.matchAll(/body\[data-route='[\w-]+'\] \.view \{ animation: [\w-]+ ([\d.]+)s/g)) assert.ok(+m[1] <= .6, m[0]);
  assert.match(css, /prefers-reduced-motion[\s\S]*body\[data-route\] \.view[^{]*\{ animation: none !important/);
  // the piece drawing is never edited: copies are laid over it and removed, the original only waits hidden
  const asm = js.slice(js.indexOf('function pieceCopy'), js.indexOf('// the copies go and the original picture'));
  assert.match(asm, /svg\.cloneNode\(true\)/);
  assert.doesNotMatch(asm, /svg\.(append|replaceChildren|insertBefore|removeChild|innerHTML|setAttribute)\b/);
  assert.match(asm, /tier !== 'full'/);
  assert.match(asm, /boardBusyUntil/);
  assert.match(css, /\.mo \.art svg\[data-mo-piece='wait'\] \{ visibility: hidden; \}/);
  // a closing dialog takes no clicks and goes within a quarter of a second; leaving the page removes it at once
  assert.match(dom, /back\.classList\.add\('closing'\); setTimeout\(\(\) => back\.remove\(\), 2\d\d\)/);
  assert.match(dom, /const onRoute = \(\) => close\(ROUTE\)/);
  assert.match(css, /\.modal-back\.closing \{ pointer-events: none;/);
});

test('motion: each page has its own wow moment, played once, never in the way and never left behind', () => {
  const m = js.match(/const MOMENTS = \{([^}]*)\}/);
  assert.ok(m, 'MOMENTS table');
  const entries = [...m[1].matchAll(/(\w+): \[(\w+), '(big|any)'\]/g)].map((x) => [x[1], x[2], x[3]]);
  assert.deepEqual(entries.map(([p]) => p), ['home', 'learn', 'tournaments', 'leaderboard', 'world']);
  assert.equal(new Set(entries.map(([, f]) => f)).size, entries.length, 'two pages share one moment');
  for (const [, f] of entries) assert.match(js, new RegExp('function ' + f + '\\('));
  // not on a quick return, not on weak devices, the big ones only where the device carries them
  assert.match(js, /function startMoment[\s\S]*?if \(!m \|\| quick \|\| tier === 'lite' \|\| \(m\[1\] === 'big' && tier !== 'full' && tier !== 'tablet'\)\) return;/);
  assert.match(js, /const step = \(n\) => \{ if \(view !== v \|\| tier === 'lite'\) return;/);
  // the stage takes no clicks and is hidden from assistive tech; scrolling or leaving the page ends a moment
  assert.match(css, /\.mo-moment \{ position: fixed; inset: 0; pointer-events: none;/);
  assert.match(js, /stage\.setAttribute\('aria-hidden', 'true'\)/);
  assert.match(js, /onS = \(\) => \{ if \(Math\.abs\(scrollY - y0\) > 6\) endMoments\(\); \}/);
  assert.match(js, /export function leaveView\(\) \{\s*endMoments\(\);/);
  // one big moment at a time; a piece waiting to be drawn is never left hidden
  assert.match(js, /function whenFree\(run, dur, skip\)/);
  assert.match(js, /later\(show, 9000\)/);
  // the headline keeps its real text for screen readers and gets its own nodes back
  const dec = js.slice(js.indexOf('function momentDecode'), js.indexOf('// A study board is set up once'));
  assert.match(dec, /h\.setAttribute\('aria-label'/);
  assert.match(dec, /h\.replaceChildren\(\.\.\.own\)/);
  // reduced motion: none of it moves
  assert.match(css, /prefers-reduced-motion[\s\S]*\.mo-moment, \.mo-moment \*, \.mo-draw, \.mo-draw \* \{ animation: none !important/);
});
