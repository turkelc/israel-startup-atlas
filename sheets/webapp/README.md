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

## Latest weekly report (`?view=report`)
Returns `{ ok, url, date, batch_id }` as JSON from the operations sheet's `LATEST_REPORT` named range, and only a
Google Slides share link passes (`AtlasExplorer.latestReport`). The Atlas reads it server-side (cached for an
hour) to link the deck on `/signals`. Needs a new web app deployment version after the push.

## Control panel on the Atlas (`?view=panel`)
The Atlas `/signals` page embeds the same web app as a compact, horizontal control panel above the table (stacked
on phones). It has a **fixed height**: changing or adding a signal never resizes it.
- **Score type**, **Apply weights**, **Reset to published**, and the "Built with Google Apps Script" line.
- **Four signal slots in one row.** Each slot's heading is a drop-down of every signal of the selected score
  (weighted signals, event bonuses and the layoff penalty), with that signal's slider below. By default the slots show
  the four weighted signals with the highest published weight (`AtlasExplorer.defaultSlots`). A signal cannot be in
  two slots: it is disabled in the other drop-downs, and `assignSlot` never duplicates one.
- **Summary row, always visible, one line.** It shows a chip for every signal with its current value: "Recent funding
  25%" for a weighted signal (its effective share), "New CMO / VP Marketing +8 pts" for a bonus, "Layoffs −10 pts"
  for the penalty (`AtlasExplorer.signalChips`). Chips that differ from the published value are highlighted, including
  custom weights from the iframe URL. Clicking a chip shows that signal in the active slot (the last slot touched), or
  activates the slot that already shows it. When the chips do not fit, the row scrolls sideways and does not wrap.
- **Total:** "Weights total" counts every weighted signal, in a slot or not (`AtlasExplorer.weightedTotal`). Event
  bonuses and penalties are points ("10 → −10 pts") and never count in it.
- **Layout:** below 1024px the score types go on top; below 640px the slots are 2 × 2 and the summary row still
  scrolls sideways. It has no
company list; the full page at the plain `/exec` URL stays as it is.

- **Apply** sends `{ type: "atlas-signals-weights", v: 1, action: "apply", score, rules_version, weights }` with
  `window.top.postMessage`, only to the origin of `ATLAS_BASE_URL`, never `*`. **Reset** sends `action: "reset"`.
  The panel also sends `action: "resize"` with its content height (and its own frame height), so the Atlas sizes
  the iframe to fit, with no inner scrollbar.
- **Atlas checks** (`src/lib/signals-custom.ts`):
  - the sender's origin is an Apps Script sandbox origin (`https://n-…-script.googleusercontent.com`);
  - the message comes from the page's own iframe;
  - the payload is valid for the live batch's rules: known score type, the same rules version, whole-number
    weights from 0 to 100 for that type's groups only, total above 0.
- **Atlas rescoring:** the browser rescores every company with the shared core, from the inputs stored with the
  live batch (`signal_inputs`), and shows the official score and rank change beside each custom one. The weights go
  into the URL (`?score=…&w=id:40,…`), so a custom view can be shared.
- **What the Atlas passes in the iframe URL:**
  - `custom=1|0`: whether the live batch has stored inputs. With 0, the panel shows "Custom weights are available
    from the next release".
  - `rv`: the Atlas's rules version. If it differs from the published release's version, the panel waits for the
    Atlas to show the latest release.
  - `score` and `w`: a shared view's starting weights, validated again on the server.
- **Tested:** postMessage from the deployed HtmlService frame to the embedding page works. Our page sits 3 frames
  deep (Atlas → script.google.com → googleusercontent.com → user frame), and `window.top.postMessage` reaches the
  Atlas with a real origin, because Google's sandbox includes `allow-same-origin`.

The panel posts to the Atlas origins only: `ATLAS_BASE_URL` (Script Property, optional, default
`https://www.israelstartupatlas.com`) first, then `https://www.israelstartupatlas.com`, `https://israelstartupatlas.com`
and `https://israel-startup-atlas.vercel.app` (`ATLAS_ORIGINS` in `lib/explorer.js`). The browser delivers a message
only to the page whose origin matches; messages to any other origin, such as a Vercel preview URL, are dropped.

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
  src/Panel.html          the control panel embedded on the Atlas /signals page (?view=panel)
  src/Shared.js           generated: release + explorer code for the server
  src/ScoringBundle.html  generated: classify + scoring + explorer code for the browser
```
After changing anything in `sheets/src/core/` or `sheets/webapp/lib/`, run `npm run webapp:build`, then
`npm test` (a test fails if the generated files are out of date).

Local preview from an Atlas source export:
```
node sheets/webapp/preview.cjs <source.json> <output-folder>
```
It writes `index.html`, `rules.html`, `panel.html` and `panel-frame.html` (the panel at the Atlas column width), which open in a browser.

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
   `https://www.israelstartupatlas.com`).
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
Any change under `sheets/webapp/src` (for example the control panel) needs a new deployment version:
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
