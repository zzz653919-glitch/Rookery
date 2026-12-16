// Settings → Profile Frames (the collection, grouped into rating, leaderboard, special and seasonal frames) and
// Settings → Profile privacy. What is unlocked comes from the server; picking a frame asks the server, which refuses
// a locked one.
import { esc, icon, toast } from './dom.js';
import { avatarHtml } from './user.js';
import { FRAME_GROUPS, TIER_LABEL } from './frames.js';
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

export async function mountFrameCollection(box) {
  let data, preview = null, busy = false;
  async function load() {
    try { data = await get('/api/frames'); } catch (e) { box.innerHTML = `<p class="muted small">${esc(t(e.message || 'Frames can be chosen when you are online.'))}</p>`; return; }
    preview = data.selected; draw();
  }
  function draw() {
    const me = { ...net.user };
    const sel = data.frames.find((f) => f.id === preview);
    const cardHtml = (f) => {
      const pr = progressOf(f);
      return `<button type="button" class="fc-card ${f.status === 'unlocked' ? '' : 'locked'} ${data.selected === f.id ? 'on' : ''}" data-f="${f.id}" aria-pressed="${data.selected === f.id}">
        ${f.status === 'unlocked' ? '' : `<span class="fc-lock">${icon('lock', 14)}</span>`}${f.kind === 'rank' ? `<span class="fc-rank">${esc(t(TIER_LABEL[f.tier] || ''))}</span>` : ''}
        ${avatarHtml({ ...me, frame: f.id }, 76)}
        <b>${esc(t(f.name))}</b><span class="chip">${esc(t(TIER_LABEL[f.tier] || f.tier))}</span>
        <span class="fc-req">${esc(frameRequirement(f))}</span>
        <span class="cp-bar" aria-hidden="true"><i style="width:${Math.round(pr.pct * 100)}%"></i></span>
        <span class="muted small">${esc(pr.text)}</span>
        <span class="fc-status ${f.status}">${data.selected === f.id ? (f.status === 'unlocked' ? t('In use') : f.kind === 'season' ? t('Chosen · comes back with its season') : t('Chosen · comes back when you regain the rank')) : above(f) ? t('You are above this band') : f.kind === 'season' ? t(f.status === 'unlocked' ? 'Available now' : 'Not in season') : t(STATUS[f.status])}</span>
      </button>`;
    };
    box.innerHTML = `
      <div class="fc-top">${avatarHtml({ ...me, frame: preview && sel ? preview : null }, 120)}
        <div><h4>${sel ? esc(t(sel.name)) : t('No frame')}</h4>
          <p class="muted small" style="margin:0 0 10px">${sel ? esc(frameRequirement(sel)) : t('Your picture without a frame.')}</p>
          <div class="btn-row">${sel && sel.status === 'unlocked' && data.selected !== sel.id ? `<button class="btn primary sm" id="fc-use" type="button">${icon('check', 16)} ${t('Use this frame')}</button>` : ''}
            ${sel && sel.status !== 'unlocked' ? `<span class="chip">${icon('lock', 14)} ${esc(sel.kind === 'season' ? t('Not in season') : t(STATUS[sel.status]))}</span>` : ''}
            ${data.selected ? `<button class="btn sm ghost" id="fc-none" type="button">${t('Back to the default (no frame)')}</button>` : ''}</div>
          <p class="muted small" style="margin:10px 0 0">${data.rank ? t('Your overall leaderboard place: #{n}', { n: data.rank }) : t('Play rated games to get an overall leaderboard place.')}${data.bestRank ? ' · ' + t('Best place: #{n}', { n: data.bestRank }) : ''}</p></div></div>
      ${FRAME_GROUPS.map(([kind, label]) => { const list = data.frames.filter((f) => f.kind === kind); return list.length ? `<div class="fc-group"><h4>${icon(kind === 'rank' ? 'crown' : kind === 'special' ? 'star' : kind === 'season' ? 'sun' : 'trophy', 18)} ${t(label)}</h4><div class="fc-grid">${list.map(cardHtml).join('')}</div></div>` : ''; }).join('')}
      <p class="muted small" style="margin:14px 0 0">${t('Rating and special frames stay yours once earned. Leaderboard frames come automatically with your place: No. 1 gets Top 1, places 2–3 get Top 3, places 4–10 get Top 10. Leave the band and the frame switches off (your best other frame is shown); come back and it switches on again.')} ${t('Seasonal and holiday frames are open to everyone while their season or holiday is on; a chosen one comes back by itself next time.')}</p>`;
    box.querySelectorAll('.fc-card').forEach((b) => { b.onclick = () => { preview = b.dataset.f; draw(); box.querySelector('.fc-top')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }; });
    box.querySelector('#fc-use')?.addEventListener('click', () => choose(preview));
    box.querySelector('#fc-none')?.addEventListener('click', () => choose(null));
  }
  async function choose(id) {
    if (busy) return; busy = true;
    try {
      const r = await put('/api/me/frame', { frame: id });
      data.selected = r.frame; preview = r.frame; if (net.user) net.user.frame = r.frame;
      toast(r.frame ? t('Frame saved') : t('Frame removed'), 'good');
      refreshRatings(); // the account card and the top bar pick up the frame
    } catch (e) { toast(t(e.message), 'bad'); }
    busy = false; draw();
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
