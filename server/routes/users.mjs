// Player accounts: register, sign in/out, profile, avatar and learning-progress sync.
import { getDb, tx, now } from '../db.mjs';
import { HttpError, bad, cookie, isHttps, readBody } from '../http.mjs';
import { rateLimit, loginBlocked, recordLogin } from '../security.mjs';
import { checkAvatarImage } from '../validate.mjs';
import { mergeProgress, SYNC_KEYS } from '../../js/sync-merge.js';
import { pushTo } from '../push.mjs';
import { settingsNow } from '../content.mjs';
import { leavePresence } from '../social.mjs';
import { config } from '../config.mjs';
import { USER_COOKIE, usernameProblem, playerPasswordProblems, createUserSession, destroyUserSession, destroyUserSessions, destroySessionHash, clientOf, deviceLabel, sessionPublicId, publicUser, ratingsOf, hashPassword, verifyPassword, PRESET_AVATARS } from '../accounts.mjs';

// Largest profile picture (admin setting "uploads.avatarMaxMB"; the page checks the chosen file against it too).
export const avatarMaxBytes = async () => Math.round(((await settingsNow()).uploads?.avatarMaxMB || 5) * 1024 * 1024);
const COUNTRY_RE = /^[A-Z]{2}$/;
const LEVEL_IDS = new Set(['beginner', 'elementary', 'intermediate', 'advanced', 'expert']); // js/data/levels.js
const ISO_RE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;

// The chess level saved with the account (null until the player picks one).
function levelOf(user) {
  let placement = null;
  if (user.level_placement) { try { placement = JSON.parse(user.level_placement); } catch { /* ignore a damaged value */ } }
  return {
    onboarded: !!user.onboarded,
    level: user.chess_level ? { id: user.chess_level, source: user.level_source || 'manual', date: user.level_set_at || null, placement } : null,
  };
}
const sessionCookie = (ctx, token) => ({ 'set-cookie': cookie(USER_COOKIE, token, { maxAge: 30 * 86400, secure: isHttps(ctx.req) }) });

// Everything the signed-in player may see about themself.
export async function selfView(user, csrf) {
  // the two reads go out together (every page load asks for /api/me)
  const [ratings, maxBytes] = await Promise.all([ratingsOf(user.id), avatarMaxBytes()]);
  return { authenticated: true, csrf, user: { ...publicUser(user), lang: user.lang, muted: !!user.muted, test: !!user.is_test, ...levelOf(user) }, ratings, limits: { avatarMaxBytes: maxBytes } };
}

export function register(router) {
  router.add('GET', '/api/me', async (ctx) => (ctx.user ? selfView(ctx.user, ctx.userSession.csrf) : { authenticated: false }), { userOptional: true });

  router.add('POST', '/api/register', async (ctx) => {
    if (!rateLimit('regtry:' + ctx.ip, 120, 3600000)) throw new HttpError(429, 'Too many attempts. Try again later.');
    const { username, password } = await ctx.json();
    const un = usernameProblem(username);
    if (un) throw bad(un, [{ path: 'username', message: un }]);
    const pw = playerPasswordProblems(password, username);
    if (pw.length) throw bad('The password is not strong enough.', pw.map((m) => ({ path: 'password', message: m })));
    if (!rateLimit('reg:' + ctx.ip, config.registerPerHour, 3600000)) throw new HttpError(429, 'Too many sign-ups from this network. Try again later.'); // counts accounts that pass validation
    const d = getDb();
    if (await d.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new HttpError(409, 'That username is already taken.', [{ path: 'username', message: 'Already taken.' }]);
    const avatar = 'preset:' + (1 + Math.floor(Math.random() * PRESET_AVATARS));
    const info = await d.prepare('INSERT INTO users(username, password_hash, avatar, created_at, last_seen_at) VALUES (?,?,?,?,?)').run(username, hashPassword(password), avatar, now(), now());
    const user = await d.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    const { token, csrf } = await createUserSession(user.id, ctx.req.headers['user-agent']);
    return { status: 201, headers: sessionCookie(ctx, token), body: await selfView(user, csrf) };
  });

  router.add('POST', '/api/login', async (ctx) => {
    const body = await ctx.json();
    const username = typeof body.username === 'string' ? body.username.trim().slice(0, 40) : '';
    const password = typeof body.password === 'string' ? body.password.slice(0, 256) : '';
    if (!username || !password) throw bad('Enter your username and password.');
    const key = 'u:' + username;
    if (await loginBlocked(ctx.ip, key)) throw new HttpError(429, `Too many failed attempts. Try again in ${config.loginWindowMinutes} minutes.`);
    const user = await getDb().prepare('SELECT * FROM users WHERE username = ?').get(username);
    const ok = user ? verifyPassword(password, user.password_hash) : (verifyPassword(password, 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA'), false);
    if (!ok) { await recordLogin(ctx.ip, key, false); throw new HttpError(401, 'Incorrect username or password.'); }
    if (user.banned) throw new HttpError(403, user.ban_reason ? 'This account is banned: ' + user.ban_reason : 'This account is banned.');
    await recordLogin(ctx.ip, key, true);
    const { token, csrf } = await createUserSession(user.id, ctx.req.headers['user-agent']);
    // security notice to the player's other devices (if they have notifications on): "signed in on Chrome · Windows"
    await pushTo(user.id, 'new-sign-in', { name: deviceLabel(ctx.req.headers['user-agent'] || ''), url: '/settings' });
    return { headers: sessionCookie(ctx, token), body: await selfView(user, csrf) };
  });

  router.add('POST', '/api/logout', async (ctx) => {
    await leavePresence(ctx.userSession.hash);
    await destroyUserSession(ctx.userToken);
    return { headers: { 'set-cookie': cookie(USER_COOKIE, '', { maxAge: 0, secure: isHttps(ctx.req) }) }, body: { ok: true } };
  }, { user: true });

  router.add('PUT', '/api/me', async (ctx) => {
    const b = await ctx.json();
    const d = getDb();
    const up = {};
    if (b.country !== undefined) { if (b.country !== '' && !COUNTRY_RE.test(b.country)) throw bad('Choose a country.', [{ path: 'country', message: 'Invalid country.' }]); up.country = b.country; }
    if (b.bio !== undefined) { if (typeof b.bio !== 'string' || b.bio.length > 300) throw bad('The bio can have up to 300 characters.', [{ path: 'bio', message: 'Too long.' }]); up.bio = b.bio.replace(/[<>]/g, '').trim(); }
    if (b.lang !== undefined) { if (!['en', 'uz', 'ru'].includes(b.lang)) throw bad('Unknown language.'); up.lang = b.lang; }
    if (b.avatar !== undefined) {
      const m = /^preset:(\d+)$/.exec(String(b.avatar));
      if (!m || +m[1] < 1 || +m[1] > PRESET_AVATARS) throw bad('Choose one of the avatars.');
      up.avatar = b.avatar;
    }
    const keys = Object.keys(up);
    if (keys.length) await d.prepare(`UPDATE users SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE id = ?`).run(...keys.map((k) => up[k]), ctx.user.id);
    return selfView(await d.prepare('SELECT * FROM users WHERE id = ?').get(ctx.user.id), ctx.userSession.csrf);
  }, { user: true });

  // The chess level the player chose (placement test or manual pick). Saving it also marks the account as onboarded,
  // so the level step is never shown again on any device.
  router.add('PUT', '/api/me/level', async (ctx) => {
    const b = await ctx.json(16 * 1024);
    if (!LEVEL_IDS.has(b.level)) throw bad('Choose one of the levels.', [{ path: 'level', message: 'Unknown level.' }]);
    const source = b.source === 'placement' ? 'placement' : 'manual';
    const date = typeof b.date === 'string' && ISO_RE.test(b.date) && !Number.isNaN(Date.parse(b.date)) ? new Date(b.date).toISOString() : now();
    let placement = null;
    if (source === 'placement' && b.placement != null) {
      if (typeof b.placement !== 'object' || Array.isArray(b.placement)) throw bad('Send the placement result as an object.');
      placement = JSON.stringify(b.placement);
      if (placement.length > 8 * 1024) throw new HttpError(413, 'The placement result is too large.');
    }
    const d = getDb();
    await d.prepare('UPDATE users SET chess_level = ?, level_source = ?, level_set_at = ?, level_placement = ?, onboarded = 1 WHERE id = ?').run(b.level, source, date, placement, ctx.user.id);
    return selfView(await d.prepare('SELECT * FROM users WHERE id = ?').get(ctx.user.id), ctx.userSession.csrf);
  }, { user: true, maxBody: 16 * 1024 });

  // Profile picture upload. The page crops and shrinks the chosen picture, then sends the main picture (≤ 1024 px)
  // followed by its thumbnail in one body; the header x-avatar-main-bytes says where the first one ends (without it the
  // whole body is one picture, used for both). Both are checked by their bytes. Only after every check passes is the
  // stored picture replaced, so a failed upload keeps the previous one.
  router.add('PUT', '/api/me/avatar', async (ctx) => {
    if (!rateLimit('av:' + ctx.user.id, 30, 3600000)) throw new HttpError(429, 'Too many uploads. Try again later.');
    const max = await avatarMaxBytes();
    let buf;
    try { buf = await readBody(ctx.req, max); } catch (e) { if (e.status === 413) throw new HttpError(413, 'The picture is larger than the allowed size.', [{ path: 'file', message: `max ${max} bytes`, maxBytes: max }]); throw e; }
    const declared = ctx.req.headers['x-avatar-main-bytes'];
    const split = declared === undefined ? buf.length : parseInt(declared, 10);
    if (!(split > 0 && split <= buf.length)) throw bad('The upload is incomplete.');
    const main = buf.subarray(0, split), thumb = split < buf.length ? buf.subarray(split) : null;
    const m = checkAvatarImage(main);
    if (m.error) throw new HttpError(422, m.error);
    let t = null;
    if (thumb) { t = checkAvatarImage(thumb); if (t.error) throw new HttpError(422, t.error); if (t.width > 512 || t.height > 512) throw new HttpError(422, 'The thumbnail must be at most 512 pixels.'); }
    const d = getDb();
    await tx(async (db) => {
      await db.prepare(`INSERT INTO user_avatars(user_id, mime, data, thumb, thumb_mime, updated_at) VALUES (?,?,?,?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, thumb = excluded.thumb, thumb_mime = excluded.thumb_mime, updated_at = excluded.updated_at`)
        .run(ctx.user.id, m.type, Buffer.from(main), thumb ? Buffer.from(thumb) : null, t ? t.type : null, now());
      await db.prepare("UPDATE users SET avatar = 'upload', avatar_version = avatar_version + 1 WHERE id = ?").run(ctx.user.id);
    });
    return selfView(await d.prepare('SELECT * FROM users WHERE id = ?').get(ctx.user.id), ctx.userSession.csrf);
  }, { user: true });

  // Remove the uploaded picture: back to one of the drawn avatars (the one sent, or a default).
  router.add('DELETE', '/api/me/avatar', async (ctx) => {
    const n = Math.max(1, Math.min(PRESET_AVATARS, parseInt(ctx.query.preset, 10) || (ctx.user.id % PRESET_AVATARS) + 1));
    const d = getDb();
    await tx(async (db) => {
      await db.prepare('DELETE FROM user_avatars WHERE user_id = ?').run(ctx.user.id);
      await db.prepare('UPDATE users SET avatar = ?, avatar_version = avatar_version + 1 WHERE id = ?').run('preset:' + n, ctx.user.id);
    });
    return selfView(await d.prepare('SELECT * FROM users WHERE id = ?').get(ctx.user.id), ctx.userSession.csrf);
  }, { user: true });

  // ?s=thumb gives the small version for lists; ?v=<version> addresses are never reused, so they may be cached for good.
  router.add('GET', '/api/users/:name/avatar', async (ctx) => {
    const u = await getDb().prepare('SELECT id, avatar FROM users WHERE username = ?').get(ctx.params.name);
    const row = u && u.avatar === 'upload' ? await getDb().prepare('SELECT mime, data, thumb, thumb_mime FROM user_avatars WHERE user_id = ?').get(u.id) : null;
    if (!row) throw new HttpError(404, 'Not found');
    const small = ctx.query.s === 'thumb' && row.thumb;
    return { raw: true, status: 200, body: Buffer.from(small ? row.thumb : row.data), headers: { 'content-type': small ? row.thumb_mime : row.mime, 'cache-control': ctx.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=300', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'content-disposition': 'inline' } };
  });

  // ---- signed-in devices: every phone, computer and browser where this account is signed in ----------------------
  router.add('GET', '/api/me/sessions', async (ctx) => {
    const rows = await getDb().prepare('SELECT token_hash, client, user_agent, created_at, last_seen_at FROM user_sessions WHERE user_id = ? ORDER BY last_seen_at DESC LIMIT 100').all(ctx.user.id);
    return { sessions: rows.map((r) => ({ id: sessionPublicId(r.token_hash), client: r.client || 'web', device: deviceLabel(r.user_agent || '', r.client || clientOf(r.user_agent || '')), createdAt: r.created_at, lastSeenAt: r.last_seen_at, current: r.token_hash === ctx.userSession.hash })) };
  }, { user: true });
  // sign one other device out (this device signs out with /api/logout)
  router.add('DELETE', '/api/me/sessions/:id', async (ctx) => {
    const id = String(ctx.params.id || '');
    if (!/^[0-9a-f]{16}$/.test(id)) throw new HttpError(404, 'That device is not signed in.');
    if (sessionPublicId(ctx.userSession.hash) === id) throw bad('Use "Sign out" to sign out of this device.');
    const rows = await getDb().prepare('SELECT token_hash FROM user_sessions WHERE user_id = ? AND substr(token_hash, 1, 16) = ?').all(ctx.user.id, id);
    if (!rows.length) throw new HttpError(404, 'That device is not signed in.');
    for (const r of rows) { await leavePresence(r.token_hash); await destroySessionHash(r.token_hash); }
    return { ok: true, signedOut: rows.length };
  }, { user: true });
  // sign out everywhere else (lost phone, shared computer)
  router.add('POST', '/api/me/sessions/sign-out-others', async (ctx) => {
    const r = await destroyUserSessions(ctx.user.id, ctx.userSession.hash);
    return { ok: true, signedOut: r.changes };
  }, { user: true });

  router.add('POST', '/api/me/password', async (ctx) => {
    const { current, next } = await ctx.json();
    const row = await getDb().prepare('SELECT password_hash FROM users WHERE id = ?').get(ctx.user.id);
    if (typeof current !== 'string' || !verifyPassword(current, row.password_hash)) throw new HttpError(403, 'Your current password is incorrect.');
    const problems = playerPasswordProblems(next, ctx.user.username);
    if (problems.length) throw bad('The new password is not strong enough.', problems);
    await getDb().prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), ctx.user.id);
    await destroyUserSessions(ctx.user.id, ctx.userSession.hash);
    return { ok: true };
  }, { user: true });

  // Puzzle rating: Elo against the difficulty of the puzzle (level 1–8). Solved first try = win, solved with help = half, failed = loss.
  router.add('POST', '/api/me/puzzle-result', async (ctx) => {
    if (!rateLimit('pz:' + ctx.user.id, 60, 60000)) throw new HttpError(429, 'Slow down.');
    const { level, ok, firstTry } = await ctx.json();
    const lv = Math.round(+level);
    if (!(lv >= 1 && lv <= 8) || typeof ok !== 'boolean') throw bad('Send the puzzle level (1–8) and whether it was solved.');
    const score = ok ? (firstTry === true ? 1 : 0.5) : 0;
    const d = getDb();
    const cur = (await d.prepare("SELECT * FROM ratings WHERE user_id = ? AND category = 'puzzle'").get(ctx.user.id)) || { rating: 1200, games: 0, wins: 0, losses: 0, draws: 0, peak: 1200 };
    const diff = 600 + lv * 260;
    const k = cur.games < 30 ? 32 : 16;
    const next = cur.rating + k * (score - 1 / (1 + 10 ** ((diff - cur.rating) / 400)));
    await d.prepare(`INSERT INTO ratings(user_id, category, rating, games, wins, losses, draws, peak, updated_at) VALUES (?,'puzzle',?,?,?,?,?,?,?)
      ON CONFLICT(user_id, category) DO UPDATE SET rating = excluded.rating, games = excluded.games, wins = excluded.wins, losses = excluded.losses, draws = excluded.draws, peak = excluded.peak, updated_at = excluded.updated_at`)
      .run(ctx.user.id, next, cur.games + 1, cur.wins + (score === 1 ? 1 : 0), cur.losses + (score === 0 ? 1 : 0), cur.draws + (score === 0.5 ? 1 : 0), Math.max(cur.peak, next), now());
    return { rating: Math.round(next) };
  }, { user: true });

  // Learning progress of the browser (lessons, puzzles, achievements …) is kept with the account so it follows the player to other devices.
  router.add('GET', '/api/me/progress', async (ctx) => {
    const r = await getDb().prepare('SELECT data, updated_at, version FROM user_progress WHERE user_id = ?').get(ctx.user.id);
    return r ? { data: JSON.parse(r.data), updatedAt: r.updated_at, version: r.version } : { data: null, updatedAt: null, version: 0 };
  }, { user: true });
  // An upload is merged into the stored copy (js/sync-merge.js), never written over it: two devices that save at the
  // same moment both keep their changes. The write is guarded by the version, and retried with the newer copy if
  // another device saved in between. The answer is the merged result, so the device can take what others added.
  router.add('PUT', '/api/me/progress', async (ctx) => {
    const body = await ctx.json(256 * 1024);
    if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) throw bad('Send the progress object as "data".');
    if (JSON.stringify(body.data).length > 200 * 1024) throw new HttpError(413, 'Progress data is too large.');
    const incoming = Object.fromEntries(SYNC_KEYS.filter((k) => k in body.data).map((k) => [k, body.data[k]]));
    const d = getDb();
    for (let attempt = 0; attempt < 5; attempt++) {
      const cur = await d.prepare('SELECT data, version FROM user_progress WHERE user_id = ?').get(ctx.user.id);
      const merged = cur ? mergeProgress(JSON.parse(cur.data), incoming) : incoming;
      const text = JSON.stringify(merged);
      if (text.length > 200 * 1024) throw new HttpError(413, 'Progress data is too large.');
      const ts = now();
      const r = cur
        ? await d.prepare('UPDATE user_progress SET data = ?, updated_at = ?, version = version + 1 WHERE user_id = ? AND version = ?').run(text, ts, ctx.user.id, cur.version)
        : await d.prepare('INSERT INTO user_progress(user_id, data, updated_at, version) VALUES (?,?,?,1) ON CONFLICT(user_id) DO NOTHING').run(ctx.user.id, text, ts);
      if (r.changes === 1) return { ok: true, data: merged, updatedAt: ts, version: cur ? cur.version + 1 : 1 };
    }
    throw new HttpError(409, 'Your progress is being saved from another device. Try again.');
  }, { user: true, maxBody: 256 * 1024 });

  // "Restore standard board": the theme occurrence this player switched off (see occurrenceKey in site-themes.mjs).
  // Only this player's own view changes; the next season or holiday has another key and is shown again.
  router.add('GET', '/api/me/theme-pref', async (ctx) => {
    const r = await getDb().prepare('SELECT theme_standard_for FROM users WHERE id = ?').get(ctx.user.id);
    return { standardFor: r?.theme_standard_for || null };
  }, { user: true });
  router.add('PUT', '/api/me/theme-pref', async (ctx) => {
    const b = await ctx.json();
    const v = b.standardFor ?? null;
    if (v !== null && (typeof v !== 'string' || !/^[a-z0-9-]{1,60}@(\d{4}-\d{2}-\d{2}|manual)$/.test(v))) throw bad('Unknown theme.');
    await getDb().prepare('UPDATE users SET theme_standard_for = ? WHERE id = ?').run(v, ctx.user.id);
    return { standardFor: v };
  }, { user: true });
}
