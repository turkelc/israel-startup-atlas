# Growth Signals: stored scoring inputs (for custom weights on /signals)

**Status: not applied yet.** Apply it to Turso **before** the `signals-weights-panel` PR is merged (CLAUDE.md rule).

`migrate.sql` creates one table, `signal_inputs (batch_id, company_id, inputs)`. It is additive only:
- no existing table or column changes;
- `CREATE TABLE IF NOT EXISTS`, so running it twice is harmless;
- it contains no data.

From then on, the importer also writes each company's scoring inputs, exactly as the release carried them. The importer already re-checks every official score from these inputs, so `/signals` can rescore with a visitor's weights and still match the official scores at the published weights.

**Nothing changes for batches that are already imported.** They have no rows in this table:
- they stay valid and are shown as before;
- the panel shows "Custom weights are available from the next release";
- the importer refuses nothing new because of this.

Custom weights start with the next release imported after the merge.

## Apply
```sh
# 0. Backup (from the repo root)
mkdir -p data/backups
B=data/backups/turso-israel-startup-atlas-$(date +%Y-%m-%d-%H%M%S).sql; turso db shell israel-startup-atlas .dump > "$B"; ls -lh "$B"

# 1. Schema
turso db shell israel-startup-atlas < data/migrations/2026-12-14-signal-inputs/migrate.sql

# 2. Check: expect "signal_inputs" and 0
turso db shell israel-startup-atlas "SELECT name FROM sqlite_master WHERE type='table' AND name='signal_inputs';"
turso db shell israel-startup-atlas "SELECT COUNT(*) FROM signal_inputs;"
```

After the next "Import Growth Signals" run with apply checked, this should show one row per company in the release:
```sh
turso db shell israel-startup-atlas "SELECT batch_id, COUNT(*) FROM signal_inputs GROUP BY batch_id;"
```

## Order matters
- **The table must exist before the merged code imports a release.** The importer writes to it in the same transaction as the scores. Without the table, the import fails as a whole and writes nothing.
- The page itself is safe either way. With no table, or no rows for the live batch, custom weights stay off.

## Rollback
Revert the PR: the page goes back to the official scores only, and nothing else reads this table. To also remove the table (this deletes only the stored inputs, never scores or batches):
```sql
DROP TABLE IF EXISTS signal_inputs;
```
