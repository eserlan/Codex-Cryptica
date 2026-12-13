-- Additive. NULL means the reviewed vocabulary bundled with the matcher, so
-- every existing row keeps its signature and bundled reports still aggregate
-- with it. A non-null value is the fingerprint of the vocabulary document the
-- report was produced under.
ALTER TABLE artwork_cue_demand_v4 ADD COLUMN vocabulary_version TEXT;
