# Growth Signals operations sheet (Apps Script)

The rules, review and release panel for Growth Signals. The code is bound to one spreadsheet and deployed with
[clasp](https://github.com/google/clasp). Architecture: `docs/growth-signals.md`. Plan and decisions:
`docs/growth-signals-discovery.md`.

```
sheets/
  src/appsscript.json   manifest (V8, Asia/Jerusalem, minimal scopes)
  src/core/*.js         shared logic, also run by the Atlas importer and the tests (Node)
  src/app/*.js          Apps Script only: menu, setup, rules, processing, briefs, release, report, issues,
                        digest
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
| `ATLAS_API_BASE` | optional, default `https://www.israelstartupatlas.com`. Delete it if it still holds the old vercel.app address |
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

## Weekly report "Israel Startup Weekly" (Google Slides)
An outward-facing deck. Scores, tier changes and the inferred GTM entries come from the approved release in the
Release tab (checksum-verified, never drafts); the week's funding rounds and new postings come from the Atlas
(`GET /api/digest/weekly`, the digest's data).

- **Admin → Set up weekly report** (once, and once more after an update that changes the template version): creates
  the Drive folder "Growth Signals weekly reports", a template deck in it and the hidden tabs Report Baseline and
  Report Data. Restyle the template freely; keep each slide's speaker note `layout:<name>`, the `{{tokens}}` and the
  `{{table}}` / `{{chart}}` / `{{kpis}}` / `{{cards}}` / `{{logo}}` boxes (the code puts content of the same size
  there). A template of an older version is replaced (the old file stays in the folder).
- **Build weekly report now**, or **Admin → Install weekly report trigger** (Mondays 09:00 Israel time): copies the
  template to "Israel Startup Weekly – Week of DD/MM/YYYY", fills it, shares it read-only with anyone who has the
  link, writes `{url, date, batch_id}` to the `LATEST_REPORT` named range, replaces the baseline and emails the
  link to the script owner only.
- Slides, in order:
  - cover: the Atlas logo, "Israel Startup Weekly", "Week of DD/MM/YYYY" (the Monday of the report's week);
  - at a glance: funding rounds, disclosed funding, new executive roles;
  - funding rounds, 4 cards a slide: logo (or an initials badge), name, the company's one-sentence summary from
    the Atlas (empty when there is none), round, amount, investors, source link;
  - new executive roles: postings first seen this week, classified with the release's rules, one row per title
    with its places. Left out when the Atlas job archive is younger than 8 days;
  - tier changes, top movers and "Possible fit" (labeled "Inferred, not purchase intent"): only when not empty;
  - sector trends; a last slide "Data and methodology: <Atlas>/about".
- No internal notes in the deck: no release id, scoring rules, job data date, coverage or method slide.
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

## Atlas update starts and morning health check
- **Admin → Install all triggers**: installs, Israel time, `dispatchFull` 03:00, `dispatchQuick` 07:00, 13:00 and
  19:00, `dailyRefresh` 07:00, `morningHealthCheck` 09:00 and `weeklyReportTrigger` Mondays 09:00 (each replaced).
- `dispatchFull` / `dispatchQuick` start the Atlas workflow `nightly.yml` on `main` (GitHub `workflow_dispatch`, mode
  `full` or `quick`). They need the Script Property `GITHUB_DISPATCH_TOKEN`: a fine-grained GitHub token for this
  repository only, with **Actions: Read and write** and nothing else, set by hand (never in code, the sheet or logs).
  A failed start (quick or full) mails the owner at once, at most once a day for the same error (HTTP 0, meaning the
  request never reached GitHub, says Apps Script may need authorizing again: run `dispatchQuick` once in the editor),
  and is tried once more 10 minutes later by the one-off trigger `retryAtlasDispatch` (not for a missing token; the
  retry never schedules another). GitHub's own schedule is a fallback for the full run only; runs never overlap, and a
  full run skips itself when today's already succeeded.
- `morningHealthCheck` reads the Atlas `GET /api/health` (public data: step times, counts, hidden new companies with
  their public sources) and the installed triggers. It mails the owner only when the quick update has not succeeded
  in 8 hours or the full one in 26, a step failed, a trigger or the token is missing, a start failed, or a company
  was newly hidden (origin not confirmed, or reported by an Israeli outlet but shown to be foreign). A quiet morning
  sends nothing. It runs at 09:00 so the 07:00 quick run has finished.
- The weekly report email (owner only) ends with the lists of hidden new companies.
- Logic: `src/core/health.js` (tested); triggers and requests: `src/app/health.js`. Whitelisted host added:
  `https://api.github.com/`.

## Weekly Israel Startup Digest by email
A subscriber-facing weekly email, separate from the Slides report (which stays the owner's).
- **Admin → Create digest forms** (once; re-running keeps the forms): creates the subscribe form (email + a
  required consent box) and the manage form (token + action), their submit
  triggers, the Subscribers tab and a random `DIGEST_TOKEN_SECRET` in Script Properties. It shows the subscribe
  form's link: set it in Vercel as `DIGEST_FORM_URL` to show "Subscribe" on the home page, above the funding rounds list and as "Weekly digest" in the footer.
- Single opt-in: submitting the form with the consent box ticked writes an `active` row and sends one welcome
  email whose only link is Unsubscribe (a prefilled manage-form link). Limits: one welcome per address per 24
  hours (also after unsubscribing), 20 a day. An address that is already active gets no email. Every digest's
  footer holds only the Unsubscribe link. The manage form's "Confirm my subscription" choice stays only so old
  confirmation links still work.
- **Admin → Activate pending subscribers (one time)**: after a Yes/No confirmation, turns the `pending` rows left
  from the earlier double opt-in into `active` ones. It sends no email.
- **Content** (Atlas `GET /api/digest/weekly`, public data only, cached for an hour; in this order): funding
  rounds added to the Atlas in the last 7 days and announced in the last 30 (amount, round type, investors named
  in the sources, announced date, source and Atlas page), companies added in the week (with the source that
  brought them), exits (acquisitions and IPOs, same rule as rounds), the biggest growth in open jobs (only
  companies whose jobs come from an ATS, with fresh syncs and at least 8 days of history), and a short "GTM
  signals: companies that entered Tier 1–2" section labeled "Inferred, not purchase intent" (only in a week
  with a new Growth Signals release). Records without an http(s) source are dropped on both sides.
- **A week with no new funding round and no exit is skipped: no digest.** The Monday trigger runs the Slides
  report first, then the digest on its own (a failed report only removes the GTM section and alerts the owner).
  "Build weekly report now" never sends the digest. It is sent to `active` rows, once per ISO week
  (`last_sent_week`), and only while the Script Property `DIGEST_ENABLED` is `yes`. Only **Admin → Enable digest
  sending** sets it, after a Yes/No confirmation; **Disable digest sending** turns it off.
- Quota: the personal Gmail daily limit (about 100). Sending keeps 10 in reserve for alerts to the owner. When
  the quota runs out, the rest go out the next day at 09:00 Israel time (one-time `digestContinue` trigger) and
  the owner gets "N sent, M left". A run near the 6-minute limit continues two minutes later. Unsent emails of a
  week are dropped when the next week starts.
- **Admin → Send test digest to me**: a digest built now from the Atlas, to the owner only (marked when the
  week would be skipped).
- Privacy: addresses are only in the Subscribers tab (never in git, logs, the Atlas database, the Atlas request
  or the public web app). Form responses are deleted from the forms once handled. Unsubscribed rows
  keep only `sha256:<hash>` of the address. Tokens are HMACs of a random nonce; the tab holds the nonce and the
  token's hash, never the token. Logs and alerts carry counts and subscriber ids only. Mail goes out only through
  `sendOwnerMail_` (the owner) and `sendSubscriberMail_` (welcome or digest, only to an active row). No new scopes; the public web app is unchanged (`spreadsheets.readonly`).
- Logic: `src/core/digest.js` (tested); forms, triggers and sending: `src/app/digest.js`.
