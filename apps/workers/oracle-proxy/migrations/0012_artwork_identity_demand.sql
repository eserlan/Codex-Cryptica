-- Additive identity-facet demand aggregation (#5960).
-- Preserves artwork_cue_demand_v4 signatures and hit counts while storing
-- coarser UTC-day aggregates of approved fictional NPC identity facets for
-- eligible public-generator observations.

CREATE TABLE artwork_identity_demand (
  day TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('production', 'staging')),
  requested_genre TEXT NOT NULL,
  role_cue TEXT NOT NULL,
  outcome_bucket TEXT NOT NULL CHECK (
    outcome_bucket IN ('exact', 'partial', 'fallback', 'missing', 'excluded')
  ),
  facet TEXT NOT NULL CHECK (
    facet IN ('nationality', 'culturalHeritage', 'complexion', 'hairColour', 'hairTexture')
  ),
  resolution TEXT NOT NULL CHECK (
    resolution IN ('explicit', 'ambiguous', 'contradictory')
  ),
  value TEXT NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 1 CHECK (hit_count > 0),
  PRIMARY KEY (
    day,
    environment,
    requested_genre,
    role_cue,
    outcome_bucket,
    facet,
    resolution,
    value
  ),
  CHECK (
    (resolution = 'explicit' AND value <> '') OR
    (resolution <> 'explicit' AND value = '')
  )
);

CREATE INDEX idx_artwork_identity_demand_day
  ON artwork_identity_demand (day);

CREATE INDEX idx_artwork_identity_demand_rollup
  ON artwork_identity_demand (facet, resolution, value, day);

CREATE TABLE artwork_identity_coverage (
  day TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('production', 'staging')),
  requested_genre TEXT NOT NULL,
  outcome_bucket TEXT NOT NULL CHECK (
    outcome_bucket IN ('exact', 'partial', 'fallback', 'missing', 'excluded')
  ),
  status TEXT NOT NULL CHECK (
    status IN ('explicit', 'unspecified', 'ambiguous', 'contradictory')
  ),
  hit_count INTEGER NOT NULL DEFAULT 1 CHECK (hit_count > 0),
  PRIMARY KEY (day, environment, requested_genre, outcome_bucket, status)
);

CREATE INDEX idx_artwork_identity_coverage_day
  ON artwork_identity_coverage (day);
