-- Track origin ('seed' vs 'studio') on editable D1 catalogue rows (#5924) and
-- gate the one-time seedArtwork import so deleted seed entries cannot be
-- silently resurrected by repeat imports, while pre-import deploys keep #5923
-- `seed + assets` behaviour.
ALTER TABLE artwork_catalogue_assets
  ADD COLUMN source TEXT NOT NULL DEFAULT 'studio' CHECK (source IN ('seed', 'studio'));

INSERT OR IGNORE INTO artwork_vocabulary_meta (key, value)
VALUES ('seed_imported', 0);
