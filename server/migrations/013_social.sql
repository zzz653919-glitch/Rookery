-- Online presence, game invitations, notifications and optimised profile pictures.
-- Presence: one row per signed-in browser session, refreshed by its heartbeat. A player is online while any of their
-- sessions has been seen within the presence window (server/social.mjs). Rows of closed or idle sessions go stale.
CREATE TABLE presence (
  session_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  activity TEXT NOT NULL DEFAULT 'browsing',
  seen_at INTEGER NOT NULL
);
CREATE INDEX presence_seen ON presence(seen_at);
CREATE INDEX presence_user ON presence(user_id);
-- Game invitations: the game is only created when the invited player accepts.
CREATE TABLE game_invites (
  id TEXT PRIMARY KEY,
  from_id INTEGER NOT NULL,
  to_id INTEGER NOT NULL,
  base_ms INTEGER NOT NULL,
  inc_ms INTEGER NOT NULL,
  color TEXT NOT NULL DEFAULT 'random',
  status TEXT NOT NULL DEFAULT 'pending',
  game_id TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  responded_at TEXT
);
CREATE INDEX game_invites_to ON game_invites(to_id, status);
CREATE INDEX game_invites_from ON game_invites(from_id, status);
-- Notifications: friend requests and game invitations and the answers to them.
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  actor_id INTEGER,
  ref TEXT,
  data TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX notifications_user ON notifications(user_id, id);
-- Profile pictures: a small thumbnail for lists next to the main picture, and a version that changes with every upload.
ALTER TABLE user_avatars ADD COLUMN thumb BLOB;
ALTER TABLE user_avatars ADD COLUMN thumb_mime TEXT;
ALTER TABLE users ADD COLUMN avatar_version INTEGER NOT NULL DEFAULT 0;
