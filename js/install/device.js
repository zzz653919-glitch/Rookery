// Which device is this, and what is the right way to get Mateo on it? Pure functions without the page or the network,
// shared by the player site (js/install/state.js, js/ui/install.js), the server (server/validate.mjs) and the tests.
//
// Two different things are never mixed up:
//   store   a native app, published in an app store. Offered only when an administrator marked it as published with a
//           real store address (Admin → Settings → Apps and installation; the server checks that the page exists).
//   pwa     the website itself, installed as a web app by the browser. This is what exists today.

export const PLATFORMS = ['android', 'ios', 'windows', 'macos', 'linux'];
export const APP_LANGS = ['uz', 'ru', 'en'];
export const NOTE_GROUPS = ['android', 'ios', 'desktop'];
const texts = () => Object.fromEntries(APP_LANGS.map((l) => [l, '']));
// Factory configuration: only the web app. Publishing a native app = `published: true` + its store address.
export const DEFAULT_APPS = {
  pwa: { enabled: true },
  ...Object.fromEntries(PLATFORMS.map((p) => [p, { published: false, url: '' }])),
  notes: Object.fromEntries(NOTE_GROUPS.map((g) => [g, texts()])),   // an extra message shown on these devices
  steps: Object.fromEntries(NOTE_GROUPS.map((g) => [g, texts()])),   // own instructions, one step per line, instead of the built-in ones
};

// ---- store addresses ---------------------------------------------------------------------------
const PKG = /^[a-zA-Z]\w*(\.[a-zA-Z]\w*)+$/;
const onGithub = (u) => u.hostname === 'github.com' && /^\/[\w.-]+\/[\w.-]+\/releases(\/|$)/.test(u.pathname);
const onSite = (u) => /^(www\.)?mateo\.uz$/.test(u.hostname) && u.pathname.length > 1;
const STORES = {
  android: [['Google Play', (u) => u.hostname === 'play.google.com' && u.pathname === '/store/apps/details' && PKG.test(u.searchParams.get('id') || '')]],
  ios: [['App Store', (u) => u.hostname === 'apps.apple.com' && /\/id\d{6,}\/?$/.test(u.pathname)]],
  windows: [['Microsoft Store', (u) => u.hostname === 'apps.microsoft.com' && /^\/(store\/)?detail\/\w+/.test(u.pathname)], ['GitHub', onGithub], ['mateo.uz', onSite]],
  macos: [['Mac App Store', (u) => u.hostname === 'apps.apple.com' && /\/id\d{6,}\/?$/.test(u.pathname)], ['GitHub', onGithub], ['mateo.uz', onSite]],
  linux: [['Snap Store', (u) => u.hostname === 'snapcraft.io' && u.pathname.length > 1], ['Flathub', (u) => u.hostname === 'flathub.org' && /\/apps\/./.test(u.pathname)], ['GitHub', onGithub], ['mateo.uz', onSite]],
};
// The store's name when the address really is an app page there, otherwise null.
export function storeOf(platform, url) {
  let u; try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  return (STORES[platform] || []).find(([, ok]) => ok(u))?.[0] || null;
}
// { url, store } of the published native app for this platform, or null. Checked again here, so that a stale or
// damaged copy of the configuration can never produce a broken button.
export function publishedApp(apps, platform) {
  const a = apps?.[platform];
  const store = a?.published === true && a.url ? storeOf(platform, a.url) : null;
  return store ? { url: a.url, store } : null;
}

// ---- device ------------------------------------------------------------------------------------
// env: { ua, touch (maxTouchPoints), coarse (the main pointer is a finger), brave }
export function detectDevice({ ua = '', touch = 0, coarse = false, brave = false } = {}) {
  const has = (re) => re.test(ua), num = (re) => { const m = re.exec(ua); return m ? +m[1] : 0; };
  let os = 'other', form = 'desktop';
  if (has(/iPhone|iPod/)) { os = 'ios'; form = 'phone'; }
  else if (has(/iPad/) || (has(/Macintosh/) && touch > 1)) { os = 'ios'; form = 'tablet'; }       // iPadOS calls itself a Mac
  else if (has(/Android/)) { os = 'android'; form = has(/Mobile/) ? 'phone' : 'tablet'; }
  else if (has(/CrOS/)) os = 'chromeos';
  else if (has(/Windows/)) os = 'windows';
  else if (has(/Macintosh|Mac OS X/)) os = 'macos';
  else if (has(/Linux|X11/)) { if (touch >= 5 && coarse) { os = 'android'; form = 'tablet'; } else os = 'linux'; } // Android tablets ask for desktop pages

  let browser = 'other';
  const inApp = has(/FBAN|FBAV|FB_IAB|Instagram|Telegram|TikTok|musical_ly|BytedanceWebview|\bLine\//) || (os === 'android' && has(/; wv\)/)) || (os === 'ios' && !has(/Safari\//));
  if (inApp) browser = 'inapp';
  else if (has(/YaBrowser/)) browser = 'yandex';
  else if (has(/EdgiOS|EdgA|Edg\//)) browser = 'edge';
  else if (has(/SamsungBrowser/)) browser = 'samsung';
  else if (has(/OPR\/|OPT\/|OPiOS|Opera/)) browser = 'opera';
  else if (has(/FxiOS|Firefox\//)) browser = 'firefox';
  else if (brave) browser = 'brave';
  else if (has(/CriOS|Chrome\/|Chromium\//)) browser = 'chrome';
  else if (has(/Safari\//) && has(/Version\//)) browser = 'safari';
  const version = browser === 'safari' ? num(/Version\/(\d+)/) : browser === 'firefox' ? num(/(?:Firefox|FxiOS)\/(\d+)/) : num(/(?:Chrome|CriOS)\/(\d+)/);
  return { os, form, browser, version, platform: os === 'chromeos' ? 'linux' : PLATFORMS.includes(os) ? os : null, group: os === 'android' ? 'android' : os === 'ios' ? 'ios' : 'desktop' };
}

export const OS_NAME = { android: 'Android', ios: 'iOS', windows: 'Windows', macos: 'macOS', linux: 'Linux', chromeos: 'ChromeOS', other: '' };
export const osName = (d) => (d.os === 'ios' && d.form === 'tablet' ? 'iPadOS' : OS_NAME[d.os]);
export const BROWSER_NAME = { chrome: 'Chrome', edge: 'Edge', safari: 'Safari', firefox: 'Firefox', samsung: 'Samsung Internet', opera: 'Opera', yandex: 'Yandex Browser', brave: 'Brave', inapp: '', other: '' };

// How this browser installs a web app when it gives the page no install button of its own: the name of a set of
// instructions (js/ui/install.js), 'open-in-…' when another browser is needed, or null when nothing is known to work.
export function manualGuide(d) {
  if (d.os === 'ios') {
    if (d.browser !== 'safari') return 'open-in-safari';
    return d.form === 'tablet' ? 'ipad' : d.version >= 26 ? 'iphone-26' : 'iphone';
  }
  if (d.os === 'android') {
    if (d.browser === 'inapp') return 'open-in-chrome';
    return { chrome: 'android-chrome', samsung: 'android-samsung', firefox: 'android-firefox' }[d.browser] || 'android-other';
  }
  if (d.browser === 'chrome' || d.browser === 'brave') return 'desktop-chrome';
  if (d.browser === 'edge') return 'desktop-edge';
  if (d.os === 'macos' && d.browser === 'safari') return d.version >= 17 ? 'mac-safari' : 'open-in-chrome-desktop';
  if (d.os === 'windows' && d.browser === 'firefox' && d.version >= 143) return 'windows-firefox';
  return 'open-in-chrome-desktop';
}

// The one decision everything else follows.
//   app: { shell (inside a native Mateo app), standalone (running as the installed web app), installed (known to be
//          installed here), canPrompt (the browser offers its own install dialog) }
// → { state: 'native' | 'running' | 'installed' | 'offer', main, alt }, where main / alt are
//     { kind: 'store', url, store } | { kind: 'pwa', how: 'prompt' | 'guide', guide } | { kind: 'browser' }
export function installPlan(device, apps, app = {}) {
  const store = device.platform ? publishedApp(apps, device.platform) : null;
  const guide = manualGuide(device);
  const pwa = apps?.pwa?.enabled === false ? null : { kind: 'pwa', how: app.canPrompt ? 'prompt' : 'guide', guide };
  const main = store ? { kind: 'store', ...store } : pwa || { kind: 'browser' };
  // another browser is needed first: not worth offering next to a store app
  const alt = store && pwa && (pwa.how === 'prompt' || !guide.startsWith('open-in-')) ? pwa : null;
  const state = app.shell ? 'native' : app.standalone ? 'running' : app.installed ? 'installed' : 'offer';
  return { state, main, alt };
}
