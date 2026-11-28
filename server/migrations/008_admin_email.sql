-- Email-based administrator sign-in (Google OpenID Connect). Only the account whose verified e-mail equals the
-- ADMIN_EMAIL environment variable may hold an admin session; the address itself is never stored in the source.
ALTER TABLE admins ADD COLUMN email TEXT;
CREATE UNIQUE INDEX admins_email ON admins(email);

-- Pending Google sign-ins: single use, expire after 10 minutes. Only the SHA-256 of the state value is stored;
-- the browser holds the raw value in a short-lived HttpOnly cookie, which binds the callback to the browser that started it.
CREATE TABLE oauth_states (
  state_hash TEXT PRIMARY KEY,
  verifier TEXT NOT NULL,             -- PKCE code verifier (sent to Google once, at the token exchange)
  nonce TEXT NOT NULL,                -- must come back inside the signed ID token
  redirect_uri TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX oauth_states_expires ON oauth_states(expires_at);

-- Password administrators can no longer sign in: end their sessions now.
DELETE FROM sessions;
