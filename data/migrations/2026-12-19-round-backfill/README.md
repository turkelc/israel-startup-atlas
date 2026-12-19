# 2026 rounds: stages and investors from the articles (19 Dec 2026)

**Status: not applied yet.** Branch `rounds-news-quality`. **No schema change.**

The ids are **production ids**, read on 19 Dec 2026 from the live site's public API (`/api/overview` for the 2026
rounds, `/api/companies/<slug>` for each round's sources, `/api/investors` for existing investors). The articles
were fetched that day. No Gemini call, no Turso connection.

## What was checked
All 2026 rounds on the live site in two groups:
- **20 rounds with round type "Undisclosed":** for the stage.
- **47 rounds with no investors:** for the investors.

The sources read for each round:
- its source and its other sources (Google News links resolved to the publisher's page);
- a Google News headline search, as the nightly does;
- one more headline search for stage words ("Series", "Seed", "Pre-Seed", "growth round") around the round's date.

## The rules (nothing guessed)
**Stage:** `round-type-text.ts`, the same rule the nightly uses. The PR tightens it as described below. A stage counts
only when it is written in the sentence that states this round's amount (±10%). The tightened rule also requires:
- **Valuation:** when the round's valuation is known, a sentence that states a different valuation (more than 10%
  away) is about another round. This drops Dealroom's "Cyera lands $1B Series G at $12B valuation", the earlier
  round; this one is valued at $20B.
- **" | ":** ends a sentence. Newsletters join two stories with it: "Antidote Health Secures $200M | Fault Line
  Announces £2.3M Pre-Seed Round".
- **A stage right after a smaller amount belongs to that amount, and the article then settles nothing for the
  round:**
  - Capitolis: "$220 million in new financing, including a $120 million Series E";
  - Act Security: "$60M across a $20M seed and $40M Series A";
  - NewCore: "a $16 million pre-Seed round … and an expanded Seed round".
- **Disagreement:** two sources that name different stages settle nothing. Roundup pages (CTech's 2026 list) are not
  read.

**Investors:**
- **Verbatim names:** each name is written in the round's own article, in the sentence with the round's amount or the
  sentence right after it about "the round".
- **Leads:** a lead only when the article writes "led by" / "co-led by" with that name.
- **Hand check:** a script checks every name and every lead against the article text before writing SQL.
- **Left out:** names of an earlier round in the same article (Lema's seed investors), unnamed "angel investors",
  and the four kibbutzim in BloomX's list (a bare place name is ambiguous as an investor).
- **Existing investors:** an investor already in production (matched with `investorKey`, as ingest does) is reused.
  The other 50 are created with the type their name gives (`classifyInvestor`; "Unclassified" when the name does not
  say).

## Changes: 6 stages
| Round | Company | Amount | Now | New | Words | Source |
|---|---|---|---|---|---|---|
| 1005 | Cyera | $1B | Undisclosed | **Series H** | "we have raised $1 billion in Series H funding at a $20 billion valuation" (Cyera announcement, 16 Dec 2026) | https://www.cyera.com/blog/building-agentic-enterprise-security-brain |
| 997 | Irregular | $200M | Undisclosed | **Series B** | "Irregular announced today that it has closed a $200 million Series B funding round at a valuation of $1.5 billion" | https://www.ynetnews.com/business/article/bjbqvpcx7e |
| 449 | Antidote Health | $200M | Undisclosed | **Series B** | "AI-Native Health Insurer Antidote Health Raises $200M Series B at $1.2B Valuation" | https://en.wowtale.net/2026/12/06/236299/ |
| 447 | Ora | $75M | Undisclosed | **Seed + Series A** | "Ora Raises $75M Across Seed and Series A to Build an Agent-Ready Web" | https://www.unite.ai/ora-raises-75m-across-seed-and-series-a-to-build-an-agent-ready-web/ |
| 425 | Upwind Security | $400M | Undisclosed | **Series C** | "Upwind Closes $400 Million Series C at $3.8 Billion Valuation as Revenue Quadruples in 2026" | https://www.globenewswire.com/news-release/2026/10/28/3390753/0/en/upwind-closes-400-million-series-c-at-3-8-billion-valuation-as-revenue-quadruples-in-2026.html |
| 353 | Horizon Trade | $2M | Undisclosed | **Pre-Seed** | "Horizon Trade Raises $2M Pre-seed" | https://thesaasnews.com/news/horizon-trade-raises-2m-pre-seed |

For each of these:
- the round's notes get `Round type "<words>" as written in <url>`;
- the company's `last_round_type` is recomputed from its newest round;
- `valuation_source` changes from "Funding round" to "<stage> round" when this round carries the company's valuation
  (Cyera, Irregular, Antidote Health, Upwind Security).

Two of these sources speak of more than equity:
- **Antidote Health:** FinSMEs writes "Series B Funding and Debt Financing", and the round's notes already say
  "Reported as: Equity + credit".
- **Upwind Security:** CTech writes "expands funding round to $400 million"; GlobeNewswire, Axios and Securities.io
  write "$400M Series C".

**14 rounds stay "Undisclosed":** no source names a stage in the sentence with the amount, or the sources disagree.
- Covenant, Capitolis, IAIG, Act Security, NewCore, Pi, A Security, R2-Wireless, Zafran Security (no amount), Recapp
- ShopperAI, Modelyo, High Lander
- Novella (see manual review)

## Changes: investors on 33 rounds
141 round-investor links: 76 existing investors and 50 new ones.
| Round | Company | Investors (lead in bold) | Source |
|---|---|---|---|
| 975 | QuamCore | **Aleph**, Sentinel Global, Viola Ventures, Earth & Beyond Ventures, Rhodium, F Capital, Qbeat, IDA Venture Partners, Surround Ventures, Q Fund, Deep33, Deep Insight, Aliya Capital Partners | https://www.jpost.com/business-and-innovation/tech-and-start-ups/article-918159 |
| 440 | Q.security | **Castle Island Ventures**, New York Life Ventures, Coinbase Ventures, Fin Capital, SBI US Gateway Fund, Ground Up Ventures | https://www.ynetnews.com/business/article/rk2vncbkqx |
| 434 | Plurai | **Team8**, U&I, Velocity, Mercer, Udi Mokady | https://www.ynetnews.com/business/article/bkhfcabame |
| 422 | Modelyo | **OlivTree**, Seth Merrin, David Phelps | https://www.calcalistech.com/ctechnews/article/rju100ow2ml |
| 420 | BloomX | **Elah Fund**, Rothschild Fund, Sadot Innovation, Tene Fund, OurCrowd, BioBee, Gidulei Sade Dganim, Mishkey Hevel Aza Group, Israel Innovation Authority | https://www.calcalistech.com/ctechnews/article/ryfhzkrofx |
| 411 | Rig Security | **Ten Eleven Ventures**, **Brightmind Partners**, CrowdStrike Falcon Fund, Ami Luttwak | https://www.calcalistech.com/ctechnews/article/byxasxfcgl |
| 402 | Keewano | **Hetz Ventures**, a16z speedrun, Remagine Ventures, DIG Ventures | https://www.calcalistech.com/ctechnews/article/rje2hh8kfx |
| 401 | Buildots | **O.G. Venture Partners**, Lightspeed Venture Partners, Intel Capital, Mohari Ventures, Human Capital, Qumra Capital, Avigdor Willenz, Viola Growth, Poalim Equity | https://www.prnewswire.com/news-releases/buildots-raises-130m-to-bring-ai-to-the-16t-construction-industry--and-power-the-global-data-center-buildout-302877516.html |
| 394 | Catch | **Entrée Capital**, **Pitango**, Seedcamp, Factorial Capital | https://www.calcalistech.com/ctechnews/article/bjtzojrofg |
| 388 | Particula | **Elah Fund**, Grove Ventures, Flashpoint | https://www.calcalistech.com/ctechnews/article/bkj3znn00ze |
| 389 | DataAgent | **MizMaa Ventures**, **Alicorn Venture Partners** | https://www.calcalistech.com/ctechnews/article/h1vdhnvoge |
| 379 | Faye | **Madrona**, BRM, Portage, F2 Venture Capital, Viola Ventures, Lumir Ventures | https://www.calcalistech.com/ctechnews/article/bjh1l9l8gx |
| 377 | QuantHealth | **Qumra Capital**, Pitango HealthTech, Sanofi Ventures, Artofin Venture Capital Fund L.P., Bertelsmann Healthcare Investments, GC Ventures, NewHealth Ventures, Shoni Top Ventures, Esplanade Ventures | https://www.calcalistech.com/ctechnews/article/skzri8y8zl |
| 354 | Beacon Security | **Notable Capital**, Holly Ventures, AlphaDrive Ventures, SVCI, Jefferies Family Office | https://www.ynetnews.com/tech-and-digital/article/h1005nal4ze |
| 346 | Tangos AI | **Red Dot Capital Partners**, Leaders Fund, Clarim, Venture Israel, SignalFire, Clutch Capital, Selah Ventures, Bright Data | https://www.ynetnews.com/business/article/r1ip5t5xml |
| 343 | Baz | **Battery Ventures**, **boldstart ventures**, AFG Partners, Disruptive VC | https://www.calcalistech.com/ctechnews/article/cl8og4qtn |
| 338 | Kimba | **Selva Ventures** | https://athletechnews.com/kimba-raises-6-5-million-ai-powered-scent-therapy-sleep/ |
| 326 | Willow | **Hetz Ventures** | https://www.calcalistech.com/ctechnews/article/bj9iwj1zge |
| 315 | Arito | **Amplify Partners**, Thomas Seifert | https://www.calcalistech.com/ctechnews/article/ryxfj4okfe |
| 313 | Viewz | **Ibex Investors**, **Flint Capital** | https://www.calcalistech.com/ctechnews/article/skmvw2fjgg |
| 306 | Frame | **Index Ventures**, **Team8**, **Picture Capital**, Assaf Rappaport, Elad Gil | https://www.calcalistech.com/ctechnews/article/s1idmmtabx |
| 292 | Scala Biodesign | **Grove Ventures**, TLV Partners, Deep Insight | https://www.calcalistech.com/ctechnews/article/hy9jo7fs11l |
| 284 | Onit | **Hetz Ventures**, **Brightmind Partners** | https://www.calcalistech.com/ctechnews/article/rkotvmeo11l |
| 279 | Raven | **Norwest**, **Elron Ventures**, RedSeed, UpWest, SentinelOne, Jibe Ventures, Dnipro VC, CyberFuture | https://www.ynetnews.com/business/article/skmtnlf5zl |
| 276 | Carefam | **Pitango HealthTech** | https://www.calcalistech.com/ctechnews/article/h1hd004eq11g |
| 271 | Cylake | **Greylock** | https://www.calcalistech.com/ctechnews/article/r1ev1gvkbg |
| 709 | Dimer Health | **Team8**, **Table Management**, Silver Circle, TechAviv | https://www.healthcareittoday.com/2026/04/13/dimer-health-raises-13-5-million-thesis-care-announces-45-million-series-a/ |
| 258 | Starget | **Ilex Medical**, Louisiana Growth Fund, Cancer Focus Fund | https://www.calcalistech.com/ctechnews/article/s1bzrqmd11l |
| 257 | Take2 | **Human Capital**, Bertelsmann Healthcare Investments, Reach Capital, SemperVirens VC, Honeystone Ventures | https://www.calcalistech.com/ctechnews/article/h1mikwipbg |
| 252 | Dono | **Link Ventures**, lool VC, Alumni Ventures | https://www.calcalistech.com/ctechnews/article/rktf00duvzg |
| 248 | Lema | **Team8 Fund** | https://www.calcalistech.com/ctechnews/article/syk3dddpzx |
| 230 | CareBestie | **TLV Partners**, Dan Adika, Andrew Parker | https://www.calcalistech.com/ctechnews/article/bk77ickuzx |
| 226 | Legato | **S Capital VC**, Cerca Partners | https://www.calcalistech.com/ctechnews/article/symx3m6s11x |

New investors (50): AFG Partners, Ami Luttwak, Amplify Partners, Andrew Parker, Avigdor Willenz, Bertelsmann Healthcare Investments, BioBee, Bright Data, Cancer Focus Fund, Castle Island Ventures, Clutch Capital, DIG Ventures, Dan Adika, David Phelps, Dnipro VC, Elah Fund, Esplanade Ventures, F Capital, Factorial Capital, GC Ventures, Gidulei Sade Dganim, Human Capital, IDA Venture Partners, Ilex Medical, Israel Innovation Authority, Jefferies Family Office, Louisiana Growth Fund, Madrona, Mishkey Hevel Aza Group, Mohari Ventures, New York Life Ventures, NewHealth Ventures, OlivTree, Pitango HealthTech, Q Fund, Rothschild Fund, S Capital VC, SBI US Gateway Fund, SVCI, Sadot Innovation, Seedcamp, Selva Ventures, Seth Merrin, Shoni Top Ventures, Table Management, Tene Fund, Thomas Seifert, U&I, Velocity, Venture Israel.

**14 rounds without investors stay as they are:**
- **No article text could be read, or the article names no investor:** Plnty, Phantom GI, IAIG, Arrakis Security, Pi,
  Quantum Art, Band, Native, Materialspace.
- **Manual review:** Act Security, Spines, Novella, Hemispheric, Scala Bio (see below).

## Manual review (not changed)
- **Act Security (round 367):** "$60M across a $20M seed and $40M Series A" are two rounds stored as one. Should it be
  split into a $20M Seed (led by Team8 and Bessemer Venture Partners) and a $40M Series A (led by Notable Capital)?
  Source: siliconangle.com, 28 Jul 2026.
- **Spines (round 429):** the $64M is a $29M Series A-1 (led by Zeev Ventures) plus a $35M debt facility from Twelve
  (CTech, JPost). Should the round be $29M?
- **Novella (round 308):** "$21 million to date, including a recently closed $16 million Series A" (CTech). The $21M
  is the total; the round is a $16M Series A led by Brewer Lane Ventures.
- **Capitolis (round 414):** "$220 million in new financing, including a $120 million Series E equity round" (CTech).
- **Hemispheric (round 351):** "Investors include …" does not say these investors were in this round.
- **Scala Bio (round 733, company `scala-bio`):** the same $16M Series A as Scala Biodesign (round 292,
  `scala-biodesign`). It looks like a duplicate company.

## Run
```sh
turso db shell israel-startup-atlas < data/migrations/2026-12-19-round-backfill/preview.sql
turso db shell israel-startup-atlas < data/migrations/2026-12-19-round-backfill/apply.sql
turso db shell israel-startup-atlas < data/migrations/2026-12-19-round-backfill/verify.sql
```

**`preview.sql`** (read-only) returns five results:
1. the 6 rounds with their current type (expect "Undisclosed" on all) and the new type;
2. the 33 rounds with their current investor count (expect 0) and how many are added;
3. new investor slugs that already exist (expect no rows);
4. how many of the 76 existing investors are found (expect 76).
5. the nightly's one-time stage lookup (`meta` `rtype:<id>`) for the 6 rounds.

**`apply.sql`:**
- updates 6 rounds, then the 6 companies' derived fields;
- inserts 50 investors (`WHERE NOT EXISTS` the slug) and 141 `round_investors` rows (`INSERT OR IGNORE`);
- a round gets investors only while it has none other than this file's, so a round the nightly filled in the
  meantime is left alone;
- nothing is deleted, and it is safe to run twice.

**`verify.sql`** (read-only) checks the 6 stages and notes, the investors and leads per round, and the totals (141
links, 50 new investors).

**Tested** on a copy of the local snapshot loaded with the production ids and investors:
- preview and verify gave the expected counts;
- a second run of `apply.sql` changed nothing.

## Why these rounds stayed "Undisclosed"
The nightly's stage lookup (`source-resolve.ts`, "type" items) runs **once per round**. It reads the round's own
articles and the Google News search "<company> raises OR funding OR investment" (top 6).
- **Cyera:** CTech, Globes and TechCrunch name no stage, and the 6 headlines that search returns on 19 Dec name none
  either. The Series H headlines only came up with the stage-word search.
- **Done means done:** a round looked up with no result is marked done (`meta` key `rtype:<round id>`, status
  `read`) and is not looked up again.
- **Irregular:** it was added on 15 Dec, before the rule was merged on 18 Dec.

`preview.sql` part 5 shows these `meta` rows for the 6 rounds, so you can see whether the nightly reached them.

**Possible follow-up (not in this PR):** the stage-word headline search in the nightly lookup, and a retry after 7 days
when nothing was found. Both cost Google News requests only, no Gemini.
