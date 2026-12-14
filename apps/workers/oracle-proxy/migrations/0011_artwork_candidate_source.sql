-- Tag candidate words by extraction origin (#5949).
ALTER TABLE artwork_candidate_words
  ADD COLUMN source TEXT NOT NULL DEFAULT 'unknown'
  CHECK (source IN ('role', 'ancestry', 'visual-cue', 'unknown'));
CREATE INDEX idx_artwork_candidate_source ON artwork_candidate_words (source);
