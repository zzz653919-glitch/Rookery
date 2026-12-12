-- Seasonal & holiday chessboards and free audience predictions on live broadcasts.
-- Nothing existing is removed: new columns and new tables only.

-- Movable holidays: their dates come from a calendar rule instead of the stored dates ('ramadan', 'eid-al-fitr',
-- 'eid-al-adha' from the Umm al-Qura Islamic calendar, 'thanksgiving' = the fourth Thursday of November).
-- date_offset shifts the computed days (−3…+3) when the holiday is observed a day earlier or later locally.
ALTER TABLE site_themes ADD COLUMN auto_dates TEXT;
ALTER TABLE site_themes ADD COLUMN date_offset INTEGER NOT NULL DEFAULT 0;
UPDATE site_themes SET auto_dates = id WHERE builtin = 1 AND id IN ('ramadan', 'eid-al-fitr', 'eid-al-adha', 'thanksgiving');

-- "Restore standard board": the theme occurrence (theme id @ first day) the player switched off. A new season or
-- holiday has another occurrence, so it is shown again automatically.
ALTER TABLE users ADD COLUMN theme_standard_for TEXT;

-- Who wins: one prediction per player and game; it can be changed until the deadline.
CREATE TABLE prediction_winner (
  game_key TEXT NOT NULL,            -- 'm:<Mateo game id>' or 'o:<official broadcast game>'
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stream_id INTEGER,
  choice TEXT NOT NULL,              -- 'w' | 'b' | 'd'
  ply INTEGER NOT NULL,              -- moves played when the prediction was made
  white TEXT, black TEXT,            -- names, for the history page
  result TEXT,                       -- '1-0' | '0-1' | '1/2-1/2' once the game is over
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (game_key, user_id)
);
CREATE INDEX idx_prediction_winner_user ON prediction_winner(user_id, updated_at);

-- The next move: one prediction per player, game and position (ply = moves already played).
CREATE TABLE prediction_move (
  game_key TEXT NOT NULL,
  ply INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stream_id INTEGER,
  uci TEXT NOT NULL,                 -- e2e4, e7e8q
  san TEXT NOT NULL,
  actual_san TEXT,                   -- the move really played, once it is known
  white TEXT, black TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (game_key, ply, user_id)
);
CREATE INDEX idx_prediction_move_user ON prediction_move(user_id, created_at);
