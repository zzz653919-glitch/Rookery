// Free audience predictions on a live stream's board: one per player, checked by the server against the real game,
// closed at the right moment, counted from real submissions only, and never touching ratings or XP.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, newDataDir, removeDir, client } from './lib/server.mjs';

let dir, srv, admin, anon;
before(async () => { dir = newDataDir(); srv = await startServer(dir); admin = client(srv.base); anon = client(srv.base); assert.equal((await admin.login()).status, 200); });
after(async () => { await srv?.stop(); removeDir(dir); });

async function player(name) {
  const c = client(srv.base);
  const r = await c.post('/api/register', { username: name, password: 'Rook-7788-x' });
  assert.equal(r.status, 201, r.text);
  c.cookie = r.setCookie.split(';')[0]; c.csrf = r.json.csrf; c.me = r.json.user;
  return c;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); // the panel reads the stream's games through a 1.5 s cache
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();

test('predictions: winner and next move, validated against the real game; history and accuracy; ratings untouched', async () => {
  const s = await player('PredStar'), o = await player('PredOpp'), fan = await player('PredFan'), fan2 = await player('PredFan2');
  const made = await admin.post('/api/admin/world/broadcasts', { title: 'PredStar live', provider: 'youtube_video', ref: 'abcdefghijk', streamer: 'PredStar', starts_at: ago(1) });
  assert.equal(made.status, 201, made.text); const id = made.json.id;
  assert.equal((await s.post('/api/games/queue', { base: 300, inc: 0 })).json.status, 'waiting');
  const m = await o.post('/api/games/queue', { base: 300, inc: 0 }); const gameId = m.json.gameId, key = 'm:' + gameId;
  const view = (await s.get('/api/games/' + gameId)).json; const white = view.you === 'w' ? s : o, black = view.you === 'w' ? o : s;
  const before = (await anon.get('/api/users/PredFan')).json;

  // nobody has predicted yet: zeros, never invented numbers
  let p = (await anon.get(`/api/streams/${id}/predictions?game=${encodeURIComponent(key)}`)).json;
  assert.equal(p.winner.total, 0); assert.equal(p.move.total, 0); assert.equal(p.community.participants, 0); assert.equal(p.mine, null);
  assert.equal(p.winner.open, true); assert.equal(p.move.open, true);
  // signing in is required; a game this stream does not show is refused
  assert.equal((await anon.post(`/api/streams/${id}/predictions/winner`, { game: key, choice: 'w' })).status, 401);
  assert.equal((await fan.post(`/api/streams/${id}/predictions/winner`, { game: 'm:999999', choice: 'w' })).status, 404);
  assert.equal((await fan.post(`/api/streams/${id}/predictions/winner`, { game: key, choice: 'x' })).status, 400);

  // one winner prediction per player: changing it replaces the old one
  assert.equal((await fan.post(`/api/streams/${id}/predictions/winner`, { game: key, choice: 'w' })).status, 200);
  p = (await fan.post(`/api/streams/${id}/predictions/winner`, { game: key, choice: 'b' })).json;
  assert.equal(p.winner.total, 1); assert.equal(p.mine.winner, 'b'); assert.equal(p.winner.pct.b, 100);
  await fan2.post(`/api/streams/${id}/predictions/winner`, { game: key, choice: 'w' });

  // next move: must be legal in the real position and for the move that is really next
  assert.equal((await fan.post(`/api/streams/${id}/predictions/move`, { game: key, ply: 0, move: 'e2e5' })).status, 400, 'illegal move');
  assert.equal((await fan.post(`/api/streams/${id}/predictions/move`, { game: key, ply: 3, move: 'e2e4' })).status, 409, 'not the move that is next');
  p = (await fan.post(`/api/streams/${id}/predictions/move`, { game: key, ply: 0, move: 'f2f3' })).json;
  assert.equal(p.mine.move, 'f3');
  p = (await fan2.post(`/api/streams/${id}/predictions/move`, { game: key, ply: 0, move: 'e2e4' })).json;
  assert.equal(p.move.total, 2); assert.equal(p.community.participants, 2);

  // the real move closes the round and shows who was right
  assert.equal((await white.post(`/api/games/${gameId}/move`, { move: 'f2f3' })).status, 200);
  assert.equal((await fan.post(`/api/streams/${id}/predictions/move`, { game: key, ply: 0, move: 'e2e4' })).status, 409, 'that round is closed');
  p = (await fan.get(`/api/streams/${id}/predictions?game=${encodeURIComponent(key)}`)).json;
  assert.equal(p.last.actual, 'f3'); assert.equal(p.last.total, 2); assert.equal(p.last.correct, 1); assert.equal(p.last.correctPct, 50);
  assert.equal(p.mine.lastMove.correct, true); assert.equal(p.community.moveAccuracy, 50);

  // the game ends: predictions close and are compared with the result
  await fan.post(`/api/streams/${id}/predictions/move`, { game: key, ply: 1, move: 'e7e5' });
  assert.equal((await black.post(`/api/games/${gameId}/move`, { move: 'e7e5' })).status, 200);
  assert.equal((await white.post(`/api/games/${gameId}/move`, { move: 'g2g4' })).status, 200);
  assert.equal((await black.post(`/api/games/${gameId}/move`, { move: 'd8h4' })).status, 200);
  await wait(1600);
  p = (await fan.get(`/api/streams/${id}/predictions?game=${encodeURIComponent(key)}`)).json;
  assert.equal(p.live, false); assert.equal(p.result, '0-1'); assert.equal(p.winner.open, false); assert.equal(p.move.open, false); assert.equal(p.winner.correctPct, 50);
  assert.equal((await fan.post(`/api/streams/${id}/predictions/winner`, { game: key, choice: 'w' })).status, 409, 'closed when the game ends');

  const h = (await fan.get('/api/me/predictions')).json;
  assert.equal(h.summary.total, 3); assert.equal(h.summary.resolved, 3); assert.equal(h.summary.correct, 3); assert.equal(h.summary.accuracy, 100);
  assert.ok(h.items.some((x) => x.kind === 'winner' && x.status === 'correct' && x.actual === '0-1'));
  assert.ok(h.badges.find((b) => b.id === 'first').earned);
  const h2 = (await fan2.get('/api/me/predictions')).json;
  assert.equal(h2.summary.correct, 0); assert.ok(h2.items.every((x) => x.status === 'wrong'));
  assert.equal((await anon.get('/api/me/predictions')).status, 401);

  // predictions never change ratings or XP
  const afterP = (await anon.get('/api/users/PredFan')).json;
  assert.deepEqual(afterP.ratings, before.ratings); assert.equal(afterP.xp, before.xp);
});

test('winner predictions close after move 15; the list card shows the real position of the stream\'s game', async () => {
  const s = await player('LongStar'), o = await player('LongOpp'), fan = await player('LongFan');
  const made = await admin.post('/api/admin/world/broadcasts', { title: 'LongStar live', provider: 'youtube_video', ref: 'abcdefghijk', streamer: 'LongStar', starts_at: ago(1) });
  const id = made.json.id;
  await s.post('/api/games/queue', { base: 600, inc: 0 }); const gameId = (await o.post('/api/games/queue', { base: 600, inc: 0 })).json.gameId, key = 'm:' + gameId;
  const view = (await s.get('/api/games/' + gameId)).json; const by = { [view.you]: s, [view.you === 'w' ? 'b' : 'w']: o };
  // 15 moves of the Ruy Lopez: the game is still going after move 15
  const line = 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 b1d2 c8b7 b3c2 f8e8 d2f1 e7f8 f1g3 g7g6 a2a4 c7c5'.split(' ');
  for (let i = 0; i < line.length; i++) assert.equal((await by[i % 2 ? 'b' : 'w'].post(`/api/games/${gameId}/move`, { move: line[i] })).status, 200, line[i]);
  await wait(1600);
  const st = (await anon.get(`/api/streams/${id}/games`)).json.games[0];
  const p = (await fan.get(`/api/streams/${id}/predictions?game=${encodeURIComponent(key)}`)).json;
  assert.equal(p.winner.open, false);
  assert.equal((await fan.post(`/api/streams/${id}/predictions/winner`, { game: key, choice: 'd' })).status, 409);
  // the list: the live card carries the game it shows, with its real position and last move
  const list = (await anon.get('/api/streams')).json;
  const card = [...list.live, ...list.completed].find((b) => b.id === id);
  assert.equal(st.live, true); assert.equal(st.plies, 30);
  {
    assert.equal(card.preview.key, key); assert.equal(card.preview.fen, st.fen); assert.equal(card.preview.plies, st.plies);
    assert.deepEqual(card.preview.last, ['c7', 'c5']); assert.ok(card.preview.white.name && card.preview.black.name);
  }
});
