// The Download system: the right method for every device, store links only for apps that are really published, the
// administrator's configuration, the web app's own requirements, and the QR code.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { detectDevice, installPlan, manualGuide, storeOf, publishedApp, DEFAULT_APPS, PLATFORMS } from '../js/install/device.js';
import { qrMatrix, qrSvg } from '../js/install/qr.js';
import { storePageStatus } from '../server/store-check.mjs';
import { startServer, newDataDir, removeDir, client } from './lib/server.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const KIT = 'AppleWebKit/537.36 (KHTML, like Gecko)', APPLE = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';
const UA = {
  iphone: `Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) ${APPLE} Version/17.5 Mobile/15E148 Safari/604.1`,
  iphone26: `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) ${APPLE} Version/26.0 Mobile/15E148 Safari/604.1`,
  iphoneChrome: `Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) ${APPLE} CriOS/140.0.0.0 Mobile/15E148 Safari/604.1`,
  iphoneTelegram: `Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) ${APPLE} Mobile/15E148`,
  mac: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${APPLE} Version/26.0 Safari/605.1.15`,
  macOld: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${APPLE} Version/16.6 Safari/605.1.15`,
  android: `Mozilla/5.0 (Linux; Android 10; K) ${KIT} Chrome/143.0.0.0 Mobile Safari/537.36`,
  tablet: `Mozilla/5.0 (Linux; Android 14; SM-X700) ${KIT} Chrome/143.0.0.0 Safari/537.36`,
  webview: `Mozilla/5.0 (Linux; Android 14; SM-A515F; wv) ${KIT} Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36`,
  samsung: `Mozilla/5.0 (Linux; Android 10; K) ${KIT} SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`,
  yandex: `Mozilla/5.0 (Linux; arm_64; Android 14; SM-A515F) ${KIT} Chrome/140.0.0.0 YaBrowser/25.8.0 Mobile Safari/537.36`,
  edge: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${KIT} Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0`,
  winFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0',
  linux: `Mozilla/5.0 (X11; Linux x86_64) ${KIT} Chrome/143.0.0.0 Safari/537.36`,
  linuxFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0',
  chromebook: `Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${KIT} Chrome/143.0.0.0 Safari/537.36`,
};
const dev = (k, x = {}) => detectDevice({ ua: UA[k], ...x });
const PLAY = 'https://play.google.com/store/apps/details?id=uz.mateo.app', APPSTORE = 'https://apps.apple.com/uz/app/mateo/id1234567890';
const withApps = (x) => ({ ...structuredClone(DEFAULT_APPS), ...x });

test('every device is recognised and gets instructions for its own browser', () => {
  for (const [k, os, form, guide, x] of [
    ['iphone', 'ios', 'phone', 'iphone'], ['iphone26', 'ios', 'phone', 'iphone-26'], ['iphoneChrome', 'ios', 'phone', 'open-in-safari'], ['iphoneTelegram', 'ios', 'phone', 'open-in-safari'],
    ['mac', 'ios', 'tablet', 'ipad', { touch: 5 }], ['mac', 'macos', 'desktop', 'mac-safari'], ['macOld', 'macos', 'desktop', 'open-in-chrome-desktop'],
    ['android', 'android', 'phone', 'android-chrome'], ['tablet', 'android', 'tablet', 'android-chrome'], ['linux', 'android', 'tablet', 'android-chrome', { touch: 5, coarse: true }],
    ['webview', 'android', 'phone', 'open-in-chrome'], ['samsung', 'android', 'phone', 'android-samsung'], ['yandex', 'android', 'phone', 'android-other'],
    ['edge', 'windows', 'desktop', 'desktop-edge'], ['winFirefox', 'windows', 'desktop', 'windows-firefox'], ['linux', 'linux', 'desktop', 'desktop-chrome'],
    ['linuxFirefox', 'linux', 'desktop', 'open-in-chrome-desktop'], ['chromebook', 'chromeos', 'desktop', 'desktop-chrome'],
  ]) { const d = dev(k, x); assert.deepEqual([d.os, d.form, manualGuide(d)], [os, form, guide], k); }
  const ui = read('js/ui/install.js');
  for (const k of Object.keys(UA)) assert.ok(new RegExp(`['\\s]${manualGuide(dev(k))}'?: \\(\\) =>`).test(ui), 'steps written for ' + manualGuide(dev(k)));
});

test('today: the web app everywhere, never a store; published: the store first on its own platform only', () => {
  for (const k of Object.keys(UA)) { const p = installPlan(dev(k), DEFAULT_APPS); assert.equal(p.main.kind, 'pwa', k); assert.equal(p.alt, null); }
  assert.equal(installPlan(dev('android'), DEFAULT_APPS, { canPrompt: true }).main.how, 'prompt');
  const apps = withApps({ android: { published: true, url: PLAY } });
  const a = installPlan(dev('android'), apps, { canPrompt: true });
  assert.deepEqual([a.main.kind, a.main.store, a.main.url, a.alt.kind], ['store', 'Google Play', PLAY, 'pwa'], 'the web app stays as the alternative');
  assert.equal(installPlan(dev('iphone26'), apps).main.kind, 'pwa'); assert.equal(installPlan(dev('edge'), apps).main.kind, 'pwa');
  assert.equal(installPlan(dev('mac', { touch: 5 }), withApps({ ios: { published: true, url: APPSTORE } })).main.store, 'App Store', 'iPad');
  assert.equal(installPlan(dev('iphoneTelegram'), withApps({ ios: { published: true, url: APPSTORE } })).alt, null, 'no detour through another browser next to a store');
  // an address without "published", or "published" without a real address, offers nothing
  for (const x of [{ published: false, url: PLAY }, { published: true, url: '' }, { published: true, url: 'https://example.com/app' }]) assert.equal(publishedApp(withApps({ android: x }), 'android'), null);
  assert.equal(installPlan(dev('android'), withApps({ pwa: { enabled: false } })).main.kind, 'browser');
  for (const [x, s] of [[{ shell: true, standalone: true }, 'native'], [{ standalone: true, installed: true }, 'running'], [{ installed: true }, 'installed'], [{}, 'offer']]) assert.equal(installPlan(dev('android'), DEFAULT_APPS, x).state, s);
});

test('store addresses: only app pages of the real stores', () => {
  assert.equal(storeOf('android', PLAY), 'Google Play'); assert.equal(storeOf('ios', APPSTORE), 'App Store');
  assert.equal(storeOf('windows', 'https://apps.microsoft.com/detail/9nblggh4nns1'), 'Microsoft Store'); assert.equal(storeOf('linux', 'https://flathub.org/apps/uz.mateo.app'), 'Flathub');
  for (const [p, u] of [['android', 'http://play.google.com/store/apps/details?id=uz.mateo.app'], ['android', 'https://play.google.com/store/apps/details'], ['android', 'https://play.google.com.evil.com/store/apps/details?id=a.b'],
    ['android', APPSTORE], ['ios', 'https://apps.apple.com/uz/app/mateo'], ['ios', PLAY], ['ios', 'https://a@apps.apple.com/app/id1234567890'], ['windows', 'javascript:alert(1)'], ['macos', 'https://github.com/x/y'], ['linux', '#'], ['nope', PLAY]]) assert.equal(storeOf(p, u), null, `${p} ${u}`);
});

test('the store page is asked: missing and unreachable are told apart, redirects are not followed', async () => {
  const f = (status) => async (u, o) => { assert.equal(o.redirect, 'manual'); return { status }; };
  assert.equal(await storePageStatus(PLAY, { fetchFn: f(200) }), 'ok'); assert.equal(await storePageStatus(PLAY, { fetchFn: f(404) }), 'missing'); assert.equal(await storePageStatus(PLAY, { fetchFn: f(503) }), 'unreachable');
  assert.equal(await storePageStatus(PLAY, { fetchFn: async () => { throw new Error('offline'); } }), 'unreachable');
});

test('the web app meets the install requirements, and keeps the identity of copies already installed', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.id, '/index.html', 'the id browsers derived before from start_url: installed copies stay the same app');
  assert.equal(new URL(m.start_url, 'https://x.y/').pathname, '/index.html'); assert.equal(m.display, 'standalone');
  for (const s of ['192x192', '512x512']) assert.ok(m.icons.some((i) => i.sizes === s && i.type === 'image/png'));
  for (const i of [...m.icons, ...m.screenshots, ...m.shortcuts.flatMap((s) => s.icons)]) {
    assert.ok(existsSync(new URL('../' + i.src, import.meta.url)), i.src);
    if (i.type === 'image/png') { const b = readFileSync(new URL('../' + i.src, import.meta.url)); assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, i.sizes, i.src); }
  }
  assert.deepEqual(m.related_applications, [{ platform: 'webapp', url: 'https://www.mateo.uz/manifest.webmanifest', id: 'https://www.mateo.uz/index.html' }], 'no store app is named before one exists');
  assert.equal(m.prefer_related_applications, false);
  const pre = JSON.parse(read('precache.json')).files;
  for (const f of ['js/ui/install.js', 'js/views/download.js', 'js/install/qr.js', 'js/install/device.js', 'css/install.css', 'css/install-window.css']) assert.ok(pre.includes(f), f + ' works offline');
});

test('one component, no invented progress, no store links in the code, motion that steps aside', () => {
  const ui = read('js/ui/install.js'), app = read('js/app.js'), css = read('css/install.css') + read('css/install-window.css');
  assert.match(read('js/views/download.js'), /mountInstaller\(root\.querySelector\('\.ins-page'\)\)/);
  assert.doesNotMatch(ui, /<progress|role="progressbar"|\d+\s?%/, 'the browser reports no percentage, so none is shown');
  for (const f of ['js/ui/install.js', 'js/app.js', 'js/install/state.js', 'index.html']) assert.doesNotMatch(read(f), /play\.google\.com|apps\.apple\.com/, f);
  assert.equal((app.match(/\$\{downloadLink\(/g) || []).length, 3, 'menu (also the phone drawer), top bar and footer');
  assert.match(read('index.html'), /addEventListener\('beforeinstallprompt'/);
  const names = [...css.matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1]);
  assert.equal(new Set(names).size, names.length); assert.ok(names.length >= 18);
  assert.equal((css.match(/@media \(prefers-reduced-motion: reduce\)/g) || []).length, 2);
  for (const l of ['desktop', 'tablet', 'phone']) assert.match(css, new RegExp(`\\.modal\\.ins-dlg\\[data-layout='${l}'\\] \\{[^}]*animation: ins-`), l + ' opens in its own way');
  const upd = read('js/install/updates.js');
  assert.match(upd, /BUSY\.has/); assert.equal((upd.match(/location\.reload/g) || []).length, 1, 'only the button loads the new version');
});

test('QR code: size, finder patterns and quiet zone; too long is refused', () => {
  const g = qrMatrix('https://www.mateo.uz/uz/download');
  assert.equal(g.length, 29);
  for (const [x, y] of [[0, 0], [22, 0], [0, 22]]) for (let i = 0; i < 7; i++) { assert.ok(g[y][x + i] && g[y + 6][x + i] && g[y + i][x] && g[y + i][x + 6]); assert.ok(g[y + 3][x + 3]); }
  assert.match(qrSvg('https://www.mateo.uz/uz/download', 'a"<b'), /viewBox="0 0 37 37" role="img" aria-label="ab"/);
  assert.throws(() => qrMatrix('x'.repeat(107)));
});

let dir, srv, store, admin;
before(async () => {
  store = createServer((q, r) => { const u = new URL(q.url, 'http://x').searchParams.get('u'); r.writeHead(u.includes('missing') ? 404 : u.includes('down') ? 500 : 200).end(); });
  await new Promise((r) => store.listen(0, '127.0.0.1', r));
  dir = newDataDir(); srv = await startServer(dir, { ROOKERY_STORE_CHECK_URL: `http://127.0.0.1:${store.address().port}/` });
  admin = client(srv.base); assert.equal((await admin.login()).status, 200);
});
after(async () => { await srv?.stop(); store?.close(); removeDir(dir); });

test('administrators publish an app with its real address only; visitors get the change at once', async () => {
  const anon = client(srv.base), pub = async () => (await anon.get('/api/public/content')).json.settings.apps;
  assert.deepEqual(await pub(), DEFAULT_APPS, 'nothing is published to begin with');
  const save = (apps) => admin.put('/api/admin/settings', { apps });
  for (const [x, why] of [[{ published: true, url: '' }, /Add the store address/], [{ published: true, url: 'https://example.com/x' }, /not the address/], [{ published: false, url: 'soon' }, /not the address/],
    [{ published: true, url: PLAY + '.missing' }, /no public app/], [{ published: true, url: PLAY + '.down' }, /could not be checked/], [{ published: true, url: PLAY, extra: 1 }, /Unknown field/]]) {
    const r = await save(withApps({ android: x })); assert.equal(r.status, 400, JSON.stringify(x)); assert.match(r.text, why);
  }
  assert.deepEqual(await pub(), DEFAULT_APPS);
  const notes = structuredClone(DEFAULT_APPS.notes); notes.android.uz = 'Android 9 va undan yangi <b>'; const steps = structuredClone(DEFAULT_APPS.steps); steps.ios.en = 'One\nTwo';
  const ok = await save(withApps({ android: { published: true, url: PLAY }, notes, steps })); assert.equal(ok.status, 200, ok.text);
  const now = await pub();
  assert.deepEqual(now.android, { published: true, url: PLAY }); assert.equal(now.notes.android.uz, 'Android 9 va undan yangi b'); assert.equal(now.steps.ios.en, 'One\nTwo');
  assert.equal((await admin.put('/api/admin/settings', { uploads: { avatarMaxMB: 4 } })).status, 200); assert.deepEqual((await pub()).android, now.android, 'other settings leave it alone');
  assert.equal((await anon.put('/api/admin/settings', { apps: DEFAULT_APPS })).status, 401);
  assert.equal((await save(DEFAULT_APPS)).status, 200); assert.deepEqual(await pub(), DEFAULT_APPS);
  assert.deepEqual(PLATFORMS, ['android', 'ios', 'windows', 'macos', 'linux']);
});

test('/download is a real page in every language and in the sitemap', async () => {
  for (const l of ['uz', 'ru', 'en']) { assert.equal((await client(srv.base).get(`/${l}/download`)).status, 200); assert.ok(read('sitemap.xml').includes(`/${l}/download<`)); }
});
