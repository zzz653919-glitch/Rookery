// The site menu: five categories, every page kept, translated, reachable and remembered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const saved = {};
globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = String(v); } };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.document = { documentElement: { toggleAttribute() {}, setAttribute() {}, classList: { contains: () => false } } };
const { NAV_GROUPS, NAV, navLabel, navHtml } = await import('../js/ui/sidebar.js');
const { setLanguage } = await import('../js/i18n/core.js');
const { ICON_PATHS } = await import('../js/ui/icons.js');
const dict = async (l) => (l === 'en' ? {} : (await import(`../js/i18n/ui.${l}.js`)).default);

test('navigation: exactly five categories hold every page, each once', () => {
  assert.equal(NAV_GROUPS.length, 5);
  assert.deepEqual(NAV_GROUPS.map((g) => [g.id, g.items.map((n) => n.id)]), [
    ['main', ['home']], ['chess', ['play', 'puzzles', 'learn']],
    ['discover', ['world', 'watch', 'tournaments', 'leaderboard', 'library']],
    ['community', ['friends']], ['account', ['profile', 'settings']],
  ]);
  assert.equal(new Set(NAV.map((n) => n.id)).size, NAV.length);
  const app = read('js/app.js');
  for (const n of NAV) assert.match(app, new RegExp(`^  ${n.id}: \\(\\) => import`, 'm'), n.id + ' has a page');
  // every page of the site is marked in the menu: its own link or the one it belongs to
  const views = [...app.slice(app.indexOf('const VIEWS'), app.indexOf('};', app.indexOf('const VIEWS'))).matchAll(/^  (\w+): \(\)/gm)].map((m) => m[1]);
  const of = Object.fromEntries([...app.match(/const NAV_OF = \{([^}]*)\}/)[1].matchAll(/(\w+): '(\w+)'/g)].map((m) => [m[1], m[2]]));
  for (const v of views) if (!['welcome', 'test', 'download'].includes(v)) assert.ok(NAV.some((n) => n.id === (of[v] || v)), v);
  for (const x of [...NAV_GROUPS, ...NAV]) assert.ok(ICON_PATHS[x.icon], x.icon);
});

test('navigation: labels follow the chosen language', async () => {
  const want = {
    uz: ['Asosiy: Bosh sahifa', "Shaxmat: O'ynash, Masalalar, O'rganish", 'Kashfiyot: Shaxmat olami, Jonli efirlar, Turnirlar, Liderlar jadvali, Partiyalar kutubxonasi', "Hamjamiyat: Do'stlar", 'Hisob: Profil, Sozlamalar'],
    ru: ['Главное: Главная', 'Шахматы: Играть, Задачи, Обучение', 'Обзор: Мир шахмат, Прямые эфиры, Турниры, Таблица лидеров, Библиотека партий', 'Сообщество: Друзья', 'Аккаунт: Профиль, Настройки'],
    en: ['Main: Home', 'Play & Learn: Play, Puzzles, Training', 'Discover: Chess World, Watch Live, Tournaments, Leaderboard, Game Library', 'Community: Friends', 'Account: Profile, Settings'],
  };
  for (const [l, list] of Object.entries(want)) {
    setLanguage(l, await dict(l));
    assert.deepEqual(NAV_GROUPS.map((g) => `${navLabel(g)}: ${g.items.map(navLabel).join(', ')}`), list, l);
  }
  setLanguage('en');
});

test('navigation: closed categories are out of reach of the keyboard, and state is announced', () => {
  const html = navHtml();
  assert.equal((html.match(/class="nav-cat"/g) || []).length, 5);
  for (const g of NAV_GROUPS) assert.match(html, new RegExp(`aria-expanded="${!!g.open}" aria-controls="nav-g-${g.id}"`));
  assert.equal((html.match(/ inert>/g) || []).length, NAV_GROUPS.filter((g) => !g.open).length);
  assert.equal((html.match(/data-nav="/g) || []).length, NAV.length);
  const js = read('js/ui/sidebar.js');
  assert.match(js, /setAttribute\('aria-current', 'page'\)/);
  assert.match(js, /localStorage\.setItem\(KEY/);
});

test('navigation: every category opens in its own way, and movement can be switched off', () => {
  const css = read('css/nav.css');
  const frames = [...css.matchAll(/@keyframes ([\w-]+) \{(.*)\}\s*$/gm)].map((m) => [m[1], m[2].replace(/\s+/g, '')]);
  assert.ok(frames.length >= 14, frames.length);
  assert.equal(new Set(frames.map(([, b]) => b)).size, frames.length, 'two animations are the same');
  for (const g of NAV_GROUPS) {
    assert.match(css, new RegExp(`\\[data-group='${g.id}'\\][^{]*\\.nav-sub a`), g.id + ' pages');
    assert.match(css, new RegExp(`\\.opening\\[data-group='${g.id}'\\] \\.(nc-ic|needle)`), g.id + ' icon');
  }
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.sidebar \*, #nav-fly \{ animation: none !important; transition: none !important; \}/);
});
