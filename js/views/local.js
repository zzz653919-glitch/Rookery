// Two players, one device: pass-and-play with optional clocks, undo/redo, auto-flip and PGN. Works offline: the game in
// progress is saved on this device after every move (continued after a reload or restart) and finished games are kept
// for the Game Library (js/local-games.js). These games are unrated and never sent to the server.
import { Chess } from '../chess/rules.js';
import { BoardView, piecesFromGame, legalTargetsFor } from '../ui/board.js';
import { pieceSvg, PIECE_VALUES } from '../ui/pieces.js';
import { esc, icon, modal, confirmDialog, toast, fmtClock } from '../ui/dom.js';
import { play as sfx, moveSound } from '../sound.js';
import { timeControls } from '../content.js';
import { store } from '../store.js';
import { t } from '../i18n/core.js';
import { resultText } from './game.js';
import { saveCurrent, loadCurrent, clearCurrent, saveLocalGame, newGameId } from '../local-games.js';

export async function mount(root, { navigate }) {
  const saved = store.get('settings').local || {};
  let setup = { time: timeControls().some((x) => x.id === saved.time) ? saved.time : 'none', flip: saved.flip !== false, names: saved.names || ['', ''] };
  let g, board, clock = null, timer = null, over = false, result = null, review = null, disposed = false;
  let redo = [], gameId = null; // gameId: one id per game, so taking back and finishing again never lists it twice
  // moves taken back with Undo, replayed by Redo (cleared by a new move)
  const uci = (m) => m.from + m.to + (m.promotion || '');
  // the game in progress, saved after every move so it survives a reload, closing the app or losing the connection
  function persist() {
    if (!g || over) return;
    saveCurrent('local', { id: gameId, setup: { ...setup }, moves: g.history({ verbose: true }).map(uci), redo: redo.map(uci), clock: clock ? { w: Math.round(clock.w), b: Math.round(clock.b), inc: clock.inc } : null });
  }

  function renderSetup() {
    clearInterval(timer); timer = null; board?.destroy(); board = null; g = null; // nothing in progress to save any more
    root.innerHTML = `
      <div class="page-head"><div><div class="eyebrow">${t('Play')}</div><h1>${t('Two players, one device')}</h1><p>${t('Hand the board back and forth. No account and no internet needed.')}</p></div></div>
      ${resumeHtml()}
      <div class="card setup-card stack">
        <div><div class="field-label">${t('Time control')}</div><div class="segmented" id="tc">${timeControls().map((x) => `<button type="button" data-v="${x.id}" aria-pressed="${setup.time === x.id}">${esc(t(x.label))}</button>`).join('')}</div></div>
        <div class="setting-row"><div><b>${t('Turn the board after every move')}</b><small>${t('Handy when you sit on opposite sides of a phone or tablet.')}</small></div><label class="switch"><input type="checkbox" id="flip" ${setup.flip ? 'checked' : ''}><span></span></label></div>
        <div class="grid cols-2"><label class="field"><span>${t('White player')}</span><input type="text" id="n-w" maxlength="20" value="${esc(setup.names[0])}" placeholder="${t('White')}"></label><label class="field"><span>${t('Black player')}</span><input type="text" id="n-b" maxlength="20" value="${esc(setup.names[1])}" placeholder="${t('Black')}"></label></div>
        <button class="btn primary lg" id="start" type="button">${icon('play', 20)} ${t('Start game')}</button>
      </div>`;
    root.querySelectorAll('#tc button').forEach((b) => { b.onclick = () => { setup.time = b.dataset.v; root.querySelectorAll('#tc button').forEach((x) => x.setAttribute('aria-pressed', x === b)); }; });
    root.querySelector('#flip').onchange = (e) => { setup.flip = e.target.checked; };
    root.querySelector('#start').onclick = () => { setup.names = [root.querySelector('#n-w').value.trim(), root.querySelector('#n-b').value.trim()]; store.update('settings', (s) => { s.local = { ...setup }; }); begin(); };
    root.querySelector('#resume')?.addEventListener('click', resume);
    root.querySelector('#resume-drop')?.addEventListener('click', () => { clearCurrent('local'); renderSetup(); });
  }
  function resumeHtml() {
    const cur = loadCurrent('local');
    if (!cur) return '';
    const n = Math.ceil(cur.moves.length / 2);
    return `<div class="card resume-card"><div>${icon('clock', 20)}</div><div class="grow"><b>${t('Unfinished game')}</b><small>${esc(cur.setup?.names?.[0] || t('White'))} ${t('vs')} ${esc(cur.setup?.names?.[1] || t('Black'))} · ${t('{n} moves', { n })}</small></div>
      <div class="btn-row"><button class="btn primary" id="resume" type="button">${icon('play', 16)} ${t('Continue')}</button><button class="btn ghost" id="resume-drop" type="button">${t('Discard')}</button></div></div>`;
  }
  // continue the saved game in progress
  function resume() {
    const cur = loadCurrent('local'); if (!cur) { renderSetup(); return; }
    if (cur.setup) setup = { time: cur.setup.time || 'none', flip: cur.setup.flip !== false, names: Array.isArray(cur.setup.names) ? cur.setup.names : ['', ''] };
    g = new Chess(); over = false; result = null; review = null; redo = []; gameId = cur.id || newGameId();
    for (const m of cur.moves) { if (!g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] })) break; }
    const probe = new Chess(g.fen());
    for (const m of [...(cur.redo || [])].reverse()) { const mv = probe.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); if (!mv) break; redo.unshift(mv); }
    clock = cur.clock && Number.isFinite(cur.clock.w) ? { w: cur.clock.w, b: cur.clock.b, running: g.turn(), last: performance.now(), inc: cur.clock.inc || 0 } : null;
    draw();
    if (setup.flip) { board.setOrientation(g.turn()); refresh(); }
    if (clock) timer = setInterval(tick, 100);
  }
  const name = (c) => setup.names[c === 'w' ? 0 : 1] || (c === 'w' ? t('White') : t('Black'));

  function begin() {
    g = new Chess(); over = false; result = null; review = null; redo = []; gameId = newGameId();
    clearCurrent('local');
    const tc = timeControls().find((x) => x.id === setup.time) || timeControls()[0];
    clock = tc.base ? { w: tc.base * 1000, b: tc.base * 1000, running: 'w', last: performance.now(), inc: tc.inc * 1000 } : null;
    draw();
    sfx('start');
    if (clock) timer = setInterval(tick, 100);
  }
  function tick() {
    if (!clock || over || disposed) return;
    const now = performance.now(); clock[clock.running] -= now - clock.last; clock.last = now;
    if (clock[clock.running] <= 0) { clock[clock.running] = 0; const loser = clock.running; finish(loser === 'w' ? '0-1' : '1-0', 'time'); }
    root.querySelectorAll('[data-clock]').forEach((el) => { const c = el.dataset.clock; el.textContent = fmtClock(clock[c]); el.classList.toggle('active', clock.running === c && !over); el.classList.toggle('low', clock[c] < 20000); });
  }
  const capt = (color) => { const other = color === 'w' ? 'b' : 'w'; const order = { q: 0, r: 1, b: 2, n: 3, p: 4 }; const s = [...g.captured()[color]].sort((a, b) => order[a] - order[b]); const adv = s.reduce((x, p) => x + PIECE_VALUES[p], 0) - g.captured()[other].reduce((x, p) => x + PIECE_VALUES[p], 0); return `<div class="captured">${s.map((p) => `<span class="cp">${pieceSvg(p, other)}</span>`).join('')}${adv > 0 ? `<span class="adv">+${adv}</span>` : ''}</div>`; };
  const bar = (c) => `<div class="avatar">${icon('user', 20)}</div><div><div class="name">${esc(name(c))}</div><div class="sub">${c === 'w' ? t('White') : t('Black')}</div>${capt(c)}</div>${clock ? `<div class="clock" data-clock="${c}">${fmtClock(clock[c])}</div>` : ''}`;

  function draw() {
    root.innerHTML = `
      <div class="page-head compact"><div><div class="eyebrow">${t('Two players, one device')} <span class="chip local-chip">${t('Unrated · played on this device')}</span></div><h1>${esc(name('w'))} ${t('vs')} ${esc(name('b'))}</h1></div><div class="btn-row"><button class="btn" id="new" type="button">${icon('refresh', 18)} ${t('New game')}</button></div></div>
      <div class="play-layout">
        <section><div class="player-bar" id="bar-top"></div><div class="board-wrap"><div id="board"></div></div><div class="player-bar" id="bar-bot"></div></section>
        <aside class="side-panel">
          <div class="card"><div class="status-line" id="status" aria-live="polite"></div><div class="notice" id="review-note" hidden style="margin:8px 0">${t('Viewing an earlier position.')} <button class="btn sm" id="live-btn" type="button">${t('Back to game')}</button></div><div class="moves" id="moves"></div><div class="empty" id="moves-empty" style="padding:22px;margin-top:6px">${t('Make your first move. Click a piece, then a highlighted square — or drag it.')}</div></div>
          <div class="card"><div class="grid cols-2" style="gap:10px">
            <button class="btn" id="undo" type="button">${icon('undo', 18)} ${t('Undo')}</button><button class="btn" id="redo" type="button">${icon('undo', 18, 'flip-x')} ${t('Redo')}</button>
            <button class="btn" id="flip" type="button">${icon('flip', 18)} ${t('Flip board')}</button><button class="btn" id="pgn" type="button">${icon('copy', 18)} ${t('Copy PGN')}</button>
            <button class="btn" id="res-w" type="button">${icon('flag', 18)} ${t('White resigns')}</button><button class="btn" id="res-b" type="button">${icon('flag', 18)} ${t('Black resigns')}</button>
            <button class="btn" id="draw" type="button" style="grid-column:1/-1">${icon('handshake', 18)} ${t('Draw by agreement')}</button>
          </div></div>
        </aside>
      </div>`;
    board = new BoardView(root.querySelector('#board'), { orientation: 'w', canSelect: (sq) => !over && review === null && g.get(sq)?.color === g.turn(), legalTargets: (sq) => legalTargetsFor(g, sq), onMove });
    board.setPosition(piecesFromGame(g));
    const $ = (s) => root.querySelector(s);
    $('#new').onclick = async () => { if (!over && g.history().length > 1 && !(await confirmDialog({ title: t('Leave this game?'), body: t('The game in progress will be abandoned.'), ok: t('Leave game'), cancel: t('Cancel') }))) return; clearCurrent('local'); renderSetup(); };
    $('#undo').onclick = () => { if (!g.history().length) return; const was = over; if (was) { over = false; result = null; if (clock) { clock.running = g.turn(); clock.last = performance.now(); timer = timer || setInterval(tick, 100); } } const u = g.undo(); if (u) redo.push(u); if (clock && !was) { clock.running = g.turn(); clock.last = performance.now(); } sync(null); };
    $('#redo').onclick = () => {
      if (over || !redo.length) return;
      const m = redo.pop(); const mv = g.move({ from: m.from, to: m.to, promotion: m.promotion });
      if (!mv) { redo = []; refresh(); return; }
      if (clock) { clock.running = g.turn(); clock.last = performance.now(); }
      sync(mv, true);
      const st = g.status(); if (st.over) finish(st.result, st.reason);
    };
    $('#flip').onclick = () => { board.flip(); refresh(); };
    $('#res-w').onclick = () => !over && finish('0-1', 'resignation'); $('#res-b').onclick = () => !over && finish('1-0', 'resignation');
    $('#draw').onclick = async () => { if (over) return; if (await confirmDialog({ title: t('Agree to a draw?'), body: t('Both players accept the draw.'), ok: t('Draw'), cancel: t('Cancel') })) finish('1/2-1/2', 'agreement'); };
    $('#pgn').onclick = copyPgn;
    $('#live-btn').onclick = () => setReview(null);
    refresh();
  }
  function onMove({ from, to, promotion }) {
    if (over) return false;
    const mv = g.move({ from, to, promotion }); if (!mv) return false;
    redo = [];
    if (clock) { const now = performance.now(); clock[clock.running] -= now - clock.last; clock[clock.running] += clock.inc; clock.running = g.turn(); clock.last = now; }
    sync(mv);
    const st = g.status(); if (st.over) finish(st.result, st.reason);
    return true;
  }
  function sync(mv) {
    review = null;
    persist();
    const h = g.history({ verbose: true }); const l = h.length ? { from: h.at(-1).from, to: h.at(-1).to } : null;
    board.setPosition(piecesFromGame(g), l); board.setCheck(g.checkSquare()); board.setArrows([]);
    if (mv) moveSound(mv, g);
    if (setup.flip && !over) { const want = g.turn(); if (board.orientation !== want) setTimeout(() => { if (!disposed && board) { board.setOrientation(want); refresh(); } }, 450); }
    refresh();
  }
  function finish(res, reason) {
    if (over) return; over = true; result = { result: res, reason }; clearInterval(timer); timer = null;
    clearCurrent('local'); redo = [];
    if (g.history().length) saveLocalGame({ id: gameId, names: [name('w'), name('b')], result: res, reason, time: setup.time, moves: g.history({ verbose: true }).map(uci) });
    sfx(res === '1/2-1/2' ? 'draw' : 'win'); refresh();
    const m = modal(`<h2>${esc(resultText({ status: 'finished', result: res, reason }))}</h2><p class="muted">${res === '1/2-1/2' ? '' : esc(name(res === '1-0' ? 'w' : 'b')) + ' ' + t('won the game.')}</p><div class="actions"><button class="btn primary" data-n>${t('New game')}</button><button class="btn" data-p>${t('Copy PGN')}</button><button class="btn ghost" data-c>${t('Close')}</button></div>`);
    m.el.querySelector('[data-n]').onclick = () => { m.close(); renderSetup(); }; m.el.querySelector('[data-p]').onclick = copyPgn; m.el.querySelector('[data-c]').onclick = () => m.close();
  }
  function setReview(ply) {
    review = ply; root.querySelector('#review-note').hidden = ply === null;
    const v = new Chess(); if (ply !== null) { for (const m of g.history({ verbose: true }).slice(0, ply + 1)) v.move({ from: m.from, to: m.to, promotion: m.promotion }); }
    const view = ply === null ? g : v; board.setPosition(piecesFromGame(view)); board.setCheck(null); refresh();
  }
  function refresh() {
    const top = board.orientation === 'w' ? 'b' : 'w';
    root.querySelector('#bar-top').innerHTML = bar(top); root.querySelector('#bar-bot').innerHTML = bar(top === 'w' ? 'b' : 'w');
    const hist = g.history(); root.querySelector('#moves-empty').hidden = hist.length > 0;
    let html = ''; for (let i = 0; i < hist.length; i += 2) { const cell = (p) => (hist[p] ? `<button type="button" data-ply="${p}" class="${(review === null ? hist.length - 1 : review) === p ? 'cur' : ''}">${esc(hist[p])}</button>` : '<span></span>'); html += `<span class="num">${i / 2 + 1}.</span>${cell(i)}${cell(i + 1)}`; }
    const el = root.querySelector('#moves'); el.innerHTML = html; el.querySelectorAll('button').forEach((b) => { b.onclick = () => { const p = +b.dataset.ply; setReview(p === hist.length - 1 ? null : p); }; }); el.scrollTop = el.scrollHeight;
    root.querySelector('#status').innerHTML = over ? `<b>${esc(resultText({ status: 'finished', ...result }))}</b>` : `${g.turn() === 'w' ? t('White to move') : t('Black to move')}${g.inCheck() ? ' · ' + t('Check!') : ''}`;
    if (clock) root.querySelectorAll('[data-clock]').forEach((e) => { e.classList.toggle('active', clock.running === e.dataset.clock && !over); });
    const rb = root.querySelector('#redo'); if (rb) rb.disabled = over || !redo.length;
  }
  async function copyPgn() { const pgn = g.pgn({ White: name('w'), Black: name('b'), Result: result?.result || '*' }); try { await navigator.clipboard.writeText(pgn); toast(t('PGN copied to clipboard'), 'good'); } catch { const m = modal(`<h2>PGN</h2><textarea readonly id="pgn-text">${esc(pgn)}</textarea><div class="actions"><button class="btn primary" data-x>${t('Close')}</button></div>`); m.el.querySelector('#pgn-text').select(); m.el.querySelector('[data-x]').onclick = () => m.close(); } }

  renderSetup();
  // the clock keeps its time when the page is left or the app goes to the background
  const save = () => { if (clock && !over && g) { const now = performance.now(); clock[clock.running] -= now - clock.last; clock.last = now; } persist(); };
  addEventListener('pagehide', save);
  return () => { save(); disposed = true; removeEventListener('pagehide', save); clearInterval(timer); board?.destroy(); };
}
