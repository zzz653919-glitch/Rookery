// One stream: the video (the organisers' or streamer's own YouTube/Twitch player, embedded), who is streaming, how many
// people watch it on Mateo right now, the chat, and the live board of the games that go with it (js/ui/broadcast-board.js).
// The video and the board are independent: the player streams by itself, the board follows the game through the server.
// Only controls that work are shown: play, pause, volume and quality are the embedded player's own; this page adds theatre
// mode, full screen, reloading the player and sharing.
import { t, tn } from '../i18n/core.js';
import { esc, icon, toast, loader } from '../ui/dom.js';
import { get, post, net } from '../net.js';
import { avatarHtml as userAvatar } from '../ui/user.js';
import { avatarHtml as nameAvatar, statusChip, fmtTime, cdText, startCountdowns, imgTag, hrefOf } from '../ui/world.js';
import { pageMeta } from '../page-meta.js';
import { mountBroadcastBoard } from '../ui/broadcast-board.js';

const POLL_MS = 5000, BEAT_EVERY = 4;           // the page asks every 5 s and reports "still watching" every 20 s
const THEATRE_KEY = 'mateo:stream-theatre';
export const CATEGORY = { tournament: 'Tournament', commentary: 'Commentary', lesson: 'Lesson', games: 'Mateo games' };

export function viewerId() {
  try {
    let v = localStorage.getItem('mateo:viewer');
    if (!/^[a-z0-9]{16,40}$/.test(v || '')) { v = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24); localStorage.setItem('mateo:viewer', v); }
    return v;
  } catch { return ''; }
}
export function duration(fromIso, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - Date.parse(fromIso)) / 1000)); if (!Number.isFinite(s)) return '';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}
export const viewersText = (n) => tn(n, '{n} watching on Mateo|{n} watching on Mateo');
export function streamAvatar(s, size = 40) { return s.streamer ? userAvatar(s.streamer, size) : nameAvatar(s.channel || s.title, null, size); }

export async function mount(root, { params, navigate }) {
  const id = /^\d{1,9}$/.test(params.id || '') ? params.id : null;
  if (!id) { navigate('/world/broadcasts'); return; }
  root.innerHTML = loader();
  const seen = new Set();
  let disposed = false, timer = null, n = 0, chatMax = 0, s = null, fails = 0, stopBoard = null, stopCd = () => {}, durTimer = null;
  const viewer = viewerId();
  const q = () => `host=${encodeURIComponent(location.hostname)}&viewer=${viewer}`;

  let first;
  try { first = await get(`/api/streams/${id}?${q()}&hb=1&c=0`); }
  catch (e) { root.innerHTML = `<div class="empty"><div class="big">📺</div><h3>${t(e.status === 404 ? 'This stream does not exist.' : 'This data is not available right now')}</h3><p><a class="btn" href="${hrefOf('broadcasts')}">${t('All streams')}</a></p></div>`; return; }
  if (disposed) return;
  s = first.stream; chatMax = first.chatMax; layout(); chat(first.chat || [], true); live(first);
  schedule();

  async function poll() {
    if (disposed) return;
    if (document.hidden) return schedule();
    n++;
    try {
      const r = await get(`/api/streams/${id}?${q()}&c=${chatMax}${n % BEAT_EVERY === 0 ? '&hb=1' : ''}`);
      if (disposed) return;
      fails = 0; root.querySelector('.st-conn').hidden = true;
      const statusChanged = r.stream.status !== s.status;
      s = r.stream; if (r.chat?.length) chat(r.chat); chatMax = Math.max(chatMax, r.chatMax);
      if (statusChanged) { layout(); chat([], true); }
      live(r);
    } catch { fails++; if (fails > 1) root.querySelector('.st-conn').hidden = false; }
    schedule();
  }
  function schedule() { clearTimeout(timer); if (!disposed) timer = setTimeout(poll, fails ? Math.min(20000, POLL_MS * 2 ** fails) : POLL_MS); }
  const onVis = () => { if (!document.hidden) { n = BEAT_EVERY - 1; poll(); } };
  document.addEventListener('visibilitychange', onVis);
  // tell the server this viewer left (closing the tab or leaving the page), so the count drops at once instead of after 45 s
  const leave = () => { try { fetch(`/api/streams/${id}/leave`, { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ viewer }) }); } catch { /* best effort */ } };
  addEventListener('pagehide', leave);

  // ---------------------------------------------------------------- layout (rebuilt only when the stream starts or ends)
  function layout() {
    stopBoard?.(); stopCd(); clearInterval(durTimer);
    pageMeta({ title: s.title, description: s.description || `${s.channel || ''} ${t('Live broadcasts')}` });
    const theatre = (() => { try { return localStorage.getItem(THEATRE_KEY) === '1'; } catch { return false; } })();
    const hasBoard = !!(s.event || s.streamer);
    const watch = s.embed?.watch;
    root.innerHTML = `
      <div class="st ${theatre ? 'theatre' : ''}" data-tab="${hasBoard ? 'board' : 'chat'}">
        <a class="st-back small" href="${hrefOf('broadcasts')}">${icon('back', 14)} ${t('All streams')}</a>
        <div class="st-conn" hidden>${icon('wifioff', 16)} ${t('Connection lost — reconnecting…')}</div>
        <div class="st-grid">
          <section class="st-main">
            <div class="st-player" id="st-player">${player()}</div>
            <div class="st-head">
              <div class="st-titles">
                <h1>${esc(s.title)}</h1>
                <div class="st-meta"><span class="st-status"></span><span class="st-viewers"></span><span class="st-dur"></span>${s.category ? `<span class="chip">${t(CATEGORY[s.category])}</span>` : ''}${s.language ? `<span class="chip">${esc(s.language)}</span>` : ''}${s.official ? `<span class="chip good">${t('Official')}</span>` : ''}</div>
              </div>
              <div class="st-actions btn-row">
                <button class="btn sm" type="button" data-share>${icon('share', 15)} ${t('Share')}</button>
                ${s.embed?.url ? `<button class="btn sm st-theatre-btn" type="button" data-theatre aria-pressed="${theatre}">${icon('theatre', 15)} ${t('Theatre mode')}</button>
                <button class="btn sm" type="button" data-full>${icon('fullscreen', 15)} ${t('Full screen')}</button>
                <button class="btn sm" type="button" data-reload>${icon('refresh', 15)} ${t('Reload player')}</button>` : ''}
                ${watch ? `<a class="btn sm" href="${esc(watch)}" target="_blank" rel="noopener noreferrer">${t('Open on {site}', { site: site(s.provider) })} ${icon('arrow', 14)}</a>` : ''}
              </div>
            </div>
            <div class="st-streamer card">
              <span class="st-who">${streamAvatar(s, 48)}<span><b>${s.streamer ? `<a href="#/profile/${encodeURIComponent(s.streamer.username)}">${esc(s.streamer.username)}</a>` : esc(s.channel || t('Organisers'))}</b>
                <small class="muted">${s.streamer ? [s.streamer.rating ? `${t('Rating')} ${s.streamer.rating}` : '', s.channel ? `${site(s.provider)}: ${esc(s.channel)}` : ''].filter(Boolean).join(' · ') : s.official ? t('Official stream of the organisers') : esc(site(s.provider))}</small></span></span>
              <span class="st-follow"></span>
            </div>
            <div class="st-tabs" role="tablist">
              ${hasBoard ? `<button type="button" role="tab" data-tabbtn="board">${icon('swords', 15)} ${t('Board')}</button>` : ''}
              <button type="button" role="tab" data-tabbtn="chat">${icon('send', 15)} ${t('Chat')}</button>
              <button type="button" role="tab" data-tabbtn="info">${icon('info', 15)} ${t('About')}</button>
            </div>
            ${hasBoard ? `<section class="st-pane st-board" data-pane="board"><div class="row spread"><h2>${t('Live board')}</h2><small class="muted st-boardsrc">${s.event ? `<a href="#/world/event/${s.event.id}">${esc(s.event.name)}</a>` : ''}</small></div><div id="st-bb"></div></section>` : ''}
          </section>
          <aside class="st-side">
            <section class="st-pane st-chat card" data-pane="chat">
              <div class="st-chat-h"><b>${t('Stream chat')}</b><small class="muted">${s.status === 'completed' ? t('Closed') : ''}</small></div>
              <div class="st-chat-list" aria-live="polite"></div>
              <div class="st-chat-form">${chatForm()}</div>
            </section>
            <section class="st-pane st-info card" data-pane="info">
              <h3>${t('About this stream')}</h3>
              ${s.description ? `<p>${esc(s.description)}</p>` : ''}
              ${s.commentary ? `<div class="st-commentary">${esc(s.commentary).replace(/\n/g, '<br>')}</div>` : ''}
              <dl class="st-facts">
                ${s.startsAt ? `<dt>${t(s.status === 'upcoming' ? 'Starts' : 'Started')}</dt><dd>${esc(fmtTime(s.startsAt))}</dd>` : ''}
                ${s.endsAt ? `<dt>${t('Ends')}</dt><dd>${esc(fmtTime(s.endsAt))}</dd>` : ''}
                ${s.event ? `<dt>${t('Tournament')}</dt><dd><a href="#/world/event/${s.event.id}">${esc(s.event.name)}</a></dd>` : ''}
                ${s.peakViewers ? `<dt>${t('Most viewers on Mateo')}</dt><dd>${s.peakViewers}</dd>` : ''}
              </dl>
              ${s.officialUrl ? `<a class="btn sm" href="${esc(s.officialUrl)}" target="_blank" rel="noopener noreferrer">${t('Official page')} ${icon('arrow', 14)}</a>` : ''}
              <p class="muted small">${t('The video is played by {site}. The number of viewers counts the people who have this page open on Mateo.', { site: site(s.provider) })}</p>
            </section>
          </aside>
        </div>
      </div>`;
    bind();
    if (hasBoard) stopBoard = mountBroadcastBoard(root.querySelector('#st-bb'), { streamId: id, streamer: s.streamer?.username || null });
    stopCd = startCountdowns(root);
    durTimer = setInterval(() => { const el = root.querySelector('.st-dur'); if (el && s.status === 'live' && s.startsAt) el.textContent = duration(s.startsAt); }, 1000);
    follow();
  }

  function site(p) { return p === 'twitch' ? 'Twitch' : p === 'lichess' ? 'Lichess' : p === 'link' ? t('the organisers’ site') : 'YouTube'; }
  function player() {
    if (s.status === 'upcoming') return `<div class="st-poster" data-img>${imgTag(s.thumbnail, '')}<div class="st-poster-txt">${statusChip('upcoming')}<h2>${esc(s.title)}</h2>${s.startsAt ? `<p>${t('Starts in')} <b data-cd="${esc(s.startsAt)}">${esc(cdText(s.startsAt))}</b></p>` : ''}${s.embed?.url ? `<button class="btn" type="button" data-openplayer>${icon('play', 16)} ${t('Open the player now')}</button>` : ''}</div></div>`;
    if (!s.embed?.url) return `<div class="st-poster" data-img>${imgTag(s.thumbnail, '')}<div class="st-poster-txt">${statusChip(s.status)}<h2>${esc(s.title)}</h2><p>${t('This stream cannot be embedded. Watch it on the organisers’ page.')}</p>${s.embed?.watch ? `<a class="btn primary" href="${esc(s.embed.watch)}" target="_blank" rel="noopener noreferrer">${icon('play', 16)} ${t('Watch on {site}', { site: site(s.provider) })}</a>` : ''}</div></div>`;
    return frame();
  }
  function frame() { return `<iframe src="${esc(s.embed.url)}" title="${esc(s.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
    <div class="st-load">${icon('refresh', 22)}<span>${t('Loading the video…')}</span></div>
    <div class="st-overlay"><span class="st-live-badge" hidden><i></i>${t('LIVE')}</span><span class="st-ov-viewers" hidden>${icon('eye', 14)} <b></b></span></div>`; }
  function watchFrame() {
    const box = root.querySelector('#st-player'); const f = box.querySelector('iframe'); if (!f) return;
    const load = box.querySelector('.st-load'); load.hidden = false; load.classList.remove('slow');
    const slow = setTimeout(() => { if (!load.hidden) { load.classList.add('slow'); load.querySelector('span').textContent = t('The video is slow to load. Check your connection or reload the player.'); } }, 15000);
    f.addEventListener('load', () => { clearTimeout(slow); load.hidden = true; }, { once: true });
  }

  function bind() {
    watchFrame();
    root.querySelector('[data-openplayer]')?.addEventListener('click', () => { root.querySelector('#st-player').innerHTML = frame(); watchFrame(); live({ stream: s }); });
    root.querySelector('[data-share]').onclick = async () => {
      const url = location.href;
      try { if (navigator.share) { await navigator.share({ title: s.title, url }); return; } await navigator.clipboard.writeText(url); toast(t('Link copied'), 'good'); }
      catch (e) { if (e?.name !== 'AbortError') toast(t('Copying is not allowed in this browser.'), 'bad'); }
    };
    root.querySelector('[data-theatre]')?.addEventListener('click', (e) => {
      const st = root.querySelector('.st'); const on = !st.classList.contains('theatre'); st.classList.toggle('theatre', on); e.currentTarget.setAttribute('aria-pressed', on);
      try { localStorage.setItem(THEATRE_KEY, on ? '1' : '0'); } catch { /* ignore */ }
    });
    const fullBtn = root.querySelector('[data-full]');
    if (fullBtn) { if (!document.fullscreenEnabled) fullBtn.remove(); else fullBtn.onclick = () => { const el = root.querySelector('#st-player'); if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen?.().catch(() => toast(t('Full screen is not available here.'), 'bad')); }; }
    root.querySelector('[data-reload]')?.addEventListener('click', () => { const f = root.querySelector('#st-player iframe'); if (!f) return; const src = f.src; f.src = 'about:blank'; setTimeout(() => { f.src = src; watchFrame(); }, 50); });
    root.querySelectorAll('[data-tabbtn]').forEach((b) => { b.onclick = () => { root.querySelector('.st').dataset.tab = b.dataset.tabbtn; tabs(); }; });
    tabs();
    const form = root.querySelector('.st-chat-form form');
    form?.addEventListener('submit', send);
    root.querySelector('[data-signin]')?.addEventListener('click', async () => { const { openAuth } = await import('../auth-ui.js'); await openAuth('login'); if (net.user && !disposed) { root.querySelector('.st-chat-form').innerHTML = chatForm(); root.querySelector('.st-chat-form form')?.addEventListener('submit', send); follow(); } });
  }
  function tabs() { const cur = root.querySelector('.st').dataset.tab; root.querySelectorAll('[data-tabbtn]').forEach((b) => { const on = b.dataset.tabbtn === cur; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }); }

  // ---------------------------------------------------------------- live numbers
  function live() {
    const el = (sel) => root.querySelector(sel);
    el('.st-status').innerHTML = statusChip(s.status);
    el('.st-viewers').innerHTML = s.status === 'live' ? `${icon('eye', 14)} ${esc(viewersText(s.viewers))}` : '';
    el('.st-dur').textContent = s.status === 'live' && s.startsAt ? duration(s.startsAt) : '';
    const badge = el('.st-live-badge'), ov = el('.st-ov-viewers');
    if (badge) badge.hidden = s.status !== 'live';
    if (ov) { ov.hidden = s.status !== 'live'; ov.querySelector('b').textContent = s.viewers; }
  }

  // ---------------------------------------------------------------- chat
  function chatForm() {
    if (s.status === 'completed') return `<p class="muted small">${t('The stream has ended; its chat is closed.')}</p>`;
    if (!net.available) return '';
    if (!net.user) return `<button class="btn block" type="button" data-signin>${t('Sign in to chat')}</button>`;
    return `<form class="st-send"><input type="text" maxlength="300" autocomplete="off" placeholder="${esc(t('Write a message'))}" aria-label="${esc(t('Write a message'))}" required><button class="btn primary" type="submit" aria-label="${esc(t('Send'))}">${icon('send', 16)}</button></form>`;
  }
  function chat(msgs, reset = false) {
    const list = root.querySelector('.st-chat-list'); if (!list) return;
    if (reset) { list.innerHTML = ''; seen.clear(); }
    const near = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    for (const m of msgs) {
      if (seen.has(m.id)) continue; seen.add(m.id); chatMax = Math.max(chatMax, m.id);
      const d = document.createElement('div'); d.className = 'st-msg' + (net.user && m.username === net.user.username ? ' me' : '');
      d.innerHTML = `<a href="#/profile/${encodeURIComponent(m.username)}">${esc(m.username)}</a> <span>${esc(m.text)}</span><time class="muted">${esc(new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</time>`;
      list.appendChild(d);
    }
    while (list.children.length > 200) list.firstElementChild.remove();
    if (!list.children.length) list.innerHTML = `<p class="muted small st-chat-empty">${t(s.status === 'completed' ? 'Nobody wrote in the chat.' : 'No messages yet. Say hello!')}</p>`;
    else list.querySelector('.st-chat-empty')?.remove();
    if (near || reset) list.scrollTop = list.scrollHeight;
  }
  async function send(e) {
    e.preventDefault();
    const input = e.target.querySelector('input'), text = input.value.trim(); if (!text) return;
    const btn = e.target.querySelector('button'); btn.disabled = true;
    try { const m = await post(`/api/streams/${id}/chat`, { text }); input.value = ''; chat([m]); root.querySelector('.st-chat-list').scrollTop = 1e9; }
    catch (x) { toast(t(x.message), 'bad'); }
    finally { btn.disabled = false; input.focus(); }
  }

  // ---------------------------------------------------------------- follow: a Mateo streamer can be added as a friend
  async function follow() {
    const el = root.querySelector('.st-follow'); if (!el || !s.streamer || !net.available) return;
    if (!net.user) { el.innerHTML = `<button class="btn sm primary" type="button">${icon('users', 15)} ${t('Add friend')}</button>`; el.firstChild.onclick = async () => { const { openAuth } = await import('../auth-ui.js'); await openAuth('login'); if (net.user) follow(); }; return; }
    if (net.user.id === s.streamer.id) { el.innerHTML = `<span class="chip">${t('Your stream')}</span>`; return; }
    let st = 'none'; try { st = (await get(`/api/friends/status/${encodeURIComponent(s.streamer.username)}`)).status; } catch { /* keep the button */ }
    if (disposed) return;
    if (st === 'friends') el.innerHTML = `<span class="chip good">${icon('check', 14)} ${t('Friends')}</span>`;
    else if (st === 'sent') el.innerHTML = `<span class="chip">${t('Request sent')}</span>`;
    else if (st === 'received') el.innerHTML = `<a class="btn sm" href="#/friends">${t('Answer their request')}</a>`;
    else {
      el.innerHTML = `<button class="btn sm primary" type="button">${icon('users', 15)} ${t('Add friend')}</button>`;
      el.firstChild.onclick = async () => { try { await post('/api/friends/request', { username: s.streamer.username }); toast(t('Friend request sent'), 'good'); follow(); } catch (x) { toast(t(x.message), 'bad'); } };
    }
  }

  return () => {
    disposed = true; clearTimeout(timer); clearInterval(durTimer); stopCd(); stopBoard?.(); document.removeEventListener('visibilitychange', onVis);
    removeEventListener('pagehide', leave); leave();
  };
}
