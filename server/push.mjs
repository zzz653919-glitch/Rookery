// Push notifications for every Mateo app, from one place:
//   Web Push (VAPID, RFC 8030/8291/8292)  browsers and the installed web app (Chrome, Edge, Firefox, Safari)
//   Firebase Cloud Messaging (HTTP v1)     the Android app
//   Apple Push Notification service        the iPhone / iPad app
// Each provider is used only when its keys are configured on the server (environment variables, never sent to any
// app): VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY, FIREBASE_SERVICE_ACCOUNT, APNS_KEY + APNS_KEY_ID + APNS_TEAM_ID.
// Built on node:crypto and node:http2 only.
//
// A push is sent only to devices the player registered themself (Settings → Notifications), only for the kinds they
// left on, and a device disappears with the session that registered it (sign-out, "sign out other devices").
import { createECDH, createPrivateKey, createPublicKey, createCipheriv, hkdfSync, randomBytes, sign as cryptoSign } from 'node:crypto';
import { connect as http2Connect } from 'node:http2';
import { getDb, now } from './db.mjs';
import { HttpError, bad } from './http.mjs';

const env = process.env;
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');
const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms).unref?.())]);

// ---------------------------------------------------------------- what a player can switch on and off
export const PREF_KINDS = ['friend', 'invite', 'challenge', 'stream', 'account', 'rank'];
const PREF_DEFAULTS = { friend: true, invite: true, challenge: true, stream: false, account: true, rank: true };
const KIND_PREF = { 'friend-request': 'friend', 'friend-accepted': 'friend', invite: 'invite', 'invite-accepted': 'invite', challenge: 'challenge', stream: 'stream', 'new-sign-in': 'account', test: null,
  'rank-1': 'rank', 'rank-top3': 'rank', 'rank-top10': 'rank', 'rank-top': 'rank', 'rank-regained': 'rank', 'rank-lost': 'rank' };
export function prefsOf(user) {
  let p = {};
  try { p = JSON.parse(user?.notify_prefs || '{}') || {}; } catch { /* damaged value: defaults */ }
  return Object.fromEntries(PREF_KINDS.map((k) => [k, typeof p[k] === 'boolean' ? p[k] : PREF_DEFAULTS[k]]));
}
export function cleanPrefs(body) {
  const out = {};
  for (const k of PREF_KINDS) if (typeof body?.[k] === 'boolean') out[k] = body[k];
  return out;
}

// ---------------------------------------------------------------- the words (in the player's language)
const TEXT = {
  'friend-request': { en: ['Friend request', '{name} wants to be your friend'], uz: ["Do'stlik so'rovi", "{name} siz bilan do'st bo'lmoqchi"], ru: ['Заявка в друзья', '{name} хочет добавить вас в друзья'] },
  'friend-accepted': { en: ['New friend', '{name} accepted your friend request'], uz: ["Yangi do'st", "{name} do'stlik so'rovingizni qabul qildi"], ru: ['Новый друг', '{name} принял(а) вашу заявку в друзья'] },
  invite: { en: ['Game invitation', '{name} invites you to play'], uz: ["O'yinga taklif", "{name} sizni o'ynashga taklif qilmoqda"], ru: ['Приглашение в игру', '{name} приглашает вас сыграть'] },
  'invite-accepted': { en: ['Invitation accepted', '{name} accepted — the game is starting'], uz: ['Taklif qabul qilindi', "{name} qabul qildi — o'yin boshlanmoqda"], ru: ['Приглашение принято', '{name} принял(а) — партия начинается'] },
  challenge: { en: ['Challenge', '{name} challenged you to a game'], uz: ["Chaqiruv", "{name} sizni o'yinga chaqirdi"], ru: ['Вызов', '{name} вызывает вас на партию'] },
  stream: { en: ['Live now', '{name}'], uz: ['Hozir jonli efirda', '{name}'], ru: ['Сейчас в эфире', '{name}'] },
  'new-sign-in': { en: ['New sign-in', 'Your account was signed in on {name}. Not you? Change your password.'], uz: ['Yangi kirish', "Akkauntingizga {name} orqali kirildi. Bu siz emasmisiz? Parolni o'zgartiring."], ru: ['Новый вход', 'В ваш аккаунт вошли с устройства {name}. Это не вы? Смените пароль.'] },
  'rank-1': { en: ['No. 1 on Mateo', 'You are the No. 1 player. The Top 1 frame is yours.'], uz: ["Mateo'da 1-o'rin", "Siz eng kuchli o'yinchisiz. TOP 1 ramkasi sizniki."], ru: ['№ 1 на Mateo', 'Вы — игрок № 1. Рамка TOP 1 ваша.'] },
  'rank-top3': { en: ['Top 3', 'You reached place #{name}. The Top 3 frame is yours.'], uz: ['TOP 3', "Siz #{name}-o'ringa chiqdingiz. TOP 3 ramkasi sizniki."], ru: ['Топ-3', 'Вы поднялись на {name}-е место. Рамка TOP 3 ваша.'] },
  'rank-top10': { en: ['Top 10', 'You entered the Top 10 at place #{name}. The Top 10 frame is yours.'], uz: ['TOP 10', "Siz #{name}-o'rin bilan TOP 10 ga kirdingiz. TOP 10 ramkasi sizniki."], ru: ['Топ-10', 'Вы вошли в топ-10 на {name}-м месте. Рамка TOP 10 ваша.'] },
  'rank-top': { en: ['Leaderboard', 'You reached place #{name} and earned a leaderboard frame.'], uz: ['Reyting jadvali', "Siz #{name}-o'ringa chiqdingiz va reyting ramkasini oldingiz."], ru: ['Рейтинг', 'Вы поднялись на {name}-е место и получили рамку за место.'] },
  'rank-regained': { en: ['Back on top', 'You are back at place #{name}. Your leaderboard frame is active again.'], uz: ["Yana yuqorida", "Siz yana #{name}-o'rindasiz. Reyting ramkangiz qayta faol."], ru: ['Снова наверху', 'Вы снова на {name}-м месте. Рамка за место снова активна.'] },
  'rank-lost': { en: ['Leaderboard', 'You dropped to place #{name}. Your leaderboard frame is no longer active.'], uz: ['Reyting jadvali', "Siz #{name}-o'ringa tushdingiz. Reyting ramkangiz endi faol emas."], ru: ['Рейтинг', 'Вы опустились на {name}-е место. Рамка за место больше не активна.'] },
  test: { en: ['Mateo', 'Notifications work on this device'], uz: ['Mateo', 'Bildirishnomalar shu qurilmada ishlayapti'], ru: ['Mateo', 'Уведомления на этом устройстве работают'] },
};
export function messageFor(kind, lang, name = '') {
  const t = TEXT[kind]?.[['uz', 'ru', 'en'].includes(lang) ? lang : 'uz'] || TEXT.test.en;
  return { title: t[0], body: t[1].replace('{name}', String(name).slice(0, 80)) };
}

// ---------------------------------------------------------------- providers
export const providers = () => ({
  webpush: !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY),
  fcm: !!env.FIREBASE_SERVICE_ACCOUNT,
  apns: !!(env.APNS_KEY && env.APNS_KEY_ID && env.APNS_TEAM_ID),
});

// Web Push endpoints must belong to a real push service (no requests from our server to arbitrary addresses).
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /^web\.push\.apple\.com$/, /(^|\.)push\.apple\.com$/];
const testHosts = () => (env.ROOKERY_PUSH_TEST_HOSTS || '').split(',').map((h) => h.trim()).filter(Boolean); // tests only
export function endpointOk(url) {
  let u; try { u = new URL(url); } catch { return false; }
  if (testHosts().includes(u.host)) return true;
  return u.protocol === 'https:' && !u.username && !u.password && PUSH_HOSTS.some((re) => re.test(u.hostname));
}

// ---- Web Push: VAPID signature (RFC 8292) and aes128gcm payload encryption (RFC 8291)
function vapidKey() {
  const pub = unb64u(env.VAPID_PUBLIC_KEY);
  return createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: env.VAPID_PRIVATE_KEY, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: 'jwk' });
}
function jwt(header, claims, key, alg) {
  const data = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(claims))}`;
  const sig = alg === 'ES256' ? cryptoSign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' }) : cryptoSign('sha256', Buffer.from(data), key);
  return `${data}.${b64u(sig)}`;
}
export function encryptWebPush(payload, p256dh, auth) {
  const uaPublic = unb64u(p256dh), authSecret = unb64u(auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('bad subscription keys');
  const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const secret = ecdh.computeSecret(uaPublic);
  const ikm = Buffer.from(hkdfSync('sha256', secret, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32));
  const salt = randomBytes(16);
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head, 0); head.writeUInt32BE(4096, 16); head.writeUInt8(65, 20);
  return Buffer.concat([head, asPublic, body]);
}
async function sendWebPush(dev, msg) {
  const keys = JSON.parse(dev.keys || '{}');
  const u = new URL(dev.token);
  const token = jwt({ typ: 'JWT', alg: 'ES256' }, { aud: u.origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || 'https://www.mateo.uz' }, vapidKey(), 'ES256');
  const res = await fetch(dev.token, {
    method: 'POST',
    headers: { authorization: `vapid t=${token}, k=${env.VAPID_PUBLIC_KEY}`, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'normal' },
    body: encryptWebPush(JSON.stringify(msg), keys.p256dh, keys.auth),
  });
  return res.status === 404 || res.status === 410 ? 'gone' : res.ok ? 'ok' : 'fail';
}

// ---- Firebase Cloud Messaging (HTTP v1, service-account OAuth token cached until it expires)
let fcmAuth = { token: null, exp: 0 };
async function fcmToken(sa) {
  if (fcmAuth.token && Date.now() < fcmAuth.exp - 60000) return fcmAuth.token;
  const iat = Math.floor(Date.now() / 1000);
  const assertion = jwt({ alg: 'RS256', typ: 'JWT' }, { iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: sa.token_uri || 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 }, createPrivateKey(sa.private_key), 'RS256');
  const r = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error('FCM sign-in failed');
  fcmAuth = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return fcmAuth.token;
}
async function sendFcm(dev, msg) {
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const base = env.ROOKERY_FCM_URL || 'https://fcm.googleapis.com'; // tests point this at a local mock
  const res = await fetch(`${base}/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
    method: 'POST', headers: { authorization: `Bearer ${await fcmToken(sa)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message: { token: dev.token, notification: { title: msg.title, body: msg.body }, data: { url: msg.url, kind: msg.kind }, android: { priority: 'high', notification: { tag: msg.tag || msg.kind } } } }),
  });
  if (res.ok) return 'ok';
  const err = await res.json().catch(() => ({}));
  const code = JSON.stringify(err);
  return res.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(code) ? 'gone' : 'fail';
}

// ---- Apple Push Notification service (token-based auth over HTTP/2)
let apnsAuth = { token: null, at: 0 };
function apnsJwt() {
  if (apnsAuth.token && Date.now() - apnsAuth.at < 50 * 60000) return apnsAuth.token;
  const key = createPrivateKey(env.APNS_KEY.replace(/\\n/g, '\n'));
  apnsAuth = { token: jwt({ alg: 'ES256', kid: env.APNS_KEY_ID }, { iss: env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) }, key, 'ES256'), at: Date.now() };
  return apnsAuth.token;
}
function sendApns(dev, msg) {
  const host = env.ROOKERY_APNS_URL || (env.APNS_SANDBOX === '1' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com');
  return new Promise((resolve) => {
    let done = false; const end = (v) => { if (!done) { done = true; try { client.close(); } catch { /* closed */ } resolve(v); } };
    const client = http2Connect(host);
    client.on('error', () => end('fail'));
    const req = client.request({
      ':method': 'POST', ':path': `/3/device/${encodeURIComponent(dev.token)}`, authorization: `bearer ${apnsJwt()}`,
      'apns-topic': env.APNS_BUNDLE_ID || 'uz.mateo.app', 'apns-push-type': 'alert', 'apns-priority': '10', 'content-type': 'application/json',
    });
    req.on('response', (h) => { const s = h[':status']; end(s === 200 ? 'ok' : s === 410 || s === 400 ? 'gone' : 'fail'); });
    req.on('error', () => end('fail'));
    req.end(JSON.stringify({ aps: { alert: { title: msg.title, body: msg.body }, sound: 'default', 'thread-id': msg.kind }, url: msg.url }));
    setTimeout(() => end('fail'), 8000).unref?.();
  });
}

// ---------------------------------------------------------------- sending
const SENDERS = { webpush: sendWebPush, fcm: sendFcm, apns: sendApns };
async function deliver(devices, msg) {
  const on = providers();
  const results = await Promise.all(devices.map(async (dev) => {
    if (!on[dev.kind]) return 'off';
    try { return await SENDERS[dev.kind](dev, msg); } catch { return 'fail'; }
  }));
  const d = getDb();
  for (const [i, r] of results.entries()) {
    const dev = devices[i];
    if (r === 'gone') await d.prepare('DELETE FROM push_devices WHERE id = ?').run(dev.id);
    else if (r === 'fail') await d.prepare('UPDATE push_devices SET failures = failures + 1 WHERE id = ?').run(dev.id);
    else if (r === 'ok' && dev.failures) await d.prepare('UPDATE push_devices SET failures = 0 WHERE id = ?').run(dev.id);
  }
  await d.prepare('DELETE FROM push_devices WHERE failures >= 20').run(); // a device that keeps failing is dropped
  return results;
}

// Send `kind` to one player's devices, if they want it. `name` fills the message ("{name} wants to be your friend"),
// `url` is the page the notification opens. `except` skips one session (the device that caused it). `details` may be
// a function returning { name, url }: it is called only when the player has a device to send to (saves a query).
// Never throws, and waits at most `budget` ms: a slow push service must not slow down the request that caused it.
export async function pushTo(userId, kind, details = {}) {
  try {
    const d = getDb();
    const devices = await d.prepare('SELECT * FROM push_devices WHERE user_id = ?').all(userId);
    const list = devices.filter((x) => x.session_hash !== details.except);
    if (!list.length) return [];
    const { name = '', url = '/', budget = 2500 } = typeof details.resolve === 'function' ? { ...details, ...(await details.resolve()) } : details;
    const user = await d.prepare('SELECT lang, notify_prefs FROM users WHERE id = ?').get(userId);
    const pref = KIND_PREF[kind];
    if (pref && !prefsOf(user)[pref]) return [];
    const lang = ['uz', 'ru', 'en'].includes(user?.lang) ? user.lang : 'uz';
    const msg = { ...messageFor(kind, lang, name), kind, url: `/${lang}${url.startsWith('/') ? url : '/' + url}`.replace(/\/$/, '') || '/' };
    return (await within(deliver(list, msg), budget)) || [];
  } catch { return []; }
}

// Everyone who switched stream announcements on (admin action, once per stream).
export async function pushToAll(kind, { name = '', url = '/', budget = 8000 } = {}) {
  const pref = KIND_PREF[kind];
  const rows = await getDb().prepare('SELECT DISTINCT d.user_id, u.notify_prefs FROM push_devices d JOIN users u ON u.id = d.user_id WHERE u.banned = 0').all();
  const ids = rows.filter((r) => !pref || prefsOf(r)[pref]).map((r) => r.user_id);
  await within(Promise.all(ids.map((id) => pushTo(id, kind, { name, url, budget }))), budget);
  return ids.length;
}

// ---------------------------------------------------------------- devices
const KINDS = ['webpush', 'fcm', 'apns'];
const PLATFORMS = ['web', 'android', 'ios', 'desktop'];
export async function registerDevice(user, sessionHash, body) {
  const kind = String(body?.kind || ''), platform = String(body?.platform || ''), token = String(body?.token || '');
  if (!KINDS.includes(kind)) throw bad('Unknown notification service.');
  if (!PLATFORMS.includes(platform)) throw bad('Unknown platform.');
  if (!token || token.length > 1024) throw bad('Missing device token.');
  let keys = null;
  if (kind === 'webpush') {
    if (!endpointOk(token)) throw bad('That push address is not accepted.');
    const p256dh = String(body?.keys?.p256dh || ''), auth = String(body?.keys?.auth || '');
    if (unb64u(p256dh).length !== 65 || unb64u(auth).length < 16) throw bad('Missing push keys.');
    keys = JSON.stringify({ p256dh, auth });
  } else if (!/^[A-Za-z0-9:_\-.]{20,400}$/.test(token)) throw bad('That device token is not valid.');
  const d = getDb(), ts = now();
  // a token is one device: if another account had it (a shared phone), it now belongs to whoever registered last
  await d.prepare('DELETE FROM push_devices WHERE token = ?').run(token);
  await d.prepare('INSERT INTO push_devices(user_id, session_hash, kind, platform, token, keys, created_at, last_seen_at) VALUES (?,?,?,?,?,?,?,?)').run(user.id, sessionHash, kind, platform, token, keys, ts, ts);
  // at most 20 devices per player: the oldest go
  await d.prepare('DELETE FROM push_devices WHERE user_id = ? AND id NOT IN (SELECT id FROM push_devices WHERE user_id = ? ORDER BY id DESC LIMIT 20)').run(user.id, user.id);
  return { ok: true };
}
export async function removeDevice(user, token) {
  const r = await getDb().prepare('DELETE FROM push_devices WHERE user_id = ? AND token = ?').run(user.id, String(token || ''));
  if (!r.changes) throw new HttpError(404, 'That device is not registered.');
  return { ok: true };
}
