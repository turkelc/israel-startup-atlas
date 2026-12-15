# companies.created_at and acquisitions.created_at: schema for Turso

**Status: not applied yet.** Apply it to Turso **before** the `signals-weekly-digest` PR is merged (CLAUDE.md
rule).

`migrate.sql` adds one nullable column to each of two tables: `companies.created_at` and
`acquisitions.created_at`. It is additive only and contains no data. Existing rows stay `NULL`: their real date
is unknown and is never guessed. After the merge, the nightly job writes the time for every new company and new
exit. The weekly digest lists only rows with a date ("added to the Atlas in the last 7 days"), so the first
weeks show only what was added after the merge.

`ALTER TABLE ... ADD COLUMN` fails if the column already exists, so check first (step 1). If either column is
already there, do not run step 2; tell Cem's assistant which one exists.

## Apply
```sh
# 0. Backup
mkdir -p data/backups
B=data/backups/turso-israel-startup-atlas-$(date +%Y-%m-%d-%H%M%S).sql
turso db shell israel-startup-atlas .dump > "$B"
ls -lh "$B"                                   # expect several MB

# 1. Check: expect 0 and 0 (neither column exists yet)
turso db shell israel-startup-atlas "SELECT (SELECT COUNT(*) FROM pragma_table_info('companies') WHERE name='created_at'), (SELECT COUNT(*) FROM pragma_table_info('acquisitions') WHERE name='created_at');"

# 2. Schema
turso db shell israel-startup-atlas < data/migrations/2026-12-15-created-at/migrate.sql

# 3. Check: expect 1 and 1, and both counts of filled values 0
turso db shell israel-startup-atlas "SELECT (SELECT COUNT(*) FROM pragma_table_info('companies') WHERE name='created_at'), (SELECT COUNT(*) FROM pragma_table_info('acquisitions') WHERE name='created_at');"
turso db shell israel-startup-atlas "SELECT (SELECT COUNT(created_at) FROM companies), (SELECT COUNT(created_at) FROM acquisitions);"
```

The backup file is gitignored; delete it once the site works after the merge.

## Undo (only if needed)
Turso supports `ALTER TABLE ... DROP COLUMN`. Run it only before the merge; after the merge the code writes to
these columns:
```sh
turso db shell israel-startup-atlas "ALTER TABLE companies DROP COLUMN created_at; ALTER TABLE acquisitions DROP COLUMN created_at;"
```
