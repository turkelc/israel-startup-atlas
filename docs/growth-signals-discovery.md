# Growth Signals & GTM Intelligence: discovery and Phase 1 plan

Status: planning only. Nothing has been implemented, no data was changed, Turso was not touched.
Branch: `growth-signals-discovery`.
- Version 2 (13 Dec 2026): the plan follows Cem's Phase 1 brief, a 4-day MVP plus a separate job-archive PR.
- Version 3 (13 Dec 2026): Cem's decisions on the open questions (see "Decisions") and seven corrections:
  closure guard, job events, sync run history, web job keys, fixed-bound log scaling, confirmed zero, score
  metadata.

All numbers come from read-only queries on the local snapshot `data/il-finder.db` (jobs synced 12 Dec 2026).
Turso has the same structure with slightly different counts. Recheck the numbers against Turso before launch.

## Summary

- **The 4-day box is realistic only with cuts.**
  - The full Phase 1 spec is about 6–6.5 working days: the job-archive PR (about 1 day) + the MVP (4 days) +
    executive appointments from news (about 1–1.5 days).
  - I recommend running the archive PR **before** the 4 days, because its history clock should start now.
  - I recommend moving **news-based executive appointments** to a follow-up (Phase 1b, section 7). Today's news
    feeds only search for funding and M&A: 0 of the 70 stored headlines are appointments. Building the extractor
    change now would add work for almost no data in the first weeks.
  - Nothing is cut from security, data integrity or essential QA.
- **New findings from the code** that shape the archive PR:
  1. The job sync cannot tell "no open jobs" from "the source failed". ATS errors are swallowed, and an empty
     result keeps the company's old rows.
  2. Web-scraped job IDs are effectively list positions, so they are not stable.
  3. Job titles that look executive are noisy ("Chief of Staff", "Chief Meteorologist").
- **Architecture as decided:**
  - Sheets: rules and review.
  - Apps Script: calculation, briefs, QA and release.
  - TypeScript: ingestion, database, website, importer.
  - GitHub Actions: pulls approved releases into Turso.
  - Scoring code is written once, in Apps Script-compatible JavaScript. The repo tests run it, and the importer
    re-runs it to re-check every score.

Part A records what the discovery found; Part B is the plan.

## Decisions (Cem, 13 Dec 2026)

| # | Question | Decision |
|---|---|---|
| 1 | Executive appointments from news | Moved to Phase 1b. Open executive roles from job titles stay in Phase 1, with noise such as "Chief of Staff" filtered out |
| 2 | GitHub → Google access | Keyless (Workload Identity Federation). If the setup takes more than about an hour, fall back to a read-only service-account key stored as a GitHub secret |
| 3 | Google account | Personal account (consumer quotas: 6 min per run, 90 min of trigger time per day) |
| 4 | Acquired and public companies | Keep the Growth score, no opportunity tiers |
| 5 | Companies with too little data | Hidden on `/signals`, with a visible count of how many are hidden |
| 6 | Web-scraped jobs | Half weight in hiring volume, left out of the country breakdown |
| 7 | Consumer-facing signal | Kept at low weight, clearly labeled as inferred |
| 8 | Import trigger | Manual "Run workflow" only in Phase 1 |
| 9 | Apps Script | Bound to the sheet |
| 10 | Job-archive PR | Start now on `job-archive` from an up-to-date `main`, with tests and the Turso schema SQL; Cem applies the schema before merging |

**Corrections, also Cem, 13 Dec 2026.** These are folded into sections 9, 11 and 13.
1. Closure guard: a large drop closes nothing until the same smaller set is confirmed by N consecutive
   successful refreshes (N configurable, default 2).
2. A `job_events` table records every state change (opened, closed, reopened) with a timestamp and run id.
3. A `job_sync_runs` table keeps one row per company per sync run, so "4 successful refreshes over 28 days" can be
   checked.
4. Web job keys: only the scheme and host are lowercased; tracking parameters are stripped with the existing
   helper; the path and the rest of the query stay case-sensitive.
5. Scoring uses log scaling with fixed, configurable bounds instead of percentiles, so scores are absolute and
   comparable across batches. Percentiles are for display only.
6. A confirmed zero open jobs always gives a hiring activity score of 0.
7. Every score stores the rules version, population size and batch date. Scores are comparable only within the
   same rules version.

---

# Part A. Discovery findings

## 1. Schema and relevant fields
Source: `src/db/schema.ts`.

| Table | Relevant fields |
|---|---|
| `companies` | `id`, `slug`, `name`, `tagline`, `sector`, `status`, `total_funding_usd`, `last_round_type`, `last_round_date`, `latest_valuation_usd`, `ats_provider`, `careers_url`, `website_status`, `hidden_reason` |
| `funding_rounds` | `company_id`, `round_type`, `announced_date` (YYYY-MM or YYYY-MM-DD), `amount_usd`, `source_url`, `verify_status`, `verify_sources` |
| `round_investors` + `investors` | `is_lead`, `source_urls`, investor `name`, `type` |
| `acquisitions` | `exit_type`, `announced_date`, `target_company_id` |
| `job_postings` | `company_id`, `external_id`, `title`, `department`, `location`, `is_israel`, `ats_provider`, `apply_url`, `posted_at`, `synced_at`, `first_seen_at` |
| `news_signals` | `title`, `url`, `published_at`, `summary`, `signal_type`, `extracted_at` |
| `sync_logs`, `meta` | run history, key-value settings |

These are empty for every company: `employees_range`, `founded_year`, `linkedin_url` (0 of 704). So there is no
company size, and hiring cannot be compared to headcount.

## 2. Available data
Visible means `hidden_reason IS NULL`.

| Item | Count |
|---|---:|
| Companies, all / visible / visible and Active | 788 / 704 / 604 |
| Visible with funding rounds / with a 2026 round | 435 / 232 |
| Funding rounds (all have `source_url`) / with amount | 723 / 707 |
| Last round in the last 90 days / 3–6 months / 6–12 months | 45 / 70 / 117 |
| Job postings / visible companies with any open job | 3,001 / 228 |
| Jobs by location: Israel / elsewhere (country or region) / "Unspecified" | 475 / 1,409 / 1,117 |
| Visible companies with a 2026 round and open jobs | 99 |
| Job titles that look like C-level or VP (rough match, includes noise) | 46 |
| News headlines stored / matching appointment words | 70 / 0 |

## 3. Data quality

- **Job sources differ a lot in quality.**

  | Source | Jobs | With department | With posted date | Unclassified by a 10-rule test |
  |---|---:|---:|---:|---:|
  | ATS APIs (Greenhouse, Comeet, Ashby, SmartRecruiters, Lever) | 1,882 | 844 | 1,882 | 11% |
  | Generic web scraper | 1,119 | 0 | 2 | 23%, with junk titles ("Career", "PT Jobs") and the location glued onto the title |

- **Title classification by rules is feasible.**
  - 10 ordered keyword rules classify 84% of titles.
  - 719 titles match more than one rule, for example "Sales Engineer", so rules need an explicit priority.
  - Greenhouse (920 jobs) provides no department today.
- **Executive titles need exclusions.** A rough match finds 46 titles, among them "Chief of Staff",
  "Chief Meteorologist", "CTO Operations Engineer" and "Regional VP Sales". The rules need exclusions and a
  definition of what counts as VP level.
- **Funding dates:** 307 of 723 are month precision only, so recency is computed per month.
- **Funding sources:** 157 rounds have only one source ("no matching article" / "no article found"). They get
  lower confidence but are never excluded.
- **Sectors:** 160 visible companies (23%) are still "Other". Taglines exist for 635; real descriptions only
  for 14.

## 4. Job history and sync behavior
Findings in `src/lib/ats-sync.ts`:
- **Jobs are replaced on every successful sync.** Each company's jobs are deleted and the open ones reinserted
  (around line 795). `first_seen_at` is carried over by `external_id`. A closed job leaves no trace.
- **History covers one day.** All `first_seen_at` values are 12 Dec 2026 locally. On Turso they are the 13 Dec
  backfill.
- **Failures are invisible.**
  - The ATS fetch failures fall into `catch { jobs = [] }` (around line 728). The sync then tries the career
    page, and if that finds nothing it returns status `ok` with 0 jobs **and leaves the old rows in place**.
  - So "confirmed zero open jobs", "source failed" and "no source" cannot be told apart, and no per-company
    sync outcome is stored.
- **Web job IDs are not stable.**
  - Web-scraped jobs use `web-<index>-<first 18 base64 chars of the URL>`, and Comeet links
    `comeet-link-<index>-…`.
  - The base64 prefix is nearly the same for every job of a company, so the ID is effectively the list
    position. A reordered page would look like jobs closing and opening.
  - JSON-LD jobs use the first 20 base64 characters of the URL, which can collide.
- **`posted_at` is the real ATS publish date** (63% of jobs). It shows "recent postings" among jobs still open,
  which is biased toward survivors. It is not velocity.

## 5. API endpoints
All are public GET routes. The middleware (`src/middleware.ts`) blocks non-GET API requests and the admin routes
on Vercel.

| Endpoint | Returns | Problem for Apps Script |
|---|---|---|
| `/api/companies` | company list | no rounds, sources or coverage |
| `/api/companies/[slug]` | one company with its rounds | about 435 calls to get all rounds |
| `/api/jobs` | all visible jobs | no coverage state, no country, no stable keys |

Conclusion: add one aggregated read-only endpoint (section 13).

## 6. Refresh architecture
- `nightly.yml` runs at 01:17 UTC and calls `scripts/nightly.ts` against Turso: news → extraction (Gemini)
  → enrich → verify rounds → websites → logos → funding history → board discovery → jobs.
- Each step is isolated; one failure doesn't stop the others.
- Secrets live only in GitHub and Vercel.
- `src/lib/data-quality.ts` already has hard and trend checks.
- News feeds (`news-sync.ts`): 6 Google News queries about funding and acquisitions, plus Globes.
- The extractor (`news-extract.ts`) classifies headlines in batches of 15 into `funding | acquisition | ipo`.

---

# Part B. Phase 1 plan

## 7. Time box: verdict, cuts and what stays

**Verdict.** About 4 working days for the MVP is achievable on these conditions:
- the job-archive PR is done first, as a separate PR (about 1 day);
- the cuts below are accepted;
- Cem's manual setup (about 3–4 hours in total) runs in parallel;
- reviews come back the same day.

The full spec as written is about 6–6.5 days.

**Cut or simplified to fit the 4 days, recommended:**

| # | Item | Instead in Phase 1 | Later |
|---|---|---|---|
| 1 | Executive appointments from news (4b), **decided** | The data model gets the `executive_appointment` event type, and the UI shows "No appointments tracked yet" | Phase 1b, about 1–1.5 days: appointment feeds, extractor enum, article fetch + verbatim check, `company_events` table |
| 2 | Charts | Hiring by function and countries as compact Tailwind bars and chips | charts later |
| 3 | Demo video | Screenshots + written walkthrough in Phase 1 | Cem records about 1 h later |
| 4 | Accuracy sample size | 100 titles reviewed by hand (stratified by source) | 300+ |
| 5 | Rules changelog tab | Each publish writes a `rules_publish` row (version, reason, old → new) to QA & Run Logs | own tab |
| 6 | Briefs | Tier 1 companies only, at most 30 per run | Tier 2, more fields |
| 7 | "Consumer-facing model" signal (Digital Advertising) | Tagline keyword rule, low weight, labeled *inferred from tagline*; can be switched off in Sheets | proper business-model data |
| 8 | Greenhouse departments | not fetched; title rules cover it | ingestion improvement |
| 9 | Scheduled release | Refresh + recalc + QA run daily by trigger; **approval, publish and the Turso import stay manual** (decision 8) | scheduled import |

**Not cut:**
- read-only, keyless (or read-only) Google access;
- atomic, idempotent import with checksum and stale/duplicate rejection;
- the importer re-checking every score;
- AI fact validation and the review gate;
- coverage states;
- every test in section 16.

**By design, nothing in Phase 1 claims history:** no velocity, no "new country", no closures read as hires.

## 8. Responsibilities

| Layer | Does | Does not |
|---|---|---|
| TypeScript | ingestion (unchanged); job archive + sync outcomes; `/api/signals/source`; importer; `/signals` page; methodology; data-quality checks | business rules |
| Google Sheets | draft and active rules, simulator, review decisions, release snapshot, run logs | hold secrets; serve the website |
| Apps Script | fetch, classify, score, tier, simulate, briefs, QA, release, menu, triggers | ingestion; writing to Turso |
| GitHub Actions | nightly (unchanged); `signals-import` reads the approved release, validates, writes in one transaction | rules |

Shared scoring code lives in `sheets/src/core/*.js`:
- It is plain JavaScript with no Google services.
- Apps Script loads it as script files.
- Node loads it through a small `module.exports` guard.
- `npm test` and the importer use the same files, so there is one implementation.

## 9. Prerequisite: job-archive PR (branch `job-archive`, about 1 day)

**Goal.** Start reliable hiring history now, without changing what the site shows. `job_postings` and its sync
behavior stay as they are. The history is written next to it, after the existing write.

### Design
1. **Stable job key**, from the external id format:
   - ATS API jobs (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Comeet API): the provider's job id.
   - Web, JSON-LD and Comeet-link jobs: their external ids start with `web-`, `jsonld-` or `comeet-link-`. Their
     key is `u:` + SHA-1 of the normalized apply URL + `|` + the title (whitespace collapsed, lowercased).
     The list index is never used.
   - **URL normalization (correction 4):**
     - `stripTrackingParams` (the existing helper) removes `utm_*`, `pms_*` and parameters holding an email;
     - only the scheme and host are lowercased;
     - the path and the remaining query keep their case;
     - the fragment and a trailing slash on the path are dropped.
2. **Run id.** `syncAllCompanyJobs` creates one run id. A direct single-company sync (the company page button)
   gets its own.
3. **Outcome per company and run.**

   | Outcome | Meaning | History |
   |---|---|---|
   | `ok` | jobs were listed (ATS API, a discovered board or the career page) | updated |
   | `empty` | the configured ATS API answered successfully with no jobs, and the career page found none either: **confirmed zero** | updated (open jobs of that source become missed) |
   | `failed` | the ATS API threw an error and the fallback found nothing, or the sync itself failed | untouched |
   | `no_source` | no ATS configured and the career page scan found no jobs (a scraper cannot confirm zero) | untouched |

   - Errors are now recorded instead of silently swallowed; the fallback logic itself is unchanged.
   - Each run writes one `job_sync_runs` row per company (correction 3) and updates `job_sync_status`.
4. **History update.** It runs only for `ok` / `empty`, and **only against open jobs of the same source**. So a
   web fallback after an ATS failure never closes jobs that came from the ATS.
   - **New key:** insert. `first_seen_at` is carried over from `job_postings` when the job is already there;
     otherwise it is now. Event `opened`.
   - **Seen again:** `last_seen_at` = now, `missed_syncs` = 0. Title, location, department, URL and country are
     updated if they changed.
   - **Seen after being closed:** clear `closed_at` and add 1 to `reopened_count`; `first_seen_at` is kept. Event
     `reopened`.
   - **Open but not seen:** add 1 to `missed_syncs`. When `missed_syncs` reaches the threshold for the source
     (ATS 1, web 2) and no hold is active, set `closed_at` = the run time. The job disappeared some time between
     `last_seen_at` and `closed_at`. Event `closed`.
5. **Closure guard (correction 1).** A refresh is a *drop* when it sees fewer than 50% of the open jobs of that
   source and there were at least 10.
   - On a drop, nothing is closed. `job_sync_status` stores the source, a hash of the seen key set and
     `hold_confirmations` = 1.
   - On the next successful refresh: if it shows the **same set**, the counter goes up. Once it reaches N
     (`JOB_DROP_CONFIRMATIONS`, default 2), the hold is released and the missing jobs are closed in that run,
     with event detail "drop confirmed after N refreshes". A different set restarts the counter at 1.
   - A refresh that is not a drop clears the hold.
   - `missed_syncs` keeps counting during a hold. A source whose job list keeps changing stays on hold, which is
     conservative and logged.
   - Real downsizing is therefore recorded, only later.
6. **Events (correction 2).** `job_events` stores `opened`, `closed` and `reopened` with `occurred_at`, `run_id`
   and an optional detail.
   - The first nightly after the merge records an `opened` event per existing job, dated with its carried-over
     `first_seen_at`, with detail "initial import".
7. **Country.** `jobCountry(location)` is a pure function in `src/lib/geo.ts`.
   - It returns an ISO 3166 alpha-2 code only when the location names exactly one country (country name or
     code, US state, or a known city). Israel comes from `isIsraelLocation`.
   - "Remote", regions (EMEA, "West Coast"), several countries and "Unspecified" give NULL.
   - Web-scraped jobs are stored with their country but left out of the country breakdown at scoring time
     (decision 6).
8. **No backfill SQL.** The first nightly sync after the merge creates the history from the live job lists,
   carrying `first_seen_at` over from `job_postings`. This avoids computing SHA-1 keys in SQL, which
   SQLite/Turso cannot do without an extension. A company whose first sync fails is added on a later night.
9. **Growth and retention.**
   - `job_history`: one row per stable job ever seen. About 3k now plus new postings, estimated under 100k rows
     in the first year.
   - `job_events`: about 1–3 per job.
   - `job_sync_runs`: one row per attempted company per run, about 600–700 a night, about 250k a year.
   - No deletion in Phase 1. Retention is revisited at 1M rows in total. Companies are never deleted.
   - Dedup: unique `(company_id, source, job_key)` for jobs, unique `(run_id, company_id)` for runs.
   - Writes are batched per company: one UPDATE for all seen jobs and one for all missed jobs, so the nightly run
     adds a few hundred statements, not thousands.
10. **Failure isolation.** An error while writing history never changes the job sync's result. It is counted in
    the `ats_jobs` `sync_logs` message and logged to the console.
11. **Rollback.** Everything is additive. Reverting the code stops history writes; the site is unaffected because
    no page reads these tables. The tables can stay (harmless) or be dropped by hand.
12. **Rules.**
    - Closures are never read as hires.
    - Velocity and "new country" (Phase 2) require at least 28 days of history and at least 4 successful runs
      (`ok`/`empty`) for the company. Both can be checked with `job_sync_runs`.

### Schema SQL: Cem applies to Turso before the PR is merged
The file is in the PR: `data/migrations/2026-12-13-job-archive/migrate.sql`, with a README. It contains only
`CREATE ... IF NOT EXISTS` statements, so it is safe to re-run and changes no existing table.

```sql
CREATE TABLE IF NOT EXISTS job_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  source TEXT NOT NULL,                 -- greenhouse | lever | ashby | workable | smartrecruiters | comeet | web
  job_key TEXT NOT NULL,                -- stable key (design point 1)
  external_id TEXT NOT NULL,            -- last external id seen
  title TEXT NOT NULL,
  department TEXT,
  location TEXT NOT NULL,
  country TEXT,                         -- ISO 3166 alpha-2 when the location names one country, else NULL
  is_israel INTEGER NOT NULL DEFAULT 0,
  apply_url TEXT NOT NULL,
  posted_at TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  missed_syncs INTEGER NOT NULL DEFAULT 0,
  closed_at TEXT,                       -- run time at which the closure was confirmed
  reopened_count INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS job_history_key_idx ON job_history(company_id, source, job_key);
CREATE INDEX IF NOT EXISTS job_history_open_idx ON job_history(company_id, source, closed_at);

CREATE TABLE IF NOT EXISTS job_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_history_id INTEGER NOT NULL REFERENCES job_history(id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL,
  event_type TEXT NOT NULL,             -- opened | closed | reopened
  occurred_at TEXT NOT NULL,
  run_id TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS job_events_company_idx ON job_events(company_id, occurred_at);

CREATE TABLE IF NOT EXISTS job_sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  source TEXT,
  outcome TEXT NOT NULL,                -- ok | empty | failed | no_source
  jobs_found INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  note TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS job_sync_runs_run_company_idx ON job_sync_runs(run_id, company_id);
CREATE INDEX IF NOT EXISTS job_sync_runs_company_idx ON job_sync_runs(company_id, started_at);

CREATE TABLE IF NOT EXISTS job_sync_status (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  last_run_id TEXT NOT NULL,
  source TEXT,
  outcome TEXT NOT NULL,
  jobs_found INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TEXT NOT NULL,
  last_success_at TEXT,                 -- last ok or empty
  hold_source TEXT,                     -- closure guard (design point 5)
  hold_keys_hash TEXT,
  hold_confirmations INTEGER NOT NULL DEFAULT 0,
  note TEXT
);
```

### Tests
Pure functions with `node:test`; the database step is tested on a temporary SQLite file.
- **Keys:** the stable key ignores list order and tracking parameters; the host is case-insensitive; the path and
  query are case-sensitive.
- **Outcomes:** a failed or `no_source` refresh changes no history.
- **Closing:** `empty` from an ATS closes open ATS jobs; a web job needs 2 misses; a web fallback never closes
  ATS jobs.
- **Closure guard:** a drop holds; the same set N times closes; a different set restarts; a normal refresh clears
  the hold.
- **Reopening:** keeps `first_seen_at`, adds 1 to `reopened_count`, writes a `reopened` event.
- **Records:** every run writes one `job_sync_runs` row per company; events carry the run id.
- **`jobCountry`:** "Tel Aviv, Israel" → IL; "New York, NY" → US; "Chicago, IL" → US; "Remote" → NULL;
  "Remote (United States | Canada)" → NULL; "Unspecified" → NULL.
- **Existing behavior:** `job_postings` rows are written exactly as before.

## 10. Signals and event model (Phase 1)

### Observed facts, exported by TypeScript and classified by Apps Script

| Signal | Inputs | Notes |
|---|---|---|
| Funding | rounds: amount, stage (`roundCategory`), date, investors (lead marked), source URLs, verify status | month precision dates |
| Hiring by function | all open jobs globally, classified into: Sales & BD, Marketing & Growth, Engineering, Data & AI, Product, Customer Success, HR & Recruitment, Finance, Operations, Executive & Leadership, Other / Unclassified | non-job titles ("Career", "Careers", "Jobs", "Open positions", "PT Jobs", bare locations) excluded by an `exclude` rule |
| International hiring | ATS jobs with a single-country `country`: Israel vs abroad, list of countries | "Unspecified" and web-scraped jobs count in totals, not geography (decision 6); nothing is labeled "new" in Phase 1 |
| Open executive roles | C-level and VP titles with exclusions ("Chief of Staff", "Chief Meteorologist" and other non-executive uses of "Chief"; titles where "CTO"/"VP" is part of another role) | labeled "Hiring for", never as an appointment (decision 1) |
| Executive appointments | event type defined, no data in Phase 1 (cut 1) | Phase 1b: name and title verbatim in the article; company id, name, title, function, appointment date if stated, publication date, source URL |

### Coverage state per company
This comes from `job_sync_status` and is exported with each company:

| State | Condition | Effect on scores |
|---|---|---|
| `confirmed_zero` | `empty` | hiring activity = 0 (correction 6) |
| `covered` | `ok` from an ATS API | counted |
| `covered_partial` | `ok` from web | counted at the web weight |
| `stale` | last success more than 3 days ago | data not used |
| `failed` | failed | data not used |
| `no_source` | nothing to fetch | data not used |

States whose data is not used count as **missing, never as zero**.

### Typed event model: the release and Turso read model
```
event = { event_id, company_id, event_type, event_date, facts{...}, source_url[], confidence }
event_type ∈ funding | hiring_snapshot | executive_role_open | executive_appointment
```
- `funding` refers to `funding_rounds.id`, which stays the source of truth.
- `hiring_snapshot` holds per-company counts by function and country as of the source date, plus coverage.
- `executive_role_open` refers to the job ids.
- A new type is a new `event_type` value plus a payload; the tables don't change. No other types are designed now.

## 11. Scoring

All scores are 0–100 on **absolute scales**: fixed bounds set in the Scoring Rules tab, not ranks within a batch.
So two batches scored with the same rules version can be compared. Scores are not probabilities; the UI says
"score, rules vX".

Every score is deterministic: the same inputs and rules give the same output. Each score row stores:
- the rules version, the population size (companies scored in the batch) and the batch date (correction 7);
- the inputs, each group's contribution and the coverage.

The methodology page states that **scores are comparable only within the same rules version**.

### Building blocks
- **Normalization: log scaling with fixed bounds (correction 5).**
  - The formula is `n(x) = clamp((ln(1+x) − ln(1+lo)) / (ln(1+hi) − ln(1+lo)), 0, 1)`.
  - `lo` and `hi` are per input, in the Scoring Rules tab. Defaults:
    - round amount: $1M to $300M;
    - open jobs: 0 to 200;
    - jobs per function: 0 to 50;
    - countries abroad: 0 to 5.
  - The log stops one $500M round from dominating, and the bounds cap outliers.
  - Percentiles (e.g. "top 10% of this batch") are computed for **display only** and never feed a score.
- **Recency.** `0.5 ^ (months_since / half_life)`, with the half-life set in Sheets (default 6 months). A month
  date counts from the middle of that month.
- **Missing data and coverage.**
  - A group without data is *unavailable*: it is excluded, and the remaining weights are renormalized.
  - `coverage` is the share of the total weight that had data. It is always shown.
  - A company needs coverage ≥ 60% (configurable) for a score and ≥ 75% for a tier. Below that it is hidden from
    `/signals` and counted in "N companies hidden: too little data" (decision 5).
  - Coverage states `failed`, `no_source` and `stale` make the hiring groups unavailable, never zero.
  - **A confirmed zero (`empty`) is data: hiring activity is always 0 (correction 6)**, and the function-specific
    hiring signals are 0 as well.
- **No double counting.**
  - Correlated inputs are grouped, and each group adds once. Funding amount and stage are one group: half
    stage, half amount, then times recency.
  - Hiring volume appears in Growth. Breadth (number of functions) appears only in Recruitment fit.
- **Web-scraped jobs (decision 6):** they count 0.5 each in volume and per-function counts, and are left out of
  countries.
- **Confidence (High / Medium / Low)** depends on four things:
  - round verification (2+ sources vs single);
  - the job source (ATS vs web);
  - the sector (known vs "Other");
  - coverage.

### Growth Signal Score
Weights and bounds are editable in Sheets.

| Group | Inputs | Default weight |
|---|---|---:|
| Funding | (0.5 × stage + 0.5 × n(amount)) × recency; undisclosed amount → stage only | 40 |
| Hiring activity | n(open jobs, web × 0.5), with a small bonus inside the group for jobs with `posted_at` in the last 30 days; **0 when confirmed zero** | 35 |
| International hiring | n(countries outside Israel), ATS jobs with a single-country location only; available only if ≥ 5 jobs have a country | 15 |
| Executive signals | open C-level / VP roles from titles (appointments in Phase 1b) | 10 |

### GTM Opportunity Score, one per category

| Category | Signals (groups) |
|---|---|
| Digital Advertising | Marketing & Growth hiring; consumer-facing (tagline keyword rule, low weight, shown as *inferred from tagline*, decision 7); CMO / VP Marketing role open; international hiring; recent funding |
| Cloud Infrastructure | Engineering + Data & AI hiring; infra / AI model (sector Cloud & Infra, AI & ML, Cybersecurity, or tagline rule); CTO / VP Engineering role open; recent funding |
| Recruitment Solutions | open job count; breadth (functions with ≥ 1 job); countries hiring in; CHRO / VP People / HR role open; recent funding |

**Tiers.**
- Thresholds on the GTM score are set in Sheets (default Tier 1 ≥ 70, Tier 2 ≥ 50, Tier 3 ≥ 30).
- Tier 1 also needs at least 2 independent signal groups, one of them dated within 180 days, and coverage ≥ 75%.
- **Acquired and public companies keep their Growth score but get no GTM tier** (decision 4). They are labeled
  "Acquired" or "Public".

**Explanation stored per score:** for each group, the inputs, normalized value, bounds used, weight, contribution
and evidence links.

## 12. Google Sheets operations panel

| Tab | Editable | Contents and features |
|---|---|---|
| Overview | no | last refresh, batch id, active rules version, source data time, companies processed, coverage mix, QA status, live batch on Atlas (`QUERY` over the logs; red/green conditional formatting) |
| Scoring Rules | Draft column + change reason | parameters: weights, log-scaling bounds `lo`/`hi` per input, recency half-life, coverage minimums, tier thresholds; per row: component, parameter, draft value, active value, min, max, description, validation status (formula); header: active `rules_version`, draft reason (required); weights-sum check cell; tier thresholds; named ranges `RULES_DRAFT`, `RULES_ACTIVE` |
| Job Classification | Draft columns | rule id, priority, match type (keyword / exclude / exec), pattern, target function (dropdown from Lists), draft and active flags; duplicate patterns highlighted |
| Product Fit Rules | Draft columns | category, signal group, signal, draft and active weight, rationale (required) |
| Score Simulator | no (output) | per company: active vs draft score, rank and tier, delta, changed flag; `FILTER` view of tier movers; validation result; never writes production results |
| Processed Signals | protected | batch id, rules version, company, coverage state, inputs, Growth score, 3 GTM scores, tiers, confidence, contributions (JSON + readable summary), hiring by function, countries |
| AI Briefs | protected | batch id, company, brief JSON, facts hash, prompt version, model, validation result, review status |
| Review Queue | status column only | item type (brief / title classification / accuracy sample), reason, status pending / approved / rejected (dropdown), note; pending count shown on Overview |
| Release | protected, script-written | manifest (batch id, rules version, prompt version, processing time, source data time, approval status, record count, validation status, SHA-256) + approved rows; named ranges read by GitHub |
| QA & Run Logs | protected | run id, action, start, duration, rows, errors, QA checks, `rules_publish` entries |
| Lists (hidden) | protected | dropdown sources as named ranges |

**Publishing rules.** "Publish rules" does four things:
1. checks the draft (ranges, weights sum to 100, no empty patterns, reason present);
2. copies Draft to Active;
3. bumps `rules_version`;
4. logs the change.

**Custom menu.** Refresh source data · Recalculate scores · Run simulation · Generate AI briefs · Run QA · Open
Review Queue · Publish approved release.

**Concurrency.** A script lock (`LockService`) prevents overlapping runs.

**Source data.** There is no raw data tab. Each Processed Signals row carries the inputs it was scored from, so
every score can be recomputed. The source hash and time go in the manifest.

## 13. Sync and security

1. **Source endpoint: `GET /api/signals/source`**, read-only and public. It contains only data already shown on
   the site, and is cacheable. It returns:
   - `schema_version`, `generated_at`, `data_as_of`;
   - visible companies (id, slug, name, sector, tagline, status, stage, coverage state, last sync times);
   - rounds with investors, `source_url` and `verify_status`;
   - open jobs (stable key, title, department, location, country, source, posted / first seen);
   - a content hash.

   `GET /api/signals/status` returns the live batch id.
2. **Flow:** Apps Script fetches the source, then calculates and runs QA, then a reviewer approves. "Publish
   approved release" freezes the Release tab. GitHub Actions `signals-import` reads it, validates it and writes
   to Turso in one transaction. Atlas shows the latest successful batch.
3. **Google access from GitHub.**
   - Workload Identity Federation (keyless, recommended), restricted to this repo and `main`.
   - A service account with no project roles, shared on the one spreadsheet as **Viewer**, used with the
     `spreadsheets.readonly` scope.
   - No new npm dependency: `google-github-actions/auth` provides a short-lived token, and the importer calls
     Sheets API v4 with `fetch`.
4. **Import checks.** Any failure means nothing is written, the run fails, the reason is logged, and the last good
   release stays live:
   - the manifest is complete; approval status is `approved`; validation status is `passed`;
   - `batch_id` is not imported yet and is newer than the live batch (no duplicate or stale batch);
   - source data is no older than 3 days;
   - the record count and SHA-256 match;
   - every company is visible;
   - every score is **re-calculated with the same core module** and must match;
   - tiers match the thresholds in the manifest;
   - every brief passes the same validator.
5. **Atomic switch.** Insert under the new `batch_id`, then set `meta.signals_live_batch`, in one transaction.
   - Retry is safe: a batch already imported is skipped.
   - GitHub `concurrency: signals-import` prevents overlapping runs.
   - Rollback = point the live batch back to the previous one.
6. **No public write endpoint.** The middleware is unchanged.

### Schema SQL for the MVP: Cem applies to Turso before the MVP PR is merged
```sql
CREATE TABLE IF NOT EXISTS signal_batches (
  batch_id TEXT PRIMARY KEY, rules_version TEXT NOT NULL, prompt_version TEXT,
  processed_at TEXT NOT NULL, source_data_as_of TEXT NOT NULL, approval_status TEXT NOT NULL,
  approved_at TEXT, record_count INTEGER NOT NULL, validation_status TEXT NOT NULL,
  checksum TEXT NOT NULL, imported_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS signal_events (
  batch_id TEXT NOT NULL REFERENCES signal_batches(batch_id), event_id TEXT NOT NULL,
  company_id INTEGER NOT NULL, event_type TEXT NOT NULL, event_date TEXT,
  payload TEXT NOT NULL, source_urls TEXT, confidence TEXT,
  PRIMARY KEY (batch_id, event_id)
);
CREATE TABLE IF NOT EXISTS company_scores (
  batch_id TEXT NOT NULL REFERENCES signal_batches(batch_id), company_id INTEGER NOT NULL,
  score_type TEXT NOT NULL,             -- growth | gtm_digital_advertising | gtm_cloud_infrastructure | gtm_recruitment
  score REAL, tier INTEGER, coverage REAL NOT NULL, confidence TEXT NOT NULL,
  contributions TEXT NOT NULL, inputs TEXT NOT NULL,
  rules_version TEXT NOT NULL,          -- correction 7: stored with every score
  population_size INTEGER NOT NULL,     -- companies scored in the batch
  batch_date TEXT NOT NULL,
  display_percentile REAL,              -- display only, never an input (correction 5)
  PRIMARY KEY (batch_id, company_id, score_type)
);
CREATE TABLE IF NOT EXISTS account_briefs (
  batch_id TEXT NOT NULL REFERENCES signal_batches(batch_id), company_id INTEGER NOT NULL,
  brief TEXT NOT NULL, facts_hash TEXT NOT NULL, prompt_version TEXT NOT NULL, model TEXT NOT NULL,
  generated_at TEXT NOT NULL, review_status TEXT NOT NULL,
  PRIMARY KEY (batch_id, company_id)
);
-- live pointer: meta key 'signals_live_batch' (existing table, no schema change)
```
Phase 1b adds `company_events` (a generic table for news-derived events, starting with executive appointments).

## 14. Gemini briefs

- **Input:** only a numbered facts list built from the batch (company, tagline, sector, rounds, hiring counts,
  countries, open executive roles, coverage, data date). No web search.
- **Output:** structured JSON:
  - `what_it_does`;
  - `observed_facts[]` (text + fact ids);
  - `inferred_relevance[]` per category (text + fact ids + "possible need" wording);
  - `limitations[]`;
  - `data_as_of`.
- **Validator (deterministic):**
  - every fact id exists;
  - every number, amount, date and job count in the text equals a cited fact;
  - the company id matches;
  - no URL outside the facts;
  - inferences are only in the inference fields;
  - banned phrasing is rejected ("will buy", "plans to purchase", "budget", "is looking for a vendor",
    "intends to");
  - length limits apply.
- **Review.** A failure goes to the Review Queue as Pending. Only approved briefs enter a release; rejected or
  failed briefs are never published.
- **Cache key:** facts hash + rules version + prompt version. A brief is regenerated only when one of them
  changes.
- **Cost.** About $0.0016 per brief at the Flash-Lite price, so 30 briefs cost about $0.05.
  - A separate API key in Script Properties.
  - The spending limit is enforced in the script (`GEMINI_MAX_CALLS_PER_DAY`, `GEMINI_MAX_CALLS_PER_RUN`), plus a
    budget alert on billing. Whether AI Studio supports a hard per-key cap has to be checked during setup.

## 15. Public tab

- **Navigation.** A navbar item "Growth Signals" at `/signals`. The page title is "Growth Signals & GTM
  Intelligence", in the same layout, palette and components as the other pages (`MultiSelect`, badges).
- **Header.** The live batch, rules version, data freshness and coverage mix. A permanent note: observed events vs
  inferred opportunities, no purchase intent.
- **Filters**, combined with AND: tier, product category, sector, funding stage (`FUNDING_STAGE_OPTIONS`).
- **Hidden companies.** Companies below the coverage threshold are hidden, and a line says "N companies hidden: too
  little data" (decision 5).
- **Acquired and public companies.** They show a Growth score and an "Acquired" / "Public" label instead of a tier
  (decision 4).
- **Score label.** Scores are labeled "score, rules vX", with a note that they are comparable only within the same
  rules version.
- **Opportunity table:**
  - company;
  - tier;
  - GTM score + coverage;
  - Growth score;
  - last round (source link);
  - open jobs with function bars;
  - countries;
  - "Hiring for" executive roles;
  - confidence.
- **Expanded row**, in two visibly separate panels:
  - **Observed** (facts with source links);
  - **Inferred** (score contributions, possible relevance, AI brief marked as AI-generated and validated).
- **Recently funded:** rounds of the last 90 days with verify status.
- **Methodology page:** a new section with the scoring assumptions, coverage limits, rules versioning, AI method
  and review.

## 16. Tests (essential set)

| Area | Tests | Where |
|---|---|---|
| Scoring | score calculation and renormalization with missing groups, coverage thresholds, no double counting, determinism | `sheets/test` (node:test) |
| Rules | invalid weights rejected (sum, range, empty), draft vs active isolation (simulator never changes active results), tier thresholds and Tier 1 evidence rule | `sheets/test` |
| Classification | rule priority ("Sales Engineer", "VP Engineering"), invalid / non-job titles excluded, executive exclusions ("Chief of Staff") | `sheets/test` |
| Missing hiring data | confirmed zero vs failed vs no source vs stale | `sheets/test` + export test |
| Executive separation | open role events never produce appointment events | `sheets/test` |
| API | `/api/signals/source` counts equal `queries.ts` counts, no hidden companies, stable ids, schema version | `src/lib/*.test.ts` |
| Release / import | checksum mismatch, stale, duplicate, unapproved, score mismatch → rejected with nothing written; retry after failure; atomic switch | importer test on a temporary SQLite database |
| AI validation | wrong number, unknown fact id, foreign URL, banned phrase, inference in a facts field → rejected | `sheets/test` |
| Build | `next build`, render check of `/signals` | local |

Archive behavior, reopened jobs and failed scraper runs are tested in the job-archive PR (section 9).

**Classification accuracy is reported separately from coverage.**
- Coverage = share of jobs classified.
- Accuracy = agreement on 100 titles Cem labels by hand, stratified by source.

## 17. Showcase

- **`sheets/` in the repo:**
  - `appsscript.json` lists the minimal scopes: `spreadsheets.currentonly`, `script.external_request`,
    `script.scriptapp`, `script.container.ui`.
  - `src/core/*.js` is the shared logic; `src/app/*.js` is the menu, fetch, briefs, release and logs.
  - `test/`.
  - `README.md` covers setup and clasp.
  - `.clasp.json.example`.
- **Ignored files:** `.clasp.json` is listed by name in `.gitignore`, and `~/.clasprc.json` is outside the repo.
- **Demo spreadsheet.**
  - A separate copy, clearly labeled DEMO in its title and on the Overview tab.
  - It holds sample data, representative rules, a simulator run, Review Queue and release examples.
  - It is view-only, plus a "Make a copy" link.
  - It has no Script Properties and no Gemini key, so it runs in demo mode with stored briefs.
  - Its publish step is disabled: there is no import path from the demo, because the importer only reads the
    production sheet id.
- **Docs:**
  - `docs/growth-signals-architecture.md`: data flow, trust boundaries, batch life cycle, why pull.
  - Screenshots of the menu, rules, simulator, review and release.
  - A written demo walkthrough: refresh → edit draft rules → simulator → tier changes → briefs and validation →
    approve → import → `/signals`.
  - The video is deferred.

## 18. Manual setup (Cem)

Nothing is assumed to be configured.

| # | Step | Needs |
|---|---|---|
| 1 | Create a Google Cloud project (e.g. `atlas-signals`) | account, browser |
| 2 | Enable the Google Sheets API, IAM Service Account Credentials API, Security Token Service API | browser |
| 3 | Create a service account (e.g. `signals-reader`) with **no** project roles | browser or gcloud |
| 4 | Create the Workload Identity pool + GitHub OIDC provider, limited to `turkelc/israel-startup-atlas` on `main`; grant the provider `roles/iam.workloadIdentityUser` on the service account (I will supply exact gcloud commands). If this takes more than about an hour: create a JSON key for the read-only service account instead and store it as the GitHub secret `GCP_SA_KEY` (decision 2) | explicit authorization (IAM) |
| 5 | Create the production spreadsheet and its bound Apps Script project (Extensions → Apps Script) | account, browser |
| 6 | Share the spreadsheet with the service-account email as **Viewer** | browser |
| 7 | Turn on "Google Apps Script API" in script.google.com user settings (needed for clasp) | browser |
| 8 | `npx @google/clasp login` (writes `~/.clasprc.json`, never committed); put the script id in a local `sheets/.clasp.json` | browser OAuth |
| 9 | Create a separate Gemini API key in AI Studio; restrict it to the Generative Language API; set a budget alert | account, browser |
| 10 | Script Properties: `GEMINI_API_KEY`, `ATLAS_API_BASE`, `GEMINI_MAX_CALLS_PER_DAY`, `GEMINI_MAX_CALLS_PER_RUN` | browser |
| 11 | First run of a menu item → approve the OAuth consent screen (an "unverified app" warning is expected for a personal script) | explicit authorization |
| 12 | Install the daily trigger (menu item or editor) for refresh + recalculate + QA | authorization |
| 13 | GitHub repo settings: variables `GCP_WIF_PROVIDER`, `GCP_SA_EMAIL`; secret `SIGNALS_SHEET_ID` | browser |
| 14 | Apply the job-archive schema SQL to Turso (backup first), then merge the archive PR | Turso CLI |
| 15 | Apply the MVP schema SQL to Turso before merging the MVP PR | Turso CLI |
| 16 | Label the 100-title accuracy sample in the Review Queue (about 40 min) | browser |
| 17 | Approve the first release in the sheet, then trigger `signals-import` with "Run workflow" (first production write) | explicit authorization |
| 18 | Create the DEMO copy, check it has no Script Properties and no private notes, share view-only | browser |
| 19 | Record the demo video (deferred) | |

## 19. Day-by-day plan

**Day 0: job-archive PR**, before the box, about 1 day.
- **Deliverables:** section 9.
- **Cem:** reviews the PR, applies the schema SQL on Turso, merges. There is no backfill SQL; the first nightly
  run fills the history.
- **Accepted when:**
  - tests pass;
  - a local jobs sync writes one `job_sync_runs` row and a `job_sync_status` row per company;
  - `job_postings` output is unchanged;
  - history keys stay stable across two syncs;
  - a second sync writes no spurious closed or opened events.

| | Day 1: data contract and core | Day 2: Sheets operations | Day 3: briefs, release, import | Day 4: Atlas tab and showcase |
|---|---|---|---|---|
| Deliverables | `/api/signals/source` + `/status` with tests; `sheets/` scaffold with clasp; core modules (classification, normalization, scoring, tiers, rules validation) with tests; first rules set | all 11 tabs with validation, named ranges, protection, conditional formatting; menu; refresh, recalculate, simulator, publish rules, QA & logs; Review Queue; accuracy sample loaded | brief generation + validator + cache + caps; Release tab with manifest + checksum; MVP schema SQL; `scripts/import-signals.ts` (preview / `--apply`) + `signals-import.yml` with WIF; importer tests | `/signals` page, filters, observed vs inferred panels, navbar item, methodology section; build + render check; first end-to-end import; demo copy, screenshots, `sheets/README.md`, architecture doc |
| Depends on | archive PR merged (coverage states) | Day 1; sheet + clasp (steps 5, 7, 8) | Day 2; Gemini key (9, 10); GCP + WIF (1–4, 6, 13) | Day 3; MVP schema applied (15); first approval (17) |
| Effort | 1 day | 1 day | 1 day | 1 day |
| Cem | steps 5, 7, 8 (about 30 min) | step 11; label 100 titles (about 40 min) | steps 1–4, 6, 9, 10, 13 (about 1.5 h) | steps 15, 17, 18 (about 45 min); PR review |
| Accepted when | endpoint returns all visible companies with coverage states; core tests green; coverage % reported | a changed draft weight shows tier movers in the simulator without changing active results; publish bumps the version and logs; QA blocks a bad batch | a tampered or duplicate or stale release is rejected locally; briefs pass validation or land in review | `/signals` shows the imported batch with sources, coverage and explanations; all tests + build green |
| Risks | coverage logic edge cases | protection and trigger permissions | WIF setup debugging (allow half a day); Gemini output format | design review rounds; Turso migration timing |
| Can be deferred | Greenhouse departments | conditional formatting polish, Overview charts | Tier 2 briefs, scheduled import (manual dispatch only) | demo video, charts, extra filters |

**PRs.** Day 0 is its own PR (`job-archive`). Days 1–4 are one PR (`growth-signals`). Cem applies its schema
before merge.

## 20. Open decisions, risks and assumptions

### Decisions
All nine earlier open questions were decided on 13 Dec 2026; see "Decisions" at the top.

### Still open (small, can be settled during implementation)
1. **`JOB_DROP_CONFIRMATIONS`.** It defaults to 2 and is an environment variable read by the nightly job. Change
   it only if real downsizing turns out to be recorded too slowly.
2. **Default log bounds.** The bounds in section 11 are a first guess. Check them in the Score Simulator against
   real data before the first release.

### Risks

| Risk | Mitigation |
|---|---|
| Thin hiring data (228 companies with jobs; 1,117 jobs without location; no headcount) | coverage-based renormalization, minimum coverage for scores and tiers, confidence labels |
| Noisy web jobs and titles | exclude rules, 0.5 weight, accuracy sample, review queue |
| Scores read as intent | observed vs inferred panels, banned phrasing, methodology page, "score, rules vX" label |
| Gemini errors | closed facts list, deterministic validator, human approval, no search |
| WIF and OAuth setup takes longer than planned | exact commands prepared; after about an hour, fall back to a read-only service-account key as a GitHub secret (decision 2) |
| Two runtimes (Apps Script and Node) | one shared core module tested in CI and re-run by the importer |
| Turso migration ordering | archive and MVP SQL applied by Cem before each merge |
| Quotas (6 min per run) | lock, cursor-based resume, `fetchAll` batches, brief caps |
| Sheet edited by mistake | protection, Draft vs Active, simulator, approval gate, rollback by switching the live batch |

### Assumptions
- Cem has about 3–4 hours spread across the 4 days for manual steps, and reviews PRs the same day.
- Production data is close to the local snapshot.
- Gemini 3.5 Flash-Lite stays available at about the current price.
- The project uses a personal Google account (decision 3).
- The archive PR is merged before Day 1.
  - If it slips, Day 1 can start with coverage states derived from `job_postings` only (`ok` vs `no_source`).
  - In that case `failed` and `confirmed_zero` are unavailable, and those jobs are shown as unknown.

Sources for quotas and prices: [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas),
[Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing),
[Gemini 3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite).

# Part C. Phase 1b: company events from the news

Status: implemented on branch `company-events` (PR A). Approved by Cem on 16 Dec 2026 with three changes, all
included below: unverified events expire after 14 days (16 Dec 2026, after the Gemini balance ran out: **no
grounded search for events at all**; the first draft used one);
events approved in the sheet reach the Atlas with the next release and show as verified, marked "approved in
review"; and this part of the plan. PR B (Phase 2) follows in early January 2027.

## 21. What an event is

A dated fact about a company **already in the Atlas** (visible), reported in a news article. A headline never
creates a company here. Types:

| Type | Key facts (word for word in a source) | Dedupe key |
|---|---|---|
| `executive_appointment` | person, title (function from the 11 functions) | person |
| `office_opening` | country or city | country, else city |
| `hiring_plan` | headcount ("200 employees") | one per company in 30 days |
| `product_launch` | product | product |
| `partnership` | partner | partner (normalized name) |
| `company_acquisition` | acquired company (the Atlas company is the buyer) | acquired company |
| `layoff` (negative) | a layoff phrase | one per company in 30 days |

Every key fact, and the company's name, must appear word for word (after normalizing case, quotes, dashes and
spaces) in the headline or summary for the event to be `verified` (verified_by `source`). Otherwise it is
`needs_review`. A paraphrase ("CMO" for "Chief Marketing Officer") is not a match: nothing is guessed.

**One event, several sources.** Same company, type and dedupe key with event dates at most 30 days apart → one
event; each article is a row in `company_event_sources` (primary key event + URL, so a URL is never added twice).
A later source with the facts word for word upgrades a `needs_review` event to `verified`.

## 22. Pipeline

- **Feeds** (`news-sync.ts`): 8 Google News queries for events (appointments, offices, hiring plans, launches,
  partnerships, acquisitions by Israeli companies, layoffs, Geektime), each `when:7d`, newest first.
- **Extraction** (`news-extract.ts`): the same flash-lite call that reads deal headlines also returns at most one
  event per headline (`event_type`, `event_company` and the fields above). Candidates: deal words as before (at
  most 90 a run), plus headlines with event words that already matched an Atlas company when fetched (at most 45
  a run, after the deals). `matchCompany` accepts only a single visible Atlas company whose name is in the text.
- **Full run, step `events`** (`verifyPendingEvents`, before `overrides`; no Gemini):
  1. `needs_review` events older than 14 days become `expired` (kept, never shown or scored).
  2. Each remaining event's publisher pages (non-Google links) are read, at most 40 a run, 10 s each, no model
     call. Every key fact on the page → `verified` (verified_by `source`).
  3. No grounded search and no model call. An event with only Google News links waits for a publisher's source
     (a later headline), the Review Queue, or expiry.
  4. At most two checks per event; then it waits for the Review Queue or expires.
- **Review Queue (optional)**: each `needs_review` event is added once as a Pending row (type `company_event`,
  ref = the Atlas event id, with its links) by Recalculate scores. QA never waits for it. Approve only when the
  article states the event. The weekly owner email shows only the count waiting (`/api/health`
  `company_events.needs_review`); nobody has to look at it for the system to run.

## 23. Scores: adjustments, not weighted groups

A group whose signal is `event:<type>[:filter]` adds `weight × value` points; `event_penalty:<type>` subtracts
them. They are outside the 100-weight sum, the renormalization and coverage, so a company without events keeps
exactly its previous score. Final score = clamp(base + bonus − penalty, 0, 100); a score that is null for lack of
data stays null. `value = 1 − age / event_window_days` for the newest matching event (param, default 90 days),
0 when none. Filter: functions joined by `+` for appointments, otherwise a `|` pattern on the partner or the event
text. `validateRules` knows the types, checks the functions, caps an adjustment at 30 points and forbids `OR`.

Default rules (sheet rows; analysts change them in Draft):

| Score | Event groups (weight) |
|---|---|
| Growth | layoff penalty 10 |
| Digital Advertising | CMO / VP Marketing appointment 8, product launch 5, ads/commerce partnership 5, new office 5, layoff penalty 10 |
| Cloud Infrastructure | CTO / VP Eng (Engineering + Data & AI) appointment 8, cloud partnership (AWS, Google Cloud, Microsoft, Azure, Oracle, NVIDIA, Snowflake, Databricks) 6, company acquisition 6, new office 5, layoff penalty 10 |
| Recruitment | CHRO / VP People appointment 8, hiring plan 10, new office 5, layoff penalty 10 |

On an existing sheet, Set up sheet adds these rows (and `event_window_days`) to **Draft only**: Active stays
empty, so nothing changes until the analyst runs the simulation and publishes. The growth total formula ignores
`event*` rows. The web app panel shows an event group as "+8 pts" / "−10 pts" instead of a share.

**Site and score stay consistent.** Only verified events, and `needs_review` / `expired` events approved in the
Review Queue, are scoring inputs (`inputs.events`, stored with the batch). Recalculate scores fixes the approved
set for the batch (`BATCH_APPROVED_EVENTS`), so the release, the briefs and the QA all score the same events. The
importer checks each event in the inputs against `company_events` (same company and type; verified, or approved in
review) and, in the same transaction, marks approved ones `verified` with verified_by `review` and the batch id.
From then on the company page, `/signals` and the next export show it as verified, marked "Approved in review".

## 24. Where events show

- Company page: "Recent events" (verified, last 12 months), each with its sources and "✓ Verified in source" or
  "Approved in review".
- `/signals`: observed facts of the live batch (`signal_events`, type = the event type) with source links; the
  layoff penalty appears in the growth breakdown.
- Weekly digest and Slides: "This week's company events" (verified in the week, dated within 30 days of its
  end), grouped by type, each with its source; left out when empty. `/api/digest/weekly` gets an additive
  `company_events` field (public data only).

## 25. Budgets

| Item | Per run | Per month |
|---|---|---|
| Extraction (flash-lite) | +up to 3 calls per quick run (45 headlines) | ≤ 270 extra calls |
| Grounded searches, events | none | 0 |
| Actions minutes | full run + up to ~7 min only in the worst case (40 pages × 10 s); usually seconds | unchanged cap: timeouts 10 / 35 min, 1,980 a month |

The earlier assumption of 5,000 free grounded searches a month was wrong (the Gemini balance ran out in December
2026, mostly on grounding). Grounding budgets for the other steps are handled in a separate PR.

## 26. Schema (applied by Cem before the merge)

`data/migrations/2026-12-16-company-events/` (`migrate.sql`, `rollback.sql`, README): two new tables
`company_events` and `company_event_sources`, three indexes; additive only. Local databases get the same DDL
from `src/db/events-ddl.ts` (a test checks that both match). Every read is guarded, so the site works before the
migration; the nightly extraction after the merge needs the tables.

## 27. Tests

`company-events.test.ts` (DDL = migrate.sql, word-for-word checks per type, Atlas-only matching, one event with
two sources, the same URL twice, 41 days apart = two events, 14-day expiry, weekly window),
`signals-import.test.ts` (approval in review → verified on import; unknown or rejected events refused; export
and next batch consistent), `scoring.test.cjs` (bonus, penalty, decay, window, approvals, function filter, cap at
100, recompute from stored inputs, rule validation), `digest.test.cjs`, `report.test.cjs`, `health.test.cjs`,
`news-pipeline.test.ts` (queue and nightly step list). The idempotency run (quick twice on a copy of the local
database) is in the PR.
