-- Operator-added artwork catalogue assets staged for the next vocabulary release (#5922).
CREATE TABLE IF NOT EXISTS artwork_catalogue_assets (
  asset_id TEXT PRIMARY KEY,
  asset TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
