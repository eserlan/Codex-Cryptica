-- Opt-in public share gallery columns, existing non-revoked backfill, and partial indexes.
ALTER TABLE generator_shares
  ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0 CHECK (is_public IN (0, 1));

ALTER TABLE generator_shares
  ADD COLUMN moderation_status TEXT NOT NULL DEFAULT 'none'
    CHECK (moderation_status IN ('none', 'pending', 'approved', 'hidden'));

ALTER TABLE generator_shares
  ADD COLUMN featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1));

ALTER TABLE generator_shares
  ADD COLUMN moderated_at TEXT;

-- Locked Decision #3: Existing non-revoked shares become immediately public,
-- while new shares created after this migration default to is_public = 0, moderation_status = 'none'.
UPDATE generator_shares
  SET is_public = 1, moderation_status = 'approved'
  WHERE revoked_at IS NULL;

CREATE INDEX idx_generator_shares_public_created
  ON generator_shares (featured DESC, created_at DESC, share_id DESC)
  WHERE revoked_at IS NULL AND is_public = 1 AND moderation_status = 'approved';

CREATE INDEX idx_generator_shares_public_generator
  ON generator_shares (generator_id, featured DESC, created_at DESC, share_id DESC)
  WHERE revoked_at IS NULL AND is_public = 1 AND moderation_status = 'approved';

CREATE INDEX idx_generator_shares_public_theme
  ON generator_shares (theme, featured DESC, created_at DESC, share_id DESC)
  WHERE revoked_at IS NULL AND is_public = 1 AND moderation_status = 'approved';

CREATE INDEX idx_generator_shares_moderation_created
  ON generator_shares (is_public, moderation_status, created_at DESC, share_id DESC)
  WHERE revoked_at IS NULL;
