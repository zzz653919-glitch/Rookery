// Profile frames: which frames exist, who has earned them, and which one each player shows.
// Every decision is made here, on the server, from stored rated-game results; nothing the browser sends counts.
//  - rating frames: a rating reached in any time control (after a minimum number of rated games there). Kept for good.
//  - rank frames: a place on the overall leaderboard, in strict bands (No. 1 → Top 1, places 2–3 → Top 3, 4–10 → Top 10,
//    then 11–25, 26–50, 51–100). A player holds at most one, the band of their current place; it is switched off when
//    they leave the band and switched on again when they return. A player who shows a leaderboard frame always shows
//    the one of their current band, or their best permanent frame while they have none. Nobody can buy or pick one
//    they do not hold; there is nothing to assign by hand.
//  - special frames: a number of rated games, or a rated winning streak. Kept for good.
//  - seasonal frames: open to every player while their season or holiday is on (the site-theme calendar, so the admin's
//    dates count). A player who picked one shows it again the next year; outside the dates they show their best
//    permanent frame.
// The designs live in js/ui/frames.js; the conditions below are the defaults, the admin can change them.
import { getDb, tx, now } from './db.mjs';
import { HttpError } from './http.mjs';
import { listThemes, isActiveOn, windowOf, nextWindow, todayIn } from './site-themes.mjs';

export const TIME_CATS = ['bullet', 'blitz', 'rapid', 'classical'];

// id, name, tier, kind, condition, animated
export const DEFAULT_FRAMES = [
  { id: 'sprout', name: 'Sprout', tier: 'beginner', kind: 'rating', min_rating: 0, min_games: 0 },
  { id: 'pawn', name: 'First Rank', tier: 'beginner', kind: 'rating', min_rating: 0, min_games: 0 },
  { id: 'bronze', name: 'Bronze Rivet', tier: 'bronze', kind: 'rating', min_rating: 1300, min_games: 5 },
  { id: 'silver', name: 'Silver Laurel', tier: 'silver', kind: 'rating', min_rating: 1450, min_games: 5 },
  { id: 'gold', name: 'Golden Crown', tier: 'gold', kind: 'rating', min_rating: 1600, min_games: 5 },
  { id: 'platinum', name: 'Platinum Seal', tier: 'platinum', kind: 'rating', min_rating: 1800, min_games: 10 },
  { id: 'diamond', name: 'Diamond Facets', tier: 'diamond', kind: 'rating', min_rating: 2000, min_games: 10 },
  { id: 'master', name: 'Master Orbit', tier: 'master', kind: 'rating', min_rating: 2200, min_games: 20, animated: 1 },
  { id: 'grandmaster', name: 'Grandmaster Regalia', tier: 'grandmaster', kind: 'rating', min_rating: 2400, min_games: 20, animated: 1 },
  { id: 'legendary', name: 'Legendary Aurora', tier: 'legendary', kind: 'rating', min_rating: 2600, min_games: 30, animated: 1 },
  { id: 'elite', name: 'Elite Guard', tier: 'elite', kind: 'rank', max_rank: 100, min_games: 10, min_opponents: 3 },
  { id: 'champion', name: 'Champion Wings', tier: 'champion', kind: 'rank', max_rank: 50, min_games: 10, min_opponents: 3 },
  { id: 'royal', name: 'Royal Velvet', tier: 'royal', kind: 'rank', max_rank: 25, min_games: 10, min_opponents: 3 },
  { id: 'legend', name: 'Top 10 Legend', tier: 'legend', kind: 'rank', max_rank: 10, min_games: 10, min_opponents: 3 },
  { id: 'podium', name: 'Top 3 Podium', tier: 'podium', kind: 'rank', max_rank: 3, min_games: 10, min_opponents: 3, animated: 1 },
  { id: 'grand-champion', name: 'Top 1 Grand Champion', tier: 'grand-champion', kind: 'rank', max_rank: 1, min_games: 10, min_opponents: 3, animated: 1 },
  { id: 'veteran', name: 'Veteran Oak', tier: 'veteran', kind: 'special', special: 'games', goal: 100 },
  { id: 'streak', name: 'Unstoppable Flame', tier: 'streak', kind: 'special', special: 'streak', goal: 10, animated: 1 },
  // seasonal: `special` is the site theme whose dates open the frame
  { id: 'winter', name: 'Winter Snowman', tier: 'season', kind: 'season', special: 'winter' },
  { id: 'winter-frost', name: 'Winter Frost', tier: 'season', kind: 'season', special: 'winter' },
  { id: 'new-year', name: 'New Year Candy', tier: 'season', kind: 'season', special: 'new-year' },
  { id: 'christmas', name: 'Christmas Wreath', tier: 'season', kind: 'season', special: 'christmas' },
  { id: 'valentines-day', name: 'Valentine Roses', tier: 'season', kind: 'season', special: 'valentines-day' },
  { id: 'womens-day', name: '8 March Blossom', tier: 'season', kind: 'season', special: 'womens-day' },
  { id: 'ramadan', name: 'Ramadan Lanterns', tier: 'season', kind: 'season', special: 'ramadan' },
  { id: 'ramadan-night', name: 'Ramadan Night', tier: 'season', kind: 'season', special: 'ramadan' },
  { id: 'eid-al-fitr', name: 'Eid al-Fitr', tier: 'season', kind: 'season', special: 'eid-al-fitr' },
  { id: 'navruz', name: 'Navruz Tulips', tier: 'season', kind: 'season', special: 'navruz' },
  { id: 'spring', name: 'Spring Blossom', tier: 'season', kind: 'season', special: 'spring' },
  { id: 'eid-al-adha', name: 'Eid al-Adha', tier: 'season', kind: 'season', special: 'eid-al-adha' },
  { id: 'summer', name: 'Summer Beach', tier: 'season', kind: 'season', special: 'summer' },
  { id: 'autumn', name: 'Autumn Leaves', tier: 'season', kind: 'season', special: 'autumn' },
];
export const FRAME_IDS = DEFAULT_FRAMES.map((f) => f.id);

// The catalogue rows are added on first use (new designs appear without a migration); existing rows keep the admin's values.
let catalogReady = false;
export async function ensureCatalog() {
  if (catalogReady) return;
  const d = getDb();
  const have = new Set((await d.prepare('SELECT id FROM frames').all()).map((r) => r.id));
  for (const [i, f] of DEFAULT_FRAMES.entries()) {
    if (have.has(f.id)) continue;
    await d.prepare(`INSERT OR IGNORE INTO frames(id, name, tier, kind, min_rating, max_rank, min_games, min_opponents, special, goal, animated, enabled, sort, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?)`).run(f.id, f.name, f.tier, f.kind, f.min_rating ?? null, f.max_rank ?? null, f.min_games ?? 0, f.min_opponents ?? 0, f.special ?? null, f.goal ?? null, f.animated ? 1 : 0, i, now());
  }
  catalogReady = true;
}
export async function catalog({ all = false } = {}) {
  await ensureCatalog();
  return getDb().prepare(`SELECT * FROM frames ${all ? '' : 'WHERE enabled = 1'} ORDER BY sort, id`).all();
}

// ------------------------------------------------------------------------------------------------ rankings
// Overall rating: the games-weighted average of a player's time-control ratings. Listed from 3 rated games.
// Rank ties are broken by games played, then by account age: every player has exactly one place.
export async function overallStandings(d = getDb()) {
  return d.prepare(`SELECT r.user_id, CAST(round(SUM(r.rating * r.games) / SUM(r.games)) AS INTEGER) AS rating, SUM(r.games) AS games,
      SUM(r.wins) AS wins, SUM(r.losses) AS losses, SUM(r.draws) AS draws
    FROM ratings r JOIN users u ON u.id = r.user_id
    WHERE r.category IN ('bullet','blitz','rapid','classical') AND r.games > 0 AND u.banned = 0 AND u.is_test = 0
    GROUP BY r.user_id HAVING SUM(r.games) >= 3
    ORDER BY rating DESC, games DESC, r.user_id ASC LIMIT 5000`).all();
}

// Longest run of wins in a list of games (oldest first).
export function bestStreak(games, userId) {
  let best = 0, cur = 0;
  for (const g of games) {
    const won = (g.result === '1-0' && g.white_id === userId) || (g.result === '0-1' && g.black_id === userId);
    cur = won ? cur + 1 : 0; if (cur > best) best = cur;
  }
  return best;
}

// A player's time-control ratings; a control never played counts as the starting 1200 with no games.
async function ratingsWithDefaults(d, userId) {
  const rows = await d.prepare(`SELECT category, rating, peak, games FROM ratings WHERE user_id = ? AND category IN ('bullet','blitz','rapid','classical')`).all(userId);
  return TIME_CATS.map((c) => rows.find((r) => r.category === c) || { category: c, rating: 1200, peak: 1200, games: 0 });
}

// ------------------------------------------------------------------------------------------------ unlocking
async function log(d, userId, frameId, action, detail) {
  await d.prepare('INSERT INTO frame_events(user_id, frame_id, action, detail, created_at) VALUES (?,?,?,?,?)').run(userId, frameId, action, detail ? JSON.stringify(detail) : null, now());
}
// Adds a frame to a player's collection (once: a second call changes nothing and logs nothing).
async function grant(d, userId, frameId, detail) {
  const ts = now();
  const r = await d.prepare('INSERT OR IGNORE INTO user_frames(user_id, frame_id, active, unlocked_at, changed_at) VALUES (?,?,1,?,?)').run(userId, frameId, ts, ts);
  if (r.changes) { await log(d, userId, frameId, 'unlock', detail); return true; }
  return false;
}

// Seasonal frames: frame id → { open, theme, start, end } (the current window while open, else the next one).
export async function seasonState(frames, date = new Date(), themeList = null) {
  const list = frames.filter((f) => f.kind === 'season' && f.enabled);
  const out = new Map();
  if (!list.length) return out;
  const themes = new Map((themeList || await listThemes()).map((t) => [t.id, t]));
  const today = todayIn(date);
  for (const f of list) {
    const t = themes.get(f.special);
    if (!t || !t.enabled) { out.set(f.id, { open: false, theme: t?.name || null, start: null, end: null }); continue; }
    const open = isActiveOn(t, today);
    const w = open ? windowOf(t, today) : nextWindow(t, today);
    out.set(f.id, { open, theme: t.name, start: w?.start || null, end: w?.end || null });
  }
  return out;
}
async function openSeasons(d) {
  // the frames and the calendar are read at the same time: one database round trip instead of two
  const [frames, themes] = await Promise.all([d.prepare("SELECT id, kind, special, enabled FROM frames WHERE kind = 'season'").all(), listThemes()]);
  const st = await seasonState(frames, new Date(), themes);
  return new Set([...st].filter(([, s]) => s.open).map(([id]) => id));
}
// When a season or holiday starts or ends, players who picked one of its frames switch to or from it.
export async function syncSeasonFrames({ force = false } = {}) {
  await ensureCatalog();
  const d = getDb();
  const [open, stored] = await Promise.all([openSeasons(d), force ? null : d.prepare("SELECT value FROM frame_state WHERE key = 'season'").get()]);
  const key = [...open].sort().join(',');
  if (!force && stored?.value === key) return false;
  const ids = (await d.prepare("SELECT u.id FROM users u JOIN frames f ON f.id = u.frame WHERE f.kind = 'season'").all()).map((r) => r.id);
  await refreshShown(d, ids);
  await d.prepare("INSERT INTO frame_state(key, value) VALUES ('season', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key);
  return true;
}

// The frame a player shows:
//  - a leaderboard frame chosen: the leaderboard frame of their current band (the choice is kept while they have none);
//  - a seasonal frame chosen: that frame while its season or holiday is on;
//  - another frame chosen: that frame while it is unlocked and offered;
//  - when the chosen frame is not available: their best permanent frame (highest rating frame, then special ones);
//  - nothing chosen: no frame.
const permanentScore = (f) => (f.kind === 'rating' && f.min_rating > 0 ? 10000 + f.min_rating : f.kind === 'special' ? 5000 + f.sort : f.sort);
export async function shownFrame(d, userId) {
  const u = await d.prepare('SELECT u.frame, f.kind FROM users u LEFT JOIN frames f ON f.id = u.frame WHERE u.id = ?').get(userId);
  if (!u?.frame) return null;
  const held = await d.prepare(`SELECT f.id, f.kind, f.min_rating, f.max_rank, f.sort FROM user_frames uf JOIN frames f ON f.id = uf.frame_id
    WHERE uf.user_id = ? AND uf.active = 1 AND f.enabled = 1`).all(userId);
  if (u.kind === 'rank') { const r = held.filter((f) => f.kind === 'rank').sort((a, b) => a.max_rank - b.max_rank)[0]; if (r) return r.id; }
  else if (u.kind === 'season') { if ((await openSeasons(d)).has(u.frame)) return u.frame; }
  else if (held.some((f) => f.id === u.frame)) return u.frame;
  return held.filter((f) => f.kind !== 'rank').sort((a, b) => permanentScore(b) - permanentScore(a))[0]?.id || null;
}
export async function refreshShown(d, userIds) {
  for (const id of userIds) await d.prepare('UPDATE users SET frame_on = ? WHERE id = ?').run(await shownFrame(d, id), id);
}

// Leaderboard bands from the enabled rank frames: each frame covers the places after the next narrower frame up to its
// own "top place" (Top 1: 1, Top 3: 2–3, Top 10: 4–10, …). Two frames with the same top place: only the first counts,
// so a place always belongs to exactly one frame.
export function rankBands(frames) {
  const list = frames.filter((f) => f.kind === 'rank' && f.enabled && f.max_rank > 0).sort((a, b) => a.max_rank - b.max_rank || a.sort - b.sort);
  const out = []; let prev = 0;
  for (const f of list) { if (f.max_rank > prev) out.push({ id: f.id, lo: prev + 1, hi: f.max_rank, frame: f }); prev = Math.max(prev, f.max_rank); }
  return out;
}
export const bandOf = (bands, rank) => (rank ? bands.find((b) => rank >= b.lo && rank <= b.hi) || null : null);

// Rating and special frames of one player, from the ratings and games the server stored. Called when a rated game
// ends (inside its transaction) and whenever the player's frames are looked at.
export async function syncPlayerFrames(userId, d = getDb()) {
  if (!userId) return;
  await ensureCatalog();
  const [frames, owned] = await Promise.all([d.prepare("SELECT * FROM frames WHERE enabled = 1 AND kind IN ('rating','special')").all(),
    d.prepare('SELECT frame_id FROM user_frames WHERE user_id = ?').all(userId)]);
  const have = new Set(owned.map((r) => r.frame_id));
  const missing = frames.filter((f) => !have.has(f.id));
  if (!missing.length) return;
  const user = await d.prepare('SELECT id, is_test, banned FROM users WHERE id = ?').get(userId);
  if (!user) return;
  const ratings = await ratingsWithDefaults(d, userId);
  const ratedGames = ratings.reduce((a, r) => a + r.games, 0);
  let streak = null;
  let changed = false;
  for (const f of missing) {
    let ok = false, detail = null;
    if (f.kind === 'rating') {
      if (!f.min_rating && !f.min_games) { ok = true; detail = { reason: 'starter' }; }
      else {
        const r = ratings.find((x) => x.games >= (f.min_games || 0) && Math.max(x.rating, x.peak) >= (f.min_rating || 0));
        if (r) { ok = true; detail = { category: r.category, rating: Math.round(Math.max(r.rating, r.peak)), games: r.games }; }
      }
    } else if (f.special === 'games') {
      ok = ratedGames >= (f.goal || 0); detail = { games: ratedGames };
    } else if (f.special === 'streak') {
      if (streak === null) streak = bestStreak(await d.prepare("SELECT white_id, black_id, result FROM games WHERE kind = 'rated' AND +status = 'finished' AND (white_id = ? OR black_id = ?) ORDER BY ended_at, id").all(userId, userId), userId);
      ok = streak >= (f.goal || 1); detail = { streak };
    }
    if (ok && await grant(d, userId, f.id, detail)) changed = true;
  }
  if (changed) await refreshShown(d, [userId]);
}

// Rank frames for everyone, from the overall leaderboard. Runs when the leaderboard has changed since the last run
// (a rated game ended, a player was banned, or the admin changed a condition): cheap to call often. Everything happens
// in one transaction, from one computation of the standings, so two calls at the same time cannot hand the same band
// to two players (the inserts and updates only change rows that are not yet in the wanted state, and only those log).
// Players are told about what changed after the transaction is saved.
export async function syncRankFrames({ force = false } = {}) {
  await ensureCatalog();
  const d = getDb();
  // the seasonal check and the leaderboard check run side by side, and the leaderboard check is one statement:
  // on a hosted database each statement is a network round trip, and this runs on every leaderboard and profile view
  const [, st] = await Promise.all([syncSeasonFrames().catch(() => {}), d.prepare(`SELECT
      (SELECT max(updated_at) FROM ratings WHERE category IN ('bullet','blitz','rapid','classical')) AS stamp,
      (SELECT max(updated_at) FROM frames WHERE kind = 'rank') AS cfg,
      (SELECT count(*) FROM users WHERE banned = 1) AS banned,
      (SELECT value FROM frame_state WHERE key = 'rank') AS done`).get()]);
  const key = (st?.stamp || '') + '|' + (st?.cfg || '') + '|' + (st?.banned || 0);
  if (!force && st?.done === key) return false;
  const news = new Map(); // user id → { gained: [{ frame, rank, action }], lost: [{ frame, rank }] }
  const note = (uid) => { if (!news.has(uid)) news.set(uid, { gained: [], lost: [] }); return news.get(uid); };
  await tx(async (db) => {
    const frames = await db.prepare("SELECT * FROM frames WHERE kind = 'rank'").all();
    const bands = rankBands(frames);
    const all = await overallStandings(db);
    const top = Math.max(0, ...bands.map((b) => b.hi));
    const standings = all.slice(0, top);
    const should = new Map(frames.map((f) => [f.id, new Map()]));
    for (const [i, s] of standings.entries()) {
      const b = bandOf(bands, i + 1); if (!b) continue;
      if (s.games < (b.frame.min_games || 0)) continue;
      if (b.frame.min_opponents) {
        const r = await db.prepare(`SELECT count(DISTINCT CASE WHEN white_id = ? THEN black_id ELSE white_id END) n FROM games
          WHERE kind = 'rated' AND +status = 'finished' AND (white_id = ? OR black_id = ?)`).get(s.user_id, s.user_id, s.user_id);
        if ((r?.n || 0) < b.frame.min_opponents) continue;
      }
      should.get(b.id).set(s.user_id, i + 1);
    }
    const rankOf = new Map(all.map((s, i) => [s.user_id, i + 1]));
    const touched = new Set();
    for (const f of frames) {
      const want = should.get(f.id);
      const held = await db.prepare('SELECT user_id, active FROM user_frames WHERE frame_id = ?').all(f.id);
      const heldBy = new Map(held.map((h) => [h.user_id, h.active]));
      for (const [uid, rank] of want) {
        if (!heldBy.has(uid)) { if (await grant(db, uid, f.id, { rank })) { touched.add(uid); note(uid).gained.push({ frame: f, rank, action: 'unlock' }); } }
        else if (!heldBy.get(uid)) {
          const r = await db.prepare('UPDATE user_frames SET active = 1, changed_at = ? WHERE user_id = ? AND frame_id = ? AND active = 0').run(now(), uid, f.id);
          if (r.changes) { await log(db, uid, f.id, 'regain', { rank }); touched.add(uid); note(uid).gained.push({ frame: f, rank, action: 'regain' }); }
        }
      }
      for (const h of held) {
        if (h.active && !want.has(h.user_id)) {
          const r = await db.prepare('UPDATE user_frames SET active = 0, changed_at = ? WHERE user_id = ? AND frame_id = ? AND active = 1').run(now(), h.user_id, f.id);
          if (r.changes) { const rank = rankOf.get(h.user_id) || null; await log(db, h.user_id, f.id, 'revoke', { rank }); touched.add(h.user_id); note(h.user_id).lost.push({ frame: f, rank }); }
        }
      }
    }
    // where each player stands now: a frame lost while moving up into a narrower band is not a loss to report
    for (const [uid, n] of news) for (const [fid, m] of should) if (m.has(uid)) n.current = frames.find((f) => f.id === fid);
    // a player entering a band with no frame chosen shows its frame at once; a chosen leaderboard frame already means
    // "the frame of my band" (see shownFrame), and a chosen permanent frame stays the player's choice
    for (const [uid, n] of news) {
      const g = n.gained.sort((a, b) => a.frame.max_rank - b.frame.max_rank)[0];
      if (g) await db.prepare('UPDATE users SET frame = ? WHERE id = ? AND frame IS NULL').run(g.frame.id, uid);
    }
    await refreshShown(db, [...touched]);
    await recordBestRanks(db, all);
    await db.prepare("INSERT INTO frame_state(key, value) VALUES ('rank', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key);
  });
  await tellPlayers(news);
  return true;
}

// The best place each player has held, updated only where it improved (a few statements per sync).
async function recordBestRanks(db, standings) {
  const ts = now();
  for (let i = 0; i < standings.length; i += 200) {
    const part = standings.slice(i, i + 200);
    const values = part.map(() => '(?,?)').join(',');
    await db.prepare(`UPDATE users SET best_rank = v.r, best_rank_at = ? FROM (SELECT column1 AS uid, column2 AS r FROM (VALUES ${values})) v
      WHERE users.id = v.uid AND (users.best_rank IS NULL OR users.best_rank > v.r)`).run(ts, ...part.flatMap((s, j) => [s.user_id, i + j + 1]));
  }
}

// One notification per player and sync: the best band entered, or the band lost (with the place they dropped to).
export function rankNotice(n) {
  const g = n.gained.sort((a, b) => a.frame.max_rank - b.frame.max_rank)[0];
  let l = n.lost.sort((a, b) => a.frame.max_rank - b.frame.max_rank)[0];
  if (l && n.current && n.current.max_rank <= l.frame.max_rank) l = null;
  if (g && (!l || g.frame.max_rank < l.frame.max_rank)) {
    const top = g.frame.max_rank;
    const kind = g.action === 'regain' ? 'rank-regained' : top === 1 ? 'rank-1' : top <= 3 ? 'rank-top3' : top <= 10 ? 'rank-top10' : 'rank-top';
    return { kind, data: { rank: g.rank, top, frame: g.frame.id, name: g.frame.name } };
  }
  if (l) return { kind: 'rank-lost', data: { rank: l.rank, top: l.frame.max_rank, frame: l.frame.id, name: l.frame.name, now: g ? g.frame.id : null } };
  return null;
}
async function tellPlayers(news) {
  if (!news.size) return;
  let notify;
  try { ({ notify } = await import('./social.mjs')); } catch { return; }
  for (const [uid, n] of news) {
    const msg = rankNotice(n);
    if (msg) { try { await notify(uid, msg.kind, null, { ref: msg.data.frame, data: msg.data }); } catch { /* a notification is not worth failing the sync */ } }
  }
}

// ------------------------------------------------------------------------------------------------ the player's view
// The whole catalogue with this player's status and progress for each frame.
export async function framesFor(userId) {
  await syncRankFrames();
  await syncPlayerFrames(userId);
  const d = getDb();
  // independent reads, sent together (one round trip on a hosted database instead of six)
  const [frames, owned, user, ratings, standings, themes] = await Promise.all([catalog(),
    d.prepare('SELECT frame_id, active, unlocked_at FROM user_frames WHERE user_id = ?').all(userId),
    d.prepare('SELECT frame, frame_on, best_rank FROM users WHERE id = ?').get(userId),
    ratingsWithDefaults(d, userId), overallStandings(d), listThemes()]);
  const mine = new Map(owned.map((r) => [r.frame_id, r]));
  const bands = rankBands(frames);
  const idx = standings.findIndex((s) => s.user_id === userId);
  const me = idx >= 0 ? standings[idx] : null;
  const ratedGames = ratings.reduce((a, r) => a + r.games, 0);
  const seasons = await seasonState(frames, new Date(), themes);
  let streak = null;
  const out = [];
  for (const f of frames) {
    const h = mine.get(f.id);
    const season = seasons.get(f.id);
    const status = f.kind === 'season' ? (season?.open ? 'unlocked' : 'locked') : h ? (h.active ? 'unlocked' : 'lost') : 'locked';
    let progress = null;
    if (f.kind === 'rating') {
      const best = ratings.filter((r) => r.games >= (f.min_games || 0)).reduce((a, r) => Math.max(a, Math.round(Math.max(r.rating, r.peak))), 0);
      const bestAny = ratings.reduce((a, r) => Math.max(a, Math.round(Math.max(r.rating, r.peak))), 1200);
      const mostGames = ratings.reduce((a, r) => Math.max(a, r.games), 0);
      progress = { rating: best || bestAny, need: f.min_rating || 0, games: mostGames, needGames: f.min_games || 0 };
    } else if (f.kind === 'rank') {
      const b = bands.find((x) => x.id === f.id);
      progress = { rank: me ? idx + 1 : null, need: f.max_rank, from: b ? b.lo : null, games: ratedGames, needGames: f.min_games || 0 };
    } else if (f.kind === 'season') progress = season ? { theme: season.theme, open: season.open, start: season.start, end: season.end } : null;
    else if (f.special === 'games') progress = { value: ratedGames, need: f.goal };
    else if (f.special === 'streak') {
      if (streak === null) streak = bestStreak(await d.prepare("SELECT white_id, black_id, result FROM games WHERE kind = 'rated' AND +status = 'finished' AND (white_id = ? OR black_id = ?) ORDER BY ended_at, id").all(userId, userId), userId);
      progress = { value: streak, need: f.goal };
    }
    out.push({ id: f.id, name: f.name, tier: f.tier, kind: f.kind, animated: !!f.animated, minRating: f.min_rating, maxRank: f.max_rank, minRank: bands.find((x) => x.id === f.id)?.lo ?? null, minGames: f.min_games, minOpponents: f.min_opponents, special: f.special, goal: f.goal,
      status, unlockedAt: h?.unlocked_at || null, progress });
  }
  return { frames: out, selected: user?.frame || null, shown: user?.frame_on || null, rank: me ? idx + 1 : null, bestRank: user?.best_rank ?? null };
}

// The player picks a frame (null: no frame). Only a frame they hold right now can be picked.
export async function chooseFrame(userId, frameId) {
  await syncRankFrames();
  await syncPlayerFrames(userId);
  const d = getDb();
  if (frameId === null || frameId === '' || frameId === 'none') {
    await d.prepare('UPDATE users SET frame = NULL, frame_on = NULL WHERE id = ?').run(userId);
    return null;
  }
  if (typeof frameId !== 'string' || !/^[a-z0-9-]{1,40}$/.test(frameId)) throw new HttpError(400, 'Unknown frame.');
  const f = await d.prepare('SELECT * FROM frames WHERE id = ? AND enabled = 1').get(frameId);
  if (!f) throw new HttpError(404, 'Unknown frame.');
  if (f.kind === 'season') {
    if (!(await openSeasons(d)).has(frameId)) throw new HttpError(403, 'This frame is only available during its season or holiday.');
  } else {
    const h = await d.prepare('SELECT active FROM user_frames WHERE user_id = ? AND frame_id = ?').get(userId, frameId);
    if (!h || !h.active) throw new HttpError(403, 'This frame is locked.');
  }
  await d.prepare('UPDATE users SET frame = ?, frame_on = ? WHERE id = ?').run(frameId, frameId, userId);
  return frameId;
}
