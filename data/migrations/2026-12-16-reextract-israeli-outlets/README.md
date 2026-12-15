# Re-extract deal headlines from Israeli outlets (2026-12-16)

The old extraction prompt asked the model to return only deals of companies the headline called Israeli. Israeli
outlets often do not say so ("ShopperAI raises $9 million to bring AI into physical supermarkets", CTech,
14 Dec 2026), so such headlines were closed as "Ecosystem" and never became events. The new prompt returns them;
the company is created hidden ("Israeli origin not stated") and the nightly origin check looks for a source.

No schema change. Data only, and nothing is deleted.

1. Deploy the PR first (otherwise the old prompt reads them again).
2. Preview: `turso db shell israel-startup-atlas < data/migrations/2026-12-16-reextract-israeli-outlets/preview.sql`
   The number of rows / 15 = the extra Gemini calls of the next nightly run (at most 90 headlines a night).
3. Apply: `turso db shell israel-startup-atlas < data/migrations/2026-12-16-reextract-israeli-outlets/apply.sql`
4. The next nightly run (or Actions → Nightly update → Run workflow with "force") extracts them.
