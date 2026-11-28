// A local stand-in for Google's OpenID Connect endpoints, used by the tests (the server only accepts it with
// ROOKERY_ALLOW_MOCK_OAUTH=1). It behaves like the real thing where it matters: RS256-signed ID tokens, a JWKS endpoint,
// single-use codes, client secret + redirect_uri + PKCE (S256) checks at the token endpoint.
// The identity is chosen by the test: /authorize?…&mock_email=someone@example.com (plus mock_* switches for bad tokens).
import { createServer } from 'node:http';
import { generateKeyPairSync, createHash, randomBytes, sign } from 'node:crypto';

export const MOCK_CLIENT_ID = 'test-client.apps.googleusercontent.com';
export const MOCK_CLIENT_SECRET = 'test-client-secret';
export const ADMIN_EMAIL = 'owner@rookery.test';

const b64url = (b) => Buffer.from(b).toString('base64url');
const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

export async function startGoogleMock() {
  const keys = { good: generateKeyPairSync('rsa', { modulusLength: 2048 }), rogue: generateKeyPairSync('rsa', { modulusLength: 2048 }) };
  const jwk = { ...keys.good.publicKey.export({ format: 'jwk' }), kid: 'mock-key-1', alg: 'RS256', use: 'sig' };
  const codes = new Map();
  const stats = { tokenRequests: 0 };
  let issuer = '';
  let defaultEmail = ADMIN_EMAIL;

  function idToken(c) {
    const t = Math.floor(Date.now() / 1000);
    const header = { alg: c.alg || 'RS256', kid: c.unknownKid ? 'other-key' : 'mock-key-1', typ: 'JWT' };
    const claims = {
      iss: issuer, aud: c.aud || c.clientId, azp: c.clientId, sub: '1' + createHash('sha256').update(c.email).digest('hex').slice(0, 20),
      email: c.email, email_verified: !c.unverified, iat: t, exp: c.expired ? t - 3600 : t + 3600, nonce: c.badNonce ? 'wrong-nonce' : c.nonce,
    };
    const data = b64url(JSON.stringify(header)) + '.' + b64url(JSON.stringify(claims));
    const sig = sign('RSA-SHA256', Buffer.from(data), (c.badSignature ? keys.rogue : keys.good).privateKey);
    return data + '.' + b64url(sig);
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/certs') return json(res, 200, { keys: [jwk] });
    // manual browser checks: GET /identity?email=… sets who the next sign-ins are (tests pass mock_email instead)
    if (req.method === 'GET' && url.pathname === '/identity') { if (url.searchParams.get('email')) defaultEmail = url.searchParams.get('email'); return json(res, 200, { email: defaultEmail }); }
    if (req.method === 'GET' && url.pathname === '/authorize') {
      const p = url.searchParams;
      if (p.get('response_type') !== 'code' || !p.get('state') || !p.get('nonce') || p.get('code_challenge_method') !== 'S256' || !p.get('code_challenge') || !/\bopenid\b/.test(p.get('scope') || '')) return json(res, 400, { error: 'invalid_request' });
      if (p.get('client_id') !== MOCK_CLIENT_ID) return json(res, 401, { error: 'invalid_client' });
      const back = new URL(p.get('redirect_uri'));
      if (p.get('mock_cancel')) { back.searchParams.set('error', 'access_denied'); back.searchParams.set('state', p.get('state')); }
      else {
        const code = b64url(randomBytes(24));
        codes.set(code, { email: p.get('mock_email') || defaultEmail, nonce: p.get('nonce'), clientId: p.get('client_id'), redirectUri: p.get('redirect_uri'), challenge: p.get('code_challenge'),
          unverified: !!p.get('mock_unverified'), expired: !!p.get('mock_expired'), badNonce: !!p.get('mock_bad_nonce'), badSignature: !!p.get('mock_bad_signature'), aud: p.get('mock_aud') || null, unknownKid: !!p.get('mock_unknown_kid') });
        back.searchParams.set('code', code); back.searchParams.set('state', p.get('state'));
      }
      res.writeHead(302, { location: back.toString() }); return res.end();
    }
    if (req.method === 'POST' && url.pathname === '/token') {
      stats.tokenRequests++;
      let body = ''; for await (const chunk of req) body += chunk;
      const f = new URLSearchParams(body);
      const c = codes.get(f.get('code'));
      codes.delete(f.get('code'));                                                  // single use
      if (f.get('client_id') !== MOCK_CLIENT_ID || f.get('client_secret') !== MOCK_CLIENT_SECRET) return json(res, 401, { error: 'invalid_client' });
      if (!c || f.get('grant_type') !== 'authorization_code') return json(res, 400, { error: 'invalid_grant' });
      if (f.get('redirect_uri') !== c.redirectUri) return json(res, 400, { error: 'redirect_uri_mismatch' });
      if (b64url(createHash('sha256').update(f.get('code_verifier') || '').digest()) !== c.challenge) return json(res, 400, { error: 'invalid_grant', error_description: 'PKCE' });
      return json(res, 200, { access_token: 'mock-access', token_type: 'Bearer', expires_in: 3599, scope: 'openid email', id_token: idToken(c) });
    }
    json(res, 404, { error: 'not found' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  server.unref(); // never keeps a finished test process alive
  const base = `http://127.0.0.1:${server.address().port}`;
  issuer = base;
  const env = {
    ADMIN_EMAIL, GOOGLE_CLIENT_ID: MOCK_CLIENT_ID, GOOGLE_CLIENT_SECRET: MOCK_CLIENT_SECRET, ROOKERY_ALLOW_MOCK_OAUTH: '1',
    ROOKERY_GOOGLE_AUTH_URL: base + '/authorize', ROOKERY_GOOGLE_TOKEN_URL: base + '/token', ROOKERY_GOOGLE_JWKS_URL: base + '/certs', ROOKERY_GOOGLE_ISSUER: base,
  };
  return { base, env, stats, stop: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}
