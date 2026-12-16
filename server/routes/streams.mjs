// Stream pages (player side, public reads) and moderation of the stream chat (administrators).
import { getDb, now } from '../db.mjs';
import { pushToAll } from '../push.mjs';
import { HttpError, bad } from '../http.mjs';
import { rateLimit, audit } from '../security.mjs';
import { isTestUser } from '../accounts.mjs';
import * as S from '../streams.mjs';
import * as P from '../predictions.mjs';
import { broadcastStatus } from '../world.mjs';

const host = (ctx) => String(ctx.query.host || '').slice(0, 120).replace(/[^\w.-]/g, '');
const idOf = (ctx) => { const id = /^\d{1,9}$/.test(ctx.params.id || '') ? Number(ctx.params.id) : 0; if (!id) throw new HttpError(404, 'Stream not found.'); return id; };
const int = (v) => (/^\d{1,15}$/.test(v || '') ? Number(v) : null);
// who is watching: a signed-in account counts once however many tabs it has open; anyone else by the random id their page keeps
const viewerKey = (ctx, anon) => (ctx.user ? 'u' + ctx.user.id : /^[a-z0-9]{16,40}$/.test(anon || '') ? 'a' + anon : null);
const notMuted = (ctx) => { if (ctx.user.muted) throw new HttpError(403, 'Your account is muted by a moderator.'); };
async function streamOr404(id) { const b = await S.getStreamRow(id); if (!b) throw new HttpError(404, 'Stream not found.'); return b; }

export function register(router) {
  const limited = (ctx, n = 240) => { if (!rateLimit('st:' + ctx.ip, n, 60000)) throw new HttpError(429, 'Slow down.'); };

  router.add('GET', '/api/streams', async (ctx) => { limited(ctx); return { ...(await S.listStreams({ host: host(ctx), viewer: ctx.user })), serverTime: Date.now() }; }, { userOptional: true });

  // The stream page polls this every few seconds: the stream, how many people watch it on Mateo, and new chat messages.
  // hb=1 (about every 20 s) also records that this viewer is still here.
  router.add('GET', '/api/streams/:id', async (ctx) => {
    limited(ctx); const id = idOf(ctx); const b = await streamOr404(id);
    const key = viewerKey(ctx, ctx.query.viewer);
    const status = broadcastStatus(b);
    if (ctx.query.hb === '1' && key && status === 'live') await S.heartbeat(id, key);
    const viewers = status === 'live' ? await S.countViewers(id) : 0;
    const after = int(ctx.query.c);
    const out = { stream: await S.streamOut(b, { host: host(ctx), viewer: ctx.user, viewers }), chatMax: await S.chatMax(id), serverTime: Date.now() };
    if (after != null) out.chat = await S.chatAfter(id, after, ctx.user);
    return out;
  }, { userOptional: true });
  router.add('POST', '/api/streams/:id/leave', async (ctx) => {
    const id = idOf(ctx); const body = await ctx.json().catch(() => ({}));
    const key = viewerKey(ctx, body?.viewer); if (key) await S.leave(id, key);
    return { ok: true };
  }, { userOptional: true });

  // The games on the board next to the video: the streamer's Mateo games and/or the live round of the linked tournament.
  router.add('GET', '/api/streams/:id/games', async (ctx) => { limited(ctx); const b = await streamOr404(idOf(ctx)); return S.streamGames(b, ctx.user); }, { userOptional: true });

  // ---------------------------------------------------------------- free predictions (no money, no prizes)
  // The game must be one this stream shows right now; its state comes from the server, never from the browser.
  const cache = new Map();
  async function gameOf(ctx, id, key) {
    if (typeof key !== 'string' || !/^[mo]:[\w:.-]{1,80}$/.test(key)) throw bad('Choose a game.');
    const b = await streamOr404(id);
    const hit = cache.get(id);
    let list = hit && Date.now() - hit.at < 1500 ? hit.games : null;
    if (!list) { list = (await S.streamGames(b, ctx.user)).games; cache.set(id, { at: Date.now(), games: list }); if (cache.size > 200) cache.clear(); }
    const g = list.find((x) => x.key === key);
    if (!g) throw new HttpError(404, 'This game is not shown with this stream.');
    return g;
  }
  router.add('GET', '/api/streams/:id/predictions', async (ctx) => {
    limited(ctx); const id = idOf(ctx);
    return P.panel(await gameOf(ctx, id, ctx.query.game), ctx.user);
  }, { userOptional: true });
  router.add('POST', '/api/streams/:id/predictions/winner', async (ctx) => {
    const id = idOf(ctx);
    if (!rateLimit('pw:' + ctx.user.id, 20, 60000)) throw new HttpError(429, 'Slow down.');
    const b = await ctx.json(); cache.delete(id);
    const g = await gameOf(ctx, id, b.game);
    await P.predictWinner(g, ctx.user, id, b.choice);
    return P.panel(g, ctx.user);
  }, { user: true });
  router.add('POST', '/api/streams/:id/predictions/move', async (ctx) => {
    const id = idOf(ctx);
    if (!rateLimit('pm:' + ctx.user.id, 30, 60000)) throw new HttpError(429, 'Slow down.');
    const b = await ctx.json(); cache.delete(id);
    const g = await gameOf(ctx, id, b.game);
    await P.predictMove(g, ctx.user, id, b.ply, b.move);
    return P.panel(g, ctx.user);
  }, { user: true });
  router.add('GET', '/api/me/predictions', async (ctx) => P.history(ctx.user), { user: true });

  router.add('POST', '/api/streams/:id/chat', async (ctx) => {
    notMuted(ctx); const id = idOf(ctx); const b = await streamOr404(id);
    const status = broadcastStatus(b);
    if (status === 'completed') throw new HttpError(409, 'The stream has ended; its chat is closed.');
    if (!rateLimit('sc:' + ctx.user.id, 8, 20000)) throw new HttpError(429, 'Slow down.');
    const { text } = await ctx.json();
    const t = typeof text === 'string' ? text.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300) : '';
    if (!t) throw bad('Write a message.');
    return S.postChat(id, ctx.user, t);
  }, { user: true });

  // ---------------------------------------------------------------- moderation (admin panel)
  const R = { auth: true, perm: 'content:read' }, Wr = { auth: true, perm: 'content:write' };
  // one push about a live stream to the players who switched stream notifications on (at most once per stream)
  router.add('POST', '/api/admin/streams/:id/announce', async (ctx) => {
    const id = idOf(ctx);
    const b = await getDb().prepare('SELECT id, title, announced_at FROM world_broadcasts WHERE id = ?').get(id);
    if (!b) throw new HttpError(404, 'Stream not found.');
    const claim = await getDb().prepare('UPDATE world_broadcasts SET announced_at = ? WHERE id = ? AND announced_at IS NULL').run(now(), id);
    if (!claim.changes) throw new HttpError(409, 'This stream has already been announced.');
    const players = await pushToAll('stream', { name: b.title, url: `/world/broadcasts/${id}` });
    await audit(ctx, 'stream.announce', 'broadcast', id, { players });
    return { ok: true, players };
  }, Wr);
  router.add('GET', '/api/admin/streams/:id/chat', async (ctx) => {
    const id = idOf(ctx);
    const rows = await getDb().prepare('SELECT c.id, c.text, c.ts, c.hidden, u.username, u.is_test FROM stream_chat c JOIN users u ON u.id = c.user_id WHERE c.broadcast_id = ? ORDER BY c.id DESC LIMIT 200').all(id);
    return { items: rows.map((r) => ({ id: r.id, text: r.text, ts: r.ts, hidden: !!r.hidden, username: r.username, test: isTestUser(r) })) };
  }, R);
  router.add('POST', '/api/admin/streams/:id/chat/:msg/hide', async (ctx) => {
    const id = idOf(ctx); const msg = int(ctx.params.msg); if (!msg) throw new HttpError(404, 'Message not found.');
    if (!(await S.hideChat(id, msg))) throw new HttpError(404, 'Message not found.');
    await audit(ctx, 'stream.chat.hide', 'stream_chat', msg, { stream: id });
    return { ok: true };
  }, Wr);
}
