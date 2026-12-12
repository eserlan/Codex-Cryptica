-- Aggregate counts of unknown single words from model-reported visual cues (#5885).
-- No identifiers: no IP, session, user, title, prose or timestamp finer than a UTC day.
CREATE TABLE artwork_candidate_words (
  word TEXT NOT NULL CHECK (length(word) BETWEEN 3 AND 24 AND word = lower(word)
                            AND word NOT GLOB '*[^a-z''-]*'),
  type TEXT NOT NULL CHECK (type IN ('npc','monster','location')),
  genre TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('production','staging')),
  day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  run_count INTEGER NOT NULL DEFAULT 1 CHECK (run_count > 0),
  PRIMARY KEY (word, type, genre, environment, day)
);
CREATE INDEX idx_artwork_candidate_day ON artwork_candidate_words (day);

CREATE TABLE artwork_candidate_word_decisions (
  word TEXT PRIMARY KEY,
  decision TEXT NOT NULL CHECK (decision IN ('ignored','added')),
  decided_at TEXT NOT NULL
);
