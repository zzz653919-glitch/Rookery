// Free audience predictions on live broadcast games: who wins, and the next move. Entertainment and learning only:
// no money, no stakes, no prizes, nothing to buy. Predictions live in their own tables and never touch ratings, XP,
// leaderboards or the game itself. Every number shown comes from real submissions of signed-in players, and every
// prediction is checked against the real game (its current position from the server, its real moves and result).
import { getDb, now } from './db.mjs';
import { HttpError, bad } from './http.mjs';
import { Chess } from '../js/chess/rules.js';

// Who-wins predictions can be made or changed until White's 15th move is played (30 plies) or the game ends.
export const WINNER_DEADLINE_PLY = 30;
const CHOICES = ['w', 'b', 'd'];
const RESULT_OF = { w: '1-0', b: '0-1', d: '1/2-1/2' };

// Writes what is now known about earlier predictions of this game: the moves really played and the result.
export async function resolve(g) {
  const d = getDb();
  const open = await d.prepare('SELECT DISTINCT ply FROM prediction_move WHERE game_key = ? AND actual_san IS NULL AND ply < ?').all(g.key, g.sans.length);
  for (const { ply } of open) await d.prepare('UPDATE prediction_move SET actual_san = ? WHERE game_key = ? AND ply = ? AND actual_san IS NULL').run(g.sans[ply], g.key, ply);
  if (!g.live && ['1-0', '0-1', '1/2-1/2'].includes(g.result)) await d.prepare('UPDATE prediction_winner SET result = ? WHERE game_key = ? AND result IS NULL').run(g.result, g.key);
}

const names = (g) => [g.white?.name || null, g.black?.name || null];
const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);

// Everything the panel shows for one game: what is open, the community numbers, this player's picks and the last
// resolved next-move round.
export async function panel(g, user) {
  await resolve(g);
  const d = getDb(), ply = g.sans.length;
  const winnerOpen = g.live && ply < WINNER_DEADLINE_PLY;
  const moveOpen = g.live && !!g.fen;
  const wRows = await d.prepare('SELECT choice, count(*) AS n FROM prediction_winner WHERE game_key = ? GROUP BY choice').all(g.key);
  const wc = Object.fromEntries(CHOICES.map((c) => [c, 0])); for (const r of wRows) wc[r.choice] = r.n;
  const wTotal = wc.w + wc.b + wc.d;
  const winKey = Object.keys(RESULT_OF).find((k) => RESULT_OF[k] === g.result);
  const mRows = await d.prepare('SELECT san, count(*) AS n FROM prediction_move WHERE game_key = ? AND ply = ? GROUP BY san ORDER BY n DESC, san LIMIT 5').all(g.key, ply);
  const mTotal = (await d.prepare('SELECT count(*) AS n FROM prediction_move WHERE game_key = ? AND ply = ?').get(g.key, ply)).n;
  // the latest answered round that had predictions, among the last two moves (White's and Black's)
  let last = null;
  const lpRow = ply > 0 ? await d.prepare('SELECT max(ply) AS p FROM prediction_move WHERE game_key = ? AND ply < ? AND ply >= ?').get(g.key, ply, ply - 2) : null;
  if (lpRow?.p != null) {
    const lp = lpRow.p;
    const lt = (await d.prepare('SELECT count(*) AS n, sum(CASE WHEN san = actual_san THEN 1 ELSE 0 END) AS ok FROM prediction_move WHERE game_key = ? AND ply = ?').get(g.key, lp));
    if (lt.n) {
      const top = await d.prepare('SELECT san, count(*) AS n FROM prediction_move WHERE game_key = ? AND ply = ? GROUP BY san ORDER BY n DESC, san LIMIT 1').get(g.key, lp);
      last = { ply: lp, actual: g.sans[lp], total: lt.n, correct: lt.ok || 0, correctPct: pct(lt.ok || 0, lt.n), top: top?.san || null };
    }
  }
  const acc = await d.prepare('SELECT count(*) AS n, sum(CASE WHEN san = actual_san THEN 1 ELSE 0 END) AS ok FROM prediction_move WHERE game_key = ? AND actual_san IS NOT NULL').get(g.key);
  const players = await d.prepare('SELECT count(*) AS n FROM (SELECT user_id FROM prediction_winner WHERE game_key = ? UNION SELECT user_id FROM prediction_move WHERE game_key = ?)').get(g.key, g.key);
  const out = {
    game: g.key, ply, live: g.live, result: g.result,
    winner: { open: winnerOpen, deadlinePly: WINNER_DEADLINE_PLY, total: wTotal, pct: { w: pct(wc.w, wTotal), b: pct(wc.b, wTotal), d: pct(wc.d, wTotal) }, counts: wc,
      correctPct: !g.live && winKey && wTotal ? pct(wc[winKey], wTotal) : null },
    move: { open: moveOpen, ply, total: mTotal, top: mRows.map((r) => ({ san: r.san, n: r.n, pct: pct(r.n, mTotal) })) },
    last,
    community: { participants: players.n, moveAccuracy: acc.n ? pct(acc.ok || 0, acc.n) : null, resolvedMoves: acc.n },
    mine: null,
  };
  if (user) {
    const w = await d.prepare('SELECT choice FROM prediction_winner WHERE game_key = ? AND user_id = ?').get(g.key, user.id);
    const m = await d.prepare('SELECT san FROM prediction_move WHERE game_key = ? AND ply = ? AND user_id = ?').get(g.key, ply, user.id);
    const lm = last ? await d.prepare('SELECT san, actual_san FROM prediction_move WHERE game_key = ? AND ply = ? AND user_id = ?').get(g.key, last.ply, user.id) : null;
    out.mine = { winner: w?.choice || null, move: m?.san || null, lastMove: lm ? { san: lm.san, actual: lm.actual_san, correct: lm.san === lm.actual_san } : null };
  }
  return out;
}

export async function predictWinner(g, user, streamId, choice) {
  if (!CHOICES.includes(choice)) throw bad('Choose White, Black or a draw.');
  if (!g.live) throw new HttpError(409, 'The game is over: predictions are closed.');
  if (g.sans.length >= WINNER_DEADLINE_PLY) throw new HttpError(409, 'Predictions for this game closed after move 15.');
  const [white, black] = names(g), ts = now();
  await getDb().prepare(`INSERT INTO prediction_winner(game_key, user_id, stream_id, choice, ply, white, black, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(game_key, user_id) DO UPDATE SET choice = excluded.choice, ply = excluded.ply, updated_at = excluded.updated_at`).run(g.key, user.id, streamId, choice, g.sans.length, white, black, ts, ts);
}

// `ply` is the number of moves the player saw; if a move was played meanwhile, the round is closed.
export async function predictMove(g, user, streamId, ply, uci) {
  if (!g.live || !g.fen) throw new HttpError(409, 'The game is over: predictions are closed.');
  if (!Number.isInteger(ply) || ply !== g.sans.length) throw new HttpError(409, 'That move has already been played. Predict the next one.');
  if (typeof uci !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) throw bad('Choose a move on the board.');
  let mv = null;
  try { mv = new Chess(g.fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined }); } catch { mv = null; }
  if (!mv) throw bad('That move is not legal in this position.');
  const [white, black] = names(g);
  await getDb().prepare(`INSERT INTO prediction_move(game_key, ply, user_id, stream_id, uci, san, white, black, created_at) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(game_key, ply, user_id) DO UPDATE SET uci = excluded.uci, san = excluded.san, created_at = excluded.created_at`).run(g.key, ply, user.id, streamId, mv.from + mv.to + (mv.promotion || ''), mv.san, white, black, now());
  return mv.san;
}

// Learning badges: shown on the history page only. No value, no rewards, no effect on anything else.
const BADGES = [
  { id: 'first', name: 'First prediction', test: (s) => s.total >= 1 },
  { id: 'eye5', name: 'Sharp eye: 5 moves guessed', test: (s) => s.movesCorrect >= 5 },
  { id: 'eye25', name: 'Move reader: 25 moves guessed', test: (s) => s.movesCorrect >= 25 },
  { id: 'result3', name: 'Result reader: 3 winners guessed', test: (s) => s.winnersCorrect >= 3 },
  { id: 'regular', name: 'Regular viewer: 10 games followed', test: (s) => s.games >= 10 },
];

export async function history(user) {
  const d = getDb();
  const w = await d.prepare('SELECT game_key, stream_id, choice, ply, white, black, result, updated_at FROM prediction_winner WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100').all(user.id);
  const m = await d.prepare('SELECT game_key, stream_id, ply, san, actual_san, white, black, created_at FROM prediction_move WHERE user_id = ? ORDER BY created_at DESC LIMIT 200').all(user.id);
  const items = [
    ...w.map((r) => ({ kind: 'winner', game: r.game_key, stream: r.stream_id, white: r.white, black: r.black, pick: r.choice, actual: r.result || null,
      status: r.result ? (RESULT_OF[r.choice] === r.result ? 'correct' : 'wrong') : 'pending', at: r.updated_at })),
    ...m.map((r) => ({ kind: 'move', game: r.game_key, stream: r.stream_id, white: r.white, black: r.black, ply: r.ply, pick: r.san, actual: r.actual_san || null,
      status: r.actual_san ? (r.actual_san === r.san ? 'correct' : 'wrong') : 'pending', at: r.created_at })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 150);
  const totals = await d.prepare(`SELECT
      (SELECT count(*) FROM prediction_move WHERE user_id = ?) AS moves,
      (SELECT count(*) FROM prediction_move WHERE user_id = ? AND actual_san IS NOT NULL) AS movesDone,
      (SELECT count(*) FROM prediction_move WHERE user_id = ? AND actual_san = san) AS movesCorrect,
      (SELECT count(*) FROM prediction_winner WHERE user_id = ?) AS winners,
      (SELECT count(*) FROM prediction_winner WHERE user_id = ? AND result IS NOT NULL) AS winnersDone,
      (SELECT count(*) FROM prediction_winner WHERE user_id = ? AND ((choice = 'w' AND result = '1-0') OR (choice = 'b' AND result = '0-1') OR (choice = 'd' AND result = '1/2-1/2'))) AS winnersCorrect,
      (SELECT count(*) FROM (SELECT game_key FROM prediction_move WHERE user_id = ? UNION SELECT game_key FROM prediction_winner WHERE user_id = ?)) AS games`)
    .get(user.id, user.id, user.id, user.id, user.id, user.id, user.id, user.id);
  const s = { ...totals, total: totals.moves + totals.winners };
  const done = s.movesDone + s.winnersDone, ok = s.movesCorrect + s.winnersCorrect;
  return {
    items,
    summary: { total: s.total, resolved: done, correct: ok, accuracy: done ? pct(ok, done) : null,
      moves: { total: s.moves, resolved: s.movesDone, correct: s.movesCorrect }, winners: { total: s.winners, resolved: s.winnersDone, correct: s.winnersCorrect }, games: s.games },
    badges: BADGES.map((b) => ({ id: b.id, name: b.name, earned: b.test(s) })),
  };
}
