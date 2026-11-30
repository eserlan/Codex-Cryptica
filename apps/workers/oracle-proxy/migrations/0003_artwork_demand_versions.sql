-- Add metadata only. Existing signatures, counts and timestamps remain unchanged.
-- Older writers omit these columns and are explicitly marked legacy.
ALTER TABLE artwork_cue_demand ADD COLUMN catalogue_version TEXT;
ALTER TABLE artwork_cue_demand ADD COLUMN matcher_version INTEGER;
ALTER TABLE artwork_cue_demand ADD COLUMN resolution_status TEXT NOT NULL DEFAULT 'legacy'
  CHECK (resolution_status IN ('legacy', 'catalogue-match', 'no-match', 'private'));

CREATE INDEX idx_artwork_cue_demand_versioned
  ON artwork_cue_demand (resolution_status, catalogue_version, matcher_version, type, genre, hit_count DESC);
