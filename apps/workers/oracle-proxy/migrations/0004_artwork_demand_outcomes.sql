-- Existing v1/v2 rows are unclassified: a non-null image ID never proves suitability.
ALTER TABLE artwork_cue_demand ADD COLUMN outcome TEXT NOT NULL DEFAULT 'unclassified'
  CHECK (outcome IN ('unclassified', 'exact', 'partial', 'fallback', 'catalogue-gap', 'vocabulary-gap', 'detection-failure', 'private', 'saved-override'));
ALTER TABLE artwork_cue_demand ADD COLUMN gap TEXT
  CHECK (gap IN ('none', 'catalogue-gap', 'vocabulary-gap', 'detection-failure', 'not-evaluable'));
ALTER TABLE artwork_cue_demand ADD COLUMN candidate_quality TEXT
  CHECK (candidate_quality IN ('exact', 'partial', 'fallback', 'none'));
ALTER TABLE artwork_cue_demand ADD COLUMN selection_source TEXT
  CHECK (selection_source IN ('none', 'catalogue', 'private', 'override'));
ALTER TABLE artwork_cue_demand ADD COLUMN selected_asset_type TEXT
  CHECK (selected_asset_type IN ('npc', 'location', 'scene', 'atmosphere'));
ALTER TABLE artwork_cue_demand ADD COLUMN display_status TEXT
  CHECK (display_status IN ('not-observed', 'loaded', 'failed'));

CREATE INDEX idx_artwork_cue_demand_outcome
  ON artwork_cue_demand (outcome, type, genre, catalogue_version, matcher_version, hit_count DESC);

CREATE INDEX idx_artwork_cue_demand_gap ON artwork_cue_demand (gap, type, genre, hit_count DESC);
