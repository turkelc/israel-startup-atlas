-- Growth Signals: schema for Turso. Additive only; safe to run twice. See README.md.
CREATE TABLE IF NOT EXISTS signal_batches (
  batch_id TEXT PRIMARY KEY,
  format_version INTEGER NOT NULL,
  rules_version TEXT NOT NULL,
  prompt_version TEXT,
  batch_date TEXT NOT NULL,
  jobs_as_of TEXT,
  source_data_as_of TEXT,
  source_hash TEXT NOT NULL,
  population_size INTEGER NOT NULL,
  record_count INTEGER NOT NULL,
  checksum TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  rules_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS company_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id TEXT NOT NULL REFERENCES signal_batches(batch_id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  score_type TEXT NOT NULL,
  score REAL,
  tier INTEGER,
  tier_reason TEXT,
  coverage REAL NOT NULL,
  coverage_label TEXT NOT NULL,
  confidence TEXT NOT NULL,
  display_percentile REAL,
  contributions TEXT NOT NULL,
  rules_version TEXT NOT NULL,
  population_size INTEGER NOT NULL,
  batch_date TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS company_scores_key_idx ON company_scores(batch_id, company_id, score_type);
CREATE INDEX IF NOT EXISTS company_scores_rank_idx ON company_scores(batch_id, score_type, score);

CREATE TABLE IF NOT EXISTS signal_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id TEXT NOT NULL REFERENCES signal_batches(batch_id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  event_type TEXT NOT NULL,
  event_date TEXT,
  facts TEXT NOT NULL,
  source_urls TEXT NOT NULL,
  confidence TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS signal_events_key_idx ON signal_events(batch_id, event_id);
CREATE INDEX IF NOT EXISTS signal_events_company_idx ON signal_events(batch_id, company_id);

CREATE TABLE IF NOT EXISTS account_briefs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id TEXT NOT NULL REFERENCES signal_batches(batch_id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  facts_hash TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  model TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  brief TEXT NOT NULL,
  facts TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS account_briefs_key_idx ON account_briefs(batch_id, company_id);
