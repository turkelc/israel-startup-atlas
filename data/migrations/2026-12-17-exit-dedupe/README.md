# Exit duplicates: Swarmly and Vetric (17 Dec 2026)

**Status: not applied yet.** Branch `exit-dedupe-jobs-sort`.

**This includes a schema change:** `schema.sql` adds `acquisitions.other_sources`. It must run on Turso **before the
PR is merged**, because the merged code reads the column on every exit.

The ids are **production ids**, read from the live site's public API (`/api/companies/swarmly`, `/api/companies/vetric`)
on 17 Dec 2026:
- company 1000 `swarmly`, exits 190, 192, 194, 195
- company 1002 `vetric`, exits 193 (Cellebrite) and 196 (סלברייט)

## What happened
- **Swarmly (4 exits, 16 Dec):** four outlets reported one deal, naming the buyer "Israeli defence company",
  "Israeli defense group", "SK Group" and "Israeli Group". Exit dedupe compared buyer names only, so it opened one exit
  per report. Swarmly is a Cypriot drone maker. It became visible because the evidence check accepted
  "Israeli defence company" from the headline, but those words describe the **buyer**.
- **Vetric (2 exits):** "Cellebrite" (English article) and "סלברייט" (Globes' Hebrew article) are the same deal.

The code in the PR stops both (`src/lib/exit-dedupe.ts`, `ingest.ingestExit`, `news-extract.evidenceIsNotTheTarget`):
- **Same exit:** same target within 30 days, where one of the buyer names is a description or Hebrew. The report becomes
  one more source in `other_sources`, and the exit keeps the most specific buyer name.
- **Separate exits:** two different named buyers stay apart.
- **Evidence:** for an acquisition, an "Israeli ..." that is the buyer, or the outlet's own name, no longer counts as
  evidence about the target. Such a new company is created hidden (`pending review: Israeli origin not stated in the
  source`) and listed in the morning health mail.

## What the files change
- **`schema.sql`:** `ALTER TABLE acquisitions ADD COLUMN other_sources TEXT;` (additive, nullable). Run it once; a second
  run reports "duplicate column".
- **`apply.sql`:**
  - **Swarmly:** company 1000 gets `hidden_reason = 'not an Israeli company: …'`. Its 4 exits stay in the database, and a
    hidden company's exits are not listed or counted anywhere. Nothing is deleted.
  - **Vetric:** exit 193 is kept, with the buyer name "Cellebrite". Its main source becomes the Globes article (the
    publisher's page, as the code does), and the Google News link moves to `other_sources`. Exit 196 is then deleted; its
    only unique data was its source URL, which is now on 193. Vetric's status, valuation ($60M) and "Acquisition by
    Cellebrite" stay the same.
- Every statement checks its rows by id together with the slug, the target or the buyer name, so it is safe to run twice.
- **`find-duplicates.sql`:** read-only. It finds other exit pairs: the same company within 30 days, or the same buyer at
  any date. Each pair gets a hint ('description', 'hebrew', 'two named buyers', 'same buyer').

## Run (in this order)
1. Preview:
   ```sh
   turso db shell israel-startup-atlas < data/migrations/2026-12-17-exit-dedupe/preview.sql
   ```
   Expect 2 companies (Swarmly visible, Vetric), 4 Swarmly exits, and Vetric 193 "Cellebrite" + 196 "סלברייט". If a row
   is missing or differs, stop.
2. Schema change:
   ```sh
   turso db shell israel-startup-atlas < data/migrations/2026-12-17-exit-dedupe/schema.sql
   ```
3. Apply and verify:
   ```sh
   turso db shell israel-startup-atlas < data/migrations/2026-12-17-exit-dedupe/apply.sql
   turso db shell israel-startup-atlas < data/migrations/2026-12-17-exit-dedupe/verify.sql
   ```
   Expect:
   - `swarmly_hidden 1`, `swarmly_exits_kept 4`, `vetric_exits 1`
   - exit 193 with the Globes URL as `source_url` and the Google News URL in `other_sources`
   - Vetric still `Acquired | Acquisition by Cellebrite | 60000000`
4. Optional, read-only:
   ```sh
   turso db shell israel-startup-atlas < data/migrations/2026-12-17-exit-dedupe/find-duplicates.sql
   ```
   Send the output; a fix for the real pairs is written separately.

Tested on a copy of the local database with the production rows recreated: schema, preview, apply twice, verify and
find-duplicates; the same result after the second apply.

## Undo
```sql
UPDATE companies SET hidden_reason = NULL WHERE id = 1000 AND slug = 'swarmly';
INSERT INTO acquisitions (id, target_company_id, target_name, acquirer_name, announced_date, price_usd, deal_status, exit_type, summary, source_url, created_at)
VALUES (196, 1002, 'Vetric', 'סלברייט', '2026-12-16', 60000000, 'Announced', 'Acquisition', 'שלושה יזמים בני 26 מוכרים את הסטארט־אפ שלהם ב־60 מיליון דולר',
  'https://www.globes.co.il/news/article.aspx?did=1001567749#utm_source=RSS', '2026-12-16T17:47:31.787Z');
UPDATE acquisitions SET source_url = json_extract(other_sources, '$[0]'), other_sources = NULL WHERE id = 193 AND target_company_id = 1002;
```
The column itself can stay; removing it is `ALTER TABLE acquisitions DROP COLUMN other_sources;`, and only after the code is reverted.
