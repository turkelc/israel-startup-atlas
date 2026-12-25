# Israel Startup Atlas: project context (handoff)

Paste this into a new chat, or point the assistant at this file, to continue the work.
Last updated: 13 Dec 2026 (evening).

## What it is
A free, sourced replacement for Startup Nation Central's Finder (closed Sep 2026): Israeli startups,
funding rounds, exits (acquisitions and IPOs), investors (VC portfolios) and open jobs. Built by Cem Turkel as a
portfolio project. Core rule: every data point links to a source; unverifiable data is flagged or left out.

- Live: https://www.israelstartupatlas.com (canonical). israelstartupatlas.com → www is a 308 in Vercel's domain
  settings; pages on israel-startup-atlas.vercel.app redirect (308) to the same path on www once
  `NEXT_PUBLIC_SITE_URL` is set (`legacyRedirects` in `src/lib/site.ts`, via `next.config.ts`; API routes and preview
  deployments are not redirected). Canonical links, Open Graph URLs, `/sitemap.xml` and `/robots.txt` use the same value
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
Tests: Node's built-in runner via `npm test` (`src/lib/*.test.ts`).

## Architecture

### Data model: events first (`src/lib/ingest.ts`)
No hand-maintained company list. Every fact enters as an event (`kind: "funding" | "acquisition" | "ipo"`)
with a source URL → `resolveCompany` (domain > slug > normalized name; origin = event | portfolio |
ats_discovery | manual) → round/exit dedupe → `recomputeCompany` derives total funding, valuation, last round,
status (Active / Acquired / Public).
Helpers: `normRoundType` ("series a" → "Series A"), `sameRoundKind` (rounds of different stages announced
together, e.g. Seed + Series A, are separate rounds; same stage / "Undisclosed" / "Seed and Series A" = same).

Exits: acquisitions and IPOs share the `acquisitions` table (`exit_type` 'Acquisition' | 'IPO').
Exit dedupe (`exit-dedupe.ts`): the same buyer (same normalized name, or one that only adds words: "Palo Alto" /
"Palo Alto Networks") is the same exit at any date; otherwise any report of the same target within 30 days joins the
stored exit as one more source (`acquisitions.other_sources`, JSON), whatever it calls the buyer (since 24 Dec 2026),
and the most specific / longest buyer name is kept. For an acquisition, "Israeli" that describes the buyer or is the outlet's name is not evidence about the target
(`news-extract.evidenceIsNotTheTarget`): such a new company is created hidden for review. Jobs page: one list,
newest posting date first, jobs without a date last (`format.byPostedDate`).
For an IPO, `acquirer_name` = "EXCHANGE: TICKER" (e.g. "TASE: SMSH"), `price_usd` = the company's valuation
at the IPO price (it feeds latest valuation and exit totals; the amount raised goes in the summary), and
`deal_status` = Closed (only completed listings are recorded). One IPO per company.

### Investors (`src/lib/investor-key.ts`)
`investorKey()` gives one key per firm ("Bessemer", "Bessemer Venture Partners LP" → same key) by dropping
legal and generic suffixes. Different firms that would collide are kept apart and only merge across legal
suffixes (LLC, Ltd ...): Fusion, Corner, Joule, Advent, Phoenix, ION / ION Group, Bain Capital / Bain Capital
Ventures, Sorenson Capital / Sorenson Ventures, Maverick Capital / Maverick Ventures, Valor / Valor Equity
Partners, Garage / The Garage, Union / Union Group, Valley Capital Partners / Valley Ventures, Kingfisher
Investment / Kingfisher Equity Partners, More VC / More Capital.
`INVESTOR_DISPLAY_NAMES` sets the shown name: proper spelling and the venture arm for corporates (NFX, Citi
Ventures, Salesforce Ventures, Samsung Ventures ...). `resolveInvestor` reuses an investor with the same key
and names new ones with the display name. Investors' `focusSectorsList` = top 3 sectors of the companies they backed.

### Tables (`src/db/schema.ts`, migrations as `addColumn` in `src/db/index.ts`)
companies (incl. origin, website_status, israel_evidence, logo_url, enriched_at, history_checked_at,
hidden_reason), funding_rounds (verify_status, verify_sources, verified_at, reported_total_usd),
round_investors (is_lead, source_count, source_urls), investors (portfolio_url, israel_only, crawl_status),
investor_portfolio, acquisitions (exit_type), job_postings (first_seen_at), news_signals (is_tech, tech_reason,
hidden_reason; Turso migration `data/migrations/2026-12-19-news-tech/`), sync_logs, meta,
portfolio_skips, company_events + company_event_sources (news events of Atlas companies; DDL in
`src/db/events-ddl.ts`, Turso migration `data/migrations/2026-12-16-company-events/`).
`hidden_reason` hides a company everywhere (never deleted): menu text, people, funds, non-Israeli, duplicates.

### Pipeline modules (`src/lib/`)
- `news-sync.ts` + `news-extract.ts`: RSS (CTech, Globes, Google News) → Gemini extraction → events. The same call
  returns `is_tech` per headline; the news list (`news-visibility.ts`) needs a company or deal link or `is_tech = 1`,
  non-tech headlines get `hidden_reason`; company links need the name as a whole word.
  Kinds: funding, acquisition, ipo (completed listings only, not filings or plans; exchange + ticker in
  `acquirer`, `valuation_musd` = value at the IPO price). The keyword pre-filter includes IPO words.
- `company-events.ts`: company events (appointments, offices, hiring plans, launches, partnerships, acquisitions
  by the company, layoffs) from the same extraction call, only for visible Atlas companies; verified when the key
  facts are in a source word for word, else `needs_review` (full run: publisher pages only, no grounding;
  14-day expiry). One event, many sources. Shown on the company page ("Recent events"),
  in `/signals`, the digest and the Slides; scored as adjustments (`docs/growth-signals-discovery.md` Part C).
- `enrich.ts`: website lookup (Gemini Search + domain guesses) and verification score ≥1.5
  (name in title + tagline/sector words + Israel evidence + Gemini-suggested); `retryWebsites` weekly for
  unverified; non-destructive (marks unverified, never deletes). `src/db/overrides.ts` = manual website fixes
- `logo.ts`: logo from site HTML (apple-touch-icon > svg > largest), served via `/api/logo?d=domain`; a white-only
  SVG (invisible on the white tile) is rejected
- `origin-text.ts` + `origin-verify.ts confirmOriginsFromStoredText`: before any grounded origin search, stored
  headlines/summaries and the creating article are read for an Israeli origin stated next to the name (quote + URL in
  israel_evidence); a company whose only deal makes it the buyer gets `not a startup event: …`. Extraction skips buyer
  headlines and bond/debt/public-offering "rounds", and maps Hebrew names to the Latin company with the same round
- `parked-domain.ts`: a site that redirects to, or is served by, a domain-parking/marketplace host (aftermarket,
  sedo, afternic, nameagents, …) or offers the domain for sale is never stored as a website (enrich, portfolio) or logo
- `SHOW_NEWS` (`news-visibility.ts`): one switch for every news headline list (overview box, company pages); off since
  the 19 Dec 2026 launch. News ingestion, extraction and the is_tech verdict keep running
- `ats-registry.ts`, `ats-sync.ts`, `discovery.ts`: jobs from Greenhouse, Lever, Ashby, Workable,
  SmartRecruiters, Comeet + generic career pages; button texts like "View details" filtered out.
  Jobs are replaced on every sync; `first_seen_at` is carried over by externalId. `postedAt` = the ATS's real
  publish date (Greenhouse `first_published`, Lever `createdAt`, Ashby `publishedAt`, Workable `published`,
  SmartRecruiters `releasedDate`); Comeet has none, so it stays null. Job URLs pass through
  `stripTrackingParams` (`url-clean.ts`: drops pms_*, utm_* and params holding an email).
  Scraped jobs (web scraper and the Comeet page's link fallback, never ATS API feeds) pass `job-quality.ts` before
  they are saved. Category, page-text, code and Hebrew-only titles, section, list and board links, and links to another
  site are dropped. A team-name title is replaced by the role in the posting URL. A board that names another Atlas
  company (Oasis → Cyera's Comeet) is not linked. QA `duplicate_job` flags only web jobs with the same apply link.
- `portfolio.ts` + `src/db/seed-funds.ts` (88 Israeli funds): portfolio crawler (3 page layouts)
- `round-verify.ts`: second source per round. Free paths first (publisher link, Atlas headlines already in
  `news_signals`, Google News RSS, company press pages); Gemini Search only for rounds added in the last 7 days
  with a disclosed amount, ≤5 a day. Amount must match ±10%; investors kept only if named verbatim
- `google-news-url.ts` + `source-resolve.ts`: a round whose source is a Google News link (news.google.com/rss/articles/…)
  gets the publisher's article as its source, without Gemini: Google's own batchexecute call ("Fbv4je"/"garturlreq",
  the method of the open-source googlenewsdecoder; undocumented, may change, rate-limited), else the publisher's RSS
  feed by headline. Investors written verbatim in the article are added (round-verify rule; one model call at most).
  Full run, 40 rounds a night, rounds without investors first, then the largest; the Google link stays in meta
  (`gnews:<round id>`); a failed link is retried after 7 days, at most 3 times. The same queue and limit read the
  **round's own publisher article** when the round has no investors (`primary:<round id>` in meta; roundups such as
  the CTech 2026 lists are left out); the quick run does this at once for the rounds it has just added (≤10).
  A lead only when the article says so ("led by", "X led", "lead investor"). `fetchArticleText` falls back to the
  page's JSON-LD `articleBody` when the story is not in `<p>` tags (CTech). Investors are written through
  `resolveInvestor` (slug, `investor_aliases`, investor key), so "Goldman" and "Goldman Sachs" are one investor
  (`INVESTOR_SHORT_NAMES` in `investor-key.ts`)
- `funding-history.ts`: earlier rounds via Gemini Search, only for companies added in the last 30 days, ≤3 a
  day, each round confirmed in its own article; skips a round if one of the same stage exists within 60 days
- `gemini.ts` + `gemini-budget.ts`: every Gemini call goes through a spending guard with counters in `meta`
  (`gemini:<day>:…`, `gemini:<month>:…`): grounded calls per step and day (round_verify 5, funding_history 3,
  origin 3, website 3, discovery 0), ≤10 a day, ≤150 search queries a month, $4 a month in all (non-essential
  calls stop at 75%). A limit skips the step without an error. Key in the `x-goog-api-key` header, 45 s / 60 s
  timeouts, HTTP status + short key-free summary in sync_logs (`gemini_error`) and `/api/health` (`gemini`);
  402 and 429 get their own heading in the morning mail. Limits can be raised with the repo variables
  `GEMINI_MONTHLY_USD`, `GEMINI_GROUNDED_PER_DAY`, `GEMINI_GROUNDED_QUERIES_PER_MONTH`.
  Since Dec 25 2026: every call sends `thinkingConfig.thinkingLevel` = `GEMINI_THINKING_LEVEL` (default `low`;
  `off` sends nothing; dropped for the run if the model answers HTTP 400 about it). Tokens are counted from
  `totalTokenCount` (thinking and search results included, whatever field reports them); a call that times out
  or returns unreadable JSON is counted with an estimate (prompt length / 4 in, 4,000 out,
  `gemini:<month>:estimated`). Per-step month counters `gemini:<month>:step:<step>:<calls|in_tokens|out_tokens|queries>`
  and `gemini:<day>:calls:<step>` feed `by_step` in `/api/health`; the morning mail warns at 50% and 80% of the
  monthly cap (`budget_warning_pct`). Only `geminiSearchJson` attaches `google_search` (a test enforces it)
- `format.ts`: `roundCategory()` + `ROUND_CATEGORIES` (Pre-Seed, Seed, Series A, B, C, D+, Growth & Other,
  Undisclosed); `jobDateLabel()` ("Posted <date>" or "Added <date>", in UTC)
- `queries.ts`: all page data; overview is 2026-only (`OVERVIEW_YEAR`)

### Seed data
- `src/db/seed-events.ts`: 336 sourced 2026 events (239 rounds, 97 exits) from CTech's 2026 funding and M&A
  lists. `ensureSeeded` never runs against Turso.
- `scripts/seed-ipos-2026.ts`: the completed 2026 IPOs (see below); NIS converted at the Bank of Israel rate
  of the IPO date.

### Frontend
Pages: Overview (`src/app/page.tsx` + `FundingExplorer.tsx`: stacked monthly column chart, group by
sector/round category/size, $ or # rounds, click a month to filter, round-number gridlines), Companies
(`CompaniesExplorer.tsx`, multi-select filters via `MultiSelect.tsx`), company profile, Funding & Exits
(`RoundsExplorer.tsx`: stage filter and badge by round category with the exact label small underneath; exits
tab has an "Exit" column with Acquisition / IPO badges, no Status column), Investors, Jobs (`JobsBoard.tsx`:
"Posted" / "Added" date per job, no technical aggregation card), About & Methodology
(`src/app/about/page.tsx`). `InvestorChip.tsx`: one neutral chip for all investors, lead marked "LEAD".
`/sync` admin console exists but is hidden from the menu and blocked in production.

### Production setup
- `src/db/index.ts`: uses Turso when `TURSO_DATABASE_URL` is set, else `data/il-finder.db`
- Vercel env vars: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `DISABLE_AUTO_SYNC=1`, `NEXT_PUBLIC_GA_ID`,
  `NEXT_PUBLIC_SITE_URL=https://www.israelstartupatlas.com` (Production only)
- `src/middleware.ts`: on Vercel blocks /sync, /api/sync, /api/deals, /api/extract-deal, /api/cron and every
  non-GET API request (prevents vandalism)
- GitHub Actions `.github/workflows/nightly.yml`, started by the operations sheet (Apps Script, workflow_dispatch
  with the `GITHUB_DISPATCH_TOKEN` Script Property), Israel time: **quick** at 07:00, 13:00, 19:00 (news, newest
  first, 100 per feed → deal and company-event extraction, newest first, ≤90 headlines → investors from the new rounds' own articles (≤10) → enrich 10 new companies → verify 10 rounds) and
  **full** at 03:00 (origin checks of new companies, ≤3 grounded searches → company events verification, ≤40
  publisher pages, no Gemini, 14-day expiry → round sources: Google News links, publisher articles of rounds without investors and the stage of "Undisclosed" rounds (40 rounds; stage only when written next to the round's amount, `round-type-text.ts`, no Gemini) → website fixes → logos → unverified
  websites → funding history (3 new companies) → board discovery → jobs → data quality). GitHub's own 01:17 UTC schedule (it
  started 13–19 hours late) is the fallback for full only. A failed start mails the owner at once (one mail per error
  per day; HTTP 0 points to Apps Script re-authorization) and is retried once 10 minutes later (`retryAtlasDispatch`). One concurrency group; a full run skips when today's
  full already succeeded. Each run writes one `nightly_quick` / `nightly_full` row in sync_logs, read by
  `GET /api/health`; the sheet's `morningHealthCheck` (09:00) mails the owner only when something is wrong or a
  company was newly hidden.
- New companies from the news: visible when the text says Israeli, or when a trusted Israeli outlet (CTech/Calcalist,
  Globes, Geektime, Times of Israel, Haaretz, Ynet; `src/lib/outlets.ts`) reported them, with the evidence in
  `israel_evidence`; otherwise hidden and searched (`src/lib/origin-verify.ts`). The outlet does not vouch for an
  acquired company (often the foreign target of an Israeli buyer). An outlet-reported company is hidden only if a
  fetched page shows a foreign base with no Israeli link around it. Descriptions ("U.S. aircraft maintenance
  business") and Hebrew-only names (Globes' Hebrew feed) never create a company. Before any new company is created
  (any source), `suspectNameReason` (`src/lib/company-guards.ts`) creates it hidden (`pending review: name …`) when the
  name reads like a description ("Former IDF cyber officers", "… motor maker", 4+ words, a verb), is a known foreign
  company (Anthropic, OpenAI, …) or matches an investor (R-Squared → R-Squared Ventures); the morning mail lists them
  and nothing unhides them automatically.
  Repo secrets: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `GEMINI_API_KEY`
- Gemini billing: prepaid credits, auto-reload off. Grounding is billed per search query ($14 / 1,000 on
  Gemini 3+; one prompt often runs 2–3 queries). The "5,000 free a month" assumption did not hold: December
  2026 cost ₪53.8, ₪5.6 of it tokens. Target: ≤ ₪15 a month, enforced by `gemini-budget.ts`.
  Dec 25 2026: credits ran out (HTTP 402). AI Studio showed ₪3–8 a day after the Dec 18 caps while the counter
  showed ~$0.05 a day (356 calls, 334k tokens, 57 queries in 25 days): the counter missed billed tokens
  (default dynamic thinking, billed as output) and calls that timed out. Fixed by the thinking cap and the
  counting above; compare AI Studio with `by_step` after a day
- Nightly time limits: each step has its own budget and the run has a deadline (`NIGHTLY_DEADLINE_MIN`); the
  `record` step always runs. Job timeouts: quick 11 min, full 32 min

## Commands
| Command | Purpose |
|---|---|
| `npm run dev` | local site (use `DISABLE_AUTO_SYNC=1 npm run dev` while a script runs) |
| `npm test` | unit tests (`url-clean`, `investor-key`) |
| `npm run refresh` | websites → funding history → investor verification (long; resumable) |
| `npm run cleanup` | data QA: backup, merge duplicate rounds/companies, hide junk, rename, CSV report |
| `npm run nightly` | the nightly job (local DB unless Turso env vars are set) |
| `npm run portfolios` / `npm run verify` / `npm run enrich` | individual steps |
| `npx tsx scripts/hide-companies.ts` | hide a curated list of non-Israeli companies |
| `npx tsx scripts/merge-investors.ts [--apply]` | merge investor name variants (preview without `--apply`) |
| `npx tsx scripts/seed-ipos-2026.ts [--apply]` | add the 2026 IPOs (preview without `--apply`; safe to re-run) |

Running a script against Turso, without touching `.env.local` (token expires after a day):
```sh
export TURSO_DATABASE_URL=$(turso db show israel-startup-atlas --url)
export TURSO_AUTH_TOKEN=$(turso db tokens create israel-startup-atlas -e 1d)
npx tsx scripts/<script>.ts            # preview first: must end with "(Turso)"
unset TURSO_DATABASE_URL TURSO_AUTH_TOKEN
```

## Gotchas
- Never put Turso credentials in `.env.local`: local scripts would write to the live database.
- The live database is Turso. The local `data/il-finder.db` is a snapshot from 13 Dec 2026.
- Schema changes (new column/table) must also be applied to Turso by hand, BEFORE pushing the code that uses
  them, because migrations only run locally. Keep them as `data/migrate-YYYY-MM-DD.sql`; `data/*.sql` is
  gitignored, so commit them with `git add -f`. `ALTER TABLE ... ADD COLUMN` fails if run twice.
- Uploading a local DB to Turso: `sqlite3 data/il-finder.db .dump > dump.sql` then
  `turso db shell israel-startup-atlas < dump.sql` (`--from-file` produced an empty database). Delete the dump
  afterwards (gitignored).
- `data/fix-sett.sql` is already applied and uses hard-coded investor IDs from before the investor merge:
  do not run it again.
- Stop `npm run dev` before long scripts (two writers on one SQLite file).
- Public repos: GitHub pauses scheduled workflows after 60 days without commits.

## Done on 13 Dec 2026 (commit 42e593e, deployed)
- Round categories for the stage filter, badges and the overview chart; neutral investor chips
- Investor merge: 165 duplicate records merged (locally and on Turso), kept-apart list and display names as
  described under Investors
- IPO exits: "ipo" event kind, extractor rule, Exit column with Acquisition / IPO badges, company status
  "Public". 2026 IPO seed applied locally and on Turso:
  - XTEND: NASDAQ: XTND, 17 Feb 2026, $1.5B valuation, $152M raised; listed through a reverse merger with
    JFB Construction Holdings, not a traditional IPO (Globes)
  - Smart Shooter: TASE: SMSH, 2 Mar 2026, ~$293M post-money, NIS 200M (~$65M) raised (CTech)
  - Cando Drones: TASE: CNDO, 8 Jul 2026, NIS 102M (~$33.5M) post-money, NIS 19M (~$6.2M) raised (Globes;
    BoI rate 3.044)
  - Left out: Quantum X Labs (merger), Duke Robotics (uplisting from OTC); filed or planned only: UVision,
    Silentium, Civan Lasers, BridgeWise, Lendbuzz, Cato Networks
- Job dates: `first_seen_at` kept across syncs; "Posted" / "Added" on the Jobs page; jobs header simplified
- Turso migration `data/migrate-2026-12-13.sql` applied (job_postings.first_seen_at backfilled from
  synced_at; acquisitions.exit_type)
- Earlier the same day: tracking params stripped from job URLs (`url-clean.ts`, PR #1; cleanup SQL applied on
  Turso); `atlas-dump.sql` removed from the repo; CLAUDE.md added

## Data state (Turso, 13 Dec 2026 evening)
805 companies (83 hidden), 736 funding rounds (256 in 2026, ~$16.7B), 103 exits (100 acquisitions, 3 IPOs),
4,534 jobs (1,064 in Israel), 1,132 investors after the merge. 182 of the 2026 rounds have investors.

## Open items
1. Check the deploy of 42e593e on the live site: exits tab badges, merged investor names, job dates
2. Confirm the GitHub Actions nightly runs succeed; make the repo public for the portfolio
3. Missing investors on ~75 2026 rounds: let Gemini read unreachable articles (url_context tool), keep the
   verbatim-quote rule
4. Funding history for the ~97 renamed companies (e.g. BeeHero shows $0): one-off batch run
5. Google News links as round sources: resolved nightly by `source-resolve.ts` (second sources in `verify_sources` and
   exits still keep Google links)
6. Fund websites still unresolved (Fortissimo, ScaleUp, Catalyst, Terra, ...)
7. README: screenshots; cookie banner later
8. Watch for 2026 IPOs still pending (UVision, Silentium, Civan Lasers, BridgeWise, Lendbuzz); the extractor
   should pick them up, otherwise add them to `seed-ipos-2026.ts`
9. `atlas-dump.sql` (with one third-party email in a job URL) is still in Git history (commit 93a8e3d);
   rewrite history before making the repo public if that matters
