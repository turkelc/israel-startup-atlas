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
on phones). It has a **fixed height**, 160px on a desktop: changing a tab or a signal never resizes it.
- **Score tabs:** Growth, Digital Advertising, Cloud Infrastructure and Recruitment, with their full names.
- **The profile's line** under the tabs changes with the tab, e.g. "Find companies that just raised and are scaling
  fast.". It uses the Atlas subtitle's style. The texts live only in `AtlasExplorer.PROFILE_LINES`, keyed by score
  type: a new profile must add its line there (a test checks every default profile). A profile without a line shows
  none.
- **Cards note**, fixed on every tab under the cards: "Every signal counts. Weights always total 100%; event signals add or subtract points."
  (`CARDS_NOTE`).
- **Five cards in one row.** Each card has a light frame; there are no nested boxes and no active state.
  - **Four fixed cards:** the selected score's four weighted signals with the highest published weight
    (`AtlasExplorer.topSignals`). Each shows the signal name, a slider and one value.
  - **Fifth card, labelled "More signals (N)":** N is the number of the profile's signals that are not on the fixed
    cards, weighted and event (`moreCount`). Its heading is a native drop-down of those signals, in two groups,
    "Weighted signals" and "Event bonuses & penalties" (`panelCards`).
    - Before a choice, the card has a dashed border and no slider, and the drop-down reads "Choose one to adjust".
    - After a choice, the border is normal, and the signal's slider and value appear as on the other cards.
    - A signal whose weight was changed is marked in the list, e.g. "Layoffs (penalty) (changed)".
    - When the panel opens with custom weights from the iframe URL, the card shows the first changed signal (`firstExtra`).
- **Values:** only the effective share ("38%") or the points ("+8 pts", "−10 pts"). A weight above 0 whose share
  rounds to 0 shows "<1%"; only a weight set to 0 shows "0%". A card whose weight was moved
  shows its published value in small grey, "(was 40%)" (`cardValues`). Other shares move with it but show no
  "(was …)". There is no total on the panel; an all-zero weighting cannot be applied.
- **Slider ranges:** weighted signals 0–100 (relative weights); event bonuses and penalties 0–30 points, the
  published rules' cap (`EVENT_MAX_POINTS` = `AtlasScoring.MAX_EVENT_POINTS`). A shared link or panel message with
  an event value above 30 is clamped to 30, not rejected (`panelInit`, and `cleanWeights` on the Atlas).
- **Apply weights** on the right, with a small **Reset** link under it.
- **Phones (below 640px):** the four cards are 2 × 2, the "More signals" label and card are full width, and the tabs are 2 × 2. It has no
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
