# Manual-review fixes (19 Dec 2026)

The items left on the manual-review list after the round backfill. These are data changes only, with no schema change.
The ids are production ids, taken from the live site's public API on 19 Dec 2026. Every change carries its source URL.
Nothing is deleted. Every statement checks its row, so a second run changes nothing. That was tested on a copy holding
the production rows: preview, then apply twice (identical dump), then verify.

Run in this order: `preview.sql` (read-only), `apply.sql`, `verify.sql` (read-only):

```
turso db shell israel-startup-atlas < data/migrations/2026-12-19-review-fixes/preview.sql
turso db shell israel-startup-atlas < data/migrations/2026-12-19-review-fixes/apply.sql
turso db shell israel-startup-atlas < data/migrations/2026-12-19-review-fixes/verify.sql
```

This folder does not depend on `2026-12-19-round-backfill`: neither touches the other's rows. Both create the investor
`svci` if it is missing, whichever runs first.

## Changes

| Company | Before | After | Source (quoted) |
|---|---|---|---|
| Novella (round 308) | Undisclosed $21M | **Series A $16M**, reported total $21M (company total stays $21M) | [CTech](https://www.calcalistech.com/ctechnews/article/bjo3aefyge): "a recently closed $16 million Series A led by Brewer Lane Ventures"; [Ynet](https://www.ynetnews.com/business/article/s1zk4sq1zg): "has raised $21 million to date, including a recently closed $16 million Series A round" |
| Spines (round 429) | Series A $64M | **Series A $29M** (notes keep "Series A-1"); company total $86.5M → $51.5M | [CTech](https://www.calcalistech.com/ctechnews/article/h1civuyrge): "a $29 million Series A-1 round led by Oren Zeev's Zeev Ventures" … "a $35 million non-dilutive growth financing facility from Twelve" (debt, not counted) |
| Capitolis (round 414) | Undisclosed $220M at $1.9B | **Series E $120M** at $1.9B; company total $366M → $266M; last round Series E; valuation source "Series E round" | [CTech](https://www.calcalistech.com/ctechnews/article/b1aq11vfime): "a $120 million Series E equity round that values the company at $1.9 billion" … "The round also includes debt financing" |
| Act Security (round 367 + new round) | Undisclosed $60M | **Seed $20M** + new **Series A $40M**, same date (2026-07-28) and source; last round Series A | [SiliconANGLE](https://siliconangle.com/2026/07/28/act-security-raises-60m-take-action-agentic-access-sprawl-infrastructure-layer/): "$20 million seed funding round led by Team8 and Bessemer Venture Partners, with participation from Caltech and Hetz Ventures" … "$40 million Series A investment led by Notable Capital, with participation from Startpoint Capital and SVCI" |
| Hemispheric (round 351) | no investors | **no change** | Production has no investors on this round or the company, so there is nothing to remove. |
| Scala Bio (556) / Scala Biodesign (274) | two companies | **one company**: 274 kept, 556 hidden `duplicate of Scala Biodesign` | scala-bio.com is titled "Scala Biodesign \| protein design software"; Scala Bio's own seed source is [thesaasnews: "Scala Biodesign raises $5.5 million in seed round"](https://www.thesaasnews.com/news/scala-biodesign-raises-5-5-million-in-seed-round) |
| Act Security (378) | logo `nameagents.com/favicon.svg` | logo cleared, website **unverified** | The logo came from a domain-sale lander. act.security now serves the company's own site, so the website is kept (see below). |
| Oversee (875) | oversee.com, aftermarket.com logo, aftermarket's text as its description | website, logo and description cleared, **unverified** | https://oversee.com/ shows "Oversee.com is for sale. Buy it today!" (aftermarket.com) |

The previous source of each changed round stays in its notes as "Earlier source: …".

### Investors added (named verbatim in the round's article, only on rounds with no other investors)
- **Novella Series A:** Brewer Lane Ventures (lead), Box Group, Crystal Venture Partners, SV Angel, Avid Ventures,
  Verissimo Ventures, Blank Ventures. Both CTech and Ynet name all seven.
- **Spines Series A-1:** Zeev Ventures (lead), Aleph, NordStar, M-Fund, LionTree, Dan Senor.
- **Act Security Seed:** Team8 (lead), Bessemer Venture Partners (lead), Hetz Ventures. Caltech is left out because
  another report of the same round spells it "Claltech".
- **Act Security Series A:** Notable Capital (lead), Startpoint Capital, SVCI.
- **Scala Biodesign Seed (592):** TLV Partners (lead), copied from the duplicate's same round (965).
- **New investor rows:** brewer-lane-ventures, box-group, crystal-venture-partners, avid-ventures, blank-ventures,
  nordstar, startpoint-capital and svci. Each is inserted only if its slug is missing.
- **Capitolis:** the six investors already on the round are unchanged.

### Scala merge details
- **What 274 gets from 556:** website and domain (scala-bio.com), logo, the careers page (`ats_provider` web, token
  https://scala-bio.com/careers) and the Israel evidence (TLV Partners portfolio).
- **Rows moved to 274:** 2 jobs and the TLV Partners portfolio link. News and company events are moved too (none
  today). The moves use `UPDATE OR IGNORE`.
- **556's rounds stay on the hidden company.** Its two rounds (Series A $16M 2026-03, Seed $5.5M 2023-09) duplicate
  274's rounds, and hidden companies' rounds are not listed or counted.
- **556 gives up its website and careers page.** Otherwise the jobs sync, which does not skip hidden companies, and the
  portfolio crawler, whose domain map takes the later row, would keep using 556.

### Parked domains: what changed and why the Act Security website stays
- **act.security:** on 19 Dec it returns the company's own page ("Act Security: Remove Excess Access Across Your
  Cloud"), and the company's Ashby board (`act-security`) has 5 real jobs.
- **Why the logo was wrong:** it was read while the domain was on a nameagents.com sale lander.
- **What the SQL does:** clears only the logo and marks the website unverified. Unverified sites get no logo. The
  weekly website retry rechecks it and marks it verified if it passes; the nightly then reads the real logo.
- **Clearing the website instead:** that would remove a correct link. To do it anyway, add `website = '', domain = ''`
  to that statement.

## Code that keeps it from coming back (same PR)
- **`src/lib/parked-domain.ts`:** `parkedReason(finalUrl, html)` flags a page as parked when:
  - the final URL after redirects is a parking or marketplace host (aftermarket, afternic, sedo, dan.com,
    nameagents, hugedomains, bodis, …), or
  - the title offers the domain for sale, or
  - the page loads its scripts, styles or icons from one of those hosts.
- **Where it applies:**
  - enrichment's site check (`verifySite`) rejects parked pages;
  - `findLogo` returns no logo for them, nor any logo hosted on a parking host;
  - the portfolio crawler skips them (remembered for 30 days).
- **Tests:** `src/lib/parked-domain.test.ts`.
- **`recomputeCompany`:** rounds announced on the same day now put the later-recorded one first. This keeps Act
  Security's last round as Series A when the nightly recomputes it. The SQL uses the same order.
