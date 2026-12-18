// Offline mode: the installed copy opens without a connection (service worker + precache), games on this device are
// saved and continued (js/local-games.js), and syncing what was played offline never duplicates games, never
// overwrites newer data and never touches ratings.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, newDataDir, removeDir, client } from './lib/server.mjs';
import { mergeProgress } from '../js/sync-merge.js';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');

// a small stand-in for the browser's localStorage
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); } };
const LG = await import('../js/local-games.js');

let dir, srv;
before(async () => { dir = newDataDir(); srv = await startServer(dir, { ROOKERY_LOGIN_MAX_PER_IP: '1000' }); });
after(async () => { await srv?.stop(); removeDir(dir); });

test('the offline copy: the app shell, the offline page and every start-up file are precached; private API answers never are', () => {
  const pre = JSON.parse(readFileSync(join(ROOT, 'precache.json'), 'utf8'));
  for (const f of ['./', 'index.html', 'offline.html', 'manifest.webmanifest', 'js/app.js', 'js/local-games.js', 'js/engine-worker.js', 'css/styles.css', 'icons/icon-192.png']) assert.ok(pre.files.includes(f), f);
  assert.ok(!pre.files.some((f) => f.startsWith('api/') || f.startsWith('admin/') || f.startsWith('data/')));
  // the install is all-or-nothing: a file the host does not serve (its config, notes) would leave no offline copy at all
  for (const f of ['vercel.json', 'package.json', 'README.md', 'ADMIN.md', 'DEPLOY.md']) assert.ok(!pre.files.includes(f), f);
  const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  assert.ok(!pre.files.some((f) => /\.md$|^server\/|^apps\//.test(f)));
  assert.ok(vercel, 'vercel.json stays in the repository, just not in the offline copy');
  const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.match(sw, /if \(path\.startsWith\('api\/'\)\) return;/, 'the worker leaves /api alone (nothing private is cached)');
  assert.match(sw, /caches\.match\('offline\.html'\)/, 'pages that cannot load offline show the offline page');
  assert.match(sw, /key\.startsWith\(CACHE_PREFIX\) && key !== current/, 'old versions are deleted');
  const man = JSON.parse(readFileSync(join(ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(man.display, 'standalone');
  assert.ok(man.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));
});

test('a game in progress is saved and continued; old or broken saves are ignored', () => {
  assert.equal(LG.loadCurrent('computer'), null);
  assert.equal(LG.saveCurrent('computer', { moves: ['e2e4', 'e7e5'], human: 'w', setup: { level: 3 } }), true);
  const g = LG.loadCurrent('computer');
  assert.deepEqual(g.moves, ['e2e4', 'e7e5']); assert.equal(g.setup.level, 3);
  assert.equal(LG.loadCurrent('local'), null, 'each kind has its own slot');
  assert.equal(LG.loadCurrent('computer', Date.now() + 31 * 864e5), null, 'a month-old game is not offered');
  assert.equal(LG.saveCurrent('computer', { moves: ['e2e4', 'x'] }), false, 'moves are checked');
  mem.set('mateo:current-game:local', '{not json'); assert.equal(LG.loadCurrent('local'), null);
  LG.clearCurrent('computer'); assert.equal(LG.loadCurrent('computer'), null);
});

test('finished two-player games: one entry per game id, newest kept, bad entries dropped', () => {
  const id = LG.newGameId();
  LG.saveLocalGame({ id, names: ['Ali', 'Vali'], result: '0-1', reason: 'checkmate', moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'] });
  LG.saveLocalGame({ id, names: ['Ali', 'Vali'], result: '1/2-1/2', reason: 'agreement', moves: ['f2f3', 'e7e5'] }); // taken back and finished again
  assert.equal(LG.localGamesCount(), 1);
  assert.equal(LG.findLocalGame(id).result, '1/2-1/2');
  for (let i = 0; i < LG.KEEP_LOCAL + 5; i++) LG.saveLocalGame({ names: ['a', 'b'], result: '1-0', moves: ['e2e4'] });
  assert.equal(LG.localGamesCount(), LG.KEEP_LOCAL);
  assert.equal(LG.findLocalGame(id), null, 'the oldest go first');
  assert.notEqual(new Set(LG.localGames().map((g) => g.id)).size, 0);
  assert.equal(new Set(LG.localGames().map((g) => g.id)).size, LG.KEEP_LOCAL, 'ids are unique');
  assert.equal(LG.saveLocalGame({ names: ['a', 'b'], moves: 'e2e4' }), null);
});

test('merging offline games: nothing duplicated, nothing lost, newer values win', () => {
  const g1 = { id: 1, date: '2026-12-01T10:00:00Z', level: 2, color: 'w', result: 'win', reason: 'checkmate', plies: 30 };
  const g2 = { id: 2, date: '2026-12-02T10:00:00Z', level: 3, color: 'b', result: 'loss', reason: 'resignation', plies: 41 };
  const server = { games: [g1], lessons: { done: { a: '2026-12-01' } } };
  const device = { games: [g1, g2], lessons: { done: { b: '2026-12-02' } } }; // g1 synced before, g2 played offline
  const m = mergeProgress(device, server);
  assert.deepEqual(m.games.map((g) => g.id).sort(), [1, 2]);
  assert.deepEqual(Object.keys(m.lessons.done).sort(), ['a', 'b']);
  assert.deepEqual(mergeProgress(m, m).games.length, 2, 'syncing again adds nothing');
});

test('syncing offline games to the account keeps one copy and never changes ratings', async () => {
  const c = client(srv.base);
  const r = await c.post('/api/register', { username: 'OfflineSync', password: 'Rook-7788-x' });
  assert.equal(r.status, 201, r.text); c.cookie = r.setCookie.split(';')[0]; c.csrf = r.json.csrf;
  const before = (await c.get('/api/me')).json.ratings;
  const games = Array.from({ length: 5 }, (_, i) => ({ id: 1000 + i, date: `2026-12-1${i}T10:00:00Z`, level: 8, color: 'w', result: 'win', reason: 'checkmate', plies: 20 }));
  for (let i = 0; i < 3; i++) assert.equal((await c.put('/api/me/progress', { data: { games } })).status, 200); // retried uploads
  assert.equal((await c.put('/api/me/progress', { data: { games: games.slice(0, 2) } })).status, 200); // an older copy from another device
  const saved = (await c.get('/api/me/progress')).json.data;
  assert.deepEqual(saved.games.map((g) => g.id).sort(), games.map((g) => g.id), 'five games, each once; the older copy removed none');
  const afterR = (await c.get('/api/me')).json.ratings;
  assert.deepEqual(afterR, before, 'games against the computer are unrated');
  const lb = (await c.get('/api/leaderboards/overall')).json;
  assert.ok(!(lb.players || []).some((p) => p.username === 'OfflineSync'), 'and do not put anyone on the leaderboard');
});

test('the launch screen builds Mateo from its parts offline (only the precached piece pictures), keeps the official logo, has a way out and honours reduced motion', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const a = html.indexOf('<div class="splash" id="splash"'), b = html.indexOf('<div class="app" id="app"');
  assert.ok(a > 0 && b > a, 'the launch screen comes before the app');
  const splash = html.slice(a, b);
  assert.ok(!/<img|url\((?!#)|https?:\/\/(?!www\.w3\.org)/.test(splash), 'nothing in it is fetched from another site');
  assert.equal((splash.match(/class="sp-tile"/g) || []).length, 64, 'the board is built square by square');
  assert.equal((splash.match(/class="sp-pc"/g) || []).length, 32, 'all 32 pieces of the starting position are assembled');
  const pics = [...new Set([...splash.matchAll(/href="(img\/splash\/pieces\/[wb][KQRBNP]\.png)"/g)].map((m) => m[1]))].sort();
  assert.equal(pics.length, 12, 'from the twelve piece pictures cut out of the reference board');
  const cached = JSON.parse(readFileSync(join(ROOT, 'precache.json'), 'utf8')).files.map((f) => f.replace(/^\.\//, ''));
  for (const p of pics) { assert.ok(existsSync(join(ROOT, p)), p + ' exists'); assert.ok(cached.includes(p), p + ' is precached (the intro plays offline)'); }
  assert.equal((splash.match(/<image /g) || []).length, (splash.match(/<image [^>]*href="img\/splash\/pieces\//g) || []).length, 'no other pictures');
  const icon = readFileSync(join(ROOT, 'icons/icon.svg'), 'utf8');
  for (const part of ['d="M15 13h4v3h3v-3h4v3h3v-3h4v9l-3 2 1.5 11H16.5L18 24l-3-2z"', 'x="13.5" y="36" width="21" height="3.2" rx="1.2"', 'x="2" y="2" width="44" height="44" rx="13"']) {
    assert.ok(icon.includes(part) && splash.includes(part), `the official logo is drawn unchanged (${part})`);
  }
  assert.equal((splash.match(/data-sp-end/g) || []).length, 1, 'one part marks the end of the build');
  assert.match(splash, /window\.__mateoSplash = \{/, 'the watchdog script is inline (works even if the app script cannot load)');
  assert.match(splash, /setTimeout\(function \(\) \{ stuck\(T\[1\]\); \}, 20000\)/, 'never waits forever');
  const css = readFileSync(join(ROOT, 'css/styles.css'), 'utf8');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.sp-bg[^}]*\}\s*\.sp-svg \*, \.sp-stage::before \{ animation: none !important; \}/);
  assert.match(css, /\.sp-svg \[style\*="--t"\] \{[^}]*animation-fill-mode: both/, 'parts keep their finished look when animation is off');
  assert.ok(!/\.splash \{[^}]*background: var\(--bg\)/.test(readFileSync(join(ROOT, 'css/fusion.css'), 'utf8')), 'the brand background is not overridden');
  const app = readFileSync(join(ROOT, 'js/app.js'), 'utf8');
  assert.match(app, /function closeSplash\(\)/); assert.match(app, /\[data-sp-end\]/); assert.match(app, /__mateoSplash\?\.ready\(\)/); assert.match(app, /__mateoSplash\.fail\(/);
});
