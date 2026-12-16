// Profile frames: the conditions that unlock each frame (rating, leaderboard place, games, different opponents) and
// whether it is offered at all, plus the log of every unlock, loss and regain. The server checks every value and
// re-applies the leaderboard frames at once; players never send their own rating or place.
import { h } from '../dom.js';
import { get, put, can } from '../api.js';
import { input, toggle, toast, badge, loadingState, errorState, emptyState, fmtDate } from '../ui.js';
import { frameSvg } from '../../../js/ui/frames.js';

const KIND = { rating: 'Rating reward', rank: 'Leaderboard reward', special: 'Special achievement', season: 'Seasonal frame' };
const detailText = (d) => (!d ? '' : [d.rank != null ? `place #${d.rank}` : '', d.rating != null ? `rating ${d.rating}` : '', d.games != null ? `${d.games} games` : '', d.streak != null ? `streak ${d.streak}` : ''].filter(Boolean).join(' · '));
const ACTION = { unlock: ['Unlocked', 'good'], revoke: ['Lost', 'bad'], regain: ['Regained', 'good'] };

export async function mount(host, ctx) {
  host.replaceChildren(loadingState(6));
  let frames, events;
  try { [{ frames }, { events }] = await Promise.all([get('/api/admin/frames'), get('/api/admin/frames/events')]); } catch (e) { host.replaceChildren(errorState(e, () => mount(host, ctx))); return; }
  const writable = can('settings:write');
  const dis = { disabled: !writable };
  const art = (id) => { const s = h('span', { class: 'frame-art', style: { display: 'inline-block', width: '44px', height: '44px' } }); s.innerHTML = frameSvg(id); return s; };
  const num = (f, key, label, min, max) => input({ type: 'number', value: f[key] ?? '', min, max, step: 1, style: { width: '96px' }, 'aria-label': `${f.name}: ${label}`, ...dis, onchange: async (e) => {
    const v = e.target.value === '' ? null : Number(e.target.value);
    await save(f, { [key]: v }, e.target);
  } });

  async function save(f, patch, el) {
    try {
      const { frame } = await put('/api/admin/frames/' + encodeURIComponent(f.id), patch);
      Object.assign(f, { ...frame, holders: f.holders }); toast(`${f.name}: saved`);
      if (f.kind === 'rank') mount(host, ctx); // the bands and holders of the other leaderboard frames may have moved
    } catch (e) { toast(e.message, 'bad'); if (el && 'value' in el) el.value = f[Object.keys(patch)[0]] ?? ''; }
  }

  const rows = frames.map((f) => h('tr', null,
    h('td', null, art(f.id)),
    h('td', null, input({ value: f.name, maxlength: 40, 'aria-label': 'Frame name', ...dis, onchange: (e) => save(f, { name: e.target.value.trim() }, e.target) }), h('div', { class: 'muted small' }, `${KIND[f.kind]} · ${f.tier}`)),
    h('td', null, f.kind === 'rating' ? num(f, 'minRating', 'Minimum rating', 0, 4000) : h('span', { class: 'muted' }, '—')),
    h('td', null, f.kind === 'rank' ? [num(f, 'maxRank', 'Top place', 1, 5000), h('div', { class: 'muted small' }, !f.enabled ? 'Not offered' : f.minRank == null ? 'Same place as another frame: never given' : f.minRank === f.maxRank ? `Place ${f.maxRank}` : `Places ${f.minRank}–${f.maxRank}`)] : h('span', { class: 'muted' }, '—')),
    h('td', null, f.kind === 'special' || f.kind === 'season' ? h('span', { class: 'muted' }, '—') : num(f, 'minGames', 'Minimum rated games', 0, 10000)),
    h('td', null, f.kind === 'rank' ? num(f, 'minOpponents', 'Different opponents', 0, 1000) : f.kind === 'special' ? num(f, 'goal', 'Goal', 1, 100000) : f.kind === 'season' ? h('span', { class: 'muted small' }, `Site theme dates: ${f.special}`) : h('span', { class: 'muted' }, '—')),
    h('td', { class: 'num' }, `${f.holders.active} / ${f.holders.total}`),
    h('td', null, (() => { const s = toggle(f.enabled, (v) => save(f, { enabled: v }), `Offer ${f.name}`); if (!writable) s.firstChild.disabled = true; return s; })())));

  const table = h('section', { class: 'card stack' }, h('h3', { style: { margin: 0 } }, 'Frames and unlock conditions'),
    h('p', { class: 'muted small', style: { margin: 0 } }, 'Rating frames stay with a player once earned. Leaderboard frames are bands of the overall leaderboard: each covers the places after the next narrower frame up to its own top place (Top 1: place 1, Top 3: places 2–3, Top 10: places 4–10). They are given and taken away automatically as places change, and every change is logged below. Changes here apply at once.'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
      h('thead', null, h('tr', null, ['', 'Frame', 'Minimum rating', 'Top place', 'Minimum rated games', 'Opponents / goal', 'Holding now / ever', 'Offered'].map((t) => h('th', null, t)))),
      h('tbody', null, rows))));

  const log = h('section', { class: 'card stack' }, h('h3', { style: { margin: 0 } }, 'Unlock history'),
    events.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
      h('thead', null, h('tr', null, ['When', 'Player', 'Frame', 'Change', 'Details'].map((t) => h('th', null, t)))),
      h('tbody', null, events.map((e) => h('tr', null, h('td', null, fmtDate(e.at)), h('td', null, e.username), h('td', null, frames.find((f) => f.id === e.frame)?.name || e.frame),
        h('td', null, badge(...(ACTION[e.action] || [e.action]))), h('td', { class: 'muted small' }, detailText(e.detail)))))))
      : emptyState('No frame changes yet', 'Unlocks and losses of frames will be listed here.'));
  host.replaceChildren(h('div', { class: 'stack' }, table, log));
}
