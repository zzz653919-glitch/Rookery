-- Games between friends (a private room joined by code, an accepted invitation, their rematches) are "friendly":
-- the clocks start with the first move (White's move starts Black's clock), and there is no 90-second "make your first
-- move" rule, so a player who stepped away to send the code to a friend never finds the game cancelled.
ALTER TABLE games ADD COLUMN friendly INTEGER NOT NULL DEFAULT 0;
UPDATE games SET friendly = 1 WHERE join_code IS NOT NULL;
