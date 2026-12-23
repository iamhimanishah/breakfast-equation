-- The social app's tables. Times are Unix milliseconds; ids are crypto.randomUUID().

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  face_key TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE invites (
  code TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitee_name TEXT NOT NULL,
  invitee_contact TEXT NOT NULL,
  used_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  -- Set when the code is spent. used_by goes back to NULL if that account is deleted; this stays.
  used_at INTEGER,
  created_at INTEGER NOT NULL
);

-- One row per pair: the smaller id is always user_a.
CREATE TABLE friendships (
  user_a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending','accepted')),
  requested_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  accepted_at INTEGER,
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b),
  CHECK (requested_by IN (user_a, user_b))
);
-- The primary key covers lookups by user_a.
CREATE INDEX friendships_user_b ON friendships (user_b);

CREATE TABLE recipes (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX recipes_recipient ON recipes (recipient_id, created_at);

CREATE TABLE feed_items (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  recipient_count INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX feed_items_sender ON feed_items (sender_id, created_at);
