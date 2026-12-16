// One account on several devices at once (phone app, desktop app, browser): every device is a separate session of the
// same user against the same server and database. These tests sign the same player in twice and check that the
// devices see the same data and cannot step on each other.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as createH2Server } from 'node:http2';
import { createECDH, createDecipheriv, createPublicKey, generateKeyPairSync, hkdfSync, randomBytes, verify } from 'node:crypto';
import { startServer, newDataDir, removeDir, client, freePort } from './lib/server.mjs';

// Stand-ins for the three push services: they record what Mateo sends them.
const sent = { webpush: [], fcm: [], apns: [] };
let mock, h2, dir, srv;
const vapid = createECDH('prime256v1'); vapid.generateKeys();
const apnsKey = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const fcmKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
before(async () => {
  const port = await freePort(), h2port = await freePort();
  mock = createServer((req, res) => {
    const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
      const body = Buffer.concat(chunks);
      if (req.url === '/token') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ access_token: 'fcm-test-token', expires_in: 3600 })); }
      if (req.url.startsWith('/v1/projects/')) { sent.fcm.push({ auth: req.headers.authorization, body: JSON.parse(body) }); res.setHeader('content-type', 'application/json'); return res.end(JSON.parse(body).message.token.startsWith('gone') ? (res.statusCode = 404, '{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}') : '{"name":"ok"}'); }
      if (req.url.startsWith('/wp/')) { sent.webpush.push({ url: req.url, headers: req.headers, body }); res.statusCode = req.url.includes('gone') ? 410 : 201; return res.end(); }
      res.statusCode = 404; res.end();
    });
  }).listen(port, '127.0.0.1');
  h2 = createH2Server();
  h2.on('stream', (stream, headers) => { const chunks = []; stream.on('data', (c) => chunks.push(c)); stream.on('end', () => { sent.apns.push({ headers, body: JSON.parse(Buffer.concat(chunks)) }); stream.respond({ ':status': 200 }); stream.end(); }); });
  await new Promise((r) => h2.listen(h2port, '127.0.0.1', r));
  dir = newDataDir();
  srv = await startServer(dir, {
    VAPID_PUBLIC_KEY: vapid.getPublicKey().toString('base64url'), VAPID_PRIVATE_KEY: vapid.getPrivateKey().toString('base64url'),
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'mateo-test', client_email: 'push@mateo-test.iam.gserviceaccount.com', private_key: fcmKey.privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: `http://127.0.0.1:${port}/token` }),
    ROOKERY_FCM_URL: `http://127.0.0.1:${port}`,
    APNS_KEY: apnsKey.privateKey.export({ type: 'pkcs8', format: 'pem' }), APNS_KEY_ID: 'KEY123', APNS_TEAM_ID: 'TEAM123', ROOKERY_APNS_URL: `http://127.0.0.1:${h2port}`,
    ROOKERY_PUSH_TEST_HOSTS: `127.0.0.1:${port}`,
  });
  srv.mockBase = `http://127.0.0.1:${port}`;
});
after(async () => { await srv?.stop(); removeDir(dir); mock?.close(); h2?.close(); });

// what a browser does with a Web Push message: RFC 8291 decryption with its own key pair
function decryptWebPush(body, ua, auth) {
  const salt = body.subarray(0, 16), idlen = body[20], asPublic = body.subarray(21, 21 + idlen), data = body.subarray(21 + idlen);
  const secret = ua.computeSecret(asPublic);
  const ikm = Buffer.from(hkdfSync('sha256', secret, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic]), 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(data.subarray(data.length - 16));
  const plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
  return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString());
}
const jwtParts = (t) => { const [h, c, s] = t.split('.'); return { header: JSON.parse(Buffer.from(h, 'base64url')), claims: JSON.parse(Buffer.from(c, 'base64url')), data: `${h}.${c}`, sig: Buffer.from(s, 'base64url') }; };
const settle = () => new Promise((r) => setTimeout(r, 150));

const PW = 'Rook-7788-x';
const signed = (c, r) => { c.cookie = r.setCookie.split(';')[0]; c.csrf = r.json.csrf; c.me = r.json.user; return c; };
async function register(name, ua = 'Mozilla/5.0 (Windows NT 10.0) Chrome/140') {
  const c = client(srv.base);
  const r = await c.post('/api/register', { username: name, password: PW }, { headers: { 'user-agent': ua } });
  assert.equal(r.status, 201, r.text);
  return signed(c, r);
}
// a second device of an existing account
async function device(name, ua) {
  const c = client(srv.base);
  const r = await c.post('/api/login', { username: name, password: PW }, { headers: { 'user-agent': ua } });
  assert.equal(r.status, 200, r.text);
  return signed(c, r);
}
async function matched(a, b) {
  assert.equal((await a.post('/api/games/queue', { base: 300, inc: 0, rated: false })).json.status, 'waiting');
  const r = await b.post('/api/games/queue', { base: 300, inc: 0, rated: false }); assert.equal(r.json.status, 'matched', r.text);
  const g = (await a.get('/api/games/' + r.json.gameId)).json;
  return { id: g.id, aColor: g.you };
}

test('one game open on two devices of the same player: a move from a device that is behind is refused, a retried move is not played twice', async () => {
  const phone = await register('Nodira', 'Mozilla/5.0 (Linux; Android 15) Mateo/1.0');
  const rival = await register('Oybek');
  const { id, aColor } = await matched(phone, rival);
  const white = aColor === 'w' ? phone : rival, black = aColor === 'w' ? rival : phone;
  const laptop = await device('Nodira', 'Mozilla/5.0 (Macintosh) Electron/45');
  // Nodira's turn first: let the game reach a position where it is Nodira's move
  if (aColor === 'b') assert.equal((await white.post(`/api/games/${id}/move`, { move: 'e2e4', ply: 0 })).status, 200);
  const ply = aColor === 'w' ? 0 : 1;
  const myMove = aColor === 'w' ? 'd2d4' : 'e7e5';
  const other = aColor === 'w' ? 'c2c4' : 'c7c5';

  // both devices see the same game
  const onLaptop = (await laptop.get('/api/games/' + id)).json;
  assert.equal(onLaptop.you, aColor); assert.equal(onLaptop.moves.length, ply);

  // the phone moves; the laptop, still showing the old position, tries a different move for the same ply
  const first = await phone.post(`/api/games/${id}/move`, { move: myMove, ply });
  assert.equal(first.status, 200, first.text); assert.equal(first.json.moves.length, ply + 1);
  const clash = await laptop.post(`/api/games/${id}/move`, { move: other, ply });
  assert.equal(clash.status, 409); assert.match(clash.json.error, /moved on/);

  // the phone's connection dropped and the app sends the same move again: answered with the game, not played twice
  const retry = await phone.post(`/api/games/${id}/move`, { move: myMove, ply });
  assert.equal(retry.status, 200, retry.text); assert.equal(retry.json.moves.length, ply + 1);

  // the opponent replies; now an old move for an old ply can no longer sneak in, even if it is legal again
  const opp = aColor === 'w' ? black : white;
  assert.equal((await opp.post(`/api/games/${id}/move`, { move: aColor === 'w' ? 'g8f6' : 'g1f3', ply: ply + 1 })).status, 200);
  assert.equal((await laptop.post(`/api/games/${id}/move`, { move: other, ply })).status, 409, 'stale ply refused');
  // the laptop, after reloading, continues the game normally
  const fresh = (await laptop.get('/api/games/' + id)).json;
  const cont = await laptop.post(`/api/games/${id}/move`, { move: other, ply: fresh.moves.length });
  assert.equal(cont.status, 200, cont.text);
  // a page without the ply (older cached client) still plays through the turn check
  assert.equal((await opp.post(`/api/games/${id}/move`, { move: aColor === 'w' ? 'e7e6' : 'b1c3' })).status, 200);
  const final = (await phone.get('/api/games/' + id)).json;
  assert.equal(final.moves.length, ply + 4);
});

test('progress and settings saved on two devices at the same moment are merged on the server, nothing is lost', async () => {
  const phone = await register('Malika', 'Mozilla/5.0 (Linux; Android 15) MateoApp/1.0 (android)');
  const desk = await device('Malika', 'Mozilla/5.0 (Windows NT 10.0) Electron/45 MateoApp/1.0 (desktop)');
  // both devices upload different work at once
  const [a, b] = await Promise.all([
    phone.put('/api/me/progress', { data: { lessons: { done: { 'b-board': true }, scores: { 'b-board': 2 }, attempts: {} }, games: [{ id: 1, result: 'win' }], prefs: { values: { boardTheme: 'walnut', sound: true }, at: { boardTheme: 1000, sound: 1000 } } } }),
    desk.put('/api/me/progress', { data: { lessons: { done: { 'b-moves': true }, scores: { 'b-board': 3 }, attempts: {} }, games: [{ id: 2, result: 'loss' }], prefs: { values: { boardTheme: 'stone', sound: false }, at: { boardTheme: 500, sound: 2000 } } } }),
  ]);
  assert.equal(a.status, 200, a.text); assert.equal(b.status, 200, b.text);
  const { data, version } = (await phone.get('/api/me/progress')).json;
  assert.equal(version, 2);
  assert.deepEqual(data.lessons.done, { 'b-board': true, 'b-moves': true }, 'lessons from both devices');
  assert.equal(data.lessons.scores['b-board'], 3, 'the better score');
  assert.deepEqual(data.games.map((g) => g.id), [1, 2], 'computer games from both devices');
  assert.equal(data.prefs.values.boardTheme, 'walnut', 'board: the later change (phone)');
  assert.equal(data.prefs.values.sound, false, 'sound: the later change (computer)');
  // the answer to an upload is the merged copy, so a device immediately gets what the other one did
  const again = await desk.put('/api/me/progress', { data: { lessons: { done: {}, scores: {}, attempts: {} } } });
  assert.equal(again.json.data.lessons.done['b-board'], true);
  assert.equal(again.json.version, 3);
  // an older page that uploads only lessons does not wipe the games or the settings
  assert.deepEqual(again.json.data.games.map((g) => g.id), [1, 2]);
  assert.equal(again.json.data.prefs.values.boardTheme, 'walnut');
});

test('a player sees every device signed in to the account and can sign one or all others out', async () => {
  const web = await register('Sardor', 'Mozilla/5.0 (Windows NT 10.0; Win64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36');
  const iphone = await device('Sardor', 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 MateoApp/1.0 (ios)');
  const mac = await device('Sardor', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) Electron/45 MateoApp/1.0 (desktop)');
  const list = (await web.get('/api/me/sessions')).json.sessions;
  assert.equal(list.length, 3);
  assert.deepEqual(list.map((s) => s.client).sort(), ['desktop', 'ios', 'web']);
  assert.equal(list.find((s) => s.client === 'web').device, 'Chrome · Windows');
  assert.equal(list.find((s) => s.client === 'ios').device, 'Mateo app · iPhone');
  assert.equal(list.filter((s) => s.current).length, 1);
  assert.ok(list.every((s) => /^[0-9a-f]{16}$/.test(s.id)), 'only a short public id, never the token');
  // someone else cannot see or remove Sardor's sessions
  const other = await register('Zuhra');
  assert.ok(!(await other.get('/api/me/sessions')).json.sessions.some((s) => list.some((x) => x.id === s.id)));
  const iphoneId = list.find((s) => s.client === 'ios').id;
  assert.equal((await other.del('/api/me/sessions/' + iphoneId)).status, 404);
  assert.equal((await web.del('/api/me/sessions/' + list.find((s) => s.current).id)).status, 400, 'this device signs out with Sign out');
  // sign the iPhone out: it is signed out at once, the others stay
  assert.equal((await web.del('/api/me/sessions/' + iphoneId)).status, 200);
  assert.equal((await iphone.get('/api/me')).json.authenticated, false);
  assert.equal((await mac.get('/api/me')).json.authenticated, true);
  // sign out everywhere else
  const r = await web.post('/api/me/sessions/sign-out-others', {});
  assert.equal(r.json.signedOut, 1);
  assert.equal((await mac.get('/api/me')).json.authenticated, false);
  assert.equal((await web.get('/api/me')).json.authenticated, true);
  assert.equal((await iphone.post('/api/me/sessions/sign-out-others', {})).status, 401);
});

test('push notifications: one service per platform, only the player\'s own devices, only what they switched on, gone after sign-out', async () => {
  const cfg = (await client(srv.base).get('/api/push/config')).json;
  assert.deepEqual(cfg, { webpush: vapid.getPublicKey().toString('base64url'), fcm: true, apns: true });

  const bek = await register('Bekzod', 'Mozilla/5.0 (Windows NT 10.0) Chrome/140');
  assert.equal((await bek.put('/api/me', { lang: 'uz' })).status, 200); // the page tells the account its language
  const bekPhone = await device('Bekzod', 'Mozilla/5.0 (Linux; Android 15) MateoApp/1.0 (android)');
  const bekIphone = await device('Bekzod', 'Mozilla/5.0 (iPhone) MateoApp/1.0 (ios)');
  const ua = createECDH('prime256v1'); ua.generateKeys(); const auth = randomBytes(16);
  const webDev = { kind: 'webpush', platform: 'web', token: `${srv.mockBase}/wp/bekzod`, keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
  // a push address that is not a push service is refused (the server never calls arbitrary addresses)
  assert.equal((await bek.post('/api/me/devices', { ...webDev, token: 'https://evil.example/collect' })).status, 400);
  assert.equal((await bek.post('/api/me/devices', { ...webDev, token: 'http://169.254.169.254/latest' })).status, 400);
  assert.equal((await bek.post('/api/me/devices', webDev)).status, 200);
  assert.equal((await bekPhone.post('/api/me/devices', { kind: 'fcm', platform: 'android', token: 'fcm-token-bekzod-phone-0123456789' })).status, 200);
  assert.equal((await bekIphone.post('/api/me/devices', { kind: 'apns', platform: 'ios', token: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2' })).status, 200);
  assert.equal((await client(srv.base).post('/api/me/devices', webDev, { noCookie: true })).status, 401);

  // a friend request reaches all three devices, each through its own service, in Bekzod's language
  const laylo = await register('Laylo');
  sent.webpush.length = sent.fcm.length = sent.apns.length = 0;
  const fr = await laylo.post('/api/friends/request', { username: 'Bekzod' }); assert.ok(fr.status < 300, fr.text);
  await settle();
  assert.equal(sent.webpush.length, 1); assert.equal(sent.fcm.length, 1); assert.equal(sent.apns.length, 1);
  const wp = sent.webpush[0];
  const msg = decryptWebPush(wp.body, ua, auth);
  assert.equal(msg.kind, 'friend-request'); assert.match(msg.body, /Laylo/); assert.equal(msg.url, '/uz/friends');
  // VAPID: signed with the server's key, for the push service's origin
  const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(wp.headers.authorization);
  const j = jwtParts(t);
  assert.equal(j.claims.aud, srv.mockBase); assert.equal(k, cfg.webpush);
  const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: vapid.getPublicKey().subarray(1, 33).toString('base64url'), y: vapid.getPublicKey().subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(j.data), { key: pub, dsaEncoding: 'ieee-p1363' }, j.sig), 'VAPID signature verifies');
  assert.equal(wp.headers['content-encoding'], 'aes128gcm');
  assert.equal(sent.fcm[0].auth, 'Bearer fcm-test-token');
  assert.equal(sent.fcm[0].body.message.token, 'fcm-token-bekzod-phone-0123456789');
  assert.match(sent.fcm[0].body.message.notification.body, /Laylo/);
  assert.equal(sent.apns[0].headers['apns-topic'], 'uz.mateo.app');
  const apnsJwt = jwtParts(sent.apns[0].headers.authorization.replace(/^bearer /, ''));
  assert.equal(apnsJwt.header.kid, 'KEY123'); assert.equal(apnsJwt.claims.iss, 'TEAM123');
  assert.ok(verify('sha256', Buffer.from(apnsJwt.data), { key: apnsKey.publicKey, dsaEncoding: 'ieee-p1363' }, apnsJwt.sig));
  assert.match(sent.apns[0].body.aps.alert.body, /Laylo/);

  // Bekzod switches friend notifications off: nothing is pushed (the in-app notification still arrives)
  const prefs = await bek.put('/api/me/notify-prefs', { friend: false, admin: true });
  assert.deepEqual(prefs.json.prefs, { friend: false, invite: true, challenge: true, stream: false, account: true, rank: true });
  sent.webpush.length = sent.fcm.length = sent.apns.length = 0;
  const nilufar = await register('Nilufar');
  assert.ok((await nilufar.post('/api/friends/request', { username: 'Bekzod' })).status < 300);
  await settle();
  assert.equal(sent.webpush.length + sent.fcm.length + sent.apns.length, 0);
  assert.ok((await bek.get('/api/notifications')).json.items.some((n) => n.kind === 'friend-request'), 'still in the app');
  await bek.put('/api/me/notify-prefs', { friend: true });

  // a sign-in on a new device warns the others
  sent.webpush.length = sent.fcm.length = sent.apns.length = 0;
  await device('Bekzod', 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140');
  await settle();
  assert.equal(sent.fcm.length, 1); assert.match(sent.fcm[0].body.message.notification.body, /Firefox · Linux/);

  // signing the phone out removes its device: it gets nothing any more
  assert.equal((await bekPhone.post('/api/logout', {})).status, 200);
  sent.webpush.length = sent.fcm.length = sent.apns.length = 0;
  const res = await bek.post('/api/me/devices/test', {});
  assert.equal(res.json.devices, 2); assert.equal(res.json.sent, 2);
  await settle();
  assert.equal(sent.fcm.length, 0); assert.equal(sent.webpush.length, 1); assert.equal(sent.apns.length, 1);
  // a push service that says the subscription is gone: the device is removed
  await bek.post('/api/me/devices/remove', { token: webDev.token });
  assert.equal((await bek.post('/api/me/devices', { ...webDev, token: `${srv.mockBase}/wp/gone` })).status, 200);
  await bek.post('/api/me/devices/test', {});
  assert.ok(!(await bek.get('/api/me/devices')).json.devices.some((d) => d.kind === 'webpush'));
});
