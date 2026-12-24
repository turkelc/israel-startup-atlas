# Origin check of the 8 hidden companies (24 Dec 2026)

The daily health mail lists 8 companies as "hidden until Israeli origin is confirmed", all "no source found". This
folder changes data only; there is no schema change. Run in this order: `preview.sql` (read-only), `apply.sql`,
`verify.sql` (read-only):

```
turso db shell israel-startup-atlas < data/migrations/2026-12-24-origin-check/preview.sql
turso db shell israel-startup-atlas < data/migrations/2026-12-24-origin-check/apply.sql
turso db shell israel-startup-atlas < data/migrations/2026-12-24-origin-check/verify.sql
```

- **Rows matched by slug:** every statement finds its company by slug and current `hidden_reason`, not by id. Hidden
  companies are not in the public API, so their ids could not be read.
- **Nothing is deleted.** A second run changes nothing.
- **Tested:** on a copy holding rows shaped like production. Preview ran, then apply twice (identical dump), then
  verify. The origin list goes from 8 to 1.
- **Not confirmed against production:** the stored rounds and exits of these 8 could not be read here. `preview.sql`
  shows them (parts 2 and 3). The Cellebrite/Enlight/TAT/Sela statement runs only when a company has no rounds and does
  have an exit, which is what the articles indicate.

## Changes after the production preview (24 Dec)

| Check | Finding | What `apply.sql` does |
|---|---|---|
| **Terra: company 562** | 562 is **Palo Alto Networks**, the buyer, hidden as "not an Israeli company". It is not a second Terra. The id comes from the local snapshot, whose ids match production up to ~950; `preview.sql` part 6 shows the row. | Wrong news matches fixed: Terra headlines matched to 562 (20897, 20899, 20218, and any other with "Terra") go to 1014. Other Palo Alto headlines stay on 562. Every statement also checks slug `palo-alto-networks`. |
| **Terra: two exits** | 206 "Palo Alto Networks" $500M (Investing.com) and 207 "Palo Alto" $550M (CTech) are one sale. | **Keeps 206**, buyer "Palo Alto Networks". 207's URL(s) go into 206's `other_sources`. 207 stays in the table but is detached from the company (`target_company_id` NULL, summary starts "Duplicate of exit 206"), so it is not listed or counted. Nothing is deleted. Terra then gets status Acquired and valuation $500M, "Acquisition by Palo Alto Networks". |
| **Terra: price** | Investing.com and Globes say $500M; CTech says $550M. | Exits have no note column, so I kept **$500M**, the figure most sources give. |
| **Irregular: round 1006** | Irregular (990) has only round 997 (Series B, $200M, 15 Dec 2026). Round 1006 (Seed + Series A, 2025-09, $80M) is only on the duplicate (989). | **Moves 1006 to 990**, with its investors and source, plus any other round 989 has that 990 lacks (same month, amount within 10%). 989's $200M round duplicates 997 and stays on the hidden duplicate. Irregular's total becomes $280M; its last round stays the Series B. |
| **Vetric: 956 and 1002** | 1002 is the visible Vetric (exit 193, Cellebrite). **956 could not be read:** it is hidden, and production ids above ~950 no longer match the local snapshot (local 956 is Smart Shooter, which is 973 in production). | **Covers both cases** (`preview.sql` part 9 shows which applies). **A:** if 956 is named "Vetric" and 1002 has at least as much history (rounds + exits + jobs + news), 956 is merged into 1002 and hidden as `duplicate of Vetric`. Its exit near 193 adds its URL to 193's `other_sources`. **B:** if 956 is another company, only the headlines about Vetric (Latin or Hebrew spelling, not naming 956) move to 1002. If 956 is a Vetric with more history than 1002, nothing changes; tell me and I'll merge the other way. |

Tested on two copies with these production ids, one per Vetric case: preview ran, then apply twice (identical dump), then
verify.

### Code for these (same PR)
- **Exit dedupe (`exit-dedupe.ts`):**
  - Buyer names are normalized: a name that only adds words to the other ("Palo Alto" / "Palo Alto Networks") is the same
    buyer at any date, and the exit keeps the longer name.
  - Two reports of the same target within 30 days are the same exit, whatever each calls the buyer. This replaces the
    earlier "two named buyers stay apart" rule.
  - Tests: `exit-dedupe.test.ts`.
- **News matching (`news-visibility.bestNewsMatch`, used by `news-sync`):** when a headline names several companies, the
  match is decided in this order, with tests in `news-visibility.test.ts`:
  1. visible companies, then ones pending review, then other hidden ones;
  2. then the one the headline does not make the buyer;
  3. then the longest name.

  Before this, the first company in table order won, so "Palo Alto Networks acquires Terra Security" went to Palo Alto
  Networks.

## Result per company

| Company | Source that created it | Result | Quoted source |
|---|---|---|---|
| Terra Security | investing.com: "Palo Alto Networks to acquire Terra Security in AI defense deal" | **Israeli → visible**, one exit (206, Palo Alto Networks, $500M). | [CTech](https://www.calcalistech.com/ctechnews/article/cn64e4wv6), 23 Dec: "Palo Alto to acquire two-year-old Israeli AI cyber startup Terra for $550 million" |
| אירגיולר | [Globes (Hebrew)](https://www.globes.co.il/news/article.aspx?did=1001567524): "אירגיולר מגייסת 200 מיליון דולר" | **Irregular in Hebrew → hidden as `duplicate of Irregular`.** Round 1006 and its other rows move to Irregular, and the Globes article is added to Irregular's round 997. | The Hebrew name's consonants (r-g-l-r) match "Irregular"; it is the same $200M round on the same day (15 Dec). |
| Cellebrite | [businessnewsthisweek](https://businessnewsthisweek.com/business/cellebrite-acquires-leading-web-intelligence-firm-vetric/): "Cellebrite Acquires Leading Web Intelligence Firm Vetric" | **Buyer, not a startup event → stays hidden**, leaves the list | No origin next to the name. The release dateline "PETAH TIKVA, Israel" is not an origin statement. |
| Enlight | [Globes](https://en.globes.co.il/en/article-enlight-acquires-german-renewables-developer-for-370m-1001567916): "Enlight acquires German renewables developer for €370m" | **Buyer, not a startup event → stays hidden** | Israeli, but not a startup deal: "Israeli company Enlight Renewable Energy (Nasdaq: ENLT; TASE: ENLT) announced this morning that it is buying 90% of German renewables developer EEF" |
| TAT Technologies | [CTech](https://www.calcalistech.com/ctechnews/article/mko7g1mlo): "TAT Technologies to acquire U.S. aircraft maintenance business for $264 million" | **Buyer, not a startup event → stays hidden** | Only "the Israeli company", without the name |
| Sela | [Dealroom](https://app.dealroom.co/news/note/israel-s-sela-buys-google-cloud-partner-revolgy-in-first-european-deal): "Israel's Sela buys Google Cloud partner Revolgy in first European deal" | **Buyer, not a startup event → stays hidden** | Israeli per the headline ("Israel's Sela"), but it is the buyer |
| CMG | [Israel Defense](https://www.israeldefense.co.il/en/node/73776): "CMG Raises $10.3M to Tackle US Ammunition Shortage" | **Not Israeli → stays hidden** as `not an Israeli company`, leaves the list | "American startup Critical Materials Group (CMG) secured the funds in a seed round" … "founded in Texas in 2025" |
| nGrid | [Israel Defense](https://www.israeldefense.co.il/en/node/74184): "nGrid Raises $14 Million to Build Virtual Power Plant" | **Unchanged: still pending** | "The Israeli startup developing an AI-driven virtual power plant has completed its second funding round" is a sub-headline that does not name nGrid, so the rule does not count it. To show it anyway, run the statement below. |

To confirm nGrid by hand (optional):

```sql
UPDATE companies SET hidden_reason = NULL,
  israel_evidence = 'Israeli origin: "nGrid Raises $14 Million to Build Virtual Power Plant. The Israeli startup developing an AI-driven virtual power plant has completed its second funding round" (https://www.israeldefense.co.il/en/node/74184)'
WHERE slug = 'ngrid' AND hidden_reason = 'pending review: Israeli origin not stated in the source';
```

## Why the check missed them
- **The search never saw the stored text.**
  - The origin check went straight to a grounded search and gave the model only the creating link. For 7 of the 8 that
    link is a Google News redirect the model cannot open.
  - It never read what the Atlas already holds: other headlines in `news_signals` (Terra's CTech headline came
    separately from the investing.com one that created it), or the source article itself.
  - Each company gets at most 2 searches; after that it stays hidden, and the mail keeps listing it as "no source found".
- **Deals stored the wrong way round.**
  - For "Cellebrite acquires Vetric" and the Enlight, TAT and Sela headlines, extraction made the buyer the company.
    So a listed company was created, hidden, as an acquisition target.
  - These are not bonds or offerings: in all four articles the company is the buyer.
- **Hebrew names.** A company named in Hebrew (Globes' Hebrew feed) did not match the Latin name, so a second company
  was created. Its slug became `company-<timestamp>`, because slugs keep only Latin letters.

## Code that fixes it (same PR)
- **`src/lib/origin-text.ts`** (pure rules, tests in `origin-text.test.ts`):
  - `originSentence`: the sentence that states an Israeli origin right next to the company's name, before it ("Israeli
    AI cyber startup Terra") or as an apposition ("Wiz, the Tel Aviv-based …"). There may be no verb in between, so
    "Israel's Sela buys … Revolgy" does not make Revolgy Israeli. An office or a dateline does not count.
  - `companyIsBuyer`: the headline makes the company the buyer.
  - `nonStartupFinancing`: bond, debenture, notes, secondary/follow-on/public offering, private placement, credit
    facility, loan or debt financing, unless a startup round (Seed, Series X, funding round) is named.
  - `sameNameAcrossScripts`: Hebrew and Latin names compared by consonant skeleton.
- **`origin-verify.ts`: `confirmOriginsFromStoredText` runs first in the nightly origin step**, before any search,
  with no Gemini call. For each company hidden as "origin not stated":
  - **buyer only:** if its only deals are headlines that make it the buyer, it gets
    `not a startup event: the company is the buyer in its only deal`;
  - **stored headlines:** otherwise, headlines and summaries in `news_signals` that name it (matched to it, or naming
    it as a whole word, including the short name such as "Terra") are read;
  - **source article:** the article that created it is read once (Google News links decoded without a model; up to 15
    per run). Then the grounded search runs as before, for what is still hidden.
  - **On a confirmed origin:** the quoting sentence and URL go into `israel_evidence`.
- **`news-extract.ts`, new deals:**
  - **skipped:** a headline that makes the company the buyer; a funding "round" that is a bond, debt or a
    public/secondary offering;
  - **Hebrew names:** stored under the Atlas company whose Latin name has the same consonant skeleton *and* the same
    round (±10%, within 30 days) or an exit within 30 days. Otherwise the Hebrew name is kept as before.
