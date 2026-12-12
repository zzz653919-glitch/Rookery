-- "Tajriba": the administrator's testing centre.
-- Test accounts are ordinary player accounts with is_test = 1. The server keeps them apart from real players: they never
-- appear in public lists (leaderboards, online players, live games), and test and real accounts cannot send each other
-- friend requests, game invitations, challenges or reports, meet in matchmaking or join real tournaments.
ALTER TABLE users ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0;
CREATE INDEX users_is_test ON users(is_test);
-- One row per recorded check. Nothing is ever overwritten: the newest row of a test is its current status, older rows
-- are its history.
CREATE TABLE tajriba_results (
  id INTEGER PRIMARY KEY,
  category TEXT NOT NULL,
  test_key TEXT NOT NULL,
  result TEXT NOT NULL,                       -- passed | failed | review
  notes TEXT NOT NULL DEFAULT '',
  issue_kind TEXT NOT NULL DEFAULT '',        -- '' | ui | broken | data | other
  viewport INTEGER,                           -- preview width in CSS pixels, when one was chosen
  environment TEXT NOT NULL DEFAULT 'test',   -- test (signed in as a test account) | production (guest or a real account)
  test_account TEXT NOT NULL DEFAULT '',
  admin_id INTEGER,
  admin_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX tajriba_results_test ON tajriba_results(category, test_key, id);
CREATE INDEX tajriba_results_time ON tajriba_results(id DESC);
-- Screenshots attached to a result (PNG, JPEG or WebP, checked by their bytes).
CREATE TABLE tajriba_shots (
  id INTEGER PRIMARY KEY,
  result_id INTEGER NOT NULL,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX tajriba_shots_result ON tajriba_shots(result_id);
