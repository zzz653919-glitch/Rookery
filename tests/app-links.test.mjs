// The app-link files that let https://www.mateo.uz links open the Android / iOS app: empty until configured,
// filled from the environment, and never built from malformed values.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, newDataDir, removeDir } from './lib/server.mjs';

const PRINT = Array.from({ length: 32 }, (_, i) => (i * 7 % 256).toString(16).padStart(2, '0').toUpperCase()).join(':');
const json = async (base, path) => { const r = await fetch(base + path); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /application\/json/); return r.json(); };

async function withServer(env, fn) {
  const dir = newDataDir();
  const srv = await startServer(dir, env);
  try { await fn(srv.base); } finally { await srv.stop(); removeDir(dir); }
}

test('app-link files are empty until the app is configured', () => withServer({ ANDROID_CERT_SHA256: '', APPLE_TEAM_ID: '' }, async (base) => {
  assert.deepEqual(await json(base, '/.well-known/assetlinks.json'), []);
  assert.deepEqual(await json(base, '/.well-known/apple-app-site-association'), { applinks: { details: [] } });
  assert.equal((await fetch(base + '/.well-known/other.json')).status, 404);
}));

test('app-link files name the app and its signing certificate', () => withServer({ ANDROID_CERT_SHA256: `${PRINT.toLowerCase()}, not-a-print`, APPLE_TEAM_ID: 'AB12CD34EF' }, async (base) => {
  const a = await json(base, '/.well-known/assetlinks.json');
  assert.equal(a[0].target.package_name, 'uz.mateo.app');
  assert.deepEqual(a[0].target.sha256_cert_fingerprints, [PRINT]);
  const i = await json(base, '/.well-known/apple-app-site-association');
  assert.deepEqual(i.applinks.details[0].appIDs, ['AB12CD34EF.uz.mateo.app']);
  assert.ok(i.applinks.details[0].components.some((c) => c['/'] === '/uz/*'));
}));

test('a malformed team id is ignored', () => withServer({ APPLE_TEAM_ID: 'bad"team' }, async (base) => {
  assert.deepEqual((await json(base, '/.well-known/apple-app-site-association')).applinks.details, []);
}));
