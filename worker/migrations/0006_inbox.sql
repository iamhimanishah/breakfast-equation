-- The inbox and watch-once viewing.

-- Sessions are pruned by user.
CREATE INDEX sessions_user ON sessions (user_id);

-- A file's cleanup clock starts at its last opening, not its upload.
ALTER TABLE media ADD COLUMN last_opened_at INTEGER;

-- Lets one viewer load one step file of a recipe they opened, after the recipe row is gone.
-- Only the token's SHA-256 is stored.
CREATE TABLE media_grants (
  token_hash TEXT PRIMARY KEY,
  media_key TEXT NOT NULL REFERENCES media(key) ON DELETE CASCADE,
  viewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX media_grants_expiry ON media_grants (expires_at);
-- For the cascades: without these, each media or user delete scans the table.
CREATE INDEX media_grants_key ON media_grants (media_key);
CREATE INDEX media_grants_viewer ON media_grants (viewer_id);

-- What the daily cleanup keeps between runs: where its orphan scan of R2 stopped.
CREATE TABLE cleanup_state (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
