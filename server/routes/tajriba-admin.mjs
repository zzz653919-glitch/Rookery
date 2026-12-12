// "Tajriba" testing centre API (admin panel → Tajriba). Every route needs an admin session with the tajriba:use
// permission (the super administrator has it through "*"); writes also need the admin CSRF token. See server/tajriba.mjs.
import { HttpError, bad, cookie, isHttps, parseCookies, readBody } from '../http.mjs';
import { audit } from '../security.mjs';
import { checkAvatarImage } from '../validate.mjs';
import { USER_COOKIE, createUserSession, destroyUserSession, loadUserSession, publicUser } from '../accounts.mjs';
import { leaveAllPresence } from '../social.mjs';
import { paging } from './util.mjs';
import * as TJ from '../tajriba.mjs';

const P = { auth: true, perm: 'tajriba:use' };
const PU = { ...P, userOptional: true };      // also loads the player account this browser is signed in with
// While the admin uses a test account, the player session that was open before is kept here (HttpOnly) and restored by
// "return to my account". rk_tajriba (readable by the page) tells the player site to keep its local data apart.
const PREV_COOKIE = 'rk_user_prev';
const DAY = 86400;

// Which account the browser is using on the player site, as the server sees it — the page cannot pretend.
const sessionInfo = (ctx) => ({
  environment: ctx.user ? (ctx.user.is_test ? 'test' : 'production') : 'guest',
  user: ctx.user ? { ...publicUser(ctx.user), test: !!ctx.user.is_test } : null,
  canReturn: !!parseCookies(ctx.req)[PREV_COOKIE],
});

export function register(router) {
  router.add('GET', '/api/admin/tajriba', async (ctx) => ({ ...(await TJ.overview()), session: sessionInfo(ctx), simMinutes: TJ.SIM_MINUTES }), PU);

  // ------------------------------------------------------------------ results
  router.add('GET', '/api/admin/tajriba/results', async (ctx) => {
    const { page, pageSize } = paging(ctx.query, { def: 25 });
    return TJ.history({ category: String(ctx.query.category || ''), test: String(ctx.query.test || ''), result: String(ctx.query.result || ''), page, pageSize });
  }, P);

  router.add('POST', '/api/admin/tajriba/results', async (ctx) => {
    const r = await TJ.addResult(ctx, await ctx.json(16 * 1024));
    await audit(ctx, 'tajriba.result', 'tajriba_result', r.id, { category: r.category, test: r.test, result: r.result, environment: r.environment });
    return { status: 201, body: r };
  }, PU);

  router.add('POST', '/api/admin/tajriba/results/:id/shots', async (ctx) => {
    let buf;
    try { buf = await readBody(ctx.req, TJ.MAX_SHOT_BYTES); } catch (e) { if (e.status === 413) throw new HttpError(413, 'The screenshot is larger than 5 MB.'); throw e; }
    const info = checkAvatarImage(buf);          // PNG / JPEG / WebP, checked by the bytes
    if (info.error) throw new HttpError(422, info.error);
    const s = await TJ.addShot(+ctx.params.id || 0, info, buf);
    await audit(ctx, 'tajriba.screenshot', 'tajriba_result', ctx.params.id, { bytes: s.bytes });
    return { status: 201, body: s };
  }, P);

  router.add('GET', '/api/admin/tajriba/shots/:id', async (ctx) => {
    const s = await TJ.getShot(+ctx.params.id || 0);
    if (!s) throw new HttpError(404, 'Not found');
    return { raw: true, status: 200, body: Buffer.from(s.data), headers: { 'content-type': s.mime, 'cache-control': 'private, max-age=3600', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'content-disposition': 'inline' } };
  }, P);

  // ------------------------------------------------------------------ test accounts
  router.add('GET', '/api/admin/tajriba/accounts', async (ctx) => ({ accounts: await TJ.listAccounts(), presets: TJ.PRESETS.map((p) => ({ name: p.name, role: p.role })), session: sessionInfo(ctx) }), PU);

  router.add('POST', '/api/admin/tajriba/accounts/setup', async (ctx) => {
    const created = await TJ.setupAccounts();
    await audit(ctx, 'tajriba.accounts.setup', 'tajriba', null, { created });
    return { created, accounts: await TJ.listAccounts() };
  }, P);

  // Deletes test accounts only (is_test = 1) and creates the presets again. The page asks for confirmation first; the
  // server insists on it too.
  router.add('POST', '/api/admin/tajriba/accounts/reset', async (ctx) => {
    const b = await ctx.json();
    if (b.confirm !== 'reset-test-accounts') throw bad('Resetting requires confirmation.');
    const r = await TJ.resetAccounts();
    await audit(ctx, 'tajriba.accounts.reset', 'tajriba', null, r);
    return { ...r, accounts: await TJ.listAccounts() };
  }, P);

  router.add('POST', '/api/admin/tajriba/accounts/:id/online', async (ctx) => {
    const u = await TJ.testAccount(ctx.params.id);
    const b = await ctx.json();
    const until = await TJ.simulateOnline(u, !!b.on);
    await audit(ctx, b.on ? 'tajriba.online.on' : 'tajriba.online.off', 'user', u.id, { username: u.username });
    return { ok: true, until };
  }, P);

  // Sign this browser in to the player site as a test account. Replaces the player session of this browser (the previous
  // one is kept and comes back with "return to my account"); nothing changes on any real account.
  router.add('POST', '/api/admin/tajriba/accounts/:id/sign-in', async (ctx) => {
    const u = await TJ.testAccount(ctx.params.id);
    if (u.banned) throw new HttpError(409, 'This test account is banned.');
    const secure = isHttps(ctx.req);
    const cookies = [];
    const current = parseCookies(ctx.req)[USER_COOKIE];
    const cur = current ? await loadUserSession(current) : null;
    if (cur && !cur.user.is_test) cookies.push(cookie(PREV_COOKIE, current, { maxAge: 30 * DAY, secure }));   // keep the real session
    else if (cur) await destroyUserSession(current);                                                            // switching between test accounts
    const { token } = await createUserSession(u.id);
    cookies.push(cookie(USER_COOKIE, token, { maxAge: DAY, secure }));
    cookies.push(`${TJ.NS_COOKIE}=${u.id}; Path=/; SameSite=Strict; Max-Age=${DAY}${secure ? '; Secure' : ''}`);
    await audit(ctx, 'tajriba.sign-in', 'user', u.id, { username: u.username });
    return { headers: { 'set-cookie': cookies }, body: { ok: true, user: publicUser(u) } };
  }, PU);

  // Leave the test account: its session ends and the previous player session (if there was one) comes back.
  router.add('POST', '/api/admin/tajriba/sign-out', async (ctx) => {
    const secure = isHttps(ctx.req);
    const c = parseCookies(ctx.req);
    if (ctx.user && !ctx.user.is_test) throw new HttpError(409, 'This browser is signed in with a real account, not a test account.');
    if (ctx.user) { await leaveAllPresence(ctx.user.id); await destroyUserSession(c[USER_COOKIE]); }
    const prev = c[PREV_COOKIE] ? await loadUserSession(c[PREV_COOKIE]) : null;
    const cookies = [
      prev ? cookie(USER_COOKIE, c[PREV_COOKIE], { maxAge: 30 * DAY, secure }) : cookie(USER_COOKIE, '', { maxAge: 0, secure }),
      cookie(PREV_COOKIE, '', { maxAge: 0, secure }),
      `${TJ.NS_COOKIE}=; Path=/; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`,
    ];
    await audit(ctx, 'tajriba.sign-out', 'user', ctx.user?.id ?? null, { restored: !!prev });
    return { headers: { 'set-cookie': cookies }, body: { ok: true, restored: prev ? publicUser(prev.user) : null } };
  }, PU);
}
