-- One account on every device (web, Android, iOS, Windows, macOS, Linux): versioned progress, sessions a player can
-- see and sign out, devices that receive push notifications, and notification preferences.
-- Nothing existing is removed or rewritten: new columns (with defaults) and new tables only.

-- Saved progress gets a version number: the server merges every upload into the stored copy (js/sync-merge.js), so
-- two devices saving at the same moment both keep their changes.
ALTER TABLE user_progress ADD COLUMN version INTEGER NOT NULL DEFAULT 0;

-- What kind of device a session is (shown in Settings → Signed-in devices). Older sessions have NULL here.
ALTER TABLE user_sessions ADD COLUMN client TEXT;      -- 'web' | 'android' | 'ios' | 'desktop'
ALTER TABLE user_sessions ADD COLUMN user_agent TEXT;  -- shortened, only to name the device ("Chrome on Windows")

-- Devices that asked for push notifications. A device belongs to the session that registered it: signing out (or
-- having the session revoked) removes the device, so a phone that is signed out gets nothing.
CREATE TABLE push_devices (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_hash TEXT NOT NULL,        -- user_sessions.token_hash of the session that registered it
  kind TEXT NOT NULL,                -- 'webpush' | 'fcm' | 'apns'
  platform TEXT NOT NULL,            -- 'web' | 'android' | 'ios' | 'desktop'
  token TEXT NOT NULL UNIQUE,        -- FCM/APNs device token, or the Web Push endpoint URL
  keys TEXT,                         -- Web Push only: {"p256dh": …, "auth": …}
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  failures INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX push_devices_user ON push_devices(user_id);
CREATE INDEX push_devices_session ON push_devices(session_hash);

-- Which notifications a player wants as push messages, e.g. {"friend":true,"invite":true,"challenge":false}.
-- NULL means the defaults (everything on except stream announcements). In-app notifications are not affected.
ALTER TABLE users ADD COLUMN notify_prefs TEXT;

-- Hot paths: the unread badge (asked every 25 s by every open page) and the sign-in throttle.
CREATE INDEX notifications_unread ON notifications(user_id) WHERE read_at IS NULL;
CREATE INDEX login_attempts_ip ON login_attempts(ip, ts);
CREATE INDEX login_attempts_user ON login_attempts(username, ts);

-- "Announce this stream": the administrator can send one push about a live stream to the players who switched
-- stream notifications on. Remembered so a stream is announced at most once.
ALTER TABLE world_broadcasts ADD COLUMN announced_at TEXT;
