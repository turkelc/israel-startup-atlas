-- SCHEMA CHANGE (run BEFORE merging the exit-dedupe PR): other articles that reported the same exit, a JSON array.
-- The merged code reads this column on every exit; without it the site and the nightly fail.
-- Additive and nullable: existing rows and the current code are not affected. Run once (a second run says "duplicate column").
ALTER TABLE acquisitions ADD COLUMN other_sources TEXT;
