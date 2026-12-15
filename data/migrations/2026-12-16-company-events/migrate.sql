-- Growth Signals Phase 1b: company events from the news. Additive only (two new tables, three indexes).
-- Same statements as src/db/events-ddl.ts (checked by src/lib/company-events.test.ts).
CREATE TABLE IF NOT EXISTS company_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('executive_appointment', 'office_opening', 'hiring_plan', 'product_launch', 'partnership', 'company_acquisition', 'layoff')),
  dedupe_key TEXT NOT NULL,
  event_date TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('verified', 'needs_review', 'expired', 'rejected')),
  verified_by TEXT CHECK (verified_by IS NULL OR verified_by IN ('source', 'search', 'review')),
  review_reason TEXT,
  review_batch_id TEXT,
  verified_at TEXT,
  origin TEXT NOT NULL DEFAULT 'news' CHECK (origin IN ('news', 'search')),
  checks INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS company_events_company ON company_events (company_id, event_date);
CREATE INDEX IF NOT EXISTS company_events_key ON company_events (company_id, event_type, dedupe_key);
CREATE INDEX IF NOT EXISTS company_events_status ON company_events (status, created_at);
CREATE TABLE IF NOT EXISTS company_event_sources (
  event_id INTEGER NOT NULL REFERENCES company_events(id),
  url TEXT NOT NULL,
  title TEXT,
  outlet TEXT,
  published_at TEXT,
  quote TEXT,
  verbatim INTEGER NOT NULL DEFAULT 0,
  found_by TEXT NOT NULL DEFAULT 'news' CHECK (found_by IN ('news', 'search')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (event_id, url)
);
