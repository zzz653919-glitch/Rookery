// Talking to the Mateo server: JSON API with CSRF, the signed-in player, and the online/offline state of the platform.
// Without the server (static hosting, offline) `net.available` is false and every online feature explains why it is unavailable.
import { remote } from './content.js';

// `sandbox`: the admin panel's lesson preview runs the player without an account or a connection check.
// `down`: the server this site has could not be reached (no internet, or the server is down); see the connection section below.
export const net = { available: false, user: null, ratings: null, csrf: null, sandbox: false, limits: null, down: false };
const listeners = new Set();
export const onAuth = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => { for (const fn of listeners) { try { fn(net); } catch (e) { console.error(e); } } };

export class ApiError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details || null; }
}

export async function api(method, path, body) {
  const headers = { accept: 'application/json' };
  let payload;
  if (body instanceof Uint8Array || body instanceof ArrayBuffer || body instanceof Blob) { payload = body; headers['content-type'] = 'application/octet-stream'; }
  else if (body !== undefined) { payload = JSON.stringify(body); headers['content-type'] = 'application/json'; }
  if (method !== 'GET' && net.csrf) headers['x-csrf-token'] = net.csrf;
  // Known to be offline: fail at once instead of sending request after request into the void. The connection check
  // below notices when the server is back.
  if (offlineNow()) throw new ApiError(0, 'No internet connection.');
  let res;
  try { res = await fetch(path.replace(/^\//, ''), { method, headers, body: payload, credentials: 'same-origin', cache: 'no-store' }); }
  catch { setDown(true); throw new ApiError(0, 'Cannot reach the server.'); }
  setDown(false);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && net.user && path !== '/api/login') { setSession(null); }
    throw new ApiError(res.status, data?.error || res.statusText || 'Request failed', data?.details);
  }
  return data;
}
export const get = (p) => api('GET', p);
export const post = (p, b) => api('POST', p, b ?? {});
export const put = (p, b) => api('PUT', p, b);
export const del = (p) => api('DELETE', p);

function setSession(s) {
  net.user = s?.user || null; net.ratings = s?.ratings || null; net.csrf = s?.csrf || null; net.limits = s?.limits || null;
  emit();
}
// A fresh copy of the signed-in player from the server (e.g. after a new profile picture): every view updates at once.
export const applySession = (s) => { if (s?.authenticated) setSession(s); };

// This site has an account server (it answered at least once in this browser). Without one — plain static hosting — there is nothing to wait for.
export const serverSeen = () => { try { return localStorage.getItem('rk_server_seen') === '1'; } catch { return false; } };
// Offline: the browser says so, or the server this site normally has cannot be reached.
const browserOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
export const isOffline = () => !net.sandbox && (browserOffline() || (serverSeen() && (!net.available || net.down)));
// requests are not even tried (sandbox previews and sites without a server keep their own behaviour)
const offlineNow = () => !net.sandbox && (browserOffline() || net.down);

// ---- connection ------------------------------------------------------------------------------------------------
// The app keeps working without a connection (games against the computer, puzzles, saved games...). When the browser
// reports the connection lost, or a request cannot reach the server, `net.down` is set and every request fails at once.
// A small check (GET /api/health) then runs with a growing pause (3 s → 1 min) and right away when the browser reports
// the connection back or the app comes to the front; the first answer ends offline mode and `onConnection` listeners
// reconnect everything (js/app.js) without reloading the page, so a game in progress is kept.
const connListeners = new Set();
// fn(true): the server can be reached again (also when the app started offline and has not met it yet this visit);
// fn(false): the connection was lost.
export const onConnection = (fn) => { connListeners.add(fn); return () => connListeners.delete(fn); };
let lastOnline = null, probeTimer = null, probeDelay = 3000, probing = false;
function fire(online) {
  lastOnline = online;
  for (const fn of connListeners) { try { fn(online); } catch (e) { console.error(e); } }
}
function goneOffline() {
  net.down = true;
  scheduleProbe();
  if (lastOnline !== false) fire(false);
}
function setDown(down) {
  if (down) { if (!net.down) { probeDelay = 3000; goneOffline(); } return; }
  if (!net.down) return;
  net.down = false; clearTimeout(probeTimer); probeDelay = 3000;
  fire(true);
}
function scheduleProbe() {
  clearTimeout(probeTimer);
  probeTimer = setTimeout(() => { checkConnection(); }, probeDelay);
  probeDelay = Math.min(60000, probeDelay * 2);
}
// Ask the server whether it can be reached. Resolves true when it answered.
export async function checkConnection() {
  if (net.sandbox) return true;
  if (probing) return false;
  if (browserOffline()) { goneOffline(); return false; }
  probing = true;
  let ok = false;
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 8000);
    try { ok = (await fetch('api/health', { cache: 'no-store', signal: ctl.signal, headers: { accept: 'application/json' } })).ok; } finally { clearTimeout(tm); }
  } catch { ok = false; }
  probing = false;
  if (!ok) { goneOffline(); return false; }
  net.down = false; clearTimeout(probeTimer); probeDelay = 3000;
  fire(true);
  return true;
}
// Start watching the connection (once, from js/app.js after start-up).
let watching = false;
export function watchConnection() {
  if (watching || typeof window === 'undefined' || net.sandbox) return;
  watching = true;
  lastOnline = !isOffline();
  if (serverSeen() && (!net.available || net.down)) { net.down = true; scheduleProbe(); }
  addEventListener('offline', goneOffline);
  addEventListener('online', () => { probeDelay = 3000; checkConnection(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && net.down) checkConnection(); });
}

// A returning visitor of a server-backed site: ask who is signed in while the rest of start-up loads (app.js), instead of
// after the content bundle has arrived. First visits and static hosting wait for loadRemoteContent as before.
let sessionEarly = null;
export function prefetchSession(serverKnown = false) {
  if (logoutPending()) return; // a sign-out made offline is sent first (loadSession)
  if (sessionEarly || !(serverKnown || serverSeen()) || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  sessionEarly = get('/api/me').then((s) => ({ s }), (e) => ({ e }));
}
export async function loadSession() {
  net.available = !!remote.available;
  if (remote.down) net.down = true;
  const early = sessionEarly; sessionEarly = null;
  if (!net.available) { emit(); return net; }
  if (logoutPending()) {
    const s = offlineNow() ? undefined : await sendPendingLogout();
    setSession(s || null); // still offline (undefined): stay signed out
    return net;
  }
  try {
    const r = early ? await early : { s: await get('/api/me') };
    if (r.e) throw r.e;
    setSession(r.s.authenticated ? r.s : null);
  } catch { setSession(null); }
  return net;
}
export async function register(username, password) { const s = await post('/api/register', { username, password }); setSession(s); return s; }
export async function login(username, password) { const s = await post('/api/login', { username, password }); setSession(s); return s; }
// Signing out: first the hooks (js/sync.js uploads what is not synced yet and clears the account's progress from this
// device), then the server ends the session. Offline, the sign-out is remembered and sent before anything else as soon as
// the server can be reached, so the session can never come back by itself.
const beforeLogout = new Set();
export const onBeforeLogout = (fn) => { beforeLogout.add(fn); return () => beforeLogout.delete(fn); };
const LOGOUT_PENDING = 'rk_logout_pending';
// the value is the id of the player who signed out (only that session is ended later, never another player's)
const logoutPending = () => { try { return localStorage.getItem(LOGOUT_PENDING) || null; } catch { return null; } };
const setLogoutPending = (id) => { try { if (id != null) localStorage.setItem(LOGOUT_PENDING, String(id)); else localStorage.removeItem(LOGOUT_PENDING); } catch { /* storage blocked */ } };
export async function logout() {
  const id = net.user?.id ?? null;
  for (const fn of beforeLogout) { try { await fn(); } catch (e) { console.error(e); } }
  try { await post('/api/logout'); setLogoutPending(null); } catch (e) { if (e?.status === 0 && id != null) setLogoutPending(id); }
  setSession(null);
}
// The sign-out made offline: ask who the cookie belongs to (that answer carries the CSRF token) and end that session if
// it is still the same player. Returns the session to use (null = signed out), or undefined while still offline.
async function sendPendingLogout() {
  const id = logoutPending();
  let s;
  try { s = await get('/api/me'); } catch (e) { return e?.status === 0 ? undefined : null; }
  if (s?.authenticated && String(s.user?.id) === id) {
    try { net.csrf = s.csrf; await post('/api/logout'); } catch (e) { net.csrf = null; if (e?.status === 0) return undefined; }
    net.csrf = null; setLogoutPending(null); return null;
  }
  setLogoutPending(null); // already signed out, or another player signed in meanwhile: theirs stays
  return s?.authenticated ? s : null;
}
export async function updateProfile(patch) { const s = await put('/api/me', patch); setSession(s); return s; }
export async function saveAccountLevel(body) { const s = await put('/api/me/level', body); setSession(s); return s; }
export async function refreshRatings() { try { const s = await get('/api/me'); if (s.authenticated) setSession(s); } catch { /* ignore */ } }
export const requireOnline = () => { if (!net.available) throw new ApiError(0, 'Online play needs the Mateo server.'); };
