// Google OpenID Connect for administrator sign-in: authorization-code flow with PKCE, state and nonce.
// The ID token is verified locally (RS256 signature against Google's published keys, issuer, audience, expiry, nonce,
// email_verified) — no third-party library is needed; everything uses node:crypto.
import { createHash, createPublicKey, randomBytes, verify as cryptoVerify } from 'node:crypto';
import { config } from './config.mjs';

const b64url = (buf) => Buffer.from(buf).toString('base64url');
export const randomToken = () => b64url(randomBytes(32));
export const pkceChallenge = (verifier) => b64url(createHash('sha256').update(verifier).digest());

export class OAuthError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function authorizationUrl({ state, nonce, verifier, redirectUri }) {
  const u = new URL(config.google.authUrl);
  u.search = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email',
    state, nonce,
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',        // always let the person choose the account (never a silent sign-in)
    access_type: 'online',
  }).toString();
  return u.toString();
}

// Exchanges the one-time code for tokens (server to server, with the client secret and the PKCE verifier).
export async function exchangeCode({ code, verifier, redirectUri }) {
  let res;
  try {
    res = await fetch(config.google.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ code, client_id: config.google.clientId, client_secret: config.google.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: verifier }),
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
  } catch (e) { throw new OAuthError('provider', 'Google token endpoint unreachable: ' + e.message); }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.id_token) throw new OAuthError('provider', `Google token exchange failed (${res.status}${data?.error ? ': ' + data.error : ''})`);
  return data;
}

// ---- Google signing keys (cached; refreshed when an unknown key id appears, at most once a minute) ----
let jwks = { keys: new Map(), fetchedAt: 0, maxAgeMs: 0 };
async function loadKeys(force = false) {
  const fresh = Date.now() - jwks.fetchedAt < jwks.maxAgeMs;
  if (!force && fresh && jwks.keys.size) return jwks.keys;
  if (force && Date.now() - jwks.fetchedAt < 60000 && jwks.keys.size) return jwks.keys;
  let res;
  try { res = await fetch(config.google.jwksUrl, { signal: AbortSignal.timeout(10000), redirect: 'error' }); }
  catch (e) { throw new OAuthError('provider', 'Google signing keys unreachable: ' + e.message); }
  if (!res.ok) throw new OAuthError('provider', `Google signing keys: HTTP ${res.status}`);
  const body = await res.json();
  const keys = new Map();
  for (const k of body.keys || []) {
    if (k.kty !== 'RSA' || !k.kid || (k.use && k.use !== 'sig')) continue;
    try { keys.set(k.kid, createPublicKey({ key: { kty: 'RSA', n: k.n, e: k.e }, format: 'jwk' })); } catch { /* skip malformed key */ }
  }
  const maxAge = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '');
  jwks = { keys, fetchedAt: Date.now(), maxAgeMs: Math.min(maxAge ? +maxAge[1] * 1000 : 3600000, 24 * 3600000) };
  return keys;
}
export const resetKeyCache = () => { jwks = { keys: new Map(), fetchedAt: 0, maxAgeMs: 0 }; };

// Returns the verified claims of a Google ID token, or throws OAuthError('token', …).
export async function verifyIdToken(idToken, { nonce, now = Date.now() }) {
  const parts = String(idToken).split('.');
  if (parts.length !== 3) throw new OAuthError('token', 'Malformed ID token');
  let header, claims;
  try { header = JSON.parse(Buffer.from(parts[0], 'base64url')); claims = JSON.parse(Buffer.from(parts[1], 'base64url')); }
  catch { throw new OAuthError('token', 'Malformed ID token'); }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new OAuthError('token', 'Unexpected ID token algorithm');
  let key = (await loadKeys()).get(header.kid);
  if (!key) key = (await loadKeys(true)).get(header.kid);
  if (!key) throw new OAuthError('token', 'Unknown ID token signing key');
  const ok = cryptoVerify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new OAuthError('token', 'Invalid ID token signature');

  const skew = 60;                                   // seconds of clock tolerance
  const t = Math.floor(now / 1000);
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!config.google.issuers.includes(claims.iss)) throw new OAuthError('token', 'Wrong ID token issuer');
  if (!aud.includes(config.google.clientId)) throw new OAuthError('token', 'ID token is for another application');
  if (aud.length > 1 && claims.azp !== config.google.clientId) throw new OAuthError('token', 'ID token authorized party mismatch');
  if (typeof claims.exp !== 'number' || claims.exp + skew < t) throw new OAuthError('token', 'ID token expired');
  if (typeof claims.iat !== 'number' || claims.iat - skew > t) throw new OAuthError('token', 'ID token issued in the future');
  if (!nonce || claims.nonce !== nonce) throw new OAuthError('token', 'ID token nonce mismatch');
  if (claims.email_verified !== true && claims.email_verified !== 'true') throw new OAuthError('unverified', 'Google has not verified this e-mail address');
  if (typeof claims.email !== 'string' || !claims.email) throw new OAuthError('token', 'ID token has no e-mail address');
  return claims;
}
