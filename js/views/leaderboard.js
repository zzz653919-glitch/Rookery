// Global leaderboard: overall and per time control, period rankings, most improved and most active players.
// Ranks are computed by the server from stored rated games; this page only shows them.
import { esc, emptyState, loader, icon } from '../ui/dom.js';
import { avatarHtml, flag } from '../ui/user.js';
import { t, fmtLocalDate } from '../i18n/core.js';
import { net, get } from '../net.js';
import { replaceUrl } from '../url.js';

const BOARDS = [
  ['overall', 'Overall', 'crown'], ['bullet', 'Bullet', 'bolt'], ['blitz', 'Blitz', 'flame'], ['rapid', 'Rapid', 'clock'], ['classical', 'Classical', 'trophy'], ['puzzle', 'Puzzles', 'puzzle'],
  null, ['daily', 'Today', 'sun'], ['weekly', 'This week', 'chart'], ['monthly', 'This month', 'chart'], null, ['improved', 'Most improved', 'target'], ['active', 'Most active', 'swords'],
];
const ABOUT = {
  overall: 'Your overall rating is the average of your time-control ratings, weighted by games. Listed from 3 rated games.',
  bullet: 'Bullet rating. Listed from 3 rated games.', blitz: 'Blitz rating. Listed from 3 rated games.', rapid: 'Rapid rating. Listed from 3 rated games.', classical: 'Classical rating. Listed from 3 rated games.',
  puzzle: 'Puzzle rating. Listed from the first solved puzzle.',
  daily: 'Rating points won in rated games today (UTC).', weekly: 'Rating points won in rated games in the last 7 days.', monthly: 'Rating points won in rated games in the last 30 days.',
  improved: 'Rating points won in the last 90 days, from 5 rated games.', active: 'Finished games (rated and casual) in the last 30 days.',
};
const RATING = new Set(['overall', 'bullet', 'blitz', 'rapid', 'classical', 'puzzle']);
const valueLabel = (b) => (RATING.has(b) ? t('Rating') : b === 'active' ? t('Games') : t('Rating gain'));
const valueText = (b, v) => (RATING.has(b) || b === 'active' ? String(v) : (v > 0 ? '+' : '') + v);
const moveHtml = (p) => (p.moved == null ? (p.isNew ? `<span class="lb-move cp-up">${t('New')}</span>` : '') : p.moved > 0 ? `<span class="lb-move cp-up">▲${p.moved}</span>` : p.moved < 0 ? `<span class="lb-move cp-down">▼${-p.moved}</span>` : '<span class="lb-move muted">–</span>');

export async function mount(root) {
  if (!net.available) { root.innerHTML = emptyState({ emoji: '📡', title: t('Leaderboards need the Mateo server'), body: t('Ratings are kept on the server. Run Mateo with its server to see them.') }); return; }
  const qs = new URLSearchParams(location.search);
  let board = BOARDS.some((b) => b && b[0] === qs.get('board')) ? qs.get('board') : 'overall', page = 1, q = '', token = 0, disposed = false;
  root.innerHTML = `<div class="page-head"><div><div class="eyebrow">${t('Leaderboards')}</div><h1>${t('Global leaderboard')}</h1><p id="lb-about"></p></div></div>
    <div class="lb-boards cp-chips" id="boards" role="tablist">${BOARDS.map((b) => (b ? `<button type="button" role="tab" data-v="${b[0]}">${icon(b[2], 14)} ${t(b[1])}</button>` : '<span class="sep" aria-hidden="true"></span>')).join('')}</div>
    <div class="lb-tools"><input type="search" id="lb-q" placeholder="${t('Search players')}" aria-label="${t('Search players')}" maxlength="30">${net.user ? `<button class="btn sm" id="lb-find" type="button">${icon('target', 16)} ${t('Find me')}</button>` : ''}</div>
    <div id="lb-me"></div><div id="lb-body">${loader()}</div>`;
  const $ = (s) => root.querySelector(s);
  root.querySelectorAll('#boards button').forEach((b) => { b.onclick = () => { board = b.dataset.v; page = 1; load(); }; });
  let tmr = null;
  $('#lb-q').oninput = (e) => { clearTimeout(tmr); tmr = setTimeout(() => { q = e.target.value.trim(); page = 1; load(); }, 280); };
  $('#lb-find')?.addEventListener('click', async () => { q = ''; $('#lb-q').value = ''; const d = await fetchBoard(1); if (d?.me) { page = d.me.page; load(true); } else load(); });

  async function fetchBoard(p) { try { return await get(`/api/leaderboards/${board}?page=${p}${q ? '&q=' + encodeURIComponent(q) : ''}`); } catch (e) { return { error: e }; } }
  async function load(highlight = false) {
    const my = ++token;
    root.querySelectorAll('#boards button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === board));
    $('#lb-about').textContent = t(ABOUT[board]);
    replaceUrl('/leaderboard' + (board === 'overall' ? '' : '?board=' + board));
    $('#lb-body').innerHTML = loader();
    const d = await fetchBoard(page);
    if (disposed || my !== token) return;
    if (d.error) { $('#lb-body').innerHTML = emptyState({ title: t('Something went wrong'), body: esc(t(d.error.message)) }); return; }
    $('#lb-me').innerHTML = meCard(d);
    $('#lb-me .btn')?.addEventListener('click', () => { page = d.me.page; q = ''; $('#lb-q').value = ''; load(true); });
    if (!d.players.length) {
      $('#lb-body').innerHTML = q ? emptyState({ emoji: '🔎', title: t('No players found'), body: t('Nobody with that name is on this leaderboard.') })
        : emptyState({ emoji: '🏆', title: t('No ranked players yet'), body: t('Be the first: play rated games to appear here.'), actionHtml: `<a class="btn primary" href="#/play/online">${t('Play online')}</a>` });
      return;
    }
    const top = page === 1 && !q && d.players.length >= 3 ? d.players.slice(0, 3) : [];
    $('#lb-body').innerHTML = `${top.length ? podium(top) : ''}
      <div class="card flush"><table class="table"><thead><tr><th>#</th><th>${t('Player')}</th><th class="num">${valueLabel(board)}</th>${RATING.has(board) ? '' : `<th class="num hide-s">${t('Rating')}</th>`}<th class="num hide-s">${t('Games')}</th><th class="num hide-s">${t('Win rate')}</th>${RATING.has(board) ? `<th class="num">${t('Change')}</th>` : ''}</tr></thead><tbody>
      ${d.players.map((p) => `<tr class="${p.rank <= 3 ? 'rk' + p.rank : ''} ${net.user?.username === p.username ? 'me' : ''}" ${highlight && net.user?.username === p.username ? 'id="lb-mine"' : ''}>
        <td><span class="lb-place">${p.rank}</span></td>
        <td><a class="ulink row" href="#/profile/${encodeURIComponent(p.username)}">${avatarHtml(p, 36)}<span class="lb-who"><b>${esc(p.username)}</b> <span>${flag(p.country)}</span><small class="lb-mob muted">${p.games} ${t('games')}${p.winRate == null ? '' : ' · ' + p.winRate + '%'}</small></span></a></td>
        <td class="num"><b>${valueText(board, p.value)}</b></td>${RATING.has(board) ? '' : `<td class="num hide-s">${p.rating ?? '–'}</td>`}
        <td class="num hide-s">${p.games}</td><td class="num hide-s">${p.winRate == null ? '–' : p.winRate + '%'}</td>${RATING.has(board) ? `<td class="num">${moveHtml(p)}</td>` : ''}</tr>`).join('')}</tbody></table></div>
      ${d.pages > 1 ? `<div class="lb-pages"><button class="btn sm" id="lb-prev" type="button" ${d.page <= 1 ? 'disabled' : ''}>${icon('next', 16, 'flip-x')} ${t('Previous')}</button><span class="muted small">${t('Page {n} of {m}', { n: d.page, m: d.pages })}</span><button class="btn sm" id="lb-next" type="button" ${d.page >= d.pages ? 'disabled' : ''}>${t('Next')} ${icon('next', 16)}</button></div>` : ''}
      ${RATING.has(board) ? `<p class="muted small" style="margin-top:10px">${d.since ? t('Changes since {date}.', { date: fmtLocalDate(d.since + 'T00:00:00Z', { day: 'numeric', month: 'long' }) }) : t('Changes since the start of today.')}</p>` : ''}`;
    $('#lb-prev')?.addEventListener('click', () => { page = d.page - 1; load(); });
    $('#lb-next')?.addEventListener('click', () => { page = d.page + 1; load(); });
    if (highlight) $('#lb-mine')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function meCard(d) {
    if (!net.user) return '';
    const m = d.me;
    if (!m) return `<div class="card lb-me" style="grid-template-columns:1fr"><span class="muted">${board === 'puzzle' ? t('Solve a puzzle to appear on this leaderboard.') : RATING.has(board) ? t('You are not ranked here yet: play at least 3 rated games.') : t('No games in this period yet.')}</span></div>`;
    const change = RATING.has(board) && m.ratingChange != null ? `<span class="${m.ratingChange >= 0 ? 'cp-up' : 'cp-down'}">${m.ratingChange >= 0 ? '+' : ''}${m.ratingChange}</span>` : '';
    return `<div class="card lb-me"><span class="rk">#${m.rank}</span>${avatarHtml(m, 48)}
      <div><b>${t('Your position')}</b><div class="muted small">${valueLabel(board)} <b>${valueText(board, m.value)}</b> ${change} ${RATING.has(board) ? moveHtml(m) : ''} · ${t('{n} players', { n: d.total })}</div></div>
      <button class="btn sm" type="button">${icon('eye', 16)} ${t('Show my position')}</button></div>`;
  }
  function podium(top) {
    const order = [top[1], top[0], top[2]], cls = ['p2', 'p1', 'p3'];
    return `<div class="lb-podium">${order.map((p, i) => `<a class="lb-pod ${cls[i]}" href="#/profile/${encodeURIComponent(p.username)}"><span class="place">${p.rank}</span>${avatarHtml(p, i === 1 ? 92 : 72)}<b>${esc(p.username)} ${flag(p.country)}</b><span class="val">${valueText(board, p.value)}</span><span class="muted small">${p.games} ${t('games')}${p.winRate == null ? '' : ' · ' + p.winRate + '%'}</span></a>`).join('')}</div>`;
  }
  await load();
  return () => { disposed = true; clearTimeout(tmr); };
}
