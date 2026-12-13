-- Schema for the data-quality branch (13 Dec 2026). Run on Turso BEFORE merging the branch, so the nightly job
-- never runs the new code against the old schema:
--   turso db shell israel-startup-atlas < data/migrate-2026-12-13-dq.sql
-- Re-running it fails on the two ALTER TABLE lines with "duplicate column name": harmless, nothing changes.

-- Preview: should list neither column and no investor_aliases table yet
SELECT name FROM pragma_table_info('companies') WHERE name IN ('tagline_source', 'sector_source');
SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'investor_aliases';

CREATE TABLE IF NOT EXISTS investor_aliases (
  alias_key TEXT PRIMARY KEY,
  alias_name TEXT NOT NULL,
  investor_id INTEGER NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
ALTER TABLE companies ADD COLUMN tagline_source TEXT;
ALTER TABLE companies ADD COLUMN sector_source TEXT;

-- Check: both columns and the table
SELECT name FROM pragma_table_info('companies') WHERE name IN ('tagline_source', 'sector_source');
SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'investor_aliases';
