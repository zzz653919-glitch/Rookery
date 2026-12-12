// Stream pages: the list (live / featured / popular / upcoming / completed), real viewer counts, the stream chat and its
// moderation, and the games shown on the board next to the video (the streamer's real Mateo games, validated by the server).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, newDataDir, removeDir, client } from './lib/server.mjs';
import { isNewer } from '../js/ui/broadcast-merge.js';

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
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
async function stream(body) {
  const r = await admin.post('/api/admin/world/broadcasts', { provider: 'youtube_video', ref: 'https://www.youtube.com/watch?v=abcdefghijk', official: 1, ...body });
  assert.equal(r.status, 201, r.text); return r.json.id;
}

test('admin: the streamer must be a real Mateo account, the category one from the list', async () => {
  await player('Streamy');
  const bad = await admin.post('/api/admin/world/broadcasts', { title: 'Nobody', provider: 'youtube_video', ref: 'abcdefghijk', streamer: 'no_such_player' });
  assert.equal(bad.status, 400); assert.ok(bad.json.details?.some((p) => p.path === 'streamer'));
  assert.equal((await admin.post('/api/admin/world/broadcasts', { title: 'Cat', provider: 'youtube_video', ref: 'abcdefghijk', category: 'gossip' })).status, 400);
  const ok = await admin.post('/api/admin/world/broadcasts', { title: 'Streamy plays', provider: 'youtube_video', ref: 'abcdefghijk', streamer: '@streamy', category: 'games', starts_at: ago(5) });
  assert.equal(ok.status, 201, ok.text); assert.equal(ok.json.streamer, 'Streamy', 'stored with the account\'s own spelling'); assert.equal(ok.json.category, 'games');
  const one = (await anon.get(`/api/streams/${ok.json.id}`)).json.stream;
  assert.equal(one.streamer.username, 'Streamy'); assert.equal(one.category, 'games'); assert.equal(one.status, 'live');
  assert.equal(one.thumbnail, 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg');
  assert.ok(!('password_hash' in one.streamer) && !('email' in one.streamer));
  assert.equal((await anon.get('/api/streams/999999')).status, 404);
});

test('the list sorts streams into live, upcoming and completed; viewer counts are real and expire', async () => {
  const live = await stream({ title: 'Live one', starts_at: ago(30) });
  const soon = await stream({ title: 'Later', starts_at: new Date(Date.now() + 3600000).toISOString(), featured: 1 });
  const done = await stream({ title: 'Yesterday', starts_at: ago(1500), ends_at: ago(1400) });
  let d = (await anon.get('/api/streams')).json;
  const find = (list, id) => list.find((b) => b.id === id);
  assert.ok(find(d.live, live) && find(d.upcoming, soon) && find(d.completed, done));
  assert.ok(find(d.featured, soon), 'featured and not finished');
  assert.equal(find(d.live, live).viewers, 0, 'nobody is watching yet: zero, never a made-up number');
  assert.ok(!d.popular.some((b) => b.id === live), 'popular only lists streams that really had viewers');

  // two anonymous viewers and one account with two tabs open = 3 viewers
  const v1 = 'a'.repeat(20), v2 = 'b'.repeat(20);
  const user = await player('Watcher');
  await anon.get(`/api/streams/${live}?viewer=${v1}&hb=1`, { noCookie: true });
  await anon.get(`/api/streams/${live}?viewer=${v2}&hb=1`, { noCookie: true });
  await user.get(`/api/streams/${live}?viewer=${'c'.repeat(20)}&hb=1`);
  await user.get(`/api/streams/${live}?viewer=${'d'.repeat(20)}&hb=1`);
  assert.equal((await anon.get(`/api/streams/${live}`)).json.stream.viewers, 3);
  assert.equal((await anon.get(`/api/streams/${live}?viewer=bad!&hb=1`)).json.stream.viewers, 3, 'a malformed viewer id is ignored');
  // a stream that is not live counts nobody
  await anon.get(`/api/streams/${soon}?viewer=${v1}&hb=1`);
  assert.equal((await anon.get(`/api/streams/${soon}`)).json.stream.viewers, 0);
  // leaving drops the count at once
  assert.equal((await anon.post(`/api/streams/${live}/leave`, { viewer: v2 })).status, 200);
  d = (await anon.get('/api/streams')).json;
  assert.equal(find(d.live, live).viewers, 2);
  assert.equal(find(d.popular, live).peakViewers, 3, 'the peak is remembered for the popular list');
});

test('chat: signed-in players only, trimmed, rate limited, closed after the stream; admins can hide messages', async () => {
  const id = await stream({ title: 'Chatty', starts_at: ago(10) });
  const ended = await stream({ title: 'Over', starts_at: ago(300), ends_at: ago(200) });
  const a = await player('Chatter'), b = await player('Reader');
  assert.equal((await anon.post(`/api/streams/${id}/chat`, { text: 'hi' })).status, 401);
  assert.equal((await a.post(`/api/streams/${id}/chat`, { text: '   ' })).status, 400);
  const long = await a.post(`/api/streams/${id}/chat`, { text: '<b>x</b>' + 'y'.repeat(500) });
  assert.equal(long.status, 200); assert.equal(long.json.text.length, 300); assert.ok(!long.json.text.includes('<'));
  const m = await a.post(`/api/streams/${id}/chat`, { text: 'Nice move!' }); assert.equal(m.status, 200);
  const seen = (await b.get(`/api/streams/${id}?c=0`)).json;
  assert.deepEqual(seen.chat.map((x) => x.text).slice(-1), ['Nice move!']); assert.equal(seen.chat.at(-1).username, 'Chatter');
  assert.equal((await b.get(`/api/streams/${id}?c=${m.json.id}`)).json.chat.length, 0, 'only newer messages');
  assert.equal((await a.post(`/api/streams/${ended}/chat`, { text: 'late' })).status, 409);
  let limited = 0; for (let i = 0; i < 9; i++) if ((await b.post(`/api/streams/${id}/chat`, { text: 'spam ' + i })).status === 429) limited++;
  assert.ok(limited >= 1, 'flooding is refused');
  // moderation: players cannot reach it; the administrator hides a message and it disappears for everybody
  assert.equal((await a.get(`/api/admin/streams/${id}/chat`)).status, 403, 'a signed-in player is not the administrator');
  const list = (await admin.get(`/api/admin/streams/${id}/chat`)).json.items;
  const target = list.find((x) => x.text === 'Nice move!');
  assert.equal((await admin.post(`/api/admin/streams/${id}/chat/${target.id}/hide`, {})).status, 200);
  assert.ok(!(await b.get(`/api/streams/${id}?c=0`)).json.chat.some((x) => x.text === 'Nice move!'));
});

test('the board shows the streamer\'s real games: moves come through the server, finished games stay for replay', async () => {
  const s = await player('BoardStar'), o = await player('Opponent'), other = await player('Stranger'), other2 = await player('Stranger2');
  const id = await stream({ title: 'BoardStar live', streamer: 'BoardStar', starts_at: ago(1) });
  let g = (await anon.get(`/api/streams/${id}/games`)).json;
  assert.deepEqual(g.games, [], 'no game yet: the board says so instead of showing a fake one');
  // a game of two other players never appears
  await other.post('/api/games/queue', { base: 300, inc: 0 }); await other2.post('/api/games/queue', { base: 300, inc: 0 });
  await other.del('/api/games/queue'); await other2.del('/api/games/queue');
  // the streamer starts a real game
  assert.equal((await s.post('/api/games/queue', { base: 300, inc: 0 })).json.status, 'waiting');
  const r = await o.post('/api/games/queue', { base: 300, inc: 0 }); assert.equal(r.json.status, 'matched');
  const gameId = r.json.gameId;
  g = (await anon.get(`/api/streams/${id}/games`)).json;
  assert.equal(g.games.length, 1); const live = g.games[0];
  assert.equal(live.source, 'mateo'); assert.equal(live.id, gameId); assert.equal(live.live, true); assert.deepEqual(live.sans, []);
  assert.ok([live.white.username, live.black.username].includes('BoardStar')); assert.ok(live.white.rating > 0);
  const view = (await s.get('/api/games/' + gameId)).json; const white = view.you === 'w' ? s : o, black = view.you === 'w' ? o : s;
  assert.equal((await black.post(`/api/games/${gameId}/move`, { move: 'e7e5' })).status, 409, 'the server keeps the order of moves');
  assert.equal((await white.post(`/api/games/${gameId}/move`, { move: 'f2f3' })).status, 200);
  assert.equal((await black.post(`/api/games/${gameId}/move`, { move: 'e7e5' })).status, 200);
  assert.equal((await white.post(`/api/games/${gameId}/move`, { move: 'g2g4' })).status, 200);
  const after3 = (await anon.get(`/api/streams/${id}/games`)).json.games[0];
  assert.deepEqual(after3.sans, ['f3', 'e5', 'g4']); assert.ok(after3.version > live.version);
  assert.ok(isNewer(live, after3) && !isNewer(after3, live), 'a late answer with an older version is ignored by the page');
  assert.equal((await black.post(`/api/games/${gameId}/move`, { move: 'd8h4' })).status, 200);
  const fin = (await anon.get(`/api/streams/${id}/games`)).json.games[0];
  assert.equal(fin.live, false); assert.equal(fin.result, '0-1'); assert.deepEqual(fin.sans, ['f3', 'e5', 'g4', 'Qh4#'], 'the finished game is kept for replay');
});

test('a stream linked to a tournament that is not being played shows no boards, and says why', async () => {
  const id = await stream({ title: 'Tournament stream', starts_at: ago(5), event_id: 987654 });
  const g = (await anon.get(`/api/streams/${id}/games`)).json;
  assert.deepEqual(g.games, []); assert.equal(g.round, null, 'an unknown tournament gives no round at all');
});

test('the page keeps only newer data for broadcast games (feed games grow by moves)', () => {
  const base = { source: 'official', plies: 10, result: '*', sans: Array(10).fill('e4'), clocks: { w: 60, b: 60 } };
  assert.ok(isNewer(base, { ...base, plies: 11, sans: [...base.sans, 'e5'] }));
  assert.ok(!isNewer(base, { ...base, plies: 9, sans: base.sans.slice(0, 9) }), 'fewer moves: an old answer');
  assert.ok(isNewer(base, { ...base, result: '1-0' }));
  assert.ok(!isNewer(base, { ...base }));
});
