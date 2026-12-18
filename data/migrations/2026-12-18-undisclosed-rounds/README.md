# Rounds without a stage ("Undisclosed"): count (18 Dec 2026)

**Read-only.** No schema change and no data change. Branch `round-type-from-articles`.

The PR fills in a round's stage from the articles that report it: the second-source check, the round's own article,
and a nightly backfill in the full run's "round sources" step, largest rounds first, sharing that step's 40 rounds.
- **The rule:** a stage counts only when it is written in the sentence that states this round's amount ±10%
  (headline or first sentence when the amount is unknown). Two stages written as one ("Seed and Series A") give the
  combined label. Different stages give nothing.
- **Notes:** the round's notes record the words and the article: `Round type "Series H" as written in <url>`.
- **No model call:** no Gemini call and no grounding.

## Run
```sh
turso db shell israel-startup-atlas < data/migrations/2026-12-18-undisclosed-rounds/count.sql
```
It returns three results:
1. **Totals:** Undisclosed rounds, of visible companies, with an amount, and without investors. The rounds without
   investors are read through the publisher-article branch first; the stage is set from that same read.
2. **Share:** the share of all rounds of visible companies.
3. **The first night's 40:** the 40 largest, the order the backfill takes them in.

The local snapshot of 17 Dec has 18 such rounds, 2.5% of 714.
