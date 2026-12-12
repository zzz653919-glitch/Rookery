-- Stream pages: who is streaming (a Mateo account, optional) and what kind of stream it is; the people watching on Mateo right now
-- (one row per viewer, refreshed by the page every 20 seconds, counted while seen within the last 45 seconds) and the stream chat.
ALTER TABLE world_broadcasts ADD COLUMN streamer TEXT;
ALTER TABLE world_broadcasts ADD COLUMN category TEXT;
ALTER TABLE world_broadcasts ADD COLUMN peak_viewers INTEGER NOT NULL DEFAULT 0;
CREATE TABLE stream_viewers (
  broadcast_id INTEGER NOT NULL, viewer TEXT NOT NULL, seen_at INTEGER NOT NULL,
  PRIMARY KEY (broadcast_id, viewer)
);
CREATE INDEX stream_viewers_seen ON stream_viewers(broadcast_id, seen_at);
CREATE TABLE stream_chat (
  id INTEGER PRIMARY KEY,
  broadcast_id INTEGER NOT NULL, user_id INTEGER NOT NULL, text TEXT NOT NULL, ts TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX stream_chat_b ON stream_chat(broadcast_id, id);
