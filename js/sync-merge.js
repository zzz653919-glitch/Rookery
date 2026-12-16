// How two copies of a player's saved data become one. Used by the browser (js/sync.js) and by the server
// (PUT /api/me/progress), so every device and the server merge the same way. No DOM, no imports.
//
// Learning progress only grows: what either side has done is kept (union of maps, the larger counter, all days).
// Preferences (board, pieces, light/dark …) are "last change wins", per setting: each value carries the time it was
// changed, so changing the board on the phone and the sound on the computer keeps both changes.
// Games against the computer are a list of finished games identified by id: both lists are joined.

export const SYNC_KEYS = ['lessons', 'puzzles', 'skills', 'achievements', 'activity', 'endgames', 'openingsDone', 'games', 'prefs'];
// Settings that follow the account. Not synced on purpose: the engine (depends on the device's power), telemetry
// (each device's own consent), the language (follows the address and the device) and the seasonal "standard board"
// choice (synced separately through /api/me/theme-pref).
export const SYNCED_SETTINGS = ['theme', 'boardTheme', 'pieceTheme', 'coords', 'sound', 'animations', 'highlightMoves', 'autoQueen', 'decorAnimations'];
const GAMES_KEPT = 100;

const num = (a, b) => Math.max(a || 0, b || 0);
const union = (a = {}, b = {}) => ({ ...a, ...b });
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

export function mergePrefs(a, b) {
  const A = obj(a), B = obj(b), values = { ...obj(A.values) }, at = { ...obj(A.at) };
  for (const k of SYNCED_SETTINGS) {
    const tb = Number(obj(B.at)[k]) || 0, ta = Number(at[k]) || 0;
    if (k in obj(B.values) && (tb > ta || !(k in values))) { values[k] = B.values[k]; at[k] = tb; }
  }
  return { values, at };
}

export function mergeGames(a, b) {
  const byId = new Map();
  for (const g of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) if (g && g.id != null && !byId.has(g.id)) byId.set(g.id, g);
  return [...byId.values()].sort((x, y) => Number(x.id) - Number(y.id)).slice(-GAMES_KEPT);
}

// `local` wins nothing by being local: the result is the same whichever side is passed first (except for ties in
// preferences, where `local` is kept, so a value that was never changed anywhere does not move between devices).
export function mergeProgress(local, remote) {
  if (!remote) return local;
  const out = structuredClone(local || {});
  const L = out.lessons || (out.lessons = { done: {}, scores: {}, attempts: {} }), R = remote.lessons || {};
  L.done = union(L.done, R.done); L.scores ||= {}; L.attempts ||= {};
  for (const [k, v] of Object.entries(R.scores || {})) L.scores[k] = num(L.scores[k], v);
  for (const [k, v] of Object.entries(R.attempts || {})) L.attempts[k] = num(L.attempts[k], v);
  const P = out.puzzles || (out.puzzles = {}), RP = remote.puzzles || {};
  P.solved = union(P.solved, RP.solved); P.daily = union(P.daily, RP.daily);
  P.attempts = num(P.attempts, RP.attempts); P.correct = num(P.correct, RP.correct); P.streak = num(P.streak, RP.streak); P.bestStreak = num(P.bestStreak, RP.bestStreak);
  P.history = [...new Map([...(RP.history || []), ...(P.history || [])].map((h) => [JSON.stringify(h), h])).values()].slice(-200);
  out.achievements = union(out.achievements, remote.achievements);
  out.endgames = { done: union(out.endgames?.done, remote.endgames?.done) };
  out.openingsDone = union(out.openingsDone, remote.openingsDone);
  const sk = out.skills || (out.skills = {});
  for (const [k, v] of Object.entries(remote.skills || {})) sk[k] = { right: num(sk[k]?.right, v.right), total: num(sk[k]?.total, v.total) };
  out.activity = { days: [...new Set([...(out.activity?.days || []), ...(remote.activity?.days || [])])].sort().slice(-400) };
  if ('games' in out || 'games' in remote) out.games = mergeGames(out.games, remote.games);
  if ('prefs' in out || 'prefs' in remote) out.prefs = mergePrefs(out.prefs, remote.prefs);
  return out;
}
