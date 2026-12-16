# Hide 8 fake companies (16 Dec 2026)

**Status: not applied yet.** Data only: **no schema change**, nothing is deleted. Branch `fake-company-guard`.
The code in the PR stops new ones from appearing. It can be merged before or after this runs; neither depends on the other.

The ids are **production ids**, read from the live site's public API (`/api/companies/<slug>`) on 16 Dec 2026. The
local snapshot does not have most of these rows. Every statement matches `id AND slug` and only changes a row whose
`hidden_reason` is empty, so it does nothing if an id points at another company, and it is safe to run twice.

## What happened
- **Seven of the eight** were created by the 07:00 quick run on 16 Dec (05:55–05:56 UTC) in its **deal extraction** step
  (`news-extract.ts` → `ingestEvent` → `resolveCompany`, `origin = event`), all from CTech headlines.
  - The model returned the phrase the headline uses *instead of* a name as the company name, or the subject of a
    non-startup deal.
  - The new rule "a company reported by a trusted Israeli outlet is visible" then showed them at once.
- **The eighth (623)** is older and comes from the **portfolio crawler** (Hetz Ventures). It took Oak's tagline as the name.

| id | Shown as | Headline (CTech) | Linked rows |
|---|---|---|---|
| 993 | Former Israeli intelligence researchers | "Former Israeli intelligence researchers raise $35 million to stop AI agents from bypassing security rules" (1 Dec) | round 999 |
| 994 | Former IDF cyber officers | "Former IDF cyber officers raise $10 million to build an AI workforce for security teams" (30 Nov) | round 1000 |
| 997 | Former Coinbase executives | "Former Coinbase executives raise $11.5 million to tackle the quantum encryption threat" (23 Nov) | round 1003 |
| 999 | Former Nexar AI researchers | "Former Nexar AI researchers raise $13 million Seed to bring autonomous-driving simulations to AI agents" (11 Nov) | round 1004 |
| 996 | Arrow 3 and Barak MX motor maker | "Arrow 3 and Barak MX motor maker raises $180 million for expansion" (24 Nov) | round 1002 |
| 998 | Anthropic | "Anthropic prices IPO at $83, valuing Claude maker at $1.5 trillion" (18 Nov) | exit 189 (IPO), ~720 jobs (0 in Israel) |
| 995 | R-Squared | "R-Squared raises $50 million to build a bridge between Israeli startups and Silicon Valley" (25 Nov) | round 1001 |
| 623 | The AI-Native Identity Operating System | Hetz Ventures portfolio page | round 777, 11 jobs, 1 portfolio link |

## What it changes
| ids | `hidden_reason` |
|---|---|
| 993, 994, 996, 997, 999 | `not a company: description from a headline, the company is not named` |
| 998 | `not an Israeli company` |
| 995 | `not a startup: fund raise of the investor R-Squared Ventures (investors.id 1064)` |
| 623 | `duplicate of Oak (companies.id 360): the portfolio crawler took the tagline as the name` |

## What happens to the linked rows
Nothing is deleted or moved. Rounds, the exit, jobs and the portfolio link stay in their tables with their sources.
The site leaves out every row of a hidden company: rounds, exits, jobs, totals, `/signals` and the sitemap.
- **Rounds 999, 1000, 1002, 1003, 1004:** real rounds of companies the headline does not name. The Atlas does not
  guess the name. If a later article names the company, the pipeline records it under that name.
- **Exit 189 (Anthropic IPO) and Anthropic's jobs:** not an Israeli company, so they are no longer listed.
  - Board sync still reads its job board, as it does for every hidden company; its jobs are kept but not shown.
- **Company events:** none are linked to these eight.

## The right matches
- **r-squared:** the headline is about **R-Squared Ventures**, the investor already in the Atlas (`investors.id 1064`,
  `r-squared-ventures`). It reports a raise of the fund itself, not a startup round. The Atlas does not record fund
  raises, so round 1001 is not moved to the investor; it stays hidden with company 995. The website the website
  step found for 995 (`r-squared.com`) is not checked against the fund and is not used anywhere else.
- **623:** a duplicate of **Oak** (`companies.id 360`, visible). Oak already has the same round (350: Seed, $60M,
  15 Jul 2026, same PR Newswire source) and its investors. Oak's own record is not changed.
  - Two leftovers stay with hidden 623: its Hetz Ventures portfolio link and the "strategic angel investors" entry.
  - Moving that link to Oak would be a separate change.

## Run
```sh
turso db shell israel-startup-atlas < data/migrations/2026-12-16-hide-fake-companies/preview.sql
```
Check:
- 8 companies with empty `hidden_reason`
- the linked counts
- 2 rows for Oak and R-Squared Ventures

If any company row is missing or has another name, stop.
```sh
turso db shell israel-startup-atlas < data/migrations/2026-12-16-hide-fake-companies/apply.sql
turso db shell israel-startup-atlas < data/migrations/2026-12-16-hide-fake-companies/verify.sql
```
Expect:
- 8 rows with the reasons above
- `still_visible = 0`
- the same linked counts as the preview
- ShopperAI and Irregular still visible (empty `hidden_reason`)

The site shows the change within an hour (page cache).

## Undo
```sql
UPDATE companies SET hidden_reason = NULL WHERE id IN (623, 993, 994, 995, 996, 997, 998, 999)
  AND hidden_reason IN ('not a company: description from a headline, the company is not named', 'not an Israeli company',
  'not a startup: fund raise of the investor R-Squared Ventures (investors.id 1064)',
  'duplicate of Oak (companies.id 360): the portfolio crawler took the tagline as the name');
```
