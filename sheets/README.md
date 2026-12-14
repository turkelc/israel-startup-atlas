# Growth Signals operations sheet (Apps Script)

The rules, review and release panel for Growth Signals. The code is bound to one spreadsheet and deployed with
[clasp](https://github.com/google/clasp). Architecture: `docs/growth-signals.md`. Plan and decisions:
`docs/growth-signals-discovery.md`.

```
sheets/
  src/appsscript.json   manifest (V8, Asia/Jerusalem, minimal scopes)
  src/core/*.js         shared logic, also run by the Atlas importer and the tests (Node)
  src/app/*.js          Apps Script only: menu, setup, rules, processing, briefs, release
  test/*.test.cjs       node:test, run by `npm test`
  .clasp.json.example   copy to .clasp.json (gitignored) with the script id
  webapp/               public "Customize the scoring" web app, a separate project: webapp/README.md
```

## Deploy
1. In the spreadsheet: Extensions → Apps Script. Copy the script id from Project Settings.
2. `cp sheets/.clasp.json.example sheets/.clasp.json` and paste the id.
3. Once per machine: enable "Google Apps Script API" at script.google.com/home/usersettings, then
   `npx @google/clasp login`. The login token lives in `~/.clasprc.json`, outside the repo.
4. `cd sheets && npx @google/clasp push`. This replaces the bound project's files with `src/`.
5. Reload the spreadsheet. Run **Growth Signals → Admin → Set up sheet** and approve the consent screen. An
   "unverified app" warning is expected for a personal script.

## Script Properties (Project Settings → Script Properties)
| Key | Value |
|---|---|
| `GEMINI_API_KEY` | a dedicated key, restricted to the Generative Language API. **Never** put it in code or a cell |
| `ATLAS_API_BASE` | optional, default `https://israel-startup-atlas.vercel.app` |
| `GEMINI_MODEL` | optional, default `gemini-3.5-flash-lite` |
| `GEMINI_MAX_CALLS_PER_RUN` / `GEMINI_MAX_CALLS_PER_DAY` | optional, default 30 / 100 |

The script also stores its own state as `STATE_*` properties (current batch id, status, daily Gemini count).

## Daily use
1. The daily trigger (Admin → Install daily refresh trigger, 07:00 Israel time) runs Recalculate, which runs QA.
   Recalculate can also be run by hand.
2. **Run simulation** shows what Draft rules would change. **Publish rules** copies Draft to Active and bumps
   the version (a reason is required).
3. **Generate AI briefs** shows the exact number of Gemini calls and asks first. Every brief lands in the
   Review Queue as Pending.
4. Review: set briefs to Approved or Rejected in the Review Queue.
5. **Publish approved release** re-checks everything, asks for approval and writes the Release tab.
6. In GitHub, run the **Import Growth Signals** workflow: first with apply off (preview), then with apply on.
   Then use **Admin → Check live batch on Atlas**.

## Classification accuracy
**Admin → Add accuracy sample** puts 100 titles into the Review Queue. Approve the correct ones. For a wrong one,
write the right function (or `Excluded`) in `reviewer_note` and Reject it. **Measure classification accuracy**
then reports Active and Draft accuracy on the Overview.
