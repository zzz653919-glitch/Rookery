// Stockfish 19 (lite, single-threaded WebAssembly) in a Web Worker, driven through the UCI protocol.
// Used for every computer opponent, hints and analysis. If it cannot start (old browser, blocked worker) the callers fall back to
// the small built-in engine, so Mateo keeps working everywhere. See engine/stockfish/NOTICE.md for the license.
import { sqToName, mFrom, mTo } from './chess/rules.js';
import { STRENGTH, strengthFor, uciOptions, goCommand, parseCandidates, chooseHumanMove } from './chess/strength.js';

const SF_URL = new URL('../engine/stockfish/stockfish-19-lite-single.js', import.meta.url);

// Difficulty levels 1–8 → Stockfish strength: see js/chess/strength.js (human-like choice for the beginner levels,
// UCI_LimitStrength/UCI_Elo for the middle levels, full strength at the top).

export class StockfishClient {
  constructor() { this.worker = null; this.booting = null; this.usable = true; this.listeners = new Set(); this.busy = Promise.resolve(); this.token = 0; }

  start() {
    if (!this.usable) return Promise.reject(new Error('stockfish unavailable'));
    if (!this.booting) this.booting = this.boot().catch((e) => { this.usable = false; this.booting = null; this.terminate(); throw e; });
    return this.booting;
  }

  async boot() {
    if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') throw new Error('no worker / wasm support');
    this.worker = new Worker(SF_URL);
    this.worker.onmessage = (ev) => { const line = String(ev.data); for (const fn of [...this.listeners]) fn(line); };
    this.worker.onerror = (e) => { this.usable = false; throw new Error('stockfish worker error ' + (e.message || '')); };
    await this.command('uci', (l) => l.startsWith('uciok'), 20000);
    await this.command('isready', (l) => l.startsWith('readyok'), 20000);
    this.send('setoption name Hash value 16');
  }

  send(cmd) { this.worker.postMessage(cmd); }

  // Sends a command and waits for a line that satisfies `done`; resolves with all lines seen in between.
  command(cmd, done, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const lines = [];
      const timer = setTimeout(() => { this.listeners.delete(fn); reject(new Error('stockfish timeout')); }, timeoutMs);
      const fn = (line) => { lines.push(line); if (done(line)) { clearTimeout(timer); this.listeners.delete(fn); resolve(lines); } };
      this.listeners.add(fn);
      this.send(cmd);
    });
  }

  async newGame() { await this.start(); this.send('ucinewgame'); }

  // Same result shape as the built-in engine: { move: {from,to,promotion,san}, score (centipawns, side to move), depth, pv }.
  // opts: { level, timeMs, depth }  (no level = full strength, used for hints)
  async search(game, opts = {}) {
    await this.start();
    const my = ++this.token;
    // one search at a time: wait for the previous one (cancel() sends "stop" first)
    const run = this.busy.then(() => this.run(game, opts, my));
    this.busy = run.catch(() => {});
    return run;
  }

  async run(game, opts, my) {
    if (my !== this.token) throw new Error('cancelled');
    // a game move uses the level's strength; a hint or an analysis (no level) uses full strength
    const S = opts.level ? strengthFor(opts.level) : strengthFor(0);
    const verbose = game.moves({ verbose: true });
    if (!verbose.length) return { move: null, score: 0, depth: 0, pv: [] };
    const hist = game.history({ verbose: true });
    const moves = hist.map((h) => h.from + h.to + (h.promotion || '')).join(' ');
    for (const cmd of uciOptions(S, verbose.length)) this.send(cmd);
    this.send(`position fen ${game.startFen}${moves ? ' moves ' + moves : ''}`);
    const { cmd, movetime } = goCommand(S, { timeMs: opts.timeMs, depth: opts.depth });
    const lines = await this.command(cmd, (l) => l.startsWith('bestmove'), movetime + 8000);
    if (my !== this.token) throw new Error('cancelled');
    const best = lines.at(-1).split(/\s+/)[1];
    if (!best || best === '(none)') return { move: null, score: 0, depth: 0, pv: [] };
    const uci = (x) => x.from + x.to + (x.promotion || '');
    const candidates = parseCandidates(lines);
    let pick = candidates.find((c) => c.move === best) || { move: best, score: 0, depth: 0, pv: [best] };
    if (S.mode === 'human') pick = chooseHumanMove(S, candidates, verbose.map(uci)) || pick;
    const mv = verbose.find((x) => uci(x) === pick.move || (x.from + x.to === pick.move.slice(0, 4) && !pick.move[4] && !x.promotion));
    if (!mv) throw new Error('stockfish returned an unexpected move: ' + pick.move);
    return { move: { from: mv.from, to: mv.to, promotion: mv.promotion, san: mv.san }, score: pick.score ?? 0, depth: pick.depth ?? 0, pv: pick.pv || [pick.move] };
  }

  cancel() { this.token++; if (this.worker) { try { this.send('stop'); } catch { /* ignore */ } } }
  terminate() { try { this.worker?.terminate(); } catch { /* ignore */ } this.worker = null; this.listeners.clear(); }
}

export const stockfish = new StockfishClient();
export { STRENGTH as LEVEL_SETTINGS, sqToName, mFrom, mTo };
