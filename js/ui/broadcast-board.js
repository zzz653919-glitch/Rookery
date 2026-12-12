// The live board of a stream page: a game selector, an animated board, both players with their clocks, the move list with
// replay controls, PGN export and an evaluation bar. Games come from GET /api/streams/:id/games (the streamer's Mateo games
// and the live round of the linked tournament); the selected Mateo game is also followed through /api/games/:id/poll, the
// same cheap request the game page uses. Nothing is simulated: positions are rebuilt from the real move list, an update that
// is older than what the page already shows is ignored, and stepping through old moves never touches the real game.
// The evaluation is Stockfish running in this browser, one short search per position, cached, and only while switched on.
import { t } from '../i18n/core.js';
import { esc, icon, toast } from './dom.js';
import { get } from '../net.js';
import { Chess } from '../chess/rules.js';
import { BoardView, piecesFromGame, legalTargetsFor } from './board.js';
import { avatarHtml as userAvatar } from './user.js';
import { avatarHtml as nameAvatar, flagOf, nameOf, clockText, resultLabel, pairs, hydrateFide } from './world.js';
import { miniBoard } from './mini.js';
import { isNewer } from './broadcast-merge.js';
import { mountPredictions } from './predictions.js';

const LIST_MS = 6000, GAME_MS = 2000, MAX_BACKOFF = 20000;
const EVAL_KEY = 'mateo:stream-eval', THEME_KEY = 'mateo:stream-board', SPEED_KEY = 'mateo:replay-speed';
const SPEEDS = [0.5, 1, 2], STEP_MS = 1100;
const pref = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

export function mountBroadcastBoard(root, { streamId, streamer = null, onCount = () => {} }) {
  let disposed = false, games = new Map(), order = [], sel = null, viewPly = null, flipped = false, received = new Map();
  let listTimer = null, gameTimer = null, tickTimer = null, fails = 0, board = null, round = null, firstLoad = true;
  let evalOn = pref(EVAL_KEY, matchMedia('(min-width: 900px)').matches ? '1' : '0') === '1';
  let boardTheme = pref(THEME_KEY, 'auto');
  const evals = new Map(); let evalToken = 0, sf = null;
  // instant replay: this viewer's own playback of the real moves; the game, its clocks and other viewers are untouched
  let replay = null, replayTimer = null, lastShown = -1, pred = null;
  let replaySpeed = SPEEDS.includes(Number(pref(SPEED_KEY, '1'))) ? Number(pref(SPEED_KEY, '1')) : 1;
  // positions of the selected game, rebuilt when its moves change: fens[i] is the position after i plies
  let line = { key: null, sig: '', fens: [], moves: [], pgnGame: null };

  root.innerHTML = `<div class="bb-wait">${icon('refresh', 18)} ${t('Loading the games…')}</div>`;

  const cur = () => (sel ? games.get(sel) : null);
  const visible = () => !document.hidden;

  // ---------------------------------------------------------------- data
  async function pollList() {
    if (disposed) return;
    if (!visible()) return scheduleList(LIST_MS);
    let r;
    try { r = await get(`/api/streams/${streamId}/games`); }
    catch {
      fails++; setConn(false); scheduleList(Math.min(MAX_BACKOFF, LIST_MS * 2 ** Math.min(fails, 3)));
      if (firstLoad) root.innerHTML = `<div class="bb-wait">${t('The games could not be loaded. Trying again…')}</div>`;
      return;
    }
    if (disposed) return;
    scheduleList(LIST_MS);
    fails = 0; round = r.round;
    const keys = [];
    for (const g of r.games) { keys.push(g.key); if (isNewer(games.get(g.key), g)) { games.set(g.key, g); received.set(g.key, Date.now()); } }
    for (const k of [...games.keys()]) if (!keys.includes(k)) { games.delete(k); received.delete(k); }
    order = keys;
    if (!sel || !games.has(sel)) { sel = order.find((k) => games.get(k).live && games.get(k).plies > 0) || order.find((k) => games.get(k).live) || order[0] || null; viewPly = null; }
    onCount(order.length);
    render(); setConn(true);
  }
  const scheduleList = (ms) => { clearTimeout(listTimer); if (!disposed) listTimer = setTimeout(pollList, ms); };

  // the selected Mateo game is followed more closely (every 2 s), with its version so an unchanged game costs nothing
  async function pollGame() {
    if (disposed) return;
    const g = cur();
    if (!g || g.source !== 'mateo' || !g.live || !visible()) return scheduleGame(GAME_MS);
    let r;
    try { r = await get(`/api/games/${g.id}/poll?v=${g.version}`); fails = 0; setConn(true); }
    catch { fails++; setConn(false); }
    scheduleGame(GAME_MS);
    if (disposed || !r?.state) return;
    const st = r.state, live = st.status === 'active';
    const next = { ...g, version: st.version, live, result: live ? '*' : (['1-0', '0-1', '1/2-1/2'].includes(st.result) ? st.result : '*'), reason: st.reason || null, fen: st.fen, sans: st.sans, plies: st.sans.length, turn: st.turn, check: st.check || null,
      clocks: { w: st.clock.w / 1000, b: st.clock.b / 1000, running: !!st.clock.running && live, kind: 'live' } };
    if (isNewer(games.get(g.key), next)) { games.set(g.key, next); received.set(g.key, Date.now()); if (sel === g.key) update(); }
  }
  const scheduleGame = (ms) => { clearTimeout(gameTimer); if (!disposed) gameTimer = setTimeout(pollGame, ms); };
  const onVis = () => { if (visible()) { pollList(); pollGame(); } };
  document.addEventListener('visibilitychange', onVis);

  function setConn(ok) { const el = root.querySelector('.bb-conn'); if (el) el.hidden = ok; }

  // ---------------------------------------------------------------- positions
  function rebuild(g) {
    const sig = `${g.key}|${g.sans.length}|${g.sans[g.sans.length - 1] || ''}`;
    if (line.sig === sig) return;
    const ch = new Chess(); const fens = [ch.fen()], moves = [];
    for (const san of g.sans) { const mv = ch.move(san); if (!mv) break; moves.push({ from: mv.from, to: mv.to, san: mv.san }); fens.push(ch.fen()); }
    line = { key: g.key, sig, fens, moves, pgnGame: ch };
  }
  const plyNow = () => line.moves.length;
  const shownPly = () => (viewPly == null ? plyNow() : Math.min(viewPly, plyNow()));
  const gameAt = (ply) => new Chess(line.fens[ply]);

  // ---------------------------------------------------------------- render
  function render() {
    firstLoad = false;
    const g = cur();
    if (!g) {
      const msg = round?.status === 'upcoming' ? t('The tournament has not started yet. Its games appear here as soon as the round begins.')
        : round?.event ? t('No game of {event} is being played right now.', { event: round.event.name }) : t('No game is shown with this stream right now. When the streamer plays on Mateo, the game appears here by itself.');
      root.innerHTML = `<div class="bb-empty">${icon('swords', 22)}<p>${esc(msg)}</p></div>`; destroyBoard(); pred?.dispose(); pred = null; return;
    }
    if (root.querySelector('.bb') && root.dataset.key === g.key) { update(); return; }
    root.dataset.key = g.key; destroyBoard(); viewPly = null; stopReplay(); lastShown = -1;
    // the streamer's games are shown from the streamer's side, like on their own screen
    flipped = !!streamer && g.source === 'mateo' && g.black?.username?.toLowerCase() === streamer.toLowerCase(); line = { key: null, sig: '', fens: [], moves: [], pgnGame: null };
    root.innerHTML = `
      <div class="bb">
        <div class="bb-conn" hidden>${icon('wifioff', 16)} ${t('Connection lost — reconnecting…')}</div>
        <div class="bb-picker" ${order.length > 1 ? '' : 'hidden'}><div class="bb-picker-h"><b>${t('Games')}</b><small class="muted">${esc(round?.name || '')}</small></div><div class="bb-cards"></div></div>
        <div class="bb-main">
          <div class="bb-stage">
            <div class="bb-player" data-side="top"></div>
            <div class="bb-boardrow">
              <span class="bb-replay-badge" hidden>${icon('refresh', 13)} ${t('REPLAY')}</span>
              <div class="bb-eval" ${evalOn ? '' : 'hidden'} aria-hidden="true"><i></i><b></b></div>
              <div class="bb-board"></div>
            </div>
            <div class="bb-player" data-side="bottom"></div>
          </div>
          <div class="bb-side">
            <div class="bb-status"></div>
            <div class="bb-history" hidden><span></span><button class="btn sm primary" type="button" data-live>${icon('next', 14)} ${t('Back to live')}</button></div>
            <div class="bb-moves" role="list" aria-label="${esc(t('Moves'))}"></div>
            <div class="bb-nav" role="group" aria-label="${esc(t('Move navigation'))}">
              <button class="btn sm" type="button" data-nav="first" title="${esc(t('First move'))}" aria-label="${esc(t('First move'))}">«</button>
              <button class="btn sm" type="button" data-nav="prev" title="${esc(t('Previous move'))}" aria-label="${esc(t('Previous move'))}">‹</button>
              <button class="btn sm" type="button" data-nav="next" title="${esc(t('Next move'))}" aria-label="${esc(t('Next move'))}">›</button>
              <button class="btn sm" type="button" data-nav="last" title="${esc(t('Latest move'))}" aria-label="${esc(t('Latest move'))}">»</button>
            </div>
            <div class="bb-replay" role="group" aria-label="${esc(t('Instant replay'))}">
              <span class="bb-replay-l">${t('Instant replay')}</span>
              <div class="bb-replay-row">
                <button class="btn sm" type="button" data-replay="1" title="${esc(t('Replay the last move'))}">${t('Last move')}</button>
                ${[3, 5, 10].map((n) => `<button class="btn sm" type="button" data-replay="${n}" title="${esc(t('Replay the last {n} moves', { n }))}" aria-label="${esc(t('Replay the last {n} moves', { n }))}">${n}</button>`).join('')}
                <button class="btn sm" type="button" data-pause disabled aria-label="${esc(t('Pause'))}" title="${esc(t('Pause'))}">⏸</button>
                <button class="btn sm" type="button" data-speed title="${esc(t('Replay speed'))}" aria-label="${esc(t('Replay speed'))}">${replaySpeed}×</button>
              </div>
            </div>
            <div class="bb-pred"></div>
            <div class="bb-tools">
              <button class="btn sm" type="button" data-flip>${icon('flip', 14)} ${t('Flip board')}</button>
              <button class="btn sm" type="button" data-theme>${icon(boardTheme === 'dark' ? 'sun' : 'moon', 14)} ${t(boardTheme === 'dark' ? 'Light board' : 'Dark board')}</button>
              <label class="bb-switch"><input type="checkbox" data-eval ${evalOn ? 'checked' : ''}> ${t('Evaluation')}</label>
              <button class="btn sm" type="button" data-copy>${icon('copy', 14)} PGN</button>
              <button class="btn sm" type="button" data-dl>${icon('download', 14)} PGN</button>
            </div>
            <p class="bb-note muted small"></p>
          </div>
        </div>
      </div>`;
    board = new BoardView(root.querySelector('.bb-board'), {
      orientation: 'w', interactive: true,
      // viewers may pick up a piece to see where it can go; nothing is ever played from here
      canSelect: (sq) => !!line.fens.length && !!gameAt(shownPly()).get(sq),
      legalTargets: (sq) => { const ch = gameAt(shownPly()); const p = ch.get(sq); return p && p.color === ch.turn() ? legalTargetsFor(ch, sq) : []; },
      // a move made on this board is never played: it is only a prediction, when the viewer asked to pick one
      onMove: async (m) => { if (pred?.isPicking()) pred.moveChosen(m); return false; },
    });
    pred?.dispose();
    pred = mountPredictions(root.querySelector('.bb-pred'), { streamId, onPickMode: (on) => {
      root.querySelector('.bb-stage')?.classList.toggle('bb-picking', on);
      if (on) { stopReplay(); viewPly = null; update(); }
    } });
    applyTheme();
    bindControls();
    update(true);
  }
  function destroyBoard() { if (board) { board.destroy(); board = null; } }

  function applyTheme() {
    const el = root.querySelector('.board'); if (!el) return;
    if (boardTheme === 'light') el.dataset.board = 'sand'; else if (boardTheme === 'dark') el.dataset.board = 'midnight';
    // a board colour chosen here by hand wins over the season / holiday design, on this board only
    if (boardTheme === 'light' || boardTheme === 'dark') el.dataset.skinOff = ''; else delete el.dataset.skinOff;
  }

  function bindControls() {
    root.querySelectorAll('[data-nav]').forEach((b) => { b.onclick = () => { stopReplay(); nav(b.dataset.nav); }; });
    root.querySelector('[data-live]').onclick = () => { stopReplay(); viewPly = null; update(); };
    root.querySelectorAll('[data-replay]').forEach((b) => { b.onclick = () => startReplay(+b.dataset.replay); });
    root.querySelector('[data-pause]').onclick = () => { if (!replay) return; replay.paused = !replay.paused; if (!replay.paused) scheduleReplay(); else clearTimeout(replayTimer); update(); };
    root.querySelector('[data-speed]').onclick = (e) => {
      replaySpeed = SPEEDS[(SPEEDS.indexOf(replaySpeed) + 1) % SPEEDS.length]; setPref(SPEED_KEY, String(replaySpeed));
      e.currentTarget.textContent = `${replaySpeed}×`; if (replay && !replay.paused) scheduleReplay();
    };
    root.querySelector('[data-flip]').onclick = () => { flipped = !flipped; update(true); };
    root.querySelector('[data-theme]').onclick = (e) => {
      boardTheme = boardTheme === 'dark' ? 'light' : 'dark'; setPref(THEME_KEY, boardTheme); board.applySettings(); applyTheme();
      e.currentTarget.innerHTML = `${icon(boardTheme === 'dark' ? 'sun' : 'moon', 14)} ${t(boardTheme === 'dark' ? 'Light board' : 'Dark board')}`;
    };
    root.querySelector('[data-eval]').onchange = (e) => { evalOn = e.target.checked; setPref(EVAL_KEY, evalOn ? '1' : '0'); root.querySelector('.bb-eval').hidden = !evalOn; if (!evalOn) { evalToken++; sf?.cancel(); } update(); };
    root.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(pgnText()); toast(t('PGN copied'), 'good'); } catch { toast(t('Copying is not allowed in this browser.'), 'bad'); } };
    root.querySelector('[data-dl]').onclick = () => {
      const g = cur(); const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([pgnText()], { type: 'application/x-chess-pgn' }));
      a.download = `mateo-${(nameOf(g.white?.name) || 'white').replace(/\W+/g, '_')}-${(nameOf(g.black?.name) || 'black').replace(/\W+/g, '_')}.pgn`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
  }
  // ---------------------------------------------------------------- instant replay
  // Starts n moves before the live position and plays them forward one by one, then returns to live.
  function startReplay(n) {
    const total = plyNow(); if (!total) return;
    clearTimeout(replayTimer);
    replay = { to: total, paused: false };
    viewPly = Math.max(0, total - n); update(); scheduleReplay();
  }
  function stopReplay() { replay = null; clearTimeout(replayTimer); }
  function scheduleReplay() { clearTimeout(replayTimer); if (!replay || replay.paused || disposed) return; replayTimer = setTimeout(stepReplay, Math.round(STEP_MS / replaySpeed)); }
  function stepReplay() {
    if (!replay || disposed) return;
    const p = shownPly(), n = plyNow();
    if (p >= replay.to || p >= n) { replay = null; viewPly = null; update(); return; }
    viewPly = p + 1 >= n ? null : p + 1;
    if (viewPly == null) replay = null;
    update(); scheduleReplay();
  }

  function nav(where) {
    const n = plyNow(), p = shownPly();
    const to = where === 'first' ? 0 : where === 'prev' ? Math.max(0, p - 1) : where === 'next' ? Math.min(n, p + 1) : n;
    viewPly = to >= n ? null : to; update();
  }
  const onKey = (e) => {
    if (!root.isConnected || !cur() || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable) return;
    if (e.key === 'ArrowLeft') { stopReplay(); nav('prev'); e.preventDefault(); } else if (e.key === 'ArrowRight') { stopReplay(); nav('next'); e.preventDefault(); }
  };
  document.addEventListener('keydown', onKey);

  function pgnText() {
    const g = cur(); rebuild(g);
    const h = { Event: g.source === 'official' ? (g.event || 'Broadcast') : 'Mateo game', Site: g.source === 'official' ? (g.url || 'Official broadcast') : `https://www.mateo.uz/game/${g.id}`, Round: g.round || '-', White: g.white?.name || 'White', Black: g.black?.name || 'Black', Result: g.result };
    if (g.white?.rating) h.WhiteElo = String(g.white.rating); if (g.black?.rating) h.BlackElo = String(g.black.rating);
    return line.pgnGame.pgn(h);
  }

  // what changes between renders: the board, players, clocks, the move list, the selector cards
  function update(force = false) {
    const g = cur(); if (!g || !board) return;
    rebuild(g);
    const n = plyNow(), p = shownPly();
    const orient = flipped ? 'b' : 'w';
    if (board.orientation !== orient) board.setOrientation(orient);
    const pos = gameAt(p);
    const mv = p > 0 ? line.moves[p - 1] : null;
    // one step forward (a new live move, the replay, "next") slides the piece; anything else jumps to the position
    const animate = !force && p === lastShown + 1;
    lastShown = p;
    board.setPosition(piecesFromGame(pos), animate ? mv : null);
    board.setLastMove(mv ? mv.from : null, mv ? mv.to : null);
    board.setCheck(pos.checkSquare());
    players(g, p);
    status(g);
    moves(p, n);
    const hist = root.querySelector('.bb-history');
    hist.hidden = viewPly == null;
    if (viewPly != null) {
      const san = mv ? `${Math.ceil(p / 2)}${p % 2 ? '.' : '…'} ${mv.san}` : t('Starting position');
      hist.querySelector('span').textContent = replay ? t('Replay: {move} ({n} of {total})', { move: san, n: p, total: replay.to })
        : g.live ? t('You are looking at {move}. The game goes on live.', { move: san }) : t('Move {n} of {total}', { n: p, total: n });
    }
    root.querySelector('.bb-replay-badge').hidden = viewPly == null;
    const pause = root.querySelector('[data-pause]');
    pause.disabled = !replay; pause.textContent = replay?.paused ? '▶' : '⏸';
    pause.setAttribute('aria-label', t(replay?.paused ? 'Resume' : 'Pause')); pause.title = pause.getAttribute('aria-label');
    hist.querySelector('[data-live]').innerHTML = `${icon('next', 14)} ${t(g.live ? 'Back to live' : 'Final position')}`;
    cards();
    pred?.setGame(g);
    analyse(pos, p, g);
    note(g);
  }

  function players(g, p) {
    const top = flipped ? 'w' : 'b', bottom = flipped ? 'b' : 'w';
    for (const [slot, side] of [['top', top], ['bottom', bottom]]) {
      const pl = side === 'w' ? g.white : g.black, el = root.querySelector(`.bb-player[data-side="${slot}"]`);
      const turn = g.live && g.turn === side && p === plyNow();
      const av = g.source === 'mateo' && pl ? userAvatar(pl, 34) : nameAvatar(pl?.name || '?', pl?.fide, 34);
      const name = g.source === 'mateo' && pl?.username ? `<a href="#/profile/${encodeURIComponent(pl.username)}">${esc(pl.username)}</a>` : esc(nameOf(pl?.name) || t(side === 'w' ? 'White' : 'Black'));
      el.className = `bb-player ${turn ? 'turn' : ''} ${side}`;
      el.innerHTML = `<span class="bb-who">${av}<span class="bb-name">${pl?.title ? `<b class="bb-title">${esc(pl.title)}</b> ` : ''}${name}${g.source === 'official' ? ` ${flagOf(pl?.fed)}` : ''}<small class="muted">${pl?.rating ? `${pl.rating}${pl.provisional ? '?' : ''}` : ''} · ${t(side === 'w' ? 'White' : 'Black')}</small></span></span>
        <span class="bb-clock ${turn && g.clocks.running ? 'run' : ''}" data-clock="${side}">${clockShown(g, side)}</span>`;
    }
    hydrateFide(root);
  }
  function clockShown(g, side) {
    let s = g.clocks[side]; if (s == null) return '–';
    if (g.clocks.running && g.turn === side) s = Math.max(0, s - (Date.now() - (received.get(g.key) || Date.now())) / 1000);
    const txt = clockText(Math.ceil(s));
    return s < 20 && g.clocks.running && g.turn === side ? `<span class="low">${txt}</span>` : txt;
  }
  const tick = () => { const g = cur(); if (!g || !g.clocks.running) return; for (const side of ['w', 'b']) { const el = root.querySelector(`[data-clock="${side}"]`); if (el) el.innerHTML = clockShown(g, side); } };
  tickTimer = setInterval(tick, 250);

  const REASON = { checkmate: 'Checkmate', resign: 'Resignation', resignation: 'Resignation', time: 'Time out', stalemate: 'Stalemate', agreement: 'Draw by agreement', repetition: 'Threefold repetition', insufficient: 'Insufficient material', '50-move': 'Fifty-move rule' };
  function status(g) {
    const el = root.querySelector('.bb-status');
    if (g.live) { el.innerHTML = `<span class="wchip s-live"><i class="dot"></i>${t('Live')}</span> <span class="muted small">${t(g.turn === 'w' ? 'White to move' : 'Black to move')}${g.source === 'official' && g.board ? ` · ${t('Board {n}', { n: g.board })}` : ''}</span>`; return; }
    const why = g.reason && REASON[String(g.reason).toLowerCase()] ? ` · ${t(REASON[String(g.reason).toLowerCase()])}` : '';
    el.innerHTML = g.result === '*' ? `<span class="wchip s-done">${t('Not started')}</span>` : `<span class="wchip s-done">${t('Finished')}</span> <b class="bb-result">${resultLabel(g.result)}</b><span class="muted small">${why}</span>`;
  }
  function moves(p, n) {
    const el = root.querySelector('.bb-moves');
    const sans = line.moves.map((m) => m.san);
    const sig = `${line.sig}|${p}`; if (el.dataset.sig === sig) return; el.dataset.sig = sig;
    el.innerHTML = sans.length ? pairs(sans).map(([no, a, b, i]) => `<div class="bb-mv" role="listitem"><span class="no">${no}.</span>${cell(a, i + 1, p, n)}${b ? cell(b, i + 2, p, n) : '<span></span>'}</div>`).join('')
      + (cur().result !== '*' ? `<div class="bb-mv end"><b>${resultLabel(cur().result)}</b></div>` : '') : `<p class="muted small">${t('No moves yet.')}</p>`;
    el.querySelectorAll('button[data-p]').forEach((b) => { b.onclick = () => { stopReplay(); const k = +b.dataset.p; viewPly = k >= plyNow() ? null : k; update(); }; });
    el.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }
  const cell = (san, ply, p, n) => `<button type="button" data-p="${ply}" class="${ply === p ? 'on' : ''} ${ply === n ? 'latest' : ''}">${esc(san)}</button>`;

  function cards() {
    const box = root.querySelector('.bb-cards'); const pick = root.querySelector('.bb-picker');
    if (!box) return; pick.hidden = order.length < 2; if (order.length < 2) return;
    const sig = order.map((k) => { const g = games.get(k); return `${k}:${g.plies}:${g.result}:${k === sel}`; }).join('|');
    if (box.dataset.sig === sig) return; box.dataset.sig = sig;
    box.innerHTML = order.map((k, i) => { const g = games.get(k); return `<button type="button" class="bb-card ${k === sel ? 'on' : ''}" data-k="${esc(k)}">
      ${miniBoard(g.fen || undefined, 'w', 92)}
      <span class="bb-card-meta"><small class="muted">${g.source === 'official' ? t('Board {n}', { n: g.board || i + 1 }) : t('Game {n}', { n: i + 1 })}</small>
      <b>${esc(nameOf(g.white?.name) || '?')}</b><b>${esc(nameOf(g.black?.name) || '?')}</b>
      ${g.live ? `<span class="wchip s-live"><i class="dot"></i>${t('Live')}</span>` : `<span class="bb-res">${resultLabel(g.result)}</span>`}</span></button>`; }).join('');
    box.querySelectorAll('.bb-card').forEach((b) => { b.onclick = () => { if (sel === b.dataset.k) return; sel = b.dataset.k; viewPly = null; flipped = false; render(); pollGame(); }; });
  }

  function note(g) {
    const el = root.querySelector('.bb-note');
    const parts = [];
    if (g.source === 'official') parts.push(t('Moves come from the organisers’ official broadcast feed. Clocks show the time left after each side’s last move.'));
    else parts.push(t('A real game on Mateo: every move is checked by the server before it appears here.'));
    if (evalOn) parts.push(g.live ? t('The bar is a quick Stockfish estimate made in your browser, not a prediction of the result.') : t('Post-game analysis: Stockfish in your browser looks at the position you choose.'));
    el.textContent = parts.join(' ');
  }

  // ---------------------------------------------------------------- evaluation
  async function analyse(pos, p, g) {
    const bar = root.querySelector('.bb-eval'); if (!bar || !evalOn) return;
    const fen = line.fens[p]; const my = ++evalToken;
    const show = (e) => {
      if (my !== evalToken || !bar.isConnected) return;
      bar.classList.toggle('pending', !e);
      if (!e) { bar.querySelector('b').textContent = '…'; return; }
      // white's share of the bar: 50 % at equality, saturating smoothly; mate fills it
      const white = e.final ? (e.final > 0 ? 100 : 0) : e.mate != null ? (e.mate > 0 ? 100 : 0) : 50 + 50 * (2 / (1 + Math.exp(-e.cp / 250)) - 1);
      bar.querySelector('i').style.height = `${(100 - white).toFixed(1)}%`;
      bar.querySelector('b').textContent = e.final ? '#' : e.mate != null ? `#${Math.abs(e.mate)}` : `${e.cp > 0 ? '+' : ''}${(e.cp / 100).toFixed(1)}`;
      bar.title = e.final ? t('Checkmate') : e.mate != null ? t('{side} can mate in {n}', { side: t(e.mate > 0 ? 'White' : 'Black'), n: Math.abs(e.mate) }) : t('Engine estimate: {score} (positive is better for White)', { score: bar.querySelector('b').textContent });
    };
    if (evals.has(fen)) return show(evals.get(fen));
    // the game is over on the board: checkmate fills the bar for the winner, any draw sits in the middle
    if (pos.isGameOver()) { const e = pos.isCheckmate() ? { final: pos.turn() === 'w' ? -1 : 1, cp: 0, mate: null } : { cp: 0, mate: null }; evals.set(fen, e); return show(e); }
    show(null);
    // a short wait: while moves arrive quickly (or the viewer steps through them) only the position they stop at is analysed
    await new Promise((r) => setTimeout(r, 250));
    if (my !== evalToken || disposed || !visible()) return;
    try {
      if (!sf) sf = (await import('../stockfish-client.js')).stockfish;
      const r = await sf.search(pos, { timeMs: 700 });
      if (my !== evalToken) return;
      const side = pos.turn() === 'w' ? 1 : -1, MATE = 30000;
      const e = Math.abs(r.score) > 20000 ? { mate: side * Math.sign(r.score) * Math.max(1, Math.round((MATE - Math.abs(r.score)) / 2)), cp: 0 } : { cp: side * r.score, mate: null };
      if (evals.size > 400) evals.clear();
      evals.set(fen, e); show(e);
    } catch { if (my === evalToken && bar.isConnected) { bar.querySelector('b').textContent = '–'; bar.title = t('The engine is not available in this browser.'); } }
  }

  pollList(); pollGame();
  return () => {
    disposed = true; clearTimeout(listTimer); clearTimeout(gameTimer); clearInterval(tickTimer); clearTimeout(replayTimer); pred?.dispose(); evalToken++; sf?.cancel();
    document.removeEventListener('visibilitychange', onVis); document.removeEventListener('keydown', onKey); destroyBoard();
  };
}
