# Duplicate rounds and job postings: cleanup for Turso (branch `dedupe-rounds-jobs`)

**Status: not applied yet.** There is no schema change. Decisions: Cem, 15 Dec 2026.

| File | What it does |
|---|---|
| `preview.sql` | Read-only counts. Already run on production on 15 Dec 2026 (results below). |
| `before.sql` | Read-only: exactly the rows `cleanup.sql` will change. |
| `cleanup.sql` | The cleanup: Apptor, job titles, career-page postings listed twice. |
| `check.sql` | Read-only: checks after the cleanup. |
| `onfire.sql` | Approved by Cem on 15 Dec 2026. Run it after the merge, together with `cleanup.sql`. |
| `total-suspects.sql` | Read-only: rounds that may be a total stored as a round (the OnFire pattern). Lists only. |

## Production preview (15 Dec 2026)
- **Round pairs at most 14 days apart:**
  - Apptor #453/#966: a duplicate, merged by this cleanup.
  - Sett #567/#568: two real rounds, left as they are.
  - OnFire #728/#964: see "OnFire" below.
- **Jobs:**
  - 4,806 postings in all.
  - 332 titles with outer spaces.
  - 82 career-page titles glued to a place.
  - 22 extra career-page rows with the same title and place.
  - 46 extra rows sharing an apply link.
  - 757 extra rows that share a title with another posting. These are kept.

### The 46 rows that share an apply link
Examples from the local snapshot, which has 43 of them:
- **One Comeet position listed in several places.** Comeet gives each place its own id but one link. These are real postings and stay. Examples:
  - Fullpath "Senior Backend Engineer": Jerusalem and Tel Aviv.
  - Stampli "Account Executive": Austin, TX and Nashville, TN.
  - Travelier "SEO Specialist (Mid-Level)": Bangkok, Thailand, Serbia, Georgia, Indonesia and Turkey.
- **One shared careers link for different jobs.** These stay. Example: Skapion, where 8 different roles all link to `https://www.skapion.com/careers`.
- **The same career-page posting twice.** This is a real duplicate and is deleted. Example: Corephotonics "Senior Algorithms Engineer" and "SENIOR ALGORITHMS ENGINEER", whose links differ only by a trailing slash.

So the cleanup deletes only career-page postings that have the same company, title, place and link (step C). ATS postings are never deleted. The release QA rule was narrowed the same way: one link with several places or several titles is not a duplicate.

## OnFire (#728 "Seed $20M", #964 "Series A $14M"): not in the cleanup
The source was checked. TechCrunch (27 Oct 2025) writes "coming out of stealth with $20 million in funding". It adds: "This includes a fresh $14 million Series A co-led by … Grove Ventures and TLV Partners". It says IN Venture and LeumiTech 77 "also participated".
- **#728 is not a seed round.** It is the company's total, stored as a round.
- **#964 is the real round.**
- **The remaining $6M** is not tied to any round in the article. No round is created for it.

`onfire.sql` merges #728 into #964:
- #964 gets #728's sources and `reported_total_usd = 20000000`, plus a note that quotes the source.
- #728 is deleted.
- OnFire's total stays $20M, and its last round becomes Series A.

Approved on 15 Dec 2026. Run it after the merge, together with `cleanup.sql`, and then run `check.sql`.

## Apply
Run these steps in order. The cleanup does not depend on the code, so it can run before or after the merge. Running it **after** the merge is better for steps B and C: until the new code is live, the nightly job sync rewrites a company's postings and brings the old titles and duplicates back. After the merge, the nightly sync stops creating them, so B and C only clean up companies whose sync failed.

```sh
# 0. Backup
mkdir -p data/backups
B=data/backups/turso-israel-startup-atlas-$(date +%Y-%m-%d-%H%M%S).sql
turso db shell israel-startup-atlas .dump > "$B"
ls -lh "$B"                                   # expect several MB

# 1. Preview: keep this output (it is the record of what was changed)
turso db shell israel-startup-atlas < data/migrations/2026-12-15-dedupe/before.sql > dedupe-before.txt

# 2. Cleanup
turso db shell israel-startup-atlas < data/migrations/2026-12-15-dedupe/cleanup.sql

# 3. Check
turso db shell israel-startup-atlas < data/migrations/2026-12-15-dedupe/check.sql
```

`dedupe-before.txt` and `dedupe-preview.txt` hold production data. They are written to the repository root: keep
them outside the repository, or delete them once read. `dedupe-preview.txt` is in `.gitignore`.

### Expected check results
- `apptor_rounds` is 1; `round_966_left` is 0; `investors_of_966_left` is 0.
- `apptor_453` shows:
  - Pre-Seed + Seed, 7000000;
  - #966's Google News link in `verify_sources`;
  - notes "Also reported as Seed $5.5M (…)";
  - 2 investors (#966 had none in production).
- `apptor_company`: 7000000, Pre-Seed + Seed, 2026-12-08.
- `titles_with_outer_spaces` is 0, and `web_postings_twice` is 0.
- `onfire_and_sett_untouched`: #567, #568, #728 and #964 unchanged. After `onfire.sql`, #728 is gone.

## Deleted rows (the record)
- **Funding round #966:**
  - Apptor, "Seed", 5500000, announced 2026-12-08;
  - source https://news.google.com/rss/articles/CBMiqAFBVV95cUxQWi1GWWxiUnQyMHA4VExSSjZveU05VVRTMTBXS3BEY3R1aEQ4U1M5ZW1uU2hFZGpuRkN0X3dROGNRTFJjSkpVNTdRLXdGTlNJaUVSX2VkbUxNeUg1QjdVQVY1N2Q5WFV1cy1lbEtxWkhOUVl5RTRiUEdudU9KN0dhYUQxeERTODV6Z1JTMmRrM3UxUENYNHJ5dm5oZkoxV3lMb1hXRkFqMEc?oc=5;
  - verify_sources `[]`; created 2026-12-14T05:19:07.144Z; no investors.
  - Its source and figures are kept on #453.
- **Job postings (step C):** listed by `before.sql` (rows marked `C_delete`). Postings are rebuilt by every nightly sync anyway.
- **`onfire.sql`:** funding round #728 (OnFire, "Seed", 20000000, 2025-10). Its source and second source are kept on #964.

The Growth Signals release that is live now may still list a `funding:966` event. The next published release no longer has it.

## Tested
Each file ran twice on a copy of the local database, after #966 and #964 were added with their production values (plus test investors for #966). The second run changed nothing: the dumps were identical.

The checks passed:
- Apptor has one round and a total of $7M.
- #966's investors moved to #453, and a lead stayed a lead.
- No outer spaces remain.
- The Corephotonics duplicate is gone.
- OnFire has one round: Series A, with a reported total of $20M.
