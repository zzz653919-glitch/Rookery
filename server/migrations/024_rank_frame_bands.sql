-- Leaderboard frames become strict bands: No. 1 → Top 1, places 2–3 → Top 3, places 4–10 → Top 10 (and 11–25, 26–50,
-- 51–100 for the wider ones). Each player holds at most one of them, the band of their place; the band edges follow
-- from the frames' "top place" values, so the admin settings stay one number per frame.
-- best_rank: the best place a player has held on the overall leaderboard (shown on the profile).
ALTER TABLE users ADD COLUMN best_rank INTEGER;
ALTER TABLE users ADD COLUMN best_rank_at TEXT;
UPDATE frames SET name = 'Top 1 Grand Champion' WHERE id = 'grand-champion' AND name = 'Grand Champion';
UPDATE frames SET name = 'Top 3 Podium' WHERE id = 'podium' AND name = 'Podium Halo';
UPDATE frames SET name = 'Top 10 Legend' WHERE id = 'legend' AND name = 'Legend of Ten';
-- the next sync works out the bands again (a cumulative frame held outside its band is set inactive and logged)
DELETE FROM frame_state WHERE key = 'rank';
