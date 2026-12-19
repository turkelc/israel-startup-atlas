# News list: only tech news (19 Dec 2026)

**Status: not applied yet.** Branch `rounds-news-quality`.

**This includes a schema change:** `schema.sql` adds three nullable columns to `news_signals` (`is_tech`,
`tech_reason`, `hidden_reason`). It must run on Turso **before the PR is merged**, because the merged code reads them on
every page with a news list.

## What happened
"Live News & Deal Signals" showed politics, all labelled "Ecosystem":
- Eisenkot on Gaza (Antigua News)
- Netanyahu's coalition (Al-Monitor)
- far-right protests (Express Tribune)
- Eisenkot and Modi (NewsCord, India Tribune)

There were two causes:
1. **No tech check.** A headline without deal words ("raises", "acquires", "Series A", …) is closed without a model
   call and labelled "Ecosystem". The list showed every headline, so whatever the broad Google News searches returned
   went in.
2. **Substring company links.** A headline was linked to a company when the company's name appeared anywhere inside
   it, even inside another word:
   - "Al-Monitor" linked to **Onit**;
   - "support" linked to **Port** (the UNRWA headline).

## The code fix (in the PR)
- **One more field in the existing call.** The extraction call returns one answer per headline with `is_tech`
  (true/false) and `tech_reason` (under 10 words). The question: is it about tech, startups, VC or the Israeli tech
  economy? No extra Gemini call.
- **Spare places get a verdict too.** Headlines without deal words fill the empty places in the calls the run makes
  anyway (the last call is rarely full), so they also get a verdict. No call means no filling.
- **Hide, don't delete.** A non-tech headline that is not a deal or a company event gets `hidden_reason`. It stays in
  the database.
- **The news list** (overview) shows a headline only when it is not hidden **and** one of these holds:
  - the extraction found a deal or company event in it;
  - it is linked to a company;
  - `is_tech = 1`.

  So a headline with no company and no deal link needs `is_tech = 1`. The company page's list leaves out hidden
  headlines.
- **Company links** need the name as a whole word (`news-visibility.mentionsCompanyName`).

## Run, in this order
```sh
turso db shell israel-startup-atlas < data/migrations/2026-12-19-news-tech/schema.sql    # before the merge
turso db shell israel-startup-atlas < data/migrations/2026-12-19-news-tech/preview.sql   # read-only: check the titles
turso db shell israel-startup-atlas < data/migrations/2026-12-19-news-tech/apply.sql
turso db shell israel-startup-atlas < data/migrations/2026-12-19-news-tech/verify.sql    # read-only
```

## What the files do
The files only look at headlines the extraction has already closed (`extracted_at` set) that are not a deal or company
event. Headlines still waiting are left to the merged code. One rule, written the same way in preview, apply and
verify:

| Rule | Which headlines | Effect |
|---|---|---|
| **A** | No company link and no tech verdict | **No write.** The merged code leaves them out of the list, because they have no `is_tech = 1`. They are listed so you can check them. They keep `hidden_reason` NULL: these old headlines were never judged, and writing "not tech" on, say, CTech's "Israel's advantage in generic software is getting smaller" would be a label nobody verified. |
| **B** | Linked to a company whose name is not in the headline or summary as a whole word | **`apply.sql` hides them.** It sets `hidden_reason = 'Hidden 2026-12-19: company link was part of another word ("<company>")'`. Without this the merged code would still show them, because they have a company link. |

- **`preview.sql`** (read-only): every rule A title, then every rule B title with the linked company, then the counts.
- **`apply.sql`:** one UPDATE of `hidden_reason`, rule B only. Nothing is deleted. `matched_company_id` stays as it
  is, so the record shows what the old matcher did. It is safe to run twice.
- **`verify.sql`** (read-only) checks four things:
  - the rule B count;
  - 0 rule B rows left;
  - 0 deals hidden;
  - the overview's 12 newest visible headlines as the merged code will show them.

## Tested on a copy of the local snapshot
- **Data used:** the 70 local headlines (marked as extracted for the test) plus the 12 headlines the live overview
  showed on 19 Dec.
- **Rule A:** 57 headlines, including all the political ones without a link.
- **Rule B:** 2 headlines: Al-Monitor → Onit and The Times of Israel (UNRWA) → Port.
- **verify.sql:** 0 left and 0 deals hidden.
- **Second run:** changed nothing.

The local snapshot is from 17 Dec, so production's lists will be longer.

## Effect to expect
Rule A also takes out real tech headlines that never reached the model: CTech opinion pieces, and roundups where the
company is not named. From now on these get a verdict when they fit in a spare place of a call. A one-time re-check
of the old ones would cost about one call per 15 headlines. It is not part of this PR.
