# Growth Signals: architecture

Growth Signals scores Israeli startups from facts the Atlas already holds: sourced funding rounds and open jobs.
It separates observed facts from inferred relevance and publishes only reviewed batches.
Planning, decisions and the full rationale are in `docs/growth-signals-discovery.md`.

## Flow
```
Atlas DB ──GET /api/signals/source──▶ Google Sheet + bound Apps Script ──Release tab──▶ GitHub Action ──▶ Turso
 (nightly job sync)   read-only, cached          rules, scoring, QA, briefs,           read-only        one write
                                                  review, approval                      Sheets token     transaction
                                                                                                           │
                        /signals page ◀── meta signals_live_batch ◀────────────────────────────────────┘
```
- **Source** (`src/lib/signals-source.ts`): visible companies, rounds with investors and sources, open jobs
  with stable keys, per-company job coverage from the job archive, and a SHA-256 hash of the data.
- **Core** (`sheets/src/core/`): plain JavaScript shared by Apps Script, the importer and the tests.
  `classify` (job functions, executive roles), `scoring` (signals, groups, tiers, confidence, batch),
  `events` (typed observed events), `briefs` (facts, prompt, validator), `release` (rows and checksum).
- **Sheet** (`sheets/src/app/`): Draft/Active rules with versioning, simulator, QA checks, Review Queue,
  AI briefs (Gemini, capped), and the Release tab. Details in `sheets/README.md`.
- **Import** (`src/lib/signals-import.ts`, `scripts/import-signals.ts`, `.github/workflows/signals-import.yml`):
  manual only. It checks the manifest, approval, freshness (3 days or less), that the batch is newer than the live
  one, the checksum and visible companies. It recomputes every score and tier from the stored inputs with the
  release's own rules, and rebuilds and validates every brief. It writes everything in one transaction and moves
  `signals_live_batch`.
- **Site** (`src/app/signals`, `src/lib/signals-queries.ts`): the live batch only. Funding-only scores are labeled
  "Funding data only"; companies with no funding or job data are hidden and counted. The navbar link appears once
  a batch has been imported.

## Guarantees
- Every score row carries `rules_version`, `population_size` and `batch_date`. Scores are comparable only
  within the same rules version.
- Amounts and job counts use fixed log bounds, so a score never depends on other companies. Percentiles are
  for display only.
- A confirmed zero (job board reachable, no jobs) counts as hiring activity 0. Unknown or failed coverage
  counts as missing data, never as zero.
- Acquired and public companies keep the Growth score and get no tier. Tier 1 needs two evidence groups, one
  of them recent.
- Briefs see only numbered facts. Every claim cites fact ids. Numbers must appear in the cited facts. Intent and
  budget wording is rejected. A person approves each brief.
- No credentials in code or cells. Gemini key in Script Properties. GitHub reads the sheet with a read-only
  token (keyless Workload Identity Federation, or a read-only key as fallback). The middleware stays GET-only.

## Schema
`data/migrations/2026-12-14-growth-signals/` (`signal_batches`, `company_scores`, `signal_events`,
`account_briefs`). It is additive, and every batch is kept.
