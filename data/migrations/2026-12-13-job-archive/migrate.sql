-- Job archive (hiring history), 13 Dec 2026. Branch job-archive.
-- Apply to Turso BEFORE the PR is merged:  turso db shell israel-startup-atlas < data/migrations/2026-12-13-job-archive/migrate.sql
-- Additive only: four new tables and their indexes; no existing table changes. Safe to re-run (IF NOT EXISTS).
-- Keep identical to src/db/job-archive-ddl.ts (checked by src/lib/job-history.test.ts).
CREATE TABLE IF NOT EXISTS job_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  job_key TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  department TEXT,
  location TEXT NOT NULL,
  country TEXT,
  is_israel INTEGER NOT NULL DEFAULT 0,
  apply_url TEXT NOT NULL,
  posted_at TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  missed_syncs INTEGER NOT NULL DEFAULT 0,
  closed_at TEXT,
  reopened_count INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS job_history_key_idx ON job_history(company_id, source, job_key);
CREATE INDEX IF NOT EXISTS job_history_open_idx ON job_history(company_id, source, closed_at);

CREATE TABLE IF NOT EXISTS job_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_history_id INTEGER NOT NULL REFERENCES job_history(id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  run_id TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS job_events_company_idx ON job_events(company_id, occurred_at);

CREATE TABLE IF NOT EXISTS job_sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  source TEXT,
  outcome TEXT NOT NULL,
  jobs_found INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  note TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS job_sync_runs_run_company_idx ON job_sync_runs(run_id, company_id);
CREATE INDEX IF NOT EXISTS job_sync_runs_company_idx ON job_sync_runs(company_id, started_at);

CREATE TABLE IF NOT EXISTS job_sync_status (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  last_run_id TEXT NOT NULL,
  source TEXT,
  outcome TEXT NOT NULL,
  jobs_found INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TEXT NOT NULL,
  last_success_at TEXT,
  hold_source TEXT,
  hold_keys_hash TEXT,
  hold_confirmations INTEGER NOT NULL DEFAULT 0,
  note TEXT
);
