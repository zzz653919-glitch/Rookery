-- Profile frames, Chess Profile 2.0, the global leaderboard and the Game Library.
-- Nothing existing is changed or deleted: new columns are empty, new tables start empty, and the rating history is
-- filled from the rated games already stored (their ratings at the start and the change the game made).

-- Frames: the catalogue (its designs: js/ui/frames.js; default rows: server/frames.mjs, added on first use) and the
-- unlock conditions the admin can change.
CREATE TABLE frames (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tier TEXT NOT NULL,                          -- beginner | bronze | silver | gold | platinum | diamond | master | grandmaster | legendary | elite | champion | royal | legend | podium | grand-champion | veteran | streak
  kind TEXT NOT NULL,                          -- rating | rank | special
  min_rating INTEGER,                          -- rating frames: rating needed in any time control
  max_rank INTEGER,                            -- rank frames: overall leaderboard place needed (1 = first)
  min_games INTEGER NOT NULL DEFAULT 0,        -- rated games needed (in that time control for rating frames, in all for rank frames)
  min_opponents INTEGER NOT NULL DEFAULT 0,    -- rank frames: different opponents needed (no rank from games against one friend)
  special TEXT,                                -- special frames: games | streak
  goal INTEGER,                                -- special frames: how many
  animated INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);
-- Frames a player has earned. Rating and special frames stay once earned; a rank frame is active only while the
-- player holds the rank (active = 0 when they fall below it, 1 again when they regain it).
CREATE TABLE user_frames (
  user_id INTEGER NOT NULL,
  frame_id TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  unlocked_at TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, frame_id)
);
-- Every unlock, loss and regain of a frame (only the server writes here).
CREATE TABLE frame_events (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  frame_id TEXT NOT NULL,
  action TEXT NOT NULL,                        -- unlock | revoke | regain
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX frame_events_user ON frame_events(user_id, id);
CREATE TABLE frame_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
ALTER TABLE users ADD COLUMN frame TEXT;       -- the frame the player chose (NULL: no frame)
ALTER TABLE users ADD COLUMN frame_on TEXT;    -- the frame shown now: the chosen one while it is unlocked, else NULL
ALTER TABLE users ADD COLUMN privacy TEXT;     -- JSON: which profile sections other players may see (all when NULL)

-- Rating after every rated game (one row per player and game).
CREATE TABLE rating_history (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  category TEXT NOT NULL,
  game_id TEXT NOT NULL,
  rating_before INTEGER NOT NULL,
  rating_after INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, game_id)
);
CREATE INDEX rating_history_user ON rating_history(user_id, created_at);
CREATE INDEX rating_history_time ON rating_history(created_at);
INSERT OR IGNORE INTO rating_history(user_id, category, game_id, rating_before, rating_after, created_at)
  SELECT white_id, category, id, CAST(round(w_rating) AS INTEGER), CAST(round(w_rating) AS INTEGER) + w_delta, coalesce(ended_at, created_at)
  FROM games WHERE kind = 'rated' AND status = 'finished' AND white_id IS NOT NULL AND w_rating IS NOT NULL AND w_delta IS NOT NULL;
INSERT OR IGNORE INTO rating_history(user_id, category, game_id, rating_before, rating_after, created_at)
  SELECT black_id, category, id, CAST(round(b_rating) AS INTEGER), CAST(round(b_rating) AS INTEGER) + b_delta, coalesce(ended_at, created_at)
  FROM games WHERE kind = 'rated' AND status = 'finished' AND black_id IS NOT NULL AND b_rating IS NOT NULL AND b_delta IS NOT NULL;

-- Leaderboard places once a day, to show how far a player moved since then.
CREATE TABLE leaderboard_snapshots (
  board TEXT NOT NULL,
  day TEXT NOT NULL,                           -- YYYY-MM-DD (UTC)
  user_id INTEGER NOT NULL,
  rank INTEGER NOT NULL,
  rating INTEGER NOT NULL,
  PRIMARY KEY (board, day, user_id)
);

-- Game Library: the opening of each game (filled when it ends, older games on first look), favourites and private notes.
ALTER TABLE games ADD COLUMN opening TEXT;     -- 'ECO|Name', '' when no known opening
CREATE INDEX games_ended ON games(status, ended_at);
CREATE TABLE game_favorites (
  user_id INTEGER NOT NULL,
  game_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, game_id)
);
CREATE TABLE game_notes (
  user_id INTEGER NOT NULL,
  game_id TEXT NOT NULL,
  note TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, game_id)
);
