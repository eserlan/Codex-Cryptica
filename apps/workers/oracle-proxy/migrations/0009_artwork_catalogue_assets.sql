-- Catalogue entries the admin artwork studio adds to the next vocabulary
-- release. Published images live in R2; a release snapshot carries the entries,
-- so the app gains artwork without a seed.ts edit. Removing a row takes the
-- asset out of the next release only; published snapshots are immutable.
CREATE TABLE artwork_catalogue_assets (
  asset_id TEXT PRIMARY KEY CHECK (length(asset_id) BETWEEN 3 AND 100),
  asset_version INTEGER NOT NULL CHECK (asset_version > 0),
  asset TEXT NOT NULL,                  -- JSON catalogue entry
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
