// Online players (server-side presence), game invitations, friend requests from the online list, notifications and
// profile pictures (large uploads, thumbnails, replace / remove, invalid files, the size limit setting).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, newDataDir, removeDir, client } from './lib/server.mjs';
import { png, jpeg, webp } from './lib/images.mjs';

let dir, srv, admin;
before(async () => {
  dir = newDataDir();
  srv = await startServer(dir, { ROOKERY_PRESENCE_TTL_MS: '1500', ROOKERY_INVITE_TTL_MS: '1500' });
  admin = client(srv.base); assert.equal((await admin.login()).status, 200);
});
after(async () => { if (process.env.DEBUG_SRV) console.log(srv.log()); await srv?.stop(); removeDir(dir); });

async function player(name) {
  const c = client(srv.base);
  const r = await c.post('/api/register', { username: name, password: 'Rook-7788-x' }); assert.equal(r.status, 201, r.text);
  c.cookie = r.setCookie.split(';')[0]; c.csrf = r.json.csrf; c.me = r.json.user; return c;
}
async function signIn(name) {
  const c = client(srv.base);
  const r = await c.post('/api/login', { username: name, password: 'Rook-7788-x' }); assert.equal(r.status, 200, r.text);
  c.cookie = r.setCookie.split(';')[0]; c.csrf = r.json.csrf; return c;
}
const beat = (c, activity = 'browsing', after = 0) => c.post('/api/presence', { activity, after });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const names = async (c) => (await c.get('/api/players/online')).json.players.map((p) => p.username);
const upload = (c, body, headers = {}) => c.call('PUT', '/api/me/avatar', { raw: body, headers: { 'content-type': 'application/octet-stream', ...headers } });

test('presence: only heartbeating players are online; several sessions; going offline; stale sessions drop out', async () => {
  const a = await player('Anor'), b = await player('Behruz');
  assert.equal((await a.get('/api/players/online')).status, 200);
  assert.deepEqual(await names(a), [], 'nobody has sent a heartbeat yet: nobody is online (no fake players)');
  assert.equal((await beat(b, 'puzzles')).status, 200);
  const list = (await a.get('/api/players/online')).json.players;
  assert.equal(list.length, 1); assert.equal(list[0].username, 'Behruz'); assert.equal(list[0].online, true);
  assert.equal(list[0].rating, 1200); assert.equal(list[0].activity, 'puzzles'); assert.equal(list[0].friend, 'none'); assert.ok('avatar' in list[0]);
  assert.ok(!(await names(b)).includes('Behruz'), 'a player does not see themself in the list');
  assert.equal((await beat(b, 'hacking')).status, 200); assert.equal((await a.get('/api/players/online')).json.players[0].activity, 'browsing', 'unknown activities are not trusted');
  // a second browser of the same player: closing one keeps them online
  const b2 = await signIn('Behruz'); await beat(b2);
  assert.equal((await b.post('/api/presence/offline', {})).status, 200);
  assert.deepEqual(await names(a), ['Behruz'], 'still online in the other browser');
  assert.equal((await b2.post('/api/logout', {})).status, 200);
  assert.deepEqual(await names(a), [], 'signing out ends that session’s presence');
  // a session that stops sending heartbeats (closed laptop, lost network) drops out by itself
  await beat(b); assert.deepEqual(await names(a), ['Behruz']);
  await sleep(1700);
  assert.deepEqual(await names(a), [], 'silent sessions go offline');
  assert.equal((await client(srv.base).get('/api/players/online')).status, 401, 'signed-in players only');
  assert.equal((await client(srv.base).post('/api/presence', {})).status, 401);
  assert.equal((await a.call('POST', '/api/presence', { body: {}, csrf: false })).status, 403, 'heartbeats need the CSRF token');
  // profile pages use the same presence
  await beat(b); assert.equal((await a.get('/api/users/Behruz')).json.user.online, true);
});

test('game invitations: send, notify, accept → a casual game; decline, cancel, expiry, duplicates, offline players', async () => {
  const a = await player('Chinor'), b = await player('Dilshod'), c = await player('Erkin');
  const before = (await a.get('/api/me')).json.ratings.blitz.rating;
  assert.equal((await a.post('/api/invites', { username: 'Dilshod', base: 300, inc: 0 })).status, 409, 'offline players cannot be invited');
  await beat(a); await beat(b); await beat(c);
  assert.equal((await a.post('/api/invites', { username: 'Chinor', base: 300, inc: 0 })).status, 400, 'not yourself');
  assert.equal((await a.post('/api/invites', { username: 'Dilshod', base: 7, inc: 0 })).status, 400, 'only offered time controls');
  assert.equal((await a.post('/api/invites', { username: 'nobody', base: 300, inc: 0 })).status, 404);
  const inv = await a.post('/api/invites', { username: 'Dilshod', base: 300, inc: 3, color: 'w' });
  assert.equal(inv.status, 201, inv.text); assert.equal(inv.json.status, 'pending'); assert.equal(inv.json.from.username, 'Chinor'); assert.equal(inv.json.to.username, 'Dilshod');
  assert.equal(inv.json.gameId, null, 'no game exists before the answer');
  assert.equal((await a.post('/api/invites', { username: 'Dilshod', base: 300, inc: 3 })).status, 409, 'no duplicate invitation');
  assert.equal((await b.post('/api/invites', { username: 'Chinor', base: 300, inc: 3 })).status, 409, 'no invitation back while one is open');
  // the invited player hears about it in the heartbeat answer (and the online list shows it)
  const hb = (await beat(b)).json;
  assert.equal(hb.invites.length, 1); assert.equal(hb.invites[0].id, inv.json.id);
  assert.ok(hb.items.some((n) => n.kind === 'invite' && n.ref === inv.json.id && n.actor.username === 'Chinor'));
  assert.equal((await b.get('/api/me/notifications')).json.invites, 1);
  assert.deepEqual((await a.get('/api/players/online')).json.players.find((p) => p.username === 'Dilshod').invite, { id: inv.json.id, direction: 'sent' });
  // only the invited player can answer, only the sender can cancel, nobody else can even see it
  assert.equal((await c.post(`/api/invites/${inv.json.id}/accept`, {})).status, 404);
  assert.equal((await a.post(`/api/invites/${inv.json.id}/accept`, {})).status, 404);
  assert.equal((await c.get(`/api/invites/${inv.json.id}`)).status, 404);
  assert.equal((await b.post(`/api/invites/${inv.json.id}/cancel`, {})).status, 404);
  const acc = await b.post(`/api/invites/${inv.json.id}/accept`, {});
  assert.equal(acc.status, 200, acc.text); assert.match(acc.json.gameId, /^[a-z0-9]{8}$/);
  const game = (await a.get('/api/games/' + acc.json.gameId)).json;
  assert.equal(game.status, 'active'); assert.equal(game.kind, 'casual'); assert.equal(game.players.w.username, 'Chinor', 'the sender chose white'); assert.equal(game.players.b.username, 'Dilshod');
  assert.equal(game.base, 300); assert.equal(game.inc, 3);
  const told = (await beat(a)).json.items.find((n) => n.kind === 'invite-accepted');
  assert.equal(told.data.gameId, acc.json.gameId, 'the sender is told where the game is');
  assert.equal((await b.post(`/api/invites/${inv.json.id}/accept`, {})).status, 409, 'an invitation is accepted once');
  assert.equal((await a.get(`/api/invites/${inv.json.id}`)).json.status, 'accepted');
  assert.equal((await b.get('/api/players/online')).json.players.find((p) => p.username === 'Chinor').activity, 'playing');
  // decline
  await beat(a); await beat(c);
  const i2 = await a.post('/api/invites', { username: 'Erkin', base: 180, inc: 2 }); assert.equal(i2.status, 201);
  assert.equal((await c.post(`/api/invites/${i2.json.id}/decline`, {})).json.status, 'declined');
  assert.ok((await beat(a)).json.items.some((n) => n.kind === 'invite-declined' && n.ref === i2.json.id));
  assert.equal((await c.post(`/api/invites/${i2.json.id}/accept`, {})).status, 409, 'a declined invitation cannot be accepted');
  // cancel
  const i3 = await a.post('/api/invites', { username: 'Erkin', base: 180, inc: 2 }); assert.equal(i3.status, 201, 'a new invitation after a decline is fine');
  assert.equal((await a.post(`/api/invites/${i3.json.id}/cancel`, {})).json.status, 'cancelled');
  assert.ok((await beat(c)).json.items.some((n) => n.kind === 'invite-cancelled'));
  assert.equal((await c.post(`/api/invites/${i3.json.id}/accept`, {})).status, 409);
  // expiry (1.5 s in this test server)
  await beat(c);
  const i4 = await a.post('/api/invites', { username: 'Erkin', base: 600, inc: 0 }); assert.equal(i4.status, 201);
  await sleep(1700); await beat(a); await beat(c);
  assert.equal((await a.get(`/api/invites/${i4.json.id}`)).json.status, 'expired');
  assert.ok((await beat(a)).json.items.some((n) => n.kind === 'invite-expired' && n.ref === i4.json.id), 'the sender learns it expired');
  assert.equal((await c.post(`/api/invites/${i4.json.id}/accept`, {})).status, 409, 'an expired invitation cannot start a game');
  assert.equal((await c.get('/api/invites')).json.incoming.length, 0);
  // invitations never touch ratings
  assert.equal((await a.get('/api/me')).json.ratings.blitz.rating, before);
  assert.equal((await a.get('/api/me')).json.ratings.blitz.games, 0);
});

test('friend requests from the online list: status, duplicates, accept, decline, cancel, notifications', async () => {
  const a = await player('Farhod'), b = await player('Gulnora'), c = await player('Hamid');
  await beat(a); await beat(b); await beat(c);
  assert.equal((await a.post('/api/friends/request', { username: 'Farhod' })).status, 400, 'not yourself');
  assert.equal((await a.get('/api/friends/status/Gulnora')).json.status, 'none');
  assert.equal((await a.post('/api/friends/request', { username: 'Gulnora' })).json.status, 'pending');
  assert.equal((await a.post('/api/friends/request', { username: 'Gulnora' })).status, 409, 'no duplicate request');
  assert.equal((await a.get('/api/friends/status/Gulnora')).json.status, 'sent');
  assert.equal((await b.get('/api/friends/status/Farhod')).json.status, 'received');
  assert.equal((await a.get('/api/players/online')).json.players.find((p) => p.username === 'Gulnora').friend, 'sent');
  const n = (await beat(b)).json; assert.equal(n.friendRequests, 1); assert.ok(n.items.some((x) => x.kind === 'friend-request' && x.actor.username === 'Farhod'));
  assert.equal((await c.post('/api/friends/accept', { username: 'Farhod' })).status, 404, 'only the addressee can accept');
  assert.equal((await b.post('/api/friends/accept', { username: 'Farhod' })).json.status, 'friends');
  assert.ok((await beat(a)).json.items.some((x) => x.kind === 'friend-accepted' && x.actor.username === 'Gulnora'));
  for (const [me, other] of [[a, 'Gulnora'], [b, 'Farhod']]) {
    const f = (await me.get('/api/friends')).json.friends; assert.equal(f.length, 1); assert.equal(f[0].username, other); assert.equal(f[0].online, true); assert.equal(f[0].rating, 1200);
  }
  assert.equal((await a.post('/api/friends/request', { username: 'Gulnora' })).status, 409, 'already friends');
  // decline and cancel
  assert.equal((await c.post('/api/friends/request', { username: 'Farhod' })).status, 200);
  assert.equal((await a.post('/api/friends/decline', { username: 'Hamid' })).json.status, 'none');
  assert.ok((await beat(c)).json.items.some((x) => x.kind === 'friend-declined'));
  assert.equal((await c.get('/api/friends/status/Farhod')).json.status, 'none');
  assert.equal((await c.post('/api/friends/request', { username: 'Farhod' })).status, 200, 'may ask again after a decline');
  assert.equal((await c.post('/api/friends/cancel', { username: 'Farhod' })).json.status, 'none');
  assert.equal((await a.get('/api/friends')).json.incoming.length, 0);
  assert.equal((await c.post('/api/friends/cancel', { username: 'Farhod' })).status, 404);
  // notifications: list and mark as read
  const all = (await a.get('/api/notifications')).json; assert.ok(all.unread >= 1);
  assert.equal((await a.post('/api/notifications/read', {})).json.unread, 0);
});

test('profile pictures: above 100 KB, JPG / PNG / WebP, thumbnail, replace, remove, invalid files, size limit setting', async () => {
  const p = await player('Iroda');
  const big = png(260, 200, { noisy: true }); assert.ok(big.length > 100 * 1024, 'the test picture is larger than 100 KB');
  const me = (await p.get('/api/me')).json; assert.equal(me.limits.avatarMaxBytes, 5 * 1024 * 1024, 'default limit: 5 MB, from the settings');
  const up = await upload(p, big); assert.equal(up.status, 200, up.text);
  assert.equal(up.json.user.avatar, 'upload'); const v1 = up.json.user.avatarVersion; assert.ok(v1 >= 1);
  assert.match(up.json.user.avatarUrl, /\?v=\d+$/); assert.match(up.json.user.avatarThumb, /s=thumb/);
  const full = await fetch(srv.base + up.json.user.avatarUrl); assert.equal(full.status, 200); assert.equal(full.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await full.arrayBuffer()).length, big.length); assert.match(full.headers.get('cache-control'), /immutable/);
  // main picture + thumbnail in one upload
  const main = jpeg(512, 512, 150 * 1024), thumb = webp(128, 128);
  const both = await upload(p, Buffer.concat([main, thumb]), { 'x-avatar-main-bytes': String(main.length) });
  assert.equal(both.status, 200, both.text); assert.ok(both.json.user.avatarVersion > v1, 'replacing changes the address everywhere');
  const t = await fetch(srv.base + both.json.user.avatarThumb); assert.equal(t.headers.get('content-type'), 'image/webp'); assert.equal(Buffer.from(await t.arrayBuffer()).length, thumb.length);
  const m = await fetch(srv.base + both.json.user.avatarUrl); assert.equal(m.headers.get('content-type'), 'image/jpeg');
  // other players see the new address (lists use the thumbnail)
  const q = await player('Jasur'); await beat(p);
  const seen = (await q.get('/api/players/online')).json.players.find((x) => x.username === 'Iroda');
  assert.equal(seen.avatarThumb, both.json.user.avatarThumb);
  // invalid files: rejected, and the current picture stays
  const bad = [
    ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"/>', 'SVG'], ['MZ\x90\x00 this is a program', 'an executable'], ['<?php echo 1; ?>', 'a script'],
    [png(64, 64).subarray(0, 60), 'a cut-off PNG'], [jpeg(64, 64).subarray(0, 40), 'a cut-off JPEG'], [Buffer.concat([webp(64, 64), Buffer.from('xx')]), 'a WebP with a wrong length'],
    [png(8, 8), 'a picture under 16 px'], [png(5000, 16), 'a picture over 4096 px'], [Buffer.concat([png(32, 32).subarray(0, -12), Buffer.from('<script>alert(1)</script>'), png(32, 32).subarray(-12)]), 'a picture with a script inside'],
    [Buffer.alloc(0), 'an empty file'],
  ];
  for (const [body, what] of bad) { const r = await upload(p, body); assert.ok([400, 422].includes(r.status), `${what}: ${r.status} ${r.text}`); }
  assert.equal((await upload(p, Buffer.concat([main, Buffer.from('not a picture')]), { 'x-avatar-main-bytes': String(main.length) })).status, 422, 'a broken thumbnail fails the whole upload');
  assert.equal((await upload(p, main, { 'x-avatar-main-bytes': '999999999' })).status, 400);
  assert.equal((await p.get('/api/me')).json.user.avatarVersion, both.json.user.avatarVersion, 'failed uploads keep the previous picture');
  assert.equal((await client(srv.base).call('PUT', '/api/me/avatar', { raw: main })).status, 401, 'only the signed-in player, for their own profile');
  assert.equal((await p.call('PUT', '/api/me/avatar', { raw: main, csrf: false })).status, 403);
  // the limit comes from the settings
  const cur = (await admin.get('/api/admin/settings')).json.settings;
  assert.equal((await admin.put('/api/admin/settings', { ...cur, uploads: { avatarMaxMB: 50 } })).status, 400, 'the limit has a sane maximum');
  assert.equal((await admin.put('/api/admin/settings', { ...cur, uploads: { avatarMaxMB: 0.5 } })).status, 200);
  assert.equal((await p.get('/api/me')).json.limits.avatarMaxBytes, 512 * 1024);
  const tooBig = await upload(p, png(500, 400, { noisy: true })); // ≈ 600 KB assert.equal(tooBig.status, 413); assert.equal(tooBig.json.details[0].maxBytes, 512 * 1024);
  assert.equal((await admin.put('/api/admin/settings', { ...cur, uploads: { avatarMaxMB: 5 } })).status, 200);
  // remove: back to a drawn avatar
  const rm = await p.del('/api/me/avatar?preset=4'); assert.equal(rm.status, 200); assert.equal(rm.json.user.avatar, 'preset:4'); assert.equal(rm.json.user.avatarUrl, null);
  assert.equal((await fetch(srv.base + '/api/users/Iroda/avatar')).status, 404);
  // the picture belongs to the account: still there after signing out and in again
  assert.equal((await upload(p, png(48, 48))).status, 200);
  await p.post('/api/logout', {});
  const again = await signIn('Iroda'); assert.equal((await again.get('/api/me')).json.user.avatar, 'upload');
});
