// Online play end to end over HTTP and WebSocket: matchmaking, private rooms, legality, clocks, ratings, spectating.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { startServer, newDataDir, removeDir, client } from './lib/server.mjs';

const LIBSQL = process.env.ROOKERY_TEST_DB === 'libsql';
let dir, srv;
before(async () => { dir = newDataDir(); srv = await startServer(dir); });
after(async () => { await srv?.stop(); removeDir(dir); });
const dbWrite = (sql, ...a) => { const d = new DatabaseSync(join(dir, LIBSQL ? 'turso.db' : 'rookery.db')); d.exec('PRAGMA busy_timeout = 4000'); try { return d.prepare(sql).run(...a); } finally { d.close(); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function player(name) {
  const c = client(srv.base);
  const r = await c.post('/api/register', { username: name, password: 'Rook-7788-x' });
  assert.equal(r.status, 201, r.text);
  c.cookie = r.setCookie.split(';')[0]; c.csrf = r.json.csrf; c.me = r.json.user;
  return c;
}
const mv = (c, id, m) => c.post(`/api/games/${id}/move`, { move: m });
async function matched(a, b, base = 300, inc = 0, rated = true) {
  const r1 = await a.post('/api/games/queue', { base, inc, rated }); assert.equal(r1.json.status, 'waiting');
  const r2 = await b.post('/api/games/queue', { base, inc, rated }); assert.equal(r2.json.status, 'matched', r2.text);
  const p1 = await a.get('/api/games/queue'); assert.equal(p1.json.status, 'matched'); assert.equal(p1.json.gameId, r2.json.gameId);
  const g = (await a.get('/api/games/' + r2.json.gameId)).json;
  const white = g.you === 'w' ? a : b, black = g.you === 'w' ? b : a;
  return { id: g.id, white, black, g };
}

test('matchmaking pairs two players with the same time control; a third one keeps waiting; only offered controls are accepted', async () => {
  const [a, b, c] = [await player('Alice'), await player('Bob'), await player('Carl')];
  assert.equal((await a.post('/api/games/queue', { base: 123, inc: 4 })).status, 400);
  assert.equal((await a.post('/api/games/queue', { base: 300, inc: 0 })).json.status, 'waiting');
  assert.equal((await c.post('/api/games/queue', { base: 60, inc: 0 })).json.status, 'waiting', 'different control: no match');
  const r = await b.post('/api/games/queue', { base: 300, inc: 0 }); assert.equal(r.json.status, 'matched');
  assert.equal((await a.get('/api/games/queue')).json.status, 'matched');
  assert.equal((await c.get('/api/games/queue')).json.status, 'waiting');
  await c.del('/api/games/queue'); assert.equal((await c.get('/api/games/queue')).json.status, 'idle');
  const g = (await a.get('/api/games/' + r.json.gameId)).json;
  assert.equal(g.status, 'active'); assert.equal(g.kind, 'rated'); assert.equal(g.category, 'blitz');
  assert.ok(g.players.w && g.players.b && g.players.w.id !== g.players.b.id);
  assert.equal(g.fen, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
});

test('the server enforces turns, legality and ownership; checkmate ends the game and updates both ratings', async () => {
  const [a, b, spectator] = [await player('Dana'), await player('Egor'), client(srv.base)];
  const { id, white, black } = await matched(a, b);
  assert.equal((await mv(black, id, 'e7e5')).status, 409, 'not black\'s turn');
  assert.equal((await mv(white, id, 'e2e5')).status, 400, 'illegal move');
  assert.equal((await mv(white, id, 'zzzz')).status, 400);
  const outsider = await player('Frank'); assert.equal((await mv(outsider, id, 'e2e4')).status, 403);
  assert.equal((await spectator.post(`/api/games/${id}/move`, { move: 'e2e4' }, { noCookie: true })).status, 401);
  // fool's mate
  assert.equal((await mv(white, id, 'f2f3')).status, 200); assert.equal((await mv(black, id, 'e7e5')).status, 200);
  assert.equal((await mv(white, id, 'g2g4')).status, 200);
  const last = await mv(black, id, 'd8h4'); assert.equal(last.status, 200, last.text);
  assert.equal(last.json.status, 'finished'); assert.equal(last.json.result, '0-1'); assert.equal(last.json.reason, 'checkmate');
  assert.deepEqual(last.json.sans, ['f3', 'e5', 'g4', 'Qh4#']);
  assert.ok(last.json.ratingChange.b > 0 && last.json.ratingChange.w < 0, JSON.stringify(last.json.ratingChange));
  assert.match(last.json.pgn, /\[White "(Dana|Egor)"\]/); assert.match(last.json.pgn, /Qh4#/);
  assert.equal((await mv(white, id, 'e2e4')).status, 409, 'game over');
  const wp = (await spectator.get(`/api/users/${black.me.username}`)).json;
  assert.equal(wp.ratings.blitz.wins, 1); assert.ok(wp.ratings.blitz.rating > 1200);
  const lp = (await spectator.get(`/api/users/${white.me.username}`)).json; assert.ok(lp.ratings.blitz.rating < 1200);
  assert.equal(wp.games[0].id, id);
  const lb = (await spectator.get('/api/leaderboard?category=blitz')).json;
  assert.equal(lb.players.length, 0, 'players need 3 rated games to be listed'); // minimum games rule
});

test('castling, en passant and promotion work through the server', async () => {
  const [a, b] = [await player('Gina'), await player('Hugo')];
  const { id, white, black } = await matched(a, b, 600, 5);
  const seq = ['e2e4', 'a7a6', 'g1f3', 'b7b5', 'f1e2', 'b5b4', 'e1g1', 'a6a5', 'a2a4', 'b4a3', 'd2d3', 'a3b2', 'b1c3', 'b2a1q'];
  let who = white;
  for (const m of seq) { const r = await mv(who, id, m); assert.equal(r.status, 200, m + ' ' + r.text); who = who === white ? black : white; }
  const g = (await a.get('/api/games/' + id)).json;
  assert.ok(g.sans.includes('O-O') && g.sans.some((s) => /xa3/.test(s)) && g.sans.at(-1).includes('=Q'), g.sans.join(' '));
});

test('private room: share the link, the friend joins, spectators watch, resign, rematch with swapped colours', async () => {
  const [a, b, c] = [await player('Ivan'), await player('Jana'), client(srv.base)];
  const room = await a.post('/api/games/room', { base: 180, inc: 2, color: 'w' }); assert.equal(room.status, 201);
  const id = room.json.id;
  const waiting = (await c.get('/api/games/' + id)).json; assert.equal(waiting.status, 'waiting'); assert.equal(waiting.players.w.username, 'Ivan'); assert.equal(waiting.players.b, null);
  assert.equal((await c.post(`/api/games/${id}/join`, {}, { noCookie: true })).status, 401);
  const joined = await b.post(`/api/games/${id}/join`, {}); assert.equal(joined.json.status, 'active'); assert.equal(joined.json.you, 'b'); assert.equal(joined.json.kind, 'casual');
  assert.equal((await (await player('Kira')).post(`/api/games/${id}/join`, {})).status, 409, 'room is full');
  assert.equal((await a.post('/api/games/queue', { base: 180, inc: 2 })).status, 200);
  await a.del('/api/games/queue');
  assert.equal((await mv(a, id, 'e2e4')).status, 200);
  const live = (await c.get('/api/games/live')).json.games; assert.ok(live.some((x) => x.id === id), 'spectators can find running games');
  assert.equal((await mv(b, id, 'e7e5')).status, 200);
  assert.equal((await b.post(`/api/games/${id}/abort`, {})).status, 409, 'too late to abort');
  const res = await b.post(`/api/games/${id}/resign`, {}); assert.equal(res.json.result, '1-0'); assert.equal(res.json.reason, 'resignation');
  const r1 = await b.post(`/api/games/${id}/rematch`, {}); assert.equal(r1.status, 200);
  const r2 = await a.post(`/api/games/${id}/rematch`, {}); assert.equal(r2.json.id, r1.json.id, 'both end up in the same new game');
  const g2 = (await a.get('/api/games/' + r1.json.id)).json; assert.equal(g2.status, 'active'); assert.equal(g2.players.w.username, 'Jana', 'colours swapped');
});

test('draw offers, declines and agreement; abort before the first moves', async () => {
  const [a, b] = [await player('Lena'), await player('Mark')];
  const { id, white, black } = await matched(a, b, 300, 0, false);
  assert.equal((await white.post(`/api/games/${id}/draw`, { action: 'offer' })).status, 409, 'not before two moves');
  await mv(white, id, 'e2e4'); await mv(black, id, 'e7e5');
  assert.equal((await white.post(`/api/games/${id}/draw`, { action: 'offer' })).json.drawOffer, 'w');
  assert.equal((await black.post(`/api/games/${id}/draw`, { action: 'decline' })).json.drawOffer, null);
  await white.post(`/api/games/${id}/draw`, { action: 'offer' });
  const done = await black.post(`/api/games/${id}/draw`, { action: 'accept' });
  assert.equal(done.json.result, '1/2-1/2'); assert.equal(done.json.reason, 'agreement'); assert.equal(done.json.ratingChange, null, 'casual games do not change ratings');
  const x = await matched(await player('Nina'), await player('Oleg'));
  const ab = await x.white.post(`/api/games/${x.id}/abort`, {}); assert.equal(ab.json.status, 'aborted');
});

test('clocks are authoritative: a flag fall ends the game for the player who ran out of time', async () => {
  const [a, b] = [await player('Pavel'), await player('Rita')];
  const { id, white, black } = await matched(a, b, 60, 0);
  await mv(white, id, 'e2e4'); await mv(black, id, 'e7e5');
  const g = (await a.get('/api/games/' + id)).json; assert.equal(g.clock.running, true); assert.ok(g.clock.w <= 60000 && g.clock.w > 55000);
  dbWrite('UPDATE games SET turn_since = turn_since - 120000 WHERE id = ?', id);   // white has been thinking for two minutes
  const late = await mv(white, id, 'd2d4');
  assert.equal(late.json.status, 'finished', late.text); assert.equal(late.json.result, '0-1'); assert.equal(late.json.reason, 'time');
});

test('WebSocket: live pushes to subscribers, moves over the socket, origin check, spectators', async () => {
  const [a, b] = [await player('Sara'), await player('Timur')];
  const { id, white, black } = await matched(a, b);
  const url = srv.base.replace('http', 'ws') + '/ws';
  const open = (who, headers = {}) => new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers: { ...(who ? { cookie: who.cookie } : {}), ...headers } });
    ws.inbox = []; ws.onmessage = (e) => ws.inbox.push(JSON.parse(e.data));
    ws.onopen = () => resolve(ws); ws.onerror = (e) => reject(new Error('ws error'));
  });
  const next = async (ws, pred, ms = 3000) => { const t = Date.now(); for (;;) { const i = ws.inbox.findIndex(pred); if (i >= 0) return ws.inbox.splice(i, 1)[0]; if (Date.now() - t > ms) throw new Error('timeout waiting for message'); await sleep(20); } };
  const wsB = await open(black), wsSpec = await open(null);
  assert.equal((await next(wsB, (m) => m.t === 'hello')).user.username, black.me.username);
  assert.equal((await next(wsSpec, (m) => m.t === 'hello')).user, null);
  for (const ws of [wsB, wsSpec]) ws.send(JSON.stringify({ t: 'sub', game: id }));
  await next(wsB, (m) => m.t === 'game'); await next(wsSpec, (m) => m.t === 'game');
  assert.equal((await mv(white, id, 'e2e4')).status, 200);
  const pushed = await next(wsB, (m) => m.t === 'game' && m.game.moves.length === 1); assert.equal(pushed.game.fen.split(' ')[1], 'b');
  await next(wsSpec, (m) => m.t === 'game' && m.game.moves.length === 1);
  wsB.send(JSON.stringify({ t: 'move', game: id, move: 'e7e5', ref: 7 }));
  assert.equal((await next(wsB, (m) => m.t === 'ok')).ref, 7);
  const after = await next(wsSpec, (m) => m.t === 'game' && m.game.moves.length === 2); assert.deepEqual(after.game.sans, ['e4', 'e5']);
  wsSpec.send(JSON.stringify({ t: 'move', game: id, move: 'g1f3', ref: 8 }));
  assert.match((await next(wsSpec, (m) => m.t === 'error')).error, /Sign in/);
  wsB.send(JSON.stringify({ t: 'move', game: id, move: 'a7a5', ref: 9 }));
  assert.match((await next(wsB, (m) => m.t === 'error' && m.ref === 9)).error, /not your turn/i);
  // matchmaking notification over the socket
  const [c, d] = [await player('Ugo'), await player('Vera')];
  const wsC = await open(c); await next(wsC, (m) => m.t === 'hello');
  await c.post('/api/games/queue', { base: 600, inc: 0 }); const m2 = await d.post('/api/games/queue', { base: 600, inc: 0 });
  assert.equal((await next(wsC, (m) => m.t === 'matched')).gameId, m2.json.gameId);
  // cross-site WebSocket hijacking is refused
  await assert.rejects(open(black, { origin: 'https://evil.example' }));
  for (const ws of [wsB, wsSpec, wsC]) ws.close();
});

test('private games are joined with a 6-character code (no look-alike characters); a code works only while the game waits', async () => {
  const host = await player('KodEga'), guest = await player('KodMehmon'), late = await player('KodKechikkan');
  const r = await host.post('/api/games/room', { base: 300, inc: 0, color: 'w' }); assert.equal(r.status, 201, r.text);
  const view = (await host.get('/api/games/' + r.json.id)).json;
  assert.match(view.code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/, 'a readable code is shown to the host');
  assert.equal((await guest.post('/api/games/join-code', { code: '12' })).status, 400, 'too short');
  const wrong = view.code === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA';
  assert.equal((await guest.post('/api/games/join-code', { code: wrong })).status, 404, 'unknown code');
  assert.equal((await client(srv.base).post('/api/games/join-code', { code: view.code })).status, 401, 'joining needs an account');
  // typed in lower case with a space or dash: still accepted
  const typed = view.code.toLowerCase().slice(0, 3) + '-' + view.code.toLowerCase().slice(3);
  const j = await guest.post('/api/games/join-code', { code: typed });
  assert.equal(j.status, 200, j.text);
  assert.equal(j.json.id, r.json.id); assert.equal(j.json.status, 'active'); assert.equal(j.json.you, 'b');
  assert.equal(j.json.code, null, 'the code is not shown once the game runs');
  assert.equal((await late.post('/api/games/join-code', { code: view.code })).status, 404, 'a started game cannot be joined with its code');
  // every new room gets its own code
  const codes = new Set();
  for (let i = 0; i < 3; i++) { const x = await late.post('/api/games/room', { base: 180, inc: 2 }); codes.add((await late.get('/api/games/' + x.json.id)).json.code); }
  assert.equal(codes.size, 3);
});

test('a leftover test account (users.is_test) cannot join a real player\'s game, by code or by id', async () => {
  const host = await player('HaqiqiyEga'), tester = await player('EskiTest');
  dbWrite('UPDATE users SET is_test = 1 WHERE id = ?', tester.me.id);
  const r = await host.post('/api/games/room', { base: 300, inc: 0 }); assert.equal(r.status, 201, r.text);
  const code = (await host.get('/api/games/' + r.json.id)).json.code;
  assert.equal((await tester.post('/api/games/join-code', { code })).status, 404);
  assert.equal((await tester.post(`/api/games/${r.json.id}/join`, {})).status, 404);
  assert.equal((await host.get('/api/games/' + r.json.id)).json.status, 'waiting', 'the real game is untouched');
});

test('friend games: nothing is cancelled while the host is away before the first move; the clock starts with the first move', async () => {
  const host = await player('DoEga'), friend = await player('DoDost');
  const r = await host.post('/api/games/room', { base: 300, inc: 0, color: 'w' });
  const code = (await host.get('/api/games/' + r.json.id)).json.code;
  const j = await friend.post('/api/games/join-code', { code });
  assert.equal(j.json.status, 'active'); assert.equal(j.json.friendly, true); assert.equal(j.json.clock.running, false, 'no clock before the first move');
  // the host was away for 5 minutes (e.g. sending the code in a messenger): the game is still there
  dbWrite('UPDATE games SET turn_since = turn_since - 300000 WHERE id = ?', r.json.id);
  let v = (await host.get('/api/games/' + r.json.id)).json;
  assert.equal(v.status, 'active'); assert.equal(v.clock.w, 300000, "White's clock did not run");
  // White's first move starts Black's clock
  v = (await mv(host, r.json.id, 'e2e4')).json;
  assert.equal(v.clock.running, true);
  dbWrite('UPDATE games SET turn_since = turn_since - 20000 WHERE id = ?', r.json.id);
  v = (await friend.get('/api/games/' + r.json.id)).json;
  assert.ok(v.clock.b <= 280000 && v.clock.b > 270000, 'Black is thinking on the clock: ' + v.clock.b);
  assert.equal(v.clock.w, 300000);
  v = (await mv(friend, r.json.id, 'e7e5')).json;
  assert.ok(v.clock.b <= 280000, 'the time Black used is kept');
  // a friendly game nobody starts is closed quietly after a long time, without a result
  const r2 = await host.post('/api/games/room', { base: 300, inc: 0, color: 'w' });
  await friend.post('/api/games/join-code', { code: (await host.get('/api/games/' + r2.json.id)).json.code });
  dbWrite('UPDATE games SET turn_since = turn_since - 31 * 60000 WHERE id = ?', r2.json.id);
  v = (await host.get('/api/games/' + r2.json.id)).json;
  assert.equal(v.status, 'aborted');
});

test('matchmade games keep the 90-second first-move rule', async () => {
  const { id, white } = await matched(await player('QoidaA'), await player('QoidaB'), 180, 0);
  assert.equal((await white.get('/api/games/' + id)).json.friendly, false);
  dbWrite('UPDATE games SET turn_since = turn_since - 120000 WHERE id = ?', id);
  assert.equal((await white.get('/api/games/' + id)).json.status, 'aborted');
});

test('polling without a socket: one request says whether the game changed and brings new chat to the players', async () => {
  const host = await player('PollEga'), friend = await player('PollDost'), watcher = await player('PollKuzatuvchi');
  const r = await host.post('/api/games/room', { base: 300, inc: 0, color: 'w' });
  const id = r.json.id;
  await friend.post('/api/games/join-code', { code: (await host.get('/api/games/' + id)).json.code });
  let p = (await host.get(`/api/games/${id}/poll?v=-1&c=0`)).json;
  assert.equal(p.state.status, 'active'); assert.equal(p.state.you, 'w'); assert.equal(p.chatMax, 0);
  const v = p.version;
  p = (await host.get(`/api/games/${id}/poll?v=${v}&c=0`)).json;
  assert.equal(p.state, undefined, 'unchanged: no state is sent'); assert.equal(p.version, v);
  // a move (the quick path) shows up as a new version with the new state
  const m = await mv(host, id, 'e2e4'); assert.equal(m.status, 200, m.text); assert.deepEqual(m.json.moves, ['e2e4']); assert.equal(m.json.version, v + 1);
  p = (await friend.get(`/api/games/${id}/poll?v=${v}&c=0`)).json;
  assert.deepEqual(p.state.moves, ['e2e4']); assert.equal(p.state.you, 'b'); assert.equal(p.state.clock.running, true);
  // chat arrives with the poll, only after the given id, and only for the players
  const c1 = (await host.post(`/api/games/${id}/chat`, { text: 'salom' })).json;
  p = (await friend.get(`/api/games/${id}/poll?v=${v + 1}&c=0`)).json;
  assert.equal(p.state, undefined); assert.deepEqual(p.chat.map((x) => x.text), ['salom']); assert.equal(p.chatMax, c1.id);
  assert.equal((await friend.get(`/api/games/${id}/poll?v=${v + 1}&c=${c1.id}`)).json.chat, undefined);
  const w = (await watcher.get(`/api/games/${id}/poll?v=-1&c=0`)).json;
  assert.equal(w.chat, undefined, 'spectators never get the chat'); assert.equal(w.state.you, null);
  // wrong-turn and illegal moves still get their proper errors; a mate still ends the game
  assert.equal((await mv(host, id, 'd2d4')).status, 409);
  assert.equal((await mv(friend, id, 'e7e4')).status, 400);
  for (const [c, u] of [[friend, 'f7f6'], [host, 'd2d4'], [friend, 'g7g5']]) assert.equal((await mv(c, id, u)).status, 200);
  const mate = await mv(host, id, 'd1h5');
  assert.equal(mate.json.status, 'finished'); assert.equal(mate.json.result, '1-0');
  assert.equal((await host.get(`/api/games/${id}/poll?v=0`)).json.state.status, 'finished');
  assert.equal((await host.get('/api/games/abcdefgh/poll?v=1')).status, 404);
});
