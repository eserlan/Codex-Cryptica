-- Operator-managed cue aliases (#5991).
-- Bundled into GET /api/artwork-catalogue so client-side matching resolves
-- synonym gaps live with zero extra requests and full offline fallback.
CREATE TABLE artwork_cue_aliases (
  alias TEXT PRIMARY KEY CHECK (length(alias) BETWEEN 2 AND 64),
  canonical_cue TEXT NOT NULL CHECK (length(canonical_cue) BETWEEN 2 AND 64),
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
