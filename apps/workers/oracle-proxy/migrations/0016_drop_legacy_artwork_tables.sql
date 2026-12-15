-- Drop 10 pre-#5977 legacy artwork demand, candidate, and vocabulary tables (#5993).
-- All active artwork telemetry and curation now lives in artwork_gaps,
-- artwork_catalogue_assets, and artwork_cue_aliases.
DROP TABLE IF EXISTS artwork_vocabulary_events;
DROP TABLE IF EXISTS artwork_vocabulary_changes;
DROP TABLE IF EXISTS artwork_vocabulary_releases;
DROP TABLE IF EXISTS artwork_vocabulary_words;
DROP TABLE IF EXISTS artwork_candidate_word_decisions;
DROP TABLE IF EXISTS artwork_candidate_words;
DROP TABLE IF EXISTS artwork_identity_coverage;
DROP TABLE IF EXISTS artwork_identity_demand;
DROP TABLE IF EXISTS artwork_cue_demand_v4;
DROP TABLE IF EXISTS artwork_cue_demand;
