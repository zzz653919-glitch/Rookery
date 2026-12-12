// "Tajriba" testing centre: admin-only access, recorded results and history, screenshots, test accounts, and the
// separation of test accounts from real players (no friend requests, invitations, reports, shared games or public
// listings across the two worlds; resets never touch real accounts).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, newDataDir, removeDir, client } from './lib/server.mjs';
import { png } from './lib/images.mjs';

let dir, srv, admin;
before(async () => {
  dir = newDataDir();
  srv = await startServer(dir, { ROOKERY_PRESENCE_TTL_MS: '5000' });
  admin = client(srv.base); assert.equal((await admin.login()).status, 200);
});
after(async () => { if (process.env.DEBUG_SRV) console.log(srv.log()); await srv?.stop(); removeDir(dir); });

async function player(name) {
  const c = client(srv.base);
  const r = await c.post('/api/register', { username: name, password: 'Rook-7788-x' }); assert.equal(r.status, 201, r.text);
  c.cookie = r.setCookie.split(';')[0]; c.csrf = r.json.csrf; c.me = r.json.user; return c;
}
const cookieOf = (r, name) => r.headers.getSetCookie().find((x) => x.startsWith(name + '='))?.split(';')[0];
// a browser that is signed in to the admin panel and also uses the player site (one cookie jar for both)
function browser(playerCookie = '') {
  const c = client(srv.base);
  c.jar = { [admin.cookie.split('=')[0]]: admin.cookie };
  if (playerCookie) c.jar.rk_user = playerCookie;
  const sync = () => { c.cookie = Object.values(c.jar).filter(Boolean).join('; '); };
  c.take = (r) => { for (const sc of r.headers.getSetCookie()) { const [kv] = sc.split(';'); const [k, v] = kv.split('='); c.jar[k] = v ? kv : ''; } sync(); return r; };
  c.csrf = admin.csrf; sync();
  return c;
}
async function asTest(name) {
  const accts = (await admin.get('/api/admin/tajriba/accounts')).json.accounts;
  const a = accts.find((x) => x.username === name);
  const b = browser();
  b.take(await b.post(`/api/admin/tajriba/accounts/${a.id}/sign-in`, {}));
  const me = await b.get('/api/me');
  const p = client(srv.base); p.cookie = b.jar.rk_user; p.csrf = me.json.csrf; p.me = me.json.user;
  return p;
}

test('access: only an administrator session with the tajriba permission; players and guests are refused', async () => {
  const guest = client(srv.base);
  assert.equal((await guest.get('/api/admin/tajriba')).status, 401);
  assert.equal((await guest.post('/api/admin/tajriba/results', { category: 'home', test: 'hero', result: 'passed' })).status, 401, 'no admin session, no writes');
  const p = await player('Oddiy');
  assert.equal((await p.get('/api/admin/tajriba')).status, 401, 'a player session is not an admin session');
  assert.equal((await p.get('/api/admin/tajriba/accounts')).status, 401);
  assert.equal((await admin.post('/api/admin/tajriba/results', { category: 'home', test: 'hero', result: 'passed' }, { csrf: false })).status, 403, 'admin writes need the CSRF token');
  const r = await admin.get('/api/admin/tajriba');
  assert.equal(r.status, 200);
  assert.ok(r.json.categories.length >= 21, 'every module is in the catalogue');
  for (const id of ['home', 'games', 'computer', 'friends', 'online', 'invites', 'requests', 'puzzles', 'learning', 'world', 'watch', 'tournaments', 'leaderboards', 'profiles', 'avatar', 'notifications', 'settings', 'seasonal', 'theme-management', 'responsive']) {
    assert.ok(r.json.categories.some((c) => c.id === id), id);
  }
  assert.deepEqual(r.json.viewports, [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920]);
  assert.equal(r.json.summary.runs, 0, 'no results are invented: a new site starts untested');
  assert.equal(r.json.summary.untested, r.json.summary.total);
  assert.ok(r.json.categories.every((c) => c.status === 'untested'));
});

test('results: validated, stored with admin and date, newest is the status, older ones stay as history', async () => {
  const bad = async (b) => (await admin.post('/api/admin/tajriba/results', b)).status;
  assert.equal(await bad({ category: 'nope', test: 'hero', result: 'passed' }), 404);
  assert.equal(await bad({ category: 'home', test: 'nope', result: 'passed' }), 404);
  assert.equal(await bad({ category: 'home', test: 'hero', result: 'great' }), 400);
  assert.equal(await bad({ category: 'home', test: 'hero', result: 'failed' }), 400, 'a failure needs a description');
  const r1 = await admin.post('/api/admin/tajriba/results', { category: 'home', test: 'hero', result: 'failed', notes: 'Button overlaps at 320', issueKind: 'ui', viewport: 320 });
  assert.equal(r1.status, 201, r1.text);
  assert.equal(r1.json.environment, 'production', 'a guest browser is reported as production, never as isolated');
  assert.equal(r1.json.viewport, 320); assert.ok(r1.json.admin); assert.ok(r1.json.createdAt);
  let o = (await admin.get('/api/admin/tajriba')).json;
  let home = o.categories.find((c) => c.id === 'home');
  assert.equal(home.status, 'failed'); assert.equal(o.summary.failed, 1);
  const r2 = await admin.post('/api/admin/tajriba/results', { category: 'home', test: 'hero', result: 'passed', viewport: 9999 });
  assert.equal(r2.json.viewport, null, 'unknown widths are not stored');
  o = (await admin.get('/api/admin/tajriba')).json; home = o.categories.find((c) => c.id === 'home');
  assert.equal(home.tests.find((t) => t.key === 'hero').latest.result, 'passed');
  assert.equal(home.status, 'in-progress'); assert.equal(o.summary.passed, 1); assert.equal(o.summary.failed, 0); assert.equal(o.summary.runs, 2);
  await admin.post('/api/admin/tajriba/results', { category: 'home', test: 'modes', result: 'review', notes: 'check copy' });
  assert.equal((await admin.get('/api/admin/tajriba')).json.summary.review, 1);
  const h = (await admin.get('/api/admin/tajriba/results?category=home&test=hero')).json;
  assert.equal(h.total, 2); assert.deepEqual(h.items.map((x) => x.result), ['passed', 'failed'], 'history keeps every run, newest first');
  assert.equal((await admin.get('/api/admin/tajriba/results?result=review')).json.total, 1);
  // screenshots: real pictures only, a few per result
  const up = (body) => admin.call('POST', `/api/admin/tajriba/results/${r1.json.id}/shots`, { raw: body, headers: { 'content-type': 'application/octet-stream' } });
  assert.equal((await up(Buffer.from('<html>not a picture</html>'))).status, 422);
  const s = await up(png(64, 40)); assert.equal(s.status, 201, s.text);
  const g = await admin.get('/api/admin/tajriba/shots/' + s.json.id); assert.equal(g.status, 200); assert.equal(g.headers.get('content-type'), 'image/png');
  assert.equal((await client(srv.base).get('/api/admin/tajriba/shots/' + s.json.id)).status, 401, 'screenshots are admin-only');
  assert.equal((await admin.get('/api/admin/tajriba/results?category=home&test=hero')).json.items[1].shots.length, 1);
  const audit = (await admin.get('/api/admin/audit?q=tajriba')).json;
  assert.ok(JSON.stringify(audit).includes('tajriba.result'), 'every recorded result is in the audit log');
});

test('test accounts: presets, sign in as, isolation from real players, reset touches test accounts only', async () => {
  const real = await player('Haqiqiy');
  const friendOfReal = await player('Dostim');
  assert.equal((await real.post('/api/friends/request', { username: 'Dostim' })).status, 200);
  assert.equal((await client(srv.base).post('/api/register', { username: 'tajriba_x', password: 'Rook-7788-x' })).status, 400, 'nobody can register a test-account name');

  const s = await admin.post('/api/admin/tajriba/accounts/setup', {});
  assert.equal(s.status, 200, s.text);
  assert.deepEqual(s.json.created, ['tajriba_yangi', 'tajriba_qaytgan', 'tajriba_kuchli', 'tajriba_dost1', 'tajriba_dost2']);
  assert.deepEqual((await admin.post('/api/admin/tajriba/accounts/setup', {})).json.created, [], 'setting up twice changes nothing');
  const accts = s.json.accounts;
  const q = accts.find((a) => a.username === 'tajriba_qaytgan'), k = accts.find((a) => a.username === 'tajriba_kuchli'), n = accts.find((a) => a.username === 'tajriba_yangi');
  assert.equal(q.friends, 1); assert.equal(q.pendingRequests, 1); assert.equal(q.level, 'intermediate');
  assert.equal(k.ratings.blitz.rating, 2150); assert.equal(n.onboarded, false); assert.equal(n.level, null);

  // sign in as: the real player session of this browser is kept and comes back afterwards
  const b = browser(real.cookie);
  const si = b.take(await b.post(`/api/admin/tajriba/accounts/${q.id}/sign-in`, {}));
  assert.equal(si.status, 200, si.text);
  assert.ok(b.jar.rk_user_prev, 'previous real session kept'); assert.ok(b.jar.rk_tajriba, 'page told to keep local data apart');
  const me = (await b.get('/api/me')).json;
  assert.equal(me.user.username, 'tajriba_qaytgan'); assert.equal(me.user.test, true);
  const info = (await b.get('/api/admin/tajriba')).json.session;
  assert.equal(info.environment, 'test'); assert.equal(info.canReturn, true);
  const res = await b.post('/api/admin/tajriba/results', { category: 'friends', test: 'list', result: 'passed' });
  assert.equal(res.json.environment, 'test'); assert.equal(res.json.testAccount, 'tajriba_qaytgan');
  const out = b.take(await b.post('/api/admin/tajriba/sign-out', {}));
  assert.equal(out.json.restored.username, 'Haqiqiy');
  assert.equal((await b.get('/api/me')).json.user.username, 'Haqiqiy', 'back on the real account');
  assert.equal((await b.post('/api/admin/tajriba/sign-out', {})).status, 409, 'sign-out never ends a real account session');
  assert.equal((await b.post('/api/admin/tajriba/accounts/' + real.me.id + '/sign-in', {})).status, 404, 'cannot sign in as a real player');

  // isolation
  const t = await asTest('tajriba_kuchli');
  assert.equal(t.me.test, true);
  assert.equal((await t.post('/api/friends/request', { username: 'Haqiqiy' })).status, 403, 'test → real friend request refused');
  assert.equal((await real.post('/api/friends/request', { username: 'tajriba_kuchli' })).status, 404, 'real → test: the test account does not exist for them');
  assert.equal((await real.get('/api/users/tajriba_kuchli')).status, 404, 'test profiles are invisible to real players');
  assert.equal((await t.get('/api/users/tajriba_qaytgan')).status, 200, 'but visible to test accounts');
  await real.post('/api/presence', { activity: 'browsing' }); await t.post('/api/presence', { activity: 'browsing' });
  assert.equal((await t.post('/api/invites', { username: 'Haqiqiy', base: 300, inc: 0 })).status, 403, 'no invitations to real players');
  assert.equal((await real.post('/api/invites', { username: 'tajriba_kuchli', base: 300, inc: 0 })).status, 404);
  const realSees = (await real.get('/api/players/online')).json.players.map((p) => p.username);
  const testSees = (await t.get('/api/players/online')).json.players.map((p) => p.username);
  assert.ok(!realSees.includes('tajriba_kuchli'), 'test accounts are not in real online lists');
  assert.ok(!testSees.includes('Haqiqiy'), 'real players are not in test online lists');
  assert.equal((await t.post('/api/reports', { username: 'Haqiqiy', reason: 'spam' })).status, 403, 'no reports against real players');
  const lb = (await client(srv.base).get('/api/leaderboard?category=blitz')).json;
  assert.ok(!JSON.stringify(lb).includes('tajriba_'), 'test ratings never reach the leaderboard');
  // a private room made by a real player cannot be joined by a test account
  const room = await real.post('/api/games/room', { base: 300, inc: 0 });
  assert.equal(room.status, 201, room.text);
  assert.equal((await t.post(`/api/games/${room.json.id}/join`, {})).status, 404, 'test accounts cannot sit down with real players');
  // matchmaking pairs each world only with itself
  assert.equal((await real.post('/api/games/queue', { base: 180, inc: 2 })).json.status, 'waiting');
  const tn = await asTest('tajriba_yangi');   // same rating as the real player (1200): only the worlds keep them apart
  assert.equal((await tn.post('/api/games/queue', { base: 180, inc: 2 })).json.status, 'waiting', 'a test account is never paired with a real player');
  const t2 = await asTest('tajriba_dost1');   // 1150
  assert.equal((await t2.post('/api/games/queue', { base: 180, inc: 2 })).json.status, 'matched', 'two test accounts are paired');
  assert.equal((await real.get('/api/games/queue')).json.status, 'waiting', 'the real player is still waiting');
  await real.del('/api/games/queue');
  assert.ok(!JSON.stringify((await real.get('/api/games/live')).json).includes('tajriba_'), 'test games are not listed for real players');
  assert.ok(JSON.stringify((await tn.get('/api/games/live')).json).includes('tajriba_'), 'but are for test accounts');
  // simulated online (test accounts only)
  const d1 = accts.find((a) => a.username === 'tajriba_dost1');
  assert.equal((await admin.post(`/api/admin/tajriba/accounts/${d1.id}/online`, { on: true })).status, 200);
  assert.ok((await t.get('/api/players/online')).json.players.some((p) => p.username === 'tajriba_dost1'));
  assert.ok(!(await real.get('/api/players/online')).json.players.some((p) => p.username === 'tajriba_dost1'));
  assert.equal((await admin.post(`/api/admin/tajriba/accounts/${real.me.id}/online`, { on: true })).status, 404, 'never for a real account');
  assert.equal((await t.post('/api/invites', { username: 'tajriba_dost1', base: 300, inc: 0 })).status, 201, 'test accounts can invite each other');

  // reset: only test accounts disappear; the real accounts and their friendship stay
  assert.equal((await admin.post('/api/admin/tajriba/accounts/reset', {})).status, 400, 'reset needs confirmation');
  const rs = await admin.post('/api/admin/tajriba/accounts/reset', { confirm: 'reset-test-accounts' });
  assert.equal(rs.status, 200, rs.text); assert.equal(rs.json.removed, 5); assert.equal(rs.json.created.length, 5);
  assert.equal((await t.get('/api/me')).json.authenticated, false, 'old test sessions end');
  assert.equal((await real.get('/api/me')).json.user.username, 'Haqiqiy');
  const fr = (await friendOfReal.get('/api/friends')).json;
  assert.ok(JSON.stringify(fr).includes('Haqiqiy'), 'real friend requests survive a reset');
  const players = (await admin.get('/api/admin/players?pageSize=50')).json;
  assert.ok(players.items.some((p) => p.username === 'Haqiqiy') && players.items.some((p) => p.username === 'Dostim'));
  assert.equal(players.items.filter((p) => p.test).length, 5);
});
