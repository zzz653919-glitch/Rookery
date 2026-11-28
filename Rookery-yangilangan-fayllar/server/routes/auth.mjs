// Administrator authentication: Google sign-in restricted to the single ADMIN_EMAIL, session info, sessions list,
// logout and "sign out everywhere". Password sign-in for administrators is switched off.
// Flow:  /admin/  →  GET /api/admin/oauth/google/start  →  Google  →  GET /api/admin/oauth/google/callback  →  /admin/
import { timingSafeEqual } from 'node:crypto';
import { getDb, now } from '../db.mjs';
import { config, normalizeEmail } from '../config.mjs';
import { HttpError, cookie, isHttps, parseCookies } from '../http.mjs';
import { createSession, destroySession, destroyAdminSessions, loginBlocked, recordLogin, audit, rateLimit, sha256 } from '../security.mjs';
import { authorizationUrl, exchangeCode, verifyIdToken, randomToken, OAuthError } from '../google-oauth.mjs';

export const COOKIE = 'rk_admin';
const STATE_COOKIE = 'rk_oauth';
const STATE_PATH = '/api/admin/oauth/google';
const STATE_MINUTES = 10;
// Failed Google sign-ins are throttled per network address (login_attempts, persisted across restarts and instances).
const throttleKey = (ip) => '#google:' + ip;

// SameSite=Lax (not Strict): the cookie has to come back on the top-level redirect from accounts.google.com.
const stateCookie = (value, req, maxAge) => `${STATE_COOKIE}=${value}; Path=${STATE_PATH}; HttpOnly; SameSite=Lax${isHttps(req) ? '; Secure' : ''}; Max-Age=${maxAge}`;
const safeEqual = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function redirect(location, cookies = []) {
  return { raw: true, status: 302, body: '', headers: { location, 'cache-control': 'no-store', ...(cookies.length ? { 'set-cookie': cookies } : {}) } };
}
const toAdmin = (reason) => '/admin/?auth=' + encodeURIComponent(reason);

// The callback address registered in the Google Cloud console. Prefer GOOGLE_REDIRECT_URI; otherwise derive it from the
// request (Google refuses any address that is not registered, so a forged Host header cannot redirect elsewhere).
function redirectUriFor(req) {
  if (config.google.redirectUri) return config.google.redirectUri;
  const host = String(req.headers.host || '');
  if (!/^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::\d{1,5})?$/.test(host)) return null;
  return `${isHttps(req) ? 'https' : 'http'}://${host}${STATE_PATH}/callback`;
}

// The admin record of the authorised e-mail, created on its first sign-in. Always a superadmin.
async function adminForEmail(email) {
  const d = getDb();
  const role = await d.prepare("SELECT id FROM roles WHERE name = 'superadmin'").get();
  const find = () => d.prepare('SELECT a.id, a.username, a.email, a.disabled, a.role_id FROM admins a WHERE a.email = ?').get(email);
  let row = await find();
  if (!row) {
    try {
      await d.prepare('INSERT INTO admins(username, email, password_hash, role_id, created_at) VALUES (?,?,?,?,?)').run(email, email, '!google-sign-in', role.id, now());
    } catch (e) { if (!(await find())) throw e; } // a parallel first sign-in created it
    row = await find();
    await audit({ admin: { id: row.id, username: row.username } }, 'admin.create', 'admin', row.id, { email, method: 'google' });
  } else if (row.role_id !== role.id) {
    await d.prepare('UPDATE admins SET role_id = ? WHERE id = ?').run(role.id, row.id);
  }
  return row;
}

export function register(router) {
  // Public: whether a session is active, and whether Google sign-in is configured on this server (never the address).
  router.add('GET', '/api/admin/session', async (ctx) => {
    if (!ctx.session) return { authenticated: false, method: 'google', configured: config.adminAuthReady() };
    return { authenticated: true, admin: ctx.session.admin, perms: ctx.session.perms, csrf: ctx.session.csrf, expiresAt: ctx.session.expiresAt };
  });

  // Step 1: create a single-use state (+ PKCE verifier + nonce) and send the browser to Google.
  router.add('GET', `${STATE_PATH}/start`, async (ctx) => {
    if (!config.adminAuthReady()) return redirect(toAdmin('not_configured'));
    if (!rateLimit('oauth-start:' + ctx.ip, config.oauthStartMax, 10 * 60000)) return redirect(toAdmin('busy'));
    const redirectUri = redirectUriFor(ctx.req);
    if (!redirectUri) return redirect(toAdmin('error'));
    const state = randomToken(), verifier = randomToken(), nonce = randomToken();
    const d = getDb();
    await d.prepare('DELETE FROM oauth_states WHERE expires_at < ?').run(now());
    await d.prepare('INSERT INTO oauth_states(state_hash, verifier, nonce, redirect_uri, created_at, expires_at) VALUES (?,?,?,?,?,?)')
      .run(sha256(state), verifier, nonce, redirectUri, now(), new Date(Date.now() + STATE_MINUTES * 60000).toISOString());
    return redirect(authorizationUrl({ state, nonce, verifier, redirectUri }), [stateCookie(state, ctx.req, STATE_MINUTES * 60)]);
  });

  // Step 2: Google sends the browser back here with ?code&state. Only a verified ADMIN_EMAIL gets a session.
  router.add('GET', `${STATE_PATH}/callback`, async (ctx) => {
    const clear = [stateCookie('', ctx.req, 0)];
    const q = ctx.query;
    if (q.error) return redirect(toAdmin(q.error === 'access_denied' ? 'cancelled' : 'error'), clear);
    if (!config.adminAuthReady()) return redirect(toAdmin('not_configured'), clear);
    const state = typeof q.state === 'string' ? q.state : '';
    const code = typeof q.code === 'string' ? q.code : '';
    const fromCookie = parseCookies(ctx.req)[STATE_COOKIE];
    if (!state || !code || state.length > 100 || code.length > 2048 || !safeEqual(state, fromCookie)) {
      await audit({ ip: ctx.ip }, 'login.failed', null, null, { method: 'google', reason: 'state' });
      return redirect(toAdmin('invalid_state'), clear);
    }
    const d = getDb();
    const pending = await d.prepare('SELECT verifier, nonce, redirect_uri, expires_at FROM oauth_states WHERE state_hash = ?').get(sha256(state));
    await d.prepare('DELETE FROM oauth_states WHERE state_hash = ?').run(sha256(state)); // single use, whatever happens next
    if (!pending || Date.now() > Date.parse(pending.expires_at)) return redirect(toAdmin('invalid_state'), clear);
    if (await loginBlocked(ctx.ip, throttleKey(ctx.ip))) {
      await audit({ ip: ctx.ip }, 'login.blocked', null, null, { method: 'google' });
      return redirect(toAdmin('busy'), clear);
    }

    let claims;
    try {
      const tokens = await exchangeCode({ code, verifier: pending.verifier, redirectUri: pending.redirect_uri });
      claims = await verifyIdToken(tokens.id_token, { nonce: pending.nonce });
    } catch (e) {
      const reason = e instanceof OAuthError && e.code === 'unverified' ? 'unverified' : 'error';
      console.error(`[auth] Google sign-in failed: ${e.message}`);
      await recordLogin(ctx.ip, throttleKey(ctx.ip), false);
      await audit({ ip: ctx.ip }, 'login.failed', null, null, { method: 'google', reason: e.message });
      return redirect(toAdmin(reason), clear);
    }

    const email = normalizeEmail(claims.email);
    if (!email || !safeEqual(email, config.adminEmail)) {
      // Signed in with Google, but not the administrator: no session. Any admin session in this browser ends too.
      await recordLogin(ctx.ip, throttleKey(ctx.ip), false);
      await audit({ username: email || 'unknown', ip: ctx.ip }, 'login.denied', null, null, { method: 'google', email });
      const old = parseCookies(ctx.req)[COOKIE];
      if (old) await destroySession(old);
      return redirect(toAdmin('denied'), [...clear, cookie(COOKIE, '', { maxAge: 0, secure: isHttps(ctx.req) })]);
    }

    const admin = await adminForEmail(email);
    if (admin.disabled) {
      await audit({ admin: { id: admin.id, username: admin.username }, ip: ctx.ip }, 'login.denied', null, null, { method: 'google', reason: 'disabled' });
      return redirect(toAdmin('denied'), clear);
    }
    const old = parseCookies(ctx.req)[COOKIE];
    if (old) await destroySession(old);                    // never reuse a pre-login session (fixation)
    await recordLogin(ctx.ip, throttleKey(ctx.ip), true);
    await d.prepare('UPDATE admins SET last_login_at = ? WHERE id = ?').run(now(), admin.id);
    const { token } = await createSession(admin.id, ctx.req.headers['user-agent']);
    await audit({ admin: { id: admin.id, username: admin.username }, ip: ctx.ip }, 'login.success', null, null, { method: 'google' });
    return redirect('/admin/#/dashboard', [...clear, cookie(COOKIE, token, { maxAge: config.sessionMaxMinutes * 60, secure: isHttps(ctx.req) })]);
  });

  // Password sign-in for administrators has been replaced by Google sign-in.
  router.add('POST', '/api/admin/login', async () => {
    throw new HttpError(410, 'Password sign-in is disabled. Sign in with Google using the administrator e-mail address.');
  });

  router.add('POST', '/api/admin/logout', async (ctx) => {
    await destroySession(ctx.token);
    await audit(ctx, 'logout');
    return { headers: { 'set-cookie': cookie(COOKIE, '', { maxAge: 0, secure: isHttps(ctx.req) }) }, body: { ok: true } };
  }, { auth: true });

  // Active sessions of the signed-in administrator (devices), and "sign out everywhere".
  router.add('GET', '/api/admin/sessions', async (ctx) => {
    const rows = await getDb().prepare('SELECT token_hash, created_at, last_seen_at, expires_at, user_agent FROM sessions WHERE admin_id = ? ORDER BY last_seen_at DESC').all(ctx.admin.id);
    return { items: rows.map((r) => ({ current: r.token_hash === ctx.session.hash, createdAt: r.created_at, lastSeenAt: r.last_seen_at, expiresAt: r.expires_at, userAgent: r.user_agent || '' })) };
  }, { auth: true });

  router.add('POST', '/api/admin/sessions/revoke', async (ctx) => {
    await destroyAdminSessions(ctx.admin.id);
    await audit(ctx, 'sessions.revokeAll', 'admin', ctx.admin.id);
    return { headers: { 'set-cookie': cookie(COOKIE, '', { maxAge: 0, secure: isHttps(ctx.req) }) }, body: { ok: true } };
  }, { auth: true });
}
