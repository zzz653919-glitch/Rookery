// Presence and live news for the signed-in player, on every page.
// The server decides who is online: this page sends a heartbeat (~every 25 s) while it is open and in use, and stops
// when the tab stays hidden or untouched. The heartbeat answer carries new notifications and open game invitations, so
// invitations and friend requests arrive within seconds even on hosts without WebSockets (a WebSocket push, when there
// is one, only makes the next pull happen at once).
import { net, get, post, onAuth, refreshRatings } from './net.js';
import { onNotify } from './realtime.js';
import { esc } from './ui/dom.js';
import { avatarHtml } from './ui/user.js';
import { t } from './i18n/core.js';
import { appPath, go, onRoute, pageUrl } from './url.js';
import { showLocal } from './push.js';
import { checkFrameNews } from './ui/frame-motion.js';

const BEAT_MS = 25000, HIDDEN_STOP_MS = 3 * 60000, IDLE_STOP_MS = 15 * 60000;
const listeners = new Set();
export const state = { friendRequests: 0, invites: [], outgoing: [], unread: 0, items: [] };
export const onSocial = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = (news) => { for (const fn of listeners) { try { fn(state, news); } catch (e) { console.error(e); } } };

let wentAway = false, timer = null, lastId = 0, primed = false, lastInput = Date.now(), hiddenSince = 0, sentActivity = '', inFlight = null, stopped = true;
const shownInvites = new Set();   // invitation ids already shown as a card
const waiting = new Map();        // invitation id -> callback(invite view) for the sender's "waiting" dialog

// What the player is doing, from the address bar (the server double-checks "playing" against real games).
export function activityNow() {
  const r = (appPath().replace(/^\/?/, '').split(/[/?]/)[0] || 'home');
  return { game: 'playing', online: 'playing', computer: 'playing', local: 'playing', watch: 'watching', puzzles: 'puzzles', learn: 'learning', lesson: 'learning', openings: 'learning', endgames: 'learning', analysis: 'analysis', tournaments: 'tournament' }[r] || 'browsing';
}

// One heartbeat. Returns the server's answer (or null when signed out / unreachable).
export function beat() {
  if (!net.user || !net.available) return Promise.resolve(null);
  if (inFlight) return inFlight;
  sentActivity = activityNow();
  inFlight = post('/api/presence', { activity: sentActivity, after: lastId })
    .then((r) => { absorb(r); return r; })
    .catch(() => null)
    .finally(() => { inFlight = null; });
  return inFlight;
}

function absorb(r) {
  if (!r) return;
  const fresh = (r.items || []).filter((n) => n.id > lastId).sort((a, b) => a.id - b.id);
  if (fresh.length) lastId = fresh[fresh.length - 1].id;
  Object.assign(state, { friendRequests: r.friendRequests, invites: r.invites || [], outgoing: r.outgoing || [], unread: r.unread });
  state.items = [...fresh.slice().reverse(), ...state.items].slice(0, 40);
  if (primed) for (const n of fresh) announce(n);  // the first answer after loading only fills the list: no old toasts
  if (primed && fresh.length) showLocal(fresh.map((n) => ({ id: n.id, title: 'Mateo', body: notificationText(n), url: n.data?.gameId ? pageUrl('/game/' + n.data.gameId) : null })));
  primed = true;
  for (const inv of state.invites) if (!shownInvites.has(inv.id)) { shownInvites.add(inv.id); inviteCard(inv); }
  for (const id of [...cards.keys()]) if (!state.invites.some((i) => i.id === id)) cards.get(id).gone();
  emit(fresh);
}

function schedule() {
  clearTimeout(timer); timer = null;
  if (stopped || !net.user) return;
  const idle = Date.now() - lastInput > IDLE_STOP_MS, longHidden = document.hidden && hiddenSince && Date.now() - hiddenSince > HIDDEN_STOP_MS;
  if (idle || longHidden) { goOffline(); return; }  // away: stop counting as online; any input brings it back
  timer = setTimeout(async () => { await beat(); schedule(); }, BEAT_MS);
}

// ---- several tabs of one browser share a session: only the last one to close says "offline"
const TAB = Math.random().toString(36).slice(2, 10);
const tabKey = 'rk_tab_' + TAB;
const markTab = () => { try { localStorage.setItem(tabKey, String(Date.now())); } catch { /* storage blocked */ } };
const otherTabsOpen = () => { try { return Object.keys(localStorage).some((k) => k.startsWith('rk_tab_') && k !== tabKey && Date.now() - +localStorage.getItem(k) < 40000); } catch { return false; } };
function goOffline() {
  clearTimeout(timer); timer = null; wentAway = true;
  try { localStorage.removeItem(tabKey); } catch { /* ignore */ }
  if (!net.user || !net.csrf || otherTabsOpen()) return;
  try { fetch('api/presence/offline', { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-csrf-token': net.csrf }, body: '{}' }); } catch { /* the TTL takes care of it */ }
}
function wake() {
  lastInput = Date.now();
  if (wentAway && net.user && !document.hidden) { wentAway = false; markTab(); beat().then(schedule); }
}

let socialStarted = false;
export function startSocial() {
  if (socialStarted) return; // also started later when the app opened offline and the connection came back
  socialStarted = true;
  stopped = false;
  const start = () => { if (net.user) setTimeout(checkFrameNews, 4000); lastId = 0; primed = false; state.items = []; shownInvites.clear(); for (const c of cards.values()) c.gone(); if (net.user) { wentAway = false; markTab(); beat().then(schedule); } else { clearTimeout(timer); emit([]); } };
  let uid = net.user?.id ?? null;
  onAuth(() => { const n = net.user?.id ?? null; if (n !== uid) { uid = n; start(); } });
  onNotify(() => { if (net.user) beat(); });         // WebSocket push: pull the news now
  for (const ev of ['pointerdown', 'keydown', 'scroll', 'touchstart']) addEventListener(ev, wake, { passive: true, capture: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenSince = Date.now(); return; }
    hiddenSince = 0; lastInput = Date.now();
    if (net.user) { wentAway = false; markTab(); beat().then(schedule); }
  });
  onRoute(() => { if (net.user && activityNow() !== sentActivity) beat(); });
  addEventListener('pagehide', goOffline);
  setInterval(() => { if (!document.hidden && net.user) markTab(); }, 10000);
  start();
}

// ---------------------------------------------------------------- toasts with a picture and an action
const TEXT = {
  'invite': '{name} invites you to a game',
  'invite-accepted': '{name} accepted your game invitation',
  'invite-declined': '{name} declined your game invitation',
  'invite-cancelled': '{name} cancelled the game invitation',
  'invite-expired': 'Your invitation to {name} expired',
  'friend-request': '{name} wants to be your friend',
  'friend-accepted': '{name} accepted your friend request',
  'friend-declined': '{name} declined your friend request',
  'rank-1': 'You are the No. 1 player! The Top 1 frame is yours.',
  'rank-top3': 'You reached place #{rank}: the Top 3 frame is yours.',
  'rank-top10': 'You entered the Top 10 at place #{rank}: the Top 10 frame is yours.',
  'rank-top': 'You reached place #{rank}: the Top {top} frame is yours.',
  'rank-regained': 'You are back at place #{rank}: your Top {top} frame is active again.',
  'rank-lost': 'You dropped to place #{rank}: the Top {top} frame is no longer active.',
};
export const notificationText = (n) => t(TEXT[n.kind] || '{name}', { name: n.actor?.username || '?', rank: n.data?.rank ?? '–', top: n.data?.top ?? '' });

function announce(n) {
  if (n.kind === 'invite') return;                         // shown as an invitation card instead
  if (n.kind === 'invite-accepted' && waiting.has(n.ref)) return; // the open "waiting" dialog takes the player to the game
  const action = n.kind === 'invite-accepted' && n.data?.gameId ? { label: t('Open game'), href: '#/game/' + n.data.gameId }
    : n.kind === 'friend-request' ? { label: t('View'), href: '#/friends?tab=requests' }
    : n.kind.startsWith('rank-') ? { label: t('Leaderboard'), href: '#/leaderboard' } : null;
  if (n.kind.startsWith('rank-')) { refreshRatings(); dispatchEvent(new Event('mateo:frames')); } // the player's own frame may have changed (an open frame collection asks again)
  richToast({ user: n.kind.startsWith('rank-') ? (n.kind === 'rank-lost' ? null : { ...net.user, frame: n.data?.frame }) : n.actor, text: notificationText(n), kind: /accepted|rank-(1|top|regained)/.test(n.kind) ? 'good' : /declined|expired|cancelled/.test(n.kind) ? '' : 'good', action });
  if (n.kind === 'invite-accepted' && n.data?.gameId && !/^\/game\//.test(appPath())) go('/game/' + n.data.gameId);
}

export function richToast({ user, text, kind = '', action = null, ms = 6000 }) {
  const box = document.getElementById('toasts'); if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast social-toast fm-note ' + kind; // css/frames-motion.css: unfolds from a gold line, folds back
  el.innerHTML = `${user ? avatarHtml(user, 34) : ''}<span class="st-text">${esc(text)}</span>${action ? `<a class="btn sm primary" href="${esc(action.href)}">${esc(action.label)}</a>` : ''}`;
  el.querySelector('a')?.addEventListener('click', () => el.remove());
  box.appendChild(el);
  setTimeout(() => el.classList.add('out'), ms - 450);
  setTimeout(() => el.remove(), ms);
}

// ---------------------------------------------------------------- incoming invitation card (any page)
const cards = new Map();
const tcText = (base, inc) => `${base >= 60 ? base / 60 : base + 's'}+${inc}`;
export { tcText };
const colorText = (c) => (c === 'w' ? t('You play Black') : c === 'b' ? t('You play White') : t('Random colours'));

function inviteCard(inv) {
  let stack = document.getElementById('invite-stack');
  if (!stack) { stack = document.createElement('div'); stack.id = 'invite-stack'; stack.setAttribute('aria-live', 'assertive'); document.body.appendChild(stack); }
  const el = document.createElement('div');
  el.className = 'invite-card'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-label', t('Game invitation'));
  const deadline = Date.now() + (inv.msLeft ?? 120000);
  el.innerHTML = `<div class="ic-head">${avatarHtml(inv.from, 48)}<div><div class="eyebrow">${t('Game invitation')}</div><b>${esc(inv.from.username)}</b><small class="muted">${t('invites you to a game')}</small></div></div>
    <div class="ic-tc"><span class="chip">⏱ ${tcText(inv.base, inv.inc)}</span><span class="chip">${esc(colorText(inv.color))}</span><span class="chip muted">${t('Casual · rating unchanged')}</span></div>
    <div class="ic-bar"><i></i></div>
    <div class="btn-row"><button class="btn primary" data-a type="button">${t('Accept')}</button><button class="btn" data-d type="button">${t('Decline')}</button></div>`;
  stack.appendChild(el);
  const bar = el.querySelector('.ic-bar i'), total = Math.max(1, deadline - Date.now());
  const tick = setInterval(() => { const left = deadline - Date.now(); bar.style.width = Math.max(0, (left / total) * 100) + '%'; if (left <= 0) gone(); }, 250);
  function gone() { clearInterval(tick); cards.delete(inv.id); el.classList.add('out'); setTimeout(() => el.remove(), 250); }
  cards.set(inv.id, { gone });
  const btns = el.querySelectorAll('button');
  const busy = (on) => btns.forEach((b) => { b.disabled = on; });
  el.querySelector('[data-a]').onclick = async () => {
    busy(true);
    try { const r = await post(`/api/invites/${inv.id}/accept`, {}); gone(); go('/game/' + r.gameId); beat(); }
    catch (e) { busy(false); richToast({ text: t(e.message), kind: 'bad' }); if (e.status === 409 || e.status === 404) gone(); }
  };
  el.querySelector('[data-d]').onclick = async () => {
    busy(true);
    try { await post(`/api/invites/${inv.id}/decline`, {}); } catch { /* already gone */ }
    gone(); beat();
  };
}

// ---------------------------------------------------------------- the sender side
// Follow one sent invitation until it is answered. fn(inviteView) runs on every change; returns a stop function.
export function followInvite(id, fn) {
  waiting.set(id, fn);
  let alive = true;
  const poll = async () => {
    if (!alive) return;
    try {
      const v = await get('/api/invites/' + id);
      fn(v);
      if (v.status !== 'pending') { stop(); return; }
    } catch { /* retry */ }
    if (alive) to = setTimeout(poll, document.hidden ? 4000 : 1500);
  };
  let to = setTimeout(poll, 1200);
  const off = onSocial((s, news) => { if (news.some((n) => n.ref === id)) { clearTimeout(to); poll(); } });
  function stop() { alive = false; clearTimeout(to); off(); waiting.delete(id); }
  return stop;
}
