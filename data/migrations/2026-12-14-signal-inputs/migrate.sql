-- Growth Signals: per-company scoring inputs, so /signals can rescore with custom weights in the browser.
-- Additive only: one new table, nothing else changes. Safe to run twice. Contains no data.
CREATE TABLE IF NOT EXISTS signal_inputs (
  batch_id TEXT NOT NULL REFERENCES signal_batches(batch_id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  inputs TEXT NOT NULL,
  PRIMARY KEY (batch_id, company_id)
);
