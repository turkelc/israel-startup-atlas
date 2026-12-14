# Customize the scoring (public Apps Script web app)

A public page where any visitor sets the Growth Signals weights and sees the ranking change at once, with the
reasons for each score. It is embedded on the Atlas `/signals` page and also works on its own.

- **Read-only.** It reads the latest *published* release from the operations sheet (`RELEASE_MANIFEST` and
  `RELEASE_ROWS`) and nothing else: no draft data, no writes, no Gemini, no secrets sent to the browser.
- **Checked before it is shown.** The release must be approved, validated, complete (`record_count`), pass its
  SHA-256 checksum, and its rules version must match. Otherwise the page shows a short error and no scores.
- **One data load per visit.** The release is embedded in the page; scoring runs in the browser with the same
  core code (`sheets/src/core/classify.js`, `scoring.js`) that produced the official scores. With the published
  weights the browser scores are identical to the official ones (tested).
- **Cached.** The prepared data is cached (CacheService, 6 hours) under the release checksum. The small
  manifest is read on every visit, so a new release is served as soon as it is published.

## Why a separate Apps Script project
A web app that runs as its owner lets any visitor call every top-level function of its project through
`google.script.run`. The operations project (bound to the sheet) has functions that publish, recalculate and
call Gemini, so it must never be deployed as a public web app. This project is standalone and has:
- exactly one callable function, `doGet`; every helper ends in `_` (private in Apps Script);
- one OAuth scope, `spreadsheets.readonly`, used through the advanced Sheets service;
- no `google.script.run` calls in the page.

The tests in `sheets/test/explorer.test.cjs` check all of this.

## Files
```
sheets/webapp/
  lib/explorer.js         release parsing and checks, ranking, "why" panel (Node + Apps Script + browser)
  build.cjs               generates src/Shared.js and src/ScoringBundle.html from the core code
  preview.cjs             local preview without Apps Script (development only)
  .clasp.json.example     copy to .clasp.json (gitignored) with this project's script id
  src/appsscript.json     manifest: readonly scope, Sheets advanced service, web app settings
  src/Code.js             doGet and private helpers (server)
  src/Index.html          the explorer page        src/Rules.html   view-only copy of the published rules
  src/App.html            browser code             src/Styles.html  styles (Atlas palette)
  src/Shared.js           generated: release + explorer code for the server
  src/ScoringBundle.html  generated: classify + scoring + explorer code for the browser
```
After changing anything in `sheets/src/core/` or `sheets/webapp/lib/`, run `npm run webapp:build`, then
`npm test` (a test fails if the generated files are out of date).

Local preview from an Atlas source export:
```
node sheets/webapp/preview.cjs <source.json> <output-folder>
```
It writes `index.html` and `rules.html`, which open in a browser.

## Deployment (manual, once)
Do these steps in order. They use your Google account and Vercel. Never paste ids or URLs into the repo.

1. **Create the project.** At script.google.com: New project. Name it, for example, "Atlas: Customize the
   scoring". In Project Settings, copy the Script ID.
2. **Link clasp.** `cp sheets/webapp/.clasp.json.example sheets/webapp/.clasp.json` and paste the Script ID.
   This file is gitignored.
3. **Push the code.** `cd sheets/webapp && npx @google/clasp@3.4.1 push --force`. It replaces the project's
   files with `src/` and sets the manifest (scope, Sheets service, web app settings).
4. **Script Property.** Project Settings → Script Properties → add `RELEASE_SHEET_ID` = the operations
   spreadsheet's id (the part of its URL between `/d/` and `/edit`). Optional: `ATLAS_BASE_URL` (default
   `https://israel-startup-atlas.vercel.app`).
5. **Authorize once.** In the editor, select `doGet` and click Run. Approve the consent screen: it asks only
   to "See all your Google Sheets spreadsheets" (read-only). An "unverified app" warning is expected for a
   personal script. The run then reads the release once; it should finish without errors (if no release is
   published yet, the execution log shows nothing wrong, the page will just say so).
6. **Deploy.** Deploy → New deployment → type: Web app. Execute as: **Me**. Who has access: **Anyone**.
   Deploy, then copy the Web app URL (it ends in `/exec`). Open it in a private window to check that it loads
   without a login.
7. **Embed on the Atlas.** In Vercel → Project → Settings → Environment Variables, add
   `SIGNALS_SCORING_URL` = the `/exec` URL (Production), then redeploy. The "Customize the scoring" section
   appears on `/signals` only when this variable holds a valid Apps Script `/exec` URL and a release exists.

## Updating
1. `cd sheets/webapp && npx @google/clasp@3.4.1 push --force`
2. Deploy → Manage deployments → edit (pencil) the existing deployment → Version: **New version** → Deploy.
   Editing the existing deployment keeps the same `/exec` URL, so Vercel needs no change.

New releases need no redeploy: the page always reads the latest published release.

## Good to know
- **Embedding.** Apps Script offers only two framing modes: same-origin only, or any site (`ALLOWALL`). It
  cannot allow just one domain, so the page allows framing by any site. It is public and read-only, so this
  exposes nothing that the page itself does not show.
- **Google banner.** Google shows a banner on public Apps Script pages ("This application was created by a
  Google Apps Script user"). It cannot be removed.
- **Quotas.** Visits run under your account's Apps Script quotas. The page makes no URL fetches and uses no
  triggers; a cached visit only reads the small manifest.
- **No release yet.** Until a release is published, the page shows "No published release yet."
