// Profile frames, Chess Profile 2.0, the global leaderboards and the Game Library, end to end over HTTP.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { startServer, newDataDir, removeDir, client } from './lib/server.mjs';
import { setPieceSvg } from '../js/ui/set-pieces.js';

const LIBSQL = process.env.ROOKERY_TEST_DB === 'libsql';
let dir, srv;
before(async () => { dir = newDataDir(); srv = await startServer(dir, { ROOKERY_LOGIN_MAX_PER_IP: '1000', ROOKERY_OAUTH_START_MAX: '1000' }); });
after(async () => { await srv?.stop(); removeDir(dir); });
const db = (fn) => { const d = new DatabaseSync(join(dir, LIBSQL ? 'turso.db' : 'rookery.db')); d.exec('PRAGMA busy_timeout = 4000'); try { return fn(d); } finally { d.close(); } };
const stamp = () => new Date().toISOString();

async function player(name) {
  const c = client(srv.base);
  const r = await c.post('/api/register', { username: name, password: 'Rook-7788-x' });
  assert.equal(r.status, 201, r.text);
  c.cookie = r.setCookie.split(';')[0]; c.csrf = r.json.csrf; c.me = r.json.user;
  return c;
}
// Ratings as the server would have stored them after rated games (the tests cannot play hundreds of games).
const setRating = (c, cat, rating, games, peak = rating) => db((d) => d.prepare(`INSERT INTO ratings(user_id, category, rating, games, wins, losses, draws, peak, updated_at) VALUES (?,?,?,?,?,0,0,?,?)
  ON CONFLICT(user_id, category) DO UPDATE SET rating = excluded.rating, games = excluded.games, wins = excluded.wins, peak = excluded.peak, updated_at = excluded.updated_at`).run(c.me.id, cat, rating, games, games, peak, stamp()));
const frameOf = (list, id) => list.frames.find((f) => f.id === id);
async function rated(a, b, moves = ['f2f3', 'e7e5', 'g2g4', 'd8h4'], rated = true) {
  assert.equal((await a.post('/api/games/queue', { base: 300, inc: 0, rated })).json.status, 'waiting');
  const r = await b.post('/api/games/queue', { base: 300, inc: 0, rated }); assert.equal(r.json.status, 'matched', r.text);
  const g = (await a.get('/api/games/' + r.json.gameId)).json;
  const white = g.you === 'w' ? a : b, black = g.you === 'w' ? b : a;
  let who = white;
  for (const m of moves) { const x = await who.post(`/api/games/${g.id}/move`, { move: m }); assert.equal(x.status, 200, x.text); who = who === white ? black : white; }
  return { id: g.id, white, black };
}

test('a new player has the starter frames, the others are locked; a locked frame cannot be chosen; the choice shows everywhere', async () => {
  const a = await player('Frida'), b = await player('Gosha');
  const list = (await a.get('/api/frames')).json;
  assert.equal(frameOf(list, 'sprout').status, 'unlocked'); assert.equal(frameOf(list, 'pawn').status, 'unlocked');
  for (const id of ['bronze', 'gold', 'diamond', 'legendary', 'elite', 'grand-champion', 'veteran', 'streak']) assert.equal(frameOf(list, id).status, 'locked', id);
  assert.equal((await a.put('/api/me/frame', { frame: 'gold' })).status, 403);
  assert.equal((await a.put('/api/me/frame', { frame: 'no-such' })).status, 404);
  assert.equal((await a.put('/api/me/frame', { frame: 'sprout' })).json.frame, 'sprout');
  assert.equal((await b.get('/api/users/Frida')).json.user.frame, 'sprout', 'others see the frame');
  assert.equal((await b.get('/api/users/Frida/profile')).json.user.frame, 'sprout');
  // a rating sent by the browser counts for nothing
  await a.put('/api/me', { rating: 2900, ratings: { blitz: { rating: 2900 } } });
  assert.equal(frameOf((await a.get('/api/frames')).json, 'legendary').status, 'locked');
  assert.equal((await a.put('/api/me/frame', { frame: null })).json.frame, null);
  assert.equal((await b.get('/api/users/Frida')).json.user.frame, null, 'back to the default (no frame)');
  assert.equal((await client(srv.base).put('/api/me/frame', { frame: 'sprout' }, { noCookie: true })).status, 401);
});

test('rating frames unlock from the stored rating after enough rated games, and stay unlocked', async () => {
  const a = await player('Ilhom');
  setRating(a, 'blitz', 1650, 3);
  let f = (await a.get('/api/frames')).json;
  assert.equal(frameOf(f, 'bronze').status, 'locked', 'too few rated games');
  setRating(a, 'blitz', 1650, 6);
  f = (await a.get('/api/frames')).json;
  for (const id of ['bronze', 'silver', 'gold']) assert.equal(frameOf(f, id).status, 'unlocked', id);
  assert.equal(frameOf(f, 'platinum').status, 'locked');
  assert.deepEqual(frameOf(f, 'platinum').progress, { rating: 1650, need: 1800, games: 6, needGames: 10 });
  assert.equal((await a.put('/api/me/frame', { frame: 'gold' })).json.frame, 'gold');
  setRating(a, 'blitz', 1350, 8, 1650); // a bad week
  f = (await a.get('/api/frames')).json;
  assert.equal(frameOf(f, 'gold').status, 'unlocked', 'rating frames are kept'); assert.equal(f.shown, 'gold');
  const ev = db((d) => d.prepare("SELECT frame_id, action FROM frame_events WHERE user_id = ? ORDER BY id").all(a.me.id));
  assert.ok(ev.some((e) => e.frame_id === 'gold' && e.action === 'unlock'));
  assert.equal(ev.filter((e) => e.frame_id === 'gold').length, 1, 'logged once');
});

test('leaderboard frames are strict bands (No. 1, 2–3, 4–10): switched on and off automatically, one band per player, with notices', async () => {
  db((d) => d.prepare("UPDATE frames SET min_games = 0, min_opponents = 0, updated_at = ? WHERE kind = 'rank'").run(stamp()));
  const x = await player('Rank_One'), y = await player('Rank_Two'), z = await player('Rank_Three'), w = await player('Rank_Four');
  db((d) => d.prepare('UPDATE ratings SET rating = 1200, updated_at = ? WHERE rating > 2000').run(stamp()));
  setRating(x, 'rapid', 2950, 40); setRating(y, 'rapid', 2900, 40); setRating(z, 'rapid', 2850, 40); setRating(w, 'rapid', 2800, 40);
  let fx = (await x.get('/api/frames')).json;
  assert.equal(fx.rank, 1); assert.equal(fx.bestRank, 1);
  assert.equal(frameOf(fx, 'grand-champion').status, 'unlocked');
  for (const id of ['podium', 'legend', 'royal', 'champion', 'elite']) assert.equal(frameOf(fx, id).status, 'locked', 'No. 1 holds only the Top 1 frame: ' + id);
  assert.equal(frameOf(fx, 'podium').minRank, 2); assert.equal(frameOf(fx, 'podium').maxRank, 3); assert.equal(frameOf(fx, 'legend').minRank, 4);
  assert.equal(fx.selected, 'grand-champion', 'entering a band puts its frame on'); assert.equal(fx.shown, 'grand-champion');
  const fz = (await z.get('/api/frames')).json, fw = (await w.get('/api/frames')).json;
  assert.equal(frameOf(fz, 'podium').status, 'unlocked'); assert.equal(frameOf(fz, 'grand-champion').status, 'locked'); assert.equal(fz.shown, 'podium');
  assert.equal(frameOf(fw, 'legend').status, 'unlocked'); assert.equal(frameOf(fw, 'podium').status, 'locked'); assert.equal(fw.shown, 'legend');
  assert.equal((await z.put('/api/me/frame', { frame: 'grand-champion' })).status, 403, 'only the number one');
  const holders = () => db((d) => Object.fromEntries(d.prepare("SELECT frame_id, count(*) n FROM user_frames WHERE active = 1 AND frame_id IN ('grand-champion','podium','legend') GROUP BY frame_id").all().map((r) => [r.frame_id, r.n])));
  const bandSizes = (h) => { assert.equal(h['grand-champion'], 1); assert.equal(h.podium, 2); assert.ok(h.legend >= 1 && h.legend <= 7); };
  bandSizes(holders());
  const kinds = async (c) => (await c.get('/api/notifications')).json.items.map((n) => n.kind);
  assert.ok((await kinds(x)).includes('rank-1')); assert.ok((await kinds(z)).includes('rank-top3')); assert.ok((await kinds(w)).includes('rank-top10'));

  setRating(y, 'rapid', 2990, 41); // overtaken: x drops to No. 2
  fx = (await x.get('/api/frames')).json;
  assert.equal(fx.rank, 2); assert.equal(fx.bestRank, 1, 'the best place is kept');
  assert.equal(frameOf(fx, 'grand-champion').status, 'lost'); assert.equal(frameOf(fx, 'podium').status, 'unlocked');
  assert.equal(fx.selected, 'grand-champion', 'the choice is kept'); assert.equal(fx.shown, 'podium', 'the frame of the current band is shown');
  assert.equal((await z.get('/api/users/Rank_One')).json.user.frame, 'podium');
  assert.equal((await z.get('/api/users/Rank_Two')).json.user.frame, 'grand-champion');
  bandSizes(holders()); // still exactly one No. 1
  assert.ok((await kinds(x)).includes('rank-lost')); assert.ok((await kinds(y)).includes('rank-1'));
  const card = (await z.get('/api/users/Rank_One/profile')).json.ranking;
  assert.equal(card.rank, 2); assert.equal(card.bestRank, 1); assert.equal(card.frame.id, 'podium'); assert.equal(card.frame.status, 'active');
  assert.equal(card.next.id, 'grand-champion'); assert.equal(card.next.places, 1); assert.ok(card.next.ratingGap > 0);

  setRating(x, 'rapid', 3000, 41); // back on top
  fx = (await x.get('/api/frames')).json;
  assert.equal(frameOf(fx, 'grand-champion').status, 'unlocked'); assert.equal(fx.shown, 'grand-champion');
  assert.equal((await z.get('/api/users/Rank_One')).json.user.frame, 'grand-champion');
  assert.ok((await kinds(x)).includes('rank-regained'));
  const ev = db((d) => d.prepare("SELECT action FROM frame_events WHERE user_id = ? AND frame_id = 'grand-champion' ORDER BY id").all(x.me.id)).map((e) => e.action);
  assert.deepEqual(ev, ['unlock', 'revoke', 'regain']);

  // a player who chose a permanent frame keeps showing it
  assert.equal((await z.put('/api/me/frame', { frame: 'sprout' })).json.frame, 'sprout');
  setRating(z, 'rapid', 3100, 41);
  const fz2 = (await z.get('/api/frames')).json;
  assert.equal(frameOf(fz2, 'grand-champion').status, 'unlocked'); assert.equal(fz2.shown, 'sprout');

  // a rated-game farm against one friend does not give a leaderboard frame; without one, the best permanent frame shows
  db((d) => d.prepare("UPDATE frames SET min_opponents = 3, updated_at = ? WHERE kind = 'rank'").run(stamp()));
  fx = (await x.get('/api/frames')).json;
  assert.equal(frameOf(fx, 'podium').status, 'lost'); assert.equal(fx.selected, 'grand-champion');
  assert.equal(fx.shown, 'legendary', 'falls back to the best rating frame');
  db((d) => d.prepare("UPDATE frames SET min_games = 10, min_opponents = 3, updated_at = ? WHERE kind = 'rank'").run(stamp()));
  db((d) => d.prepare('UPDATE ratings SET rating = 1200, peak = 1200, updated_at = ? WHERE rating > 2000').run(stamp()));
});

test('a rated game feeds the rating history, the profile, the leaderboards and the library; unrated games do not count for ratings', async () => {
  const a = await player('Kamola'), b = await player('Lazizbek'), c = await player('Malika');
  const { id, white, black } = await rated(a, b);
  const winner = black.me.username, loser = white.me.username;
  const hist = db((d) => d.prepare('SELECT user_id, rating_before, rating_after FROM rating_history WHERE game_id = ?').all(id));
  assert.equal(hist.length, 2);
  const cas = await rated(a, c, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4'], false);
  await cas.white.post(`/api/games/${cas.id}/resign`);
  assert.equal(db((d) => d.prepare('SELECT count(*) n FROM rating_history WHERE game_id = ?').get(cas.id)).n, 0, 'unrated: no rating change');

  const p = (await c.get(`/api/users/${winner}/profile`)).json;
  // colours are random: the winner of the rated game may also have won the casual one (White resigned it)
  assert.equal(p.stats.wins, 1 + (cas.black.me.username === winner ? 1 : 0)); assert.ok(p.stats.games >= 1); assert.ok(p.stats.bestStreak >= 1);
  assert.equal(p.history.length, 1); assert.ok(p.history[0].d > 0);
  const won = p.recent.find((g) => g.id === id); assert.equal(won.result, 'w'); assert.equal(won.opponent.username, loser); assert.ok(won.delta > 0);
  assert.equal(p.header.playerId, black.me.id);
  const pa = (await c.get('/api/users/Kamola/profile')).json;
  assert.equal(pa.stats.games, 2, 'rated and casual games are counted'); assert.equal(pa.stats.rated, 1);
  assert.ok(pa.performance.white.games + pa.performance.black.games === 2);
  const italian = pa.performance.favorite.find((o) => /Italian/.test(o.name));
  assert.ok(italian, JSON.stringify(pa.performance.favorite));

  const lib = (await a.get('/api/library')).json;
  assert.equal(lib.total, 2); assert.ok(lib.games.every((g) => g.white.username && g.black.username));
  assert.equal((await a.get('/api/library?rated=1')).json.total, 1);
  assert.equal((await a.get('/api/library?rated=0')).json.total, 1);
  assert.equal((await a.get('/api/library?opp=malik')).json.total, 1);
  assert.equal((await a.get('/api/library?opening=italian')).json.total, 1);
  const res = a === white ? 'loss' : 'win';
  assert.ok((await a.get('/api/library?result=' + res)).json.games.some((g) => g.id === id));
  assert.ok((await a.get('/api/library?result=' + (res === 'win' ? 'loss' : 'win'))).json.games.every((g) => g.id !== id));
  assert.equal((await a.get('/api/library?from=2000-01-01&to=2000-01-02')).json.total, 0);
  const one = (await a.get('/api/library/' + id)).json;
  assert.deepEqual(one.sans, ['f3', 'e5', 'g4', 'Qh4#']); assert.equal(one.result, '0-1'); assert.equal(one.mine, true);
  assert.match(one.pgn, /\[WhiteElo "\d+"\]/); assert.match(one.pgn, /1\. f3 e5 2\. g4 Qh4# 0-1/); assert.match(one.pgn, /\[Termination "checkmate"\]/);
  // notes and favourites belong to the player
  assert.equal((await a.put(`/api/library/${id}/note`, { note: 'Never play f3 and g4' })).json.note, 'Never play f3 and g4');
  assert.equal((await c.put(`/api/library/${id}/note`, { note: 'mine now' })).status, 403);
  assert.equal((await c.post(`/api/library/${id}/favorite`)).status, 403);
  assert.equal((await a.post(`/api/library/${id}/favorite`)).json.fav, true);
  assert.equal((await a.get('/api/library?fav=1')).json.total, 1);
  assert.equal((await b.get('/api/library/' + id)).json.note, '', 'the other player does not see my note');
  assert.equal((await c.get('/api/library/' + id)).json.note, null);
  assert.equal((await a.get('/api/library/' + id)).json.note, 'Never play f3 and g4');

  const lb = (await c.get('/api/leaderboards/active')).json;
  const names = lb.players.map((x) => x.username);
  assert.equal(new Set(names).size, names.length, 'no duplicate entries');
  assert.equal(lb.players.find((x) => x.username === 'Kamola').games, 2);
  const daily = (await c.get('/api/leaderboards/daily')).json;
  assert.ok(daily.players[0].value > 0 && daily.players[0].username === winner);
  assert.equal((await c.get('/api/leaderboards/whatever')).status, 404);
});

test('overall leaderboard: backend order, search, pagination and the viewer\'s own place', async () => {
  const names = ['Board_A', 'Board_B', 'Board_C', 'Board_D'];
  const ps = []; for (const n of names) ps.push(await player(n));
  ps.forEach((c, i) => setRating(c, 'blitz', 2600 - i * 50, 5));
  const lb = (await ps[2].get('/api/leaderboards/overall')).json;
  const mine = lb.players.filter((x) => names.includes(x.username)).map((x) => x.username);
  assert.deepEqual(mine, names);
  const ranks = lb.players.map((x) => x.rank); assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
  assert.equal(lb.me.username, 'Board_C'); assert.equal(lb.me.rank, lb.players.find((x) => x.username === 'Board_C').rank);
  const s = (await ps[0].get('/api/leaderboards/overall?q=board_d')).json;
  assert.equal(s.players.length, 1); assert.equal(s.players[0].username, 'Board_D');
  assert.ok(s.players[0].winRate === 100);
  ps.forEach((c) => setRating(c, 'blitz', 1200, 5));
});

test('privacy: hidden sections are not sent to others; games are shared only when every player allows it', async () => {
  const a = await player('Nodira'), b = await player('Oybek'), c = await player('Pulat');
  const { id } = await rated(a, b);
  assert.equal((await a.put('/api/me/privacy', { stats: true, history: false, games: false, openings: false, share: false })).status, 200);
  const other = (await c.get('/api/users/Nodira/profile')).json;
  assert.ok(other.stats); assert.equal(other.history, undefined); assert.equal(other.recent, undefined); assert.equal(other.performance, undefined);
  assert.equal(other.privacy, undefined, 'the settings themselves are private');
  const own = (await a.get('/api/users/Nodira/profile')).json;
  assert.ok(own.history && own.recent && own.performance); assert.equal(own.privacy.history, false);
  assert.equal((await c.get('/api/library/' + id)).status, 403);
  assert.equal((await b.get('/api/library/' + id)).status, 200, 'the other player still has it');
  await a.put('/api/me/privacy', { share: true });
  const shared = await client(srv.base).get('/api/library/' + id, { noCookie: true });
  assert.equal(shared.status, 200); assert.equal(shared.json.note, null); assert.equal(shared.json.mine, false);
  assert.equal((await c.put('/api/me/privacy', 'nope')).status, 400);
});

test('frame admin: players cannot reach it; the admin changes a condition and it applies', async () => {
  const a = await player('Qodir');
  assert.ok([401, 403].includes((await a.get('/api/admin/frames')).status));
  assert.ok([401, 403].includes((await a.put('/api/admin/frames/gold', { minRating: 0 })).status));
  const admin = client(srv.base); assert.equal((await admin.login()).status, 200);
  const list = (await admin.get('/api/admin/frames')).json.frames;
  assert.ok(list.length >= 18 && list.every((f) => f.holders));
  assert.equal((await admin.put('/api/admin/frames/bronze', { minRating: -5 })).status, 400);
  assert.equal((await admin.put('/api/admin/frames/bronze', { minRating: 1200, minGames: 0 })).status, 200);
  assert.equal(frameOf((await a.get('/api/frames')).json, 'bronze').status, 'unlocked');
  assert.equal((await admin.put('/api/admin/frames/bronze', { enabled: false })).status, 200);
  assert.equal(frameOf((await a.get('/api/frames')).json, 'bronze'), undefined, 'a disabled frame is not offered');
  await admin.put('/api/admin/frames/bronze', { enabled: true, minRating: 1300, minGames: 5 });
  assert.ok((await admin.get('/api/admin/frames/events')).json.events.length > 0);
});

test('frame designs: every frame has a picture (or a ring) and a sane avatar size', async () => {
  const { frameSvg, frameWrap, hasFrame, avatarInFrame, FRAME_IMAGES } = await import('../js/ui/frames.js');
  const { DEFAULT_FRAMES } = await import('../server/frames.mjs');
  const { existsSync } = await import('node:fs');
  for (const f of DEFAULT_FRAMES) {
    assert.ok(hasFrame(f.id), 'design for ' + f.id);
    const art = frameSvg(f.id), wrap = frameWrap('<i></i>', f.id, 40);
    assert.ok(art.length > 20, f.id); assert.doesNotMatch(art + wrap, /NaN|undefined|Infinity/, f.id);
    const k = avatarInFrame(f.id); assert.ok(k >= 0.38 && k <= 0.82, f.id + ' avatar ' + k);
    if (FRAME_IMAGES[f.id]) for (const ext of ['avif', 'png']) assert.ok(existsSync(new URL(`../img/frames/${f.id}.${ext}`, import.meta.url)), `img/frames/${f.id}.${ext}`);
  }
  assert.ok(Object.keys(FRAME_IMAGES).every((id) => DEFAULT_FRAMES.some((f) => f.id === id)), 'no picture without a frame');
  assert.ok(setPieceSvg); // the set renderer still loads next to the frames
});

test('seasonal frames: open to everyone only during their season or holiday; a chosen one switches off and back on with the dates', async () => {
  const { todayIn, addDays } = await import('../server/site-themes.mjs');
  const today = todayIn();
  const setSpring = (from, to) => db((d) => d.prepare('UPDATE site_themes SET starts_on = ?, ends_on = ?, recurring = 0, auto_dates = NULL, enabled = 1, updated_at = ? WHERE id = ?').run(from, to, stamp(), 'spring'));
  const a = await player('Bahor'), viewer = await player('Kuzatuvchi');
  await a.get('/api/frames'); // the site themes are set up on first use
  setSpring(addDays(today, -1), addDays(today, 1));
  let list = (await a.get('/api/frames')).json;
  const spring = frameOf(list, 'spring');
  assert.equal(spring.kind, 'season'); assert.equal(spring.status, 'unlocked'); assert.equal(spring.progress.open, true);
  assert.equal(spring.progress.end, addDays(today, 1));
  assert.equal((await a.put('/api/me/frame', { frame: 'spring' })).json.frame, 'spring');
  assert.equal((await viewer.get('/api/users/Bahor')).json.user.frame, 'spring');
  // the season ends: the frame switches off by itself, the player shows their best permanent frame, and cannot pick it
  setSpring(addDays(today, -10), addDays(today, -2));
  list = (await a.get('/api/frames')).json;
  assert.equal(frameOf(list, 'spring').status, 'locked'); assert.equal(list.selected, 'spring');
  assert.notEqual(list.shown, 'spring');
  assert.notEqual((await viewer.get('/api/users/Bahor')).json.user.frame, 'spring');
  assert.equal((await a.put('/api/me/frame', { frame: 'spring' })).status, 403);
  // next year it opens again: the kept choice is shown again
  setSpring(addDays(today, 0), addDays(today, 3));
  list = (await a.get('/api/frames')).json;
  assert.equal(list.shown, 'spring');
  assert.equal((await viewer.get('/api/users/Bahor')).json.user.frame, 'spring');
});
