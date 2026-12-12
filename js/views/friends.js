// Friends: my friends, the players online right now (server presence) and requests — friend requests, live game
// invitations and challenges. Every list comes from the server; nothing here is invented on the page.
import { esc, icon, toast, modal, emptyState, loader } from '../ui/dom.js';
import { avatarHtml, flag } from '../ui/user.js';
import { t } from '../i18n/core.js';
import { appPath, replaceUrl } from '../url.js';
import { net, get, post, del, onAuth } from '../net.js';
import { onNotify } from '../realtime.js';
import { ensureSignedIn } from '../auth-ui.js';
import { onSocial, beat, followInvite, tcText, state as social } from '../social.js';

const TABS = ['friends', 'online', 'requests'];
const ACTIVITY = { browsing: 'Browsing', playing: 'Playing a game', watching: 'Watching a game', puzzles: 'Solving puzzles', learning: 'In a lesson', analysis: 'Analysing', tournament: 'In a tournament' };
const tabFromHash = () => { const m = /[?&]tab=(\w+)/.exec(appPath()); return TABS.includes(m?.[1]) ? m[1] : null; };

export async function mount(root, { navigate }) {
  if (!net.available) { root.innerHTML = emptyState({ emoji: '📡', title: t('Friends need the Mateo server'), body: t('Accounts and friends live on the server.') }); return; }
  let disposed = false, tab = tabFromHash() || 'friends', data = null, online = [], query = '';

  async function load() {
    const [f, ch, pl, inv] = await Promise.all([get('/api/friends'), get('/api/challenges'), get('/api/players/online'), get('/api/invites')]);
    data = { f, ch, inv }; online = pl.players;
  }
  async function draw() {
    if (disposed) return;
    if (!net.user) {
      root.innerHTML = `<div class="page-head"><div><div class="eyebrow">${t('Friends')}</div><h1>${t('Play with people you know')}</h1></div></div>${emptyState({ emoji: '👋', title: t('Sign in to see your friends'), body: t('Add friends, see who is online and challenge them to a game.'), actionHtml: `<button class="btn primary" id="si" type="button">${t('Sign in')}</button>` })}`;
      root.querySelector('#si').onclick = () => ensureSignedIn(); return;
    }
    try { await load(); } catch (e) { if (!data) { root.innerHTML = emptyState({ title: t('Something went wrong'), body: esc(t(e.message)) }); return; } }
    if (disposed) return;
    render();
  }

  const requestCount = () => data.f.incoming.length + data.inv.incoming.length + data.ch.challenges.length;
  function render() {
    const focus = document.activeElement?.id;
    const { f } = data;
    root.innerHTML = `
      <div class="page-head social-head"><div><div class="eyebrow">${t('Friends')}</div><h1>${t('Friends and players')}</h1><p>${t('See who is online, invite players to a game and grow your circle.')}</p></div>
        <form class="row" id="add-form"><input type="text" id="add-name" placeholder="${t('Add a friend by username')}" maxlength="20" aria-label="${t('Username')}" autocomplete="off"><button class="btn primary" type="submit">${icon('users', 18)} ${t('Add')}</button></form></div>
      <div class="social-tabs" role="tablist" aria-label="${t('Friends')}">
        ${tabBtn('friends', icon('users', 18), t('My friends'), f.friends.length)}
        ${tabBtn('online', '<i class="dot on"></i>', t('Online players'), online.length)}
        ${tabBtn('requests', icon('send', 18), t('Requests'), requestCount(), true)}
      </div>
      <section class="social-panel" role="tabpanel" id="panel">${tab === 'friends' ? friendsPanel() : tab === 'online' ? onlinePanel() : requestsPanel()}</section>`;
    bind();
    if (focus === 'p-search') { const s = root.querySelector('#p-search'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
  }
  const tabBtn = (id, ic, label, n, hot) => `<button type="button" role="tab" data-tab="${id}" aria-selected="${tab === id}" class="${tab === id ? 'on' : ''}">${ic}<span>${label}</span>${n ? `<b class="${hot ? 'hot' : ''}">${n}</b>` : ''}</button>`;

  // ---- cards
  const statusLine = (u) => (u.online ? `<span class="st-on"><i class="dot on"></i>${t('Online')}${u.activity ? ` · ${t(ACTIVITY[u.activity] || 'Browsing')}` : ''}</span>` : `<span class="muted"><i class="dot"></i>${t('Offline')}</span>`);
  const person = (u, extra = '') => `<a class="pc-who" href="#/profile/${encodeURIComponent(u.username)}"><span class="pc-av">${avatarHtml(u, 52)}${u.online ? '<i class="pc-dot" aria-hidden="true"></i>' : ''}</span>
      <span class="pc-text"><b>${esc(u.username)} ${flag(u.country)}</b><small>${u.rating ? `<span class="pc-rating">★ ${u.rating}</span>` : ''}${statusLine(u)}</small>${extra}</span></a>`;
  const card = (u, actions, cls = '') => `<article class="player-card ${cls}">${person(u)}<div class="pc-actions">${actions}</div></article>`;

  function friendsPanel() {
    const { f } = data;
    const list = [...f.friends].sort((a, b) => (b.online - a.online) || a.username.localeCompare(b.username));
    if (!list.length) return emptyState({ emoji: '♞', title: t('No friends yet'), body: t('No friends yet. Add someone by username, or open a player profile and press "Add friend".'), actionHtml: `<button class="btn primary" data-goto="online" type="button">${t('See who is online')}</button>` });
    return `<div class="player-grid">${list.map((u) => card(u, `${u.online ? inviteBtn(u) : `<button class="btn sm" data-ch="${esc(u.username)}" type="button" title="${t('Leaves a challenge they can accept later')}">${icon('swords', 16)} ${t('Challenge')}</button>`}
      <button class="btn ghost sm icon-only" data-rm="${esc(u.username)}" type="button" aria-label="${t('Remove friend')}: ${esc(u.username)}" title="${t('Remove friend')}">${icon('x', 16)}</button>`, u.online ? 'is-online' : '')).join('')}</div>`;
  }
  function inviteBtn(u) {
    const sent = social.outgoing.find((i) => i.to.username === u.username) || data.inv.outgoing.find((i) => i.to.username === u.username);
    const got = data.inv.incoming.find((i) => i.from.username === u.username);
    if (got) return `<button class="btn primary sm" data-goto="requests" type="button">${icon('swords', 16)} ${t('Answer invitation')}</button>`;
    if (sent) return `<button class="btn sm" data-wait="${esc(sent.id)}" data-name="${esc(u.username)}" type="button"><span class="spinner sm"></span> ${t('Invitation sent')}</button>`;
    return `<button class="btn primary sm" data-inv="${esc(u.username)}" type="button">${icon('swords', 16)} ${t('Challenge to game')}</button>`;
  }
  function friendBtn(u) {
    if (u.friend === 'friends') return `<span class="chip good">${icon('check', 14)} ${t('Friend')}</span>`;
    if (u.friend === 'sent') return `<button class="btn ghost sm" data-cancel="${esc(u.username)}" type="button" title="${t('Cancel request')}">${icon('clock', 15)} ${t('Request sent')}</button>`;
    if (u.friend === 'received') return `<button class="btn sm" data-ok="${esc(u.username)}" type="button">${icon('check', 15)} ${t('Accept friend')}</button>`;
    return `<button class="btn sm" data-add="${esc(u.username)}" type="button">${icon('users', 15)} ${t('Add friend')}</button>`;
  }
  function onlinePanel() {
    const q = query.trim().toLowerCase();
    const list = online.filter((u) => !q || u.username.toLowerCase().includes(q));
    const search = `<div class="row social-tools"><input type="search" id="p-search" placeholder="${t('Search online players')}" value="${esc(query)}" aria-label="${t('Search online players')}" autocomplete="off"><span class="muted small"><i class="dot on"></i>${t('{n} online now', { n: online.length })}</span></div>`;
    if (!online.length) return search + emptyState({ emoji: '🌙', title: t('No one else is online right now'), body: t('Players appear here the moment they open Mateo. Invite a friend, or try again in a little while.') });
    if (!list.length) return search + `<p class="muted" style="padding:20px 0">${t('No online player matches "{q}".', { q: esc(query) })}</p>`;
    return search + `<div class="player-grid">${list.map((u) => card(u, `${inviteBtn(u)}${friendBtn(u)}`, 'is-online')).join('')}</div>`;
  }
  function requestsPanel() {
    const { f, ch, inv } = data;
    const sec = (title, body) => `<section class="card req-sec"><h3>${title}</h3>${body}</section>`;
    const parts = [];
    if (inv.incoming.length) parts.push(sec(t('Game invitations'), `<div class="player-grid">${inv.incoming.map((i) => card({ ...i.from, online: true }, `<span class="chip">⏱ ${tcText(i.base, i.inc)}</span><button class="btn primary sm" data-iacc="${esc(i.id)}" type="button">${t('Accept')}</button><button class="btn sm" data-idec="${esc(i.id)}" type="button">${t('Decline')}</button>`, 'is-online')).join('')}</div>`));
    if (ch.challenges.length) parts.push(sec(t('Challenges'), ch.challenges.map((c) => `<div class="friend-row"><div><b>${esc(c.from)}</b> ${t('challenges you to a {tc} game', { tc: tcText(c.base, c.inc) })}</div><div class="btn-row"><button class="btn primary sm" data-acc="${c.gameId}" type="button">${t('Accept')}</button><button class="btn sm" data-dec="${c.gameId}" type="button">${t('Decline')}</button></div></div>`).join('')));
    if (f.incoming.length) parts.push(sec(t('Friend requests'), `<div class="player-grid">${f.incoming.map((u) => card(u, `<button class="btn primary sm" data-ok="${esc(u.username)}" type="button">${t('Accept')}</button><button class="btn sm" data-no="${esc(u.username)}" type="button">${t('Decline')}</button>`)).join('')}</div>`));
    if (inv.outgoing.length) parts.push(sec(t('Sent invitations'), `<div class="player-grid">${inv.outgoing.map((i) => card({ ...i.to, online: true }, `<span class="chip">⏱ ${tcText(i.base, i.inc)}</span><button class="btn sm" data-wait="${esc(i.id)}" data-name="${esc(i.to.username)}" type="button"><span class="spinner sm"></span> ${t('Waiting')}</button><button class="btn ghost sm" data-icancel="${esc(i.id)}" type="button">${t('Cancel')}</button>`)).join('')}</div>`));
    if (f.outgoing.length) parts.push(sec(t('Sent requests'), `<div class="player-grid">${f.outgoing.map((u) => card(u, `<span class="chip">${t('Pending')}</span><button class="btn ghost sm" data-cancel="${esc(u.username)}" type="button">${t('Cancel')}</button>`)).join('')}</div>`));
    return parts.length ? `<div class="stack">${parts.join('')}</div>` : emptyState({ emoji: '📭', title: t('No requests'), body: t('Friend requests and game invitations will appear here.') });
  }

  // ---- actions
  function bind() {
    const $$ = (s, fn) => root.querySelectorAll(s).forEach(fn);
    $$('[data-tab]', (b) => { b.onclick = () => setTab(b.dataset.tab); });
    root.querySelector('[role=tablist]').onkeydown = (e) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const i = (TABS.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length; setTab(TABS[i]); root.querySelector(`[data-tab="${TABS[i]}"]`).focus();
    };
    $$('[data-goto]', (b) => { b.onclick = () => setTab(b.dataset.goto); });
    const s = root.querySelector('#p-search'); if (s) s.oninput = () => { query = s.value; render(); };
    root.querySelector('#add-form').onsubmit = async (e) => { e.preventDefault(); const n = root.querySelector('#add-name').value.trim(); if (!n) return; try { const r = await post('/api/friends/request', { username: n }); toast(r.status === 'accepted' ? t('You are now friends!') : t('Friend request sent'), 'good'); draw(); } catch (ex) { toast(t(ex.message), 'bad'); } };
    const act = (sel, attr, fn, msg) => $$(sel, (b) => { b.onclick = async () => { b.disabled = true; try { await fn(b.dataset[attr]); if (msg) toast(msg, 'good'); } catch (ex) { toast(t(ex.message), 'bad'); } await draw(); beat(); }; });
    act('[data-add]', 'add', (u) => post('/api/friends/request', { username: u }), t('Friend request sent'));
    act('[data-ok]', 'ok', (u) => post('/api/friends/accept', { username: u }), t('You are now friends!'));
    act('[data-no]', 'no', (u) => post('/api/friends/decline', { username: u }));
    act('[data-cancel]', 'cancel', (u) => post('/api/friends/cancel', { username: u }));
    act('[data-idec]', 'idec', (id) => post(`/api/invites/${id}/decline`, {}));
    act('[data-icancel]', 'icancel', (id) => post(`/api/invites/${id}/cancel`, {}));
    act('[data-dec]', 'dec', (id) => post('/api/challenges/' + id + '/decline', {}));
    $$('[data-rm]', (b) => { b.onclick = async () => { if (!confirm(t('Remove {name} from your friends?', { name: b.dataset.rm }))) return; try { await del('/api/friends/' + encodeURIComponent(b.dataset.rm)); } catch (ex) { toast(t(ex.message), 'bad'); } draw(); }; });
    $$('[data-acc]', (b) => { b.onclick = async () => { try { const r = await post('/api/challenges/' + b.dataset.acc + '/accept', {}); navigate('/game/' + r.id); } catch (ex) { toast(t(ex.message), 'bad'); draw(); } }; });
    $$('[data-iacc]', (b) => { b.onclick = async () => { b.disabled = true; try { const r = await post(`/api/invites/${b.dataset.iacc}/accept`, {}); navigate('/game/' + r.gameId); } catch (ex) { toast(t(ex.message), 'bad'); draw(); } }; });
    $$('[data-ch]', (b) => { b.onclick = () => challenge(b.dataset.ch); });
    $$('[data-inv]', (b) => { b.onclick = () => inviteDialog([...online, ...data.f.friends].find((u) => u.username === b.dataset.inv)); });
    $$('[data-wait]', (b) => { b.onclick = () => waitDialog(b.dataset.wait, [...online, ...data.f.friends].find((u) => u.username === b.dataset.name) || { username: b.dataset.name }); });
  }
  function setTab(id) {
    tab = id;
    replaceUrl('/friends' + (id === 'friends' ? '' : '?tab=' + id));
    render();
  }

  // ---- live invitation: choose a time control, send, then wait for the answer
  const GROUPS = [['Bullet', [[60, 0], [60, 1], [120, 1]]], ['Blitz', [[180, 0], [180, 2], [300, 0], [300, 3]]], ['Rapid', [[600, 0], [600, 5], [900, 10]]], ['Classical', [[1800, 0]]]];
  function inviteDialog(u) {
    if (!u) return;
    let sel = [300, 0], color = 'random';
    const m = modal(`<div class="invite-dialog"><div class="id-head">${avatarHtml(u, 56)}<div><div class="eyebrow">${t('Challenge to game')}</div><h2>${esc(u.username)}</h2><small class="muted">${u.rating ? `★ ${u.rating} · ` : ''}${t('Online')}</small></div></div>
      ${GROUPS.map(([g, list]) => `<div class="field-label">${t(g)}</div><div class="tc-grid">${list.map((x) => `<button type="button" class="tc-btn" data-b="${x[0]}" data-i="${x[1]}" aria-pressed="${x[0] === sel[0] && x[1] === sel[1]}"><b>${tcText(x[0], x[1])}</b><small>${t(g)}</small></button>`).join('')}</div>`).join('')}
      <div class="field-label">${t('Your colour')}</div><div class="segmented" id="icol">${[['w', t('White')], ['random', t('Random')], ['b', t('Black')]].map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${color === v}">${l}</button>`).join('')}</div>
      <p class="muted small id-note">${icon('info', 15)} ${t('A casual game: ratings and XP do not change. The game starts only when {name} accepts.', { name: esc(u.username) })}</p>
      <div class="actions"><button class="btn primary" id="go" type="button">${icon('send', 17)} ${t('Send invitation')}</button><button class="btn ghost" data-x type="button">${t('Cancel')}</button></div></div>`);
    m.el.querySelectorAll('.tc-btn').forEach((b) => { b.onclick = () => { sel = [+b.dataset.b, +b.dataset.i]; m.el.querySelectorAll('.tc-btn').forEach((o) => o.setAttribute('aria-pressed', o === b)); }; });
    m.el.querySelectorAll('#icol button').forEach((b) => { b.onclick = () => { color = b.dataset.v; m.el.querySelectorAll('#icol button').forEach((o) => o.setAttribute('aria-pressed', o === b)); }; });
    m.el.querySelector('[data-x]').onclick = () => m.close();
    const go = m.el.querySelector('#go');
    go.onclick = async () => {
      go.disabled = true;
      try { const inv = await post('/api/invites', { username: u.username, base: sel[0], inc: sel[1], color }); m.close(); data.inv.outgoing.push(inv); render(); waitDialog(inv.id, u, inv); }
      catch (ex) { go.disabled = false; toast(t(ex.message), 'bad'); if (ex.status === 409) { m.close(); draw(); } }
    };
  }
  function waitDialog(id, u, first) {
    let stop = null, timer = null, deadline = Date.now() + (first?.msLeft ?? 120000);
    const m = modal(`<div class="invite-dialog wait">${avatarHtml(u, 64)}<h2>${t('Waiting for {name}', { name: esc(u.username) })}</h2><p class="muted" id="w-msg">${t('The invitation was sent. The game starts as soon as it is accepted.')}</p>
      <div class="wait-ring"><span class="spinner"></span><b id="w-left"></b></div>
      <div class="actions"><button class="btn" id="w-cancel" type="button">${t('Cancel invitation')}</button><button class="btn ghost" data-x type="button">${t('Hide')}</button></div></div>`, { onClose: () => { stop?.(); clearInterval(timer); } });
    const left = m.el.querySelector('#w-left'), msg = m.el.querySelector('#w-msg'), cancel = m.el.querySelector('#w-cancel');
    const tick = () => { const s = Math.max(0, Math.ceil((deadline - Date.now()) / 1000)); left.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    tick(); timer = setInterval(tick, 500);
    const finish = (text) => { clearInterval(timer); msg.textContent = text; m.el.querySelector('.wait-ring').classList.add('done'); cancel.hidden = true; m.el.querySelector('[data-x]').textContent = t('Close'); draw(); };
    stop = followInvite(id, (v) => {
      if (v.msLeft != null && v.status === 'pending') deadline = Date.now() + v.msLeft;
      if (v.status === 'accepted' && v.gameId) { m.close(); toast(t('{name} accepted — the game begins!', { name: u.username }), 'good'); navigate('/game/' + v.gameId); }
      else if (v.status === 'declined') finish(t('{name} declined the invitation.', { name: u.username }));
      else if (v.status === 'expired') finish(t('No answer — the invitation expired.'));
      else if (v.status === 'cancelled') finish(t('The invitation was cancelled.'));
    });
    m.el.querySelector('[data-x]').onclick = () => m.close();
    cancel.onclick = async () => { cancel.disabled = true; try { await post(`/api/invites/${id}/cancel`, {}); finish(t('The invitation was cancelled.')); } catch (ex) { cancel.disabled = false; toast(t(ex.message), 'bad'); } };
  }

  // ---- the older "leave a challenge" for friends who are offline (creates a waiting room they can join later)
  function challenge(name) {
    const tcs = [[180, 0], [180, 2], [300, 0], [300, 3], [600, 0], [900, 10]]; let sel = tcs[2];
    const m = modal(`<h2>${t('Challenge {name}', { name: esc(name) })}</h2><div class="tc-grid" id="ctc">${tcs.map((x) => `<button type="button" class="tc-btn" data-b="${x[0]}" data-i="${x[1]}" aria-pressed="${x === sel}"><b>${x[0] / 60}+${x[1]}</b></button>`).join('')}</div><div class="actions"><button class="btn primary" id="go" type="button">${t('Send challenge')}</button><button class="btn ghost" data-x type="button">${t('Cancel')}</button></div>`);
    m.el.querySelectorAll('.tc-btn').forEach((b) => { b.onclick = () => { sel = tcs.find((x) => x[0] === +b.dataset.b && x[1] === +b.dataset.i); m.el.querySelectorAll('.tc-btn').forEach((o) => o.setAttribute('aria-pressed', o === b)); }; });
    m.el.querySelector('[data-x]').onclick = () => m.close();
    m.el.querySelector('#go').onclick = async () => { try { const r = await post('/api/challenges', { username: name, base: sel[0], inc: sel[1] }); m.close(); toast(t('Challenge sent — waiting for {name}', { name }), 'good'); navigate('/game/' + r.id); } catch (ex) { toast(t(ex.message), 'bad'); } };
  }

  root.innerHTML = loader(); await draw();
  const off1 = onAuth(() => draw()), off2 = onNotify(() => draw());
  const off3 = onSocial((s, news) => { if (news.length) draw(); });
  const poll = setInterval(() => { if (!document.hidden && net.user && !document.querySelector('.modal-back')) draw(); }, 15000);
  return () => { disposed = true; off1(); off2(); off3(); clearInterval(poll); };
}
