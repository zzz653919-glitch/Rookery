// Games played on this device only (no server involved, so they also work offline):
//  • the game in progress against the computer or between two players, saved after every move so it can be continued
//    after the app was closed, the page reloaded or the connection changed;
//  • finished two-player games (pass and play), listed in the Game Library under "Saved games" for replay.
// Finished games against the computer are kept by js/views/play.js in the store's 'games' list (+ js/cpu-history.js).
// None of these is ever sent to the rating system: they are unrated by nature, and two-player games stay on this device.
const CURRENT = 'mateo:current-game:';   // + 'computer' | 'local'
const LOCAL = 'mateo:local-games';
export const KEEP_LOCAL = 50;
const MAX_AGE = 30 * 864e5;              // an unfinished game older than this is not offered any more

const ls = () => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };
function read(key, fallback) {
  try { const v = JSON.parse(ls()?.getItem(key) ?? 'null'); return v ?? fallback; } catch { return fallback; }
}
// returns false when the browser refused to store it (private mode, storage full)
function write(key, value) {
  try { ls()?.setItem(key, JSON.stringify(value)); return !!ls(); } catch { return false; }
}

const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const validMoves = (m) => Array.isArray(m) && m.length <= 1200 && m.every((x) => typeof x === 'string' && UCI.test(x));

// ---- game in progress ----------------------------------------------------------------------------------------------
export function saveCurrent(kind, game) {
  if (!validMoves(game?.moves)) return false;
  return write(CURRENT + kind, { ...game, v: 1, savedAt: Date.now() });
}
export function loadCurrent(kind, now = Date.now()) {
  const g = read(CURRENT + kind, null);
  if (!g || typeof g !== 'object' || !validMoves(g.moves) || !(now - (Number(g.savedAt) || 0) < MAX_AGE)) return null;
  return g;
}
export function clearCurrent(kind) { try { ls()?.removeItem(CURRENT + kind); } catch { /* ignore */ } }

// ---- finished two-player games -------------------------------------------------------------------------------------
// A unique id (time + random part), so the same game is never listed twice.
export const newGameId = (now = Date.now()) => `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function localGames() {
  const list = read(LOCAL, []);
  return Array.isArray(list) ? list.filter((g) => g && typeof g.id === 'string' && validMoves(g.moves)) : [];
}
export const localGamesCount = () => localGames().length;
export function saveLocalGame(game) {
  if (!validMoves(game?.moves)) return null;
  const entry = { id: game.id || newGameId(), date: game.date || new Date().toISOString(), names: [String(game.names?.[0] || '').slice(0, 20), String(game.names?.[1] || '').slice(0, 20)],
    result: ['1-0', '0-1', '1/2-1/2'].includes(game.result) ? game.result : '*', reason: String(game.reason || '').slice(0, 40), time: game.time || 'none', moves: game.moves };
  const list = localGames().filter((g) => g.id !== entry.id);
  list.push(entry);
  // keep the newest; when storage is full, drop the oldest until it fits
  let keep = list.slice(-KEEP_LOCAL);
  while (keep.length && !write(LOCAL, keep)) keep = keep.slice(1);
  return keep.length ? entry : null;
}
export const findLocalGame = (id) => localGames().find((g) => g.id === id) || null;
