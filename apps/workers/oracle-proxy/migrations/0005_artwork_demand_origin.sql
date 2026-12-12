-- Older Workers scan the entire original table. Keep those readers and signatures intact.
CREATE TABLE artwork_cue_demand_v4 (
  signature TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  genre TEXT NOT NULL,
  known_cues TEXT NOT NULL,
  unmapped_cues TEXT NOT NULL CHECK (unmapped_cues = '[]'),
  demographic_cues TEXT NOT NULL,
  matched_asset_id TEXT,
  hit_count INTEGER NOT NULL DEFAULT 1,
  last_seen_at TEXT NOT NULL,
  catalogue_version TEXT NOT NULL,
  matcher_version INTEGER NOT NULL,
  resolution_status TEXT NOT NULL,
  outcome TEXT NOT NULL,
  gap TEXT NOT NULL,
  candidate_quality TEXT NOT NULL,
  selection_source TEXT NOT NULL,
  selected_asset_type TEXT,
  display_status TEXT NOT NULL,
  origin TEXT NOT NULL,
  signal_kind TEXT NOT NULL,
  requested_genre TEXT,
  matched_genre TEXT,
  environment TEXT NOT NULL CHECK (environment IN ('production','staging')),
  CHECK ((origin = 'adventure' AND signal_kind = 'encountered')
      OR (origin = 'public-generator' AND signal_kind = 'generated'
          AND requested_genre IS NOT NULL AND display_status = 'not-observed'
          AND selection_source IN ('none','catalogue')))
);
CREATE INDEX idx_artwork_v4_origin ON artwork_cue_demand_v4
  (display_status, origin, signal_kind, environment, hit_count DESC);
CREATE INDEX idx_artwork_v4_genres ON artwork_cue_demand_v4
  (requested_genre, matched_genre, type, outcome);
