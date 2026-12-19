-- Schema change (additive, nullable). Run once on Turso BEFORE the PR is merged: the merged code reads these columns
-- on every news list. A second run reports "duplicate column name".
ALTER TABLE news_signals ADD COLUMN is_tech INTEGER;
ALTER TABLE news_signals ADD COLUMN tech_reason TEXT;
ALTER TABLE news_signals ADD COLUMN hidden_reason TEXT;
