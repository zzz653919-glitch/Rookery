// Presence (who is online), game invitations and notifications.
// Everything is stored in the database, so it works the same on a long-running server (where the WebSocket pushes a
// "something changed" signal at once) and on serverless hosts (where the page's heartbeat fetches the news).
import { pushTo } from './push.mjs';
import { randomBytes } from 'node:crypto';
import { getDb, tx, now } from './db.mjs';
import { HttpError, bad } from './http.mjs';
import { publicUser, sameWorld } from './accounts.mjs';
import { categoryOf } from './rating.mjs';
import * as G from './games.mjs';

// (the environment variables only exist so the tests need not wait minutes)
export const PRESENCE_TTL_MS = +(process.env.ROOKERY_PRESENCE_TTL_MS || 70 * 1000); // online while the heartbeat (every ~25 s) keeps arriving
export const INVITE_TTL_MS = +(process.env.ROOKERY_INVITE_TTL_MS || 2 * 60 * 1000); // an unanswered game invitation expires after two minutes
export const MAX_OPEN_INVITES = 3;             // pending invitations one player may have sent at the same time
export const ACTIVITIES = ['browsing', 'playing', 'watching', 'puzzles', 'learning', 'analysis', 'tournament'];
const ms = () => Date.now();
const newId = () => randomBytes(9).toString('base64url');

// ---------------------------------------------------------------- presence
// One row per browser session (the cookie's hash), so several tabs or devices of one player count once and one closed
// tab does not take the player offline while another is still open.
export async function heartbeat(userId, sessionHash, activity) {
  const act = ACTIVITIES.includes(activity) ? activity : 'browsing';
  const d = getDb(), t = ms();
  await d.prepare('INSERT INTO presence(session_hash, user_id, activity, seen_at) VALUES (?,?,?,?) ON CONFLICT(session_hash) DO UPDATE SET user_id = excluded.user_id, activity = excluded.activity, seen_at = excluded.seen_at')
    .run(sessionHash, userId, act, t);
  // keep the table small: drop sessions that have been silent for a while (cheap, indexed)
  if (Math.random() < 0.1) await d.prepare('DELETE FROM presence WHERE seen_at < ?').run(t - 10 * PRESENCE_TTL_MS);
}
export const leavePresence = (sessionHash) => getDb().prepare('DELETE FROM presence WHERE session_hash = ?').run(sessionHash);
export const leaveAllPresence = (userId) => getDb().prepare('DELETE FROM presence WHERE user_id = ?').run(userId);

// The ids (of `ids`, or of everybody) that are online right now.
export async function onlineSet(ids = null) {
  const since = ms() - PRESENCE_TTL_MS;
  if (ids && !ids.length) return new Set();
  const rows = ids
    ? await getDb().prepare(`SELECT DISTINCT user_id FROM presence WHERE seen_at > ? AND user_id IN (${ids.map(() => '?').join(',')})`).all(since, ...ids)
    : await getDb().prepare('SELECT DISTINCT user_id FROM presence WHERE seen_at > ?').all(since);
  return new Set(rows.map((r) => r.user_id));
}
export const isOnline = async (userId) => (await onlineSet([userId])).has(userId);

// Online players for the Friends page: avatar, name, blitz rating, what they are doing, and how they relate to `me`.
export async function onlinePlayers(me, limit = 100) {
  const d = getDb(), since = ms() - PRESENCE_TTL_MS;
  const rows = await d.prepare(`SELECT u.*, max(p.seen_at) AS seen, (SELECT activity FROM presence p2 WHERE p2.user_id = u.id ORDER BY p2.seen_at DESC LIMIT 1) AS act,
      (SELECT rating FROM ratings r WHERE r.user_id = u.id AND r.category = 'blitz') AS blitz
    FROM presence p JOIN users u ON u.id = p.user_id WHERE p.seen_at > ? AND u.banned = 0 AND u.id != ? AND u.is_test = ? GROUP BY u.id ORDER BY blitz DESC, u.username LIMIT ?`).all(since, me.id, me.is_test ? 1 : 0, limit);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id), qs = ids.map(() => '?').join(',');
  const rel = await d.prepare(`SELECT * FROM friendships WHERE (requester_id = ? AND addressee_id IN (${qs})) OR (addressee_id = ? AND requester_id IN (${qs}))`).all(me.id, ...ids, me.id, ...ids);
  const playing = new Set((await d.prepare(`SELECT white_id, black_id FROM games WHERE status = 'active' AND (white_id IN (${qs}) OR black_id IN (${qs}))`).all(...ids, ...ids)).flatMap((g) => [g.white_id, g.black_id]));
  const invites = await d.prepare(`SELECT id, from_id, to_id FROM game_invites WHERE status = 'pending' AND expires_at > ? AND ((from_id = ? AND to_id IN (${qs})) OR (to_id = ? AND from_id IN (${qs})))`).all(now(), me.id, ...ids, me.id, ...ids);
  return rows.map((u) => {
    const f = rel.find((r) => r.requester_id === u.id || r.addressee_id === u.id);
    const friend = !f ? 'none' : f.status === 'accepted' ? 'friends' : f.requester_id === me.id ? 'sent' : 'received';
    const inv = invites.find((i) => i.from_id === u.id || i.to_id === u.id);
    return {
      ...publicUser(u), online: true, rating: Math.round(u.blitz ?? 1200),
      activity: playing.has(u.id) ? 'playing' : (ACTIVITIES.includes(u.act) ? u.act : 'browsing'),
      friend, invite: inv ? { id: inv.id, direction: inv.from_id === me.id ? 'sent' : 'received' } : null,
    };
  });
}

// ---------------------------------------------------------------- notifications
export const NOTIFICATION_KINDS = ['friend-request', 'friend-accepted', 'friend-declined', 'invite', 'invite-accepted', 'invite-declined', 'invite-expired', 'invite-cancelled',
  'rank-1', 'rank-top3', 'rank-top10', 'rank-top', 'rank-regained', 'rank-lost'];
export async function notify(userId, kind, actorId, { ref = null, data = null } = {}) {
  const r = await getDb().prepare('INSERT INTO notifications(user_id, kind, actor_id, ref, data, created_at) VALUES (?,?,?,?,?,?)')
    .run(userId, kind, actorId, ref, data ? JSON.stringify(data) : null, now());
  G.events.emit('notify', userId, { kind, id: Number(r.lastInsertRowid) }); // open WebSockets fetch the news at once
  const link = PUSH_LINKS[kind];
  // leaderboard notices have no other player: their text names the place instead
  if (link) await pushTo(userId, kind, { resolve: async () => { const name = actorId ? (await getDb().prepare('SELECT username FROM users WHERE id = ?').get(actorId))?.username || '' : String(data?.rank ?? '–'); return { name, url: link(name, data) }; } });
}
// the notifications that also go to the player's phone / computer (if they switched them on), and the page they open
const PUSH_LINKS = {
  'friend-request': () => '/friends',
  'friend-accepted': (name) => `/profile/${encodeURIComponent(name)}`,
  invite: () => '/play',
  'invite-accepted': (_n, data) => (data?.gameId ? `/game/${data.gameId}` : '/play'),
  ...Object.fromEntries(['rank-1', 'rank-top3', 'rank-top10', 'rank-top', 'rank-regained', 'rank-lost'].map((k) => [k, () => '/leaderboard'])),
};

const notificationView = (n) => {
  let data = null; try { data = n.data ? JSON.parse(n.data) : null; } catch { /* ignore a damaged value */ }
  return { id: n.id, kind: n.kind, ref: n.ref, data, createdAt: n.created_at, read: !!n.read_at, actor: n.actor_username ? publicUser({ id: n.actor_id, username: n.actor_username, avatar: n.actor_avatar, avatar_version: n.actor_avatar_version, country: n.actor_country, frame_on: n.actor_frame }) : null };
};
export async function notificationsOf(userId, { after = 0, limit = 30 } = {}) {
  const rows = await getDb().prepare(`SELECT n.*, u.username AS actor_username, u.avatar AS actor_avatar, u.avatar_version AS actor_avatar_version, u.country AS actor_country, u.frame_on AS actor_frame
    FROM notifications n LEFT JOIN users u ON u.id = n.actor_id WHERE n.user_id = ? AND n.id > ? ORDER BY n.id DESC LIMIT ?`).all(userId, after, limit);
  return rows.map(notificationView);
}
export async function unreadCount(userId) { return (await getDb().prepare('SELECT count(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL').get(userId)).n; }
export const markRead = (userId, upTo) => getDb().prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND id <= ? AND read_at IS NULL').run(now(), userId, upTo);

// ---------------------------------------------------------------- game invitations
// Pending invitations whose time is up become 'expired' (the sender is told). Runs before every read, so no timer is needed.
export async function expireInvites() {
  const d = getDb();
  const stale = await d.prepare("SELECT * FROM game_invites WHERE status = 'pending' AND expires_at <= ?").all(now());
  for (const inv of stale) {
    const r = await d.prepare("UPDATE game_invites SET status = 'expired', responded_at = ? WHERE id = ? AND status = 'pending'").run(now(), inv.id);
    if (r.changes) await notify(inv.from_id, 'invite-expired', inv.to_id, { ref: inv.id });
  }
}

export async function inviteView(inv) {
  const d = getDb();
  const user = async (id) => { const u = await d.prepare('SELECT * FROM users WHERE id = ?').get(id); return u ? publicUser(u) : { id, username: 'deleted' }; };
  return {
    id: inv.id, status: inv.status, gameId: inv.game_id, base: inv.base_ms / 1000, inc: inv.inc_ms / 1000, color: inv.color,
    category: categoryOf(inv.base_ms, inv.inc_ms), createdAt: inv.created_at, expiresAt: inv.expires_at, msLeft: Math.max(0, Date.parse(inv.expires_at) - Date.now()),
    from: await user(inv.from_id), to: await user(inv.to_id),
  };
}

export async function sendInvite(me, other, { base, inc, color }) {
  if (other.id === me.id) throw bad('You cannot invite yourself.');
  sameWorld(me, other);
  const tc = G.checkTimeControl(base, inc);
  const col = ['w', 'b', 'random'].includes(color) ? color : 'random';
  if (!(await isOnline(other.id))) throw new HttpError(409, 'This player is offline now.');
  await expireInvites();
  const id = newId();
  await tx(async (db) => {
    const open = await db.prepare("SELECT * FROM game_invites WHERE status = 'pending' AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))").get(me.id, other.id, other.id, me.id);
    if (open) throw new HttpError(409, open.from_id === me.id ? 'You have already invited this player. Wait for the answer.' : 'This player has already invited you. Answer their invitation.');
    const mine = await db.prepare("SELECT count(*) n FROM game_invites WHERE from_id = ? AND status = 'pending'").get(me.id);
    if (mine.n >= MAX_OPEN_INVITES) throw new HttpError(429, 'You have several invitations waiting for an answer. Wait for them or cancel one.');
    await db.prepare('INSERT INTO game_invites(id, from_id, to_id, base_ms, inc_ms, color, status, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id, me.id, other.id, tc.base_ms, tc.inc_ms, col, 'pending', now(), new Date(ms() + INVITE_TTL_MS).toISOString());
  });
  await notify(other.id, 'invite', me.id, { ref: id, data: { base: tc.base_ms / 1000, inc: tc.inc_ms / 1000 } });
  return inviteView(await getDb().prepare('SELECT * FROM game_invites WHERE id = ?').get(id));
}

async function openInvite(id, userId, role) {
  await expireInvites();
  const inv = await getDb().prepare('SELECT * FROM game_invites WHERE id = ?').get(String(id || ''));
  if (!inv || inv[role] !== userId) throw new HttpError(404, 'Invitation not found.');
  return inv;
}

export async function getInvite(id, userId) {
  await expireInvites();
  const inv = await getDb().prepare('SELECT * FROM game_invites WHERE id = ?').get(String(id || ''));
  if (!inv || (inv.from_id !== userId && inv.to_id !== userId)) throw new HttpError(404, 'Invitation not found.');
  return inviteView(inv);
}

// Accepting creates the game (only now) and tells the sender where it is.
export async function acceptInvite(id, me) {
  const inv = await openInvite(id, me.id, 'to_id');
  if (inv.status !== 'pending') throw new HttpError(409, inv.status === 'expired' ? 'This invitation has expired.' : 'This invitation is no longer open.');
  const claim = await getDb().prepare("UPDATE game_invites SET status = 'accepting' WHERE id = ? AND status = 'pending'").run(inv.id);
  if (!claim.changes) throw new HttpError(409, 'This invitation is no longer open.');
  let gameId;
  try { gameId = await G.createInvitedGame(inv.from_id, inv.to_id, { base_ms: inv.base_ms, inc_ms: inv.inc_ms }, inv.color); }
  catch (e) { await getDb().prepare("UPDATE game_invites SET status = 'pending' WHERE id = ? AND status = 'accepting'").run(inv.id); throw e; }
  await getDb().prepare("UPDATE game_invites SET status = 'accepted', game_id = ?, responded_at = ? WHERE id = ?").run(gameId, now(), inv.id);
  await notify(inv.from_id, 'invite-accepted', me.id, { ref: inv.id, data: { gameId } });
  return { gameId, invite: await inviteView({ ...inv, status: 'accepted', game_id: gameId }) };
}
export async function declineInvite(id, me) {
  const inv = await openInvite(id, me.id, 'to_id');
  const r = await getDb().prepare("UPDATE game_invites SET status = 'declined', responded_at = ? WHERE id = ? AND status = 'pending'").run(now(), inv.id);
  if (r.changes) await notify(inv.from_id, 'invite-declined', me.id, { ref: inv.id });
  return inviteView({ ...inv, status: r.changes ? 'declined' : inv.status });
}
export async function cancelInvite(id, me) {
  const inv = await openInvite(id, me.id, 'from_id');
  const r = await getDb().prepare("UPDATE game_invites SET status = 'cancelled', responded_at = ? WHERE id = ? AND status = 'pending'").run(now(), inv.id);
  if (r.changes) await notify(inv.to_id, 'invite-cancelled', me.id, { ref: inv.id });
  return inviteView({ ...inv, status: r.changes ? 'cancelled' : inv.status });
}
export async function invitesOf(userId) {
  await expireInvites();
  const d = getDb();
  const incoming = await d.prepare("SELECT * FROM game_invites WHERE to_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 20").all(userId);
  const outgoing = await d.prepare("SELECT * FROM game_invites WHERE from_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 20").all(userId);
  return { incoming: await Promise.all(incoming.map(inviteView)), outgoing: await Promise.all(outgoing.map(inviteView)) };
}
