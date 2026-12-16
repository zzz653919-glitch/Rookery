-- Speed: indexes for lookups that run on every leaderboard, profile, tournament and notification view.
-- Only new indexes: no table, column or row changes. IF NOT EXISTS keeps a repeated run harmless.

-- "the newest rating change" (the leaderboard-frame check): four index lookups instead of reading the ratings table
CREATE INDEX IF NOT EXISTS ratings_updated ON ratings(category, updated_at);

-- "how many players are banned" (the same check): a small index holding banned players only
CREATE INDEX IF NOT EXISTS users_banned ON users(id) WHERE banned = 1;

-- the weekly schedule check (a start-time range) and the tournament list (events not yet long over)
CREATE INDEX IF NOT EXISTS tournaments_start ON tournaments(starts_at);
CREATE INDEX IF NOT EXISTS tournaments_end ON tournaments(ends_at);

-- invites past their time (checked on every notification poll)
CREATE INDEX IF NOT EXISTS game_invites_expiry ON game_invites(status, expires_at);
