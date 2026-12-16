// Friends, challenges, game chat, news, tournaments and reports (player side).
import { pushTo } from '../push.mjs';
import { getDb, tx, now } from '../db.mjs';
import { HttpError, bad } from '../http.mjs';
import { rateLimit } from '../security.mjs';
import { publicUser, sameWorld, isTestUser } from '../accounts.mjs';
import { categoryOf } from '../rating.mjs';
import * as G from '../games.mjs';
import { builtinList, builtinGet, SCHEDULE } from '../editorial.mjs';
import * as S from '../social.mjs';

const userByName = async (name) => { const u = await getDb().prepare('SELECT * FROM users WHERE username = ?').get(String(name || '')); if (!u || u.banned) throw new HttpError(404, 'Player not found.'); return u; };
// A player card; `online` comes from the server's presence data (server/social.mjs), never from the browser.
const chatUser = (u) => { const p = publicUser(u); return { username: p.username, avatar: p.avatar, avatarUrl: p.avatarUrl, avatarThumb: p.avatarThumb, frame: p.frame }; };
const card = (u, online, rating) => ({ ...publicUser(u), online: online.has(u.id), rating: Math.round(rating ?? 1200) });
const notMuted = (ctx) => { if (ctx.user.muted) throw new HttpError(403, 'Your account is muted by a moderator.'); };

export async function areFriends(a, b) {
  return !!(await getDb().prepare("SELECT 1 FROM friendships WHERE status = 'accepted' AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))").get(a, b, b, a));
}
const notify = (userId, payload) => G.events.emit('notify', userId, payload);
const friendship = (a, b) => getDb().prepare('SELECT * FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)').get(a, b, b, a);

// ---- tournament scoring: win 2, draw 1, loss 0; points double while the player is on a winning streak of 2+
export async function tournamentState(t) {
  const n = Date.now(), s = Date.parse(t.starts_at), e = Date.parse(t.ends_at);
  return t.status === 'cancelled' ? 'cancelled' : n < s ? 'upcoming' : n < e ? 'running' : 'finished';
}
G.events.on('finished', async (row) => {
  try {
    if (!row.tournament_id || row.status !== 'finished') return;
    const res = row.result;
    for (const [uid, color] of [[row.white_id, 'w'], [row.black_id, 'b']]) {
      if (!uid) continue;
      const win = res === (color === 'w' ? '1-0' : '0-1'), draw = res === '1/2-1/2';
      await tx(async (db) => {
        const p = await db.prepare('SELECT * FROM tournament_players WHERE tournament_id = ? AND user_id = ?').get(row.tournament_id, uid);
        if (!p) return;
        const base = win ? 2 : draw ? 1 : 0;
        const pts = (p.streak >= 2 && base > 0) ? base * 2 : base;
        await db.prepare('UPDATE tournament_players SET score = score + ?, games = games + 1, wins = wins + ?, draws = draws + ?, losses = losses + ?, streak = ? WHERE tournament_id = ? AND user_id = ?')
          .run(pts, win ? 1 : 0, draw ? 1 : 0, !win && !draw ? 1 : 0, win ? p.streak + 1 : 0, row.tournament_id, uid);
      });
    }
  } catch (e) { console.error('[tournament] ' + e.message); }
});

export function register(router) {
  // ---------------------------------------------------------------- friends
  router.add('GET', '/api/friends', async (ctx) => {
    const d = getDb(), me = ctx.user.id;
    const rows = await d.prepare(`SELECT f.*, ur.username AS rname, ua.username AS aname FROM friendships f JOIN users ur ON ur.id = f.requester_id JOIN users ua ON ua.id = f.addressee_id WHERE f.requester_id = ? OR f.addressee_id = ?`).all(me, me);
    const out = { friends: [], incoming: [], outgoing: [] };
    const online = await S.onlineSet(rows.map((r) => (r.requester_id === me ? r.addressee_id : r.requester_id)));
    for (const r of rows) {
      const otherId = r.requester_id === me ? r.addressee_id : r.requester_id;
      const u = await d.prepare("SELECT u.*, (SELECT rating FROM ratings WHERE user_id = u.id AND category = 'blitz') AS blitz FROM users u WHERE u.id = ? AND u.banned = 0").get(otherId);
      if (!u) continue;
      const entry = { ...card(u, online, u.blitz), since: r.created_at };
      if (r.status === 'accepted') out.friends.push(entry); else if (r.requester_id === me) out.outgoing.push(entry); else out.incoming.push(entry);
    }
    out.friends.sort((a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username));
    return out;
  }, { user: true });

  router.add('POST', '/api/friends/request', async (ctx) => {
    notMuted(ctx);
    if (!rateLimit('fr:' + ctx.user.id, 20, 3600000)) throw new HttpError(429, 'Too many friend requests. Try again later.');
    const { username } = await ctx.json();
    const other = await userByName(username);
    if (other.id === ctx.user.id) throw bad('You cannot add yourself.');
    sameWorld(ctx.user, other);
    const d = getDb();
    const existing = await d.prepare('SELECT * FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)').get(ctx.user.id, other.id, other.id, ctx.user.id);
    if (existing) {
      if (existing.status === 'accepted') throw new HttpError(409, 'You are already friends.');
      if (existing.requester_id === other.id) { // they asked first: this is a yes
        await d.prepare("UPDATE friendships SET status = 'accepted' WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'").run(other.id, ctx.user.id);
        await S.notify(other.id, 'friend-accepted', ctx.user.id);
        return { status: 'accepted' };
      }
      throw new HttpError(409, 'Friend request already sent.');
    }
    try { await d.prepare("INSERT INTO friendships(requester_id, addressee_id, status, created_at) VALUES (?,?,'pending',?)").run(ctx.user.id, other.id, now()); }
    catch { throw new HttpError(409, 'Friend request already sent.'); } // two clicks at the same moment: the primary key keeps one
    await S.notify(other.id, 'friend-request', ctx.user.id);
    return { status: 'pending' };
  }, { user: true });

  router.add('POST', '/api/friends/accept', async (ctx) => {
    const other = await userByName((await ctx.json()).username);
    const r = await getDb().prepare("UPDATE friendships SET status = 'accepted' WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'").run(other.id, ctx.user.id);
    if (!r.changes) throw new HttpError(404, 'No such friend request.');
    await S.notify(other.id, 'friend-accepted', ctx.user.id);
    return { ok: true, status: 'friends' };
  }, { user: true });
  router.add('POST', '/api/friends/decline', async (ctx) => {
    const other = await userByName((await ctx.json()).username);
    const r = await getDb().prepare("DELETE FROM friendships WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'").run(other.id, ctx.user.id);
    if (r.changes) await S.notify(other.id, 'friend-declined', ctx.user.id);
    return { ok: true, status: 'none' };
  }, { user: true });
  // The sender takes back a request that has not been answered yet.
  router.add('POST', '/api/friends/cancel', async (ctx) => {
    const other = await userByName((await ctx.json()).username);
    const r = await getDb().prepare("DELETE FROM friendships WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'").run(ctx.user.id, other.id);
    if (!r.changes) throw new HttpError(404, 'No such friend request.');
    return { ok: true, status: 'none' };
  }, { user: true });
  // How I relate to one player: none | sent | received | friends
  router.add('GET', '/api/friends/status/:name', async (ctx) => {
    const other = await userByName(ctx.params.name);
    if (other.id === ctx.user.id) return { status: 'self' };
    const f = await friendship(ctx.user.id, other.id);
    return { status: !f ? 'none' : f.status === 'accepted' ? 'friends' : f.requester_id === ctx.user.id ? 'sent' : 'received' };
  }, { user: true });
  router.add('DELETE', '/api/friends/:name', async (ctx) => {
    const other = await userByName(ctx.params.name);
    await getDb().prepare('DELETE FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)').run(ctx.user.id, other.id, other.id, ctx.user.id);
    return { ok: true };
  }, { user: true });

  // ---------------------------------------------------------------- challenges (friends only)
  router.add('POST', '/api/challenges', async (ctx) => {
    notMuted(ctx);
    if (!rateLimit('ch:' + ctx.user.id, 20, 600000)) throw new HttpError(429, 'Too many challenges. Try again later.');
    const b = await ctx.json();
    const other = await userByName(b.username);
    sameWorld(ctx.user, other);
    if (!(await areFriends(ctx.user.id, other.id))) throw new HttpError(403, 'You can only challenge your friends.');
    const id = await G.createRoom(ctx.user, { base: b.base, inc: b.inc, color: b.color });
    await getDb().prepare("INSERT INTO challenges(game_id, from_id, to_id, status, created_at) VALUES (?,?,?,'pending',?)").run(id, ctx.user.id, other.id, now());
    notify(other.id, { kind: 'challenge', gameId: id, from: ctx.user.username });
    await pushTo(other.id, 'challenge', { name: ctx.user.username, url: `/game/${id}` });
    return { status: 201, body: { id } };
  }, { user: true });
  router.add('GET', '/api/challenges', async (ctx) => {
    const rows = await getDb().prepare(`SELECT c.game_id, c.created_at, u.username, g.base_ms, g.inc_ms FROM challenges c JOIN users u ON u.id = c.from_id JOIN games g ON g.id = c.game_id
      WHERE c.to_id = ? AND c.status = 'pending' AND g.status = 'waiting' AND c.created_at > ? ORDER BY c.created_at DESC LIMIT 10`).all(ctx.user.id, new Date(Date.now() - 15 * 60000).toISOString());
    return { challenges: rows.map((r) => ({ gameId: r.game_id, from: r.username, base: r.base_ms / 1000, inc: r.inc_ms / 1000, category: categoryOf(r.base_ms, r.inc_ms), createdAt: r.created_at })) };
  }, { user: true });
  router.add('POST', '/api/challenges/:id/accept', async (ctx) => {
    const c = await getDb().prepare("SELECT * FROM challenges WHERE game_id = ? AND to_id = ? AND status = 'pending'").get(ctx.params.id, ctx.user.id);
    if (!c) throw new HttpError(404, 'This challenge is no longer open.');
    const v = await G.joinRoom(ctx.user, c.game_id);
    await getDb().prepare("UPDATE challenges SET status = 'accepted' WHERE game_id = ?").run(c.game_id);
    return { id: v.id };
  }, { user: true });
  router.add('POST', '/api/challenges/:id/decline', async (ctx) => {
    await getDb().prepare("UPDATE challenges SET status = 'declined' WHERE game_id = ? AND to_id = ? AND status = 'pending'").run(ctx.params.id, ctx.user.id);
    return { ok: true };
  }, { user: true });

  router.add('GET', '/api/me/notifications', async (ctx) => {
    // The page polls this; the reads go out together (one round trip on a hosted database instead of eight).
    // Invites past their time are counted out here and marked expired alongside.
    const d = getDb(), uid = ctx.user.id;
    const after = Math.max(0, parseInt(ctx.query.after, 10) || 0);
    const [fr, ch, act, , inv, unread, items] = await Promise.all([
      d.prepare("SELECT count(*) n FROM friendships WHERE addressee_id = ? AND status = 'pending'").get(uid),
      d.prepare("SELECT count(*) n FROM challenges c JOIN games g ON g.id = c.game_id WHERE c.to_id = ? AND c.status = 'pending' AND g.status = 'waiting'").get(uid),
      d.prepare("SELECT id FROM games WHERE status = 'active' AND (white_id = ? OR black_id = ?) ORDER BY created_at DESC LIMIT 5").all(uid, uid),
      S.expireInvites(),
      d.prepare("SELECT count(*) n FROM game_invites WHERE to_id = ? AND status = 'pending' AND expires_at > ?").get(uid, now()),
      S.unreadCount(uid), S.notificationsOf(uid, { after })]);
    return { friendRequests: fr.n, challenges: ch.n + inv.n, invites: inv.n, activeGames: act.map((g) => g.id), unread, items };
  }, { user: true });

  // ---------------------------------------------------------------- in-game chat (players)
  const chatGame = async (ctx) => {
    const row = await G.loadGame(ctx.params.id);
    if (!row) throw new HttpError(404, 'Game not found.');
    if (!G.colorOf(row, ctx.user.id)) throw new HttpError(403, 'Only the players can use the chat.');
    return row;
  };
  router.add('GET', '/api/games/:id/chat', async (ctx) => {
    await chatGame(ctx);
    // ?after=<id>: only newer messages (the page polls this where the host has no WebSocket, e.g. serverless hosting)
    const after = /^\d{1,15}$/.test(ctx.query.after || '') ? Number(ctx.query.after) : 0;
    const rows = await getDb().prepare('SELECT c.id, c.text, c.ts, c.user_id, u.username, u.avatar, u.avatar_version, u.frame_on FROM game_chat c JOIN users u ON u.id = c.user_id WHERE c.game_id = ? AND c.id > ? ORDER BY c.id DESC LIMIT 100').all(ctx.params.id, after);
    return { messages: rows.reverse().map((m) => ({ id: m.id, text: m.text, ts: m.ts, username: m.username, user: chatUser({ id: m.user_id, ...m }) })) };
  }, { user: true });
  router.add('POST', '/api/games/:id/chat', async (ctx) => {
    notMuted(ctx);
    await chatGame(ctx);
    if (!rateLimit('chat:' + ctx.user.id, 12, 30000)) throw new HttpError(429, 'Slow down.');
    const { text } = await ctx.json();
    const t = typeof text === 'string' ? text.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 200) : '';
    if (!t) throw bad('Write a message.');
    const r = await getDb().prepare('INSERT INTO game_chat(game_id, user_id, text, ts) VALUES (?,?,?,?)').run(ctx.params.id, ctx.user.id, t, now());
    const msg = { id: Number(r.lastInsertRowid), text: t, ts: now(), username: ctx.user.username, user: chatUser(ctx.user) };
    G.events.emit('chat', ctx.params.id, msg);
    return msg;
  }, { user: true });

  // ---------------------------------------------------------------- news (read)
  const langOf = (ctx) => (['uz', 'ru'].includes(ctx.query.lang) ? ctx.query.lang : 'en');
  router.add('GET', '/api/news', async (ctx) => {
    const own = await getDb().prepare("SELECT id, title, summary, author, published_at FROM news WHERE status = 'published' ORDER BY published_at DESC LIMIT 30").all();
    const items = [...own, ...builtinList(langOf(ctx))].sort((a, b) => String(b.published_at).localeCompare(String(a.published_at))).slice(0, 40);
    return { items };
  });
  router.add('GET', '/api/news/:id', async (ctx) => {
    const built = builtinGet(ctx.params.id, langOf(ctx)); if (built) return built;
    const n = await getDb().prepare("SELECT id, title, summary, body, author, published_at FROM news WHERE id = ? AND status = 'published'").get(+ctx.params.id || 0);
    if (!n) throw new HttpError(404, 'Article not found.');
    return n;
  });

  // ---------------------------------------------------------------- tournaments (arena)
  // The card of a tournament without its standings (the list shows many at once).
  const tcard = async (t, count, joined) => ({
    id: t.id, name: t.name, description: t.description, base: t.base_ms / 1000, inc: t.inc_ms / 1000, category: t.category, startsAt: t.starts_at, endsAt: t.ends_at, state: await tournamentState(t), players: count, joined: !!joined,
  });
  const tview = async (t, userId) => {
    const d = getDb();
    const [players, cnt] = await Promise.all([
      d.prepare(`SELECT p.*, u.username, u.avatar, u.avatar_version, u.country, u.frame_on FROM tournament_players p JOIN users u ON u.id = p.user_id WHERE p.tournament_id = ? ORDER BY p.score DESC, p.wins DESC, p.joined_at LIMIT 100`).all(t.id),
      d.prepare('SELECT count(*) n FROM tournament_players WHERE tournament_id = ?').get(t.id)]);
    return {
      ...(await tcard(t, cnt.n, userId ? players.some((p) => p.user_id === userId) || !!(await d.prepare('SELECT 1 FROM tournament_players WHERE tournament_id = ? AND user_id = ?').get(t.id, userId)) : false)),
      standings: players.map((p, i) => ({ rank: i + 1, ...(({ avatar, avatarUrl, avatarThumb, frame }) => ({ avatar, avatarUrl, avatarThumb, frame }))(publicUser({ id: p.user_id, username: p.username, avatar: p.avatar, avatar_version: p.avatar_version, frame_on: p.frame_on })), username: p.username, country: p.country, score: p.score, games: p.games, wins: p.wins, draws: p.draws, losses: p.losses, streak: p.streak })),
    };
  };
  // Recurring arenas: make sure the next days have their events (idempotent, keyed by name + start time).
  let scheduledAt = 0;
  async function ensureSchedule() {
    if (Date.now() - scheduledAt < 10 * 60000) return; scheduledAt = Date.now();
    const d = getDb(), day0 = new Date(); day0.setUTCHours(0, 0, 0, 0);
    // what already exists in the window, read once (not one lookup per planned event: each is a round trip on Turso)
    const have = new Set((await d.prepare('SELECT name, starts_at FROM tournaments WHERE starts_at >= ? AND starts_at < ?')
      .all(day0.toISOString(), new Date(day0.getTime() + 9 * 86400000).toISOString())).map((r) => r.name + '|' + r.starts_at));
    for (let i = 0; i < 8; i++) {
      const day = new Date(day0.getTime() + i * 86400000);
      for (const sl of SCHEDULE) {
        if (!sl.days.includes(day.getUTCDay())) continue;
        const start = new Date(day.getTime() + sl.hour * 3600000); if (start.getTime() + sl.minutes * 60000 < Date.now()) continue;
        const startsAt = start.toISOString(), endsAt = new Date(start.getTime() + sl.minutes * 60000).toISOString();
        if (have.has(sl.name + '|' + startsAt)) continue;
        await d.prepare('INSERT INTO tournaments(name, description, base_ms, inc_ms, category, starts_at, ends_at, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
          .run(sl.name, '', sl.base * 1000, sl.inc * 1000, categoryOf(sl.base * 1000, sl.inc * 1000), startsAt, endsAt, 'schedule', now());
      }
    }
  }
  router.add('GET', '/api/tournaments', async (ctx) => {
    try { await ensureSchedule(); } catch { /* the list still works without the schedule */ }
    // one statement for the list with each player count and whether the viewer joined (was 1 + 2 per tournament)
    const rows = await getDb().prepare(`SELECT t.*, (SELECT count(*) FROM tournament_players p WHERE p.tournament_id = t.id) AS n_players,
        EXISTS(SELECT 1 FROM tournament_players p WHERE p.tournament_id = t.id AND p.user_id = ?) AS viewer_joined
      FROM tournaments t WHERE t.status != 'cancelled' AND t.ends_at > ? ORDER BY +t.starts_at LIMIT 30`).all(ctx.user?.id ?? 0, new Date(Date.now() - 3 * 86400000).toISOString());
    return { tournaments: await Promise.all(rows.map((t) => tcard(t, t.n_players, ctx.user && t.viewer_joined))) };
  }, { userOptional: true });
  router.add('GET', '/api/tournaments/:id', async (ctx) => {
    const t = await getDb().prepare('SELECT * FROM tournaments WHERE id = ?').get(+ctx.params.id || 0);
    if (!t) throw new HttpError(404, 'Tournament not found.');
    return tview(t, ctx.user?.id);
  }, { userOptional: true });
  const openTournament = async (ctx) => {
    const t = await getDb().prepare('SELECT * FROM tournaments WHERE id = ?').get(+ctx.params.id || 0);
    if (!t || t.status === 'cancelled') throw new HttpError(404, 'Tournament not found.');
    if ((await tournamentState(t)) === 'finished') throw new HttpError(409, 'This tournament has finished.');
    return t;
  };
  // Tournaments are real events: test accounts may look at them but never take part (their games would count).
  const noTestAccounts = (ctx) => { if (isTestUser(ctx.user)) throw new HttpError(403, 'Test accounts cannot take part in real tournaments.'); };
  router.add('POST', '/api/tournaments/:id/join', async (ctx) => {
    noTestAccounts(ctx);
    const t = await openTournament(ctx);
    await getDb().prepare('INSERT OR IGNORE INTO tournament_players(tournament_id, user_id, joined_at) VALUES (?,?,?)').run(t.id, ctx.user.id, now());
    return tview(t, ctx.user.id);
  }, { user: true });
  router.add('POST', '/api/tournaments/:id/leave', async (ctx) => {
    const t = await openTournament(ctx);
    await getDb().prepare('DELETE FROM tournament_players WHERE tournament_id = ? AND user_id = ? AND games = 0').run(t.id, ctx.user.id);
    return tview(t, ctx.user.id);
  }, { user: true });
  // "Play": enter the tournament's pairing pool (only joined players, only while it is running)
  router.add('POST', '/api/tournaments/:id/play', async (ctx) => {
    noTestAccounts(ctx);
    const t = await openTournament(ctx);
    if ((await tournamentState(t)) !== 'running') throw new HttpError(409, 'The tournament has not started yet.');
    const joined = await getDb().prepare('SELECT 1 FROM tournament_players WHERE tournament_id = ? AND user_id = ?').get(t.id, ctx.user.id);
    if (!joined) throw new HttpError(403, 'Join the tournament first.');
    return G.joinQueue(ctx.user, { base: t.base_ms / 1000, inc: t.inc_ms / 1000, rated: true, tournamentId: t.id });
  }, { user: true });

  // ---------------------------------------------------------------- reports
  router.add('POST', '/api/reports', async (ctx) => {
    if (!rateLimit('rep:' + ctx.user.id, 10, 3600000)) throw new HttpError(429, 'Too many reports. Try again later.');
    const b = await ctx.json();
    const target = await userByName(b.username);
    if (target.id === ctx.user.id) throw bad('You cannot report yourself.');
    sameWorld(ctx.user, target);
    if (!['cheating', 'abuse', 'spam', 'other'].includes(b.reason)) throw bad('Choose a reason.');
    const detail = typeof b.detail === 'string' ? b.detail.replace(/[<>]/g, '').trim().slice(0, 500) : '';
    const gameId = typeof b.gameId === 'string' && /^[a-z0-9]{8}$/.test(b.gameId) ? b.gameId : null;
    const dup = await getDb().prepare("SELECT 1 FROM reports WHERE reporter_id = ? AND target_id = ? AND status = 'open'").get(ctx.user.id, target.id);
    if (dup) throw new HttpError(409, 'You already have an open report about this player.');
    await getDb().prepare('INSERT INTO reports(reporter_id, target_id, game_id, reason, detail, created_at) VALUES (?,?,?,?,?,?)').run(ctx.user.id, target.id, gameId, b.reason, detail, now());
    return { status: 201, body: { ok: true } };
  }, { user: true });
}
