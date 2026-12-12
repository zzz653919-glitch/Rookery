// Live games (official broadcast rounds, polled every few seconds) and Live broadcasts: the list of streams; one stream opens js/views/stream.js.
import { esc, emptyState, loader, icon } from '../ui/dom.js';
import { get } from '../net.js';
import { t } from '../i18n/core.js';
import { avatarHtml, hydrateFide, subnav, bindSubnav, wget, fmtTime, fmtRange, statusChip, flagOf, nameOf, startCountdowns, errorBox, resultLabel, boardHtml, evalGraph, evalText, clockText, pairs, hrefOf, imgTag } from '../ui/world.js';

export async function mount(root, ctx) { return ctx.params.page === 'broadcasts' ? broadcasts(root, ctx) : live(root, ctx); }

// ---------------------------------------------------------------------------------------------------------- live games
async function live(root, { navigate }) {
  let disposed = false, timer = null, sel = null, expanded = new Set(), data = null, standings = {}, follow = true, viewPly = null, fails = 0;
  const POLL = 6000;
  const keyOf = (r, g) => `${r.round.id}:${g.id}`;
  const find = () => { for (const r of data?.rounds || []) for (const g of r.games) if (keyOf(r, g) === sel) return [r, g]; return [null, null]; };
  async function poll() {
    if (disposed || document.hidden) return schedule();
    try { data = await wget('live'); fails = 0; } catch (e) { fails++; if (!data) { root.innerHTML = `${subnav('live')}${errorBox(e)}`; root.querySelector('[data-retry]').onclick = () => { root.innerHTML = loader(); poll(); }; bindSubnav(root, navigate); return; } }
    if (disposed) return; paint(); schedule();
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(poll, POLL); };
  const mini = (r, g) => `<button class="wlive ${keyOf(r, g) === sel ? 'on' : ''}" data-k="${esc(keyOf(r, g))}" type="button">
      <div class="wl-p ${g.turn === 'b' && g.result === '*' ? 'turn' : ''}"><span>${avatarHtml(g.black, g.blackFide, 26)}${flagOf(g.blackFed)} ${esc(nameOf(g.black))} <small class="muted">${g.blackElo || ''}</small></span><b>${g.result === '*' ? clockText(g.clocks.b) : resultLabel(g.result).split('–')[1] || ''}</b></div>
      ${boardHtml(g.fen, { orientation: 'w', last: g.lastMove })}
      <div class="wl-p ${g.turn === 'w' && g.result === '*' ? 'turn' : ''}"><span>${avatarHtml(g.white, g.whiteFide, 26)}${flagOf(g.whiteFed)} ${esc(nameOf(g.white))} <small class="muted">${g.whiteElo || ''}</small></span><b>${g.result === '*' ? clockText(g.clocks.w) : resultLabel(g.result).split('–')[0] || ''}</b></div></button>`;
  function big(r, g) {
    const ply = follow || viewPly == null ? g.plies : Math.min(viewPly, g.plies);
    return `<section class="wbig card"><div class="row spread"><div><div class="eyebrow">${esc(r.event.name)} · ${esc(r.round.name)}</div><h2>${esc(nameOf(g.white))} – ${esc(nameOf(g.black))}</h2></div><div class="btn-row"><button class="btn sm" data-close type="button">${icon('x', 14)} ${t('Close')}</button></div></div>
      <div class="wreplay live"><div class="wleft"><div class="wplayer b"><span class="wname">${avatarHtml(g.black, g.blackFide, 44)}${flagOf(g.blackFed)} <b>${esc(nameOf(g.black))}</b> <small class="muted">${g.blackElo || ''}</small></span><span class="wclk">${g.result === '*' ? clockText(g.clocks.b) : ''}</span></div>
        <div id="w-bigboard"></div>
        <div class="wplayer w"><span class="wname">${avatarHtml(g.white, g.whiteFide, 44)}${flagOf(g.whiteFed)} <b>${esc(nameOf(g.white))}</b> <small class="muted">${g.whiteElo || ''}</small></span><span class="wclk">${g.result === '*' ? clockText(g.clocks.w) : ''}</span></div>
        <p class="muted small">${t('Clocks show the time left after each side’s last move.')}</p></div>
        <div class="wright"><div class="row spread"><span>${g.result === '*' ? statusChip('live') : `<b>${resultLabel(g.result)}</b>`}</span><label class="small"><input type="checkbox" id="w-follow" ${follow ? 'checked' : ''}> ${t('Follow live moves')}</label></div>
          ${g.eval ? `<div class="card"><div class="row spread"><b>${t('Engine evaluation')}</b><span class="wev-now">${evalText(g.eval)}</span></div>${evalGraph(g.evals, ply - 1)}</div>` : `<p class="muted small">${t('No engine evaluation is published for this game.')}</p>`}
          <div class="card wmoves">${pairs(g.sans).map(([no, a, b, i]) => `<div class="wmv"><span class="no">${no}.</span><button type="button" data-p="${i + 1}" class="${ply === i + 1 ? 'on' : ''}">${esc(a)}</button>${b ? `<button type="button" data-p="${i + 2}" class="${ply === i + 2 ? 'on' : ''}">${esc(b)}</button>` : '<span></span>'}</div>`).join('') || `<p class="muted">${t('No moves yet.')}</p>`}</div>
          <div class="btn-row">${g.url ? `<a class="btn" href="${esc(g.url)}" target="_blank" rel="noopener noreferrer">${t('Open on Lichess')} ${icon('arrow', 14)}</a>` : ''}<a class="btn" href="#/world/event/${r.event.id}">${t('Tournament page')}</a></div>
          <div id="w-stand"></div></div></div></section>`;
  }
  async function paint() {
    const rounds = data.rounds;
    const [sr, sg] = find();
    root.innerHTML = `${subnav('live')}<div class="page-head"><div><div class="eyebrow">${t('Chess World')}</div><h1>${t('Live games')}</h1><p>${t('Games of official tournaments that are being played right now. Moves come from the organisers’ broadcast feed and are refreshed every few seconds.')}</p></div>
      <div class="wcount"><b class="pulse"></b><small>${data.stale ? t('Showing the last known moves') : t('Updated {time}', { time: new Date(data.rounds[0]?.updatedAt || data.serverTime).toLocaleTimeString() })}</small></div></div>
      ${sg ? big(sr, sg) : ''}
      ${rounds.length ? rounds.map((r) => `<section class="wsec"><div class="row spread"><h2><a href="#/world/event/${r.event.id}">${esc(r.event.name)}</a> <small class="muted">${esc(r.round.name)}</small></h2>${r.error ? `<span class="muted small">${esc(t(r.error))}</span>` : `<span class="muted small">${t('{n} games', { n: r.games.length })}</span>`}</div>${r.games.length ? `<div class="wlivegrid">${r.games.slice(0, expanded.has(r.round.id) ? 200 : 12).map((g) => mini(r, g)).join('')}</div>${r.games.length > 12 && !expanded.has(r.round.id) ? `<div class="center"><button class="btn" data-all="${esc(r.round.id)}" type="button">${t('Show all {n} boards', { n: r.games.length })}</button></div>` : ''}` : (r.error ? '' : `<p class="muted">${t('The first moves have not been played yet.')}</p>`)}</section>`).join('')
        : emptyState({ emoji: '♟', title: t('No official games are being played right now'), body: t('Only real broadcasts from official sources are shown here — nothing is simulated. Check the calendar for the next tournament.'), actionHtml: `<a class="btn primary" href="${hrefOf('events')}">${t('Tournament calendar')}</a>` })}`;
    bindSubnav(root, navigate); hydrateFide(root);
    root.querySelectorAll('[data-all]').forEach((b) => { b.onclick = () => { expanded.add(b.dataset.all); paint(); }; });
    root.querySelectorAll('.wlive').forEach((b) => { b.onclick = () => { sel = b.dataset.k; viewPly = null; follow = true; paint(); root.querySelector('.wbig')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }; });
    if (sg) {
      const box = root.querySelector('#w-bigboard'); const ply = follow || viewPly == null ? sg.plies : Math.min(viewPly, sg.plies);
      // positions are rebuilt from the move list so the viewer can step back without another request
      const { Chess } = await import('../chess/rules.js'); const ch = new Chess(); let last = null; for (let i = 0; i < ply; i++) { const mv = ch.move(sg.sans[i]); if (!mv) break; last = { from: mv.from, to: mv.to }; }
      box.innerHTML = boardHtml(ch.fen(), { last });
      root.querySelector('[data-close]').onclick = () => { sel = null; paint(); };
      root.querySelector('#w-follow').onchange = (e) => { follow = e.target.checked; if (follow) viewPly = null; paint(); };
      root.querySelectorAll('.wbig .wmoves button').forEach((b) => { b.onclick = () => { viewPly = +b.dataset.p; follow = false; paint(); }; });
      if (!standings[sr.event.id]) wget('events/' + sr.event.id).then((d) => { standings[sr.event.id] = d.standings; const el = root.querySelector('#w-stand'); if (el) el.innerHTML = stand(d.standings); }).catch(() => {}); else root.querySelector('#w-stand').innerHTML = stand(standings[sr.event.id]);
    }
  }
  const stand = (rows) => rows.length ? `<div class="card flush"><div class="card-h"><b>${t('Live standings')}</b></div><table class="table"><tbody>${rows.slice(0, 10).map((p) => `<tr><td>${p.rank}</td><td>${flagOf(p.fed)} ${esc(nameOf(p.name))}</td><td class="num"><b>${p.points}</b></td></tr>`).join('')}</tbody></table></div>` : '';
  root.innerHTML = loader(); await poll();
  return () => { disposed = true; clearTimeout(timer); };
}

// ---------------------------------------------------------------------------------------------------------- streams
// The list of streams: live now (most watched on Mateo first), featured, popular (most viewers on Mateo at any time),
// upcoming and recently completed. Every number is real: an empty section is left out, never filled.
async function broadcasts(root, ctx) {
  if (ctx.params.id) return (await import('./stream.js')).mount(root, ctx);
  const { navigate } = ctx;
  const { CATEGORY, duration, viewersText, streamAvatar } = await import('./stream.js');
  const { miniBoard } = await import('../ui/mini.js');
  let stop = () => {}, disposed = false, sig = '', io = null;
  const playing = new Map(); // stream id -> iframe of a muted preview (at most MAX_PREVIEWS at once)
  const MAX_PREVIEWS = 2, POLL_MS = 10000;
  const autoOk = () => !matchMedia('(prefers-reduced-motion: reduce)').matches && !navigator.connection?.saveData;

  // ---- cards of streams that are not live (featured, popular, upcoming, completed): a poster and the facts
  const card = (b) => `<a class="stc" href="${hrefOf('broadcasts', b.id)}">
      <div class="stc-thumb" data-img>${imgTag(b.thumbnail, '')}<span class="stc-ph">${icon('play', 28)}</span>
        <span class="stc-tl">${b.status === 'live' ? `<span class="st-live-badge"><i></i>${t('LIVE')}</span>` : statusChip(b.status)}</span>
        ${b.status === 'live' && b.viewers ? `<span class="stc-bl">${icon('eye', 13)} ${b.viewers}</span>` : ''}
        ${b.status === 'live' && b.startsAt ? `<span class="stc-br" data-dur="${esc(b.startsAt)}">${duration(b.startsAt)}</span>` : b.status === 'upcoming' && b.startsAt ? `<span class="stc-br">${esc(fmtTime(b.startsAt))}</span>` : ''}</div>
      <div class="stc-body">${streamAvatar(b, 36)}<div><h3>${esc(b.title)}</h3>
        <p class="muted small">${esc(b.streamer?.username || b.channel || '')}${b.status === 'live' ? ` · ${esc(viewersText(b.viewers))}` : b.status === 'completed' && b.endsAt ? ` · ${esc(fmtTime(b.endsAt))}` : ''}</p>
        <div class="stc-chips">${b.category ? `<span class="chip">${t(CATEGORY[b.category])}</span>` : ''}${b.language ? `<span class="chip">${esc(b.language)}</span>` : ''}${b.official ? `<span class="chip good">${t('Official')}</span>` : ''}</div></div></div></a>`;
  const sec = (title, list) => (list.length ? `<section class="wsec"><h2>${title}</h2><div class="stc-grid">${list.map(card).join('')}</div></section>` : '');

  // ---- live cards: the video and the real board of the same stream, side by side
  const who = (p, side) => p ? `${p.title ? `<b class="bb-title">${esc(p.title)}</b> ` : ''}${esc(nameOf(p.name) || t(side === 'w' ? 'White' : 'Black'))}${p.rating ? ` <small class="muted">${p.rating}</small>` : ''}` : esc(t(side === 'w' ? 'White' : 'Black'));
  const gameState = (g) => g.live ? `<span class="wchip s-live"><i class="dot"></i>${t('Live')}</span> <small class="muted">${t(g.turn === 'b' ? 'Black to move' : 'White to move')}</small>`
    : g.result !== '*' ? `<span class="wchip s-done">${t('Finished')}</span> <b>${resultLabel(g.result)}</b>` : `<span class="wchip s-done">${t('Not started')}</span>`;
  const boardPart = (b) => {
    const g = b.preview;
    if (!g) return `<div class="lsc-noboard">${icon('swords', 22)}<small>${t(b.event || b.streamer ? 'No game on the board right now' : 'This stream has no board')}</small></div>`;
    return `<a class="lsc-boardlink" href="${hrefOf('broadcasts', b.id)}" aria-label="${esc(t('Open the stream'))}">
        <div class="lsc-pl">${who(g.black, 'b')}</div>${miniBoard(g.fen, 'w', 220, { last: g.last })}<div class="lsc-pl">${who(g.white, 'w')}</div></a>
      <div class="lsc-gs">${gameState(g)}${b.games > 1 ? ` <small class="muted">· ${t('{n} games', { n: b.games })}</small>` : ''}</div>`;
  };
  const liveCard = (b) => `<article class="lsc" data-id="${b.id}">
      <div class="lsc-media">
        <div class="lsc-video" data-video="${b.id}">
          <div class="lsc-poster" data-img>${imgTag(b.thumbnail, '')}<span class="stc-ph">${icon('play', 34)}</span></div>
          ${previewSrc(b) ? `<button class="lsc-play" type="button" data-play="${b.id}" aria-label="${esc(t('Play a muted preview'))}">${icon('play', 22)}</button>` : ''}
          <span class="stc-tl"><span class="st-live-badge"><i></i>${t('LIVE')}</span></span>
          <span class="stc-bl" data-viewers>${icon('eye', 13)} ${b.viewers}</span>
          ${b.startsAt ? `<span class="stc-br" data-dur="${esc(b.startsAt)}">${duration(b.startsAt)}</span>` : ''}
        </div>
        <div class="lsc-board" data-board="${b.id}">${boardPart(b)}</div>
      </div>
      <div class="lsc-body">${streamAvatar(b, 40)}
        <div class="lsc-txt"><h3><a href="${hrefOf('broadcasts', b.id)}">${esc(b.title)}</a></h3>
          <p class="muted small">${esc(b.streamer?.username || b.channel || t('Organisers'))} · <span data-vtext>${esc(viewersText(b.viewers))}</span></p>
          <div class="stc-chips">${b.category ? `<span class="chip">${t(CATEGORY[b.category])}</span>` : ''}${b.language ? `<span class="chip">${esc(b.language)}</span>` : ''}${b.official ? `<span class="chip good">${t('Official')}</span>` : ''}</div></div>
        <a class="btn primary sm lsc-watch" href="${hrefOf('broadcasts', b.id)}">${icon('play', 15)} ${t('Watch now')}</a>
      </div>
    </article>`;

  // a muted, control-less preview of the provider's own player; null when the provider has none
  function previewSrc(b) {
    if (!b.embed?.url) return null;
    try {
      const u = new URL(b.embed.url);
      if (/youtube/.test(u.hostname)) { u.searchParams.set('autoplay', '1'); u.searchParams.set('mute', '1'); u.searchParams.set('controls', '0'); u.searchParams.set('playsinline', '1'); u.searchParams.set('modestbranding', '1'); }
      else if (/twitch\.tv$/.test(u.hostname)) { u.searchParams.set('autoplay', 'true'); u.searchParams.set('muted', 'true'); }
      else return null;
      return u.toString();
    } catch { return null; }
  }
  let liveList = [];
  function startPreview(id) {
    const b = liveList.find((x) => x.id === id), box = root.querySelector(`[data-video="${id}"]`);
    const src = b && previewSrc(b); if (!src || !box || playing.has(id)) return;
    while (playing.size >= MAX_PREVIEWS) stopPreview(playing.keys().next().value); // the oldest one makes room
    const f = document.createElement('iframe');
    f.src = src; f.title = b.title; f.allow = 'autoplay; encrypted-media; picture-in-picture'; f.referrerPolicy = 'strict-origin-when-cross-origin'; f.tabIndex = -1;
    f.className = 'lsc-frame'; box.prepend(f); box.classList.add('on'); playing.set(id, f);
  }
  function stopPreview(id) { const f = playing.get(id); if (f) { f.remove(); f.closest?.('.lsc-video')?.classList.remove('on'); root.querySelector(`[data-video="${id}"]`)?.classList.remove('on'); } playing.delete(id); }
  function watchPreviews() {
    io?.disconnect(); for (const id of [...playing.keys()]) stopPreview(id);
    root.querySelectorAll('[data-play]').forEach((b) => { b.onclick = () => startPreview(+b.dataset.play); });
    if (!('IntersectionObserver' in window)) return;
    // previews play only while their card is on screen; leaving the screen unloads the player
    io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const id = +e.target.dataset.video;
        if (e.isIntersecting && e.intersectionRatio >= 0.6) { if (autoOk() && playing.size < MAX_PREVIEWS) startPreview(id); }
        else if (!e.isIntersecting) stopPreview(id);
      }
    }, { threshold: [0, 0.6] });
    root.querySelectorAll('[data-video]').forEach((el) => io.observe(el));
  }

  // between full redraws only the boards, game states and viewer numbers change, so playing previews keep playing
  function refreshLive(list) {
    liveList = list;
    for (const b of list) {
      const el = root.querySelector(`.lsc[data-id="${b.id}"]`); if (!el) continue;
      const bsig = b.preview ? `${b.preview.key}|${b.preview.plies}|${b.preview.result}` : 'none';
      const board = el.querySelector('[data-board]');
      if (board.dataset.sig !== bsig) { board.innerHTML = boardPart(b); board.dataset.sig = bsig; }
      el.querySelector('[data-viewers]').innerHTML = `${icon('eye', 13)} ${b.viewers}`;
      el.querySelector('[data-vtext]').textContent = viewersText(b.viewers);
    }
  }

  async function draw(force = false) {
    let d, ev = { events: [] };
    try { d = await get(`/api/streams?host=${encodeURIComponent(location.hostname)}`); } catch (e) { if (disposed) return; if (sig) return; root.innerHTML = `${subnav('broadcasts')}${errorBox(e)}`; root.querySelector('[data-retry]').onclick = () => { root.innerHTML = loader(); draw(true); }; return; }
    if (disposed) return;
    const shown = new Set(d.live.map((b) => b.id));
    const featured = d.featured.filter((b) => !shown.has(b.id)); featured.forEach((b) => shown.add(b.id));
    const popular = d.popular.filter((b) => !shown.has(b.id));
    const nextSig = JSON.stringify([d.live.map((b) => b.id), featured.map((b) => b.id), popular.map((b) => b.id), d.upcoming.map((b) => b.id), d.completed.map((b) => b.id)]);
    if (!force && nextSig === sig) { refreshLive(d.live); return; }
    try { ev = await wget('events', { status: 'live', size: 8 }); } catch { /* optional */ }
    if (disposed) return; stop(); sig = nextSig; liveList = d.live;
    const nothing = !d.live.length && !featured.length && !popular.length && !d.upcoming.length && !d.completed.length;
    root.innerHTML = `${subnav('broadcasts')}<div class="page-head"><div><div class="eyebrow">${t('Chess World')}</div><h1>${t('Live broadcasts')}</h1><p>${t('Chess streams with the live board next to the video: official tournament broadcasts and Mateo players streaming their games.')}</p></div></div>
      ${d.live.length ? `<section class="wsec live"><h2>${t('Live now')}</h2><div class="lsc-grid">${d.live.map(liveCard).join('')}</div></section>`
        : `<section class="wsec"><div class="empty"><div class="big">📺</div><h3>${t('No stream is live right now')}</h3><p>${t('When a stream starts it appears here automatically. Nothing is shown unless someone is really streaming.')}</p></div></section>`}
      ${sec(t('Featured streams'), featured)}
      ${sec(t('Popular streams'), popular)}
      ${sec(t('Upcoming streams'), d.upcoming)}
      ${ev.events.length ? `<section class="wsec"><h2>${t('Tournament broadcasts')}</h2><p class="muted small">${t('Moves of these official tournaments are broadcast live; follow the boards here.')}</p><div class="wlist">${ev.events.map((e) => `<a class="wrow ev" href="#/world/event/${e.id}"><span><b>${esc(e.name)}</b><small class="muted"> ${esc(e.location || '')}</small></span>${statusChip('live')}</a>`).join('')}</div><a class="btn sm" style="margin-top:10px" href="${hrefOf('live')}">${icon('eye', 15)} ${t('Live games')}</a></section>` : ''}
      ${sec(t('Recently completed'), d.completed)}
      ${nothing ? `<p class="muted small">${t('Streams are added by the Mateo team. A Mateo player who streams on YouTube or Twitch can ask to be listed: their games then appear on the board next to the video.')}</p>` : ''}`;
    root.querySelectorAll('[data-board]').forEach((el) => { const b = d.live.find((x) => x.id === +el.dataset.board); el.dataset.sig = b?.preview ? `${b.preview.key}|${b.preview.plies}|${b.preview.result}` : 'none'; });
    bindSubnav(root, navigate); stop = startCountdowns(root); watchPreviews();
    const tick = setInterval(() => root.querySelectorAll('[data-dur]').forEach((el) => { el.textContent = duration(el.dataset.dur); }), 1000);
    const prev = stop; stop = () => { prev(); clearInterval(tick); };
  }
  root.innerHTML = loader(); await draw(true);
  // new streams appear and ended ones disappear by themselves; boards follow their games
  const timer = setInterval(() => { if (!document.hidden) draw(); }, POLL_MS);
  return () => { disposed = true; clearInterval(timer); stop(); io?.disconnect(); for (const id of [...playing.keys()]) stopPreview(id); };
}
