// Moves of games against the computer, kept on this device only (the game list itself is synced with the account,
// js/sync-merge.js; the moves would make it too large). The Game Library replays a game when its moves are here.
const KEY = 'mateo:cpu-moves';
const KEEP = 100;
export function cpuMoves() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
export function saveCpuMoves(id, uciMoves) {
  try {
    const all = cpuMoves(); all[id] = uciMoves.join(' ');
    const ids = Object.keys(all).sort((a, b) => Number(a) - Number(b));
    for (const old of ids.slice(0, Math.max(0, ids.length - KEEP))) delete all[old];
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch { /* storage full or blocked: the game is still listed, without replay */ }
}
