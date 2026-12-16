// Speed work that must not quietly come undone: the start-up preload list, the query plans of the busiest lookups,
// and the batched reads (the tournament list, notifications, the leaderboard comparison) still giving the same answers.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, newDataDir, removeDir, client } from './lib/server.mjs';
import { startupModules, writePreload } from '../scripts/gen-preload.mjs';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const LIBSQL = process.env.ROOKERY_TEST_DB === 'libsql';
let dir, srv;
before(async () => { dir = newDataDir(); srv = await startServer(dir, { ROOKERY_LOGIN_MAX_PER_IP: '1000' }); });
after(async () => { await srv?.stop(); removeDir(dir); });
const db = (fn) => { const d = new DatabaseSync(join(dir, LIBSQL ? 'turso.db' : 'rookery.db')); d.exec('PRAGMA busy_timeout = 4000'); try { return fn(d); } finally { d.close(); } };
async function player(name) {
  const c = client(srv.base); const r = await c.post('/api/register', { username: name, password: 'Rook-7788-x' });
  assert.equal(r.status, 201, r.text); c.cookie = r.setCookie.split(';')[0]; c.csrf = r.json.csrf; c.me = r.json.user; return c;
}

test('index.html preloads exactly the start-up modules, and every one exists', () => {
  assert.equal(writePreload({ check: true }), true, 'run: node scripts/gen-precache.mjs');
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const listed = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(listed, startupModules().slice(1));
  for (const f of listed) assert.ok(existsSync(join(ROOT, f)), f);
  assert.ok(listed.length > 20 && !listed.some((f) => f.startsWith('js/views/')), 'views stay on demand');
  for (const lang of ['uz', 'ru']) for (const kind of ['ui', 'content']) assert.ok(existsSync(join(ROOT, `js/i18n/${kind}.${lang}.js`)));
});

test("a player's games are found through the player indexes, and the new indexes exist", () => {
  db((d) => {
    const plan = (sql) => d.prepare('EXPLAIN QUERY PLAN ' + sql).all().map((r) => r.detail).join(' | ');
    for (const sql of [
      "SELECT id FROM games WHERE (white_id = 1 OR black_id = 1) AND +status = 'finished' AND opening IS NULL LIMIT 400",
      "SELECT white_id FROM games WHERE kind = 'rated' AND +status = 'finished' AND (white_id = 1 OR black_id = 1) ORDER BY ended_at, id",
      "SELECT * FROM games WHERE (white_id = 1 OR black_id = 1) AND +status IN ('finished','active') ORDER BY created_at DESC LIMIT 10",
    ]) { const p = plan(sql); assert.match(p, /games_white/, p); assert.match(p, /games_black/, p); }
    const names = new Set(d.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map((r) => r.name));
    for (const n of ['ratings_updated', 'users_banned', 'tournaments_start', 'tournaments_end', 'game_invites_expiry']) assert.ok(names.has(n), n);
  });
});

test('tournament list: player counts and "joined" from one statement match the tournament page', async () => {
  const [a, b] = [await player('SpeedA'), await player('SpeedB')];
  const list0 = (await b.get('/api/tournaments')).json.tournaments;
  assert.ok(list0.length > 0, 'the weekly schedule is created');
  const t = list0.find((x) => x.state !== 'finished') || list0[0];
  if (t.state !== 'finished') {
    assert.equal((await a.post(`/api/tournaments/${t.id}/join`, {})).status, 200);
    const mine = (await a.get('/api/tournaments')).json.tournaments.find((x) => x.id === t.id);
    const theirs = (await b.get('/api/tournaments')).json.tournaments.find((x) => x.id === t.id);
    const anon = (await client(srv.base).get('/api/tournaments')).json.tournaments.find((x) => x.id === t.id);
    assert.equal(mine.joined, true); assert.equal(theirs.joined, false); assert.equal(anon.joined, false);
    assert.equal(mine.players, (await a.get(`/api/tournaments/${t.id}`)).json.players);
    assert.ok(!('standings' in mine), 'the list has no standings');
  }
  // the schedule is not created twice (it is checked from one read of the week)
  const again = (await b.get('/api/tournaments')).json.tournaments;
  assert.equal(new Set(again.map((x) => x.name + x.startsAt)).size, again.length);
});

test('notifications: an invite past its time is not counted and is marked expired', async () => {
  const [a, b] = [await player('SpeedC'), await player('SpeedD')];
  for (const p of [a, b]) assert.equal((await p.post('/api/presence', {})).status, 200); // invites go to players online
  const sent = await a.post('/api/invites', { username: 'SpeedD', base: 300, inc: 0 });
  assert.equal(sent.status, 201, sent.text);
  assert.equal((await b.get('/api/me/notifications')).json.invites, 1);
  db((d) => d.prepare("UPDATE game_invites SET expires_at = '2000-01-01T00:00:00.000Z' WHERE status = 'pending'").run());
  const n = (await b.get('/api/me/notifications')).json;
  assert.equal(n.invites, 0); assert.equal(n.challenges, 0);
  assert.equal(db((d) => d.prepare("SELECT count(*) n FROM game_invites WHERE status = 'pending'").get().n), 0);
});

test('leaderboard: an empty board saves no snapshot; a full one saves it once per day', async () => {
  const anon = client(srv.base);
  db((d) => d.prepare('DELETE FROM leaderboard_snapshots').run());
  assert.equal((await anon.get('/api/leaderboards/blitz')).status, 200);
  const [a, b] = [await player('SpeedE'), await player('SpeedF')];
  for (let i = 0; i < 3; i++) {
    await a.post('/api/games/queue', { base: 300, inc: 0, rated: true });
    const m = await b.post('/api/games/queue', { base: 300, inc: 0, rated: true });
    const g = (await a.get('/api/games/' + m.json.gameId)).json; const w = g.you === 'w' ? a : b, bl = g.you === 'w' ? b : a; let who = w;
    for (const mv of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) { assert.equal((await who.post(`/api/games/${g.id}/move`, { move: mv })).status, 200); who = who === w ? bl : w; }
  }
  const one = (await anon.get('/api/leaderboards/blitz')).json;
  assert.equal(one.players.length, 2); assert.equal(one.since, null);
  const saved = db((d) => d.prepare("SELECT count(*) n FROM leaderboard_snapshots WHERE board = 'blitz'").get().n);
  assert.equal(saved, 2);
  await anon.get('/api/leaderboards/blitz');
  assert.equal(db((d) => d.prepare("SELECT count(*) n FROM leaderboard_snapshots WHERE board = 'blitz'").get().n), 2, 'not saved again');
  // yesterday's places are what today is compared with
  db((d) => d.prepare("UPDATE leaderboard_snapshots SET day = '2000-01-01', rank = 3 - rank WHERE board = 'blitz'").run());
  const two = (await anon.get('/api/leaderboards/blitz')).json;
  assert.equal(two.since, '2000-01-01');
  assert.deepEqual(two.players.map((p) => p.moved).sort(), [-1, 1]);
});
