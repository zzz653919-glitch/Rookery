// Settings: appearance, board options, level / placement test, engine and offline status, local data.
import { Chess } from '../chess/rules.js';
import { BoardView, piecesFromGame } from '../ui/board.js';
import { activeSkin, setFor, onSkinChange } from '../ui/chess-sets.js';
import { BOARD_THEMES, PIECE_THEMES, pieceSvg, resolveBoardTheme, resolvePieceTheme } from '../ui/pieces.js';
import { swatchStyle } from '../ui/board-designs.js';
import { remote } from '../content.js';
import { t, th, tn, LANGS, getLang } from '../i18n/core.js';
import { changeLanguage } from '../i18n/runtime.js';
import { levelName } from '../i18n/names.js';
import { esc, icon, toast, confirmDialog, modal } from '../ui/dom.js';
import { store, DEFAULTS } from '../store.js';
import { levelById, LEVELS } from '../data/levels.js';
import { engineClient } from '../engine-client.js';
import { applyTheme } from '../app.js';
import { play as sfx } from '../sound.js';
import { net as account, logout, post, get, put, del } from '../net.js';
import * as push from '../push.js';
import { openAuth } from '../auth-ui.js';
import { avatarHtml } from '../ui/user.js';
import { mountFrameCollection, mountPrivacy } from '../ui/frame-collection.js';
import { stockfish } from '../stockfish-client.js';
import { themeState, restoreStandardBoard, showThemeAgain } from '../site-theme.js';

// Seasonal & holiday chessboard: on for everybody by date; a player can restore the standard board for themselves
// until the next season or holiday begins.
function seasonBlock() {
  const st = themeState();
  if (!st.theme) return `<p class="muted small">${t('No season or holiday design today: everybody sees the standard board.')}</p>`;
  const name = esc(t(st.theme.name));
  if (st.standard) return `<p class="small">${t('You see the standard board. The {name} design stays on for other players.', { name })}</p>
    <button class="btn" type="button" data-show-season>${icon('star', 16)} ${t('Show the {name} design', { name })}</button>`;
  return `<p class="small">${t('The {name} design is on for every player.', { name })}</p>
    ${setPreview()}
    <button class="btn" type="button" data-restore-board>${icon('refresh', 16)} ${t('Restore standard board')}</button>
    <p class="muted small">${t('Only for you. When the next season or holiday begins, its design is shown again and you can restore the standard board again.')}</p>`;
}

// live preview of the season's chess set: its name, what it is made of and all twelve pieces (the board preview
// above shows the same set on a real position)
function setPreview() {
  const id = activeSkin(), set = setFor(id);
  if (!set) return '';
  const row = (c) => `<div class="set-row">${['k', 'q', 'r', 'b', 'n', 'p'].map((p) => `<span>${pieceSvg(p, c, undefined, id)}</span>`).join('')}</div>`;
  return `<div class="set-preview"><b>${esc(t(set.name))}</b><small class="muted">${esc(t(set.about))}</small>${row('w')}${row('b')}</div>`;
}

const PREVIEW_FEN = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 0 5';

// a board's swatch: two of its squares; a designer board shows its own materials on its frame
const cssv = (v) => String(v).replace(/["<>]/g, '');
function boardSwatch(bt) {
  const d = swatchStyle(bt.id);
  if (!d) return `<div class="sw"><i style="background:${cssv(bt.light)}"></i><i style="background:${cssv(bt.dark)}"></i></div>`;
  return `<div class="sw sw-design" style="background:${cssv(d.frame)}"><span style="background:${cssv(d.bg || 'none')}"><i style="background:${cssv(d.light)}"></i><i style="background:${cssv(d.dark)}"></i></span></div>`;
}

export function mount(root, { navigate }) {
  let board = null, disposed = false, scrolled = false;

  function render() {
    const s = store.get('settings'), p = store.get('profile');
    const lv = levelById(p.level);
    root.innerHTML = `
      <header class="page-head"><div><div class="eyebrow">${t('Settings')}</div><h1>${t('Make it yours')}</h1><p>${account.user ? t('Saved on this device and synced with your account on all your devices.') : t('Everything here is saved on this device.')}</p></div></header>
      <div class="grid cols-2" style="align-items:start">
        <div class="stack">
          ${account.available ? `<section class="card stack" aria-labelledby="h-acc"><h3 id="h-acc">${t('Account')}</h3>
            ${account.user ? `<div class="row">${avatarHtml(account.user, 44)}<div class="grow"><b>${esc(account.user.username)}</b><br><small class="muted">${t('Your progress and settings are synced on all your devices.')}</small></div><a class="btn sm" href="#/profile">${t('Profile')}</a></div>
              <div class="btn-row"><button class="btn" id="chg-pw" type="button">${icon('lock', 16)} ${t('Change password')}</button><button class="btn ghost" id="acc-out" type="button">${icon('x', 16)} ${t('Sign out')}</button></div>`
            : `<p class="muted" style="margin:0">${t('Sign in to play rated games, keep your rating and sync your progress between devices.')}</p><div class="btn-row"><button class="btn primary" id="acc-in" type="button">${t('Sign in')}</button><button class="btn" id="acc-up" type="button">${t('Create account')}</button></div>`}</section>` : ''}
          ${account.user ? `<section class="card stack" aria-labelledby="h-notif"><h3 id="h-notif">${t('Notifications')}</h3><div id="notif-box" class="stack"><p class="muted small">${t('Loading…')}</p></div></section>
          <section class="card stack" aria-labelledby="h-dev"><h3 id="h-dev">${t('Signed-in devices')}</h3><p class="muted small" style="margin:0">${t('Phones, computers and browsers where your account is signed in. Sign out any you do not recognise.')}</p><div id="dev-box" class="stack"><p class="muted small">${t('Loading…')}</p></div></section>` : ''}
          <section class="card stack" aria-labelledby="h-look"><h3 id="h-look">${t('Appearance')}</h3>
            <div class="opt-group"><label class="lbl">${t('Language')}</label>
              <div class="segmented" id="seg-lang" role="group" aria-label="${t('Language')}">${LANGS.map((l) => `<button type="button" data-v="${l.id}" aria-pressed="${getLang() === l.id}">${l.name}</button>`).join('')}</div></div>
            <div class="opt-group"><label class="lbl">${t('Theme')}</label>
              <div class="segmented" id="seg-theme" role="group" aria-label="${t('Theme')}"><button type="button" data-v="dark" aria-pressed="${s.theme === 'dark'}">${icon('moon', 16)} ${t('Dark')}</button><button type="button" data-v="light" aria-pressed="${s.theme === 'light'}">${icon('sun', 16)} ${t('Light')}</button></div></div>
            <div class="opt-group"><label class="lbl">${t('Board')}</label>
              <div class="theme-swatches" id="sw-board">${BOARD_THEMES.map((bt) => `<button class="swatch" type="button" data-v="${bt.id}" aria-pressed="${resolveBoardTheme(s.boardTheme) === bt.id}" title="${esc(t(bt.name))}">${boardSwatch(bt)}${esc(t(bt.name))}</button>`).join('')}</div></div>
            <div class="opt-group"><label class="lbl">${t('Pieces')}</label>
              <div class="theme-swatches" id="sw-pieces">${PIECE_THEMES.map((pt) => `<button class="swatch" type="button" data-v="${pt.id}" aria-pressed="${resolvePieceTheme(s.pieceTheme) === pt.id}" title="${esc(t(pt.name))}"><div class="sw-piece board" data-pieces="${pt.id}" data-skin-off style="position:relative"><span class="piece-prev" style="width:32px;height:32px;display:block">${pieceSvg('n', 'w', pt.id, null)}</span></div>${esc(t(pt.name))}</button>`).join('')}</div></div>
            ${remote.available ? `<div class="opt-group" id="board-season"><label class="lbl">${t('Chessboard theme')}</label><div id="board-season-body" class="stack" style="gap:8px">${seasonBlock()}</div>
              <label class="row spread" style="gap:16px;margin-top:10px"><span><b>${t('Decorative animations')}</b><br><small class="muted">${t('Moving snow, petals and other holiday decorations.')}</small></span><span class="switch"><input type="checkbox" data-opt="decorAnimations" ${s.decorAnimations !== false ? 'checked' : ''}><span></span></span></label></div>` : ''}
          </section>
          <section class="card stack" aria-labelledby="h-opt"><h3 id="h-opt">${t('Board & sound')}</h3>
            ${[['coords', t('Show coordinates'), t('Letters and numbers around the board.')], ['highlightMoves', t('Highlight legal moves'), t('Dots on the squares a selected piece can reach.')], ['autoQueen', t('Always promote to a queen'), t('Skip the promotion picker.')], ['animations', t('Animations'), t('Smooth piece movement.')], ['sound', t('Sound effects'), t('Synthesised sounds — no files to download.')]]
              .concat(remote.available ? [['telemetry', t('Share anonymous usage statistics'), t('Tells the site owner which lessons and puzzles get used. No name, account or progress is sent.')]] : [])
              .map(([k, label, d]) => `<label class="row spread" style="gap:16px"><span><b>${label}</b><br><small class="muted">${d}</small></span><span class="switch"><input type="checkbox" data-opt="${k}" ${s[k] ? 'checked' : ''}><span></span></span></label>`).join('')}
          </section>
        </div>
        <div class="stack">
          <section class="card" aria-label="${t('Preview')}"><div class="board-wrap" style="--board-max:360px"><div id="preview"></div></div></section>
          <section class="card stack" aria-labelledby="h-level"><h3 id="h-level">${t('Your level')}</h3>
            <p style="margin:0">${lv ? `<span class="level-pill"><i>${lv.n}</i>${esc(levelName(lv))}</span>` : t('Not chosen yet.')}
              <span class="muted"> ${p.levelSource === 'placement' ? t('from the placement test (an estimate)') : p.levelSource === 'manual' ? t('chosen by you') : ''}${p.levelDate ? ' · ' + esc(new Date(p.levelDate).toLocaleDateString()) : ''}</span></p>
            <div class="btn-row"><a class="btn primary" href="#/test" id="retake">${icon('target', 16)} ${t('Retake the placement test')}</a><a class="btn" href="#/welcome" id="change-level">${t('Choose level manually')}</a></div>
          </section>
          <section class="card stack" aria-labelledby="h-eng"><h3 id="h-eng">${t('Computer opponent & offline use')}</h3>
            <div class="opt-group"><label class="lbl">${t('Engine')}</label><div class="segmented" id="seg-engine" role="group" aria-label="${t('Engine')}"><button type="button" data-v="stockfish" aria-pressed="${s.engine !== 'builtin'}">Stockfish 19</button><button type="button" data-v="builtin" aria-pressed="${s.engine === 'builtin'}">${t('Built-in engine')}</button></div></div>
            <div id="eng-status" class="muted">${t('Checking the engine…')}</div><div id="net-status" class="muted"></div>
          </section>
          <section class="card stack" aria-labelledby="h-data"><h3 id="h-data">${t('Your data')}</h3>
            <div class="notice info">${icon('info', 16)} ${account.user ? t('Your lessons, puzzles, achievements, games against the computer and board settings are saved with your account and follow you to all your devices. The engine choice and the offline cache stay on this device.') : t('Your level, progress and settings are stored <b>only on this device and in this browser</b> (IndexedDB). Clearing your browser data erases them. Sign in to sync your progress between devices.')}</div>
            <div class="btn-row"><button class="btn" id="export" type="button">${icon('download', 16)} ${t('Export backup')}</button><label class="btn" style="cursor:pointer">${icon('upload', 16)} ${t('Import backup')}<input id="import" type="file" accept="application/json" hidden></label>
              <button class="btn" id="reset-progress" type="button">${icon('refresh', 16)} ${t('Reset progress')}</button><button class="btn danger" id="reset-all" type="button">${icon('trash', 16)} ${t('Erase everything')}</button></div>
            <small class="muted" id="store-mode"></small>
          </section>
        </div>
      </div>
      ${account.user ? `<section class="card stack" id="frames" aria-labelledby="h-frames" style="margin-top:16px"><h3 id="h-frames">${icon('star', 18)} ${t('Profile Frames')}</h3><div id="frames-box"><p class="muted small">${t('Loading…')}</p></div></section>
      <section class="card stack" id="privacy" aria-labelledby="h-priv" style="margin-top:16px"><h3 id="h-priv">${icon('lock', 18)} ${t('Profile privacy')}</h3><div id="priv-box" class="stack"><p class="muted small">${t('Loading…')}</p></div></section>` : ''}`;
    bind();
    mountPreview();
    engineStatus();
    if (account.user) {
      notifications(); devices();
      const fb = root.querySelector('#frames-box'), pb = root.querySelector('#priv-box');
      const want = new URLSearchParams(location.search).get('section');
      Promise.all([mountFrameCollection(fb), mountPrivacy(pb)]).then(() => { if (!disposed && want && !scrolled) { scrolled = true; root.querySelector('#' + want)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); } });
    }
  }

  // ---- notifications on this device, and which kinds the player wants (saved with the account)
  const KINDS = [['friend', 'Friend requests'], ['invite', 'Game invitations'], ['challenge', 'Challenges from friends'], ['stream', 'Live stream announcements'], ['account', 'Sign-ins on a new device'], ['rank', 'Leaderboard places and frames']];
  async function notifications() {
    const box = root.querySelector('#notif-box'); if (!box) return;
    let prefs = null, how = null;
    try { [prefs, how] = await Promise.all([get('/api/me/notify-prefs').then((r) => r.prefs), push.support()]); } catch { if (!disposed) box.innerHTML = `<p class="muted small">${t('Notifications can be set when you are online.')}</p>`; return; }
    if (disposed) return;
    const on = push.enabledHere();
    const blocked = push.permission() === 'denied';
    const what = how === 'native' || how === 'webpush' ? t('Get notifications on this device, even when Mateo is closed.') : how === 'local' ? t('Get notifications on this device while Mateo is open in the background.') : t('This device cannot show notifications.');
    box.innerHTML = `<p class="small" style="margin:0">${what}</p>
      ${how ? `<div class="btn-row">${on ? `<b class="small row" style="gap:6px">${icon('check', 16)} ${t('On for this device')}</b><button class="btn sm ghost" id="push-off" type="button">${t('Turn off')}</button><button class="btn sm" id="push-test" type="button">${t('Send a test')}</button>`
        : `<button class="btn primary" id="push-on" type="button" ${blocked ? 'disabled' : ''}>${t('Turn on notifications')}</button>`}</div>` : ''}
      ${blocked ? `<p class="notice bad small">${t('Notifications are blocked for this site in the browser settings.')}</p>` : ''}
      <div class="stack" style="gap:10px">${KINDS.map(([k, label]) => `<label class="row spread" style="gap:16px"><span>${t(label)}</span><span class="switch"><input type="checkbox" data-notify="${k}" ${prefs[k] ? 'checked' : ''}><span></span></span></label>`).join('')}</div>
      <p class="muted small" style="margin:0">${t('These choices apply to all your devices.')}</p>`;
    const $n = (x) => box.querySelector(x);
    $n('#push-on') && ($n('#push-on').onclick = async (e) => {
      e.currentTarget.disabled = true;
      try { if (await push.enable()) toast(t('Notifications are on for this device.'), 'good'); } catch (err) { toast(t(err.message || 'Notifications were not allowed.'), 'bad'); }
      notifications();
    });
    $n('#push-off') && ($n('#push-off').onclick = async () => { await push.disable(); notifications(); });
    $n('#push-test') && ($n('#push-test').onclick = async () => {
      try { const r = await post('/api/me/devices/test'); toast(r.sent ? t('Test notification sent.') : t('No device received it. Turn notifications off and on again.'), r.sent ? 'good' : 'bad'); } catch (err) { toast(t(err.message), 'bad'); }
    });
    box.querySelectorAll('[data-notify]').forEach((c) => c.onchange = async () => {
      try { await put('/api/me/notify-prefs', { [c.dataset.notify]: c.checked }); } catch (err) { c.checked = !c.checked; toast(t(err.message), 'bad'); }
    });
  }

  // ---- every session of this account: name, when it was last used, sign out
  const CLIENT_ICON = { android: 'phone', ios: 'phone', desktop: 'monitor', web: 'globe' };
  async function devices() {
    const box = root.querySelector('#dev-box'); if (!box) return;
    let list;
    try { list = (await get('/api/me/sessions')).sessions; } catch { if (!disposed) box.innerHTML = `<p class="muted small">${t('The list of devices is shown when you are online.')}</p>`; return; }
    if (disposed) return;
    const when = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`; };
    const others = list.filter((s) => !s.current).length;
    box.innerHTML = `<ul class="device-list" role="list">${list.map((s) => `<li class="row" style="gap:12px">
        <span class="device-ic" aria-hidden="true">${icon(CLIENT_ICON[s.client] || 'globe', 20)}</span>
        <span class="grow"><b>${esc(s.device.replace('Mateo app', t('Mateo app')).replace(/^Browser$/, t('Browser')))}</b><br><small class="muted">${s.current ? t('This device') : t('Last active {date}', { date: when(s.lastSeenAt) })}</small></span>
        ${s.current ? '' : `<button class="btn sm ghost" type="button" data-signout="${esc(s.id)}">${t('Sign out')}</button>`}</li>`).join('')}</ul>
      ${others ? `<button class="btn" id="dev-others" type="button">${icon('x', 16)} ${t('Sign out of all other devices')}</button>` : ''}`;
    box.querySelectorAll('[data-signout]').forEach((b) => b.onclick = async () => {
      try { await del('/api/me/sessions/' + b.dataset.signout); toast(t('Signed out of that device.'), 'good'); } catch (err) { toast(t(err.message), 'bad'); }
      devices();
    });
    box.querySelector('#dev-others') && (box.querySelector('#dev-others').onclick = async () => {
      if (!(await confirmDialog({ title: t('Sign out of all other devices?'), body: t('Every other phone, computer and browser will need your password again.'), ok: t('Sign out'), danger: true }))) return;
      try { await post('/api/me/sessions/sign-out-others'); toast(t('Signed out of all other devices.'), 'good'); } catch (err) { toast(t(err.message), 'bad'); }
      devices();
    });
  }

  function mountPreview() {
    board?.destroy();
    board = new BoardView(root.querySelector('#preview'), { orientation: 'w', interactive: false });
    const g = new Chess(PREVIEW_FEN);
    board.setPosition(piecesFromGame(g));
    board.setLastMove({ from: 'c4', to: 'f7' });
  }

  async function set(key, val) { await store.update('settings', (s) => { s[key] = val; }); }

  function bind() {
    root.querySelectorAll('#seg-engine button').forEach((b) => b.onclick = async () => { await set('engine', b.dataset.v); if (b.dataset.v === 'stockfish') stockfish.usable = true; render(); });
    const $q = (x) => root.querySelector(x);
    $q('#acc-in') && ($q('#acc-in').onclick = async () => { if (await openAuth('login')) render(); });
    $q('#acc-up') && ($q('#acc-up').onclick = async () => { if (await openAuth('register')) render(); });
    $q('#acc-out') && ($q('#acc-out').onclick = async () => { await logout(); render(); });
    $q('#chg-pw') && ($q('#chg-pw').onclick = changePassword);
    root.querySelectorAll('#seg-lang button').forEach((b) => b.onclick = () => changeLanguage(b.dataset.v));
    root.querySelectorAll('#seg-theme button').forEach((b) => b.onclick = async () => { await set('theme', b.dataset.v); applyTheme(); render(); });
    bindSeason();
    root.querySelectorAll('#sw-board .swatch').forEach((b) => b.onclick = async () => { await set('boardTheme', b.dataset.v); render(); });
    root.querySelectorAll('#sw-pieces .swatch').forEach((b) => b.onclick = async () => { await set('pieceTheme', b.dataset.v); render(); });
    root.querySelectorAll('[data-opt]').forEach((c) => c.onchange = async () => { await set(c.dataset.opt, c.checked); if (c.dataset.opt === 'sound' && c.checked) sfx('correct'); });
    root.querySelector('#export').onclick = () => {
      const data = {};
      for (const k of Object.keys(DEFAULTS)) data[k] = store.get(k);
      const blob = new Blob([JSON.stringify({ app: 'rookery', version: 1, exported: new Date().toISOString(), data }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'mateo-backup.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast(t('Backup downloaded'), 'good');
    };
    root.querySelector('#import').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const j = JSON.parse(await f.text());
        if (j.app !== 'rookery' || !j.data) throw new Error(t('not a Mateo backup'));
        for (const k of Object.keys(DEFAULTS)) if (j.data[k] !== undefined) await store.set(k, j.data[k]);
        applyTheme(); toast(t('Backup restored'), 'good'); render();
      } catch (err) { toast(t('Could not import: {error}', { error: err.message }), 'bad'); }
    };
    root.querySelector('#reset-progress').onclick = async () => {
      if (await confirmDialog({ title: t('Reset progress?'), body: t('Lessons, puzzles, games, streaks, achievements and your level will be cleared. Settings are kept.'), ok: t('Reset progress'), cancel: t('Cancel'), danger: true })) {
        await store.resetAll(); toast(t('Progress reset')); navigate('/welcome');
      }
    };
    root.querySelector('#reset-all').onclick = async () => {
      if (await confirmDialog({ title: t('Erase everything?'), body: t('All progress and settings on this device will be deleted.'), ok: t('Erase everything'), cancel: t('Cancel'), danger: true })) {
        await store.resetEverything(); applyTheme(); toast(t('All data erased')); navigate('/welcome');
      }
    };
    root.querySelector('#store-mode').textContent = t('Storage: {mode}.', { mode: store.mode === 'indexeddb' ? 'IndexedDB' : store.mode === 'localstorage' ? t('localStorage (fallback)') : t('memory only — progress will not survive a reload in this browser') });
    const net = () => { const el = root.querySelector('#net-status'); if (el) el.innerHTML = `${icon(navigator.onLine ? 'wifi' : 'off', 14)} ${navigator.onLine ? t('Online') : t('Offline')} · ` + ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) ? (navigator.serviceWorker.controller ? t('the app is cached and works offline.') : t('offline caching activates after the first full load.')) : t('offline caching needs the app to be served over http (see README); file:// is not supported.')); };
    net();
  }

  function changePassword() {
    const m = modal(`<h2>${t('Change password')}</h2><label class="field"><span>${t('Current password')}</span><input type="password" id="pw0" autocomplete="current-password"></label><label class="field"><span>${t('New password')}</span><input type="password" id="pw1" autocomplete="new-password"></label><div class="notice bad" id="pw-err" hidden></div><div class="actions"><button class="btn primary" id="pw-go" type="button">${t('Save')}</button><button class="btn ghost" data-x type="button">${t('Cancel')}</button></div>`);
    m.el.querySelector('[data-x]').onclick = () => m.close();
    m.el.querySelector('#pw-go').onclick = async () => { const err = m.el.querySelector('#pw-err'); err.hidden = true; try { await post('/api/me/password', { current: m.el.querySelector('#pw0').value, next: m.el.querySelector('#pw1').value }); toast(t('Password changed'), 'good'); m.close(); } catch (e) { err.hidden = false; err.textContent = (Array.isArray(e.details) && e.details.length ? e.details.map((d) => t(d.message || d)).join(' ') : t(e.message)); } };
  }

  async function engineStatus() {
    const el = root.querySelector('#eng-status');
    try {
      const t0 = performance.now();
      await engineClient.ping();
      if (disposed) return;
      el.innerHTML = engineClient.mode === 'stockfish' ? `${icon('check', 14)} ${t('<b>Stockfish 19 ready</b> — runs on this device in a background worker, no internet needed. Response {ms} ms.', { ms: Math.round(performance.now() - t0) })}` : `${icon('check', 14)} ${t('<b>Built-in engine ready</b> — runs on this device ({mode}), no internet needed. Response {ms} ms. It is a compact alpha-beta search engine (8 levels).', { mode: engineClient.mode === 'worker' ? 'Web Worker' : t('main thread'), ms: Math.round(performance.now() - t0) })}`;
    } catch (e) { if (!disposed) el.innerHTML = `<span style="color:var(--danger)">${t('Engine failed to start: {error}', { error: esc(e.message) })}</span>`; }
  }

  render();
  // the theme of today may arrive after the page is drawn (and it changes at midnight): redraw only this block
  function bindSeason() {
    root.querySelector('[data-restore-board]')?.addEventListener('click', async () => { await restoreStandardBoard(); toast(t('Standard board restored'), 'good'); });
    root.querySelector('[data-show-season]')?.addEventListener('click', () => showThemeAgain());
  }
  const onTheme = () => {
    const box = root.querySelector('#board-season-body'); if (disposed || !box) return;
    box.innerHTML = seasonBlock(); bindSeason();
  };
  window.addEventListener('mateo:site-theme', onTheme);
  const offSkin = onSkinChange(onTheme);
  const onSynced = () => { if (!disposed) render(); }; // a setting changed on another device
  window.addEventListener('mateo:settings-synced', onSynced);
  return () => { disposed = true; window.removeEventListener('mateo:site-theme', onTheme); window.removeEventListener('mateo:settings-synced', onSynced); offSkin(); board?.destroy(); };
}
