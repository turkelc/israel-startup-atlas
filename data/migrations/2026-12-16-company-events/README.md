# company_events and company_event_sources: schema for Turso

**Status: not applied yet.** Apply it to Turso **before** the `company-events` PR is merged (CLAUDE.md rule).

`migrate.sql` creates two new tables and three indexes for Growth Signals Phase 1b (company events from the
news; `docs/growth-signals-discovery.md` Part C). It is additive only: no existing table changes, and it holds no
data. It uses `CREATE ... IF NOT EXISTS`, so running it twice does nothing the second time.

- `company_events`: one row per event (company, type, key, date, status verified / needs_review / expired /
  rejected, how it was verified: source / search / review).
- `company_event_sources`: every article that reported an event (primary key event + URL, so a URL is never
  stored twice for an event).

Until the merge nothing writes to these tables. Until the migration runs, the site and the API show no events
(every read is guarded), but the nightly extraction after the merge needs the tables: hence migration first.

## Apply
```sh
# 0. Backup
mkdir -p data/backups
B=data/backups/turso-israel-startup-atlas-$(date +%Y-%m-%d-%H%M%S).sql
turso db shell israel-startup-atlas .dump > "$B"
ls -lh "$B"                                   # expect several MB

# 1. Check: expect 0 (neither table exists yet)
turso db shell israel-startup-atlas "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('company_events','company_event_sources');"

# 2. Schema
turso db shell israel-startup-atlas < data/migrations/2026-12-16-company-events/migrate.sql

# 3. Check: expect 2 tables, 3 indexes, and 0 rows in each table
turso db shell israel-startup-atlas "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('company_events','company_event_sources');"
turso db shell israel-startup-atlas "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name IN ('company_events_company','company_events_key','company_events_status');"
turso db shell israel-startup-atlas "SELECT (SELECT COUNT(*) FROM company_events), (SELECT COUNT(*) FROM company_event_sources);"
```

The backup file is gitignored; delete it once the site works after the merge.

## Undo (only if needed)
`rollback.sql` drops both tables. Run it only before the merge, or after reverting the PR: after the merge the
nightly job writes to them, and dropping them deletes the recorded events.
```sh
turso db shell israel-startup-atlas < data/migrations/2026-12-16-company-events/rollback.sql
```
