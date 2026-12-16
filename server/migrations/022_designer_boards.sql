-- Eight designer chessboards players can choose in Settings → Board (their look: js/ui/board-designs.js).
-- Added only to databases that already have their board themes; a new database gets them from the seed
-- (server/defaults.mjs). Nothing existing is changed; the admin can rename or disable them like the other boards.
INSERT OR IGNORE INTO board_themes(id, name, light, dark, builtin, enabled, created_at, updated_at)
SELECT column1, column2, column3, column4, 1, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM (VALUES
  ('noir-marble', 'Noir Marble', '#ebe9e3', '#26262a'),
  ('lion-gold', 'Lion''s Gold', '#9a8d7a', '#1f1a15'),
  ('royal-velvet', 'Royal Velvet', '#d8c7ee', '#4a1f7a'),
  ('shadow-stone', 'Shadow Stone', '#8d8d93', '#1b1b1f'),
  ('neon', 'Neon', '#7a5cf0', '#0c0a1a'),
  ('cosmos', 'Cosmos', '#4f7fe0', '#0a1030'),
  ('gilded', 'Gilded', '#e8c468', '#16120a'),
  ('ivory-marble', 'Ivory Marble', '#f3f0e9', '#c9c3b9')
)
WHERE EXISTS (SELECT 1 FROM board_themes);

-- the public content bundle is cached by this number: count up so every visitor gets the new list
UPDATE settings SET value = CAST(value AS INTEGER) + 1 WHERE key = 'contentVersion';
