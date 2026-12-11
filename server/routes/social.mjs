// Presence heartbeat, the online-players list, game invitations and notifications (player side).
import { getDb } from '../db.mjs';
import { HttpError, bad } from '../http.mjs';
import { rateLimit } from '../security.mjs';
import * as S from '../social.mjs';

const userByName = async (name) => {
  const u = await getDb().prepare('SELECT * FROM users WHERE username = ?').get(String(name || ''));
  if (!u || u.banned) throw new HttpError(404, 'Player not found.');
  return u;
};
const notMuted = (ctx) => { if (ctx.user.muted) throw new HttpError(403, 'Your account is muted by a moderator.'); };

export function register(router) {
  // The page's heartbeat (every ~25 s while it is open and in use). Answers with what is new for the player, so a host
  // without WebSockets still delivers invitations and friend requests within seconds.
  router.add('POST', '/api/presence', async (ctx) => {
    if (!rateLimit('hb:' + ctx.userSession.hash, 40, 60000)) throw new HttpError(429, 'Slow down.');
    const b = await ctx.json(4096);
    await S.heartbeat(ctx.user.id, ctx.userSession.hash, typeof b.activity === 'string' ? b.activity : 'browsing');
    const after = Math.max(0, parseInt(b.after, 10) || 0);
    const d = getDb();
    const fr = (await d.prepare("SELECT count(*) n FROM friendships WHERE addressee_id = ? AND status = 'pending'").get(ctx.user.id)).n;
    const { incoming, outgoing } = await S.invitesOf(ctx.user.id);
    return { ok: true, ttl: S.PRESENCE_TTL_MS, friendRequests: fr, invites: incoming, outgoing, unread: await S.unreadCount(ctx.user.id), items: await S.notificationsOf(ctx.user.id, { after, limit: 20 }) };
  }, { user: true, maxBody: 4096 });
  // Closing the last tab, signing out or going idle: this session is offline at once (other sessions stay online).
  router.add('POST', '/api/presence/offline', async (ctx) => { await S.leavePresence(ctx.userSession.hash); return { ok: true }; }, { user: true });

  router.add('GET', '/api/players/online', async (ctx) => {
    const players = await S.onlinePlayers(ctx.user);
    return { players, count: players.length };
  }, { user: true });

  // ---------------------------------------------------------------- game invitations
  router.add('POST', '/api/invites', async (ctx) => {
    notMuted(ctx);
    if (!rateLimit('inv:' + ctx.user.id, 20, 600000)) throw new HttpError(429, 'Too many invitations. Try again later.');
    const b = await ctx.json();
    if (typeof b.username !== 'string') throw bad('Choose a player.');
    const other = await userByName(b.username);
    return { status: 201, body: await S.sendInvite(ctx.user, other, { base: b.base, inc: b.inc, color: b.color }) };
  }, { user: true });
  router.add('GET', '/api/invites', async (ctx) => S.invitesOf(ctx.user.id), { user: true });
  router.add('GET', '/api/invites/:id', async (ctx) => S.getInvite(ctx.params.id, ctx.user.id), { user: true });
  router.add('POST', '/api/invites/:id/accept', async (ctx) => S.acceptInvite(ctx.params.id, ctx.user), { user: true });
  router.add('POST', '/api/invites/:id/decline', async (ctx) => S.declineInvite(ctx.params.id, ctx.user), { user: true });
  router.add('POST', '/api/invites/:id/cancel', async (ctx) => S.cancelInvite(ctx.params.id, ctx.user), { user: true });

  // ---------------------------------------------------------------- notifications
  router.add('GET', '/api/notifications', async (ctx) => ({ items: await S.notificationsOf(ctx.user.id, { limit: 40 }), unread: await S.unreadCount(ctx.user.id) }), { user: true });
  router.add('POST', '/api/notifications/read', async (ctx) => {
    const b = await ctx.json();
    const upTo = Math.max(0, parseInt(b.upTo, 10) || 0);
    await S.markRead(ctx.user.id, upTo || Number.MAX_SAFE_INTEGER);
    return { ok: true, unread: await S.unreadCount(ctx.user.id) };
  }, { user: true });
}
