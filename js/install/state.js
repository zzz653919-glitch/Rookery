// What this browser knows about installing Mateo: the browser's own install dialog (kept from start-up, see the first
// script in index.html), whether the app is installed or running as an app, and the administrator's configuration.
// Small and loaded with the app; the dialog itself (js/ui/install.js) is loaded when it is opened.
import { remote } from '../content.js';
import { DEFAULT_APPS, detectDevice, installPlan } from './device.js';

const FLAG = 'rk_installed';
const saved = window.__mateoInstall ||= { prompt: null };
const listeners = new Set();
export const onInstallChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => { mark(); listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); };
const flag = (v) => { try { if (v === undefined) return localStorage.getItem(FLAG) === '1'; if (v) localStorage.setItem(FLAG, '1'); else localStorage.removeItem(FLAG); } catch { /* storage blocked */ } return !!v; };

export const inShell = () => /\bMateoApp\//.test(navigator.userAgent) || !!window.Capacitor?.isNativePlatform?.() || window.mateoApp?.shell === 'desktop';
// (display-mode: fullscreen is left out on purpose: a browser tab in full screen matches it too)
export const standalone = () => navigator.standalone === true || ['standalone', 'minimal-ui', 'window-controls-overlay'].some((m) => matchMedia(`(display-mode: ${m})`).matches);
export const device = () => detectDevice({ ua: navigator.userAgent, touch: navigator.maxTouchPoints || 0, coarse: matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches, brave: !!navigator.brave });
export const appsConfig = () => remote.settings?.apps || DEFAULT_APPS;

let related = false; // confirmed by the browser (Chrome and Edge)
export const installedHere = () => related || (!saved.prompt && flag());
export const confirmedInstalled = () => related;
export const plan = () => installPlan(device(), appsConfig(), { shell: inShell(), standalone: standalone(), installed: installedHere(), canPrompt: !!saved.prompt });

// <html data-app>: the page runs inside an app, so the Download buttons in the menus step aside (css/install.css)
function mark() { document.documentElement.toggleAttribute('data-app', inShell() || standalone()); }

// Opens the browser's own install dialog. → 'accepted' | 'dismissed' | 'unavailable'. A prompt works only once.
export async function askBrowser() {
  const e = saved.prompt; if (!e) return 'unavailable';
  saved.prompt = null;
  try { await e.prompt(); return (await e.userChoice)?.outcome === 'accepted' ? 'accepted' : 'dismissed'; } catch { return 'unavailable'; } finally { emit(); }
}

export function startInstall() {
  mark();
  // started from the "Open app" link (web+mateo:, see the manifest): back to the plain address
  if (/[?&]open=web(%2B|\+)mateo/i.test(location.search)) history.replaceState(null, '', location.pathname);
  // a new offer from the browser means Mateo is not installed (any more)
  addEventListener('mateo:installprompt', () => { related = false; flag(false); emit(); });
  if (saved.prompt) flag(false);
  addEventListener('appinstalled', () => { saved.prompt = null; flag(true); emit(); dispatchEvent(new Event('mateo:installed')); });
  if (standalone() && !inShell()) flag(true);
  const ask = () => navigator.getInstalledRelatedApps?.().then((l) => { if (l.length && !related) { related = true; flag(true); emit(); } }).catch(() => {});
  if (window.top === window) ask();
}
