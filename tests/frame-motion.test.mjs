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

test('frame motion: loaded on every page and kept in the offline copy', () => {
  const pre = JSON.parse(read('precache.json'));
  assert.match(read('index.html'), /<link rel="stylesheet" href="css\/motion\.css">\n  <link rel="stylesheet" href="css\/frames-motion\.css">/);
  assert.ok(pre.files.includes('css/frames-motion.css') && pre.files.includes('js/ui/frame-motion.js'));
  assert.match(js, /new URL\('\.\.\/\.\.\/css\/frames-motion\.css', import\.meta\.url\)/);
  assert.match(fc, /import \{ frameMotion, frameMotionStyles, frameChanges, loadSeen, saveSeen, frameToast, emptyHtml, frameNews, announceFrames \} from '\.\/frame-motion\.js'/);
  // the cards are drawn only once the stylesheet is there (no unstyled flash), and the stylesheet waits at most 2.5 s
  assert.match(fc, /styled = await css;/);
  assert.match(js, /setTimeout\(\(\) => done\(false\), 2500\)/);
  const imports = [...js.matchAll(/(?:from |import\()\s*'([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(imports, ['../i18n/core.js', '../net.js', './dom.js', './icons.js', './user.js']);
});

test('frame motion: the supplied pictures are only revealed, never redrawn, recoloured or distorted', () => {
  assert.doesNotMatch(js, /canvas|getImageData|toDataURL|createImageBitmap|\.src\s*=/);
  // every rule aimed at the picture itself only masks, clips, moves, turns or times it
  const allowed = /^(opacity|-webkit-mask|mask|clip-path|animation[a-z-]*|translate|rotate|transform-origin|pointer-events|z-index|stroke-dasharray|transform-box)$/;
  for (const [, sel, body] of css.matchAll(/([^{}]*\.(?:avf-pic|avf-art|fm-clone)[^{}]*)\{([^{}]*)\}/g)) {
    if (sel.includes('@keyframes')) continue;
    for (const decl of body.split(';').map((d) => d.trim()).filter(Boolean)) {
      const prop = decl.split(':')[0].trim();
      assert.match(prop, allowed, `${sel.trim()} → ${prop}`);
    }
  }
  // no stretching: a scale is uniform everywhere except in the lock icon's own keyframes and the liquid badge (a profile
  // badge, never frame artwork)
  const stretched = [...css.matchAll(/@keyframes ([\w-]+) \{[^\n]*?scale: ([\d.]+) ([\d.]+)/g)].filter((m) => m[2] !== m[3]).map((m) => m[1]);
  assert.deepEqual(stretched, ['fm-body-in', 'fm-liquid']);
  assert.doesNotMatch(css.slice(css.indexOf('@keyframes fm-liquid'), css.indexOf('}', css.indexOf('@keyframes fm-liquid') + 200)), /avf/);
  assert.match(css, /^\.mo \.rv\.rv-in \.cp-badge \{ animation: fm-liquid/m);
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
    assert.match(m[1], /data-fm|fm-|mo-seg|::before|::after|\.avf::after/, m[1].trim());
  }
});

test('frame motion: the same motions on every page', () => {
  const mo = read('js/ui/motion.js'), mcss = read('css/motion.css');
  // every framed picture on a page is built by its design's reveal (big) or attached (small), never in the chrome
  assert.match(mo, /import \{ revealAvatar, rollNumbers \} from '\.\/frame-motion\.js'/);
  assert.match(mo, /const AVF_SKIP = NO_REVEAL_IN \+ ', \.fc-root, #toasts, \.top-avatar, \.user-card, \.toast'/);
  assert.match(mo, /a\.dataset\.fmWait = r\.width >= 48 \? 'big' : 'small'/);
  assert.match(mo, /if \(tier !== 'lite'\) frames\(scope, first \|\| fresh\)/);
  assert.match(js, /a\.dataset\.fmPlay = big \? 'art avatar' : 'attach'/);
  assert.match(css, /\.avf\[data-fm-wait\] > :is\(\.avf-pic, \.avf-art\), \.avf\[data-fm-wait='big'\] > \.avatar-img \{ opacity: 0; \}/);
  assert.doesNotMatch(mcss, /mo-join/); // the profile header uses the design's own reveal now
  // numbers roll instead of counting
  assert.match(mo, /const undo = rollNumbers\(el, 0\);/);
  assert.doesNotMatch(mo, /el\.textContent = k < 1/);
  // every notice unfolds and folds back; achievements keep their own entrance
  assert.match(read('js/ui/dom.js'), /el\.className = 'toast fm-note '/);
  assert.match(read('js/ui/dom.js'), /setTimeout\(\(\) => el\.classList\.add\('out'\), 2550\)/);
  assert.match(read('js/social.js'), /el\.className = 'toast social-toast fm-note '/);
  assert.match(css, /\.toast\.fm-note:not\(\.ach-toast\) \{ animation: fm-toast-in/);
  // lock icons, status chips, tooltips, tab rows and empty states
  assert.match(read('js/ui/icons.js'), /class="icon i-\$\{name\} \$\{cls\}"/);
  for (const sel of ['.mo .rv.rv-in svg.i-lock > path', '.mo .rv.rv-in .chip', '.mo .rv.rv-in .cp-badge', '.mo .rv.rv-in .tag', '.cp-tip:not([hidden])', '.mo-seg-ind', '.mo .rv.rv-in.empty .big::before'])
    assert.ok(css.includes(sel), sel);
  assert.match(mo, /function segments\(scope\)/);
  assert.match(mo, /\.observe\(g, \{ subtree: true, childList: true, attributes: true, attributeFilter: \['aria-pressed', 'class', 'aria-current'\] \}\)/);
  // frame news once per visit, a little after start-up, never on the player's own profile (where the collection is)
  assert.match(read('js/social.js'), /if \(net\.user\) setTimeout\(checkFrameNews, 4000\);/);
  assert.match(js, /sessionStorage\.getItem\(key\) \|\| \/\\\/profile\\\/\?\$\/\.test\(location\.pathname\)/);
});

test('Profile Frames: only on the player\'s own profile page, no copy left in Settings, old links still arrive', () => {
  const profile = read('js/views/profile.js'), settings = read('js/views/settings.js');
  // the collection is mounted from the profile page, for the player's own profile only, and from nowhere else
  assert.match(profile, /import \{ mountFrameCollection \} from '\.\.\/ui\/frame-collection\.js';/);
  assert.match(profile, /\$\{isMe \? framesHtml : ''\}/);
  assert.match(profile, /if \(isMe\) \{[\s\S]*mountFrameCollection\(box\)/);
  assert.doesNotMatch(settings, /mountFrameCollection|frames-box|id="frames"|h-frames/);
  for (const f of ['js/app.js', 'js/views/home.js', 'js/views/settings.js', 'js/social.js']) assert.doesNotMatch(read(f), /mountFrameCollection/, f);
  // no link sends players to the old place; one that still does (a bookmark) opens the profile at the frames
  for (const f of ['js/views/profile.js', 'js/social.js', 'js/ui/frame-collection.js', 'js/ui/frame-motion.js']) assert.doesNotMatch(read(f), /settings\?section=frames/, f);
  assert.match(settings, /get\('section'\) === 'frames'\) \{ setTimeout\(\(\) => navigate\('\/profile\?section=frames', \{ replace: true \}\)/);
  assert.match(profile, /get\('section'\) === 'frames'\) toFrames\(\)/);
  // privacy stays in Settings
  assert.match(settings, /mountPrivacy\(pb\)/);
  // the picture at the top of the profile follows the frame chosen or switched on / off
  assert.match(fc, /dispatchEvent\(new CustomEvent\('mateo:frame', \{ detail: \{ frame: r\.frame \} \}\)\)/);
  assert.match(profile, /addEventListener\('mateo:frame', onFrame\)/);
  assert.match(profile, /return \(\) => off\(\);/);
});
