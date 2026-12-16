// Mateo for Windows, macOS and Linux.
//
// The desktop app is a window onto the real Mateo site (https://www.mateo.uz): the same server, database, accounts,
// games, settings and admin checks as the browser. Nothing is copied or stored here except the window size and the
// site's own cookies and offline cache (Electron keeps them in the app's profile, like a browser would).
// The page gets no Node.js access: contextIsolation + sandbox, and a tiny preload that only says "this is the app".
'use strict';
const { app, BrowserWindow, Menu, shell, session, ipcMain, nativeTheme } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

// MATEO_URL lets a developer point the app at a local server (http://localhost:5173); a packaged build always uses mateo.uz.
const SITE = new URL(app.isPackaged ? 'https://www.mateo.uz' : (process.env.MATEO_URL || 'https://www.mateo.uz'));
const HOSTS = new Set([SITE.host, 'mateo.uz', 'www.mateo.uz']);
const PROTOCOL = 'mateo'; // mateo://play/online -> https://www.mateo.uz/uz/play/online
const LANGS = ['uz', 'ru', 'en'];

const isSite = (u) => { try { const x = new URL(u); return HOSTS.has(x.host) && (x.protocol === 'https:' || (!app.isPackaged && x.protocol === 'http:')); } catch { return false; } };
const isWeb = (u) => { try { return ['https:', 'http:', 'mailto:'].includes(new URL(u).protocol); } catch { return false; } };

function lang() {
  const l = (app.getPreferredSystemLanguages?.()[0] || app.getLocale() || 'uz').slice(0, 2).toLowerCase();
  return LANGS.includes(l) ? l : 'uz';
}

// mateo://… and https://mateo.uz/… links (from the browser, a notification or the OS) open inside the app
function siteUrlFor(link) {
  try {
    const u = new URL(link);
    if (u.protocol === `${PROTOCOL}:`) {
      const p = `${u.host}${u.pathname}`.replace(/^\/+|\/+$/g, '');
      const withLang = LANGS.includes(p.split('/')[0]) ? p : `${lang()}/${p}`;
      return new URL(`/${withLang}${u.search}${u.hash}`, SITE).href;
    }
    if (isSite(link)) return new URL(u.pathname + u.search + u.hash, SITE).href;
  } catch { /* not a link we understand */ }
  return null;
}

// ---------------------------------------------------------------- window size, kept between runs
const stateFile = () => path.join(app.getPath('userData'), 'window.json');
function readState() { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return {}; } }
function saveState(win) {
  if (win.isDestroyed()) return;
  const s = { ...win.getNormalBounds(), maximized: win.isMaximized(), fullscreen: win.isFullScreen() };
  try { fs.writeFileSync(stateFile(), JSON.stringify(s)); } catch { /* not important */ }
}

let win = null;
let pendingLink = process.argv.find((a) => a.startsWith(`${PROTOCOL}://`)) || null;

function createWindow() {
  const st = readState();
  win = new BrowserWindow({
    width: st.width || 1280, height: st.height || 820, x: st.x, y: st.y, minWidth: 360, minHeight: 560,
    title: 'Mateo', backgroundColor: '#0c1311', show: false, autoHideMenuBar: process.platform !== 'darwin',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false,
      spellcheck: false, backgroundThrottling: true, // a hidden window does not keep animating (battery)
    },
  });
  if (st.maximized) win.maximize();
  if (st.fullscreen) win.setFullScreen(true);
  win.once('ready-to-show', () => win.show());
  for (const ev of ['resize', 'move', 'close']) win.on(ev, () => saveState(win));
  win.on('closed', () => { win = null; });

  const wc = win.webContents;
  // only Mateo pages load in the window; everything else opens in the system browser
  wc.setWindowOpenHandler(({ url }) => {
    if (isSite(url)) { wc.loadURL(url); return { action: 'deny' }; }
    if (isWeb(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => { if (!isSite(url) && !url.startsWith('file:')) { e.preventDefault(); if (isWeb(url)) shell.openExternal(url); } });
  wc.on('will-attach-webview', (e) => e.preventDefault());
  // first start without internet (later starts are served by the site's own offline cache)
  wc.on('did-fail-load', (_e, code, _desc, url, isMain) => {
    if (isMain && code !== -3 /* aborted */ && isSite(url)) win.loadFile(path.join(__dirname, 'offline.html'), { query: { to: url } });
  });

  win.loadURL(siteUrlFor(pendingLink || '') || new URL(`/${lang()}`, SITE).href);
  pendingLink = null;
}

function openLink(link) {
  const to = siteUrlFor(link);
  if (!to) return;
  if (!win) { pendingLink = link; return; }
  if (win.isMinimized()) win.restore();
  win.focus();
  win.loadURL(to);
}

// ---------------------------------------------------------------- menu and keyboard shortcuts
function go(p) { if (win) win.loadURL(new URL(`/${lang()}/${p}`.replace(/\/$/, ''), SITE).href); }
function buildMenu() {
  const mac = process.platform === 'darwin';
  const nav = [
    { label: 'Home', accelerator: 'CmdOrCtrl+1', click: () => go('') },
    { label: 'Play', accelerator: 'CmdOrCtrl+2', click: () => go('play') },
    { label: 'Puzzles', accelerator: 'CmdOrCtrl+3', click: () => go('puzzles') },
    { label: 'Learn', accelerator: 'CmdOrCtrl+4', click: () => go('learn') },
    { label: 'Watch', accelerator: 'CmdOrCtrl+5', click: () => go('watch') },
    { label: 'Friends', accelerator: 'CmdOrCtrl+6', click: () => go('friends') },
    { type: 'separator' },
    { label: 'Play online', accelerator: 'CmdOrCtrl+Shift+O', click: () => go('play/online') },
    { label: 'Play the computer', accelerator: 'CmdOrCtrl+Shift+C', click: () => go('play/computer') },
    { type: 'separator' },
    { label: 'Back', accelerator: mac ? 'Cmd+[' : 'Alt+Left', click: () => win?.webContents.navigationHistory.goBack() },
    { label: 'Forward', accelerator: mac ? 'Cmd+]' : 'Alt+Right', click: () => win?.webContents.navigationHistory.goForward() },
  ];
  const template = [
    ...(mac ? [{ role: 'appMenu', submenu: [{ role: 'about' }, { type: 'separator' }, { label: 'Settings…', accelerator: 'Cmd+,', click: () => go('settings') }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: mac ? 'File' : 'Mateo', submenu: [...(mac ? [] : [{ label: 'Settings', accelerator: 'Ctrl+,', click: () => go('settings') }, { type: 'separator' }]), mac ? { role: 'close' } : { role: 'quit' }] },
    { role: 'editMenu' },
    { label: 'Go', submenu: nav },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'forceReload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [{ label: 'mateo.uz', click: () => shell.openExternal(SITE.origin) }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------- permissions: only what Mateo uses, only for Mateo
function lockDownSession() {
  const ses = session.defaultSession;
  const allowed = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen']);
  ses.setPermissionRequestHandler((wc, permission, cb) => cb(allowed.has(permission) && isSite(wc.getURL())));
  ses.setPermissionCheckHandler((wc, permission) => allowed.has(permission) && !!wc && isSite(wc.getURL()));
  // the site already sends its own security headers; downloads (PGN files) go to the Downloads folder as usual
}

// ---------------------------------------------------------------- updates
// Only for signed, packaged builds with a configured update feed (see README). An update is downloaded in the
// background, its signature is checked by electron-updater, and it is installed when the user quits the app.
function checkForUpdates() {
  if (!app.isPackaged || process.env.MATEO_NO_UPDATES) return;
  let updater;
  try { ({ autoUpdater: updater } = require('electron-updater')); } catch { return; }
  updater.autoInstallOnAppQuit = true;
  updater.on('error', () => { /* offline or no feed: try again next start */ });
  updater.checkForUpdatesAndNotify().catch(() => {});
}

// ---------------------------------------------------------------- start
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => { const link = argv.find((a) => a.startsWith(`${PROTOCOL}://`)); if (link) openLink(link); else if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('open-url', (e, link) => { e.preventDefault(); openLink(link); }); // macOS
  if (process.defaultApp) app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1] || '.')]);
  else app.setAsDefaultProtocolClient(PROTOCOL);

  ipcMain.handle('mateo:retry', (_e, to) => { if (win && isSite(to)) win.loadURL(to); });
  nativeTheme.themeSource = 'system';

  app.whenReady().then(() => {
    // tells the server this is the desktop app (it names the device in Settings → Signed-in devices; it grants nothing)
    session.defaultSession.setUserAgent(`${session.defaultSession.getUserAgent()} MateoApp/${app.getVersion()} (desktop)`);
    lockDownSession();
    buildMenu();
    createWindow();
    checkForUpdates();
    app.on('activate', () => { if (!win) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
