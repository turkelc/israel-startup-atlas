# Data quality audit — Phase 1

Branch `data-quality-audit` · 13 Dec 2026 · read-only: nothing in the code or the databases was changed.

**Scope of the numbers.** All counts come from read-only queries on the local `data/il-finder.db` (snapshot of
13 Dec, with today's investor merge and IPO seed applied). Turso was not queried for this audit. Production
counts differ slightly, but every root cause below is in the code, so it applies to both. Where a production
figure is quoted, it was taken earlier today.

## Summary

| # | Issue | Root cause (one line) | Records affected (local) | Schema change |
|---|---|---|---|---|
| 1 | Investor types | Any two capitalized words are classified as "Angel / Syndicate" | 450 typed Angel; 255 of them are clearly firms | none |
| 2 | Investor duplicates | Name key misses Corp/Co/SA and spacing variants | 7 safe groups + 14 spacing variants; 49 ambiguous pairs + 3 people | `investor_aliases` table |
| 3 | Company sectors | Portfolio crawler creates companies as "Other" and nothing classifies them later | 387 of 705 visible companies in "Other" (379 from portfolios) | `companies.sector_source`, `companies.tagline_source` |
| 4 | Israeli jobs KPI | Overview counts jobs of hidden companies, Jobs page doesn't; web scraper invents locations; "IL" = Illinois | 44-job gap; 1,197 jobs with an invented location; Israeli count 843 → ~474 after the fix | none |
| 5 | Funding stages | Combined/odd labels not normalized; company `last_round_type` stale | 18 rounds with odd labels (7 → Undisclosed); 101 companies with stale lowercase values | none |

**Decisions recorded (13 Dec).**
- New investor types "Corporate VC" and "Unclassified" are approved.
- A company and its venture arm are never merged automatically.
- Round labels with no clear stage go to "Undisclosed", keeping the original; a stage is never guessed.
- The sector taxonomy needs your approval before Phase 2 (section 3).

Healthy today (baseline for Phase 4): 0 orphan funding rounds, 0 rounds without a source URL, 0 duplicate
company domains. 1 duplicate company name ("Anima" ×2; may be two different companies → manual review).

---

## 1. Investor classification

**Root cause.** `resolveInvestor` in `src/lib/ingest.ts:137` sets the type when an investor is first seen:

```ts
type: /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(name.trim()) ? "Angel / Syndicate" : "VC",
```

The rule was meant to catch person names ("Elad Gil"), but every firm with a two-word name matches it:
Insight Partners, Sequoia Capital, Index Ventures, Intel Capital, Tiger Global, Andreessen Horowitz. Names with
a third word, a digit or an all-caps part ("Bessemer Venture Partners", "83North", "NFX") escape it and become
"VC". The type is never revisited afterwards. The portfolio crawler (`src/lib/portfolio.ts:262`) always sets "VC".

**Affected.** 1,131 investors: 681 "VC", 450 "Angel / Syndicate".
- **255 of the 450 contain a firm word** (Partners, Capital, Ventures, Fund, Group, Holdings, Investments,
  Management, Equity, Labs, Bank, Global, Growth, Next ...). Examples, most rounds first: Insight Partners,
  Sequoia Capital, Zeev Ventures, Index Ventures, Battery Ventures, Salesforce Ventures, Intel Capital, Samsung
  Next, Vertex Ventures, Craft Ventures, Greenfield Partners, Tiger Global, Canaan Partners, Redpoint Ventures.
- **195 have no firm word.** Most are real people (Assaf Rappaport, Yotam Segev, Elad Gil, Shlomo Kramer, Reid
  Hoffman), but many are firms or corporates: Andreessen Horowitz, General Catalyst, General Atlantic, Goldman
  Sachs, Morgan Stanley, Check Point, Baillie Gifford, Franklin Templeton, Schneider Electric, Mitsubishi
  Electric, Fifth Wall, Highland Europe. Full list in Appendix A.

**Proposed code fix** (rule-based, no Gemini):
- New `classifyInvestor(name)` in `src/lib/investor-key.ts`:
  1. firm word or legal suffix → "VC";
  2. a curated list of corporates and their arms (Intel, Samsung, Salesforce, Nvidia, Check Point, Goldman
     Sachs, Morgan Stanley ...) → "Corporate VC";
  3. a curated list of well-known firms without a firm word (Andreessen Horowitz, General Catalyst, General
     Atlantic, Baillie Gifford, Fifth Wall, Highland Europe, Tiger Global ...) → "VC";
  4. otherwise **"Unclassified"**. A person is never guessed from capitalization alone. "Angel / Syndicate"
     is set only when the source explicitly says so: a manual list, or the extractor marking an investor as
     an individual.
- `resolveInvestor` uses it for new investors.

**Proposed data fix.**
- Reclassify the 255 firm-word records to "VC" or "Corporate VC".
- For the 195 others, apply only the curated firm and corporate lists. Everything not on a list keeps its
  current type and goes to the review list. Nothing is guessed.

**Schema.** None (`investors.type` is free text).

**Risks.**
- The Investors page type filter is built from the values in the data (`queries.ts:573`). The new values
  ("Corporate VC", "Unclassified") will appear in that dropdown automatically (approved).
- The curated lists need maintenance.

**Manual review.** The 195 ambiguous names (Appendix A).

---

## 2. Investor duplicates

**Root cause.** `investorKey()` in `src/lib/investor-key.ts` strips generic and legal suffixes, but not
corporate forms: Corp, Corporation, Co, Company, SA, Limited, plc, GmbH, Technologies. Its key also keeps
spaces, so "83North" and "83 North" differ. Merged-away names aren't remembered either. Each new spelling is
only caught if it happens to produce the same key.

**Affected.**

*Safe merges: same firm, legal or corporate suffix only (7 groups):*

| Keep (proposed canonical) | Merge |
|---|---|
| Intel Capital (11 rounds) | Intel Capital Corp. (1) |
| Nvidia (3) | Nvidia Corp. (1) |
| Planven (3) | Planven Investments SA (1) |
| IT-Farm (2) | IT-Farm Corp (1) |
| Phoenix Insurance (2) | Phoenix Insurance Company (1) |
| JetBlue Ventures (1) | JetBlue Technology Ventures (1) |
| Fidelity Management & Research | Fidelity Management & Research Co. / LLC |

JetBlue Ventures / JetBlue Technology Ventures are two names of the same venture arm, not a company and its
arm. **Dell / Dell Technologies Capital is a company and its venture arm**, so it's on the ambiguous list.

*Spacing and punctuation variants (14):* 83North / 83 North, 40North / 40 North, Next47 / Next 47, SeedIL / Seed IL
Ventures, Square Peg / SquarePeg Capital, NextGear Ventures / Next Gear Ventures, GroundUp Ventures / Ground Up
Ventures, OliveTree / Olive Tree Ventures, AlphaDrive Ventures / Alpha Drive, LeumiTech77 / LeumiTech 77,
SCB10X / SCB 10X, RiverPark Ventures / River Park Ventures. Also abbreviations in brackets: GreatPoint
Ventures (GPV), Koch Disruptive Technologies (KDT), Ten Eleven Ventures (1011vc).

*Not merged automatically (manual review):*
- **Kept-apart pairs** that this rule would join: Garage / The Garage, Valley Capital Partners / Valley
  Ventures, More VC / More Capital. They stay apart, as you decided.
- **E-merge / Emerge:** possibly different firms.
- **49 pairs** (Appendix B):
  - fund families of one manager: Pitango First / Growth, Viola Growth / Credit, Vertex Growth / Israel,
    Hanaco Growth, Goldman Sachs Growth, Morgan Stanley Expansion Capital;
  - company vs. venture arm, never merged automatically: Dell / Dell Technologies Capital, Samsung
    Ventures / Samsung Next / Samsung Electronics, Microsoft / Microsoft M12, CrowdStrike / CrowdStrike
    Falcon Fund, Goldman Sachs / Goldman Sachs Growth;
  - likely typos: Qumra Capital / Qumra Capita;
  - different firms: Phoenix Capital Partners / Phoenix Insurance, Valley Capital Partners / Valley Bank.
- **Same person, different transliteration:** Avishai Abrahami / Avishai Avrahami, Yinon Costica / Yinon
  Kostika, Yassi Matias / Yossi Matias.

**Proposed code fix.**
- Extend the suffix list with Corp, Corporation, Co, Company, SA, Limited, plc, GmbH, AG, NV, BV and
  Technologies.
- Strip bracketed abbreviations.
- Compare keys with spaces and hyphens removed.
- Look up `investor_aliases` first in `resolveInvestor`, so a merged-away name resolves to its canonical
  investor forever.
- Keep `INVESTOR_KEEP_APART` and `INVESTOR_DISPLAY_NAMES` as they are.

**Proposed data fix.**
- Run `scripts/merge-investors.ts` with the extended key. It keeps every funding round link: links move to
  the kept investor, a duplicate link on the same round is dropped, and the lead flag is kept.
- Write every merged name into `investor_aliases`.
- Expected: 21 groups (7 + 14), about 24 records. Before and after counts of `round_investors` will be
  reported; they must be equal except for duplicate links on the same round.

**Conflict with today's merge (needs your decision).** The merge applied earlier today, locally and on Turso,
followed the rule in force then and joined company and venture-arm records into one investor. That breaks the
new rule:

- **13 clear company + arm merges:** Salesforce, PayPal, AT&T, Qualcomm (company records merged into the arm);
  Samsung, Citi, Carrier, Micron, Okta, AMD, Hitachi, Coinbase, Snowflake (the company record was kept and
  renamed to the arm).
- **4 to check:**
  - Elron / Elron Ventures (holding vs. its venture arm)
  - SVB / SVB Capital (bank vs. its venture arm)
  - Bankless / Bankless Ventures (media company vs. fund)
  - BlackRock / BlackRock Capital Investment Advisors (parent vs. subsidiary)

CrowdStrike Inc. and Xerox Ventures LLC differ only by a legal suffix, so they don't conflict.

Under the new rule, `INVESTOR_DISPLAY_NAMES` and the merge script would stop joining such pairs. Undoing
today's merges is possible but not exact: the round links were moved to the arm, and which round named the
company itself is only recoverable from each round's source article.

Options:
- (a) keep today's merges as an approved exception;
- (b) split them in Phase 2, re-checking each round's source.

**Schema.** New table
`investor_aliases(alias_key TEXT PRIMARY KEY, alias_name TEXT, investor_id INTEGER REFERENCES investors(id))`.

**Risks.** A wrong merge moves round links to the wrong firm. Merges are kept reversible through the alias
table, which records the original name.

**Manual review.** Appendix B, plus E-merge / Emerge and the 3 person pairs.

---

## 3. Company sectors

**Root cause.**
- 379 of the 387 "Other" companies were created by the portfolio crawler (`origin = 'portfolio'`), which
  inserts them with `sector: "Other"` and no tagline.
- Nothing later classifies them. `resolveCompany` (`src/lib/ingest.ts:91`) only replaces "Other" when a
  *news event* about the company brings a sector, and most portfolio companies never appear in the news feed.
- `enrich.ts` finds and verifies websites, but doesn't read a description or set a sector.
- The other 8 come from news events where the taxonomy has no category, or the extractor chose badly:

  | Company | Tagline | Should be |
  |---|---|---|
  | HiBob | HR software | no HR category |
  | Buildots | construction tracking | no category |
  | HyperGuest | travel tech | no category |
  | Particula | smart toys | no category |
  | Lynxight | AI pool safety | — |
  | Gen Labs | stealth | — |
  | Botanica | R&D firm | — |
  | Perion | adtech | **AdTech & MarTech** (category exists; extractor error) |

**Affected.** 387 of 705 visible companies (55%). 379 of them have no tagline, but all 387 have a domain.
Examples: Orca Security, Guesty, Aqua Security, Applitools, Anecdotes, Airobotics, Arbe, ASOCS.

**Taxonomy review.** The 12 values (`news-extract.ts` `SECTORS`; `enrich.ts` keeps its own `SECTOR_WORDS`)
have no place for HR & future of work, commerce & retail, travel & hospitality / proptech (Guesty, HyperGuest,
Buildots), mobility & automotive, food & agri, gaming, education.

**Proposed taxonomy, with estimated counts (for your approval before Phase 2).**

How the counts were made:
- I read the official homepage of each of the 385 "Other" companies that have a website (meta description,
  else page title). This was a plain HTTP fetch: nothing stored, no Gemini.
- 363 pages gave usable text; 22 failed or were empty.
- A keyword-rule pass assigned a sector only when one sector clearly won.

These are **estimates for sizing the taxonomy, not results**. The pass made visible mistakes (JFrog →
Mobility because of "supply chain", Mesh Payments → HR, Anecdotes → AI instead of Cybersecurity). Phase 2
tightens the rules, and every assignment is reviewable.

| Sector | Status | Est. companies from "Other" | Examples |
|---|---|---|---|
| Cybersecurity | existing | 30 | Legit, Transmit, Savvy |
| HealthTech & Bio | existing | 24 | FlowRx, Dimer Health, DeepCure |
| Cloud & Infra | existing | 20 | MetalBear, 4manalytics |
| SaaS & Productivity | existing | 17 | Darrow, Sightful, Lightico |
| **Real Estate & Travel** | **new** | **14** | Guesty, HyperGuest, Waltz |
| AdTech & MarTech | existing | 14 | Taboola, Kidoz |
| AI & ML | existing | 11 | Lynxight, Lightrun |
| **Mobility & Automotive** | **new** | **10** | Upstream, Windward, Travelier |
| FinTech | existing | 9 | Next Insurance, Trullion, Assured Allies |
| **Food & AgTech** | **new** | **8** | BeeHero, ImaginDairy, NewMoo, Botanica |
| **HR & Work** | **new** | **7** | HiBob, Covver, Healthee |
| Climate & Energy | existing | 6 | enSights, Gigablue |
| Quantum & DeepTech | existing | 5 | Qedma, Vayyar, Arbe |
| Defense & Autonomy | existing | 4 | Airobotics, Regulus |
| Web3 & Crypto | existing | 4 | The Graph, Index Coop |
| **Commerce & Retail** | **new** | **3** | Yotpo, Trigo Retail |
| Settled by rules | | **186** | |
| Unclear → Gemini (≈8 calls at 25 per call) or review | | **177** | |
| No usable homepage text → stays "Other", review | | **22** (+2 with no website) | |

My suggestion:
- **Adopt Real Estate & Travel, Mobility & Automotive and Food & AgTech.** Each has enough companies, and
  Buildots, Guesty, HyperGuest and BeeHero have nowhere else to go.
- **HR & Work (~7) and Commerce & Retail (~3) are small.** Yotpo could equally sit in AdTech & MarTech.
  Folding these into "SaaS & Productivity" is a reasonable alternative.
- **Gaming and EdTech:** not proposed (too few).

Your call.

**Proposed code fix.**
1. One shared `SECTORS` constant (with keyword rules), imported by `news-extract.ts`, `enrich.ts` and the
   new classifier.
2. New pipeline step `describeCompanies`:
   - fetch the company's own homepage (its domain is known; no Gemini needed);
   - take the `<meta name="description">` / `og:description` text;
   - store it as the tagline, with `tagline_source` = the page URL.
3. Rule-based classifier on that official description: keyword rules per sector, needing at least 2 hits
   and a clear winner. Sets `sector_source = 'rules:<url>'`.
4. Gemini only for what rules can't settle: one batched call per 25 companies, with the official
   description as the only input, `sector_source = 'gemini:<url>'`, capped per run.
   **Estimate from the homepage test: 177 companies left → about 8 Gemini calls.** I'll give you the exact
   number from a preview before any call is made.
5. Run the step nightly for new portfolio companies, after enrichment.

**Proposed data fix.**
- Only companies whose official site was fetched get a tagline and sector.
- Unreachable sites, unverified websites and unclear descriptions stay "Other" and go on the review list.
- Perion is corrected to AdTech & MarTech, the category its own tagline names.

**Schema.** `companies.tagline_source TEXT`, `companies.sector_source TEXT` (provenance for every
non-manual value).

**Risks.**
- Marketing copy can mislead a keyword rule, hence the clear-winner threshold and the review list.
- A company website that `enrich.ts` hasn't verified could belong to another firm. Only verified websites
  (`website_status` = verified) are used.
- New sectors change the Overview chart's sector groups.

**Manual review.**
- The taxonomy additions (your decision).
- Companies that stay "Other" after the run.
- Rule vs. Gemini disagreements.

---

## 4. KPI consistency: Israeli job openings

**Root cause of the mismatch.**
- Overview: `queryOverview` reads every job row (`src/lib/queries.ts:46`) and counts `is_israel = 1`
  (`:179`). It does **not** drop jobs of hidden companies.
- Jobs page: `queryJobs` keeps only jobs whose company is visible (`:666–669`).
- The difference is exactly the jobs of hidden companies. Locally it's 887 vs 843 = 44 (36 from companies
  hidden as "nav text", 8 from "not an Israeli company"). Production showed 1,064 vs 1,020, the same 44.
- The Companies page (`:231–263`) counts per company and only shows visible ones, so it's consistent with
  the Jobs page. Caching or refresh timing play no role: all pages are `force-dynamic`.

**Underlying defects in what counts as an "Israeli job".**
- **Invented locations.** The generic career-page scraper (`src/lib/ats-sync.ts:453–456`) doesn't read a
  job's location:
  - if the text around the link mentions any Israeli place, it stores "Tel Aviv, Israel" (389 jobs);
  - otherwise it stores the placeholder "Israel / Remote", with `is_israel = 0` (808 jobs).

  Both are invented values. The first can turn a Haifa job into Tel Aviv. The second puts the word "Israel"
  on jobs that may be anywhere.
- **"IL" matches Illinois.** `isIsraelLocation` (`src/lib/format.ts:92`) treats a bare "IL" as Israel, so
  33 US jobs ("Chicago, IL", "WI, IL", "Chicago, IL | Denver, CO") count as Israeli.
- **Missing cities.** "Kfar Yona" isn't in the city list (1 job).

**Proposed single definition** (one function in `queries.ts`, used by Overview, Jobs, Companies and the company
page):

> An **Israeli job opening** is a row in `job_postings` whose company is visible (`hidden_reason IS NULL`) and
> whose location was read from the source and identifies Israel (`is_israel = 1`).

**Proposed code fix.**
- `countableJobs()` / `israeliJobCount()` in `queries.ts`; every page calls it instead of counting itself.
- Web scraper: store the location text it actually finds, or "Unspecified". Never "Tel Aviv" or
  "Israel / Remote" by default.
- `isIsraelLocation`: match "IL" only as a country code when no US state context is present (not after a US
  city, not next to other two-letter state codes); add missing Israeli cities.

**Proposed data fix.**
- Recompute `is_israel` for all jobs with the fixed rule.
- Set the 1,197 web-scraped jobs with invented locations to "Unspecified" (not Israel) until the next sync
  reads them properly.

**Expected Israeli job count after the location fix** (local DB, visible companies, same definition on every
page; computed by applying the proposed rule to every stored location):

| | Jobs |
|---|---|
| Israeli job openings today (Jobs page definition) | 843 |
| − web jobs with the invented "Tel Aviv, Israel" | −357 |
| − US jobs matched by "IL" (Chicago, IL; WI, IL ...) | −13 |
| + real location newly recognized (Kfar Yona) | +1 |
| **Expected after the fix** | **474** (−44%) |

- The Overview's 887 drops to the same 474, because it will use the shared definition.
- Production should drop by a similar share: the live Jobs page shows 1,020, so expect roughly 560–580. The
  exact production figure comes from a read-only query in Phase 3, before anything is applied.
- Part of the drop comes back once the fixed scraper reads real locations from the career pages. Some of
  the 357 really are Tel Aviv jobs. Today that can't be told apart from the invented value, so they're not
  counted.

**Schema.** None.

**Risks.**
- The public Israeli-jobs number will go down.
- Some genuine Tel Aviv web jobs disappear from the "Israel only" view until the scraper reads their real
  location.

**Manual review.** Whether "Israel only" on the Jobs page should include "Unspecified" jobs of Israeli
companies (it currently doesn't).

---

## 5. Funding stage normalization

**Findings.**
- **`funding_rounds.round_type` is mostly clean.** Seed 187, Series A 181, B 120, C 65, D 37, Growth 29,
  E 25, Strategic 17, F 11, Undisclosed 10, Pre-Seed 7, plus extensions.
- **18 rounds have labels the planned filter can't use reliably:**
  - the combined Seed + Series A round is spelled four ways: "Seed and Series A" (Neo Security, Oligo
    Security), "Seed + Series A" (Novee, Edelbyte), "Seed / Series A" (Surf AI), "Seed & Series A" (Vega);
  - "Pre-Seed + Seed" (Apptor);
  - "Series C (Expanded)" (ZutaCore) and "Expanded round" (Upwind Security);
  - "Series B2" (UltraSight) and "Series A-1" (Spines);
  - "Two rounds" (Ora), "Equity + credit" (Antidote Health), "Early stage vc" (Modelyo);
  - "Extension" (Zafran Security);
  - "Venture" (Novella, UG Labs, R2-Wireless).
- **`companies.last_round_type` is stale for 101 companies.** It is stored in lowercase ("seed",
  "series A", "growth", "strategic") although their latest round is normalized (Fireblocks "series E" vs
  round "Series E"; StarkWare "growth" vs "Growth"). These company fields were written before `normRoundType`
  existed and were never recomputed.
- **270 visible companies have no funding round at all.** They become "No funding data" in the filter.

**Proposed code fix.**
- Extend `normRoundType` (`src/lib/ingest.ts:290`):
  - every combined form → "Seed + Series A" (likewise "Pre-Seed + Seed");
  - "Series C (Expanded)" → "Series C extension"; "Expanded round" names no stage, so it becomes
    "Undisclosed" (Upwind Security), like the labels below;
  - B2, A-1 → "Series B", "Series A", keeping the original label in `notes` (the stage is stated);
  - **no stage is ever guessed.** Labels without a clear stage become "Undisclosed", with the original kept
    in `notes`, and go on the review list. That covers "Two rounds" (Ora), "Equity + credit" (Antidote
    Health), "Venture" (Novella, UG Labs, R2-Wireless), "Early stage vc" (Modelyo) and a bare "Extension"
    (Zafran Security), which doesn't say of which stage.
- The filter groups by `roundCategory()` (`src/lib/format.ts`), which already maps these stages to Pre-Seed,
  Seed, Series A, B, C, D+, Growth & Other and Undisclosed.

**Proposed data fix.**
- Re-normalize all round types, keeping the original text in `notes`.
- Run `recomputeCompany` for every company. That fixes the 101 stale values and any other derived field
  that drifted.

**Schema.** None.

**Risks.**
- Combined rounds count under the later stage in `roundCategory` (Series A).
- Recomputing all companies may also change totals, which is correct but visible.

**Manual review.**
- The 7 rounds set to "Undisclosed":

  | Company | Original label |
  |---|---|
  | Ora | Two rounds |
  | Antidote Health | Equity + credit |
  | Novella | Venture |
  | UG Labs | Venture |
  | R2-Wireless | Venture |
  | Modelyo | Early stage vc |
  | Zafran Security | Extension |

  Each can get its real stage only from its source article, by hand.
- Whether "Two rounds" (Ora) should be split into two rounds.

---

## Plan for the later phases

### Phase 2: code fixes, tests, local data (this branch): done, see "Phase 2 results"
1. Back up the local DB to `data/backups/il-finder-<timestamp>.db` before any change.
2. Code fixes from sections 1–5, all behind preview/`--apply` scripts in the style of
   `scripts/merge-investors.ts`.
3. `src/lib/data-quality.ts` with the checks listed under Phase 4.
4. Tests (`npm test`): `classifyInvestor`, extended `investorKey` (including the kept-apart pairs),
   `isIsraelLocation` (Chicago IL, WI IL, Kfar Yona, Israel / Remote), `normRoundType` variants, sector rules,
   the shared jobs definition, and data-quality checks against fixture rows.
5. Apply to the local DB and report before/after metrics. Gemini is used only for the sector leftovers, after
   I tell you the exact call count.

### Phase 3: production (you run it): files ready, see "Phase 3: files for production"
- **Schema first, listed separately**, in `data/migrate-<date>.sql`:
  - `investor_aliases`
  - `companies.sector_source`
  - `companies.tagline_source`

  You apply it on Turso before merging, so the nightly job never runs new code against an old schema.
- Then data files `data/fix-<date>-<issue>.sql`, generated from the local results. They use explicit ids,
  include a preview `SELECT` first, are safe to re-run, and hide instead of delete. Each change keeps its
  source URL.

### Phase 4: monitoring
- `scripts/nightly.ts` ends with `runDataQualityChecks()`, which writes one `sync_logs` row
  (`sync_type = 'data_quality'`, results as JSON).
- **Hard checks, target 0:**
  - duplicate companies
  - confirmed duplicate investors
  - orphan funding rounds
  - rounds without a source
  - KPI mismatch between pages (same shared function, compared against a raw SQL count)

  A failure makes `npm run nightly` exit non-zero, which fails the GitHub Actions run.
- **Trend checks** (warn only, `::warning::` in Actions):
  - companies without a sector, without a description, or in "Other"
  - freshness: last successful sync within 24 h
- About & Methodology page: a small "Data quality" box with the last check time and pass / warn / fail,
  read from the latest `data_quality` log.

### New feature: "Funding stage" filter on Companies
- `CompaniesExplorer.tsx` with the existing `MultiSelect.tsx`.
- Options: Pre-Seed, Seed, Series A, Series B, Series C, Series D+, Growth & Other, Undisclosed,
  **No funding data**.
- Value per company: `roundCategory(company.lastRoundType)`, or "No funding data" when the company has no
  rounds.
- Combined with the existing filters (AND); nothing else on the page changes. It depends on the section 5
  data fix, otherwise the 101 stale values would land in the wrong option.

---

## Phase 2 results (local database, 13 Dec 2026)

Backup taken first: `data/backups/il-finder-2026-12-13-180714.db`. Nothing was sent to Turso and nothing was
pushed. Metrics come from `scripts/dq-report.ts` (`data/cache/dq-before.json`, `data/cache/dq-after.json`).

### Before / after

| Check | Before | After |
|---|---:|---:|
| Duplicate companies (same domain or name) | 3 | 0 (Elio merged; Anima ×2 approved as distinct; Q.ai / Q.security was a false alarm) |
| Confirmed duplicate investors | 23 | 0 (22 merged by key + 13 approved spelling variants; Vertex kept apart) |
| Investor records | 1,131 | 1,096 |
| Round-investor links | 2,222 | 2,216 (6 rounds listed the same firm under two names; lead flag kept) |
| Rounds without a company / without a source / orphan links | 0 / 0 / 0 | 0 / 0 / 0 |
| Israeli-jobs KPI mismatch between pages | 0 locally (prod: 44) | 0, one shared definition |
| Jobs whose `is_israel` disagrees with their location | 822 | 0 |
| Jobs with an invented location | 1,197 | 0 |
| **Israeli job openings** | **843** | **463** (474 after the location fix, −11 jobs of acquirers listed under Solvo and Covver) |
| Investors typed Angel whose name is a firm | 237 | 0 |
| Investor types | Angel 450 · VC 681 | VC 872 · Corporate VC 74 · Unclassified 163 |
| Rounds whose stage label is not normalized | 15 | 0 |
| Companies whose last round type is not normalized | 109 visible (111 all) | 0 |
| Visible companies in "Other" | 387 | 160 (70 by rules, 3 manual, 153 by Gemini; the rest on the review list) |
| Visible companies without a description | 379 | 69 (310 taglines from the official homepage, with `tagline_source`) |

Recomputing all 788 companies changed only `last_round_type`, the matching `valuation_source` wording
(17, e.g. "series E round" → "Series E round") and `updated_at`. No funding total, valuation or status changed.

### Code changes
- `src/lib/investor-key.ts`: legal forms (Corp, Co, SA, Pte, GmbH …) and spacing no longer split a firm;
  bracketed abbreviations are ignored; known corporates get their own key, so a company and its venture arm
  never merge automatically; `classifyInvestor()` (Angel only when the name says so, Corporate VC, VC from
  firm words / tracked funds / a hand list, otherwise Unclassified). Vertex added to the keep-apart list.
- `investor_aliases` table; `resolveInvestor` checks it; `merge-investors.ts` writes an alias for every
  merged-away name and keeps a known type (VC / Corporate VC) over a name-only one.
- `src/lib/round-type.ts` (moved out of `ingest.ts`, no DB access): `normalizeRoundType()`; the original
  wording is kept in `notes` as "Reported as: …". A stage is never guessed.
- `src/lib/format.ts`: Israeli places with word boundaries (Kfar Yona, Rosh HaAyin, Or Yehuda …); a bare "IL"
  counts only without a US state context. `ats-sync.ts`: the web scraper and the Comeet link fallback store
  "Unspecified" when the card names no place (no default city, no placeholder).
- `src/lib/job-count.ts`: one KPI definition (visible companies, `is_israel = 1`) used by Overview, Jobs and
  the data-quality check.
- `src/lib/sectors.ts` (shared taxonomy, 15 sectors incl. the 3 new ones), `src/lib/describe.ts` (homepage
  description; rejects a redirect to another site and a homepage that doesn't name the company).
  `news-extract.ts` and `enrich.ts` use the new sectors.
- `src/lib/data-quality.ts` + `scripts/dq-report.ts`: the checks above.
- Data scripts (preview by default, `--apply`, refuse to run against Turso): `dq-investors.ts`, `dq-jobs.ts`,
  `dq-rounds.ts`, `dq-sectors.ts`.
- Tests: 33 passing (`investor-key`, `format`, `round-type`, `sectors`, `job-count`, `url-clean`).

### Schema changes for Phase 3 (apply to Turso before merging)
1. `CREATE TABLE investor_aliases (alias_key TEXT PRIMARY KEY, alias_name TEXT NOT NULL, investor_id INTEGER NOT NULL REFERENCES investors(id) ON DELETE CASCADE, reason TEXT NOT NULL, created_at TEXT NOT NULL)`
2. `ALTER TABLE companies ADD COLUMN tagline_source TEXT`
3. `ALTER TABLE companies ADD COLUMN sector_source TEXT`

### Decisions of 13 Dec, applied
- **Sectors.** Rule sample approved; 71 rule sectors + 2 manual overrides (`SECTOR_OVERRIDES` in
  `src/db/overrides.ts`: ControlMonkey → Cloud & Infra, Cubic → Mobility & Automotive) and 315 homepage taglines
  written. Gemini (12 calls, stored homepage text only, taxonomy enum, confidence): 281 answers, 162 high, 81
  medium, 38 low; 156 usable (high and not "Other"). **Not written yet**: waiting for the sample to be approved
  (`npx tsx scripts/dq-sectors.ts --sample-gemini`, then `--apply-gemini`). Medium/low answers stay "Other" and
  are on `data/cache/sector-review.csv`.
- **Investors.** The 13 spelling variants are merged through `INVESTOR_SAME_FIRM` (`src/db/overrides.ts`, used
  by `merge-investors.ts`; merged names become aliases). Fund families and company / venture-arm pairs stay apart.
  Elron, SVB, Bankless and BlackRock stay merged.
- **Wrong websites (19).** Root cause: the portfolio crawler stored the domain a portfolio link redirected to
  (the acquirer) or a linked news article. Fixed in `portfolio.ts`: the site's own homepage must name the company.
  Data: website kept but `unverified`, logo dropped, Israel evidence read from that site cleared (fund evidence
  kept), job-board settings cleared and the 89 jobs found on the acquirers' career pages removed (11 counted as
  Israeli). The logo backfill and the job sync skip unverified websites (no other company was affected: every
  company with jobs has an unchecked or verified site). No replacement website was set.
- **Elio / Elio Labs** merged: eliolabs.com lists the founders named in the CTech funding article; elio.com is a
  parked domain. Elio keeps its 2 rounds and gets the UpWest listing and `WEBSITE_OVERRIDES` → eliolabs.com;
  Elio Labs is hidden as "duplicate of Elio".
- **Anima / Anima** kept separate (`DISTINCT_COMPANIES` in `src/db/overrides.ts`, skipped by the check).

### Decisions of 13 Dec (second round), applied
- **Gemini sectors** approved: 153 written (`sector_source = gemini:<url>`). LeanCon → Real Estate & Travel
  (manual override). Nipendo stays "Other".
- **Homepages that name the company but belong to someone else.** Every homepage was fetched again and its own
  brand (site name, title) and any acquisition wording compared with the company. Besides Nipendo (PayEm's page
  under nipendo.com), this found Nexar ("Nexar and Nauto are now Empiric Earth") and three taken-over domains:
  Oribi (online-casino site), Neura (gambling site), Joinhouse (unrelated blog). Their homepage text had been
  stored as taglines (and 5 casino "jobs" under Oribi). All five get the treatment of the 19: listed by hand in
  `WRONG_WEBSITES` (`src/db/overrides.ts`), website unverified, logo, tagline, jobs, boards and site evidence
  dropped, sector "Other". The portfolio crawler now requires the company name in the page text itself (title,
  site name, description), not only in the domain. Not changed, on the review list: Exodigo (exodigo.ai redirects
  to exodigo.com: likely the new site, to confirm), Ivy Energy and Dealpath ("Coming soon" pages). Companies whose
  own site says they were acquired but is still theirs (IKIDO → PTC, Firmus → Bluebeam, Monocle → OuterSignal)
  keep their website. Companies outside "Other" were not re-checked (their homepages were not fetched).

### Waiting for your approval (superseded by the decisions above)
- **Sectors.** Homepages of the 387 "Other" companies: 321 usable descriptions, 33 title only, 10 empty,
  2 unreachable, 2 without a website, 19 whose website belongs to another company. Rules settle **73** with high
  confidence (Cybersecurity 15 · HealthTech & Bio 14 · Real Estate & Travel 8 · FinTech 7 · Food & AgTech 5 ·
  SaaS & Productivity 5 · Mobility & Automotive 4 · Quantum & DeepTech 3 · Defense & Autonomy 3 ·
  Cloud & Infra 3 · Climate & Energy 2 · AdTech & MarTech 2 · Web3 & Crypto 2). The sample of 30
  (`npx tsx scripts/dq-sectors.ts`, seed 20261213) has no clear error and 2 borderline: Cubic (freight
  forwarder → Mobility & Automotive) and ControlMonkey (calls itself a cyber resilience platform →
  Cybersecurity). Low-confidence: 281 → **12 Gemini calls** at 25 per call. 33 without usable text stay
  "Other" for review. List: `data/cache/sector-review.csv`.

### Review lists
1. **Websites that belong to another company (19)**: their homepage doesn't name the company, mostly
   the acquirer. Logos and enrichment use these sites too. Savvy → sailpoint.com, Avalor → zscaler.com,
   Noname → akamai.com, Trail → cyera.com, BreezoMeter → mapsplatform.google.com, Granulate → intel.com,
   Laminar Security → rubrik.com, Covver → snappy.com, Approve → tipalti.com, Link → coro.net,
   Amimon → rocotosolutions.com, Flow Security → crowdstrike.com, Solvo → cyesec.com, Unleash → zendesk.com,
   Gloat → synq.ai, Amatis Controls → greensoil-investments.com, Alien → 20thcenturystudios.com,
   Carbyne → calcalistech.com, Divvy → bill.com.
2. **Possible duplicate companies (2)**: Anima (anima.com, news event, 1 round) and Anima (animaapp.com,
   portfolio, 2 fund listings); Elio (elio.com, 2 rounds) and Elio Labs (eliolabs.com, 1 fund listing).
   Not merged: a company is only hidden after you confirm.
3. **Elron, SVB, Bankless, BlackRock**: these were merged in the 12–13 Dec cleanup, locally and on Turso. The
   pre-merge backup shows SVB rounds 610, 923 and SVB Capital 613, 680, 681; Bankless round 945 and
   Bankless Ventures 357; BlackRock Capital Investment Advisors only on round 632, which BlackRock is also on;
   no separate "Elron" record. Splitting them again means reading each round's source article to see which
   name it uses. Options: keep them merged (recommended unless you know they differ) or split from the backup.
4. **Vertex Ventures / Vertex Ventures Holdings Pte. Ltd.** kept apart: Vertex Israel, SEA and US are separate
   funds and "Vertex Ventures" (10 rounds) doesn't say which.
5. **Unclassified investors (163)**: mostly people (Assaf Rappaport, Shlomo Kramer, Elad Gil …) and firms
   whose name has no firm word (Franklin Templeton, Baillie Gifford, Mivtach Shamir …). They stay
   Unclassified. List: `data/cache/investor-type-changes.csv` (to = Unclassified).
6. **Undisclosed rounds (8)**: the 7 you approved plus Upwind Security "Expanded round".
7. **Ambiguous investor pairs on 2+ rounds (51)**, not merged. Likely the same firm spelled differently (approve
   to merge): U.S. Venture Partners | US Venture Partners; D1 Capital Partners | D1 Capital; Hack VC | HackVC;
   Venrock Associates L.P | Venrock; T. Rowe Price | T. Rowe Price Associates, Inc.; Qumra Capital | Qumra
   Capita; BrightPixel Capital | Bright Pixel Capital S.C.R. S.A.; MoreVC | More VC; S Capital | S Capital VC;
   Georgian | Georgian Partners Growth LP; ClearSky | ClearSky Security; GlenRock | GlenRock Israel;
   NewSpring | NewSpring Growth. Fund family or company and venture arm (keep apart unless you say
   otherwise): Sequoia Capital | Sequoia Capital Operations; Accel | Accelmed (different firms);
   Pitango | Pitango First / Pitango Growth / "Pitango First & Pitango Growth"; Vertex (above); E-merge |
   Emerge; Dell | Dell Technologies Capital; SoftBank | SoftBank Vision Fund / Vision Fund 2; CrowdStrike |
   CrowdStrike Falcon Fund; Goldman Sachs | Goldman Sachs Growth; General Catalyst | General Catalyst's
   Customer Value Fund; ION | ION Crossover Partners | ION Group; Phoenix | Phoenix Insurance | Phoenix
   Capital Partners; Union | Union Tech Ventures | Union Group; Google | Google AI Startups Fund; Apax | Apax
   Digital Funds; J.P. Morgan | J.P. Morgan Growth Equity Partners; Microsoft | Microsoft M12 | "Microsoft's
   M12 venture fund"; UpWest | Upwest Labs L.P.; Bain Capital | Bain Capital Ventures; Morgan Stanley | Morgan
   Stanley Expansion Capital; Advent | Advent International | Advent Venture Partners; Harel Insurance |
   Harel Insurance Investments & Financial Services; JLL | JLL Spark; Unity | UnityPoint Health Ventures;
   Moneta | Moneta Seeds; Sixth Street | Sixth Street Growth; Valor | Valor Equity Partners.


## Phase 3: files for production (not run; you run them)

Generated by `npx tsx scripts/gen-phase3-sql.ts` from the local database. Rows are matched by name, domain or
label (never by local id). Tested end to end through `turso db shell` against a local libSQL server
(`turso dev`) holding a copy of the pre-Phase-2 backup: the result matches the local database row for row
(investors, round links, fund listings, aliases, companies, rounds, jobs; only the hidden Elio Labs record and
Elio's not-yet-fetched logo differ), and a second run of every fix file changes nothing. Every fix file has three sections: 1. preview (read-only), 2. apply (one transaction), 3. check.

**Schema change, listed separately (apply before merging):** `data/migrations/2026-12-13-dq/migrate-2026-12-13-dq.sql`
1. `CREATE TABLE investor_aliases (...)`
2. `ALTER TABLE companies ADD COLUMN tagline_source TEXT`
3. `ALTER TABLE companies ADD COLUMN sector_source TEXT`

**Data fixes:**

| File | What it does |
|---|---|
| `data/migrations/2026-12-13-dq/preview-2026-12-13-dq.sql` | all preview queries, read-only |
| `data/migrations/2026-12-13-dq/fix-2026-12-13-dq-1-investors.sql` | 35 merges (22 by key, 13 approved spellings), 52 aliases, type changes; the 15 approved company → arm names only get their alias row (already merged) |
| `data/migrations/2026-12-13-dq/fix-2026-12-13-dq-2-rounds.sql` | 15 stage labels ("Reported as: …" in notes), combined-round spellings in any case, last round type and valuation source recomputed as `recomputeCompany()` does |
| `data/migrations/2026-12-13-dq/fix-2026-12-13-dq-3-jobs.sql` | invented web / Comeet locations → "Unspecified"; `is_israel` from the fixed rule for every known location string |
| `data/migrations/2026-12-13-dq/fix-2026-12-13-dq-4-websites.sql` | the 19 websites of other companies (unverified, no logo, no jobs or boards from them, site evidence cleared); Elio / Elio Labs |
| `data/migrations/2026-12-13-dq/fix-2026-12-13-dq-4-websites.sql` (cont.) | plus 5 sites checked by hand (`WRONG_WEBSITES`): Nipendo (PayEm), Nexar (Empiric Earth), Oribi, Neura, Joinhouse (domains taken over); their homepage taglines are cleared |
| `data/migrations/2026-12-13-dq/fix-2026-12-13-dq-5-sectors.sql` | 70 rule sectors + 3 manual overrides (ControlMonkey, Cubic, LeanCon), 310 homepage taglines, by domain, only where still "Other" / empty |
| `data/migrations/2026-12-13-dq/fix-2026-12-13-dq-6-sectors-gemini.sql` | 153 approved Gemini sectors, by domain, only where still "Other" |

**Run order (checklist).** Expected numbers come from the end-to-end test on the local snapshot; Turso has
more rows (e.g. 1,064 Israeli jobs instead of 843), so expect similar sizes, not the same values. Every fix file
stops at the first error with `Error: ...` and exit code 1, and nothing from its apply section is committed
(tested): fix the cause and run the same file again. Each file can be run twice safely.

0. **Back up Turso** (plain SQL dump; tested with `turso db shell <url> .dump` on a local libSQL server: the
   restored copy matched the source row for row, 12 tables, integrity ok):
   ```
   mkdir -p data/backups
   B=data/backups/turso-israel-startup-atlas-$(date +%Y-%m-%d-%H%M%S).sql
   turso db shell israel-startup-atlas .dump > "$B"
   tail -1 "$B"                     # expect: COMMIT;
   ls -lh "$B"                      # expect ~2.5 MB or more
   rm -f data/backups/turso-restore-test.db
   sqlite3 data/backups/turso-restore-test.db < "$B"     # expect: no output
   sqlite3 data/backups/turso-restore-test.db "SELECT COUNT(*) FROM companies;"
   turso db shell israel-startup-atlas "SELECT COUNT(*) FROM companies;"   # expect the same number
   ```
   If the file is empty, does not end in `COMMIT;`, or the counts differ: stop (`turso auth login` if the shell
   asked for it) and repeat. Never use `--from-file`. `data/backups/` is gitignored.
1. **Previews (read-only):** `turso db shell israel-startup-atlas < data/migrations/2026-12-13-dq/preview-2026-12-13-dq.sql`
   Expect: ~35 merge rows with alias_exists = 1 and final_exists = 1 (the 15 company → arm names already merged
   do not appear); types about Angel / Syndicate 450 · VC 680; the invented web locations (~1,200 rows); the US
   "IL" jobs; 24 companies with their current website and logo; Elio and Elio Labs; sector counts with "Other"
   largest. Errors here change nothing.
2. **Schema:** `turso db shell israel-startup-atlas < data/migrations/2026-12-13-dq/migrate-2026-12-13-dq.sql`
   Expect: empty results first, then `tagline_source`, `sector_source` and `investor_aliases`. "duplicate column
   name: tagline_source" means it already ran: check with the last two queries of the file and go on.
3. **Merge the branch** (PR to `main`), wait until the Vercel deployment is Ready, and finish steps 4–9 before
   the nightly run at 01:17 UTC. If the build fails, Vercel keeps the old deployment; the new table and columns
   are unused by the old code, so nothing breaks. Do not run step 4 until the new code is live.
4. `turso db shell israel-startup-atlas < data/migrations/2026-12-13-dq/fix-2026-12-13-dq-1-investors.sql`
   Expect at the end: types Corporate VC ~74 · Unclassified ~163 · VC ~860, investors ~35 fewer than before,
   aliases 52, and a short list (possibly empty) of investors still typed "Angel / Syndicate", created after the
   local snapshot: note them for review.
5. `turso db shell israel-startup-atlas < data/migrations/2026-12-13-dq/fix-2026-12-13-dq-2-rounds.sql`
   Expect: `STALE LAST ROUND TYPE 0`, and no "Seed and Series A", "Venture", "Two rounds" ... in the label list.
6. `turso db shell israel-startup-atlas < data/migrations/2026-12-13-dq/fix-2026-12-13-dq-3-jobs.sql`
   Expect: the Israeli-jobs KPI drops by roughly 40–45% (local 843 → 474).
7. `turso db shell israel-startup-atlas < data/migrations/2026-12-13-dq/fix-2026-12-13-dq-4-websites.sql`
   Expect: 24 rows with website status `unverified`, logo dropped, 0 jobs; Elio `manual` with eliolabs.com,
   Elio Labs hidden as "duplicate of Elio".
8. `turso db shell israel-startup-atlas < data/migrations/2026-12-13-dq/fix-2026-12-13-dq-5-sectors.sql`
   Expect: "Other" ~73 lower, companies without a tagline ~310 lower.
9. `turso db shell israel-startup-atlas < data/migrations/2026-12-13-dq/fix-2026-12-13-dq-6-sectors-gemini.sql`
   Expect: "Other" ~153 lower (local 313 → 160).
10. **Check the site:** the Israeli-jobs number on Overview equals the Jobs page; /companies/avalor shows
    "Website not verified" and initials instead of the Zscaler logo; Elio links to eliolabs.com.
11. **Next nightly run** (GitHub Actions): it should pass; Elio's logo appears, job locations are re-read with the
    fixed rules.

**If something is wrong after the fixes:** restore the step 0 dump into a new database and point the site at it:
`turso db create israel-startup-atlas-restore`, then `turso db shell israel-startup-atlas-restore < "$B"`,
compare counts as in step 0, then set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in Vercel and in the GitHub
repo secrets to the restored database, and revert the merge commit.

Rows that reached Turso after the local snapshot are covered by the label- and rule-based statements (rounds,
jobs) or listed by the check queries (investors still typed "Angel / Syndicate"). After the merge the nightly
job sync rewrites job locations with the fixed rules.

**Backups.** `data/backups/il-finder-2026-12-13-180714.db` was copied with `cp` while the database runs in WAL
mode, so it lacks the 2026 IPO seed that was still in the WAL file (Smart Shooter, Cando Drones, their 3 IPO
exits, XTEND's IPO fields). `data/backups/il-finder-2026-12-13-184426.db` was made with `sqlite3 .backup` and
is complete. Backups from now on use `sqlite3 data/il-finder.db ".backup data/backups/<name>.db"`.

## Appendix A — investors typed "Angel / Syndicate" without a firm word (195)

People and firms are mixed; each needs a decision or a curated-list entry.
Abe Peled; Adi Sharabani; Advent International; Akin Babayigit; Alex Pham; Alfred Akirov; Alon Cohen; Alpha
Drive; Alta Park; Ami Serkis; Amichai Shulman; Amiram Sachar; Amnon Shashua; Andreessen Horowitz; Andrew Ng; Anne
Neuberger; Aravind Srinivas; Arc Impact; Ariel Maislos; Aryeh Mergi; Assaf Rappaport; Atlantic Bridge; Automotive
Equipment; Avishai Abrahami; Avishai Avrahami; Axon Enterprise; Baillie Gifford; Banca Generali; Barr Moses; Ben
Lang; Ben Shanken; Benny Schnaider; Bernard Arnault; Bill Ackman; Brian Balfour; Camber Creek; Casey Winters;
Chano Fernandez; Check Point; Christian Kern; Connecticut Innovations; Cox Enterprises; Dan Amiga; Dan Senor;
Darius Contractor; David Chinn; David Petraeus; David Sacks; Deep Acre; Deep Insight; Delek Motors; Dharmesh
Shah; Dmitri Alperovitch; Elad Gil; Eldad Livni; Ephraim Yarmak; Eric Schmidt; Eyal Gruner; Eyal Kishon; Eyal
Manor; Eyal Segal; Eyal Waldman; Fifth Wall; Franklin Templeton; Galaxy Digital; Gandel Invest; Gavin Patterson;
General Advance; General Atlantic; General Catalyst; George Kurtz; Gerhard Eschelbeck; Getty Images; Gideon
Hayden; Gil Agmon; Gil Golan; Gil Hirsch; Gili Raanan; Gokul Rajaram; Goldman Sachs; Guillermo Rauch; Guy Zipori;
Hamilton Lane; Harel Insurance; Harel Tech; Harris Barton; Harrison Chase; Highland Europe; Howard Schultz;
Illuminate Financial; Inception Health; Innovation Endeavors; Iron Nation; Israel Post; Janus Henderson; Jeff
Hammerbacher; Jeff Horing; Jeff Schwartz; Jeff Swartz; Joey Low; Jonathan Kolber; Josh Buckley; Karim Atiyeh;
Kelvin Beachum; Kevin Chou; Kevin Weil; Kfir Tishbi; Larry Fitzgerald; Leap Forward; Lehman Schlissel; Lenny
Rachitsky; Leonid Belkind; Lior Gavish; Marc Benioff; Marianna Tessel; Mark Nelson; Maty Siman; Maverick Silicon;
Meg Whitman; Michael Dell; Michael Dolinsky; Michael Eisenberg; Mickey Boodaei; Mike Fallquist; Mike Fey; Mike
Moritz; Mitsubishi Chemical; Mitsubishi Electric; Mivtach Shamir; Morgan Stanley; Nadav Avrami; New Form; Newman
Architects; Nikesh Arora; Nir Goldstein; Ocean Azul; Ofer Smadari; Ofir Ehrlich; Omer Adam; Omer Shai; Omri
Casspi; One Peak; Operator Collective; Or Hiltch; Oren Zeev; Pavel Gurvich; Penny Jar; Perpetual Investors; Phil
Bernstein; Phoenix Insurance; Pitango First; Publicis Groupe; Quantum Eretz; Qumra Capita; Raffi Kesten; Raghu
Raghuram; Rahul Vohra; Rakesh Loonkar; Regal Four; Reid Hoffman; Rockwell Automation; Ronni Zehavi; Rotem Weiss;
Saam Motamedi; Schneider Electric; Schreiber Foods; Shlomo Kramer; Shmil Levy; Sixth Street; Slavik Markovich;
Square Peg; Step World; Stephen Curry; The Dock; The Garage; Todd Goldberg; Tom Fisher; Tom Glocer; Udi Mokady;
Varun Anand; Viola Credit; Walden Israel; Whale Rock; Yakir Daniel; Yasmin Lukatz; Yassi Matias; Yevgeny Dibrov;
Yinon Costica; Yinon Kostika; Yoni Broyde; Yoram Teitz; Yossi Matias; Yotam Segev; Zach Frankel; Zohar Zisapel.

## Appendix B — ambiguous investor pairs, not merged (49)

Dell / Dell Technologies Capital; Advent / Advent International; Alpha Partners / Alpha Drive; Apax / Apax Digital Funds; Axon Ventures / Axon
Enterprise; Citi Ventures / Citi Impact Fund; ClearSky / ClearSky Security; CrowdStrike / CrowdStrike Falcon Fund;
Disruptive VC / Disruptive AI; Georgian / Georgian Partners Growth LP; GlenRock / GlenRock Israel; Goldman Sachs /
Goldman Sachs Growth; GreatPoint Ventures / GreatPoint Ventures (GPV); GreenSoil Investments / GreenSoil PropTech
Ventures; Hanaco Ventures / Hanaco Growth; J.P. Morgan / J.P. Morgan Growth Equity Partners; Koch Disruptive
Technologies / Koch Disruptive Technologies (KDT); Lumir Ventures / Lumir Growth Partners; Maniv / Maniv
Mobility; Maverick Capital / Maverick Silicon; Microsoft / Microsoft M12; Moneta / Moneta Seeds; Morgan Stanley /
Morgan Stanley Expansion Capital; NewSpring / NewSpring Growth; Operator Partners / Operator Collective; Phoenix
Capital Partners / Phoenix Insurance; Pitango / Pitango First; Pitango / Pitango Growth; Poalim Equity /
Poalim-tech; Qumra Capital / Qumra Capita; Red Bear Ventures / Red Bear Angels; Samsung Ventures / Samsung
Electronics Co. Ltd.; Samsung Ventures / Samsung Next; Sequoia Capital / Sequoia Capital Operations; Sixth Street
/ Sixth Street Growth; SoftBank / Softbank Vision Fund; Softbank Vision Fund / SoftBank Vision Fund 2; T. Rowe
Price / T. Rowe Price Associates, Inc.; Ten Eleven Ventures / Ten Eleven Ventures (1011vc); Union Group / Union
Tech Ventures; UpWest / Upwest Labs L.P.; Valley Capital Partners / Valley Bank; Venrock / Venrock Associates
L.P; Vertex Ventures / Vertex Growth; Vertex Ventures / Vertex Ventures Holdings Pte. Ltd.; Vertex Ventures /
Vertex Ventures Israel; Viola Ventures / Viola Credit; Viola Ventures / Viola Growth; World Trade Ventures /
World Trade Center Ventures.

Several are clear-cut once you look (bracketed abbreviations, "L.P."/"Inc." variants: GPV, KDT, 1011vc,
T. Rowe Price, Venrock, UpWest). Those move to the safe list once the extended key strips brackets and legal
suffixes. Fund families and corporate/arm pairs need your call.
