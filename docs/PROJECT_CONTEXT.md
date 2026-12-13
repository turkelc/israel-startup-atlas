# Israel Startup Atlas: project context (handoff)

Paste this into a new chat, or point the assistant at this file, to continue the work.
Last updated: 13 Dec 2026.

## What it is
A free, sourced replacement for Startup Nation Central's Finder (closed Sep 2026): Israeli startups,
funding rounds, acquisitions, investors (VC portfolios) and open jobs. Built by Cem Turkel as a
portfolio project. Core rule: every data point links to a source; unverifiable data is flagged or left out.

- Live: https://israel-startup-atlas.vercel.app (each deploy also gets a long per-deploy URL; share the short one)
- Repo: https://github.com/turkelc/israel-startup-atlas (branch `main`; Vercel deploys on every push)
- Local folder: `~/.gemini/antigravity/scratch/il-tech-finder` (edited in Antigravity / VS Code)
- Brand: name "Israel Startup Atlas"; palette Deep Navy #0B1F44, Primary Blue #2563EB, Sky Blue #93C5FD,
  Slate Gray #64748B, Light Neutral #F5F7FB; logos in `public/brand/` (logo-horizontal.png in navbar,
  logo-stacked.png on /about, icon.png favicon). All site text in English. Author shown as "Cem Turkel".

## Tech stack
Next.js 15 (App Router) · React 19 · TypeScript · Tailwind · Drizzle ORM · SQLite (better-sqlite3) locally,
Turso (libSQL) in production · Gemini API `gemini-3.5-flash-lite` (structured output + Google Search
grounding) · GitHub Actions (nightly) · Vercel (hosting) · Google Analytics via `NEXT_PUBLIC_GA_ID`.
Node 22 is required (`engines` in package.json; better-sqlite3 does not build on Node 26).

## Architecture

### Data model: events first (`src/lib/ingest.ts`)
No hand-maintained company list. Every fact enters as an event (`kind: "funding" | "acquisition"`) with a
source URL → `resolveCompany` (domain > slug > normalized name; origin = event | portfolio | ats_discovery |
manual) → round/exit dedupe → `recomputeCompany` derives total funding, valuation, last round, status.
Helpers: `normRoundType` ("series a" → "Series A"), `sameRoundKind` (rounds of different stages announced
together, e.g. Seed + Series A, are separate rounds; same stage / "Undisclosed" / "Seed and Series A" = same).

### Tables (`src/db/schema.ts`, migrations as `addColumn` in `src/db/index.ts`)
companies (incl. origin, website_status, israel_evidence, logo_url, enriched_at, history_checked_at,
hidden_reason), funding_rounds (verify_status, verify_sources, verified_at, reported_total_usd),
round_investors (is_lead, source_count, source_urls), investors (portfolio_url, israel_only, crawl_status),
investor_portfolio, acquisitions, job_postings, news_signals, sync_logs, meta, portfolio_skips.
`hidden_reason` hides a company everywhere (never deleted): menu text, people, funds, non-Israeli, duplicates.

### Pipeline modules (`src/lib/`)
- `news-sync.ts` + `news-extract.ts`: RSS (CTech, Globes, Google News) → Gemini extraction → events
- `enrich.ts`: website lookup (Gemini Search + domain guesses) and verification score ≥1.5
  (name in title + tagline/sector words + Israel evidence + Gemini-suggested); `retryWebsites` weekly for
  unverified; non-destructive (marks unverified, never deletes). `src/db/overrides.ts` = manual website fixes
- `logo.ts`: logo from site HTML (apple-touch-icon > svg > largest), served via `/api/logo?d=domain`
- `ats-registry.ts`, `ats-sync.ts`, `discovery.ts`: jobs from Greenhouse, Lever, Ashby, Workable,
  SmartRecruiters, Comeet + generic career pages; button texts like "View details" filtered out
- `portfolio.ts` + `src/db/seed-funds.ts` (88 Israeli funds): portfolio crawler (3 page layouts)
- `round-verify.ts`: second source per round (Google News RSS throttled 2.5s, company press pages, Gemini
  search); amount must match ±10%; investors kept only if named verbatim in the article
- `funding-history.ts`: earlier rounds per company via Gemini Search, each confirmed in its own article;
  skips a round if one of the same stage exists within 60 days
- `queries.ts`: all page data; overview is 2026-only (`OVERVIEW_YEAR`)

### Seed data
`src/db/seed-events.ts`: 336 sourced 2026 events (239 rounds, 97 exits) from CTech's 2026 funding and M&A
lists. `ensureSeeded` never runs against Turso.

### Frontend
Pages: Overview (`src/app/page.tsx` + `FundingExplorer.tsx`: stacked monthly column chart, group by
sector/round/size, $ or # rounds, click a month to filter, round-number gridlines), Companies
(`CompaniesExplorer.tsx`, multi-select filters via `MultiSelect.tsx`), company profile, Funding & Exits,
Investors, Jobs, About & Methodology (`src/app/about/page.tsx`). `/sync` admin console exists but is
hidden from the menu and blocked in production.

### Production setup
- `src/db/index.ts`: uses Turso when `TURSO_DATABASE_URL` is set, else `data/il-finder.db`
- Vercel env vars: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `DISABLE_AUTO_SYNC=1`, `NEXT_PUBLIC_GA_ID`
- `src/middleware.ts`: on Vercel blocks /sync, /api/sync, /api/deals, /api/extract-deal, /api/cron and every
  non-GET API request (prevents vandalism)
- GitHub Actions `.github/workflows/nightly.yml` (03:17 Israel time, plus manual "Run workflow"):
  `npm run nightly` (`scripts/nightly.ts`) → news → deal extraction → enrich new companies → verify 40
  pending rounds → website fixes → logos → funding history (10 companies) → board discovery → jobs.
  Repo secrets: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `GEMINI_API_KEY`
- Gemini billing: prepaid credits (₪15, auto-reload off); paid tier includes 5,000 grounded searches/month

## Commands
| Command | Purpose |
|---|---|
| `npm run dev` | local site (use `DISABLE_AUTO_SYNC=1 npm run dev` while a script runs) |
| `npm run refresh` | websites → funding history → investor verification (long; resumable) |
| `npm run cleanup` | data QA: backup, merge duplicate rounds/companies, hide junk, rename, CSV report |
| `npm run nightly` | the nightly job (local DB unless Turso env vars are set) |
| `npm run portfolios` / `npm run verify` / `npm run enrich` | individual steps |
| `npx tsx scripts/hide-companies.ts` | hide a curated list of non-Israeli companies |

## Gotchas
- Never put Turso credentials in `.env.local`: local scripts would write to the live database.
- The live database is Turso. The local `data/il-finder.db` is a snapshot from 13 Dec 2026.
- Schema changes (new column/table) must also be applied to Turso by hand
  (`turso db shell israel-startup-atlas "ALTER TABLE ..."`), because migrations only run locally.
- Uploading a local DB to Turso: `sqlite3 data/il-finder.db .dump > dump.sql` then
  `turso db shell israel-startup-atlas < dump.sql` (`--from-file` produced an empty database).
- Stop `npm run dev` before long scripts (two writers on one SQLite file).
- Public repos: GitHub pauses scheduled workflows after 60 days without commits.

## Data state (13 Dec 2026, after cleanup)
~786 companies (~80 hidden), 722 funding rounds (253 in 2026, ~$16.5B), 97 acquisitions, ~3,100 jobs
(~890 in Israel), 634 investors. About 150 of the 2026 rounds have investors.
Cleanup merged 13 duplicate rounds, hid 63 + 19 non-companies/non-Israeli entries, renamed 97 broken names.

## Open items
1. Apply `data/fix-sett.sql` to Turso (restores Sett's $15M Series A, merged by mistake)
2. Confirm the first GitHub Actions nightly run succeeds; make the repo public for the portfolio
3. Missing investors on ~100 2026 rounds: let Gemini read unreachable articles (url_context tool), keep the
   verbatim-quote rule
4. IPOs are not tracked: new event kind, extractor rule, "Public · ticker" badge, 2026 IPO seed
5. Funding history for the ~97 renamed companies (e.g. BeeHero shows $0): one-off batch run
6. History rounds use Google News redirect links as sources: resolve them to article URLs
7. README: live link and screenshots; custom domain (e.g. israelstartupatlas.com); cookie banner later
8. Fund websites still unresolved (Fortissimo, ScaleUp, Catalyst, Terra, ...)

## In progress (13 Dec 2026, afternoon): UI and data fixes, NOT committed yet
Requested by Cem: tidy round types, neutral investor chips, drop the exit "Status" column, merge duplicate
investors and show their main industries, mark exits as IPO or Acquisition, simplify the jobs header and
show when each job was added.

Done in the working tree (tsc passes, not built or pushed):
- `src/lib/format.ts`: `roundCategory()` + `ROUND_CATEGORIES` (Pre-Seed, Seed, Series A, B, C, D+, Growth & Other,
  Undisclosed). Used by the Funding & Exits stage filter/badge (exact label shown small under the badge) and by
  the overview chart's "round" grouping
- `src/components/InvestorChip.tsx`: one chip style for all investors, lead marked with a small "LEAD" tag;
  used in `RoundsExplorer.tsx` and the company page
- `RoundsExplorer.tsx` exits tab: Status column removed, new "Exit" column (Acquisition / IPO badge)
- Schema: `acquisitions.exit_type` ('Acquisition' | 'IPO'), `job_postings.first_seen_at`; local migrations added
  in `src/db/index.ts`; Turso migration in `data/migrate-2026-12-13.sql` (must run on Turso BEFORE deploying,
  otherwise queries fail on the missing columns)
- `src/lib/ingest.ts`: `DealEvent.kind` accepts "ipo" (stored as an exit with exit_type IPO, acquirerName =
  exchange/ticker, company status "Public"); `investorKey()` groups investor name variants and
  `resolveInvestor` reuses an existing investor with the same key
- `scripts/merge-investors.ts`: preview by default, `--apply` merges (local DB, or Turso with the env vars
  prefixed on the command line). Reviewed groups look right (Bessemer x5, Glilot x6, Aleph/Aleph VC,
  Insight x3 ...); Fusion, Corner, Joule, Advent, Phoenix are kept apart on purpose
- `src/lib/queries.ts`: investors' `focusSectorsList` = top 3 sectors of the companies they backed

Still to do:
1. `src/lib/ats-sync.ts`: jobs are deleted and re-inserted on every sync; keep `firstSeenAt` from the previous
   rows (map by externalId) and set it to now for new postings
2. `src/components/JobsBoard.tsx` / `src/app/jobs/page.tsx`: remove the technical "Automatic Career Page & ATS
   Aggregation" card and the "Live roles aggregated from ... APIs" subtitle; show "Posted <date>" (postedAt, when
   it parses) or "Added <date>" (firstSeenAt) on each job; `queryJobs` must return firstSeenAt
3. `src/lib/news-extract.ts`: add "ipo" to the kind enum and prompt (completed listings only, not plans);
   exchange + ticker into `acquirer`
4. Run `npx tsx scripts/merge-investors.ts`, then `--apply` locally, then on Turso
5. `next build`, run `data/migrate-2026-12-13.sql` on Turso, then commit and push
