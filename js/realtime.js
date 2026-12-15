// Live connection to the server: WebSocket when the host supports it, plain HTTP polling otherwise.
// Both give the same events: game states, "you were matched", notifications and chat messages.
import { get } from './net.js';

const listeners = new Map();   // event -> Set<fn>
let ws = null, wsOk = false, wsFailures = 0, retry = null, closedByUs = false, ref = 1;
const pending = new Map();
const watching = new Map();    // game id -> { count, version, chat (last chat id seen), pace (ms between polls) }
let pollTimer = null;

const on = (ev, fn) => { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); return () => listeners.get(ev)?.delete(fn); };
const fire = (ev, data) => { for (const fn of listeners.get(ev) || []) { try { fn(data); } catch (e) { console.error(e); } } };
export const onGame = (fn) => on('game', fn);
export const onMatched = (fn) => on('matched', fn);
export const onNotify = (fn) => on('notify', fn);
export const onChat = (fn) => on('chat', fn);
export const isSocket = () => wsOk;

// A host without WebSocket support (serverless hosting such as Vercel) is remembered for a day, so later page loads
// go straight to polling instead of failing two socket handshakes first.
const NO_WS = 'rk_no_ws';
const noSocketHost = () => { try { return Date.now() - Number(localStorage.getItem(NO_WS) || 0) < 864e5; } catch { return false; } };
const rememberNoSocket = (none) => { try { if (none) localStorage.setItem(NO_WS, String(Date.now())); else localStorage.removeItem(NO_WS); } catch { /* storage blocked */ } };

function wsUrl() { const u = new URL('ws', document.baseURI); u.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'; return u.href; }

export function connect() {
  if (ws || typeof WebSocket === 'undefined' || !/^https?:$/.test(location.protocol) || noSocketHost()) { startPolling(); return; }
  closedByUs = false;
  try { ws = new WebSocket(wsUrl()); } catch { ws = null; wsFailures++; startPolling(); return; }
  ws.onopen = () => { wsOk = true; wsFailures = 0; rememberNoSocket(false); stopPolling(); for (const id of watching.keys()) ws.send(JSON.stringify({ t: 'sub', game: id })); };
  ws.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'game') { const w = watching.get(m.game.id); if (w) w.version = m.game.version; fire('game', m.game); }
    else if (m.t === 'matched') fire('matched', m);
    else if (m.t === 'notify') fire('notify', m);
    else if (m.t === 'chat') fire('chat', m);
    else if ((m.t === 'ok' || m.t === 'error') && pending.has(m.ref)) { const p = pending.get(m.ref); pending.delete(m.ref); m.t === 'ok' ? p.resolve() : p.reject(new Error(m.error)); }
  };
  ws.onclose = () => {
    const was = wsOk; wsOk = false; ws = null;
    for (const p of pending.values()) p.reject(new Error('Connection lost.')); pending.clear();
    if (closedByUs) return;
    if (!was) wsFailures++;
    if (wsFailures >= 2) { rememberNoSocket(true); startPolling(); return; } // this host has no WebSocket support: poll instead
    startPolling();                                              // bridge the gap while reconnecting
    clearTimeout(retry); retry = setTimeout(connect, Math.min(15000, 1000 * 2 ** Math.min(wsFailures, 4)));
  };
  ws.onerror = () => { /* onclose follows */ };
}

// Send a command over the socket; resolves when the server confirms. Rejects if no socket (the caller then uses HTTP).
export function sendSocket(msg) {
  return new Promise((resolve, reject) => {
    if (!ws || !wsOk) return reject(new Error('no socket'));
    const r = ref++; pending.set(r, { resolve, reject }); ws.send(JSON.stringify({ ...msg, ref: r }));
    setTimeout(() => { if (pending.has(r)) { pending.delete(r); reject(new Error('timeout')); } }, 6000);
  });
}

// Follow a game. Returns a function that stops following.
export function watchGame(id) {
  const w = watching.get(id) || { count: 0, version: -1, chat: 0, pace: 1200 };
  w.count++; watching.set(id, w);
  if (w.count === 1 && ws && wsOk) ws.send(JSON.stringify({ t: 'sub', game: id }));
  if (!wsOk) startPolling();
  return () => { const x = watching.get(id); if (!x) return; if (--x.count <= 0) { watching.delete(id); if (ws && wsOk) ws.send(JSON.stringify({ t: 'unsub', game: id })); } };
}

// How often a game page asks for news when there is no socket: the game page sets it (fast while the opponent is to
// move, slower while you think, slow for spectators). The time is counted from the end of the previous answer.
export function setPollPace(id, ms) { const w = watching.get(id); if (w) w.pace = Math.max(250, ms | 0); }

// ---- polling fallback (also keeps working when the socket drops for a while)
// One small request per game and round: the game state only when its version changed, plus new chat messages
// (players only), so moves and messages from the other side arrive in about a second without a socket.
function startPolling() {
  if (pollTimer) return;
  const tick = async () => {
    pollTimer = null;
    if (wsOk) return;
    if (!document.hidden || watching.size) {
      for (const [id, w] of [...watching]) {
        try {
          const r = await get('/api/games/' + id + '/poll?v=' + w.version + '&c=' + w.chat);
          if (r.state && r.state.version !== w.version) { w.version = r.state.version; fire('game', r.state); }
          for (const msg of r.chat || []) fire('chat', { t: 'chat', game: id, msg });
          w.chat = Math.max(w.chat, r.chatMax || 0);
        } catch { /* retried next round */ }
      }
    }
    const pace = Math.min(1200, ...[...watching.values()].map((w) => w.pace));
    if (watching.size || listeners.get('matched')?.size) pollTimer = setTimeout(tick, document.hidden ? 5000 : pace);
  };
  pollTimer = setTimeout(tick, 150);
}
function stopPolling() { clearTimeout(pollTimer); pollTimer = null; }

// After signing in or out the socket must be re-opened so the server knows who is on the other end.
export function reconnect() {
  if (!ws) { connect(); return; }
  const old = ws; ws = null; wsOk = false; wsFailures = 0; old.onclose = null; try { old.close(); } catch { /* ignore */ }
  for (const p of pending.values()) p.reject(new Error('Connection lost.')); pending.clear();
  connect();
}

export function disconnect() { closedByUs = true; clearTimeout(retry); ws?.close(); ws = null; wsOk = false; stopPolling(); }
