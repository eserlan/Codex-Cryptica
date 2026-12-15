-- D1 storage for public generator result shares (#5985).
-- Replaces R2 object-per-share for new shares while keeping legacy R2 reads/deletes
-- as a fallback, enabling fast admin listing, filtering, search, and view counts.
CREATE TABLE generator_shares (
  share_id TEXT PRIMARY KEY,
  generator_id TEXT NOT NULL,
  title TEXT NOT NULL,
  title_search TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  metadata_json TEXT NOT NULL,
  theme TEXT,
  management_token_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  view_count INTEGER NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  last_viewed_at TEXT
);

CREATE INDEX idx_generator_shares_created
  ON generator_shares (created_at DESC, share_id DESC);

CREATE INDEX idx_generator_shares_generator_created
  ON generator_shares (generator_id, created_at DESC, share_id DESC);

CREATE INDEX idx_generator_shares_revoked_created
  ON generator_shares (revoked_at, created_at DESC, share_id DESC);
