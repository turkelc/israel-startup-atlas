-- New columns used by the code from 13 Dec 2026. Run on Turso BEFORE pushing that code:
--   turso db shell israel-startup-atlas < data/migrate-2026-12-13.sql
ALTER TABLE job_postings ADD COLUMN first_seen_at TEXT;
UPDATE job_postings SET first_seen_at = synced_at WHERE first_seen_at IS NULL;
ALTER TABLE acquisitions ADD COLUMN exit_type TEXT NOT NULL DEFAULT 'Acquisition';
