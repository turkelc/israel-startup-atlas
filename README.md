<p align="center">
  <img src="public/brand/logo-horizontal.png" alt="Israel Startup Atlas" width="420" />
</p>

<p align="center">
  A free, sourced map of the Israeli startup ecosystem: companies, funding rounds, acquisitions, investors and open jobs, updated daily.
</p>

<p align="center">
  <a href="https://www.israelstartupatlas.com"><strong>www.israelstartupatlas.com</strong></a>
</p>

---

## Why

Startup Nation Central closed its Finder database in September 2026, leaving no free place to follow who is raising, who is investing and who is hiring in Israeli tech. Israel Startup Atlas fills that gap, built around one rule: **every data point is linked to a source**. If a round, an investor or a website cannot be confirmed, it is marked as unverified or left out.

## What's inside

| Page | What it shows |
|---|---|
| **Overview** | 2026 at a glance: capital raised, rounds, exits; monthly funding chart that can be grouped by sector, round type or round size, and clicked to filter the rounds below |
| **Companies** | Searchable directory with sector, total funding, last round and open jobs |
| **Company profile** | Funding history with investors and source links, acquisition, verified website, open positions |
| **Funding & Exits** | Every 2026 round and acquisition, filterable |
| **Investors** | Israeli VC funds with their portfolios and the rounds they joined |
| **Open Jobs** | Positions read directly from company career pages |

## How the data is built

```
News (CTech, Globes, Google News)  ──► Gemini extraction ──► events (round / acquisition + source URL)
                                                                  │
Fund websites ──► portfolio crawler ──────────────────────────────┼──► company resolver ──► company pages
                                                                  │
Career pages ──► ATS detection (Greenhouse, Lever, Ashby, …) ─────┘
```

**Event-first model.** No hand-maintained company list: every fact enters as an event with its source, and companies are created and updated from events (`src/lib/ingest.ts`). Total funding, valuation and last round are derived from events, never typed in.

**Verification**

- **Rounds**: kept only if the source article names the company and states the amount and date; a second, independent article is searched for and the number of sources is stored (`src/lib/round-verify.ts`)
- **Investors**: listed only when the article names them word for word
- **Funding history**: earlier rounds of each company are searched with Gemini + Google Search and confirmed in their own articles before they count toward total funding (`src/lib/funding-history.ts`)
- **Websites**: must match the company name and show independent signals (Israeli address, phone, office, matching description); unconfirmed sites are flagged and re-checked weekly (`src/lib/enrich.ts`)
- **Data QA**: duplicate rounds and companies are merged, scraped non-company entries hidden, names normalized (`scripts/cleanup.ts`)

**Daily update.** A GitHub Action (`.github/workflows/nightly.yml`) pulls new deals from the news, adds new companies, verifies pending rounds, fills funding history, fixes websites and logos, and refreshes jobs.

## Export for the job scan

`GET /api/export/funded-companies?days=90` is read-only and returns JSON for the daily-job-scan sheet. A company is
included only if it meets every one of these conditions:

- its last round was announced within the last `days` days (default 90; a whole number from 1 to 3650);
- the last round is not seed stage (Seed, Pre-Seed, or their extensions);
- its status is Active and it is not hidden;
- it has a careers URL that is not empty, or a known ATS (any ATS except a generic web page).

Companies are sorted newest round first. Each company has these fields:

| Field | What it holds |
|---|---|
| `name` | Company name |
| `domain` | Company domain |
| `website` | Company website |
| `last_round_type` | Stage of the last round |
| `last_round_date` | Date of the last round |
| `careers_url` | The company's careers page; an empty string when only the ATS is known |
| `job_source` | The company's ATS feed, in the sheet's `type: url` format (formats below) |

`job_source` formats:

| ATS | `job_source` |
|---|---|
| Greenhouse | `greenhouse: https://boards-api.greenhouse.io/v1/boards/<token>/jobs` |
| Lever | `lever: https://api.lever.co/v0/postings/<token>` |
| Ashby | `ashby: https://api.ashbyhq.com/posting-api/job-board/<token>` |
| Workable | `workable: https://apply.workable.com/<token>/` |
| SmartRecruiters | `smartrecruiters: https://careers.smartrecruiters.com/<token>` |
| Comeet (uid and token) | `comeet-api: https://www.comeet.co/careers-api/2.0/company/<uid>/positions?token=<token>` |
| Unknown or generic web page | empty string |

The Comeet token is the public careers-page token that Comeet embeds in each company's own careers page. Logic:
`src/lib/funded-export.ts`.

## Tech stack

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS · Drizzle ORM · SQLite locally / Turso (libSQL) in production · Gemini API with Google Search grounding · GitHub Actions · Vercel

## Run locally

```bash
npm install
cp .env.example .env.local      # add a GEMINI_API_KEY to enable extraction and verification
npm run dev                     # http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm run refresh` | Full refresh: websites, funding history, investor verification |
| `npm run cleanup` | Data QA pass with a backup and a CSV report of every change |
| `npm run nightly` | The daily update, as run by GitHub Actions |
| `npm run portfolios` | Crawl Israeli VC portfolios |

## Author

Built by **Cem Turkel**, data and marketing analyst in Tel Aviv.
[LinkedIn](https://www.linkedin.com/in/cemturkel) · [GitHub](https://github.com/turkelc)

Not affiliated with Startup Nation Central or any fund listed.
