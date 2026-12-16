// Profile frames, Chess Profile 2.0, the global leaderboards and the Game Library (player side), plus the admin's
// frame conditions. Every route checks who is asking on the server: players change only their own frame, privacy,
// notes and favourites; frame unlocks are never taken from the request.
import { getDb, tx, now } from '../db.mjs';
import { HttpError, bad } from '../http.mjs';
import { rateLimit, audit } from '../security.mjs';
import { publicUser, isTestUser } from '../accounts.mjs';
import { isOnline } from '../social.mjs';
import * as G from '../games.mjs';
import { framesFor, chooseFrame, catalog, syncRankFrames, syncSeasonFrames, refreshShown, rankBands } from '../frames.mjs';
import { profileOf, leaderboard, BOARDS, libraryList, libraryGame, setNote, setFavorite, cleanPrivacy, privacyOf } from '../profiles.mjs';

const userByName = async (name, viewer) => {
  const u = await getDb().prepare('SELECT * FROM users WHERE username = ?').get(String(name || ''));
  if (!u || (isTestUser(u) && !isTestUser(viewer))) throw new HttpError(404, 'Player not found.');
  return u;
};
const gameId = (id) => { if (!/^[a-z0-9]{8}$/.test(id || '')) throw new HttpError(404, 'Game not found.'); return id; };
const slow = (ctx, key, n = 30, ms = 60000) => { if (!rateLimit(key + ':' + (ctx.user?.id || ctx.ip), n, ms)) throw new HttpError(429, 'Slow down.'); };

export function register(router) {
  // a finished rated game can move players on the leaderboard: rank frames follow (also checked on every look)
  G.events.on('finished', () => { syncRankFrames().catch(() => {}); });
  // seasons and holidays start and end with the calendar: players showing a seasonal frame follow within the hour
  setInterval(() => { syncSeasonFrames().catch(() => {}); }, 30 * 60e3).unref?.();

  // ---------------------------------------------------------------- frames
  router.add('GET', '/api/frames', async (ctx) => framesFor(ctx.user.id), { user: true });
  router.add('PUT', '/api/me/frame', async (ctx) => {
    slow(ctx, 'frame');
    const { frame } = await ctx.json(1024);
    const chosen = await chooseFrame(ctx.user.id, frame ?? null);
    return { frame: chosen };
  }, { user: true });

  // ---------------------------------------------------------------- profile 2.0 and privacy
  router.add('GET', '/api/users/:name/profile', async (ctx) => {
    const u = await userByName(ctx.params.name, ctx.user);
    if (u.banned && ctx.user?.id !== u.id) throw new HttpError(404, 'Player not found.');
    const fresh = await getDb().prepare('SELECT * FROM users WHERE id = ?').get(u.id); // frame_on may have just changed
    const [online, profile] = await Promise.all([isOnline(u.id), profileOf(fresh, ctx.user)]);
    return { user: { ...publicUser(fresh), online }, ...profile };
  }, { userOptional: true });
  router.add('GET', '/api/me/privacy', async (ctx) => ({ privacy: privacyOf(ctx.user) }), { user: true });
  router.add('PUT', '/api/me/privacy', async (ctx) => {
    const privacy = cleanPrivacy(await ctx.json(2048));
    await getDb().prepare('UPDATE users SET privacy = ? WHERE id = ?').run(JSON.stringify(privacy), ctx.user.id);
    return { privacy };
  }, { user: true });

  // ---------------------------------------------------------------- leaderboards
  router.add('GET', '/api/leaderboards/:board', async (ctx) => {
    if (!BOARDS.includes(ctx.params.board)) throw new HttpError(404, 'Unknown leaderboard.');
    return leaderboard(ctx.params.board, { page: parseInt(ctx.query.page, 10) || 1, q: ctx.query.q || '', viewer: ctx.user });
  }, { userOptional: true });

  // ---------------------------------------------------------------- game library
  router.add('GET', '/api/library', async (ctx) => libraryList(ctx.user.id, ctx.query), { user: true });
  router.add('GET', '/api/library/:id', async (ctx) => libraryGame(gameId(ctx.params.id), ctx.user), { userOptional: true });
  router.add('PUT', '/api/library/:id/note', async (ctx) => {
    slow(ctx, 'note', 60);
    const { note } = await ctx.json(8 * 1024);
    return { note: await setNote(gameId(ctx.params.id), ctx.user.id, note) };
  }, { user: true });
  router.add('POST', '/api/library/:id/favorite', async (ctx) => ({ fav: await setFavorite(gameId(ctx.params.id), ctx.user.id, true) }), { user: true });
  router.add('DELETE', '/api/library/:id/favorite', async (ctx) => ({ fav: await setFavorite(gameId(ctx.params.id), ctx.user.id, false) }), { user: true });

  // ---------------------------------------------------------------- admin: frame conditions and the unlock log
  const adminFrame = (f, holders) => ({ id: f.id, name: f.name, tier: f.tier, kind: f.kind, animated: !!f.animated, enabled: !!f.enabled, sort: f.sort,
    minRating: f.min_rating, maxRank: f.max_rank, minGames: f.min_games, minOpponents: f.min_opponents, special: f.special, goal: f.goal, updatedAt: f.updated_at, ...(holders ? { holders } : {}) });
  router.add('GET', '/api/admin/frames', async () => {
    const frames = await catalog({ all: true });
    const holders = Object.fromEntries((await getDb().prepare('SELECT frame_id, sum(active) active, count(*) total FROM user_frames GROUP BY frame_id').all()).map((r) => [r.frame_id, { active: r.active, total: r.total }]));
    const bands = rankBands(frames);
    return { frames: frames.map((f) => ({ ...adminFrame(f, holders[f.id] || { active: 0, total: 0 }), minRank: bands.find((b) => b.id === f.id)?.lo ?? null })) };
  }, { auth: true, perm: 'settings:read' });
  router.add('PUT', '/api/admin/frames/:id', async (ctx) => {
    const d = getDb();
    const f = await d.prepare('SELECT * FROM frames WHERE id = ?').get(ctx.params.id);
    if (!f) throw new HttpError(404, 'Unknown frame.');
    const b = await ctx.json(4096);
    const int = (v, lo, hi, name) => { if (v === undefined) return undefined; const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw bad(`${name} must be a whole number from ${lo} to ${hi}.`); return n; };
    const next = {
      name: b.name === undefined ? f.name : String(b.name).trim().slice(0, 60) || f.name,
      enabled: b.enabled === undefined ? f.enabled : b.enabled ? 1 : 0,
      min_rating: f.kind === 'rating' ? int(b.minRating, 0, 3500, 'Rating') ?? f.min_rating : f.min_rating,
      max_rank: f.kind === 'rank' ? int(b.maxRank, 1, 1000, 'Rank') ?? f.max_rank : f.max_rank,
      min_games: int(b.minGames, 0, 10000, 'Games') ?? f.min_games,
      min_opponents: f.kind === 'rank' ? int(b.minOpponents, 0, 1000, 'Opponents') ?? f.min_opponents : f.min_opponents,
      goal: f.kind === 'special' ? int(b.goal, 1, 100000, 'Goal') ?? f.goal : f.goal,
    };
    await tx(async (db) => {
      await db.prepare('UPDATE frames SET name = ?, enabled = ?, min_rating = ?, max_rank = ?, min_games = ?, min_opponents = ?, goal = ?, updated_at = ? WHERE id = ?')
        .run(next.name, next.enabled, next.min_rating, next.max_rank, next.min_games, next.min_opponents, next.goal, now(), f.id);
      if (next.enabled !== f.enabled) await refreshShown(db, (await db.prepare('SELECT id FROM users WHERE frame = ?').all(f.id)).map((r) => r.id));
    });
    if (f.kind === 'rank') await syncRankFrames({ force: true });
    await audit(ctx, 'frames.update', 'frame', f.id, { before: { enabled: f.enabled, min_rating: f.min_rating, max_rank: f.max_rank, min_games: f.min_games, min_opponents: f.min_opponents, goal: f.goal }, after: next });
    return { frame: adminFrame(await d.prepare('SELECT * FROM frames WHERE id = ?').get(f.id)) };
  }, { auth: true, perm: 'settings:write' });
  router.add('GET', '/api/admin/frames/events', async () => {
    const rows = await getDb().prepare('SELECT e.*, u.username FROM frame_events e LEFT JOIN users u ON u.id = e.user_id ORDER BY e.id DESC LIMIT 200').all();
    return { events: rows.map((e) => ({ id: e.id, username: e.username || 'deleted', frame: e.frame_id, action: e.action, detail: e.detail ? JSON.parse(e.detail) : null, at: e.created_at })) };
  }, { auth: true, perm: 'settings:read' });
}
