// Push notifications: which services this server can use, the player's devices and notification choices.
// The keys for the services stay on the server; an app only ever receives the public Web Push (VAPID) key.
import { getDb } from '../db.mjs';
import { HttpError } from '../http.mjs';
import { rateLimit } from '../security.mjs';
import { providers, registerDevice, removeDevice, pushTo, prefsOf, cleanPrefs } from '../push.mjs';

// Links to https://www.mateo.uz/… open the Mateo app when it is installed. The phone checks these two files, which
// name the app and its signing certificate. ANDROID_CERT_SHA256 (comma-separated fingerprints, from Play Console →
// App integrity) and APPLE_TEAM_ID come from the environment; without them the files are empty and links simply
// open in the browser.
const APP_ID = process.env.MATEO_APP_ID || 'uz.mateo.app';
const LINK_PATHS = ['/uz/*', '/ru/*', '/en/*'];
export function register(router) {
  router.add('GET', '/.well-known/assetlinks.json', async () => {
    const prints = (process.env.ANDROID_CERT_SHA256 || '').split(',').map((s) => s.trim().toUpperCase()).filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
    return { raw: true, status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' },
      body: JSON.stringify(prints.length ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: APP_ID, sha256_cert_fingerprints: prints } }] : []) };
  });
  router.add('GET', '/.well-known/apple-app-site-association', async () => {
    const team = /^[A-Z0-9]{10}$/.test(process.env.APPLE_TEAM_ID || '') ? process.env.APPLE_TEAM_ID : null;
    return { raw: true, status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' },
      body: JSON.stringify({ applinks: { details: team ? [{ appIDs: [`${team}.${APP_ID}`], components: LINK_PATHS.map((p) => ({ '/': p })) }] : [] } }) };
  });

  router.add('GET', '/api/push/config', async () => {
    const p = providers();
    return { webpush: p.webpush ? process.env.VAPID_PUBLIC_KEY : null, fcm: p.fcm, apns: p.apns };
  });

  // this device wants notifications (the app or the browser asked the player for permission first)
  router.add('POST', '/api/me/devices', async (ctx) => {
    if (!rateLimit('dev:' + ctx.user.id, 30, 3600000)) throw new HttpError(429, 'Too many attempts. Try again later.');
    return registerDevice(ctx.user, ctx.userSession.hash, await ctx.json());
  }, { user: true });
  router.add('POST', '/api/me/devices/remove', async (ctx) => removeDevice(ctx.user, (await ctx.json()).token), { user: true });
  router.add('GET', '/api/me/devices', async (ctx) => {
    const rows = await getDb().prepare('SELECT platform, kind, created_at, session_hash FROM push_devices WHERE user_id = ? ORDER BY id DESC').all(ctx.user.id);
    return { devices: rows.map((r) => ({ platform: r.platform, kind: r.kind, createdAt: r.created_at, thisDevice: r.session_hash === ctx.userSession.hash })) };
  }, { user: true });
  router.add('POST', '/api/me/devices/test', async (ctx) => {
    if (!rateLimit('pushtest:' + ctx.user.id, 5, 600000)) throw new HttpError(429, 'Too many attempts. Try again later.');
    const results = await pushTo(ctx.user.id, 'test', { url: '/settings', budget: 8000 });
    return { sent: results.filter((r) => r === 'ok').length, devices: results.length };
  }, { user: true });

  router.add('GET', '/api/me/notify-prefs', async (ctx) => ({ prefs: prefsOf(ctx.user) }), { user: true });
  router.add('PUT', '/api/me/notify-prefs', async (ctx) => {
    const next = { ...prefsOf(ctx.user), ...cleanPrefs(await ctx.json()) };
    await getDb().prepare('UPDATE users SET notify_prefs = ? WHERE id = ?').run(JSON.stringify(next), ctx.user.id);
    return { prefs: next };
  }, { user: true });
}
