// Keeps the player's saved data with their account, so it follows them to every device (browser, Android, iOS and
// desktop apps all sign in to the same server): learning progress (lessons, puzzles, achievements, activity), finished
// games against the computer, and the board/piece/appearance settings. The merge rules live in js/sync-merge.js and
// are the same on the server, which merges every upload into its copy: nothing a device did is lost.
import { store, DEFAULTS } from './store.js';
import { net, onAuth, get, put, saveAccountLevel, onBeforeLogout } from './net.js';
import { mergeProgress, SYNC_KEYS, SYNCED_SETTINGS } from './sync-merge.js';
import { getLang } from './i18n/core.js';

export { mergeProgress };
const KEYS = SYNC_KEYS.filter((k) => k !== 'prefs'); // store keys; 'prefs' is built from the settings below
let timer = null, running = false, lastUserId = null, lastPull = 0;

// When each synced setting was last changed on this device (per setting, so different settings changed on different
// devices both survive). Kept outside the store: it describes this device, it is not itself synced.
const AT_KEY = 'rk_prefs_at';
let prefsAt = (() => { try { return JSON.parse(localStorage.getItem(AT_KEY) || '{}') || {}; } catch { return {}; } })();
const saveAt = () => { try { localStorage.setItem(AT_KEY, JSON.stringify(prefsAt)); } catch { /* private mode */ } };
const pickPrefs = (s = store.get('settings')) => Object.fromEntries(SYNCED_SETTINGS.filter((k) => k in s).map((k) => [k, s[k]]));
let lastPrefs = null;

const snapshot = () => ({ ...Object.fromEntries(KEYS.map((k) => [k, store.get(k)])), prefs: { values: pickPrefs(), at: { ...prefsAt } } });

// take what other devices added (the server's merged copy)
async function adopt(merged) {
  if (!merged) return;
  for (const k of KEYS) if (merged[k] !== undefined && JSON.stringify(merged[k]) !== JSON.stringify(store.get(k))) await store.set(k, merged[k]);
  const p = merged.prefs;
  if (p?.values) {
    const changes = {};
    for (const k of SYNCED_SETTINGS) if (k in p.values && (Number(p.at?.[k]) || 0) > (Number(prefsAt[k]) || 0)) { changes[k] = p.values[k]; prefsAt[k] = Number(p.at[k]); }
    if (Object.keys(changes).length) {
      saveAt();
      lastPrefs = { ...pickPrefs(), ...changes }; // so the change listener does not take this as a change made here
      await store.update('settings', (s) => { Object.assign(s, changes); });
      dispatchEvent(new CustomEvent('mateo:settings-synced', { detail: changes }));
    }
  }
}

// A leftover test account (users.is_test) never syncs with this browser's data.
const separated = () => !net.user?.test;

// Changes made on this device that the account has not received yet (e.g. games played offline). Kept across restarts,
// so "will sync when the internet is back" stays true after the app was closed; cleared by the next successful upload.
const PENDING_KEY = 'rk_sync_pending';
const pendingListeners = new Set();
export const onSyncState = (fn) => { pendingListeners.add(fn); return () => pendingListeners.delete(fn); };
export const syncPending = () => { try { return localStorage.getItem(PENDING_KEY) === '1'; } catch { return false; } };
function setPending(on) {
  if (syncPending() === on) return;
  try { if (on) localStorage.setItem(PENDING_KEY, '1'); else localStorage.removeItem(PENDING_KEY); } catch { /* storage blocked */ }
  for (const fn of pendingListeners) { try { fn(on); } catch (e) { console.error(e); } }
}

// Whose account the progress on this device belongs to (after the first sync). Another account signing in here never
// gets it merged into theirs: the device copy is replaced by that account's own. A guest's progress (no owner) is still
// added to the account they create or sign in to, as before.
const OWNER_KEY = 'rk_data_owner';
const owner = () => { try { return localStorage.getItem(OWNER_KEY); } catch { return null; } };
const setOwner = (id) => { try { if (id == null) localStorage.removeItem(OWNER_KEY); else localStorage.setItem(OWNER_KEY, String(id)); } catch { /* storage blocked */ } };
async function resetProgress() {
  for (const k of KEYS) await store.set(k, structuredClone(DEFAULTS[k] ?? null));
}

// Download the account's copy, merge (the rules in js/sync-merge.js keep the newer value of every item and every game
// once, by its id, so nothing is duplicated and nothing newer is overwritten) and upload the result. True when done.
async function pullAndMerge() {
  if (running || !net.user || !separated()) return false;
  running = true; lastPull = Date.now();
  let ok = false;
  try {
    const { data } = await get('/api/me/progress');
    await adopt(mergeProgress(snapshot(), data));
    const saved = await put('/api/me/progress', { data: snapshot() });
    await adopt(saved?.data);
    ok = true; setPending(false); setOwner(net.user?.id);
  } catch { /* offline or signed out: retried on the next change */ }
  running = false;
  return ok;
}
// Sync now (after the connection came back). Resolves true when synced, false when it failed, null when there is
// nothing to sync with (signed out, or a test account).
export async function syncNow() {
  if (!net.user || !separated()) return null;
  clearTimeout(timer);
  for (let i = 0; running && i < 50; i++) await new Promise((r) => setTimeout(r, 100)); // a sync already running
  return pullAndMerge();
}
function schedulePush() {
  if (!net.user || !separated()) return;
  setPending(true);
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (!net.user || running || !separated()) return;
    try { const saved = await put('/api/me/progress', { data: snapshot() }); await adopt(saved?.data); setPending(false); setOwner(net.user?.id); } catch { /* offline: synced when the connection is back */ }
  }, 4000);
}
// a synced setting changed here: remember when, then upload
function settingsChanged() {
  const now = pickPrefs();
  if (!lastPrefs) { lastPrefs = now; return; }
  let changed = false;
  for (const k of SYNCED_SETTINGS) if (JSON.stringify(now[k]) !== JSON.stringify(lastPrefs[k])) { prefsAt[k] = Date.now(); changed = true; }
  lastPrefs = now;
  if (changed) { saveAt(); schedulePush(); }
}

// ---- chess level ---------------------------------------------------------------------------------------------------
// The level (placement test or manual pick) is saved with the account, so a player is asked for it once — not once per
// browser. The newer of the two copies wins; accounts that already finished onboarding are never asked again.
const when = (iso) => Date.parse(iso || '') || 0;

// Upload the level stored in this browser (after a pick, or for accounts created before levels were saved).
export async function saveLevel() {
  const p = store.get('profile');
  if (!net.user || !p.level || !separated()) return;
  try {
    await saveAccountLevel({ level: p.level, source: p.levelSource || 'manual', date: p.levelDate || undefined, placement: p.levelSource === 'placement' ? p.placement : undefined });
  } catch { /* offline: uploaded again at the next sign-in */ }
}

// Bring this browser and the account into agreement. Returns whether the level step is done.
export async function reconcileLevel() {
  const u = net.user;
  const p = store.get('profile');
  if (!u || !separated()) return !!p.onboarded;
  const remote = u.level;
  if (remote && (!p.level || when(remote.date) >= when(p.levelDate))) {
    if (p.level !== remote.id || p.levelSource !== remote.source || p.levelDate !== remote.date || !p.onboarded) {
      const changed = p.level !== remote.id;
      await store.update('profile', (x) => { x.level = remote.id; x.levelSource = remote.source; x.levelDate = remote.date; if (remote.placement) x.placement = remote.placement; x.onboarded = true; });
      if (changed) await store.update('settings', (s) => { if (s.playSetup) delete s.playSetup.level; }); // computer difficulty follows the level
    }
  } else if (p.onboarded && p.level) {
    saveLevel(); // this browser's level is newer, or the account has none yet
  } else if (u.onboarded && !p.onboarded) {
    await store.update('profile', (x) => { x.onboarded = true; }); // finished onboarding elsewhere without a level: do not ask again
  }
  return !!store.get('profile').onboarded;
}

let syncStarted = false;
export function startSync() {
  if (syncStarted) return; // also started later when the app opened offline and the connection came back
  syncStarted = true;
  lastPrefs = pickPrefs();
  if (net.user && separated() && !owner()) setOwner(net.user.id); // signed in already: this device's progress is theirs
  onAuth(() => {
    if (net.user && net.user.id !== lastUserId) {
      lastUserId = net.user.id;
      const o = owner();
      if (o && o !== String(net.user.id) && separated()) { setPending(false); resetProgress().then(pullAndMerge); } // someone else's progress: not theirs to keep
      else pullAndMerge();
    }
    if (!net.user) lastUserId = null;
    // the account remembers the language this player uses, so notifications sent to their phone speak it too
    else if (net.user.lang !== getLang() && separated()) { net.user.lang = getLang(); put('/api/me', { lang: getLang() }).catch(() => {}); }
  });
  store.onChange((k) => { if (KEYS.includes(k)) schedulePush(); else if (k === 'settings') settingsChanged(); });
  // Signing out: upload what is not synced yet; once the account has it, the progress is removed from this device (it
  // comes back with the next sign-in). If the upload failed (offline), it stays here, marked as this account's.
  onBeforeLogout(async () => {
    if (!net.user || !separated()) return;
    const ok = await syncNow();
    if (ok) { await resetProgress(); clearTimeout(timer); setPending(false); setOwner(null); } // the reset itself is not a change to upload
    else setOwner(net.user.id);
  });
  // switching devices: coming back to this one (or back online) picks up what was done on the others
  const again = () => { if (net.user && document.visibilityState === 'visible' && Date.now() - lastPull > 30000) pullAndMerge(); };
  document.addEventListener('visibilitychange', again);
  addEventListener('online', again);
  addEventListener('focus', again);
}
