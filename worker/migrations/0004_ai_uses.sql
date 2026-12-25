-- AI breakdowns each person has made per UTC day, for the daily limit.
CREATE TABLE ai_uses (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);
