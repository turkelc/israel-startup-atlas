# Growth Signals operations sheet (Apps Script)

The rules, review and release panel for Growth Signals. The code is bound to one spreadsheet and deployed with
[clasp](https://github.com/google/clasp). Architecture: `docs/growth-signals.md`. Plan and decisions:
`docs/growth-signals-discovery.md`.

```
sheets/
  src/appsscript.json   manifest (V8, Asia/Jerusalem, minimal scopes)
  src/core/*.js         shared logic, also run by the Atlas importer and the tests (Node)
  src/app/*.js          Apps Script only: menu, setup, rules, processing, briefs, release, report, issues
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

## Weekly report (Google Slides)
Built from the approved release in the Release tab (checksum-verified), never from drafts.

- **Admin → Set up weekly report** (once): creates the Drive folder "Growth Signals weekly reports", a template
  deck in it and the hidden tabs Report Baseline and Report Data. Restyle the template freely; keep each slide's
  speaker note `layout:<name>`, the `{{tokens}}` and the `{{table}}` / `{{chart}}` boxes (the code puts a table
  or chart of the same size there).
- **Build weekly report now**, or **Admin → Install weekly report trigger** (Mondays 09:00 Israel time): copies the
  template to "Growth Signals weekly report YYYY-MM-DD", fills it, shares it read-only with anyone who has the
  link, writes `{url, date, batch_id}` to the `LATEST_REPORT` named range, replaces the baseline and emails the
  link to the script owner only.
- Content: observed facts with sources (funding rounds, executive roles with job links, tier changes, top movers,
  sector trends, data coverage) and, on separate slides labeled "Inferred, not purchase intent", companies that
  entered Tier 1–2 of a GTM score with the facts behind it. The first report has no comparison and says so.
- The Atlas `/signals` page links the latest deck through the web app's read-only `?view=report`.
- Logic: `src/core/report.js` (tested); drawing: `src/app/report.js`.

## Report a data issue (Google Form)
- **Admin → Create data issue form** (once): creates the form, installs its submit trigger and shows the prefill
  template. Set it in Vercel as `ISSUE_FORM_PREFILL`; the Atlas then shows "Report an issue" on company pages and
  in expanded `/signals` rows (prefilled with the company id and name). Without it, the links are hidden.
- Each submission is screened (`src/core/issues.js`): the id must be in Processed Signals with a matching name,
  a listed issue type, details of 10+ characters, an http(s) link and a well-formed email if given. Ignored:
  more than 3 per email in 24 hours, more than 20 accepted in an hour, the same report again within 24 hours.
  Everything stays in the Form Responses tab with a status; the reporter's email is kept only there.
- Accepted reports become Pending `user_report` items in the Review Queue, and the owner gets a summary email
  (at most 20 a day, without the reporter's email). **Nothing in the Atlas changes automatically.**
- Resolve with the status **Resolved – fixed** or **Resolved – no change**. The sheet then fills `decided_at` and
  `decision`, and drafts `reply_text` when the reporter left an email. Replies are sent by hand, if at all; the
  script never emails a reporter and has no Gmail access.

Scopes added for these two features: `presentations`, `drive.file` (only files the script created),
`forms`, `script.send_mail`, `userinfo.email`.
