// Free audience predictions next to the live board (js/ui/broadcast-board.js): who wins, and the next move, picked on
// the board. Just for fun and learning: no money, no stakes, no prizes; nothing here changes ratings or XP.
// All numbers come from GET /api/streams/:id/predictions, which counts real predictions of signed-in players and checks
// them against the real game on the server.
import { t, tn } from '../i18n/core.js';
import { esc, icon, toast, modal } from './dom.js';
import { net, get, post } from '../net.js';
import { resultLabel, nameOf } from './world.js';

const POLL_MS = 5000;

export function mountPredictions(el, { streamId, onPickMode = () => {} }) {
  let game = null, data = null, timer = null, disposed = false, picking = false, busy = false, sig = '';

  async function load() {
    clearTimeout(timer);
    if (disposed || !game) return;
    if (!document.hidden) {
      try { const r = await get(`/api/streams/${streamId}/predictions?game=${encodeURIComponent(game.key)}`); if (!disposed && r.game === game.key) { data = r; draw(); if (r.ply < game.plies) { timer = setTimeout(load, 1000); return; } } }
      catch { /* keep what is shown; try again */ }
    }
    if (!disposed && game?.live) timer = setTimeout(load, POLL_MS);
  }

  function setPicking(on) { picking = on && !!data?.move.open; onPickMode(picking); draw(); }

  // Called by the board on every update: a new game, a new move or the end of the game asks the server again at once.
  function setGame(g) {
    const next = g ? `${g.key}|${g.plies}|${g.result}|${g.live}` : '';
    if (next === sig) return;
    const changed = game?.key !== g?.key;
    sig = next; game = g;
    if (changed) { data = null; if (picking) setPicking(false); }
    else if (picking) setPicking(false); // the move was played: that round is closed
    if (!g) { el.innerHTML = ''; return; }
    draw(); load();
  }

  async function send(path, body, okText) {
    if (!net.user) { const { openAuth } = await import('../auth-ui.js'); await openAuth('login'); if (!net.user) return; }
    if (busy) return; busy = true;
    try {
      const r = await post(`/api/streams/${streamId}/predictions/${path}`, { game: game.key, ...body }); toast(okText, 'good');
      if (r.game === game?.key) data = r;
      if (game && r.ply !== game.plies) load(); // a move was played meanwhile: show the new round
    } catch (e) { toast(t(e.message), 'bad'); load(); }
    finally { busy = false; draw(); }
  }
  // the board reports the move the viewer picked (from, to, promotion)
  function moveChosen(m) {
    if (!picking || !data) return;
    setPicking(false);
    send('move', { ply: data.ply, move: m.from + m.to + (m.promotion || '') }, t('Prediction saved'));
  }

  const side = () => t(data?.ply % 2 ? 'Black' : 'White'); // the side to move in the round the server answered for
  const bar = (label, p, on, extra = '') => `<div class="pd-bar ${on ? 'mine' : ''}"><span class="pd-bl">${label}</span><span class="pd-track"><i style="width:${p}%"></i></span><b>${p}%</b>${extra}</div>`;

  function draw() {
    if (disposed || !game) return;
    if (!data) { el.innerHTML = `<section class="pd"><div class="pd-h"><b>${t('Predictions')}</b></div><p class="muted small">${t('Loading…')}</p></section>`; return; }
    const W = data.winner, M = data.move, mine = data.mine || {};
    const movesLeft = Math.max(0, Math.ceil((W.deadlinePly - data.ply) / 2));
    const choices = [['w', t('White')], ['d', t('Draw')], ['b', t('Black')]];
    const winnerState = data.live ? (W.open ? t('Open until move 15 · {n} moves left', { n: movesLeft }) : t('Closed after move 15'))
      : data.result !== '*' ? (W.correctPct != null ? t('Result {r}: {p}% of players predicted it', { r: resultLabel(data.result), p: W.correctPct }) : t('Result {r}', { r: resultLabel(data.result) })) : t('Closed');
    const winnerBlock = `
      <div class="pd-q">
        <div class="pd-qh"><b>${t('Who wins this game?')}</b><small class="muted">${esc(winnerState)}</small></div>
        ${W.open ? `<div class="pd-choices">${choices.map(([c, label]) => `<button class="btn sm ${mine.winner === c ? 'primary' : ''}" type="button" data-win="${c}" aria-pressed="${mine.winner === c}">${esc(label)}</button>`).join('')}</div>` : ''}
        ${W.total ? `<div class="pd-bars">${choices.map(([c, label]) => bar(esc(label), W.pct[c], mine.winner === c)).join('')}</div>
          <small class="muted">${esc(tn(W.total, '{n} prediction|{n} predictions'))}${mine.winner ? ` · ${t('Your pick: {x}', { x: esc(t(mine.winner === 'w' ? 'White wins' : mine.winner === 'b' ? 'Black wins' : 'Draw')) })}` : ''}</small>`
          : `<small class="muted">${t('No predictions yet. Be the first!')}</small>`}
      </div>`;
    const moveBlock = data.live && M.open ? `
      <div class="pd-q">
        <div class="pd-qh"><b>${t('What will {side} play next?', { side: side() })}</b><small class="muted">${t('Closes when {side} moves', { side: side() })}</small></div>
        ${picking ? `<p class="pd-pick"><span>${icon('target', 15)} ${t('Choose a piece and its square on the board.')}</span> <button class="btn sm ghost" type="button" data-cancel>${t('Cancel')}</button></p>`
          : `<button class="btn sm" type="button" data-pick>${icon('target', 15)} ${t(mine.move ? 'Change my prediction' : 'Pick the move on the board')}</button>`}
        ${mine.move ? `<small>${t('Your prediction: {move}', { move: `<b>${esc(mine.move)}</b>` })}</small>` : ''}
        ${M.total ? `<div class="pd-bars">${M.top.map((x) => bar(esc(x.san), x.pct, mine.move === x.san)).join('')}</div><small class="muted">${esc(tn(M.total, '{n} prediction|{n} predictions'))}</small>` : `<small class="muted">${t('No predictions for this move yet.')}</small>`}
      </div>` : '';
    const L = data.last, lm = mine.lastMove;
    const lastBlock = L ? `
      <div class="pd-last">
        <span>${t('{move} was played: {p}% predicted it', { move: `<b>${esc(L.actual)}</b>`, p: L.correctPct })}${L.top && L.top !== L.actual ? ` · ${t('most popular: {move}', { move: esc(L.top) })}` : ''}</span>
        ${lm ? `<span class="pd-res ${lm.correct ? 'ok' : 'no'}">${lm.correct ? `${icon('check', 14)} ${t('You were right!')}` : t('You predicted {move}', { move: esc(lm.san) })}</span>` : ''}
      </div>` : '';
    const C = data.community;
    el.innerHTML = `
      <section class="pd" aria-label="${esc(t('Predictions'))}">
        <div class="pd-h"><b>${icon('target', 16)} ${t('Predictions')}</b><span class="chip">${t('Free · just for fun')}</span>
          ${net.user ? `<button class="btn sm ghost" type="button" data-hist>${t('My predictions')}</button>` : ''}</div>
        ${lastBlock}${moveBlock}${winnerBlock}
        <p class="muted small pd-foot">${C.participants ? `${esc(tn(C.participants, '{n} player takes part|{n} players take part'))}${C.moveAccuracy != null ? ` · ${t('community accuracy {p}%', { p: C.moveAccuracy })}` : ''}. ` : ''}${t('Predictions are the opinions of viewers, not forecasts. No money, no prizes; ratings and XP never change.')}</p>
        ${!net.user && net.available ? `<button class="btn sm block" type="button" data-signin>${t('Sign in to predict')}</button>` : ''}
      </section>`;
    el.querySelectorAll('[data-win]').forEach((b) => { b.onclick = () => send('winner', { choice: b.dataset.win }, t('Prediction saved')); });
    el.querySelector('[data-pick]')?.addEventListener('click', async () => {
      if (!net.user) { const { openAuth } = await import('../auth-ui.js'); await openAuth('login'); if (!net.user) return; }
      setPicking(true);
    });
    el.querySelector('[data-cancel]')?.addEventListener('click', () => setPicking(false));
    el.querySelector('[data-hist]')?.addEventListener('click', openHistory);
    el.querySelector('[data-signin]')?.addEventListener('click', async () => { const { openAuth } = await import('../auth-ui.js'); await openAuth('login'); if (net.user) { draw(); load(); } });
  }

  return { setGame, moveChosen, isPicking: () => picking, dispose: () => { disposed = true; clearTimeout(timer); } };
}

// "My predictions": previous predictions, right and wrong ones, personal accuracy and learning badges.
export async function openHistory() {
  const m = modal(`<h2>${t('My predictions')}</h2><div class="pd-hist"><p class="muted">${t('Loading…')}</p></div><div class="actions"><button class="btn" data-close>${t('Close')}</button></div>`);
  m.el.classList.add('wide');
  m.el.querySelector('[data-close]').onclick = () => m.close();
  const box = m.el.querySelector('.pd-hist');
  try {
    const h = await get('/api/me/predictions'), S = h.summary;
    const who = (x) => `${esc(nameOf(x.white) || '?')} – ${esc(nameOf(x.black) || '?')}`;
    const pick = (x) => x.kind === 'winner' ? t(x.pick === 'w' ? 'White wins' : x.pick === 'b' ? 'Black wins' : 'Draw') : `${Math.floor(x.ply / 2) + 1}${x.ply % 2 ? '…' : '.'} ${esc(x.pick)}`;
    const answer = (x) => x.status === 'pending' ? `<span class="muted">${t('Waiting')}</span>`
      : `<span class="pd-res ${x.status === 'correct' ? 'ok' : 'no'}">${x.status === 'correct' ? icon('check', 13) + ' ' + t('Correct') : t('Wrong')}</span> <small class="muted">${x.kind === 'winner' ? esc(resultLabel(x.actual)) : esc(x.actual)}</small>`;
    box.innerHTML = `
      <div class="pd-sum">
        <div><b>${S.total}</b><small>${t('Predictions')}</small></div>
        <div><b>${S.correct}</b><small>${t('Correct')}</small></div>
        <div><b>${S.accuracy == null ? '–' : S.accuracy + '%'}</b><small>${t('Accuracy')}</small></div>
        <div><b>${S.moves.correct}/${S.moves.resolved}</b><small>${t('Moves guessed')}</small></div>
        <div><b>${S.winners.correct}/${S.winners.resolved}</b><small>${t('Winners guessed')}</small></div>
      </div>
      <div class="pd-badges">${h.badges.map((b) => `<span class="chip ${b.earned ? 'good' : ''}" title="${esc(t(b.earned ? 'Earned' : 'Not yet'))}">${b.earned ? icon('star', 13) : icon('lock', 13)} ${esc(t(b.name))}</span>`).join('')}</div>
      <p class="muted small">${t('Badges are only for fun and learning: they have no value and give no rewards.')}</p>
      ${h.items.length ? `<div class="table-wrap"><table class="pd-table"><thead><tr><th>${t('Game')}</th><th>${t('Prediction')}</th><th>${t('Answer')}</th></tr></thead><tbody>
        ${h.items.map((x) => `<tr><td>${who(x)}</td><td>${x.kind === 'winner' ? t('Winner') : t('Move')}: <b>${pick(x)}</b></td><td>${answer(x)}</td></tr>`).join('')}</tbody></table></div>`
        : `<p class="muted">${t('You have not made a prediction yet. Open a live stream with a board to start.')}</p>`}`;
  } catch (e) { box.innerHTML = `<p class="muted">${esc(t(e.message || 'This data is not available right now'))}</p>`; }
}
