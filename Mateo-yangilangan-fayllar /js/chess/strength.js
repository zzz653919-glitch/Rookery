// Computer difficulty → real playing strength for Stockfish (levels 1–8 of the "Play the computer" screen).
//
// Why two modes: Stockfish's own weakening has a floor. UCI_Elo cannot go below 1320 and even "Skill Level 0" never
// leaves a piece hanging or ignores a free one, so it plays far above a real beginner. The lowest levels therefore use a
// "human" move choice: Stockfish evaluates EVERY legal move (MultiPV), then a move is drawn the way a player of that
// level chooses — usually a reasonable move, sometimes a weaker one, and now and then an outright blunder.
// From the intermediate levels up, Stockfish's calibrated strength limit (UCI_LimitStrength + UCI_Elo) is used, and
// the top level plays at full strength.
//
//   level  name (en / uz / ru)                        band          approx. strength
//   1      Rookie / Yangi boshlovchi / Новобранец     beginner      ~400
//   2      Beginner / Boshlovchi / Новичок            beginner      ~700
//   3      Casual / Havaskor / Любитель               easy          ~1000
//   4      Club / Klub o'yinchisi / Клубный игрок     medium        ~1500 (UCI_Elo)
//   5      Strong / Kuchli / Сильный                  medium-hard   ~1800 (UCI_Elo)
//   6      Advanced / Ilg'or / Продвинутый            hard          ~2100 (UCI_Elo)
//   7      Expert / Ekspert / Эксперт                 hard+         ~2500 (UCI_Elo)
//   8      Maximum / Maksimal / Максимум              professional  full Stockfish
//
// The numbers were checked with engine-vs-engine matches (each level must beat the one below it).

// human mode:  depth   = how deep Stockfish evaluates each candidate (what this player can "see" is decided by the choice below)
//              temp    = how much worse a move may be and still be picked (centipawns; higher = more mistakes)
//              blunder = chance of a careless move instead of a considered one
//              slip    = how bad a careless move may be (centipawns; Infinity = any legal move)
//              clamp   = evaluations are capped here, so a winning but not-yet-mating move still looks "good enough"
//                        (beginners often miss mate in one or the fastest win)
export const STRENGTH = {
  1: { mode: 'human', band: 'beginner', approxElo: 400, depth: 4, temp: 260, blunder: 0.30, slip: Infinity, clamp: 900, maxMs: 700 },
  2: { mode: 'human', band: 'beginner', approxElo: 700, depth: 5, temp: 150, blunder: 0.16, slip: Infinity, clamp: 1100, maxMs: 800 },
  3: { mode: 'human', band: 'easy', approxElo: 1000, depth: 5, temp: 95, blunder: 0.09, slip: 450, clamp: 1500, maxMs: 900 },
  4: { mode: 'engine', band: 'medium', approxElo: 1500, elo: 1500, maxMs: 700 },
  5: { mode: 'engine', band: 'medium-hard', approxElo: 1800, elo: 1800, maxMs: 1000 },
  6: { mode: 'engine', band: 'hard', approxElo: 2100, elo: 2100, maxMs: 1400 },
  7: { mode: 'engine', band: 'hard', approxElo: 2500, elo: 2500, maxMs: 2000 },
  8: { mode: 'full', band: 'professional', approxElo: 3000, maxMs: 3000 },
};

export const strengthFor = (level) => (level ? STRENGTH[Math.max(1, Math.min(8, Math.round(level)))] : { mode: 'full', maxMs: 8000 });

// The UCI commands that configure Stockfish for one search. Every search sends ALL of them, so a hint or an analysis
// (full strength) can never leak into a game, and a new level takes effect on the very next move.
export function uciOptions(S, legalCount = 1) {
  const human = S.mode === 'human';
  const limited = S.mode === 'engine';
  return [
    `setoption name MultiPV value ${human ? Math.max(1, Math.min(256, legalCount)) : 1}`,
    `setoption name UCI_LimitStrength value ${limited ? 'true' : 'false'}`,
    ...(limited ? [`setoption name UCI_Elo value ${Math.max(1320, Math.min(3190, S.elo))}`] : []),
    'setoption name Skill Level value 20',
  ];
}

// The "go" command. Human levels search to a fixed depth (bounded in time); the others search for a time.
export function goCommand(S, { timeMs, depth } = {}) {
  const movetime = Math.max(30, Math.min(timeMs || 1500, S.maxMs || 8000));
  if (S.mode === 'human') return { cmd: `go depth ${S.depth} movetime ${Math.max(movetime, 250)}`, movetime: Math.max(movetime, 250) };
  return { cmd: `go movetime ${movetime}${depth ? ' depth ' + depth : ''}`, movetime };
}

const MATE = 30000;
// Reads Stockfish "info" lines into one entry per root move: the deepest evaluation seen for it.
export function parseCandidates(lines) {
  const byMove = new Map();
  for (const l of lines) {
    const m = /^info .*?\bdepth (\d+)\b.*?\bscore (cp|mate) (-?\d+)(?: (?:upper|lower)bound)?.*?\bpv (.+)$/.exec(l);
    if (!m) continue;
    const depth = +m[1];
    const raw = +m[3];
    const score = m[2] === 'cp' ? raw : (raw > 0 ? 1 : -1) * (MATE - Math.abs(raw) * 2);
    const pv = m[4].trim().split(/\s+/);
    const prev = byMove.get(pv[0]);
    if (!prev || depth >= prev.depth) byMove.set(pv[0], { move: pv[0], score, depth, pv, mate: m[2] === 'mate' ? raw : null });
  }
  return [...byMove.values()].sort((a, b) => b.score - a.score);
}

// Picks the move a player of this level would play from Stockfish's evaluation of every legal move.
// candidates: [{ move, score }] (score = centipawns for the side to move); legal: all legal moves in UCI form.
export function chooseHumanMove(S, candidates, legal, rng = Math.random) {
  if (!candidates.length) return legal.length ? { move: legal[Math.floor(rng() * legal.length)], kind: 'random' } : null;
  const clamp = (x) => Math.max(-S.clamp, Math.min(S.clamp, x));
  const best = clamp(candidates[0].score);
  const scored = candidates.map((c) => ({ ...c, loss: best - clamp(c.score) }));
  // moves Stockfish did not report (should not happen with MultiPV = number of legal moves) count as bad but possible
  const known = new Set(scored.map((c) => c.move));
  for (const mv of legal) if (!known.has(mv)) scored.push({ move: mv, score: -S.clamp, loss: best + S.clamp });

  if (rng() < S.blunder) {
    const pool = scored.filter((c) => c.loss <= S.slip);
    const from = pool.length ? pool : scored;
    return { ...from[Math.floor(rng() * from.length)], kind: 'careless' };
  }
  // considered move: the smaller the loss, the likelier the move (softmax over the loss)
  const weights = scored.map((c) => Math.exp(-c.loss / S.temp));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < scored.length; i++) { r -= weights[i]; if (r <= 0) return { ...scored[i], kind: 'considered' }; }
  return { ...scored[0], kind: 'considered' };
}
