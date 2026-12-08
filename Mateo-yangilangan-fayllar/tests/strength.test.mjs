// Computer difficulty → Stockfish strength (js/chess/strength.js): every level has its own configuration, the beginner
// levels really make beginner mistakes, and full strength never leaks into a limited level.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRENGTH, strengthFor, uciOptions, goCommand, parseCandidates, chooseHumanMove } from '../js/chess/strength.js';

// small deterministic random generator so the statistics below are reproducible
const seeded = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

test('every level 1–8 has its own configuration, ordered from weakest to strongest', () => {
  const levels = Object.keys(STRENGTH).map(Number);
  assert.deepEqual(levels, [1, 2, 3, 4, 5, 6, 7, 8]);
  for (let l = 2; l <= 8; l++) assert.ok(STRENGTH[l].approxElo > STRENGTH[l - 1].approxElo, `level ${l} must be stronger than ${l - 1}`);
  // beginner and easy levels: human-like choice with fewer mistakes as the level rises
  for (const l of [1, 2, 3]) assert.equal(STRENGTH[l].mode, 'human');
  assert.ok(STRENGTH[1].blunder > STRENGTH[2].blunder && STRENGTH[2].blunder > STRENGTH[3].blunder);
  assert.ok(STRENGTH[1].temp > STRENGTH[2].temp && STRENGTH[2].temp > STRENGTH[3].temp);
  // middle levels: Stockfish's calibrated limit, within its supported range; only level 8 is full strength
  for (const l of [4, 5, 6, 7]) { assert.equal(STRENGTH[l].mode, 'engine'); assert.ok(STRENGTH[l].elo >= 1320 && STRENGTH[l].elo <= 3190); }
  assert.equal(STRENGTH[8].mode, 'full');
  assert.equal(Object.values(STRENGTH).filter((s) => s.mode === 'full').length, 1);
  assert.equal(strengthFor(0).mode, 'full', 'hints and analysis (no level) use full strength');
  assert.equal(strengthFor(99), STRENGTH[8]); assert.equal(strengthFor(-3), STRENGTH[1]);
});

test('each search sends the complete option set, so a hint or a previous level never leaks into the next move', () => {
  const beginner = uciOptions(STRENGTH[1], 27);
  assert.ok(beginner.includes('setoption name MultiPV value 27'), 'beginner levels evaluate every legal move');
  assert.ok(beginner.includes('setoption name UCI_LimitStrength value false'));
  const club = uciOptions(STRENGTH[4], 27);
  assert.ok(club.includes('setoption name MultiPV value 1'));
  assert.ok(club.includes('setoption name UCI_LimitStrength value true'));
  assert.ok(club.includes('setoption name UCI_Elo value 1500'));
  for (const S of [STRENGTH[8], strengthFor(0)]) {
    const o = uciOptions(S, 27);
    assert.ok(o.includes('setoption name MultiPV value 1') && o.includes('setoption name UCI_LimitStrength value false') && o.includes('setoption name Skill Level value 20'));
  }
  assert.match(goCommand(STRENGTH[1], { timeMs: 400 }).cmd, /^go depth 4 movetime \d+$/);
  assert.equal(goCommand(STRENGTH[8], { timeMs: 1500 }).cmd, 'go movetime 1500');
  assert.equal(goCommand(strengthFor(0), { timeMs: 900, depth: 5 }).cmd, 'go movetime 900 depth 5');
});

test('Stockfish MultiPV output becomes one evaluated candidate per move (deepest result wins, mates are scored)', () => {
  const c = parseCandidates([
    'info depth 3 seldepth 4 multipv 1 score cp 40 nodes 10 pv e2e4 e7e5',
    'info depth 3 seldepth 4 multipv 2 score cp 10 nodes 10 pv d2d4',
    'info depth 4 seldepth 5 multipv 1 score cp 35 upperbound nodes 20 pv e2e4 c7c5',
    'info depth 4 seldepth 5 multipv 2 score mate 1 nodes 20 pv d1h5',
    'info depth 4 seldepth 5 multipv 3 score cp -700 nodes 20 pv g2g4',
    'bestmove d1h5',
  ]);
  assert.deepEqual(c.map((x) => x.move), ['d1h5', 'e2e4', 'd2d4', 'g2g4']);
  assert.equal(c[1].score, 35); assert.equal(c[1].depth, 4);
  assert.ok(c[0].score > 20000);
});

// A position with one clearly best move (win a piece), several ordinary moves and one that hangs the queen.
const CANDS = [
  { move: 'best', score: 320 },
  ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((m, i) => ({ move: m, score: 20 - i * 5 })),
  { move: 'hangsQueen', score: -880 },
];
const LEGAL = CANDS.map((c) => c.move);
function stats(level, n = 4000) {
  const rng = seeded(level * 7919); const S = STRENGTH[level];
  let best = 0, queen = 0, loss = 0;
  for (let i = 0; i < n; i++) {
    const m = chooseHumanMove(S, CANDS, LEGAL, rng);
    if (m.move === 'best') best++; if (m.move === 'hangsQueen') queen++;
    loss += 320 - CANDS.find((c) => c.move === m.move).score;
  }
  return { best: best / n, queen: queen / n, loss: loss / n };
}

test('beginner levels really play like beginners: they often miss the win and sometimes hang the queen', () => {
  const [l1, l2, l3] = [stats(1), stats(2), stats(3)];
  // a beginner finds the free piece only part of the time …
  assert.ok(l1.best < 0.5, `level 1 found the best move too often: ${l1.best}`);
  // … and now and then simply blunders the queen; the easy level (3) never makes that kind of blunder
  assert.ok(l1.queen > 0.01, `level 1 never blundered: ${l1.queen}`);
  assert.equal(l3.queen, 0);
  // each level finds the best move more often and loses less on average than the level below it
  assert.ok(l1.best < l2.best && l2.best < l3.best, JSON.stringify({ l1, l2, l3 }));
  assert.ok(l1.loss > l2.loss && l2.loss > l3.loss, JSON.stringify({ l1, l2, l3 }));
  assert.ok(l3.best > 0.6, `the easy level should usually take a free piece: ${l3.best}`);
});

test('mate in one: the easy level almost always finds it, the lowest level sometimes overlooks it', () => {
  const cands = [{ move: 'mate', score: 29998 }, { move: 'x', score: 450 }, { move: 'y', score: 120 }, { move: 'z', score: 0 }, { move: 'w', score: -50 }];
  const legal = cands.map((c) => c.move);
  const rate = (level) => { const rng = seeded(level + 11); let k = 0; for (let i = 0; i < 3000; i++) if (chooseHumanMove(STRENGTH[level], cands, legal, rng).move === 'mate') k++; return k / 3000; };
  const r1 = rate(1), r3 = rate(3);
  assert.ok(r3 > 0.9, `level 3 mate rate ${r3}`);
  assert.ok(r1 < r3 && r1 < 0.9, `level 1 mate rate ${r1}`);
});

test('a move Stockfish did not report is still possible and never breaks the choice', () => {
  const m = chooseHumanMove(STRENGTH[1], [{ move: 'e2e4', score: 30 }], ['e2e4', 'a2a3'], () => 0.01);
  assert.ok(['e2e4', 'a2a3'].includes(m.move));
  assert.equal(chooseHumanMove(STRENGTH[1], [], [], Math.random), null);
});

test('the player level picks a matching computer: a beginner never meets a strong engine, an expert meets full strength', async () => {
  const { LEVELS, levelToEngine } = await import('../js/data/levels.js');
  const engine = Object.fromEntries(LEVELS.map((l) => [l.id, levelToEngine(l.id)]));
  assert.equal(strengthFor(engine.beginner).band, 'beginner');
  assert.ok(strengthFor(engine.beginner).approxElo <= 800);
  assert.equal(strengthFor(engine.elementary).band, 'easy');
  assert.equal(strengthFor(engine.intermediate).band, 'medium');
  assert.equal(strengthFor(engine.advanced).band, 'hard');
  assert.equal(strengthFor(engine.expert).mode, 'full');
  const order = LEVELS.map((l) => strengthFor(levelToEngine(l.id)).approxElo);
  for (let i = 1; i < order.length; i++) assert.ok(order[i] > order[i - 1]);
});
