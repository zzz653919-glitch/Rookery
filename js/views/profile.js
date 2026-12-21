// Chess Profile 2.0: avatar with frame, overall rating and place, badges, statistics, rating history charts, performance
// by colour, time control and opening, recent games (opened in the Game Library), achievements and learning progress.
// On the player's own profile: the Profile Frames collection (js/ui/frame-collection.js), the only place frames are
// previewed, chosen and switched off; /profile?section=frames opens the page at it.
// Everything comes from the server (server/profiles.mjs), which leaves out what the player keeps private.
import { esc, icon, modal, toast, emptyState, loader, progressBar } from '../ui/dom.js';
import { avatarHtml, flag, presetAvatar, PRESET_COUNT, COUNTRIES } from '../ui/user.js';
import { t, tn, getLang, fmtLocalDate } from '../i18n/core.js';
import { net, get, post, updateProfile, api, logout, onAuth } from '../net.js';
import { ensureSignedIn } from '../auth-ui.js';
import { openAvatarEditor, fmtBytes } from '../ui/avatar-editor.js';
import { store, currentStreak } from '../store.js';
import { LESSONS } from '../data/lessons.js';
import { ACHIEVEMENTS, puzzleAccuracy } from '../progress.js';
import { LEVELS } from '../data/levels.js';
import { TIER_LABEL } from '../ui/frames.js';
import { mountFrameCollection } from '../ui/frame-collection.js';
import { resultText, tcLabel } from './game.js';

const CATS = [['bullet', 'Bullet', 'bolt'], ['blitz', 'Blitz', 'flame'], ['rapid', 'Rapid', 'clock'], ['classical', 'Classical', 'crown'], ['puzzle', 'Puzzles', 'puzzle']];
const since = (iso) => fmtLocalDate(iso, { year: 'numeric', month: 'long' });

export async function mount(root, { params, navigate }) {
  const own = !params.name;
  if (!net.available) { root.innerHTML = ownOffline(); return; }
  if (own && !net.user) {
    root.innerHTML = `<div class="page-head"><div><div class="eyebrow">${t('Profile')}</div><h1>${t('Your chess profile')}</h1></div></div>
      ${emptyState({ emoji: '👤', title: t('Sign in to see your profile'), body: t('Your rating, game history, achievements and learning progress live here.'), actionHtml: `<div class="btn-row" style="justify-content:center"><button class="btn primary" id="si" type="button">${t('Sign in')}</button><button class="btn" id="su" type="button">${t('Create account')}</button></div>` })}`;
    root.querySelector('#si').onclick = async () => { if (await ensureSignedIn('login')) mount(root, { params, navigate }); };
    root.querySelector('#su').onclick = async () => { if (await ensureSignedIn('register')) mount(root, { params, navigate }); };
    return;
  }
  const name = own ? net.user.username : params.name;
  root.innerHTML = loader();
  let data, pro;
  try { [data, pro] = await Promise.all([get('/api/users/' + encodeURIComponent(name)), get('/api/users/' + encodeURIComponent(name) + '/profile')]); }
  catch (e) { root.innerHTML = emptyState({ emoji: '🔎', title: t('Player not found'), body: esc(t(e.message)) }); return; }
  const u = { ...data.user, ...pro.user }, isMe = net.user?.username === u.username, H = pro.header, S = pro.stats;
  let friends = null; if (net.user && !isMe) { try { friends = await get('/api/friends'); } catch { /* ignore */ } }
  const isFriend = !!friends?.friends.some((f) => f.username === u.username), pending = !!friends?.outgoing.some((f) => f.username === u.username);

  const ratingCard = ([id, label, ic]) => { const r = data.ratings[id]; return `<div class="card rating-card"><div class="row spread"><span class="chip">${icon(ic, 14)} ${t(label)}</span><span class="muted small">${r.games} ${t('games')}</span></div><b class="big-rating">${r.rating}${id !== 'puzzle' && r.games < 30 ? '<sup>?</sup>' : ''}</b><div class="muted small">${t('Peak')} ${r.peak} · ${r.wins}${t('W')} ${r.draws}${t('D')} ${r.losses}${t('L')}</div></div>`; };
  const lv = H.level ? LEVELS.find((l) => l.id === H.level) : null;
  const badges = [
    H.rank ? `<span class="cp-badge rank">${icon('crown', 14)} ${H.rank <= 3 ? t('No. {n} in the world', { n: H.rank }) : t('#{n} on the leaderboard', { n: H.rank })}</span>` : '',
    ...H.badges.filter((b) => b.id !== 'rank').map((b) => `<span class="cp-badge">${avatarHtml({ ...u, frame: b.frame }, 22)} ${esc(t(TIER_LABEL[b.tier] || b.tier))}</span>`),
    H.achievements ? `<span class="cp-badge" style="padding-left:10px">${icon('trophy', 14)} ${tn(H.achievements, '{n} achievement|{n} achievements')}</span>` : '',
    H.framesUnlocked ? `<span class="cp-badge" style="padding-left:10px">${icon('star', 14)} ${tn(H.framesUnlocked, '{n} frame|{n} frames')}</span>` : '',
  ].filter(Boolean).join('');
  const hiddenNote = (key) => (isMe || pro.visible[key] ? '' : `<p class="muted small">${icon('lock', 14)} ${t('{name} keeps this private.', { name: esc(u.username) })}</p>`);

  // learning progress & achievements (this browser's data; synced to the account when signed in)
  const lessons = store.get('lessons'), ps = store.get('puzzles'), have = store.get('achievements');
  const doneCount = Object.keys(lessons.done).length, acc = puzzleAccuracy();
  const learning = isMe ? `<section class="card"><div class="row spread"><h3>${t('Learning progress')}</h3><a class="btn sm" href="#/progress">${t('Details')} ${icon('arrow', 14)}</a></div>
      <div class="grid cols-3" style="margin:10px 0"><div class="stat"><b>${doneCount}/${LESSONS.length}</b><span>${t('Lessons')}</span></div><div class="stat"><b>${Object.keys(ps.solved).length}</b><span>${t('Puzzles solved')}</span></div><div class="stat"><b>${currentStreak()}</b><span>${t('Day streak')}</span></div></div>
      ${progressBar(LESSONS.length ? doneCount / LESSONS.length : 0)}<p class="muted small" style="margin-top:8px">${acc === null ? '' : t('Puzzle accuracy {n}%', { n: Math.round(acc * 100) })} ${net.user ? '· ' + t('synced with your account') : ''}</p></section>
    <section class="card"><h3>${t('Achievements')} <span class="muted" style="font-weight:400">${Object.keys(have).length}/${ACHIEVEMENTS.length}</span></h3><div class="ach-grid" style="margin-top:12px">${ACHIEVEMENTS.map((a) => `<div class="ach ${have[a.id] ? 'on' : ''}"><div class="ico">${icon(have[a.id] ? a.icon : 'lock', 20)}</div><div><b>${esc(t(a.name))}</b><small>${esc(t(a.desc))}</small></div></div>`).join('')}</div></section>` : '';

  const stat = (label, value, cls = '') => `<div class="cp-stat"><span>${label}</span><b class="${cls}">${value}</b></div>`;
  // leaderboard standing: place, best place, the leaderboard frame and what the next band takes (public, like the leaderboard)
  const R = pro.ranking;
  const rankHtml = R ? (() => {
    const fr = R.frame, nx = R.next;
    const band = (b) => (b.top === 1 ? t('No. 1') : b.from === b.top ? '#' + b.top : `#${b.from}–${b.top}`);
    const frameLine = fr ? (fr.status === 'active' ? `<span class="chip good">${icon('check', 14)} ${t('Active')}</span> ${esc(t(fr.name))} <span class="muted small">(${band(fr)})</span>`
      : `<span class="chip warn">${icon('lock', 14)} ${t('Not yet')}</span> ${esc(t(fr.name))} <span class="muted small">${t('needs {g} rated games and {o} different opponents', { g: fr.minGames, o: fr.minOpponents })}</span>`)
      : `<span class="muted">${t('No leaderboard frame right now')}</span>`;
    const pctNext = !R.rank ? 0 : nx ? Math.max(0.04, Math.min(1, nx.top / R.rank)) : 1;
    const nextLine = !R.rank ? (R.gamesToRank ? tn(R.gamesToRank, '{n} more rated game to get a place|{n} more rated games to get a place') : t('Not on the leaderboard')) : nx
      ? `${t('{n} places to {frame}', { n: nx.places, frame: t(nx.name) })}${nx.ratingGap ? ` · <b class="cp-up">+${nx.ratingGap}</b> ${t('rating needed to reach that place')}` : ''}` : t('You are at the very top.');
    return `<section class="card cp-rank"><div class="cp-section-title"><h3>${icon('crown', 18)} ${t('Global leaderboard')}</h3><a class="btn sm" href="#/leaderboard">${t('Leaderboard')} ${icon('arrow', 14)}</a></div>
      <div class="cp-rank-grid">
        <div class="cp-rank-art">${avatarHtml({ ...u, frame: fr ? fr.id : (nx ? nx.id : null) }, 84)}${fr && fr.status === 'active' ? '' : '<span class="cp-rank-ghost"></span>'}</div>
        <div class="cp-stats cp-rank-stats">${stat(t('Current place'), R.rank ? '#' + R.rank : '–')}${stat(t('Best place'), R.bestRank ? '#' + R.bestRank : '–')}${stat(t('Players ranked'), R.total)}</div>
      </div>
      <div class="stack" style="gap:8px;margin-top:12px"><div>${t('Leaderboard frame')}: ${frameLine}</div>
        <div class="cp-bar" title="${esc(t('Progress to the next band'))}"><i class="w" style="width:${(pctNext * 100).toFixed(1)}%"></i></div><div class="muted small">${nextLine}</div></div></section>`;
  })() : '';
  const statsHtml = S ? `<section class="card"><div class="cp-section-title"><h3>${t('Chess statistics')}</h3></div><div class="cp-stats">
      ${stat(t('Games played'), S.games)}${stat(t('Wins'), S.wins, 'cp-up')}${stat(t('Losses'), S.losses, 'cp-down')}${stat(t('Draws'), S.draws)}
      ${stat(t('Win percentage'), S.winPct == null ? '–' : S.winPct + '%')}${stat(t('Current rating'), S.rating)}${stat(t('Highest rating'), S.peak)}
      ${stat(t('Rating progress (30 days)'), S.progress30 == null ? '–' : (S.progress30 >= 0 ? '+' : '') + S.progress30, S.progress30 > 0 ? 'cp-up' : S.progress30 < 0 ? 'cp-down' : '')}
      ${stat(t('Best winning streak'), S.bestStreak)}${stat(t('Average game'), S.avgDurationSec == null ? '–' : fmtDur(S.avgDurationSec))}
      ${stat(t('Favourite time control'), S.favoriteCategory ? `${t(cap(S.favoriteCategory))} <small class="muted">${esc(S.favoriteTimeControl || '')}</small>` : '–')}</div>
      ${S.games ? `<div class="cp-bar" style="margin-top:12px" title="${S.wins} / ${S.draws} / ${S.losses}"><i class="w" style="width:${pct(S.wins, S.games)}%"></i><i class="d" style="width:${pct(S.draws, S.games)}%"></i><i class="l" style="width:${pct(S.losses, S.games)}%"></i></div>` : ''}</section>` : '';
  const P = pro.performance;
  const sideBox = (label, o) => `<div><b>${label}</b><span class="muted small">${o.games} ${t('games')} · ${o.games ? Math.round(100 * (o.wins + o.draws / 2) / o.games) : 0}% ${t('score')}</span><div class="cp-bar"><i class="w" style="width:${pct(o.wins, o.games)}%"></i><i class="d" style="width:${pct(o.draws, o.games)}%"></i><i class="l" style="width:${pct(o.losses, o.games)}%"></i></div><span class="muted small">${o.wins}${t('W')} · ${o.draws}${t('D')} · ${o.losses}${t('L')}</span></div>`;
  const openRow = (o) => `<div class="cp-open"><span class="eco">${esc(o.eco)}</span><span>${o.color === 'w' ? '⚪' : '⚫'} ${esc(o.name)}</span><span class="chip">${o.games} · ${o.score}%</span></div>`;
  const perfHtml = P ? `<section class="card stack"><h3 style="margin:0">${t('Chess performance')}</h3>
      <div class="cp-side">${sideBox(t('With white'), P.white)}${sideBox(t('With black'), P.black)}</div>
      ${Object.keys(P.byCategory).length ? `<div><b class="small">${t('By time control')}</b><table class="table" style="margin-top:6px"><tbody>${Object.entries(P.byCategory).map(([c, o]) => `<tr><td>${t(cap(c))}</td><td class="num">${o.games}</td><td class="num">${o.wins}${t('W')} ${o.draws}${t('D')} ${o.losses}${t('L')}</td><td class="num"><b>${Math.round(100 * (o.wins + o.draws / 2) / o.games)}%</b></td></tr>`).join('')}</tbody></table></div>` : ''}
      <div class="grid cols-2" style="gap:14px"><div><b class="small">${t('Favourite openings')}</b>${P.favorite.length ? P.favorite.map(openRow).join('') : `<p class="muted small">${t('Play more games and the openings you like will show up here.')}</p>`}</div>
        <div><b class="small">${t('Most successful openings')}</b>${P.best.length ? P.best.map(openRow).join('') : `<p class="muted small">${t('Shown from two games with the same opening.')}</p>`}</div></div></section>` : '';
  const recentHtml = pro.recent ? `<section class="card"><div class="cp-section-title"><h3>${t('Recent games')}</h3>${isMe ? `<a class="btn sm" href="#/library">${icon('book', 14)} ${t('Game Library')}</a>` : ''}</div>
      ${pro.recent.length ? pro.recent.map((g) => `<div class="cp-game"><span class="res ${g.result}">${g.result === 'w' ? t('W') : g.result === 'l' ? t('L') : t('D')}</span>${avatarHtml(g.opponent, 30)}
        <div class="who"><a href="#/profile/${encodeURIComponent(g.opponent.username)}"><b>${esc(g.opponent.username)}</b> <span class="muted small">${g.opponent.rating}</span></a>
          <span class="muted small">${tcLabel(g)} · ${g.kind === 'rated' ? t('Rated') : t('Casual')} · ${fmtLocalDate(g.date)}</span></div>
        ${g.delta != null ? `<b class="${g.delta >= 0 ? 'up' : 'down'}">${g.delta >= 0 ? '+' : ''}${g.delta}</b>` : '<span></span>'}
        <a class="btn sm" href="#/library/${g.id}" title="${t('Open in Game Library')}">${icon('play', 14)}<span class="hide-s"> ${t('Open')}</span></a></div>`).join('') : `<p class="muted">${t('No games yet.')}</p>`}</section>` : `<section class="card"><h3>${t('Recent games')}</h3>${hiddenNote('games')}</section>`;
  const historyHtml = pro.history ? `<section class="card"><div class="cp-section-title"><h3>${t('Rating history')}</h3><div class="cp-chips" id="rh-range">${[['day', '24h'], ['week', '1W'], ['month', '1M'], ['all', 'All']].map(([v, l]) => `<button type="button" data-v="${v}">${t(l)}</button>`).join('')}</div></div>
      <div class="cp-chips" id="rh-cat" style="margin-bottom:10px"></div><div id="rh-chart"></div>
      <div class="muted small" style="margin-top:12px">${t('Daily rating changes (30 days)')}</div><div class="cp-days" id="rh-days"></div></section>` : `<section class="card"><h3>${t('Rating history')}</h3>${hiddenNote('history')}</section>`;

  const framesHtml = `<section class="card stack cp-frames" id="frames" aria-labelledby="h-frames"><div class="cp-section-title"><h3 id="h-frames">${icon('star', 18)} ${t('Profile Frames')}</h3></div><div id="frames-box"><p class="muted small">${t('Loading…')}</p></div></section>`;
  root.innerHTML = `
    <section class="card cp-head"><div class="ph-avatar">${avatarHtml(u, u.frame ? 124 : 104)}${isMe ? `<button class="ph-cam" id="cam" type="button" aria-label="${t('Change profile picture')}" title="${t('Change profile picture')}">${icon('upload', 16)}</button>` : ''}</div>
      <div class="ph-main"><h1 class="cp-name">${esc(u.username)} ${flag(u.country)} <span class="cp-id">ID ${H.playerId}</span></h1>
        <div class="cp-meta">${u.online ? `<span><i class="dot on"></i> ${t('Online')}</span>` : `<span><i class="dot"></i> ${t('Offline')}</span>`}<span>${t('Member since {date}', { date: since(u.createdAt) })}</span>${lv ? `<span class="chip good">${esc(t(lv.name))}</span>` : ''}</div>
        ${u.bio ? `<p style="margin:8px 0 0">${esc(u.bio)}</p>` : ''}<div class="cp-badges">${badges}</div></div>
      <div class="cp-rating"><b>${H.rating}</b><span>${t('Overall rating')}${H.rank ? ` · #${H.rank}` : ''}</span></div>
      <div class="btn-row ph-actions">${isMe ? `<button class="btn" id="edit" type="button">${icon('gear', 16)} ${t('Edit profile')}</button><button class="btn" id="to-frames" type="button" aria-controls="frames">${icon('star', 16)} ${t('Profile frames')}</button><a class="btn" href="#/library">${icon('book', 16)} ${t('Game Library')}</a><button class="btn ghost" id="out" type="button">${icon('x', 16)} ${t('Sign out')}</button>`
        : `${net.user ? (isFriend ? `<span class="chip good">${t('Friends')}</span>` : pending ? `<span class="chip">${t('Request sent')}</span>` : `<button class="btn primary" id="addf" type="button">${icon('users', 16)} ${t('Add friend')}</button>`) : ''}${net.user ? `<button class="btn ghost" id="rep" type="button">${icon('flag', 16)} ${t('Report')}</button>` : ''}`}</div></section>
    <div class="grid cols-5 ratings">${CATS.map(ratingCard).join('')}</div>
    <div class="stack" style="margin-top:16px">${rankHtml}${isMe ? framesHtml : ''}${statsHtml || `<section class="card"><h3>${t('Chess statistics')}</h3>${hiddenNote('stats')}</section>`}${historyHtml}</div>
    <div class="grid cols-2" style="align-items:start;margin-top:16px">
      <div class="stack">${recentHtml}${perfHtml || `<section class="card"><h3>${t('Chess performance')}</h3>${hiddenNote('openings')}</section>`}</div>
      <div class="stack">${learning}${isMe ? `<section class="card"><h3>${t('Who sees what')}</h3><p class="muted small">${t('Choose which parts of your profile other players can see.')}</p><a class="btn sm" href="#/settings?section=privacy">${icon('lock', 14)} ${t('Profile privacy')}</a></section>` : ''}</div>
    </div>`;
  const on = (id, fn) => { const b = root.querySelector('#' + id); if (b) b.onclick = fn; };
  on('out', async () => { await logout(); navigate('/home'); });
  on('edit', () => editProfile(() => mount(root, { params, navigate })));
  on('cam', () => openAvatarEditor({ onSaved: () => mount(root, { params, navigate }) }));
  on('addf', async () => { try { await post('/api/friends/request', { username: u.username }); toast(t('Friend request sent'), 'good'); mount(root, { params, navigate }); } catch (e) { toast(t(e.message), 'bad'); } });
  on('rep', () => reportUser(u.username));
  if (pro.history) ratingHistory(root, pro.history);
  let off = () => {};
  if (isMe) {
    const box = root.querySelector('#frames-box');
    const toFrames = () => root.querySelector('#frames')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    on('to-frames', toFrames);
    // the picture at the top of the page shows the frame as soon as one is chosen, switched off, won or lost
    const onFrame = (e) => {
      if (!root.isConnected) return off();
      const ph = root.querySelector('.cp-head .ph-avatar'), old = ph?.querySelector('.avf, .avatar-img');
      if (!old) return;
      const frame = e.detail?.frame ?? null, tmp = document.createElement('div');
      tmp.innerHTML = avatarHtml({ ...u, frame }, frame ? 124 : 104);
      if (tmp.firstElementChild) old.replaceWith(tmp.firstElementChild);
      u.frame = frame;
    };
    addEventListener('mateo:frame', onFrame);
    off = () => removeEventListener('mateo:frame', onFrame);
    mountFrameCollection(box).then(() => { if (root.isConnected && new URLSearchParams(location.search).get('section') === 'frames') toFrames(); });
  }
  return () => off();
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : 0);
const fmtDur = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);

// Interactive rating chart (per time control, 24 h / week / month / all time) and the daily changes of 30 days.
function ratingHistory(root, history) {
  const cats = [...new Set(history.map((h) => h.c))];
  if (!history.length) { root.querySelector('#rh-chart').innerHTML = `<p class="muted">${t('Rated games will draw your rating curve here.')}</p>`; root.querySelector('#rh-days').remove(); return; }
  const counts = Object.fromEntries(cats.map((c) => [c, history.filter((h) => h.c === c).length]));
  let cat = cats.sort((a, b) => counts[b] - counts[a])[0], range = 'all';
  const catBox = root.querySelector('#rh-cat');
  catBox.innerHTML = cats.map((c) => `<button type="button" data-v="${c}">${t(cap(c))} <span class="muted">${counts[c]}</span></button>`).join('');
  catBox.querySelectorAll('button').forEach((b) => { b.onclick = () => { cat = b.dataset.v; draw(); }; });
  root.querySelectorAll('#rh-range button').forEach((b) => { b.onclick = () => { range = b.dataset.v; draw(); }; });
  function draw() {
    catBox.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === cat));
    root.querySelectorAll('#rh-range button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === range));
    const since = { day: Date.now() - 864e5, week: Date.now() - 7 * 864e5, month: Date.now() - 30 * 864e5, all: 0 }[range];
    const all = history.filter((h) => h.c === cat).map((h) => ({ ...h, ts: Date.parse(h.t) }));
    let pts = all.filter((h) => h.ts >= since);
    const before = all.filter((h) => h.ts < since).pop();
    if (before) pts = [{ ...before, ts: since, d: 0, carry: true }, ...pts];
    const box = root.querySelector('#rh-chart');
    if (!pts.length) { box.innerHTML = `<p class="muted">${t('No rated games in this period.')}</p>`; return; }
    if (pts.length === 1) pts = [{ ...pts[0], ts: pts[0].ts - 3600e3, r: pts[0].r - pts[0].d, carry: true }, pts[0]];
    const W = 640, Hh = 220, L = 44, R = 10, T = 14, B = 26;
    const t0 = pts[0].ts, t1 = Math.max(pts.at(-1).ts, t0 + 1);
    const rs = pts.map((p) => p.r); let lo = Math.min(...rs), hi = Math.max(...rs); const padR = Math.max(10, (hi - lo) * 0.12); lo = Math.floor((lo - padR) / 10) * 10; hi = Math.ceil((hi + padR) / 10) * 10;
    const x = (ts) => L + (ts - t0) / (t1 - t0) * (W - L - R), y = (r) => T + (hi - r) / (hi - lo) * (Hh - T - B);
    const ticks = Array.from({ length: 4 }, (_, i) => Math.round(lo + (hi - lo) * i / 3));
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.ts).toFixed(1)} ${y(p.r).toFixed(1)}`).join('');
    const dates = [t0, (t0 + t1) / 2, t1].map((ts) => fmtLocalDate(new Date(ts), range === 'day' ? { hour: '2-digit', minute: '2-digit' } : { month: 'short', day: 'numeric' }));
    box.innerHTML = `<div class="cp-chart"><svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${t('Rating history')}">
      <defs><linearGradient id="rh-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e6c86e" stop-opacity=".35"/><stop offset="1" stop-color="#1f6b4a" stop-opacity="0"/></linearGradient></defs>
      ${ticks.map((v) => `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="axis" x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${v}</text>`).join('')}
      ${dates.map((d, i) => `<text class="axis" x="${[L, (L + W - R) / 2, W - R][i]}" y="${Hh - 6}" text-anchor="${['start', 'middle', 'end'][i]}">${esc(d)}</text>`).join('')}
      <path d="${line}L${x(pts.at(-1).ts).toFixed(1)} ${Hh - B}L${x(t0).toFixed(1)} ${Hh - B}Z" fill="url(#rh-fill)"/><path class="line" d="${line}"/>
      ${pts.length <= 80 ? pts.filter((p) => !p.carry).map((p) => `<circle class="dot" cx="${x(p.ts).toFixed(1)}" cy="${y(p.r).toFixed(1)}" r="3"/>`).join('') : ''}
      <line class="cursor" id="rh-cur" y1="${T}" y2="${Hh - B}" visibility="hidden"/><circle id="rh-dot" r="5" fill="#fff" stroke="#c9a54a" stroke-width="2" visibility="hidden"/></svg><div class="cp-tip" id="rh-tip" hidden></div></div>`;
    const svg = box.querySelector('svg'), tip = box.querySelector('#rh-tip'), cur = box.querySelector('#rh-cur'), dot = box.querySelector('#rh-dot');
    const real = pts.filter((p) => !p.carry);
    const show = (e) => {
      const rc = svg.getBoundingClientRect(); const px = (e.clientX - rc.left) / rc.width * W;
      let best = real[0]; for (const p of real) if (Math.abs(x(p.ts) - px) < Math.abs(x(best.ts) - px)) best = p;
      if (!best) return;
      const cx = x(best.ts), cy = y(best.r);
      cur.setAttribute('x1', cx); cur.setAttribute('x2', cx); cur.setAttribute('visibility', 'visible'); dot.setAttribute('cx', cx); dot.setAttribute('cy', cy); dot.setAttribute('visibility', 'visible');
      tip.hidden = false; tip.style.left = (cx / W * 100) + '%'; tip.style.top = (cy / Hh * rc.height) + 'px';
      tip.innerHTML = `<b>${best.r}</b> <span class="${best.d >= 0 ? 'cp-up' : 'cp-down'}">${best.d >= 0 ? '+' : ''}${best.d}</span><br><span class="muted">${esc(fmtLocalDate(best.t, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}</span>`;
    };
    svg.onpointermove = show; svg.onpointerdown = show;
    svg.onpointerleave = () => { tip.hidden = true; cur.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
  }
  // daily net change across all time controls, last 30 days
  const days = Array.from({ length: 30 }, (_, i) => { const d = new Date(Date.now() - (29 - i) * 864e5); return d.toISOString().slice(0, 10); });
  const net30 = Object.fromEntries(days.map((d) => [d, null]));
  for (const h of history) { const d = h.t.slice(0, 10); if (d in net30) net30[d] = (net30[d] || 0) + h.d; }
  const max = Math.max(5, ...Object.values(net30).map((v) => Math.abs(v || 0)));
  root.querySelector('#rh-days').innerHTML = days.map((d) => { const v = net30[d]; return `<i class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}" style="height:${v == null ? 6 : Math.max(8, Math.abs(v) / max * 100)}%" title="${esc(fmtLocalDate(d + 'T12:00:00Z'))}: ${v == null ? t('no rated games') : (v > 0 ? '+' : '') + v}"></i>`; }).join('');
  draw();
}

function ownOffline() {
  const have = store.get('achievements');
  return `<div class="page-head"><div><div class="eyebrow">${t('Profile')}</div><h1>${t('Your chess profile')}</h1><p>${t('Accounts and ratings need the Mateo server. Your learning progress below is stored on this device.')}</p></div><a class="btn" href="#/progress">${t('Learning progress')}</a></div>
    <section class="card"><h3>${t('Achievements')} <span class="muted" style="font-weight:400">${Object.keys(have).length}/${ACHIEVEMENTS.length}</span></h3><div class="ach-grid" style="margin-top:12px">${ACHIEVEMENTS.map((a) => `<div class="ach ${have[a.id] ? 'on' : ''}"><div class="ico">${icon(have[a.id] ? a.icon : 'lock', 20)}</div><div><b>${esc(t(a.name))}</b><small>${esc(t(a.desc))}</small></div></div>`).join('')}</div></section>`;
}

function editProfile(done) {
  const me = net.user; let avatar = me.avatar;
  const m = modal(`<h2>${t('Edit profile')}</h2>
    <div class="field-label">${t('Profile picture')}</div>
    <div class="avatar-grid" id="av">${Array.from({ length: PRESET_COUNT }, (_, i) => `<button type="button" class="av-btn" data-a="preset:${i + 1}" aria-pressed="${avatar === 'preset:' + (i + 1)}" aria-label="${t('Avatar {n}', { n: i + 1 })}">${presetAvatar(i + 1, 48)}</button>`).join('')}</div>
    <div class="row wrap" style="margin:10px 0"><button class="btn sm" id="av-up" type="button">${icon('upload', 16)} ${me.avatar === 'upload' ? t('Change or remove your picture') : t('Upload your own')}</button><small class="muted">${t('JPG, PNG or WebP, up to {max}', { max: fmtBytes(net.limits?.avatarMaxBytes || 5 * 1024 * 1024) })}</small>${me.avatar === 'upload' ? `<span class="chip">${avatarHtml(me, 22)} ${t('Custom picture in use')}</span>` : ''}</div>
    <label class="field"><span>${t('Country')}</span><select id="pf-country"><option value="">—</option>${COUNTRIES.map(([c, n]) => `<option value="${c}" ${me.country === c ? 'selected' : ''}>${flag(c)} ${esc(n)}</option>`).join('')}</select></label>
    <label class="field"><span>${t('About you')}</span><textarea id="pf-bio" maxlength="300" style="min-height:80px;font-family:inherit">${esc(me.bio || '')}</textarea></label>
    <div class="notice bad" id="pf-err" hidden></div>
    <div class="actions"><button class="btn primary" id="pf-save" type="button">${t('Save')}</button><button class="btn ghost" data-x type="button">${t('Cancel')}</button></div>`);
  const err = m.el.querySelector('#pf-err');
  m.el.querySelectorAll('.av-btn').forEach((b) => { b.onclick = () => { avatar = b.dataset.a; m.el.querySelectorAll('.av-btn').forEach((o) => o.setAttribute('aria-pressed', o === b)); }; });
  m.el.querySelector('[data-x]').onclick = () => m.close();
  m.el.querySelector('#av-up').onclick = () => { m.close(); openAvatarEditor({ onSaved: done }); };
  m.el.querySelector('#pf-save').onclick = async () => {
    try { const patch = { country: m.el.querySelector('#pf-country').value, bio: m.el.querySelector('#pf-bio').value }; if (avatar !== me.avatar && avatar.startsWith('preset:')) patch.avatar = avatar; await updateProfile(patch); toast(t('Profile saved'), 'good'); m.close(); done(); }
    catch (ex) { err.hidden = false; err.textContent = t(ex.message); }
  };
}

function reportUser(username) {
  const m = modal(`<h2>${t('Report {name}', { name: esc(username) })}</h2>
    <label class="field"><span>${t('Reason')}</span><select id="rp-reason"><option value="cheating">${t('Cheating')}</option><option value="abuse">${t('Abusive behaviour')}</option><option value="spam">${t('Spam')}</option><option value="other">${t('Other')}</option></select></label>
    <label class="field"><span>${t('Details (optional)')}</span><textarea id="rp-detail" maxlength="500" style="min-height:90px;font-family:inherit"></textarea></label>
    <div class="actions"><button class="btn primary" id="rp-go" type="button">${t('Send report')}</button><button class="btn ghost" data-x type="button">${t('Cancel')}</button></div>`);
  m.el.querySelector('[data-x]').onclick = () => m.close();
  m.el.querySelector('#rp-go').onclick = async () => { try { await post('/api/reports', { username, reason: m.el.querySelector('#rp-reason').value, detail: m.el.querySelector('#rp-detail').value }); toast(t('Thank you — a moderator will look at it.'), 'good'); m.close(); } catch (e) { toast(t(e.message), 'bad'); } };
}
