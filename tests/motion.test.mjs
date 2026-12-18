// Motion system (js/ui/motion.js + css/motion.css): loaded, works offline, never takes over scrolling, respects reduced
// motion and stays away from the playing board.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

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

test('motion: scrolling is never taken over', () => {
  const js = read('js/ui/motion.js');
  assert.doesNotMatch(js, /addEventListener\(\s*'(wheel|mousewheel|touchmove|touchstart|keydown)'/);
  assert.match(js, /addEventListener\('scroll', onScroll, \{ passive: true \}\)/);
  // smooth scrolling only for an explicit in-page link or the back-to-top button, never a global scroll-behavior
  assert.doesNotMatch(read('css/motion.css'), /scroll-behavior/);
  assert.match(js, /IntersectionObserver/);
});

test('motion: reduced motion and print show everything at once', () => {
  const css = read('css/motion.css'), js = read('js/ui/motion.js');
  assert.match(js, /prefers-reduced-motion: reduce/);
  const rm = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(rm, /\.rv, \.rv > \*, \.rv > div > \* \{ opacity: 1 !important; transform: none !important/);
  assert.match(rm, /animation: none !important/);
  assert.match(css, /@media print/);
  // the hidden state of a reveal exists only while the script has switched motion on
  const hidden = [...css.matchAll(/^([^{}@/\n]*\.rv(?:\[[^\]]*\])?:not\(\.rv-in\)[^{\n]*)\{/gm)].map((m) => m[1]);
  assert.ok(hidden.length >= 5);
  for (const sel of hidden) for (const part of sel.split(',')) assert.match(part.trim(), /^\.mo /);
});

test('motion: the playing board and exercise pages are left alone', () => {
  const js = read('js/ui/motion.js');
  for (const r of ['computer', 'local', 'online', 'game', 'analysis', 'puzzles', 'lesson']) assert.match(js, new RegExp(`'${r}'`));
  assert.match(js, /NO_REVEAL_IN = '\.board-wrap, \.board,/);
  // hover effects only for a real pointer, so taps on phones never leave a card raised
  assert.match(read('css/motion.css'), /@media \(hover: hover\) and \(pointer: fine\)/);
});
