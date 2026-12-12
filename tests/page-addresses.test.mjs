// Real page addresses for search engines: /uz/play, /ru/learn/<lesson>, ... all open the one-page app, the old
// #/page addresses map onto them, and sitemap.xml lists every public page with its language versions.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startServer, newDataDir, removeDir, client } from './lib/server.mjs';
import { pageUrl, appPath, urlLanguage } from '../js/url.js';
import { LESSONS } from '../js/data/lessons.js';

const root = new URL('..', import.meta.url);
let dir, srv;
before(async () => { dir = newDataDir(); srv = await startServer(dir); });
after(async () => { await srv?.stop?.(); removeDir(dir); });

test('language addresses are served as the app page, files and the API are not', async () => {
  const c = client(srv.base);
  for (const p of ['/uz/', '/uz', '/ru/learn/b-board', '/en/play/computer', '/uz/friends?tab=requests']) {
    const r = await c.get(p);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get('content-type'), /text\/html/, p);
    assert.match(r.text, /<base href="\/">/, p);
  }
  assert.match((await c.get('/js/url.js')).headers.get('content-type'), /javascript/);
  assert.equal((await c.get('/api/health')).status, 200);
  assert.equal((await c.get('/uzbek')).status, 404, 'only the exact language prefixes are pages');
  const robots = await c.get('/robots.txt');
  assert.match(robots.text, /Sitemap: https:\/\/www\.mateo\.uz\/sitemap\.xml/);
  assert.match((await c.get('/sitemap.xml')).headers.get('content-type'), /xml/);
});

test('addresses: language prefix, home page, old #/ links', () => {
  assert.equal(pageUrl('/play/online', 'uz'), '/uz/play/online');
  assert.equal(pageUrl('/home', 'ru'), '/ru/');
  assert.equal(pageUrl('/', 'en'), '/en/');
  assert.equal(pageUrl('#/learn/b-board', 'uz'), '/uz/learn/b-board');
  assert.equal(pageUrl('/friends?tab=requests', 'uz'), '/uz/friends?tab=requests');
  assert.equal(appPath({ pathname: '/ru/learn/b-board', search: '' }), '/learn/b-board');
  assert.equal(appPath({ pathname: '/uz', search: '' }), '/');
  assert.equal(appPath({ pathname: '/index.html', search: '' }), '/');
  assert.equal(appPath({ pathname: '/uz/friends', search: '?tab=online' }), '/friends?tab=online');
  assert.equal(urlLanguage('/ru/play'), 'ru');
  assert.equal(urlLanguage('/'), null);
  assert.equal(urlLanguage('/uzbek'), null);
});

test('the sitemap lists every lesson in every language, with language links', () => {
  const xml = readFileSync(new URL('sitemap.xml', root), 'utf8');
  for (const l of LESSONS) for (const lang of ['uz', 'ru', 'en']) assert.ok(xml.includes(`<loc>https://www.mateo.uz/${lang}/learn/${l.id}</loc>`), `${lang} ${l.id}`);
  assert.ok(xml.includes('hreflang="x-default" href="https://www.mateo.uz/"'));
  assert.ok(!/\/(game|friends|settings|profile|welcome|test)\b/.test(xml), 'personal pages are not listed');
});

test('Vercel serves the language addresses as the app page', () => {
  const v = JSON.parse(readFileSync(new URL('vercel.json', root), 'utf8'));
  const dest = (src) => v.rewrites.find((r) => r.source === src)?.destination;
  assert.equal(dest('/(uz|ru|en)'), '/index.html');
  assert.equal(dest('/(uz|ru|en)/(.*)'), '/index.html');
  assert.equal(v.rewrites[0].source, '/api/(.*)', 'the API rewrite stays first');
});
