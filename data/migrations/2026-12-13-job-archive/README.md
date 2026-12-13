# Job archive (hiring history): schema for Turso

**Status: not applied yet.** Apply it to Turso **before** the `job-archive` PR is merged (CLAUDE.md rule).

`migrate.sql` creates four tables and their indexes: `job_history`, `job_events`, `job_sync_runs`,
`job_sync_status`. It is additive only: no existing table or column changes. Every statement is
`CREATE ... IF NOT EXISTS`, so running it twice is harmless. It contains no data, and no backfill is needed: the
first nightly run after the merge fills the history and carries `first_seen_at` over from `job_postings`.

## Apply
```sh
# 0. Backup (the same command as the 13 Dec data-quality run)
mkdir -p data/backups
B=data/backups/turso-israel-startup-atlas-$(date +%Y-%m-%d-%H%M%S).sql
turso db shell israel-startup-atlas .dump > "$B"
ls -lh "$B"                                   # expect several MB

# 1. Schema
turso db shell israel-startup-atlas < data/migrations/2026-12-13-job-archive/migrate.sql

# 2. Check: expect the four tables, all empty
turso db shell israel-startup-atlas "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('job_history','job_events','job_sync_runs','job_sync_status') ORDER BY name;"
turso db shell israel-startup-atlas "SELECT (SELECT COUNT(*) FROM job_history), (SELECT COUNT(*) FROM job_sync_runs);"
```

After the merge, the next nightly run writes one `job_sync_runs` row per company and an `opened` event per open
job (detail "initial import"). The `ats_jobs` line in `sync_logs` ends with
"Job archive: run <id>, N recorded, M failed".

If the code runs before the tables exist, the archive write fails for each company, "M failed" is counted, and the
job sync itself is unaffected.

## Rollback
Revert the PR: history writes stop, and the site is unaffected because no page reads these tables.
Only if the tables must go as well, run this (it deletes the collected history):
```sql
DROP TABLE IF EXISTS job_events;
DROP TABLE IF EXISTS job_history;
DROP TABLE IF EXISTS job_sync_runs;
DROP TABLE IF EXISTS job_sync_status;
```

## Setting
`JOB_DROP_CONFIRMATIONS` (environment, default 2) is the number of identical refreshes needed before a large drop
(fewer than half of at least 10 open jobs) closes jobs. It is not set in the workflow, so the default applies.

Design and rules: `docs/growth-signals-discovery.md`, section 9, on the `growth-signals-discovery` branch.
