# Growth Signals: schema for Turso

**Status: not applied yet.** Apply it to Turso **before** the `growth-signals` PR is merged (CLAUDE.md rule).

`migrate.sql` creates four tables and their indexes: `signal_batches`, `company_scores`, `signal_events`,
`account_briefs`. It is additive only: no existing table or column changes. Every statement is
`CREATE ... IF NOT EXISTS`, so running it twice is harmless. It contains no data. The tables stay empty until the
first approved release is imported by the "Import Growth Signals" workflow (manual, never scheduled).

## Apply
```sh
# 0. Backup (run from the repo root, as one line each)
mkdir -p data/backups
B=data/backups/turso-israel-startup-atlas-$(date +%Y-%m-%d-%H%M%S).sql; turso db shell israel-startup-atlas .dump > "$B"; ls -lh "$B"

# 1. Schema
turso db shell israel-startup-atlas < data/migrations/2026-12-14-growth-signals/migrate.sql

# 2. Check: expect the four tables, all empty
turso db shell israel-startup-atlas "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('signal_batches','company_scores','signal_events','account_briefs') ORDER BY name;"
turso db shell israel-startup-atlas "SELECT (SELECT COUNT(*) FROM signal_batches), (SELECT COUNT(*) FROM company_scores);"
```

If the code is deployed before the tables exist, `/signals` shows its empty state ("No published batch yet")
and the import workflow fails before writing anything. The nightly job does not touch these tables.

## Rollback
Revert the PR: the `/signals` page disappears and nothing else reads these tables. To stop showing a batch
without reverting, point the site at no batch: `DELETE FROM meta WHERE key = 'signals_live_batch';`.
Only if the tables must go as well (this deletes every imported batch):
```sql
DROP TABLE IF EXISTS account_briefs;
DROP TABLE IF EXISTS signal_events;
DROP TABLE IF EXISTS company_scores;
DROP TABLE IF EXISTS signal_batches;
DELETE FROM meta WHERE key = 'signals_live_batch';
```
