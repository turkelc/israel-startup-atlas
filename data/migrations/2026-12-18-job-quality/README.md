# Scraped job rows that are not postings (18 Dec 2026)

**Status: not applied, and not needed as written (19 Dec).** Data only: **no schema change**. Branch `job-quality`.

**19 Dec update:**
- After the merge, the nightly jobs sync removed 88 of the 92 listed rows by itself (public export of 19 Dec, 13:12 UTC).
  The sync rebuilds `job_postings` from the board with the new check, and `job_history` closes missing jobs with its
  own `closed` events.
- Four rows are left: Tenna "Join Us!", LayerX "Life At Akamai" (twice) and "Workplace Diversity". The new check
  rejects all four, so those two companies have not synced successfully since the merge.
- `leftover-check.sql` is read-only and shows why.
- `apply.sql` step 2 **deletes** rows from `job_postings`. Do not run it as written.

## What happened
The generic career-page scraper (`ats_provider = 'web'`) saved links that are not job postings. The review queue's 42
`duplicate_job` records showed them:
- team, category and place names ("Sales", "Engineering", "India", "Tel Aviv office", "Hermes");
- page text ("Clear filters", "Browse open roles", "Candidate Privacy Notice", "Life At Akamai");
- codes from Comeet filter links ("FF. 6F.", ". CD.");
- postings of another company: Oasis Security's careers page shows Cyera's Comeet board;
- a wrong website: Zengo's domain in the database (`zengo.co.il`) is a different business with Hebrew ads.

Two root causes are in the code:
- The Comeet and Ashby board regexes rejected dots (`comeet.com/jobs/cyera/17.008`). Such boards were read as web
  pages, and their filter links became "jobs".
- Nothing checked a scraped link before it was saved.

The PR adds `src/lib/job-quality.ts`. Every scraped job is checked before it is saved (`screenScrapedJobs` in
`ats-sync.ts`):
- A team-name title is replaced by the role in the posting's URL, or the job is dropped.
- A board that names another Atlas company is not linked.

ATS API feeds (Greenhouse, Lever, Ashby, Comeet API, Workable, SmartRecruiters) are not screened.

## Numbers
These come from the public source export (`/api/signals/source`, 18 Dec 2026 09:02 UTC), which has 987 web jobs. The
new check gives:

| Result | Jobs |
|---|---|
| Kept | 836 |
| Kept, title taken from the URL (e.g. Sett "Engineering" → "AI Software Engineer") | 59 |
| Dropped (listed in these files) | 92 |

The 92 dropped jobs by reason:

| Reason | Jobs |
|---|---|
| Page text | 32 |
| List page | 15 |
| Team or place name | 11 |
| Code | 9 |
| Posting of Cyera on Oasis Security | 9 |
| Section of a page | 6 |
| Hebrew-only (Zengo) | 4 |
| Another site | 2 |
| Posting of Tripledot Games on Supersonic | 2 |
| Board page | 2 |

The 59 renamed jobs need no SQL: the next sync after the merge writes their new titles.

## Files
| File | What it does |
|---|---|
| `diagnose.sql` | Read-only. Kinds of web jobs (an SQL approximation of the rules), links on another company's board, and configured boards that name another company. |
| `preview.sql` | Read-only. The listed rows still in `job_postings` by reason, their open `job_history` rows, and the boards of companies 2, 263 and 395. |
| `apply.sql` | Writes to the database. Details below. |
| `verify.sql` | Read-only. Checks the result of `apply.sql`. |

What `apply.sql` does, in order:
1. For each open `job_history` row, it writes one `closed` event in `job_events` (run_id `cleanup-2026-12-18`) and closes the row. Nothing is deleted from the archive.
2. It deletes the listed `job_postings` rows. It matches company, apply link and title, and only rows with `ats_provider = 'web'`.
3. It clears the board fields of Oasis Security (263), but only if the board is Cyera's Comeet board.
4. It clears the board fields of Supersonic (395), but only if the board is Tripledot's.

Every statement is matched by company and link, title or job key. Each one is safe to run twice. I tested it on a copy
of the local database: running it twice gave the same result.

## Run (in this order)
1. Optional, read-only:
   ```sh
   turso db shell israel-startup-atlas < data/migrations/2026-12-18-job-quality/diagnose.sql
   ```
2. Read-only:
   ```sh
   turso db shell israel-startup-atlas < data/migrations/2026-12-18-job-quality/preview.sql
   ```
   Expect up to 92 rows across the reasons, and Oasis Security (263) with a Cyera Comeet board.
3. Merge the PR. Run `apply.sql` only **after** the merge, because the old code's next sync would insert the same rows
   again and reopen their history.
4. Write:
   ```sh
   turso db shell israel-startup-atlas < data/migrations/2026-12-18-job-quality/apply.sql
   ```
5. Read-only:
   ```sh
   turso db shell israel-startup-atlas < data/migrations/2026-12-18-job-quality/verify.sql
   ```
   Expect:
   - `postings_left` 0;
   - `open_history_left` 0;
   - `closed_events` equal to the preview's `open_history_rows`;
   - no Cyera or Tripledot board on 263 or 395.

## Manual review (not changed here)
- **Zengo:** the website `zengo.co.il` is a different business. The real site needs to be checked by hand.
- **Entro Security:** `entro.com` looks like a design firm, not the company. The rules do not catch this; its web jobs are still listed.
- **Digitalowl:** its careers link goes to `datavant.com`, possibly after an acquisition. Only the one link is dropped.
- "Grocery Associate" and "Store Manager (WM)" from the review queue are not in the current export, so there is nothing to clean.
