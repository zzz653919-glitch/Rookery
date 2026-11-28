// Test helper: boots the real Rookery server on a free port with a throw-away data directory.
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { startGoogleMock, ADMIN_EMAIL } from './google-mock.mjs';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..', '..');
export { ADMIN_EMAIL };
// One mock Google provider per test process; every test server is configured to sign administrators in through it.
let mockP = null;
export const googleMock = () => (mockP ??= startGoogleMock());
const NODE = ['--disable-warning=ExperimentalWarning'];

// ROOKERY_TEST_DB=libsql runs the whole suite against the libSQL (Turso) back end, using a local libSQL file as the server.
const dbEnv = (dataDir) => (process.env.ROOKERY_TEST_DB === 'libsql' ? { TURSO_DATABASE_URL: `file:${join(dataDir, 'turso.db')}` } : {});
export const freePort = () => new Promise((resolve) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
export const newDataDir = () => mkdtempSync(join(tmpdir(), 'rookery-test-'));
export const removeDir = (d) => rmSync(d, { recursive: true, force: true });

export function cli(dataDir, args, { env = {} } = {}) {
  return spawnSync(process.execPath, [...NODE, join(ROOT, 'server/cli.mjs'), ...args], { env: { ...process.env, ROOKERY_DATA_DIR: dataDir, ...dbEnv(dataDir), ...env }, encoding: 'utf8' });
}

export async function startServer(dataDir, env = {}) {
  const port = await freePort();
  const google = (await googleMock()).env;
  const procEnv = { ...process.env, ROOKERY_DATA_DIR: dataDir, ROOKERY_REGISTER_PER_HOUR: '1000', ROOKERY_WORLD_OFFLINE: '1', ...dbEnv(dataDir), ...google, ...env };
  for (const [k, v] of Object.entries(procEnv)) if (v === undefined) delete procEnv[k]; // env: { ADMIN_EMAIL: undefined } removes a variable
  const proc = spawn(process.execPath, [...NODE, join(ROOT, 'server/index.mjs'), '--port', String(port)], { env: procEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; }); proc.stderr.on('data', (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 99) throw new Error('server did not start:\n' + log);
  }
  return { base, port, proc, log: () => log, stop: () => new Promise((res) => { proc.once('exit', res); proc.kill('SIGTERM'); setTimeout(() => proc.kill('SIGKILL'), 3000).unref(); }) };
}

// A tiny cookie-aware API client.
export function client(base) {
  const c = { cookie: '', csrf: '' };
  async function call(method, path, { body, raw, headers = {}, csrf = true, noCookie = false } = {}) {
    const h = { ...headers };
    if (c.cookie && !noCookie) h.cookie = c.cookie;
    if (csrf && c.csrf && method !== 'GET') h['x-csrf-token'] = c.csrf;
    let payload;
    if (raw !== undefined) payload = raw; else if (body !== undefined) { payload = JSON.stringify(body); h['content-type'] = 'application/json'; }
    const res = await fetch(base + path, { method, headers: h, body: payload, redirect: 'manual' });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    const set = res.headers.get('set-cookie');
    return { status: res.status, json, text, headers: res.headers, setCookie: set };
  }
  c.get = (p, o) => call('GET', p, o); c.post = (p, body, o) => call('POST', p, { body, ...o }); c.put = (p, body, o) => call('PUT', p, { body, ...o }); c.del = (p, o) => call('DELETE', p, o); c.call = call;
  // Signs in through the real Google flow against the mock provider:
  //   GET /api/admin/oauth/google/start → mock /authorize (identity = email) → GET callback with the state cookie.
  // Returns { status: 200 | 403 | 302…, location, setCookies, json } — 200 only when an admin session was created.
  c.login = async (email = ADMIN_EMAIL, mock = {}, { stateCookie: forcedState, tamper } = {}) => {
    const start = await fetch(base + '/api/admin/oauth/google/start', { redirect: 'manual', headers: c.cookie ? { cookie: c.cookie } : {} });
    const startLoc = start.headers.get('location') || '';
    if (start.status !== 302 || !startLoc.includes('/authorize')) return { status: start.status, location: startLoc, setCookies: start.headers.getSetCookie(), json: null };
    const stateCookie = forcedState ?? start.headers.getSetCookie().find((x) => x.startsWith('rk_oauth='))?.split(';')[0];
    const auth = new URL(startLoc);
    auth.searchParams.set('mock_email', email);
    for (const [k, v] of Object.entries(mock)) auth.searchParams.set('mock_' + k, String(v));
    const g = await fetch(auth, { redirect: 'manual' });
    let cb = g.headers.get('location');
    if (tamper) cb = tamper(cb);
    const cookies = [stateCookie, c.cookie].filter(Boolean).join('; ');
    const r = await fetch(cb, { redirect: 'manual', headers: cookies ? { cookie: cookies } : {} });
    const setCookies = r.headers.getSetCookie();
    const location = r.headers.get('location') || '';
    const adminCookie = setCookies.find((x) => x.startsWith('rk_admin=') && !x.startsWith('rk_admin=;'));
    if (adminCookie) {
      c.cookie = adminCookie.split(';')[0];
      const s = await call('GET', '/api/admin/session');
      c.csrf = s.json.csrf;
      return { status: 200, location, setCookies, setCookie: adminCookie, json: s.json, callback: r };
    }
    if (setCookies.some((x) => x.startsWith('rk_admin=;'))) c.cookie = '';
    return { status: /auth=denied/.test(location) ? 403 : r.status, location, setCookies, json: null, callback: r };
  };
  return c;
}

// Browser tests (Playwright): signs in on the real /admin/ page by clicking "Sign in with Google"; the mock provider
// answers as `email`. Resolves once the admin panel (or, for a refused account, the sign-in page) has loaded again.
export async function adminSignIn(page, base, email = ADMIN_EMAIL) {
  const mock = await googleMock();
  const pattern = mock.base + '/authorize**';
  await page.route(pattern, (route) => { const u = new URL(route.request().url()); u.searchParams.set('mock_email', email); return route.continue({ url: u.toString() }); });
  try {
    if (!new URL(page.url() || 'about:blank', base).pathname.startsWith('/admin')) await page.goto(base + '/admin/');
    await page.waitForSelector('.google-btn');
    await Promise.all([page.waitForResponse((r) => r.url().includes('/api/admin/oauth/google/callback'), { timeout: 10000 }), page.click('.google-btn')]);
    await page.waitForLoadState('load');
    await page.waitForSelector(email.toLowerCase() === ADMIN_EMAIL ? '.shell' : '.login-card .notice', { timeout: 10000 });
  } finally { await page.unroute(pattern); }
}
