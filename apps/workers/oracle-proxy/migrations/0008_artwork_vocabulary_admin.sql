-- Admin-editable artwork vocabulary (#5884). The draft is stored as deltas
-- against the Worker's bundled document, so untouched bundled words always come
-- from code. R2 pointers (artwork-vocabulary/active-<env>.json) are the truth
-- for what is live; the tables below are draft state and history.

-- Words an operator touched: added, edited (extra synonyms), retired or renamed.
CREATE TABLE artwork_vocabulary_words (
  word TEXT PRIMARY KEY CHECK (length(word) BETWEEN 2 AND 32 AND word NOT GLOB '*[^a-z-]*'),
  facets TEXT NOT NULL,                 -- JSON array, exactly one facet for origin 'admin'
  synonyms TEXT NOT NULL DEFAULT '[]',  -- JSON array
  status TEXT NOT NULL CHECK (status IN ('active','retired','renamed')),
  renamed_to TEXT,                      -- set when status = 'renamed'
  keep_old_as_synonym INTEGER NOT NULL DEFAULT 1 CHECK (keep_old_as_synonym IN (0,1)),
  origin TEXT NOT NULL CHECK (origin IN ('bundled','admin')),
  seq INTEGER NOT NULL,                 -- order for admin words (after bundled ones)
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

-- Tag overrides for existing seed assets.
CREATE TABLE artwork_asset_tags (
  asset_id TEXT NOT NULL,
  asset_version INTEGER NOT NULL,
  tags TEXT NOT NULL,                   -- JSON of the seven tag fields
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (asset_id, asset_version)
);

-- One row per distinct published content; release number = rowid.
CREATE TABLE artwork_vocabulary_releases (
  release INTEGER PRIMARY KEY AUTOINCREMENT,
  fingerprint TEXT NOT NULL UNIQUE CHECK (length(fingerprint) = 64),
  matcher_version INTEGER NOT NULL,
  word_count INTEGER NOT NULL,
  override_count INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);

-- Pointer moves. R2 pointers are the truth for what is live; this is history.
CREATE TABLE artwork_vocabulary_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  environment TEXT NOT NULL CHECK (environment IN ('staging','prod')),
  action TEXT NOT NULL CHECK (action IN ('publish','rollback')),
  release INTEGER REFERENCES artwork_vocabulary_releases(release), -- NULL = bundled
  replaced_fingerprint TEXT,
  at TEXT NOT NULL,
  by TEXT NOT NULL
);

-- Who changed what and when (edits only; publish history is above).
CREATE TABLE artwork_vocabulary_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('word','asset')),
  target_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('add','update','rename','retire','reinstate','retag','reset')),
  before TEXT,                          -- JSON, NULL for add
  after TEXT,                           -- JSON, NULL for reset
  at TEXT NOT NULL,
  by TEXT NOT NULL
);
CREATE INDEX idx_artwork_vocabulary_changes_at ON artwork_vocabulary_changes (at);

CREATE TABLE artwork_vocabulary_meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
-- Bumped in the same batch as every edit.
INSERT INTO artwork_vocabulary_meta (key, value) VALUES ('draft_revision', 0);
