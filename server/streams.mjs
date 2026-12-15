// Stream pages: the list of streams (live, featured, popular, upcoming, completed), one stream with the number of people
// watching it on Mateo, its chat, and the games shown on the board next to the video. Nothing here is invented: a stream is
// what an administrator added, "viewers" are Mateo pages that reported in during the last 45 seconds, and the games are
// either the streamer's real Mateo games (validated by server/games.mjs) or the official tournament feed (replayed move by
// move in server/world.mjs, so an illegal move never reaches a board).
import { getDb, now } from './db.mjs';
import { publicUser, isTestUser } from './accounts.mjs';
import * as W from './world.mjs';
import * as G from './games.mjs';
import { Chess } from '../js/chess/rules.js';

export const VIEWER_WINDOW_MS = 45000;
export const CATEGORIES = ['tournament', 'commentary', 'lesson', 'games'];
const ms = () => Date.now();

// ------------------------------------------------------------------------------------------------ streams
async function streamerOf(name, viewer) {
  if (!name) return null;
  const u = await getDb().prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(name);
  if (!u || u.banned || isTestUser(u) !== isTestUser(viewer)) return null;
  const r = await getDb().prepare("SELECT category, rating, games FROM ratings WHERE user_id = ? ORDER BY games DESC LIMIT 1").get(u.id);
  const p = publicUser(u);
  return { id: p.id, username: p.username, avatar: p.avatar, avatarUrl: p.avatarUrl, avatarThumb: p.avatarThumb, avatarVersion: p.avatarVersion, country: p.country, rating: r ? Math.round(r.rating) : null, ratingCategory: r?.category || null };
}
export function thumbnailOf(b) {
  const ref = String(b.ref || '');
  if (b.provider === 'youtube_video' && /^[\w-]{11}$/.test(ref)) return `https://i.ytimg.com/vi/${ref}/hqdefault.jpg`;
  if (b.provider === 'twitch' && /^\w{3,25}$/.test(ref)) return `https://static-cdn.jtvnw.net/previews-ttv/live_user_${ref.toLowerCase()}-640x360.jpg`;
  return null;
}
export async function viewersOf(ids) {
  if (!ids.length) return new Map();
  const rows = await getDb().prepare(`SELECT broadcast_id AS id, count(*) AS n FROM stream_viewers WHERE seen_at > ? AND broadcast_id IN (${ids.map(() => '?').join(',')}) GROUP BY broadcast_id`).all(ms() - VIEWER_WINDOW_MS, ...ids);
  return new Map(rows.map((r) => [r.id, r.n]));
}
const eventOf = async (id) => { const e = await getDb().prepare('SELECT id, name, image, location, starts_on, ends_on, live, status_override, remote_state FROM world_events WHERE id = ?').get(id); return e ? { id: e.id, name: e.name, image: e.image, location: e.location, status: W.eventStatus(e) } : null; };
// `memo`: lookups shared by one listing, so a streamer or event that appears on many cards is read once
const once = (memo, key, fn) => { if (!memo) return fn(); if (!memo.has(key)) memo.set(key, fn()); return memo.get(key); };
export async function streamOut(b, { host = '', viewer = null, viewers = 0, event = undefined, memo = null } = {}) {
  const status = W.broadcastStatus(b);
  // the event and the streamer are independent reads: ask for both at once
  const [ev, streamer] = await Promise.all([
    event !== undefined ? event : b.event_id ? once(memo, 'e:' + b.event_id, () => eventOf(b.event_id)) : null,
    b.streamer ? once(memo, 's:' + String(b.streamer).toLowerCase(), () => streamerOf(b.streamer, viewer)) : null,
  ]);
  return {
    id: b.id, title: b.title, description: b.description || '', provider: b.provider, channel: b.channel_name || null, officialUrl: b.official_url || null, language: b.language || null,
    category: CATEGORIES.includes(b.category) ? b.category : null, startsAt: b.starts_at || null, endsAt: b.ends_at || null, featured: !!b.featured, official: !!b.official, commentary: b.commentary || '',
    status, embed: W.embedOf(b, host), thumbnail: thumbnailOf(b) || ev?.image || null, event: ev || null,
    streamer, viewers: status === 'live' ? viewers : 0, peakViewers: b.peak_viewers || 0,
  };
}
export async function listStreams({ host = '', viewer = null } = {}) {
  const rows = await getDb().prepare('SELECT * FROM world_broadcasts ORDER BY coalesce(starts_at, created_at) DESC LIMIT 200').all();
  const counts = await viewersOf(rows.map((b) => b.id));
  // every card at once (not one after another), with each streamer and event read only once per listing
  const memo = new Map();
  const all = await Promise.all(rows.map((b) => streamOut(b, { host, viewer, viewers: counts.get(b.id) || 0, memo })));
  const by = (s) => all.filter((x) => x.status === s);
  // featured first, then the most watched, then the newest
  const live = by('live').sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || b.viewers - a.viewers || String(b.startsAt).localeCompare(String(a.startsAt)));
  // every live stream card shows its own game next to the video: the real position of the game the stream follows
  await Promise.all(live.slice(0, 12).map(async (x) => {
    const b = rows.find((r) => r.id === x.id);
    if (!b || (!b.streamer && !b.event_id)) return;
    try { const { games } = await streamGames(b, viewer); x.games = games.length; x.preview = previewOf(games); } catch { /* the card shows the video only */ }
  }));
  return {
    live,
    featured: all.filter((x) => x.featured && x.status !== 'completed'),
    popular: all.filter((x) => x.peakViewers > 0 && x.status !== 'upcoming').sort((a, b) => b.peakViewers - a.peakViewers).slice(0, 8),
    upcoming: by('upcoming').sort((a, b) => String(a.startsAt || '9').localeCompare(String(b.startsAt || '9'))),
    completed: by('completed').sort((a, b) => String(b.endsAt || b.startsAt).localeCompare(String(a.endsAt || a.startsAt))).slice(0, 12),
  };
}
export const getStreamRow = (id) => getDb().prepare('SELECT * FROM world_broadcasts WHERE id = ?').get(id);

// ------------------------------------------------------------------------------------------------ viewers
// One row per viewer and stream; a viewer is a signed-in account ("u<id>") or a random id the page keeps ("a<id>").
export async function heartbeat(id, viewerKey) {
  const d = getDb(); const t = ms();
  await d.prepare('INSERT INTO stream_viewers(broadcast_id, viewer, seen_at) VALUES (?,?,?) ON CONFLICT(broadcast_id, viewer) DO UPDATE SET seen_at = excluded.seen_at').run(id, viewerKey, t);
  if (Math.random() < 0.05) await d.prepare('DELETE FROM stream_viewers WHERE seen_at < ?').run(t - 600000);
}
export async function leave(id, viewerKey) { await getDb().prepare('DELETE FROM stream_viewers WHERE broadcast_id = ? AND viewer = ?').run(id, viewerKey); }
export async function countViewers(id) {
  const n = (await getDb().prepare('SELECT count(*) AS n FROM stream_viewers WHERE broadcast_id = ? AND seen_at > ?').get(id, ms() - VIEWER_WINDOW_MS)).n;
  if (n) await getDb().prepare('UPDATE world_broadcasts SET peak_viewers = ? WHERE id = ? AND peak_viewers < ?').run(n, id, n);
  return n;
}

// ------------------------------------------------------------------------------------------------ chat
export async function chatAfter(id, after, viewer, limit = 60) {
  const rows = await getDb().prepare(`SELECT c.id, c.text, c.ts, u.username, u.avatar, u.avatar_version, u.id AS uid FROM stream_chat c JOIN users u ON u.id = c.user_id
    WHERE c.broadcast_id = ? AND c.id > ? AND c.hidden = 0 AND u.banned = 0 AND u.is_test = ? ORDER BY c.id DESC LIMIT ?`).all(id, after, isTestUser(viewer) ? 1 : 0, limit);
  return rows.reverse().map((r) => ({ id: r.id, text: r.text, ts: r.ts, username: r.username }));
}
export async function chatMax(id) { return Number((await getDb().prepare('SELECT max(id) AS m FROM stream_chat WHERE broadcast_id = ?').get(id)).m || 0); }
export async function postChat(id, user, text) {
  const r = await getDb().prepare('INSERT INTO stream_chat(broadcast_id, user_id, text, ts) VALUES (?,?,?,?)').run(id, user.id, text, now());
  return { id: Number(r.lastInsertRowid), text, ts: now(), username: user.username };
}
export async function hideChat(id, msgId) { return (await getDb().prepare('UPDATE stream_chat SET hidden = 1 WHERE id = ? AND broadcast_id = ?').run(msgId, id)).changes; }

// ------------------------------------------------------------------------------------------------ games on the board
const RESULT = (r) => (['1-0', '0-1', '1/2-1/2'].includes(r) ? r : '*');
function fromMateo(v) {
  const p = (u) => (u ? { name: u.username, username: u.username, rating: u.rating ?? null, provisional: !!u.provisional, avatar: u.avatar, avatarUrl: u.avatarUrl, avatarThumb: u.avatarThumb, avatarVersion: u.avatarVersion, country: u.country || null } : null);
  const live = v.status === 'active';
  return {
    key: 'm:' + v.id, source: 'mateo', id: v.id, board: null, white: p(v.players.w), black: p(v.players.b),
    result: live ? '*' : RESULT(v.result), reason: v.reason || null, live, fen: v.fen, sans: v.sans, plies: v.sans.length, turn: v.turn, check: v.check || null,
    clocks: { w: v.clock.w / 1000, b: v.clock.b / 1000, running: !!v.clock.running && live, kind: 'live' }, version: v.version, serverTime: v.serverTime,
    tc: { base: v.base, inc: v.inc }, rated: v.kind === 'rated', opening: null,
  };
}
function fromFeed(g, r) {
  const p = (side) => ({ name: g[side], username: null, rating: g[side + 'Elo'] || null, fide: g[side + 'Fide'] || null, title: g[side + 'Title'] || null, fed: g[side + 'Fed'] || null });
  return {
    key: 'o:' + g.id, source: 'official', id: g.id, board: g.board, white: p('white'), black: p('black'), result: RESULT(g.result), reason: null, live: g.result === '*' && !!g.fen,
    fen: g.fen, sans: g.fen ? g.sans : [], plies: g.fen ? g.plies : 0, turn: g.turn, check: null, clocks: { w: g.clocks.w, b: g.clocks.b, running: false, kind: 'lastMove' },
    version: g.plies, serverTime: ms(), updatedAt: r.updatedAt || null, opening: g.opening || null, url: g.url || null, event: r.event?.name || null, round: r.round?.name || null,
  };
}
// A small summary of the game a stream card shows: a live game with moves first, then any live game, then the newest.
function previewOf(games) {
  const g = games.find((x) => x.live && x.plies > 0) || games.find((x) => x.live) || games[0];
  if (!g || !g.fen) return null;
  let last = null;
  if (g.sans.length) {
    try { const ch = new Chess(); let mv = null; for (const san of g.sans) { mv = ch.move(san); if (!mv) break; } if (mv) last = [mv.from, mv.to]; } catch { /* no highlight */ }
  }
  const p = (x) => (x ? { name: x.name || null, rating: x.rating || null, title: x.title || null } : null);
  return { key: g.key, source: g.source, fen: g.fen, last, white: p(g.white), black: p(g.black), live: g.live, result: g.result, turn: g.turn, plies: g.plies, board: g.board || null };
}
// The streamer's games that are being played now, and the ones finished since the stream started (for replay).
async function streamerGames(b, viewer) {
  const s = await streamerOf(b.streamer, viewer); if (!s) return [];
  const since = b.starts_at || new Date(ms() - 6 * 3600000).toISOString();
  const rows = await getDb().prepare(`SELECT id FROM games WHERE (white_id = ? OR black_id = ?) AND white_id IS NOT NULL AND black_id IS NOT NULL
    AND (status = 'active' OR (status = 'finished' AND ended_at >= ?)) ORDER BY (status = 'active') DESC, coalesce(started_at, created_at) DESC LIMIT 6`).all(s.id, s.id, since);
  const out = [];
  for (const r of rows) { const v = await G.getView(r.id); if (v && (v.status === 'active' || v.status === 'finished')) out.push(fromMateo(v)); }
  return out;
}
export async function streamGames(b, viewer) {
  const games = await streamerGames(b, viewer);
  let round = null;
  if (b.event_id) {
    const r = await W.eventLiveRound(b.event_id);
    if (r) { round = { event: r.event, name: r.round?.name || null, updatedAt: r.updatedAt || null, stale: !!r.stale, error: r.error || null, status: r.status }; for (const g of r.games) games.push(fromFeed(g, r)); }
  }
  return { games, round, serverTime: ms() };
}
