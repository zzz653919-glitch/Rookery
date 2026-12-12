-- Private games are joined with a short code (typed by the friend) instead of a shared link.
-- A code is unique among the games still waiting for an opponent; once a game starts its code is no longer accepted.
ALTER TABLE games ADD COLUMN join_code TEXT;
CREATE UNIQUE INDEX games_join_code ON games(join_code) WHERE status = 'waiting' AND join_code IS NOT NULL;
