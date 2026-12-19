// Settings → Profile Frames (the collection, grouped into rating, leaderboard, special and seasonal frames) and
// Settings → Profile privacy. What is unlocked comes from the server; picking a frame asks the server, which refuses
// a locked one.
import { esc, icon, toast } from './dom.js';
import { avatarHtml } from './user.js';
import { FRAME_GROUPS, TIER_LABEL } from './frames.js';
import { frameMotion, frameMotionStyles, frameChanges, loadSeen, saveSeen, frameToast, emptyHtml } from './frame-motion.js';
import { t, tn, fmtLocalDate } from '../i18n/core.js';
import { net, get, put, refreshRatings } from '../net.js';

export function frameRequirement(f) {
  if (f.kind === 'rating') {
    if (!f.minRating && !f.minGames) return t('Every player');
    return t('Rating {n} in any time control', { n: f.minRating }) + (f.minGames ? ' · ' + tn(f.minGames, '{n} rated game there|{n} rated games there') : '');
  }
  if (f.kind === 'rank') {
    const lo = f.minRank || 1;
    const place = f.maxRank === 1 ? t('No. 1 on the overall leaderboard') : lo === f.maxRank ? t('Place #{n} on the overall leaderboard', { n: lo })
      : t('Places #{a}–#{b} on the overall leaderboard', { a: lo, b: f.maxRank });
    const extra = [f.minGames ? tn(f.minGames, '{n} rated game|{n} rated games') : '', f.minOpponents ? tn(f.minOpponents, '{n} different opponent|{n} different opponents') : ''].filter(Boolean).join(' · ');
    return place + (extra ? ' · ' + extra : '');
  }
  if (f.kind === 'season') return f.progress?.theme ? t('During {name}', { name: t(f.progress.theme) }) : t('During its season or holiday');
  if (f.special === 'games') return tn(f.goal, '{n} rated game|{n} rated games');
  if (f.special === 'streak') return tn(f.goal, '{n} rated win in a row|{n} rated wins in a row');
  return '';
}
function progressOf(f) {
  const p = f.progress || {};
  if (f.kind === 'season') {
    if (p.open) return { pct: 1, text: p.end ? t('Available until {date}', { date: fmtLocalDate(p.end) }) : '' };
    return { pct: 0, text: p.start ? t('Opens on {date}', { date: fmtLocalDate(p.start) }) : t('Not on the calendar right now') };
  }
  if (f.status === 'unlocked') return { pct: 1, text: f.kind === 'rank' && p.rank ? t('Your place: #{n}', { n: p.rank }) : f.unlockedAt ? t('Since {date}', { date: fmtLocalDate(f.unlockedAt) }) : '' };
  if (f.kind === 'rating') {
    const need = Math.max(1, p.need || 0), base = Math.min(1200, need - 1);
    const pct = need <= 1200 ? (p.games >= p.needGames ? 1 : p.games / Math.max(1, p.needGames)) : Math.max(0, Math.min(1, (p.rating - base) / (need - base)));
    return { pct, text: `${t('Best rating')} ${p.rating} / ${need}${p.needGames && p.games < p.needGames ? ' · ' + t('{n} of {m} games', { n: p.games, m: p.needGames }) : ''}` };
  }
  if (f.kind === 'rank') {
    if (!p.rank) return { pct: 0, text: t('Not ranked yet: play 3 rated games') };
    return { pct: Math.min(1, (p.need || 1) / p.rank), text: (p.from && p.rank < p.from ? t('Your place: #{n}', { n: p.rank }) : t('Your place: #{n}', { n: p.rank })) + (p.needGames && p.games < p.needGames ? ' · ' + t('{n} of {m} games', { n: p.games, m: p.needGames }) : '') };
  }
  return { pct: Math.min(1, (p.value || 0) / Math.max(1, p.need || 1)), text: `${p.value || 0} / ${p.need}` };
}
const above = (f) => f.kind === 'rank' && f.status !== 'unlocked' && f.progress?.rank && f.progress.from && f.progress.rank < f.progress.from;
const STATUS = { unlocked: 'Unlocked', locked: 'Locked', lost: 'Not held right now' };
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const GROUP_ICON = { rank: 'crown', special: 'star', season: 'sun', rating: 'trophy' };

// Construction and change animations: js/ui/frame-motion.js (css/frames-motion.css). Picking a frame redraws only
// the preview and the two cards concerned; changes the server reports are shown on the cards they concern.
export async function mountFrameCollection(box) {
  let data, preview = null, busy = false, fm = null, root = null, styled = false, lastFetch = 0;
  const ended = new Set(); // seasonal frames whose season ended since this browser last saw the collection
  const statusOf = (f, before = false) => ({
    cls: f.status,
    text: data.selected === f.id ? (f.status === 'unlocked' ? t('In use') : f.kind === 'season' ? t('Chosen · comes back with its season') : t('Chosen · comes back when you regain the rank'))
      : above(f) ? t('You are above this band')
      : f.kind === 'season' ? (f.status === 'unlocked' ? t('Available now') : !before && ended.has(f.id) ? t('Season ended') : t('Not in season'))
      : t(STATUS[f.status]),
  });

  async function load() {
    const css = frameMotionStyles();
    try { data = await get('/api/frames'); } catch (e) {
      await css;
      box.innerHTML = `<div class="fc-root" data-no-motion>${emptyHtml(t(e.message || 'Frames can be chosen when you are online.'))}</div>`;
      return;
    }
    styled = await css;
    lastFetch = Date.now();
    preview = data.selected;
    const changes = frameChanges(loadSeen(), data.frames);
    changes.forEach((c) => c.type === 'expire' && ended.add(c.id));
    saveSeen(data.frames);
    drawAll(changes);
    announce(changes, true);
    watch();
  }

  const cardHtml = (f) => {
    const pr = progressOf(f), st = statusOf(f);
    return `<button type="button" class="fc-card ${f.status === 'unlocked' ? '' : 'locked'} ${data.selected === f.id ? 'on' : ''}" data-f="${f.id}" data-kind="${f.kind}" aria-pressed="${data.selected === f.id}">
      ${f.status === 'unlocked' ? '' : `<span class="fc-lock">${icon('lock', 14)}</span>`}${f.kind === 'rank' ? `<span class="fc-rank">${esc(t(TIER_LABEL[f.tier] || ''))}</span>` : ''}
      ${avatarHtml({ ...net.user, frame: f.id }, 76)}
      <b>${esc(t(f.name))}</b><span class="chip">${esc(t(TIER_LABEL[f.tier] || f.tier))}</span>
      <span class="fc-req">${esc(frameRequirement(f))}</span>
      <span class="cp-bar" aria-hidden="true"><i style="width:${Math.round(pr.pct * 100)}%"></i></span>
      <span class="muted small${f.kind !== 'season' && (f.status !== 'unlocked' || f.kind === 'rank') ? ' fc-num' : ''}">${esc(pr.text)}</span>
      <span class="fc-status ${st.cls}">${esc(st.text)}</span>
    </button>`;
  };
  function topInner() {
    const sel = data.frames.find((f) => f.id === preview);
    return `${avatarHtml({ ...net.user, frame: preview && sel ? preview : null }, 120)}
      <div><h4>${sel ? esc(t(sel.name)) : t('No frame')}</h4>
        <p class="muted small" style="margin:0 0 10px">${sel ? esc(frameRequirement(sel)) : t('Your picture without a frame.')}</p>
        <div class="btn-row">${sel && sel.status === 'unlocked' && data.selected !== sel.id ? `<button class="btn primary sm" id="fc-use" type="button">${icon('check', 16)} ${t('Use this frame')}</button>` : ''}
          ${sel && sel.status !== 'unlocked' ? `<span class="chip">${icon('lock', 14)} ${esc(sel.kind === 'season' ? t('Not in season') : t(STATUS[sel.status]))}</span>` : ''}
          ${data.selected ? `<button class="btn sm ghost" id="fc-none" type="button">${t('Back to the default (no frame)')}</button>` : ''}</div>
        <p class="muted small fc-place" style="margin:10px 0 0">${data.rank ? t('Your overall leaderboard place: #{n}', { n: data.rank }) : t('Play rated games to get an overall leaderboard place.')}${data.bestRank ? ' · ' + t('Best place: #{n}', { n: data.bestRank }) : ''}</p></div>`;
  }
  function drawAll(changes = []) {
    fm?.stop();
    const groups = FRAME_GROUPS.map(([kind, label]) => [kind, label, data.frames.filter((f) => f.kind === kind)]).filter((g) => g[2].length);
    box.innerHTML = `<div class="fc-root" data-no-motion>
      <div class="fc-top">${topInner()}</div>
      ${groups.length > 1 ? `<nav class="fc-tabs" aria-label="${t('Frame groups')}"><i class="fc-tab-ind" aria-hidden="true"></i>${groups.map(([kind, label]) => `<button type="button" data-jump="${kind}">${t(label)}</button>`).join('')}</nav>` : ''}
      ${groups.length ? groups.map(([kind, label, list]) => `<div class="fc-group" id="fc-g-${kind}" data-kind="${kind}"><h4>${icon(GROUP_ICON[kind] || 'trophy', 18)} ${t(label)}</h4><div class="fc-grid">${list.map(cardHtml).join('')}</div></div>`).join('')
        : emptyHtml(t('No frames to show yet.'))}
      <p class="muted small" style="margin:14px 0 0">${t('Rating and special frames stay yours once earned. Leaderboard frames come automatically with your place: No. 1 gets Top 1, places 2–3 get Top 3, places 4–10 get Top 10. Leave the band and the frame switches off (your best other frame is shown); come back and it switches on again.')} ${t('Seasonal and holiday frames are open to everyone while their season or holiday is on; a chosen one comes back by itself next time.')}</p></div>`;
    root = box.firstElementChild;
    fm = frameMotion(root, { styled, statusOf });
    root.querySelectorAll('.fc-card').forEach(wireCard);
    wireTop(); wireTabs();
    fm.prepare(data.frames, changes);
    fm.top(root.querySelector('.fc-top'), { roll: true });
  }
  function drawTop() {
    const top = root?.querySelector('.fc-top');
    if (!top) return;
    top.innerHTML = topInner();
    wireTop(); fm.top(top);
  }
  function wireCard(b) {
    b.addEventListener('pointerdown', () => fm.finish(b), { passive: true });
    b.onclick = () => { fm.finish(b); preview = b.dataset.f; drawTop(); root.querySelector('.fc-top')?.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' }); };
  }
  function wireTop() {
    root.querySelector('#fc-use')?.addEventListener('click', () => choose(preview));
    root.querySelector('#fc-none')?.addEventListener('click', () => choose(null));
  }
  // A card drawn again in its new state (in place, no construction).
  function redraw(id) {
    const old = id && root?.querySelector(`.fc-card[data-f="${CSS.escape(id)}"]`), f = id && data.frames.find((x) => x.id === id);
    if (!old || !f) return null;
    fm.finish(old);
    const tpl = document.createElement('template');
    tpl.innerHTML = cardHtml(f).trim();
    const card = tpl.content.firstElementChild;
    old.replaceWith(card); wireCard(card);
    fm.replaced(card, [...root.querySelectorAll('.fc-card')].indexOf(card));
    return card;
  }

  // Jump links to the groups; the indicator stretches towards the new group, then settles on it.
  function wireTabs() {
    const nav = root.querySelector('.fc-tabs');
    if (!nav) return;
    const ind = nav.querySelector('.fc-tab-ind'), btns = [...nav.querySelectorAll('button')];
    let cur = null, lockUntil = 0, settle = 0;
    const put = (x, w) => { ind.style.transform = `translateX(${x}px)`; ind.style.width = w + 'px'; };
    const setActive = (kind, animate = true) => {
      const b = btns.find((x) => x.dataset.jump === kind);
      if (!b) return;
      btns.forEach((x) => x.setAttribute('aria-current', String(x === b)));
      const x = b.offsetLeft, w = b.offsetWidth;
      clearTimeout(settle);
      if (animate && cur && cur.x !== x && !reduceMotion()) {
        const x0 = Math.min(cur.x, x), x1 = Math.max(cur.x + cur.w, x + w);
        put(x0, x1 - x0);
        settle = setTimeout(() => put(x, w), 170);
      } else put(x, w);
      cur = { x, w, kind };
    };
    btns.forEach((b) => { b.onclick = () => {
      lockUntil = Date.now() + 900; setActive(b.dataset.jump);
      root.querySelector('#fc-g-' + b.dataset.jump)?.scrollIntoView({ block: 'start', behavior: reduceMotion() ? 'auto' : 'smooth' });
    }; });
    setActive(btns[0].dataset.jump, false);
    requestAnimationFrame(() => nav.classList.add('ready'));
    const io = new IntersectionObserver((list) => {
      if (!box.isConnected) return io.disconnect();
      if (Date.now() < lockUntil) return;
      const vis = list.find((e) => e.isIntersecting);
      if (vis) setActive(vis.target.dataset.kind);
    }, { rootMargin: '-30% 0px -65% 0px' });
    root.querySelectorAll('.fc-group').forEach((g) => io.observe(g));
    if ('ResizeObserver' in window) new ResizeObserver(() => cur && box.isConnected && setActive(cur.kind, false)).observe(nav);
  }

  async function choose(id) {
    if (busy) return; busy = true;
    const before = data.selected;
    try {
      const r = await put('/api/me/frame', { frame: id }); // saved first; the animation follows the answer
      data.selected = r.frame; preview = r.frame; if (net.user) net.user.frame = r.frame;
      frameToast(r.frame ? t('Frame saved') : t('Frame removed'), { frame: r.frame });
      refreshRatings().then(() => fm.reattach()); // the account card and the top bar pick up the frame
      busy = false;
      drawTop(); redraw(before);
      fm.selected(redraw(r.frame));
    } catch (e) { busy = false; toast(t(e.message), 'bad'); drawTop(); }
  }

  // Notices for the changes the server reported (one per kind of change, one after another).
  function announce(changes, withRank) {
    const by = (type) => changes.filter((c) => c.type === type).map((c) => data.frames.find((f) => f.id === c.id)).filter(Boolean);
    const names = (l) => l.map((f) => t(f.name)).join(', ');
    const list = [
      [by('unlock'), (l) => t('Frame unlocked: {name}', { name: names(l) }), 'good'],
      [by('season'), (l) => t('Now available: {name}', { name: names(l) }), 'good'],
      [by('expire'), (l) => t('{name}: the season is over. The frame stays in your collection and comes back with its season.', { name: names(l) }), 'expire'],
      ...(withRank ? [[by('rank-on'), (l) => t('Leaderboard frame active: {name}', { name: names(l) }), 'good'], [by('rank-off'), (l) => t('Leaderboard frame paused: {name}', { name: names(l) }), 'expire']] : []),
    ].filter(([l]) => l.length);
    list.forEach(([l, text, kind], i) => setTimeout(() => box.isConnected && frameToast(text(l), { frame: l[0].id, kind, ms: 4200 }), 1400 + i * 900));
  }
  // While the collection is open: ask the server again when the page comes back into view, and at once when a
  // leaderboard notice arrives (js/social.js), then show what changed on the cards concerned.
  async function refresh(fromNotice) {
    if (busy) return;
    let next;
    try { next = await get('/api/frames'); } catch { return; }
    lastFetch = Date.now();
    if (!box.isConnected || busy) return;
    const changes = frameChanges(Object.fromEntries(data.frames.map((f) => [f.id, f.status])), next.frames);
    const same = next.frames.length === data.frames.length && next.frames.every((f, i) => f.id === data.frames[i].id);
    const selectedBefore = data.selected;
    data = next;
    if (!data.frames.some((f) => f.id === preview)) preview = data.selected;
    saveSeen(data.frames);
    changes.forEach((c) => (c.type === 'expire' ? ended.add(c.id) : ended.delete(c.id)));
    if (!same) drawAll(changes);
    else if (changes.length || data.selected !== selectedBefore) {
      for (const c of changes) fm.change(redraw(c.id), c, data.frames.find((f) => f.id === c.id));
      if (data.selected !== selectedBefore) { redraw(selectedBefore); redraw(data.selected); }
      drawTop();
    }
    announce(changes, !fromNotice);
    if (changes.some((c) => c.id === data.selected)) refreshRatings().then(() => fm.reattach());
  }
  function watch() {
    const onVis = () => { if (!box.isConnected) return unwatch(); if (document.visibilityState === 'visible' && Date.now() - lastFetch > 20000) refresh(false); };
    const onNotice = () => { if (!box.isConnected) return unwatch(); refresh(true); };
    const unwatch = () => { document.removeEventListener('visibilitychange', onVis); removeEventListener('mateo:frames', onNotice); };
    document.addEventListener('visibilitychange', onVis);
    addEventListener('mateo:frames', onNotice);
  }
  await load();
}

const PRIVACY = [['stats', 'Statistics'], ['history', 'Rating history'], ['games', 'Recent games'], ['openings', 'Openings and performance'], ['share', 'Others can open my games by link']];
export async function mountPrivacy(box) {
  let p;
  try { p = (await get('/api/me/privacy')).privacy; } catch { box.innerHTML = `<p class="muted small">${t('Privacy can be set when you are online.')}</p>`; return; }
  box.innerHTML = `<p class="muted small" style="margin:0">${t('Choose what other players see on your profile. You always see everything.')}</p>
    <div class="stack" style="gap:10px">${PRIVACY.map(([k, label]) => `<label class="row spread" style="gap:16px"><span>${t(label)}</span><span class="switch"><input type="checkbox" data-priv="${k}" ${p[k] ? 'checked' : ''}><span></span></span></label>`).join('')}</div>`;
  box.querySelectorAll('[data-priv]').forEach((c) => { c.onchange = async () => {
    const next = { ...p, [c.dataset.priv]: c.checked };
    try { p = (await put('/api/me/privacy', next)).privacy; toast(t('Saved'), 'good'); } catch (e) { c.checked = !c.checked; toast(t(e.message), 'bad'); }
  }; });
}
