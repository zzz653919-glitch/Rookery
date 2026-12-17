// Game Library: every online game the player finished (saved by the server as it was played), searchable and
// filterable, with a replay board, favourites, private notes, PGN download/copy, sharing and analysis.
// Games against the computer and two-player games on one device are listed from this device's own history (they are
// not played on the server), so they can be reviewed offline too.
import { esc, icon, toast, emptyState, loader } from '../ui/dom.js';
import { avatarHtml, flag } from '../ui/user.js';
import { BoardView, piecesFromGame } from '../ui/board.js';
import { Chess } from '../chess/rules.js';
import { t, fmtLocalDate } from '../i18n/core.js';
import { net, get, put, post, del, isOffline } from '../net.js';
import { ensureSignedIn } from '../auth-ui.js';
import { store } from '../store.js';
import { pageUrl } from '../url.js';
import { resultText, tcLabel } from './game.js';
import { cpuMoves } from '../cpu-history.js';
import { localGames, findLocalGame } from '../local-games.js';

const CATS = [['', 'All time controls'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['classical', 'Classical']];
const fmtDur = (s) => (s == null ? '' : s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
const outcomeChip = (o) => `<span class="res ${o === 'w' ? 'w' : o === 'l' ? 'l' : ''}">${o === 'w' ? t('W') : o === 'l' ? t('L') : o === 'd' ? t('D') : icon('eye', 14)}</span>`;

export async function mount(root, { params, navigate }) {
  if (params.id) return replay(root, params.id, navigate);
  const qs = new URLSearchParams(location.search);
  const f = { result: '', rated: '', cat: '', opp: '', opening: '', from: '', to: '', fav: '', page: 1 };
  // online games come from the server (signed in, connected); the games of this device are always there
  const onlineOk = () => net.available && !isOffline() && !!net.user;
  const want = qs.get('source');
  let source = want === 'computer' || want === 'local' ? want : onlineOk() ? 'online' : 'computer', token = 0, tmr = null, disposed = false;

  root.innerHTML = `<div class="page-head"><div><div class="eyebrow">${t('Game Library')}</div><h1>${t('Your games')}</h1><p>${t('Every game you finish is saved automatically. Replay it, add notes, mark favourites, download or share the PGN.')}</p></div></div>
    <div class="segmented" id="gl-src" style="margin-bottom:14px"><button type="button" data-v="online">${icon('globe', 16)} ${t('Online games')}</button><button type="button" data-v="computer">${icon('cpu', 16)} ${t('Against the computer')}</button><button type="button" data-v="local">${icon('users', 16)} ${t('Two players')}</button></div>
    <div id="gl-filters"></div><div id="gl-body">${loader()}</div>`;
  const $ = (s) => root.querySelector(s);
  root.querySelectorAll('#gl-src button').forEach((b) => { b.onclick = () => { source = b.dataset.v; draw(); }; });

  function filtersHtml() {
    return `<div class="card gl-filters">
      <label>${t('Opponent')}<input type="search" data-f="opp" value="${esc(f.opp)}" placeholder="${t('Search by name')}" maxlength="30"></label>
      <label>${t('Result')}<select data-f="result"><option value="">${t('All results')}</option><option value="win" ${f.result === 'win' ? 'selected' : ''}>${t('Wins')}</option><option value="loss" ${f.result === 'loss' ? 'selected' : ''}>${t('Losses')}</option><option value="draw" ${f.result === 'draw' ? 'selected' : ''}>${t('Draws')}</option></select></label>
      <label>${t('Type')}<select data-f="rated"><option value="">${t('Rated and unrated')}</option><option value="1" ${f.rated === '1' ? 'selected' : ''}>${t('Rated')}</option><option value="0" ${f.rated === '0' ? 'selected' : ''}>${t('Unrated')}</option></select></label>
      <label>${t('Time control')}<select data-f="cat">${CATS.map(([v, l]) => `<option value="${v}" ${f.cat === v ? 'selected' : ''}>${t(l)}</option>`).join('')}</select></label>
      <label>${t('Opening')}<input type="search" data-f="opening" value="${esc(f.opening)}" placeholder="${t('e.g. Sicilian')}" maxlength="40"></label>
      <label>${t('From')}<input type="date" data-f="from" value="${esc(f.from)}"></label>
      <label>${t('To')}<input type="date" data-f="to" value="${esc(f.to)}"></label>
      <label class="gl-favsw"><span class="switch"><input type="checkbox" data-f="fav" ${f.fav ? 'checked' : ''}><span></span></span><span>${icon('star', 16)} ${t('Favourites')}</span></label>
    </div>`;
  }
  function draw() {
    root.querySelectorAll('#gl-src button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === source));
    if (source === 'computer') { $('#gl-filters').innerHTML = ''; computerList(); return; }
    if (source === 'local') { $('#gl-filters').innerHTML = ''; localList(); return; }
    if (!onlineOk()) { $('#gl-filters').innerHTML = ''; onlineUnavailable(); return; }
    $('#gl-filters').innerHTML = filtersHtml();
    root.querySelectorAll('[data-f]').forEach((el) => {
      const apply = () => { f[el.dataset.f] = el.type === 'checkbox' ? (el.checked ? '1' : '') : el.value.trim(); f.page = 1; load(); };
      if (el.type === 'search') el.oninput = () => { clearTimeout(tmr); tmr = setTimeout(apply, 300); }; else el.onchange = apply;
    });
    load();
  }
  async function load() {
    const my = ++token; $('#gl-body').innerHTML = loader();
    const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null));
    let d; try { d = await get('/api/library?' + q); } catch (e) { if (!disposed && my === token) $('#gl-body').innerHTML = emptyState({ title: t('Something went wrong'), body: esc(t(e.message)) }); return; }
    if (disposed || my !== token) return;
    const any = Object.entries(f).some(([k, v]) => k !== 'page' && v);
    if (!d.games.length) { $('#gl-body').innerHTML = any ? emptyState({ emoji: '🔎', title: t('No games match these filters'), body: t('Change or clear the filters to see more games.') }) : emptyState({ emoji: '📚', title: t('No games yet'), body: t('Play online and your games will be saved here automatically.'), actionHtml: `<a class="btn primary" href="#/play/online">${t('Play online')}</a>` }); return; }
    $('#gl-body').innerHTML = `<p class="muted small" style="margin:0 0 8px">${t('{n} games', { n: d.total })}</p><div class="gl-list">${d.games.map(item).join('')}</div>
      ${d.pages > 1 ? `<div class="lb-pages"><button class="btn sm" id="gl-prev" type="button" ${d.page <= 1 ? 'disabled' : ''}>${icon('next', 16, 'flip-x')} ${t('Previous')}</button><span class="muted small">${t('Page {n} of {m}', { n: d.page, m: d.pages })}</span><button class="btn sm" id="gl-next" type="button" ${d.page >= d.pages ? 'disabled' : ''}>${t('Next')} ${icon('next', 16)}</button></div>` : ''}`;
    $('#gl-prev')?.addEventListener('click', () => { f.page = d.page - 1; load(); });
    $('#gl-next')?.addEventListener('click', () => { f.page = d.page + 1; load(); });
  }
  function item(g) {
    const opp = g.color === 'w' ? g.black : g.white;
    const href = g.status === 'active' ? `#/game/${g.id}` : `#/library/${g.id}`;
    return `<a class="gl-item" href="${href}">${outcomeChip(g.status === 'active' ? null : g.outcome)}
      <div><div class="pl">${g.color === 'w' ? '⚪' : '⚫'} ${avatarHtml(opp, 28)}<b>${esc(opp.username)}</b> <span class="muted small">${opp.rating ?? ''}</span> ${flag(opp.country)}${g.fav ? ` <span class="gl-fav" title="${t('Favourite')}">${icon('star', 14)}</span>` : ''}${g.noted ? ` <span class="muted" title="${t('Has a note')}">${icon('book', 14)}</span>` : ''}</div>
        <div class="sub"><span>${g.status === 'active' ? t('In progress') : esc(resultText(g))}</span><span>${tcLabel(g)} · ${t(g.category[0].toUpperCase() + g.category.slice(1))}</span><span>${g.kind === 'rated' ? t('Rated') : t('Casual')}</span>${g.opening ? `<span>${esc(g.opening.eco)} ${esc(g.opening.name)}</span>` : ''}</div></div>
      <span class="muted small hide-s">${fmtLocalDate(g.createdAt)}${g.durationSec != null ? '<br>' + fmtDur(g.durationSec) : ''}</span>
      ${g.delta != null ? `<b class="${g.delta >= 0 ? 'up' : 'down'}">${g.delta >= 0 ? '+' : ''}${g.delta}</b>` : '<span></span>'}</a>`;
  }
  // why online games cannot be listed right now (offline, no server, signed out)
  function onlineUnavailable() {
    if (isOffline()) { $('#gl-body').innerHTML = emptyState({ emoji: '📡', title: t('Online games need an internet connection'), body: t('Your games against the computer and two-player games are saved on this device and can be reviewed offline.') }); return; }
    if (!net.available) { $('#gl-body').innerHTML = emptyState({ emoji: '📡', title: t('The Game Library needs the Mateo server'), body: t('Your games are saved on the server as you play them.') }); return; }
    $('#gl-body').innerHTML = emptyState({ emoji: '📚', title: t('Sign in to see your games'), body: t('Every game you play online is saved here: replay it, take notes, download the PGN.'), actionHtml: `<button class="btn primary" id="si" type="button">${t('Sign in')}</button>` });
    $('#si').onclick = async () => { if (await ensureSignedIn('login')) draw(); };
  }
  function localList() {
    const games = localGames().reverse();
    if (!games.length) { $('#gl-body').innerHTML = emptyState({ emoji: '♟', title: t('No two-player games yet'), body: t('Finished games of two players on one device are kept here, also without the internet.'), actionHtml: `<a class="btn primary" href="#/play/local">${t('Two players, one device')}</a>` }); return; }
    $('#gl-body').innerHTML = `<p class="muted small" style="margin:0 0 8px">${t('Two-player games are kept on this device only. They are unrated.')}</p><div class="gl-list">${games.map((g) => {
      const o = g.result === '1/2-1/2' ? 'd' : g.result === '1-0' ? 'w' : g.result === '0-1' ? 'l' : null;
      return `<a href="#/library/loc-${esc(g.id)}" class="gl-item">${outcomeChip(o)}<div><div class="pl">${icon('users', 18)} <b>${esc(g.names[0] || t('White'))}</b> <span class="muted">${t('vs')}</span> <b>${esc(g.names[1] || t('Black'))}</b></div>
        <div class="sub"><span>${esc(resultText({ status: 'finished', result: g.result, reason: g.reason }))}</span><span>${t('{n} moves', { n: Math.ceil(g.moves.length / 2) })}</span></div></div>
        <span class="muted small hide-s">${fmtLocalDate(g.date)}</span>${icon('play', 16)}</a>`;
    }).join('')}</div>`;
  }
  function computerList() {
    const games = store.get('games').slice().reverse();
    const moves = cpuMoves();
    if (!games.length) { $('#gl-body').innerHTML = emptyState({ emoji: '🤖', title: t('No games against the computer yet'), body: t('Your games against the computer are kept on this device.'), actionHtml: `<a class="btn primary" href="#/play/computer">${t('Play the computer')}</a>` }); return; }
    $('#gl-body').innerHTML = `<p class="muted small" style="margin:0 0 8px">${t('Games against the computer are kept on this device. Games played from now on can be replayed here.')}</p><div class="gl-list">${games.map((g) => {
      const can = !!moves[g.id];
      const o = g.result === 'win' ? 'w' : g.result === 'loss' ? 'l' : 'd';
      return `<${can ? `a href="#/library/cpu-${g.id}"` : 'div'} class="gl-item">${outcomeChip(o)}<div><div class="pl">${g.color === 'w' ? '⚪' : '⚫'} ${icon('cpu', 18)} <b>${t('Computer · level {n}', { n: g.level })}</b>${g.practice ? ` <span class="chip warn">${t('Practice')}</span>` : ''}</div>
        <div class="sub"><span>${esc(t(g.reason || ''))}</span><span>${t('{n} moves', { n: Math.ceil((g.plies || 0) / 2) })}</span>${can ? '' : `<span>${t('No moves saved')}</span>`}</div></div>
        <span class="muted small hide-s">${fmtLocalDate(g.date)}</span>${can ? icon('play', 16) : '<span></span>'}</${can ? 'a' : 'div'}>`;
    }).join('')}</div>`;
  }
  draw();
  return () => { disposed = true; clearTimeout(tmr); };
}

// ------------------------------------------------------------------------------------------------ replay
async function replay(root, id, navigate) {
  root.innerHTML = loader();
  let g;
  if (id.startsWith('cpu-')) {
    const e = store.get('games').find((x) => 'cpu-' + x.id === id); const mv = cpuMoves()[id.slice(4)];
    if (!e || !mv) { root.innerHTML = emptyState({ emoji: '🔎', title: t('Game not found'), body: t('This game is not saved on this device.') }); return; }
    const me = { username: net.user?.username || t('You'), avatar: net.user?.avatar, avatarUrl: net.user?.avatarUrl, avatarThumb: net.user?.avatarThumb, frame: net.user?.frame };
    const cpu = { username: t('Computer · level {n}', { n: e.level }) };
    const res = e.result === 'draw' ? '1/2-1/2' : (e.result === 'win') === (e.color === 'w') ? '1-0' : '0-1';
    const c = new Chess(); for (const m of mv.split(' ')) c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    g = { id, local: true, mine: true, status: 'finished', result: res, reason: e.reason, kind: 'casual', moves: mv.split(' '), white: e.color === 'w' ? me : cpu, black: e.color === 'w' ? cpu : me, color: e.color, createdAt: e.date,
      pgn: c.pgn({ Event: 'Mateo vs computer', Date: e.date.slice(0, 10).replace(/-/g, '.'), White: e.color === 'w' ? me.username : cpu.username, Black: e.color === 'w' ? cpu.username : me.username, Result: res }), shareable: false };
  } else if (id.startsWith('loc-')) {
    const e = findLocalGame(id.slice(4));
    if (!e) { root.innerHTML = emptyState({ emoji: '🔎', title: t('Game not found'), body: t('This game is not saved on this device.') }); return; }
    const w = { username: e.names[0] || t('White') }, b = { username: e.names[1] || t('Black') };
    const c = new Chess(); for (const m of e.moves) c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    g = { id, local: true, localSource: 'local', mine: false, status: 'finished', result: e.result, reason: e.reason, kind: 'casual', moves: e.moves, white: w, black: b, color: 'w', createdAt: e.date,
      pgn: c.pgn({ Event: 'Mateo, two players', Date: e.date.slice(0, 10).replace(/-/g, '.'), White: w.username, Black: b.username, Result: e.result }), shareable: false };
  } else {
    if (isOffline()) { root.innerHTML = emptyState({ emoji: '📡', title: t('Online games need an internet connection'), body: t('Your games against the computer and two-player games are saved on this device and can be reviewed offline.'), actionHtml: `<a class="btn" href="#/library?source=computer">${t('Saved games')}</a>` }); return; }
    try { g = await get('/api/library/' + encodeURIComponent(id)); } catch (e) { root.innerHTML = emptyState({ emoji: e.status === 403 ? '🔒' : '🔎', title: e.status === 403 ? t('This game is private') : t('Game not found'), body: esc(t(e.message)), actionHtml: `<a class="btn" href="#/library">${t('Game Library')}</a>` }); return; }
    if (g.status === 'active') { navigate('/game/' + id); return; }
  }
  // positions after every move
  const c = new Chess(); const plies = []; const fens = [c.fen()];
  for (const m of g.moves) { const r = c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); if (!r) break; plies.push(r); fens.push(c.fen()); }
  let ply = plies.length, board = null, timer = null, speed = 1, flipped = g.color === 'b', disposed = false;
  const bar = (side) => { const p = side === 'w' ? g.white : g.black; const d = g.ratingChange ? g.ratingChange[side] : null; return `<div class="gl-player">${avatarHtml(p, 40)}<div class="grow"><b>${esc(p.username)} ${flag(p.country)}</b><span class="muted small">${side === 'w' ? t('White') : t('Black')}${p.rating ? ' · ' + p.rating : ''}${d != null ? ` · <span class="${d >= 0 ? 'cp-up' : 'cp-down'}">${d >= 0 ? '+' : ''}${d}</span>` : ''}</span></div></div>`; };
  const title = `${esc(g.white.username)} – ${esc(g.black.username)}`;
  root.innerHTML = `<div class="page-head"><div><div class="eyebrow"><a href="#/library${g.local ? '?source=' + (g.localSource || 'computer') : ''}" id="gl-back">${icon('back', 14)} ${t('Game Library')}</a></div><h1>${title}</h1>
      <p class="cp-meta">${g.base != null ? `<span>${tcLabel(g)} · ${t(g.category[0].toUpperCase() + g.category.slice(1))}</span>` : ''}<span>${g.kind === 'rated' ? t('Rated') : t('Casual')}</span><span>${fmtLocalDate(g.createdAt, { year: 'numeric', month: 'long', day: 'numeric' })}</span>${g.durationSec != null ? `<span>${icon('clock', 14)} ${fmtDur(g.durationSec)}</span>` : ''}${g.opening ? `<span class="chip good">${esc(g.opening.eco)} · ${esc(g.opening.name)}</span>` : ''}</p></div></div>
    <div class="gl-replay">
      <section><div id="gl-top"></div><div class="board-wrap"><div id="gl-board"></div></div><div id="gl-bottom"></div>
        <div class="gl-ctrl"><button class="btn icon-btn" id="b-first" type="button" aria-label="${t('Start')}">${icon('next', 18, 'flip-x')}${icon('next', 18, 'flip-x')}</button><button class="btn icon-btn" id="b-prev" type="button" aria-label="${t('Previous move')}">${icon('next', 18, 'flip-x')}</button>
          <button class="btn primary icon-btn" id="b-play" type="button" aria-label="${t('Play')}">${icon('play', 18)}</button>
          <button class="btn icon-btn" id="b-next" type="button" aria-label="${t('Next move')}">${icon('next', 18)}</button><button class="btn icon-btn" id="b-last" type="button" aria-label="${t('End')}">${icon('next', 18)}${icon('next', 18)}</button>
          <select id="b-speed" aria-label="${t('Playback speed')}">${[0.5, 1, 2, 4].map((s) => `<option value="${s}" ${s === 1 ? 'selected' : ''}>${s}×</option>`).join('')}</select>
          <button class="btn icon-btn" id="b-flip" type="button" aria-label="${t('Flip board')}">${icon('flip', 18)}</button></div></section>
      <aside class="stack">
        <div class="gl-result"><span class="muted small">${t('Final result')}</span><b>${esc(g.result || '*')}</b><span>${esc(resultText(g))}</span></div>
        <div class="card"><h3 style="margin-top:0">${t('Moves')}</h3><div class="moves" id="gl-moves"></div></div>
        <div class="card stack"><div class="gl-actions">
          ${g.mine && !g.local ? `<button class="btn" id="a-fav" type="button" aria-pressed="${g.fav}">${icon('star', 16)} <span>${g.fav ? t('Favourite') : t('Add to favourites')}</span></button>` : ''}
          <button class="btn" id="a-dl" type="button">${icon('download', 16)} ${t('Download PGN')}</button><button class="btn" id="a-copy" type="button">${icon('copy', 16)} ${t('Copy PGN')}</button>
          ${g.local ? '' : `<button class="btn" id="a-share" type="button" ${g.shareable ? '' : `disabled title="${t('Sharing is off for this game')}"`}>${icon('share', 16)} ${t('Share link')}</button>`}
          <button class="btn primary" id="a-analyze" type="button" style="grid-column:1/-1">${icon('target', 16)} ${t('Analyze with Stockfish')}</button></div>
          ${g.local || g.shareable ? '' : `<p class="muted small" style="margin:0">${t('A player keeps their games private, so this game cannot be shared.')}</p>`}</div>
        ${g.mine && !g.local ? `<div class="card gl-note stack"><h3 style="margin:0">${icon('book', 18)} ${t('Private note')}</h3><textarea id="a-note" maxlength="2000" placeholder="${t('Only you can see this note.')}">${esc(g.note || '')}</textarea><div class="row spread"><span class="muted small" id="a-note-st"></span><button class="btn sm primary" id="a-note-save" type="button">${t('Save note')}</button></div></div>` : ''}
      </aside></div>`;
  const $ = (s) => root.querySelector(s);
  const bars = () => { $('#gl-top').innerHTML = bar(flipped ? 'w' : 'b'); $('#gl-bottom').innerHTML = bar(flipped ? 'b' : 'w'); };
  board = new BoardView($('#gl-board'), { orientation: flipped ? 'b' : 'w', interactive: false });
  bars();
  function setPly(n) {
    ply = Math.max(0, Math.min(plies.length, n));
    const pos = new Chess(fens[ply]); const last = ply ? plies[ply - 1] : null;
    board.setPosition(piecesFromGame(pos), last ? { from: last.from, to: last.to } : null); board.setCheck(pos.checkSquare());
    let html = '';
    for (let i = 0; i < plies.length; i += 2) {
      const cell = (p) => (plies[p] ? `<button type="button" data-p="${p + 1}" class="${ply === p + 1 ? 'cur' : ''}">${esc(plies[p].san)}</button>` : '<span></span>');
      html += `<span class="num">${i / 2 + 1}.</span>${cell(i)}${cell(i + 1)}`;
    }
    const mv = $('#gl-moves'); mv.innerHTML = html || `<span class="muted small" style="grid-column:1/-1">${t('No moves were played.')}</span>`;
    mv.querySelectorAll('button').forEach((b) => { b.onclick = () => { stop(); setPly(+b.dataset.p); }; });
    const cur = mv.querySelector('.cur'); if (cur) mv.scrollTop = cur.offsetTop - mv.clientHeight / 2;
  }
  function stop() { clearInterval(timer); timer = null; $('#b-play').innerHTML = icon('play', 18); $('#b-play').setAttribute('aria-label', t('Play')); }
  function play() {
    if (timer) { stop(); return; }
    if (ply >= plies.length) setPly(0);
    $('#b-play').innerHTML = icon('x', 18); $('#b-play').setAttribute('aria-label', t('Pause'));
    timer = setInterval(() => { if (disposed || ply >= plies.length) { stop(); return; } setPly(ply + 1); }, 900 / speed);
  }
  $('#b-first').onclick = () => { stop(); setPly(0); }; $('#b-prev').onclick = () => { stop(); setPly(ply - 1); };
  $('#b-next').onclick = () => { stop(); setPly(ply + 1); }; $('#b-last').onclick = () => { stop(); setPly(plies.length); };
  $('#b-play').onclick = play;
  $('#b-speed').onchange = (e) => { speed = +e.target.value; if (timer) { stop(); play(); } };
  $('#b-flip').onclick = () => { flipped = !flipped; board.setOrientation(flipped ? 'b' : 'w'); bars(); };
  const keys = (e) => { if (e.target.matches('input,textarea,select')) return; if (e.key === 'ArrowLeft') { e.preventDefault(); stop(); setPly(ply - 1); } else if (e.key === 'ArrowRight') { e.preventDefault(); stop(); setPly(ply + 1); } else if (e.key === ' ') { e.preventDefault(); play(); } };
  document.addEventListener('keydown', keys);

  const pgn = g.pgn || new Chess().pgn();
  $('#a-dl').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([pgn], { type: 'application/x-chess-pgn' })); a.download = `mateo-${g.white.username}-${g.black.username}-${String(g.createdAt || '').slice(0, 10)}.pgn`.replace(/[^\w.-]+/g, '_'); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  $('#a-copy').onclick = async () => { try { await navigator.clipboard.writeText(pgn); toast(t('PGN copied to clipboard'), 'good'); } catch { toast(t('Copy failed'), 'bad'); } };
  $('#a-share')?.addEventListener('click', async () => {
    const url = location.origin + pageUrl('/library/' + g.id);
    try { if (navigator.share) await navigator.share({ title: `${g.white.username} – ${g.black.username}`, url }); else { await navigator.clipboard.writeText(url); toast(t('Link copied'), 'good'); } } catch { /* cancelled */ }
  });
  $('#a-analyze').onclick = () => { try { sessionStorage.setItem('rookery:analysis-pgn', pgn); } catch { /* ignore */ } navigate('/analysis'); };
  $('#a-fav')?.addEventListener('click', async (e) => {
    const b = e.currentTarget, on = b.getAttribute('aria-pressed') !== 'true';
    try { await (on ? post : del)(`/api/library/${g.id}/favorite`); b.setAttribute('aria-pressed', on); b.querySelector('span').textContent = on ? t('Favourite') : t('Add to favourites'); toast(on ? t('Added to favourites') : t('Removed from favourites'), 'good'); } catch (err) { toast(t(err.message), 'bad'); }
  });
  $('#a-note-save')?.addEventListener('click', async () => {
    const st = $('#a-note-st');
    try { await put(`/api/library/${g.id}/note`, { note: $('#a-note').value }); st.textContent = t('Saved'); } catch (err) { st.textContent = t(err.message); }
  });
  setPly(plies.length);
  return () => { disposed = true; clearInterval(timer); document.removeEventListener('keydown', keys); board?.destroy(); };
}
