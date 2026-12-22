// Server configuration. Everything is overridable with environment variables; no secrets live in the source.
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

export const ROOT = resolve(join(fileURLToPath(import.meta.url), '..', '..'));
const env = process.env;

export const config = {
  root: ROOT,
  port: +(env.PORT || 5173),
  host: env.HOST || '127.0.0.1',
  dataDir: resolve(env.ROOKERY_DATA_DIR || join(ROOT, 'data')),
  // Session lifetime: absolute maximum and idle timeout (minutes).
  sessionMaxMinutes: +(env.ROOKERY_SESSION_MAX_MINUTES || 8 * 60),
  sessionIdleMinutes: +(env.ROOKERY_SESSION_IDLE_MINUTES || 30),
  // Login throttling: failures allowed inside the window before the next attempt is refused.
  loginWindowMinutes: 15,
  loginMaxPerIp: +(env.ROOKERY_LOGIN_MAX_PER_IP || 10),
  loginMaxPerUser: +(env.ROOKERY_LOGIN_MAX_PER_USER || 5),
  oauthStartMax: +(env.ROOKERY_OAUTH_START_MAX || 20),       // Google sign-in starts per network address and 10 minutes
  // Only trust X-Forwarded-* when the server runs behind a reverse proxy you control.
  trustProxy: env.ROOKERY_TRUST_PROXY === '1',
  // Force the Secure cookie flag (automatic behind HTTPS proxies; set to 1 in production).
  secureCookies: env.ROOKERY_SECURE_COOKIES === '1',
  maxJsonBytes: 2 * 1024 * 1024,
  maxUploadBytes: 200 * 1024,
  eventRetentionDays: 180,
  registerPerHour: +(env.ROOKERY_REGISTER_PER_HOUR || 12),   // new accounts per network address and hour
};
// Turso / libSQL: set both to keep the data in the hosted database instead of data/rookery.db (also accepts file:… for tests).
config.tursoUrl = env.TURSO_DATABASE_URL || '';
config.tursoToken = env.TURSO_AUTH_TOKEN || '';
config.lichessUrl = (env.ROOKERY_LICHESS_URL || 'https://lichess.org').replace(/\/$/, '');
config.fideApiUrl = (env.ROOKERY_FIDE_API_URL || 'https://lichess.org/api/fide/player').replace(/\/$/, '');
config.wikiUrl = env.ROOKERY_WIKI_URL || ''; // e.g. http://127.0.0.1:9 in tests; empty = https://<lang>.wikipedia.org
config.worldAllowLocal = env.ROOKERY_WORLD_ALLOW_LOCAL === '1';
config.worldEnabled = env.ROOKERY_WORLD_OFFLINE !== '1';
// ---- Administrator sign-in (Google OpenID Connect) ----
// ADMIN_EMAIL is the ONE e-mail address allowed into /admin. Unset or invalid = nobody can sign in (fails closed).
export const normalizeEmail = (v) => {
  const s = String(v ?? '').trim().toLowerCase();
  return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : '';
};
config.adminEmail = normalizeEmail(env.ADMIN_EMAIL);
config.adminEmailInvalid = !!(env.ADMIN_EMAIL && !config.adminEmail);
// Google endpoints are fixed. Tests may point them at a local mock, but only together with ROOKERY_ALLOW_MOCK_OAUTH=1.
const mock = env.ROOKERY_ALLOW_MOCK_OAUTH === '1';
config.google = {
  clientId: env.GOOGLE_CLIENT_ID || '',
  clientSecret: env.GOOGLE_CLIENT_SECRET || '',
  redirectUri: env.GOOGLE_REDIRECT_URI || '',   // e.g. https://example.com/api/admin/oauth/google/callback (recommended in production)
  authUrl: (mock && env.ROOKERY_GOOGLE_AUTH_URL) || 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: (mock && env.ROOKERY_GOOGLE_TOKEN_URL) || 'https://oauth2.googleapis.com/token',
  jwksUrl: (mock && env.ROOKERY_GOOGLE_JWKS_URL) || 'https://www.googleapis.com/oauth2/v3/certs',
  issuers: (mock && env.ROOKERY_GOOGLE_ISSUER) ? [env.ROOKERY_GOOGLE_ISSUER] : ['https://accounts.google.com', 'accounts.google.com'],
};
// Before an app is marked as published its store page is asked for. Tests answer in the stores' place.
config.storeCheckMock = (mock && env.ROOKERY_STORE_CHECK_URL) || '';
config.adminAuthReady = () => !!(config.adminEmail && config.google.clientId && config.google.clientSecret);
config.dbFile = join(config.dataDir, 'rookery.db');
config.uploadDir = join(config.dataDir, 'uploads');
config.backupDir = join(config.dataDir, 'backups');
