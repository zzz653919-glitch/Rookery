// Notifications on this device, and the bridge to the Mateo apps.
//
// The same page runs in a browser, in the Android/iOS app (Capacitor, which adds window.Capacitor) and in the desktop
// app (Electron, which adds window.mateoApp). Depending on where it runs, "turn on notifications" means:
//   Android / iOS app   the system permission, then the device token from FCM / APNs
//   browser / web app   the browser permission, then a Web Push subscription (VAPID key from the server)
//   desktop app         the system permission; while the app is open, new notifications are shown as system
//                       notifications (Electron has no Web Push service)
// Every device is registered with the server under the current session, so signing out stops its notifications.
// Nothing is asked without the player pressing the button in Settings.
import { net, get, post, onAuth } from './net.js';

const FLAG = 'rk_push_on'; // this device's choice (the permission itself belongs to the system)
const cap = () => (typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.() ? window.Capacitor : null);
const desktop = () => (typeof window !== 'undefined' && window.mateoApp?.shell === 'desktop' ? window.mateoApp : null);
export const shell = () => (cap() ? cap().getPlatform() : desktop() ? 'desktop' : 'web'); // 'android' | 'ios' | 'desktop' | 'web'
const flag = (v) => { try { if (v === undefined) return localStorage.getItem(FLAG) === '1'; if (v) localStorage.setItem(FLAG, '1'); else localStorage.removeItem(FLAG); } catch { return false; } return v; };

let config = null;
async function serverConfig() { return (config ||= get('/api/push/config').catch(() => ({ webpush: null, fcm: false, apns: false }))); }
const b64uToBytes = (s) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };

// What this device can do: 'native' (app push), 'webpush', 'local' (only while open) or null (nothing).
export async function support() {
  const c = await serverConfig();
  const p = shell();
  if (p === 'android') return c.fcm ? 'native' : null;
  if (p === 'ios') return c.apns ? 'native' : null;
  if (p === 'desktop') return typeof Notification !== 'undefined' ? 'local' : null;
  if (c.webpush && 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined') return 'webpush';
  return typeof Notification !== 'undefined' ? 'local' : null;
}
export const enabledHere = () => flag();
export function permission() {
  if (cap()) return 'unknown';
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission; // 'default' | 'granted' | 'denied'
}

// ---------------------------------------------------------------- native (Capacitor) push
let nativeListeners = false, waiting = null; // the registration in progress: the token arrives through a listener
function nativeRegister({ prompt }) {
  const P = cap()?.Plugins?.PushNotifications;
  if (!P) return Promise.reject(new Error('This app version cannot receive notifications.'));
  if (!nativeListeners) {
    nativeListeners = true;
    P.addListener('registration', async ({ value }) => {
      const w = waiting; waiting = null;
      try { await post('/api/me/devices', { kind: shell() === 'ios' ? 'apns' : 'fcm', platform: shell(), token: value }); flag(true); w?.resolve(true); } catch (e) { w?.reject(e); }
    });
    P.addListener('registrationError', () => { const w = waiting; waiting = null; w?.reject(new Error('The notification service is not available on this device.')); });
    // a tapped notification opens its page
    P.addListener('pushNotificationActionPerformed', ({ notification }) => { const url = notification?.data?.url; if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) location.assign(url); });
  }
  return new Promise((resolve, reject) => {
    (async () => {
      let st = await P.checkPermissions();
      if (st.receive === 'prompt' || st.receive === 'prompt-with-rationale') { if (!prompt) return resolve(false); st = await P.requestPermissions(); }
      if (st.receive !== 'granted') throw new Error('Notifications are blocked for Mateo in the system settings.');
      waiting = { resolve, reject };
      await P.register();
    })().catch(reject);
  });
}

// ---------------------------------------------------------------- Web Push
async function webRegister({ prompt }) {
  const c = await serverConfig();
  if (Notification.permission === 'default' && prompt) await Notification.requestPermission();
  if (Notification.permission !== 'granted') throw new Error(Notification.permission === 'denied' ? 'Notifications are blocked for this site in the browser settings.' : 'Notifications were not allowed.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(c.webpush) });
  const j = sub.toJSON();
  await post('/api/me/devices', { kind: 'webpush', platform: 'web', token: j.endpoint, keys: j.keys });
  flag(true);
  return true;
}

// The player pressed "Turn on notifications".
export async function enable() {
  if (!net.user) throw new Error('Sign in to get notifications.');
  const how = await support();
  if (!how) throw new Error('This device cannot show notifications.');
  if (how === 'native') return nativeRegister({ prompt: true });
  if (how === 'webpush') return webRegister({ prompt: true });
  if (Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission !== 'granted') throw new Error('Notifications were not allowed.');
  flag(true);
  return true;
}
export async function disable() {
  flag(false);
  try {
    if (shell() === 'web' && 'serviceWorker' in navigator) {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) { await post('/api/me/devices/remove', { token: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
    } else if (cap()?.Plugins?.PushNotifications) {
      const list = (await get('/api/me/devices')).devices || [];
      if (list.some((d) => d.thisDevice)) await cap().Plugins.PushNotifications.unregister().catch(() => {});
    }
  } catch { /* offline: the server forgets the device when this session ends */ }
}

// While a page is open, new notifications also appear as system notifications when Mateo is in the background
// (the desktop app, and browsers without Web Push). With Web Push or app push the push itself does it.
export async function showLocal(items) {
  if (!flag() || !items?.length || document.visibilityState === 'visible') return;
  if ((await support()) !== 'local' || Notification.permission !== 'granted') return;
  for (const n of items.slice(0, 3)) {
    const { title, body, url } = n;
    if (!title) continue;
    const note = new Notification(title, { body, tag: `mateo-${n.id || title}`, icon: '/icons/icon-192.png' });
    note.onclick = () => { window.focus(); if (url) location.assign(url); note.close(); };
  }
}

// ---------------------------------------------------------------- start
export function startNative() {
  // keep the device registered after sign-in (tokens change; permission was already given, nothing is asked)
  onAuth(() => {
    if (!net.user) { flag(false); return; } // signed out: the server already removed this device
    if (!flag()) return;
    support().then((how) => (how === 'native' ? nativeRegister({ prompt: false }) : how === 'webpush' ? webRegister({ prompt: false }) : null)).catch(() => {});
  });
  const C = cap();
  if (!C) return;
  document.documentElement.dataset.shell = C.getPlatform(); // CSS can use [data-shell="ios"] for safe areas
  const App = C.Plugins?.App;
  if (App) {
    // mateo://… and https://www.mateo.uz/… links opened from other apps, notifications or the browser
    App.addListener('appUrlOpen', ({ url }) => {
      try {
        const u = new URL(url);
        const path = u.protocol === 'mateo:' ? `/${u.host}${u.pathname}` : u.pathname;
        if (path.startsWith('/')) location.assign(path.replace(/\/+$/, '') + u.search + u.hash);
      } catch { /* not a link we know */ }
    });
    // Android back button: back in the page history, and leave the app from the first page
    App.addListener('backButton', ({ canGoBack }) => { if (canGoBack) history.back(); else App.exitApp(); });
  }
}
