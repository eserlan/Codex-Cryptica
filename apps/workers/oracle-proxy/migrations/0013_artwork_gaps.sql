-- Unified public-generator artwork gap log (#5977).
-- Replaces the 3 parallel demand/candidate/identity pipelines for new gap writes
-- while leaving migrations 0001-0012 untouched for zero-downtime rollout.
CREATE TABLE artwork_gaps (
  gap_key TEXT PRIMARY KEY CHECK (length(gap_key) = 64),
  environment TEXT NOT NULL CHECK (environment IN ('production', 'staging')),
  genre TEXT NOT NULL CHECK (length(genre) BETWEEN 2 AND 32),
  type TEXT NOT NULL CHECK (type IN ('location', 'npc', 'scene', 'atmosphere', 'monster')),
  requested_cues TEXT NOT NULL,
  demographic_cues TEXT NOT NULL DEFAULT '[]',
  matched_asset_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('missing', 'fallback', 'partial')),
  identity_hints TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'ignored')),
  hits INTEGER NOT NULL DEFAULT 1 CHECK (hits > 0),
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE INDEX idx_artwork_gaps_open_hits
  ON artwork_gaps (status, hits DESC, last_seen_at DESC);

CREATE INDEX idx_artwork_gaps_filter
  ON artwork_gaps (environment, type, genre, status, hits DESC);
