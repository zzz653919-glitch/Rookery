// Only the ADMIN_EMAIL account may use /admin. These tests walk through the owner's checklist with a real server,
// the Google sign-in mock and ordinary player accounts:
//   1 the authorised e-mail signs in and the admin panel works   2 a signed-in player is refused (403)
//   3 a visitor gets the sign-in page and 401 from the API      4 a player calling admin APIs by hand is refused
//   5 profile changes (e-mail, role fields) give no access      6 forged front-end claims give no access
//   7 the administrator stays signed in across page reloads
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, newDataDir, removeDir, client, ADMIN_EMAIL } from './lib/server.mjs';

const SRV_ENV = { ROOKERY_LOGIN_MAX_PER_IP: '1000', ROOKERY_LOGIN_MAX_PER_USER: '1000', ROOKERY_OAUTH_START_MAX: '1000' };
let dir, srv, admin, player, playerCookie;

async function newPlayer(name) {
  const c = client(srv.base);
  const r = await c.post('/api/register', { username: name, password: 'Rook-7788-x' });
  assert.equal(r.status, 201, r.text);
  c.cookie = r.setCookie.split(';')[0]; c.csrf = r.json.csrf;
  return c;
}
// every route that needs the administrator session, with a concrete path
async function adminRoutes() {
  const { router } = await import('../server/app.mjs');
  return router.routes.filter((r) => r.opts.auth).map((r) => ({ method: r.method, path: r.re.source.replace(/^\^|\$$/g, '').replace(/\(\[\^\/\]\+\)/g, 'x').replace(/\\\//g, '/') }));
}

before(async () => {
  dir = newDataDir();
  srv = await startServer(dir, SRV_ENV);
  admin = client(srv.base);
  assert.equal((await admin.login()).status, 200);
  player = await newPlayer('OddiyOyinchi');
  playerCookie = player.cookie;
});
after(async () => { await srv?.stop(); removeDir(dir); });

test('1 + 7: the ADMIN_EMAIL account opens the admin panel and stays signed in across reloads', async () => {
  for (let i = 0; i < 3; i++) {
    const s = (await admin.get('/api/admin/session')).json;
    assert.equal(s.authenticated, true); assert.equal(s.admin.email, ADMIN_EMAIL);
    assert.equal((await admin.get('/api/admin/dashboard')).status, 200);
  }
  const page = await fetch(srv.base + '/admin/', { headers: { cookie: admin.cookie } });
  assert.equal(page.status, 200); assert.match(await page.text(), /<html/i);
});

test('2 + 4: a signed-in player gets 403 from every admin API route, by any method', async () => {
  const routes = await adminRoutes();
  assert.ok(routes.length >= 30);
  for (const r of routes) {
    const res = await player.call(r.method, r.path, { body: r.method === 'GET' || r.method === 'DELETE' ? undefined : {} });
    assert.equal(res.status, 403, `${r.method} ${r.path} -> ${res.status}`);
    assert.equal(res.json?.error, 'Administrator access only.');
  }
  assert.equal((await player.get('/api/admin/session')).json.authenticated, false);
});

test('3: a visitor gets the sign-in page at /admin and 401 from the admin API', async () => {
  const page = await fetch(srv.base + '/admin/');
  assert.equal(page.status, 200);
  const anon = client(srv.base);
  assert.equal((await anon.get('/api/admin/dashboard')).status, 401);
  assert.equal((await anon.get('/api/admin/session')).json.authenticated, false);
});

test('5: a player who puts the admin e-mail or role fields into the profile still has no access', async () => {
  const r = await player.put('/api/me', { email: ADMIN_EMAIL, role: 'superadmin', isAdmin: true, is_admin: 1, admin: true, perms: ['*'] });
  assert.ok(r.status < 500, r.text);
  const me = (await player.get('/api/me')).json;
  assert.ok(!JSON.stringify(me).includes(ADMIN_EMAIL), 'the profile never stores the admin e-mail');
  assert.ok(!('admin' in (me.user || me)) && !('role' in (me.user || me)), 'players have no admin or role field');
  assert.equal((await player.get('/api/admin/dashboard')).status, 403);
  assert.equal((await player.get('/api/admin/session')).json.authenticated, false);
  // a username that looks like the admin address cannot even be registered
  const look = await client(srv.base).post('/api/register', { username: ADMIN_EMAIL, password: 'Rook-7788-x' });
  assert.notEqual(look.status, 201);
});

test('6: forged front-end claims (headers, query flags, made-up admin cookies) give a player nothing', async () => {
  const forged = [
    { headers: { 'x-admin': '1', 'x-user-email': ADMIN_EMAIL, authorization: 'Bearer admin' } },
    { headers: { cookie: `${playerCookie}; rk_admin=${'A'.repeat(43)}` } },
    { headers: { cookie: `${playerCookie}; rk_admin=${encodeURIComponent(ADMIN_EMAIL)}` } },
  ];
  for (const o of forged) assert.equal((await player.get('/api/admin/dashboard?admin=true&email=' + encodeURIComponent(ADMIN_EMAIL), o)).status, 403);
  assert.equal((await player.post('/api/admin/settings/reset', { email: ADMIN_EMAIL }, { headers: { 'x-admin': '1' } })).status, 403);
});

test('a player who signs in with another Google account on /admin gets no admin session', async () => {
  const c = client(srv.base); c.cookie = playerCookie;
  const r = await c.login('someone.else@example.com');
  assert.equal(r.status, 403); assert.equal(r.location, '/admin/?auth=denied');
  assert.ok(!r.setCookies.some((x) => /^rk_admin=[^;]+/.test(x)));
  const p = client(srv.base); p.cookie = playerCookie;
  assert.equal((await p.get('/api/admin/dashboard')).status, 403);
});

test('the player site shows the Admin links only after the server confirms an admin session', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const links = src.match(/<a class="[^"]*admin-link[^"]*"[^>]*>/g) || [];
  assert.equal(links.length, 2);
  for (const l of links) assert.match(l, /\shidden[\s>]/, 'rendered hidden: ' + l);
  assert.match(src, /get\('\/api\/admin\/session'\)\)\.authenticated === true/);
  assert.ok(!src.includes(ADMIN_EMAIL) && !/localStorage[^\n]*admin/i.test(src), 'no e-mail or stored flag decides it in the browser');
});
