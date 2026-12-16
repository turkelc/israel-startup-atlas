# Israel Startup Atlas

A free, sourced database of Israeli startups, funding rounds, acquisitions, investors (VC portfolios) and
open jobs. Live at https://www.israelstartupatlas.com (the bare domain and israel-startup-atlas.vercel.app redirect
there); Vercel deploys every push to `main`. The site address comes from `NEXT_PUBLIC_SITE_URL` (`src/lib/site.ts`).
Full handoff notes, current data state and open items: `docs/PROJECT_CONTEXT.md`.

**Core rule:** every data point links to a source. Unverifiable data is flagged or left out, never guessed.

## Rules
- **Never put Turso credentials (`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`) in `.env.local`.** Local scripts
  would then write to the live production database. These values belong only in Vercel env vars and GitHub
  repo secrets.
- Never delete companies: hide them with `hidden_reason`.
- Do not commit database dumps (`atlas-dump.sql`, `dump.sql`, `data/*.sql`) or `data/*.db`. Migration and fix
  SQL files for Turso are committed under `data/migrations/<date>-<topic>/`, with a README.
- All site text is in English.
- **Schema migrations are applied to Turso before a PR is merged.** Never merge a PR that needs a schema change
  until Cem confirms the migration ran.
- **Never merge to `main` yourself.** Open the PR; Cem merges.

## Tech stack
Next.js 15 (App Router) · React 19 · TypeScript · Tailwind · Drizzle ORM · SQLite (better-sqlite3) locally,
Turso (libSQL) in production · Gemini API (structured output + Google Search grounding) · GitHub Actions
(nightly) · Vercel · Google Analytics via `NEXT_PUBLIC_GA_ID`.
**Node 22 is required** (better-sqlite3 does not build on Node 26).

## Architecture

### Data model: events first (`src/lib/ingest.ts`)
No hand-maintained company list. Every fact enters as an event (`kind: "funding" | "acquisition"`) with a
source URL → `resolveCompany` (domain > slug > normalized name; origin = event | portfolio | ats_discovery |
manual) → round/exit dedupe → `recomputeCompany` derives total funding, valuation, last round, status.
`normRoundType` normalizes stage names; `sameRoundKind` decides dedupe: different stages announced together
(Seed + Series A) are separate rounds; same stage, "Undisclosed" or "Seed and Series A" count as the same.

### Database
- Schema: `src/db/schema.ts`. Migrations are `addColumn` calls in `src/db/index.ts` and run **locally only**.
- Tables: companies, funding_rounds, round_investors, investors, investor_portfolio, acquisitions,
  job_postings, news_signals, sync_logs, meta, portfolio_skips.
- `src/db/index.ts` uses Turso when `TURSO_DATABASE_URL` is set, otherwise `data/il-finder.db`.
- Seed: `src/db/seed-events.ts` (sourced 2026 events from CTech lists), `src/db/seed-funds.ts` (Israeli funds),
  `src/db/overrides.ts` (manual website fixes). `ensureSeeded` never runs against Turso.

### Pipeline (`src/lib/`)
- `news-sync.ts` + `news-extract.ts`: RSS (CTech, Globes, Google News) → Gemini extraction → events
- `enrich.ts`: website lookup and verification score (≥1.5); non-destructive (marks unverified, never deletes)
- `logo.ts`: logo from site HTML, served via `/api/logo?d=domain`
- `ats-registry.ts`, `ats-sync.ts`, `discovery.ts`: jobs from Greenhouse, Lever, Ashby, Workable,
  SmartRecruiters, Comeet and generic career pages
- `portfolio.ts`: VC portfolio crawler
- `round-verify.ts`: second source per round; amount must match ±10%; investors kept only if named verbatim
- `funding-history.ts`: earlier rounds per company, each confirmed in its own article
- `queries.ts`: all page data; overview is 2026-only (`OVERVIEW_YEAR`)

### Frontend (`src/app/`)
Overview (`page.tsx` + `FundingExplorer.tsx`), Companies (`CompaniesExplorer.tsx`, `MultiSelect.tsx`),
company profile, Funding & Exits, Investors, Jobs, About & Methodology. `/sync` admin console is hidden from
the menu and blocked in production.

### Production
- `src/middleware.ts`: on Vercel blocks /sync, /api/sync, /api/deals, /api/extract-deal, /api/cron and every
  non-GET API request.
- `.github/workflows/nightly.yml` runs `npm run nightly` (`scripts/nightly.ts`): news → extraction → enrich →
  verify rounds → website fixes → logos → funding history → board discovery → jobs.

## Commands
| Command | Purpose |
|---|---|
| `npm run dev` | local site (use `DISABLE_AUTO_SYNC=1 npm run dev` while a script runs) |
| `npm run refresh` | websites → funding history → investor verification (long; resumable) |
| `npm run cleanup` | data QA: backup, merge duplicates, hide junk, rename, CSV report |
| `npm run nightly` | the nightly job (local DB unless Turso env vars are set) |
| `npm run portfolios` / `npm run verify` / `npm run enrich` | individual steps |
| `npx tsx scripts/hide-companies.ts` | hide a curated list of non-Israeli companies |

## Gotchas
- The live database is Turso; `data/il-finder.db` is only a local snapshot.
- Schema changes must also be applied to Turso by hand
  (`turso db shell israel-startup-atlas "ALTER TABLE ..."`), because migrations only run locally.
- Uploading a local DB to Turso: `sqlite3 data/il-finder.db .dump > dump.sql`, then
  `turso db shell israel-startup-atlas < dump.sql` (`--from-file` produced an empty database).
  Delete the dump afterwards; it is gitignored.
- Stop `npm run dev` before long scripts (two writers on one SQLite file).
- GitHub pauses scheduled workflows in public repos after 60 days without commits.
