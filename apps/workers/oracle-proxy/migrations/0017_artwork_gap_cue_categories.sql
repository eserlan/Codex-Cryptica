-- Persist categorized visual cues on artwork_gaps so NPC features and
-- setting/mood/time context reach Admin triage and Studio seeding intact.
ALTER TABLE artwork_gaps ADD COLUMN feature_cues TEXT NOT NULL DEFAULT '[]';
ALTER TABLE artwork_gaps ADD COLUMN setting_cues TEXT NOT NULL DEFAULT '[]';
ALTER TABLE artwork_gaps ADD COLUMN mood_cues TEXT NOT NULL DEFAULT '[]';
ALTER TABLE artwork_gaps ADD COLUMN time_cues TEXT NOT NULL DEFAULT '[]';
