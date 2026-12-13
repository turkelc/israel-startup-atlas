/**
 * Menu: Publish approved release. The only writer of the Release tab, which GitHub Actions reads (read-only)
 * and imports into the Atlas database. Gates: QA passed, Atlas data and Active rules unchanged since the batch,
 * the recomputed batch matches the Processed Signals tab, and an explicit approval in the dialog.
 * Briefs are included only when approved in the Review Queue, valid, and built from the same facts.
 *
 * Layout: A1 title · row 2 manifest header · manifest A3:B(2+keys) · rows header on RELEASE_ROWS_HEADER_ROW.
 * Every value cell is plain text so Sheets never turns a date, id or checksum into a number.
 */
var RELEASE_ROWS_HEADER_ROW = 21;
var RELEASE_ROWS_HEADER = ["kind", "key", "company_id", "json"];
var CELL_LIMIT_ = 49000;

function publishRelease() {
  var ui = SpreadsheetApp.getUi();
  var status = getState_("BATCH_STATUS");
  if (status !== "qa_passed") { ui.alert("The current batch status is '" + status + "'. Only a batch that passed QA can be released. Run Recalculate scores or Run QA."); return; }
  var cur = currentBatch_();
  var qa = runQaChecks_(cur.src, cur.rules, cur.batchId);
  if (!qa.ok) { setBatchStatus_("qa_failed"); ui.alert("QA failed:\n- " + qa.failed.join("\n- ")); return; }
  var mismatch = compareWithProcessed_(cur.batch);
  if (mismatch) { ui.alert("The recomputed batch does not match 'Processed Signals' (" + mismatch + "). Run Recalculate scores again."); return; }

  var events = AtlasEvents.buildEvents(cur.src, cur.batch);
  var briefs = approvedBriefs_(cur);
  var tiers = { 1: 0, 2: 0, 3: 0 };
  cur.batch.companies.forEach(function (c) { Object.keys(c.scores).forEach(function (k) { if (c.scores[k].tier) tiers[c.scores[k].tier]++; }); });
  var answer = ui.alert("Approve and publish release",
    "Batch " + cur.batchId + " (rules " + cur.rules.version + ")\n" +
    cur.batch.companies.length + " companies, " + events.length + " events, " + briefs.included.length + " approved brief(s)" +
    (briefs.skipped.length ? " (" + briefs.skipped.length + " approved brief(s) left out: " + briefs.skipped.slice(0, 3).join("; ") + ")" : "") + "\n" +
    "Tier assignments: Tier 1 " + tiers[1] + ", Tier 2 " + tiers[2] + ", Tier 3 " + tiers[3] + "\n" +
    "Atlas data as of " + cur.batch.jobs_as_of + "\n\n" +
    "Approving writes the Release tab. The Atlas changes only when the import workflow runs. Approve?", ui.ButtonSet.YES_NO);
  if (answer !== ui.Button.YES) return;

  withLock_("publish_release", function () {
    var rows = AtlasRelease.buildRows(cur.batch, events, briefs.included);
    var tooLong = rows.filter(function (r) { return r[3].length > CELL_LIMIT_; });
    if (tooLong.length) throw new Error(tooLong.length + " release row(s) exceed the cell size limit, e.g. " + tooLong[0][0] + " " + tooLong[0][1] + " company " + tooLong[0][2]);
    var checksum = sha256Hex_(AtlasRelease.releaseText(rows));
    var approvedAt = nowIso_();
    var manifest = AtlasRelease.manifest({
      format_version: AtlasRelease.FORMAT_VERSION, batch_id: cur.batchId, rules_version: cur.rules.version,
      prompt_version: AtlasBriefs.PROMPT_VERSION, processed_at: approvedAt, batch_date: cur.batch.batch_date,
      jobs_as_of: cur.batch.jobs_as_of, source_data_as_of: cur.src.data_as_of.funding_updated_at || "", source_hash: cur.src.hash,
      population_size: cur.batch.population_size, approval_status: "approved", approved_at: approvedAt,
      validation_status: "passed", record_count: rows.length, checksum: checksum, rules_json: JSON.stringify(cur.rules),
    });
    if (manifest[manifest.length - 1][1].length > CELL_LIMIT_) throw new Error("rules_json exceeds the cell size limit");

    var sh = sheet_(TABS.release);
    var lastRow = Math.max(sh.getLastRow(), RELEASE_ROWS_HEADER_ROW);
    sh.getRange(3, 1, lastRow - 2, 4).clearContent();
    sh.getRange(3, 1, manifest.length, 2).setNumberFormat("@").setValues(manifest.map(function (m) { return [m[0], String(m[1])]; }));
    sh.getRange(RELEASE_ROWS_HEADER_ROW, 1, 1, 4).setValues([RELEASE_ROWS_HEADER]).setFontWeight("bold");
    if (rows.length) sh.getRange(RELEASE_ROWS_HEADER_ROW + 1, 1, rows.length, 4).setNumberFormat("@")
      .setValues(rows.map(function (r) { return [r[0], r[1], String(r[2]), r[3]]; }));
    var ss = SpreadsheetApp.getActive();
    ss.setNamedRange("RELEASE_MANIFEST", sh.getRange(3, 1, manifest.length, 2));
    ss.setNamedRange("RELEASE_ROWS", sh.getRange(RELEASE_ROWS_HEADER_ROW + 1, 1, Math.max(1, rows.length), 4));
    SpreadsheetApp.flush();

    // Read back and verify the checksum, so what GitHub Actions reads is exactly what was approved.
    var back = rows.length ? sh.getRange(RELEASE_ROWS_HEADER_ROW + 1, 1, rows.length, 4).getValues() : [];
    if (sha256Hex_(AtlasRelease.releaseText(back)) !== checksum) throw new Error("Checksum mismatch after writing the Release tab. Nothing should be imported; run Publish again.");
    setBatchStatus_("released");
    setOverview_("Released batch", cur.batchId + " at " + approvedAt);
    toast_("Release " + cur.batchId + " written (" + rows.length + " rows). Run the 'Import Growth Signals' workflow to update the Atlas.");
    return { rows: rows.length, details: cur.batchId + " checksum " + checksum.slice(0, 12) + ", " + briefs.included.length + " briefs" };
  });
}

/** Growth scores and tiers of the recomputed batch must equal the Processed Signals tab. Returns a problem or null. */
function compareWithProcessed_(batch) {
  var sh = sheet_(TABS.processed);
  var n = Math.max(0, sh.getLastRow() - 1);
  var rows = n ? sh.getRange(2, 1, n, LAYOUT.processedHeader.length).getValues() : [];
  var H = {};
  LAYOUT.processedHeader.forEach(function (h, i) { H[h] = i; });
  if (rows.length !== batch.companies.length) return rows.length + " rows vs " + batch.companies.length + " companies";
  var byId = {};
  rows.forEach(function (r) { byId[r[H.company_id]] = r; });
  var pairs = [["growth", "growth_score", null], ["gtm_digital_advertising", "digital_ads_score", "digital_ads_tier"],
    ["gtm_cloud_infrastructure", "cloud_score", "cloud_tier"], ["gtm_recruitment", "recruitment_score", "recruitment_tier"]];
  for (var i = 0; i < batch.companies.length; i++) {
    var c = batch.companies[i], r = byId[c.company_id];
    if (!r) return "company " + c.company_id + " missing";
    for (var j = 0; j < pairs.length; j++) {
      var s = c.scores[pairs[j][0]];
      if (fmtScore_(s.score) !== r[H[pairs[j][1]]]) return c.slug + " " + pairs[j][0] + " " + s.score + " vs " + r[H[pairs[j][1]]];
      if (pairs[j][2] && fmtTier_(s.tier) !== r[H[pairs[j][2]]]) return c.slug + " " + pairs[j][0] + " tier";
    }
  }
  return null;
}

/** Approved, valid briefs whose facts still match the batch. */
function approvedBriefs_(cur) {
  var rq = sheet_(TABS.review);
  var n = Math.max(0, rq.getLastRow() - 1);
  var approved = {};
  (n ? rq.getRange(2, 1, n, LAYOUT.reviewHeader.length).getValues() : []).forEach(function (r) {
    if (r[2] === "brief" && r[5] === "Approved") approved[r[7]] = true;
  });
  var rows = briefRows_();
  var included = [], skipped = [];
  cur.batch.companies.forEach(function (c) {
    var facts = AtlasBriefs.buildFacts(c, cur.batch, cur.rules.labels);
    var hash = sha256Hex_(AtlasBriefs.factsKey(facts, cur.rules.version));
    var row = rows[hash];
    if (row && approved[hash]) {
      var brief;
      try { brief = JSON.parse(row.brief_json); } catch (e) { skipped.push(c.name + ": unreadable"); return; }
      var v = AtlasBriefs.validateBrief(brief, facts, c);
      if (!v.ok) { skipped.push(c.name + ": " + v.errors[0]); return; }
      included.push({ company_id: c.company_id, brief: brief, facts: facts, facts_hash: hash, prompt_version: row.prompt_version, model: row.model,
        generated_at: row.generated_at instanceof Date ? row.generated_at.toISOString() : String(row.generated_at) });
    }
  });
  Object.keys(approved).forEach(function (h) {
    if (!included.some(function (b) { return b.facts_hash === h; }) && rows[h] && !skipped.some(function (s) { return s.indexOf(rows[h].name + ":") === 0; })) {
      skipped.push(rows[h].name + ": facts changed since the brief");
    }
  });
  return { included: included, skipped: skipped };
}

/** Admin: which batch the site shows. Marks the released batch as imported once the Atlas reports it. */
function checkLiveBatch() {
  var base = prop_("ATLAS_API_BASE", DEFAULT_ATLAS_API_BASE).replace(/\/$/, "");
  var res = UrlFetchApp.fetch(base + "/api/signals/status", { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error("Atlas status returned HTTP " + res.getResponseCode());
  var live = JSON.parse(res.getContentText()).live_batch_id || "none";
  setOverview_("Live batch on Atlas", live + " (checked " + nowIso_() + ")");
  if (live === getState_("BATCH_ID") && getState_("BATCH_STATUS") === "released") setBatchStatus_("imported");
  log_("check_live_batch", "ok", null, 0, live);
  toast_("Live batch on Atlas: " + live);
}
