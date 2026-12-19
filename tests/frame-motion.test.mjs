// Profile Frames motion (js/ui/frame-motion.js + css/frames-motion.css, used by js/ui/frame-collection.js): loaded with
// the collection and kept offline, the frame pictures only revealed (never redrawn or recoloured), stable variants that
// differ between neighbours, changes taken only from the server's statuses, the choice saved before any animation,
// reduced motion respected, and the page's own motion system kept away from the collection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const js = read('js/ui/frame-motion.js'), css = read('css/frames-motion.css'), fc = read('js/ui/frame-collection.js');
const frames = read('js/ui/frames.js');
const objectOf = (name) => {
  const m = js.match(new RegExp(`export const ${name} = Object\\.freeze\\((\\{[\\s\\S]*?\\}|\\[[\\s\\S]*?\\]\\])\\);`));
  assert.ok(m, name);
  return new Function(`return (${m[1]});`)();
};
const FAMILIES = objectOf('FAMILIES'), ART = objectOf('ART'), ART_FAMILY = objectOf('ART_FAMILY'), CARD_VARIANTS = objectOf('CARD_VARIANTS');
const frameChanges = new Function(js.match(/export function frameChanges[\s\S]*?\n\}\n/)[0].replace('export ', '') + 'return frameChanges;')();

test('frame motion: loaded with the collection and kept in the offline copy', () => {
  const pre = JSON.parse(read('precache.json'));
  assert.ok(pre.files.includes('css/frames-motion.css') && pre.files.includes('js/ui/frame-motion.js'));
  assert.match(js, /new URL\('\.\.\/\.\.\/css\/frames-motion\.css', import\.meta\.url\)/);
  assert.match(fc, /import \{ frameMotion, frameMotionStyles, frameChanges, loadSeen, saveSeen, frameToast, emptyHtml \} from '\.\/frame-motion\.js'/);
  // the cards are drawn only once the stylesheet is there (no unstyled flash), and the stylesheet waits at most 2.5 s
  assert.match(fc, /styled = await css;/);
  assert.match(js, /setTimeout\(\(\) => done\(false\), 2500\)/);
  const imports = [...js.matchAll(/(?:from |import\()\s*'([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(imports, ['../net.js', './dom.js', './icons.js', './user.js']);
});

test('frame motion: the supplied pictures are only revealed, never redrawn, recoloured or distorted', () => {
  assert.doesNotMatch(js, /canvas|getImageData|toDataURL|createImageBitmap|\.src\s*=/);
  // every rule aimed at the picture itself only masks, clips, moves, turns or times it
  const allowed = /^(-webkit-mask|mask|clip-path|animation[a-z-]*|translate|rotate|transform-origin|pointer-events|z-index|stroke-dasharray|transform-box)$/;
  for (const [, sel, body] of css.matchAll(/([^{}]*\.(?:avf-pic|avf-art|fm-clone)[^{}]*)\{([^{}]*)\}/g)) {
    if (sel.includes('@keyframes')) continue;
    for (const decl of body.split(';').map((d) => d.trim()).filter(Boolean)) {
      const prop = decl.split(':')[0].trim();
      assert.match(prop, allowed, `${sel.trim()} → ${prop}`);
    }
  }
  // no stretching: a scale is uniform everywhere except in the lock icon's own keyframes
  const stretched = [...css.matchAll(/@keyframes ([\w-]+) \{[^\n]*?scale: ([\d.]+) ([\d.]+)/g)].filter((m) => m[2] !== m[3]).map((m) => m[1]);
  assert.deepEqual(stretched, ['fm-body-in']);
  // the copies used for a crown or a banner are exact clones of the picture and are removed afterwards
  assert.match(js, /pic\?\.cloneNode\(true\)/);
  assert.match(js, /clones\.forEach\(\(c\) => c\.remove\(\)\)/);
});

test('frame motion: one centralized library, every design and card variant has its motion', () => {
  assert.deepEqual(Object.keys(FAMILIES), ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']);
  const ids = [...frames.matchAll(/'?([a-z-]+)'?: \[0\.\d+, 0\.\d+, 0\.\d+, 0\.\d+\]/g)].map((m) => m[1]).concat(['sprout', 'pawn']);
  assert.ok(ids.length >= 30);
  for (const id of ids) assert.ok(ART[id], `artwork reveal for ${id}`);
  for (const kind of new Set([...Object.values(ART), 'iris'])) {
    assert.ok(FAMILIES[ART_FAMILY[kind]?.[0]], `family for ${kind}`);
    assert.ok(css.includes(`[data-fm-art='${kind}']`), `css for ${kind}`);
  }
  for (const [name, fam] of CARD_VARIANTS) {
    assert.ok(FAMILIES[fam]);
    assert.ok(css.includes(`[data-fmv='${name}']`), `css for card variant ${name}`);
  }
  // Top 1, Top 3 and Top 10 each have their own reveal; seasons and holidays differ from each other
  assert.equal(new Set([ART['grand-champion'], ART.podium, ART.legend]).size, 3);
  assert.ok(new Set(['winter', 'winter-frost', 'new-year', 'christmas', 'valentines-day', 'navruz', 'summer', 'autumn', 'ramadan', 'eid-al-fitr'].map((id) => ART[id])).size >= 9);
});

test('frame motion: card variants are stable and neighbours never share one', () => {
  assert.equal(new Set(CARD_VARIANTS.map((v) => v[0])).size, 6);
  assert.match(js, /card\.dataset\.fmv = CARD_VARIANTS\[i % CARD_VARIANTS\.length\]\[0\]/);
  assert.doesNotMatch(js, /Math\.random/);
  const variant = (i) => CARD_VARIANTS[i % CARD_VARIANTS.length][0];
  for (const cols of [1, 2, 3, 4, 5]) for (let i = 0; i < 40; i++) {
    assert.notEqual(variant(i), variant(i + 1));
    if (cols > 1) assert.notEqual(variant(i), variant(i + cols), `cols ${cols}, card ${i}`);
  }
});

test('frame motion: changes come only from the server\'s statuses, never from the browser', () => {
  assert.doesNotMatch(js, /minRating|maxRank|minGames|progress\.|\.rank\b|bestRank/);
  const f = (id, kind, status) => ({ id, kind, status });
  const now = [f('gold', 'rating', 'unlocked'), f('winter', 'season', 'unlocked'), f('christmas', 'season', 'locked'),
    f('podium', 'rank', 'unlocked'), f('legend', 'rank', 'lost'), f('silver', 'rating', 'unlocked')];
  assert.deepEqual(frameChanges(null, now), []); // nothing seen before: nothing announced
  const ch = frameChanges({ gold: 'locked', winter: 'locked', christmas: 'unlocked', podium: 'lost', legend: 'unlocked', silver: 'unlocked' }, now);
  assert.deepEqual(ch.map((c) => `${c.id}:${c.type}`), ['gold:unlock', 'winter:season', 'christmas:expire', 'podium:rank-on', 'legend:rank-off']);
  // the "seen" snapshot is the server's answer, kept per account
  assert.match(js, /'rk_frames_seen:' \+ \(net\.user\?\.id/);
  assert.match(fc, /saveSeen\(data\.frames\)/);
});

test('frame motion: the choice is saved at once; the animation follows the answer', () => {
  const choose = fc.match(/async function choose\(id\) \{[\s\S]*?\n {2}\}\n/)[0];
  assert.ok(choose.indexOf("await put('/api/me/frame'") < choose.indexOf('fm.selected('));
  assert.doesNotMatch(choose.slice(0, choose.indexOf("await put('/api/me/frame'")), /setTimeout|later\(|await (?!put)/);
  // only the preview and the two cards concerned are drawn again
  assert.match(choose, /drawTop\(\); redraw\(before\);/);
  assert.doesNotMatch(choose, /drawAll\(/);
  // pressing a card finishes its construction at once
  assert.match(fc, /addEventListener\('pointerdown', \(\) => fm\.finish\(b\), \{ passive: true \}\)/);
  // a leaderboard notice makes an open collection ask the server again
  assert.match(read('js/social.js'), /dispatchEvent\(new Event\('mateo:frames'\)\)/);
  assert.match(fc, /addEventListener\('mateo:frames', onNotice\)/);
});

test('frame motion: reduced motion, weak devices, no scroll take-over, and the page motion keeps out', () => {
  assert.match(js, /if \(!styled \|\| reduce\.matches \|\| !\('IntersectionObserver' in window\)\) return 'off';/);
  assert.match(js, /if \(site === 'lite' \|\| typeof CSS === 'undefined' \|\| typeof CSS\.registerProperty !== 'function'\) return 'lite';/);
  const red = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(red, /\.fc-root \*, \.fc-root \*::before, \.fc-root \*::after, \.fc-root \.fc-card, \.toast\.fm-toast[^{]*\{ animation: none !important; transition: none !important; \}/);
  assert.doesNotMatch(js + fc, /addEventListener\(\s*'(wheel|mousewheel|touchmove|touchstart|scroll)'/);
  // the collection is drawn by this system alone (js/ui/motion.js skips [data-no-motion])
  assert.match(fc, /<div class="fc-root" data-no-motion>/);
  assert.match(read('js/ui/motion.js'), /const NO_REVEAL_IN = '[^']*\[data-no-motion\]'/);
  // everything hidden for a construction is hidden only while it is marked
  for (const m of css.matchAll(/([^{}]+)\{[^{}]*(?:mask: linear-gradient\(#000 0 0\) 0 0 \/ 0 0|opacity: 0;)[^{}]*\}/g)) {
    if (m[1].includes('@keyframes') || /^\s*(from|to|[\d.%, ]+)\s*$/.test(m[1])) continue;
    assert.match(m[1], /data-fm|fm-|::before|::after|\.avf::after/, m[1].trim());
  }
});
