# Re-extract deal headlines from Israeli outlets (2026-12-16)

The old extraction prompt asked the model to return only deals of companies the headline called Israeli. Israeli
outlets often do not say so ("ShopperAI raises $9 million to bring AI into physical supermarkets", CTech,
14 Dec 2026), so such headlines were closed as "Ecosystem" and never became events. The new prompt returns them, and a new
company first reported by a trusted Israeli outlet is created visible with "Reported by <outlet>: <link>" as its
evidence (hidden for review only if the full run's foreign check finds a source showing a foreign company).

No schema change. Data only, and nothing is deleted.

1. Deploy the PR first (otherwise the old prompt reads them again).
2. Preview: `turso db shell israel-startup-atlas < data/migrations/2026-12-16-reextract-israeli-outlets/preview.sql`
   The number of rows / 15 = the extra Gemini calls (at most 90 headlines, 6 calls, per quick run).
3. Apply: `turso db shell israel-startup-atlas < data/migrations/2026-12-16-reextract-israeli-outlets/apply.sql`
4. The next quick run (07:00, 13:00 or 19:00, or Actions → Nightly update → Run workflow, mode quick) extracts them.
