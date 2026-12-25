-- Step photos and videos, and the recipes that use them, so a cleanup can find uploads no recipe needs.
-- key is the R2 key, media/<owner_id>/<uuid>: one object shared by every recipient's copy of a recipe.
CREATE TABLE media (
  key TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('image','video')),
  content_type TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX media_owner ON media (owner_id, created_at);

CREATE TABLE recipe_media (
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  media_key TEXT NOT NULL REFERENCES media(key) ON DELETE CASCADE,
  PRIMARY KEY (recipe_id, media_key)
);
-- The primary key covers lookups by recipe; this one covers "does any recipe use this file?" and the cascade from media.
CREATE INDEX recipe_media_key ON recipe_media (media_key);
