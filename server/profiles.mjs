// Chess Profile 2.0 statistics, the global leaderboards and the Game Library. Everything is computed from the games
// and ratings the server stored itself; nothing here can be set from a browser.
import { getDb, tx, now } from './db.mjs';
import { HttpError, bad } from './http.mjs';
import { publicUser, isTestUser } from './accounts.mjs';
import { Chess, START_FEN } from '../js/chess/rules.js';
import { identify } from '../js/data/openings.js';
import { overallStandings, bestStreak, TIME_CATS, syncRankFrames, rankBands, bandOf } from './frames.mjs';

const DAY = 86400000;
const iso = (t) => new Date(t).toISOString();
const today = () => new Date().toISOString().slice(0, 10);

// ------------------------------------------------------------------------------------------------ privacy
export const PRIVACY_KEYS = ['stats', 'history', 'games', 'openings', 'share'];
export function privacyOf(u) {
  let p = {}; try { p = JSON.parse(u?.privacy || '{}') || {}; } catch { /* default */ }
  return Object.fromEntries(PRIVACY_KEYS.map((k) => [k, p[k] !== false]));
}
export function cleanPrivacy(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad('Send the privacy settings as an object.');
  return Object.fromEntries(PRIVACY_KEYS.map((k) => [k, input[k] !== false]));
}

// ------------------------------------------------------------------------------------------------ openings
// 'ECO|Name' of the most specific known opening of a game, '' when none matches.
export function openingOf(moves) {
  try {
    const c = new Chess(START_FEN), sans = [];
    for (const m of (moves || []).slice(0, 24)) { const r = c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); if (!r) break; sans.push(r.san); }
    const id = identify(sans);
    return id ? `${id.opening[0]}|${id.opening[1]}` : '';
  } catch { return ''; }
}
// Older games of a player get their opening on first look (a few hundred at a time).
export async function fillOpenings(userId) {
  const d = getDb();
  // "+status": look the player's games up by player (games_white / games_black), not by scanning every finished game
  const rows = await d.prepare("SELECT id, moves FROM games WHERE (white_id = ? OR black_id = ?) AND +status = 'finished' AND opening IS NULL LIMIT 400").all(userId, userId);
  for (const r of rows) { let mv = []; try { mv = JSON.parse(r.moves); } catch { /* none */ } await d.prepare('UPDATE games SET opening = ? WHERE id = ? AND opening IS NULL').run(openingOf(mv), r.id); }
}
const splitOpening = (o) => { if (!o) return null; const [eco, ...name] = o.split('|'); return { eco, name: name.join('|') }; };

// ------------------------------------------------------------------------------------------------ helpers
const scoreOf = (g, uid) => (g.result === '1/2-1/2' ? 'd' : (g.result === '1-0') === (g.white_id === uid) ? 'w' : 'l');
const blank = () => ({ games: 0, wins: 0, draws: 0, losses: 0 });
const add = (o, s) => { o.games++; if (s === 'w') o.wins++; else if (s === 'l') o.losses++; else o.draws++; };
async function usersById(ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return new Map();
  const rows = await getDb().prepare(`SELECT * FROM users WHERE id IN (${list.map(() => '?').join(',')})`).all(...list);
  return new Map(rows.map((u) => [u.id, u]));
}
const card = (u) => { if (!u) return { username: 'deleted' }; const p = publicUser(u); return { id: p.id, username: p.username, avatar: p.avatar, avatarUrl: p.avatarUrl, avatarThumb: p.avatarThumb, country: p.country, frame: p.frame }; };

// ------------------------------------------------------------------------------------------------ profile 2.0
export async function profileOf(u, viewer) {
  const d = getDb();
  const own = viewer?.id === u.id;
  const privacy = privacyOf(u);
  const see = Object.fromEntries(PRIVACY_KEYS.map((k) => [k, own || privacy[k]]));
  await syncRankFrames();
  // the reads below do not depend on each other: sent together, they cost one round trip on a hosted database, not nine
  const wantGames = see.stats || see.history || see.games || see.openings;
  const [standings, ratings, frames, progress, rankFrames, best, , month, historyRows] = await Promise.all([
    overallStandings(d),
    d.prepare('SELECT category, rating, peak, games, wins, losses, draws FROM ratings WHERE user_id = ?').all(u.id),
    d.prepare("SELECT uf.frame_id, f.tier, f.kind, f.sort FROM user_frames uf JOIN frames f ON f.id = uf.frame_id WHERE uf.user_id = ? AND uf.active = 1 AND f.enabled = 1 ORDER BY f.sort").all(u.id),
    d.prepare('SELECT data FROM user_progress WHERE user_id = ?').get(u.id).catch(() => null),
    d.prepare("SELECT * FROM frames WHERE kind = 'rank'").all(),
    d.prepare('SELECT best_rank, best_rank_at FROM users WHERE id = ?').get(u.id),
    wantGames ? fillOpenings(u.id) : null,
    see.stats ? d.prepare('SELECT coalesce(sum(rating_after - rating_before), 0) n, count(*) g FROM rating_history WHERE user_id = ? AND created_at >= ?').get(u.id, iso(Date.now() - 30 * DAY)) : null,
    see.history ? d.prepare('SELECT category, rating_before, rating_after, created_at, game_id FROM rating_history WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 3000').all(u.id) : null,
  ]);
  const idx = standings.findIndex((s) => s.user_id === u.id);
  const tc = ratings.filter((r) => TIME_CATS.includes(r.category) && r.games > 0);
  const tcGames = tc.reduce((a, r) => a + r.games, 0);
  const overall = idx >= 0 ? standings[idx].rating : tcGames ? Math.round(tc.reduce((a, r) => a + r.rating * r.games, 0) / tcGames) : 1200;
  const peak = Math.round(ratings.filter((r) => TIME_CATS.includes(r.category)).reduce((a, r) => Math.max(a, r.peak), 1200));

  const badges = [];
  if (idx >= 0 && idx < 100) badges.push({ id: 'rank', rank: idx + 1 });
  const bestRating = frames.filter((f) => f.kind === 'rating' && f.tier !== 'beginner').pop();
  if (bestRating) badges.push({ id: 'tier', tier: bestRating.tier, frame: bestRating.frame_id });
  for (const f of frames.filter((x) => x.kind === 'special')) badges.push({ id: 'special', tier: f.tier, frame: f.frame_id });
  let achievements = 0;
  try { achievements = Object.keys(JSON.parse(progress?.data || '{}').achievements || {}).length; } catch { /* none */ }

  // the leaderboard card: place, best place, the leaderboard frame held now and what the next band takes
  const bands = rankBands(rankFrames);
  const rank = idx >= 0 ? idx + 1 : null;
  const band = bandOf(bands, rank);
  const held = frames.find((f) => f.kind === 'rank');
  const heldBand = held ? bands.find((b) => b.id === held.frame_id) : null;
  const nextBand = rank ? [...bands].reverse().find((b) => b.hi < rank) : bands.at(-1);
  const target = nextBand ? (rank ? nextBand.hi : null) : null;
  const ahead = target ? standings[target - 1] : null;
  const ranking = {
    rank, total: standings.length, bestRank: best?.best_rank ?? null, bestRankAt: best?.best_rank_at ?? null,
    frame: heldBand ? { id: heldBand.id, name: heldBand.frame.name, top: heldBand.hi, from: heldBand.lo, status: 'active' }
      : band ? { id: band.id, name: band.frame.name, top: band.hi, from: band.lo, status: 'pending', minGames: band.frame.min_games, minOpponents: band.frame.min_opponents } : null,
    next: nextBand ? { id: nextBand.id, name: nextBand.frame.name, top: nextBand.hi, from: nextBand.lo, places: rank && target ? rank - target : null,
      ratingGap: ahead && rank ? Math.max(1, ahead.rating - standings[idx].rating + 1) : null } : null,
    gamesToRank: rank ? 0 : Math.max(0, 3 - tcGames),
  };
  const out = {
    header: { playerId: u.id, rating: overall, rank, level: u.chess_level || null, achievements: see.stats ? achievements : null, badges, framesUnlocked: frames.length },
    ranking,
    visible: see, privacy: own ? privacy : undefined,
  };
  if (!wantGames) return out;

  const games = (await d.prepare(`SELECT id, white_id, black_id, result, reason, kind, category, base_ms, inc_ms, w_rating, b_rating, w_delta, b_delta, created_at, started_at, ended_at, opening
    FROM games WHERE (white_id = ? OR black_id = ?) AND +status = 'finished' AND white_id IS NOT NULL AND black_id IS NOT NULL ORDER BY ended_at DESC, id DESC LIMIT 5000`).all(u.id, u.id)).reverse();

  if (see.stats) {
    const all = blank(); let dur = 0, durN = 0; const byCat = {}; const byTc = new Map();
    for (const g of games) {
      const s = scoreOf(g, u.id); add(all, s);
      (byCat[g.category] ||= blank()); add(byCat[g.category], s);
      const key = `${g.base_ms / 1000}+${g.inc_ms / 1000}`; byTc.set(key, (byTc.get(key) || 0) + 1);
      if (g.started_at && g.ended_at) { const t = Date.parse(g.ended_at) - Date.parse(g.started_at); if (t > 0 && t < 6 * 3600000) { dur += t; durN++; } }
    }
    const fav = Object.entries(byCat).sort((a, b) => b[1].games - a[1].games)[0];
    const favTc = [...byTc.entries()].sort((a, b) => b[1] - a[1])[0];
    out.stats = {
      ...all, winPct: all.games ? Math.round(100 * all.wins / all.games) : null, rating: overall, peak, progress30: month?.g ? month.n : null,
      bestStreak: bestStreak(games, u.id), avgDurationSec: durN ? Math.round(dur / durN / 1000) : null,
      favoriteCategory: fav ? fav[0] : null, favoriteTimeControl: favTc ? favTc[0] : null,
      rated: games.filter((g) => g.kind === 'rated').length,
      ratings: Object.fromEntries(['bullet', 'blitz', 'rapid', 'classical', 'puzzle'].map((c) => { const r = ratings.find((x) => x.category === c); return [c, r ? { rating: Math.round(r.rating), peak: Math.round(r.peak), games: r.games, wins: r.wins, draws: r.draws, losses: r.losses } : { rating: 1200, peak: 1200, games: 0, wins: 0, draws: 0, losses: 0 }]; })),
    };
  }
  if (see.history) {
    out.history = historyRows.reverse().map((h) => ({ t: h.created_at, c: h.category, r: h.rating_after, d: h.rating_after - h.rating_before, g: h.game_id }));
  }
  if (see.openings) {
    const white = blank(), black = blank(), byCat = {}; const ops = new Map();
    for (const g of games) {
      const s = scoreOf(g, u.id), col = g.white_id === u.id ? 'w' : 'b';
      add(col === 'w' ? white : black, s); (byCat[g.category] ||= blank()); add(byCat[g.category], s);
      const o = splitOpening(g.opening); if (!o) continue;
      const k = o.eco + '|' + o.name + '|' + col; if (!ops.has(k)) ops.set(k, { ...o, color: col, ...blank() }); add(ops.get(k), s);
    }
    const list = [...ops.values()].map((o) => ({ ...o, score: Math.round(100 * (o.wins + o.draws / 2) / o.games) }));
    out.performance = {
      white, black, byCategory: byCat,
      favorite: [...list].sort((a, b) => b.games - a.games || b.score - a.score).slice(0, 6),
      best: list.filter((o) => o.games >= 2).sort((a, b) => b.score - a.score || b.games - a.games).slice(0, 6),
    };
  }
  if (see.games) {
    const recent = games.slice(-10).reverse();
    const people = await usersById(recent.map((g) => (g.white_id === u.id ? g.black_id : g.white_id)));
    out.recent = recent.map((g) => {
      const col = g.white_id === u.id ? 'w' : 'b', oppId = col === 'w' ? g.black_id : g.white_id;
      return { id: g.id, color: col, result: scoreOf(g, u.id), reason: g.reason, kind: g.kind, category: g.category, base: g.base_ms / 1000, inc: g.inc_ms / 1000,
        delta: col === 'w' ? g.w_delta : g.b_delta, opponent: { ...card(people.get(oppId)), rating: Math.round((col === 'w' ? g.b_rating : g.w_rating) ?? 1200) }, date: g.ended_at || g.created_at };
    });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ leaderboards
export const BOARDS = ['overall', 'bullet', 'blitz', 'rapid', 'classical', 'puzzle', 'daily', 'weekly', 'monthly', 'improved', 'active'];
const RATING_BOARDS = new Set(['overall', 'bullet', 'blitz', 'rapid', 'classical', 'puzzle']);
const PERIOD = { daily: () => { const t = new Date(); t.setUTCHours(0, 0, 0, 0); return t.getTime(); }, weekly: () => Date.now() - 7 * DAY, monthly: () => Date.now() - 30 * DAY, improved: () => Date.now() - 90 * DAY, active: () => Date.now() - 30 * DAY };

async function boardRows(board) {
  const d = getDb();
  if (board === 'overall') return (await overallStandings(d)).map((r) => ({ ...r, value: r.rating }));
  if (RATING_BOARDS.has(board)) {
    return (await d.prepare(`SELECT r.user_id, CAST(round(r.rating) AS INTEGER) AS rating, r.games, r.wins, r.losses, r.draws FROM ratings r JOIN users u ON u.id = r.user_id
      WHERE r.category = ? AND r.games >= ? AND u.banned = 0 AND u.is_test = 0 ORDER BY r.rating DESC, r.games DESC, r.user_id ASC LIMIT 5000`).all(board, board === 'puzzle' ? 1 : 3)).map((r) => ({ ...r, value: r.rating }));
  }
  const since = iso(PERIOD[board]());
  const overall = new Map((await overallStandings(d)).map((s) => [s.user_id, s.rating]));
  if (board === 'active') {
    const rows = await d.prepare(`SELECT uid AS user_id, count(*) AS games, sum(win) AS wins, sum(draw) AS draws FROM (
        SELECT white_id AS uid, CASE WHEN result = '1-0' THEN 1 ELSE 0 END AS win, CASE WHEN result = '1/2-1/2' THEN 1 ELSE 0 END AS draw FROM games WHERE status = 'finished' AND ended_at >= ? AND white_id IS NOT NULL AND black_id IS NOT NULL
        UNION ALL
        SELECT black_id, CASE WHEN result = '0-1' THEN 1 ELSE 0 END, CASE WHEN result = '1/2-1/2' THEN 1 ELSE 0 END FROM games WHERE status = 'finished' AND ended_at >= ? AND white_id IS NOT NULL AND black_id IS NOT NULL
      ) x JOIN users u ON u.id = x.uid WHERE u.banned = 0 AND u.is_test = 0 GROUP BY uid ORDER BY games DESC, wins DESC, uid ASC LIMIT 5000`).all(since, since);
    return rows.map((r) => ({ ...r, losses: r.games - r.wins - r.draws, value: r.games, rating: overall.get(r.user_id) ?? null }));
  }
  const rows = await d.prepare(`SELECT h.user_id, sum(h.rating_after - h.rating_before) AS gain, count(*) AS games,
      sum(CASE WHEN (g.result = '1-0' AND g.white_id = h.user_id) OR (g.result = '0-1' AND g.black_id = h.user_id) THEN 1 ELSE 0 END) AS wins,
      sum(CASE WHEN g.result = '1/2-1/2' THEN 1 ELSE 0 END) AS draws
    FROM rating_history h JOIN games g ON g.id = h.game_id JOIN users u ON u.id = h.user_id
    WHERE h.created_at >= ? AND h.category IN ('bullet','blitz','rapid','classical') AND u.banned = 0 AND u.is_test = 0
    GROUP BY h.user_id HAVING count(*) >= ? ORDER BY gain DESC, games DESC, h.user_id ASC LIMIT 5000`).all(since, board === 'improved' ? 5 : 1);
  return rows.map((r) => ({ ...r, losses: r.games - r.wins - r.draws, value: r.gain, rating: overall.get(r.user_id) ?? null }));
}

// Places of a rating board once a day (the first look of the day), to compare with later.
// This server remembers which boards it has already saved today, so a look costs one statement (the earlier places),
// not five: on a hosted database every statement is a network round trip. An empty board saves nothing.
const snapshotted = new Map(); // board → day saved
async function snapshotAndPrevious(board, rows) {
  if (!RATING_BOARDS.has(board)) return null;
  const d = getDb(), day = today();
  if (snapshotted.get(board) !== day && rows.length) {
    await tx(async (db) => {
      if (await db.prepare('SELECT 1 FROM leaderboard_snapshots WHERE board = ? AND day = ? LIMIT 1').get(board, day)) return;
      const top = rows.slice(0, 1000);
      for (let i = 0; i < top.length; i += 200) { // 200 rows per statement, not one statement per row
        const part = top.slice(i, i + 200);
        await db.prepare(`INSERT OR IGNORE INTO leaderboard_snapshots(board, day, user_id, rank, rating) VALUES ${part.map(() => '(?,?,?,?,?)').join(',')}`)
          .run(...part.flatMap((r, j) => [board, day, r.user_id, i + j + 1, r.rating]));
      }
      await db.prepare('DELETE FROM leaderboard_snapshots WHERE day < ?').run(iso(Date.now() - 60 * DAY).slice(0, 10));
    });
  }
  if (rows.length) snapshotted.set(board, day);
  // the latest earlier day's places (today's when there is none yet), in one statement
  const list = await d.prepare(`SELECT user_id, rank, rating, day FROM leaderboard_snapshots WHERE board = ?
    AND day = coalesce((SELECT max(day) FROM leaderboard_snapshots WHERE board = ? AND day < ?), ?)`).all(board, board, day, day);
  return { day: list[0]?.day || day, map: new Map(list.map((r) => [r.user_id, r])) };
}

export async function leaderboard(board, { page = 1, size = 25, q = '', viewer = null } = {}) {
  if (!BOARDS.includes(board)) board = 'overall';
  // the frame check and the board itself do not depend on each other: both go out at once
  const [, rows] = await Promise.all([RATING_BOARDS.has(board) && board !== 'puzzle' ? syncRankFrames() : null, boardRows(board)]);
  const ranked = rows.map((r, i) => ({ ...r, rank: i + 1 }));
  const search = String(q || '').trim().slice(0, 30).toLowerCase();
  let list = ranked;
  let people = null;
  if (search) {
    const found = await getDb().prepare('SELECT id FROM users WHERE username LIKE ? ESCAPE \'\\\' LIMIT 500').all('%' + search.replace(/[\\%_]/g, (c) => '\\' + c) + '%');
    const ids = new Set(found.map((r) => r.id));
    list = ranked.filter((r) => ids.has(r.user_id));
  }
  const total = list.length, pages = Math.max(1, Math.ceil(total / size));
  page = Math.min(Math.max(1, page | 0), pages);
  const slice = list.slice((page - 1) * size, page * size);
  const meRow = viewer ? ranked.find((r) => r.user_id === viewer.id) : null;
  let prev;
  [prev, people] = await Promise.all([snapshotAndPrevious(board, rows), usersById([...slice.map((r) => r.user_id), meRow?.user_id])]);
  const entry = (r) => {
    const p = prev?.map.get(r.user_id);
    return { rank: r.rank, ...card(people.get(r.user_id)), value: r.value, rating: r.rating, games: r.games, wins: r.wins, draws: r.draws, losses: r.losses,
      winRate: r.games ? Math.round(100 * r.wins / r.games) : null, moved: p ? p.rank - r.rank : null, ratingChange: p ? r.rating - p.rating : null, isNew: prev && prev.day !== today() ? !p : false };
  };
  return {
    board, page, pages, total, size, since: prev && prev.day !== today() ? prev.day : null,
    players: slice.map(entry),
    me: meRow ? { ...entry(meRow), page: Math.ceil(meRow.rank / size) } : null,
  };
}

// ------------------------------------------------------------------------------------------------ game library
const RESULT_SQL = {
  win: "((g.white_id = $me AND g.result = '1-0') OR (g.black_id = $me AND g.result = '0-1'))",
  loss: "((g.white_id = $me AND g.result = '0-1') OR (g.black_id = $me AND g.result = '1-0'))",
  draw: "g.result = '1/2-1/2'",
};
export async function libraryList(userId, f = {}) {
  await fillOpenings(userId);
  const d = getDb();
  const where = ["(g.white_id = $me OR g.black_id = $me)", "+g.status IN ('finished','active')", 'g.white_id IS NOT NULL', 'g.black_id IS NOT NULL'];
  const args = [];
  const push = (sql, ...a) => { where.push(sql); args.push(...a); };
  if (RESULT_SQL[f.result]) where.push(RESULT_SQL[f.result] + " AND g.status = 'finished'");
  if (f.rated === '1') where.push("g.kind = 'rated'"); else if (f.rated === '0') where.push("g.kind != 'rated'");
  if (TIME_CATS.includes(f.cat)) push('g.category = ?', f.cat);
  if (f.opp) push("EXISTS (SELECT 1 FROM users o WHERE o.id = CASE WHEN g.white_id = $me THEN g.black_id ELSE g.white_id END AND o.username LIKE ? ESCAPE '\\')", '%' + String(f.opp).slice(0, 30).replace(/[\\%_]/g, (c) => '\\' + c) + '%');
  if (/^\d{4}-\d{2}-\d{2}$/.test(f.from || '')) push('g.created_at >= ?', f.from);
  if (/^\d{4}-\d{2}-\d{2}$/.test(f.to || '')) push('g.created_at < ?', iso(Date.parse(f.to) + DAY));
  if (f.opening) push("g.opening LIKE ? ESCAPE '\\'", '%' + String(f.opening).slice(0, 40).replace(/[\\%_]/g, (c) => '\\' + c) + '%');
  if (f.fav === '1') where.push('EXISTS (SELECT 1 FROM game_favorites fv WHERE fv.user_id = $me AND fv.game_id = g.id)');
  // $me is used several times: written as ? with the id repeated in order
  const sqlWhere = where.join(' AND ');
  const bind = []; let ai = 0;
  const sql = sqlWhere.replace(/\$me|\?/g, (m) => { bind.push(m === '$me' ? userId : args[ai++]); return '?'; });
  const total = (await d.prepare(`SELECT count(*) n FROM games g WHERE ${sql}`).get(...bind)).n;
  const size = 20, pages = Math.max(1, Math.ceil(total / size)), page = Math.min(Math.max(1, parseInt(f.page, 10) || 1), pages);
  const rows = await d.prepare(`SELECT g.id, g.white_id, g.black_id, g.result, g.reason, g.status, g.kind, g.category, g.base_ms, g.inc_ms, g.w_rating, g.b_rating, g.w_delta, g.b_delta,
      g.created_at, g.started_at, g.ended_at, g.opening, json_array_length(g.moves) AS plies,
      (SELECT 1 FROM game_favorites fv WHERE fv.user_id = ? AND fv.game_id = g.id) AS fav, (SELECT 1 FROM game_notes n WHERE n.user_id = ? AND n.game_id = g.id) AS noted
    FROM games g WHERE ${sql} ORDER BY g.created_at DESC, g.id DESC LIMIT ? OFFSET ?`).all(userId, userId, ...bind, size, (page - 1) * size);
  const people = await usersById(rows.flatMap((g) => [g.white_id, g.black_id]));
  return { page, pages, total, games: rows.map((g) => summary(g, userId, people)) };
}
function summary(g, userId, people) {
  const col = g.white_id === userId ? 'w' : g.black_id === userId ? 'b' : null;
  return {
    id: g.id, status: g.status, result: g.result, reason: g.reason, kind: g.kind, category: g.category, base: g.base_ms / 1000, inc: g.inc_ms / 1000,
    white: { ...card(people.get(g.white_id)), rating: g.w_rating == null ? null : Math.round(g.w_rating) }, black: { ...card(people.get(g.black_id)), rating: g.b_rating == null ? null : Math.round(g.b_rating) },
    color: col, outcome: col && g.status === 'finished' ? scoreOf(g, userId) : null, delta: col ? (col === 'w' ? g.w_delta : g.b_delta) : null,
    ratingChange: g.w_delta == null ? null : { w: g.w_delta, b: g.b_delta },
    opening: splitOpening(g.opening), plies: g.plies ?? null, createdAt: g.created_at, endedAt: g.ended_at,
    durationSec: g.started_at && g.ended_at ? Math.max(0, Math.round((Date.parse(g.ended_at) - Date.parse(g.started_at)) / 1000)) : null,
    fav: !!g.fav, noted: !!g.noted,
  };
}

// One saved game for replay. Players see their notes; others see it only when every player allows sharing.
export async function libraryGame(id, viewer) {
  const d = getDb();
  const g = await d.prepare('SELECT * FROM games WHERE id = ?').get(String(id || ''));
  if (!g || !g.white_id || !g.black_id || !['finished', 'active'].includes(g.status)) throw new HttpError(404, 'Game not found.');
  const people = await usersById([g.white_id, g.black_id]);
  const w = people.get(g.white_id), b = people.get(g.black_id);
  if ([w, b].some((u) => isTestUser(u)) && !isTestUser(viewer)) throw new HttpError(404, 'Game not found.');
  const mine = viewer && (viewer.id === g.white_id || viewer.id === g.black_id);
  if (!mine && ![w, b].every((u) => !u || privacyOf(u).share)) throw new HttpError(403, 'The players keep this game private.');
  if (g.status === 'finished' && g.opening == null) { g.opening = openingOf(JSON.parse(g.moves)); await d.prepare('UPDATE games SET opening = ? WHERE id = ? AND opening IS NULL').run(g.opening, g.id); }
  const moves = JSON.parse(g.moves);
  const c = new Chess(START_FEN);
  for (const m of moves) if (!c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] })) break;
  const op = splitOpening(g.opening);
  const headers = { Event: g.kind === 'rated' ? 'Rated game' : 'Casual game', Site: 'Mateo', Date: (g.created_at || '').slice(0, 10).replace(/-/g, '.'),
    White: w?.username || 'White', Black: b?.username || 'Black', Result: g.result && g.result !== '*' ? g.result : '*' };
  if (g.w_rating != null) headers.WhiteElo = String(Math.round(g.w_rating));
  if (g.b_rating != null) headers.BlackElo = String(Math.round(g.b_rating));
  headers.TimeControl = `${g.base_ms / 1000}+${g.inc_ms / 1000}`;
  if (op) { headers.ECO = op.eco; headers.Opening = op.name; }
  if (g.reason) headers.Termination = g.reason;
  const note = mine ? (await d.prepare('SELECT note FROM game_notes WHERE user_id = ? AND game_id = ?').get(viewer.id, g.id))?.note || '' : null;
  const fav = mine ? !!(await d.prepare('SELECT 1 FROM game_favorites WHERE user_id = ? AND game_id = ?').get(viewer.id, g.id)) : false;
  const s = summary({ ...g, plies: moves.length }, viewer?.id, people);
  return { ...s, mine: !!mine, moves, sans: c.history(), startFen: START_FEN, fen: c.fen(), pgn: g.status === 'finished' ? c.pgn(headers) : null, note, fav,
    shareable: [w, b].every((u) => !u || privacyOf(u).share) };
}
export async function assertPlayer(id, userId) {
  const g = await getDb().prepare('SELECT white_id, black_id, status FROM games WHERE id = ?').get(String(id || ''));
  if (!g) throw new HttpError(404, 'Game not found.');
  if (g.white_id !== userId && g.black_id !== userId) throw new HttpError(403, 'Only the players can do that.');
  return g;
}
export async function setNote(id, userId, text) {
  await assertPlayer(id, userId);
  const note = typeof text === 'string' ? text.replace(/\u0000/g, '').slice(0, 2000) : '';
  if (!note.trim()) { await getDb().prepare('DELETE FROM game_notes WHERE user_id = ? AND game_id = ?').run(userId, id); return ''; }
  await getDb().prepare('INSERT INTO game_notes(user_id, game_id, note, updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id, game_id) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at').run(userId, id, note, now());
  return note;
}
export async function setFavorite(id, userId, on) {
  await assertPlayer(id, userId);
  if (on) await getDb().prepare('INSERT OR IGNORE INTO game_favorites(user_id, game_id, created_at) VALUES (?,?,?)').run(userId, id, now());
  else await getDb().prepare('DELETE FROM game_favorites WHERE user_id = ? AND game_id = ?').run(userId, id);
  return !!on;
}
