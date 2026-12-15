/**
 * Refresh, recalculate, simulate, QA, and the run log.
 * Batch status flow: processing → qa_passed | qa_failed → approved → released → imported (Release / Atlas).
 */
var SUPPORTED_SCHEMA_VERSION = 1;

function fetchSource_() {
  var base = prop_("ATLAS_API_BASE", DEFAULT_ATLAS_API_BASE).replace(/\/$/, "");
  var res = UrlFetchApp.fetch(base + "/api/signals/source", { muteHttpExceptions: true, headers: { Accept: "application/json" } });
  if (res.getResponseCode() !== 200) throw new Error("Atlas API returned HTTP " + res.getResponseCode() + ": " + res.getContentText().slice(0, 300));
  var src = JSON.parse(res.getContentText());
  if (src.schema_version !== SUPPORTED_SCHEMA_VERSION) throw new Error("Unsupported source schema_version " + src.schema_version + " (expected " + SUPPORTED_SCHEMA_VERSION + ")");
  if (src.companies.length !== src.counts.companies || src.rounds.length !== src.counts.rounds || src.jobs.length !== src.counts.jobs) {
    throw new Error("Source is incomplete: counts do not match the lists");
  }
  return src;
}

/** Menu: Refresh source data. Shows what Atlas currently holds; changes no scores. */
function refreshSource() {
  withLock_("refresh_source", function () {
    var src = fetchSource_();
    recordSource_(src);
    toast_("Source: " + src.counts.companies + " companies, " + src.counts.rounds + " rounds, " + src.counts.jobs + " jobs.");
    return { rows: src.counts.companies, details: "hash " + src.hash.slice(0, 12) + ", jobs as of " + src.data_as_of.jobs_synced_at };
  });
}

function recordSource_(src) {
  setOverview_("Last source refresh", nowIso_());
  setOverview_("Source data as of (jobs)", src.data_as_of.jobs_synced_at || "unknown");
  setOverview_("Source data as of (funding)", src.data_as_of.funding_updated_at || "unknown");
  setOverview_("Companies in source", src.counts.companies + " companies, " + src.counts.rounds + " rounds, " + src.counts.jobs + " jobs" + (src.archive_available ? "" : " (job archive not available: coverage unknown)"));
  setOverview_("Source hash", src.hash);
}

/** Menu: Recalculate scores. Fetches the source, scores it with the Active rules, writes a new batch, runs QA. */
function recalculateScores() {
  withLock_("recalculate", function () {
    var src = fetchSource_();
    recordSource_(src);
    var rules = readRules_("active");
    var check = AtlasScoring.validateRules(rules);
    if (!check.ok) throw new Error("Active rules are invalid:\n- " + check.errors.join("\n- "));

    // Company events approved in the Review Queue are fixed for this batch (currentBatch_ and the release use the same set).
    var approved = approvedEvents_();
    var batch = AtlasScoring.scoreBatch(src, rules, { asOf: src.generated_at, approvedEvents: approved });
    var batchId = "B-" + Utilities.formatDate(new Date(), "UTC", "yyyyMMdd-HHmmss") + "-" + rules.version;
    writeProcessed_(batchId, batch);
    setState_("BATCH_ID", batchId);
    setState_("BATCH_SOURCE_HASH", src.hash);
    setState_("BATCH_AS_OF", src.generated_at);
    setState_("BATCH_JOBS_AS_OF", src.data_as_of.jobs_synced_at || src.generated_at);
    setState_("BATCH_APPROVED_EVENTS", JSON.stringify(Object.keys(approved).map(Number).sort(function (a, b) { return a - b; })));
    setState_("BATCH_STATUS", "processing");
    setOverview_("Current batch", batchId);
    setOverview_("Batch rules version", rules.version);
    setOverview_("Classification coverage", batch.classification.coverage === null ? "n/a" :
      Math.round(batch.classification.coverage * 1000) / 10 + "% of " + batch.classification.jobs + " jobs (" + batch.classification.excluded + " non-job titles excluded)");
    queueUnclassified_(src, rules, batchId);
    queueCompanyEvents_(src);

    var qa = runQaChecks_(src, rules, batchId);
    setBatchStatus_(qa.ok ? "qa_passed" : "qa_failed");
    toast_("Batch " + batchId + ": QA " + (qa.ok ? "passed" : "FAILED"));
    return { rows: batch.companies.length, details: batchId + " | QA " + (qa.ok ? "passed" : "failed: " + qa.failed.join("; ")) };
  });
}

function setBatchStatus_(status) {
  setState_("BATCH_STATUS", status);
  setOverview_("Batch status", status);
}

function fmtTier_(t) { return t === null || t === undefined ? "" : t; }
function fmtScore_(s) { return s === null || s === undefined ? "" : s; }

function writeProcessed_(batchId, batch) {
  var sh = sheet_(TABS.processed);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, LAYOUT.processedHeader.length).clearContent();
  var rows = batch.companies.map(function (c) {
    var s = c.scores, h = c.inputs.hiring, lr = c.inputs.last_round;
    return [
      batchId, batch.rules_version, batch.batch_date, batch.population_size, c.company_id, c.slug, asText_(c.name), c.inputs.status,
      c.inputs.coverage_state, s.growth.confidence, fmtScore_(s.growth.score), s.growth.coverage,
      fmtScore_(s.gtm_digital_advertising.score), fmtTier_(s.gtm_digital_advertising.tier),
      fmtScore_(s.gtm_cloud_infrastructure.score), fmtTier_(s.gtm_cloud_infrastructure.tier),
      fmtScore_(s.gtm_recruitment.score), fmtTier_(s.gtm_recruitment.tier),
      c.inputs.has_hiring_data ? h.jobs : "",
      Object.keys(h.by_function).map(function (k) { return k + " " + h.by_function[k]; }).join(", "),
      h.countries.map(function (x) { return x.country + " " + x.jobs; }).join(", "),
      asText_(c.inputs.exec_roles.map(function (r) { return r.title; }).join(" | ")),
      lr ? lr.type + " " + lr.date + (lr.amount_usd ? " $" + Math.round(lr.amount_usd / 1e6) + "M" : "") : "",
      cellJson_(s), cellJson_(c.inputs), s.growth.coverage_label,
    ];
  });
  if (rows.length) sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
}

/** Distinct unclassified titles (most frequent first) go to the Review Queue, so rules can be improved. */
function queueUnclassified_(src, rules, batchId) {
  var results = AtlasClassify.classifyJobs(src.jobs, rules.classification);
  var counts = {};
  results.forEach(function (r, i) { if (!r.excluded && r.function === AtlasClassify.OTHER) { var t = src.jobs[i].title.trim(); counts[t] = (counts[t] || 0) + 1; } });
  var titles = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); }).slice(0, 50);
  var rq = sheet_(TABS.review);
  var existing = rq.getLastRow() > 1 ? rq.getRange(2, 1, rq.getLastRow() - 1, 4).getValues() : [];
  var known = {};
  existing.forEach(function (r) { if (r[2] === "classification") known[r[3]] = true; });
  var add = titles.filter(function (t) { return !known[t]; }).map(function (t, i) {
    return ["C-" + batchId + "-" + i, nowIso_(), "classification", asText_(t), "Unclassified title (" + counts[t] + " jobs): add or adjust a rule", "Pending", "", ""];
  });
  if (add.length) rq.getRange(rq.getLastRow() + 1, 1, add.length, add[0].length).setValues(add);
}

/** Menu: Run simulation. Scores the same source with Active and Draft rules and lists what would change. */
function runSimulation() {
  withLock_("simulate", function () {
    var src = fetchSource_();
    var active = readRules_("active");
    var draft = readRules_("draft");
    var sc = sheet_(TABS.scoring);
    var check = AtlasScoring.validateRules(draft);
    sc.getRange(LAYOUT.scoring.checkCell).setValue(check.ok ? "PASSED " + nowIso_() : "FAILED: " + check.errors.join("; "));
    var sim = sheet_(TABS.simulator);
    if (sim.getLastRow() > 4) sim.getRange(5, 1, sim.getLastRow() - 4, LAYOUT.simulatorHeader.length).clearContent();
    if (!check.ok) {
      sim.getRange("A1").setValue("Draft has errors; nothing simulated. " + check.errors.join("; "));
      return { details: "draft invalid" };
    }
    var opts = { approvedEvents: approvedEvents_() };
    var cmp = AtlasScoring.compareBatches(AtlasScoring.scoreBatch(src, active, opts), AtlasScoring.scoreBatch(src, draft, opts));
    var rows = cmp.tier_changes.concat(cmp.rows.filter(function (r) { return !r.tier_changed && r.delta; }))
      .map(function (r) {
        return [r.score_type, r.name, fmtScore_(r.active_score), fmtScore_(r.draft_score), r.delta === null ? "" : r.delta,
          r.active_rank || "", r.draft_rank || "", fmtTier_(r.active_tier), fmtTier_(r.draft_tier), r.tier_changed];
      });
    sim.getRange("A1").setValue("Draft vs Active (" + active.version + ") on source " + src.hash.slice(0, 12) + ", " + nowIso_() + ". Nothing here changes production results.");
    sim.getRange("A2").setValue(cmp.tier_changes.length + " tier change(s); " + rows.length + " row(s) with a change. Tier changes first.");
    if (rows.length) sim.getRange(5, 1, rows.length, rows[0].length).setValues(rows);
    SpreadsheetApp.getActive().setActiveSheet(sim);
    return { rows: rows.length, details: cmp.tier_changes.length + " tier changes" };
  });
}

/** Menu: Run QA on the current batch. */
function runQa() {
  withLock_("qa", function () {
    var batchId = getState_("BATCH_ID");
    if (!batchId) throw new Error("No batch yet: run Recalculate scores first.");
    var src = fetchSource_();
    var qa = runQaChecks_(src, readRules_("active"), batchId);
    setBatchStatus_(qa.ok ? "qa_passed" : "qa_failed");
    return { details: qa.ok ? "passed" : "failed: " + qa.failed.join("; ") };
  });
}

/**
 * Hard checks (any failure blocks a release). Each result is logged.
 * The source may have changed since the batch was computed: then the batch is stale and fails.
 */
function runQaChecks_(src, rules, batchId) {
  var checks = [];
  function check(name, ok, detail) { checks.push({ name: name, ok: !!ok, detail: detail || "" }); }

  var sh = sheet_(TABS.processed);
  var n = Math.max(0, sh.getLastRow() - 1);
  var rows = n ? sh.getRange(2, 1, n, LAYOUT.processedHeader.length).getValues() : [];
  var H = {};
  LAYOUT.processedHeader.forEach(function (h, i) { H[h] = i; });

  var rulesCheck = AtlasScoring.validateRules(rules);
  check("active rules valid", rulesCheck.ok, rulesCheck.errors.join("; "));
  check("batch rows present", rows.length > 0, rows.length + " rows");
  check("every row has batch id and rules version", rows.every(function (r) { return r[H.batch_id] === batchId && r[H.rules_version] === rules.version; }));
  check("source unchanged since the batch", getState_("BATCH_SOURCE_HASH") === src.hash, "batch " + String(getState_("BATCH_SOURCE_HASH")).slice(0, 12) + " vs now " + src.hash.slice(0, 12));
  var expected = src.companies.filter(function (c) { return c.status !== "Shut Down"; }).length;
  check("one row per company in the source", rows.length === expected, rows.length + " vs " + expected);
  var visible = {};
  src.companies.forEach(function (c) { visible[c.id] = true; });
  check("no hidden or unknown company", rows.every(function (r) { return visible[r[H.company_id]]; }));
  var seen = {}, dup = false;
  rows.forEach(function (r) { if (seen[r[H.company_id]]) dup = true; seen[r[H.company_id]] = true; });
  check("no duplicate company", !dup);

  var P = rules.params;
  var scoreCols = ["growth_score", "digital_ads_score", "cloud_score", "recruitment_score"];
  check("scores between 0 and 100", rows.every(function (r) { return scoreCols.every(function (k) { var v = r[H[k]]; return v === "" || (typeof v === "number" && v >= 0 && v <= 100); }); }));
  var tierPairs = [["digital_ads_score", "digital_ads_tier"], ["cloud_score", "cloud_tier"], ["recruitment_score", "recruitment_tier"]];
  var badTier = [];
  rows.forEach(function (r) {
    tierPairs.forEach(function (p) {
      var s = r[H[p[0]]], t = r[H[p[1]]];
      if (t === "") return;
      var min = t === 1 ? P.tier1_min : t === 2 ? P.tier2_min : P.tier3_min;
      // Tier 2 may also hold a score at or above tier1_min when the Tier 1 evidence rule was not met.
      var max = t === 1 || t === 2 ? 100 : P.tier2_min;
      var ok = typeof s === "number" && s >= min && (t === 3 ? s < max : s <= max);
      if (!ok) badTier.push(r[H.slug] + " " + p[1] + "=" + t + " score " + s);
    });
    if ((r[H.status] === "Acquired" || r[H.status] === "Public") && tierPairs.some(function (p) { return r[H[p[1]]] !== ""; })) badTier.push(r[H.slug] + " is " + r[H.status] + " but has a tier");
  });
  check("tiers consistent with thresholds", badTier.length === 0, badTier.slice(0, 5).join("; "));

  // Duplicates in the source data: each suspect goes to the Review Queue; "Approved" there means "not a duplicate".
  var suspects = AtlasDedupe.roundSuspects(src.rounds).concat(AtlasDedupe.jobSuspects(src.jobs));
  var open = queueDuplicateSuspects_(suspects, src);
  check("no suspected duplicate rounds or postings", open.length === 0,
    open.length ? open.length + " in the Review Queue: " + open.slice(0, 5).map(function (x) { return x.item_id; }).join("; ") : "");

  var failed = checks.filter(function (c) { return !c.ok; }).map(function (c) { return c.name + (c.detail ? " (" + c.detail + ")" : ""); });
  var summary = (failed.length ? "FAILED " : "PASSED ") + (checks.length - failed.length) + "/" + checks.length + " checks, " + nowIso_();
  setOverview_("Last QA result", summary);
  log_("qa_checks", failed.length ? "failed" : "ok", checks.length, 0, checks.map(function (c) { return (c.ok ? "✓ " : "✗ ") + c.name + (c.detail ? " (" + c.detail + ")" : ""); }).join(" | "));
  return { ok: failed.length === 0, failed: failed, checks: checks };
}

/**
 * Adds each new duplicate suspect to the Review Queue as Pending and returns the suspects not yet marked
 * "Approved" (= reviewed, not a duplicate). Rejected or Pending ones keep the QA failing until the data is fixed.
 */
function queueDuplicateSuspects_(suspects, src) {
  if (!suspects.length) return [];
  var rq = sheet_(TABS.review);
  var H = LAYOUT.reviewHeader;
  var n = Math.max(0, rq.getLastRow() - 1);
  var status = {};
  (n ? rq.getRange(2, 1, n, H.length).getValues() : []).forEach(function (r) { status[String(r[0])] = String(r[H.indexOf("status")]); });
  var names = {};
  src.companies.forEach(function (c) { names[c.id] = c.name; });
  var describe = function (x) {
    return x.round_type !== undefined
      ? "#" + x.id + " " + x.round_type + " " + AtlasReport.usd(x.amount_usd) + " " + x.announced_date + (x.source_url ? " " + x.source_url : "")
      : "#" + x.id + " " + x.title + " (" + x.location + ", " + x.source + ") " + x.apply_url;
  };
  var now = nowIso_();
  var rows = suspects.filter(function (x) { return !status[x.item_id]; }).map(function (x) {
    var type = x.item_id.indexOf("duplicate_round:") === 0 ? "duplicate_round" : "duplicate_job";
    var row = H.map(function () { return ""; });
    row[H.indexOf("item_id")] = x.item_id;
    row[H.indexOf("created_at")] = now;
    row[H.indexOf("type")] = type;
    row[H.indexOf("subject")] = (names[x.company_id] || "company " + x.company_id) + ": possible duplicate";
    row[H.indexOf("reason")] = x.reason + ". " + describe(x.a) + " | " + describe(x.b) + ". Approve if they are different; otherwise fix the data in the Atlas.";
    row[H.indexOf("status")] = "Pending";
    row[H.indexOf("ref")] = JSON.stringify({ a: x.a.id, b: x.b.id });
    return row.map(asText_);
  });
  if (rows.length) rq.getRange(rq.getLastRow() + 1, 1, rows.length, H.length).setValues(rows);
  return suspects.filter(function (x) { return status[x.item_id] !== "Approved"; });
}

/**
 * Company events the Atlas could not verify word for word (needs_review) go to the Review Queue as Pending, once.
 * The queue is optional: nothing waits for it and QA never checks it. Approve one only when its source states it;
 * it then counts in the next batch and reaches the Atlas with the next release, marked "approved in review".
 * Unreviewed ones expire in the Atlas after 14 days.
 */
function queueCompanyEvents_(src) {
  var pending = (src.company_events || []).filter(function (e) { return e.status === "needs_review"; });
  if (!pending.length) return 0;
  var rq = sheet_(TABS.review);
  var H = LAYOUT.reviewHeader;
  var n = Math.max(0, rq.getLastRow() - 1);
  var known = {};
  (n ? rq.getRange(2, 1, n, 1).getValues() : []).forEach(function (r) { known[String(r[0])] = true; });
  var names = {};
  src.companies.forEach(function (c) { names[c.id] = c.name; });
  var now = nowIso_();
  var rows = pending.filter(function (e) { return !known["company_event:" + e.id]; }).map(function (e) {
    var row = H.map(function () { return ""; });
    row[H.indexOf("item_id")] = "company_event:" + e.id;
    row[H.indexOf("created_at")] = now;
    row[H.indexOf("type")] = "company_event";
    row[H.indexOf("subject")] = (names[e.company_id] || "company " + e.company_id) + ": " + e.text + " (" + e.event_date + ")";
    row[H.indexOf("reason")] = "Not found word for word in a source yet. Approve only if the article states it: " +
      (e.sources || []).map(function (x) { return x.url; }).slice(0, 3).join(" | ");
    row[H.indexOf("status")] = "Pending";
    row[H.indexOf("ref")] = String(e.id);
    return row.map(asText_);
  });
  if (rows.length) rq.getRange(rq.getLastRow() + 1, 1, rows.length, H.length).setValues(rows);
  return rows.length;
}

/** { atlas event id: true } for company events marked Approved in the Review Queue. */
function approvedEvents_() {
  var rq = SpreadsheetApp.getActive().getSheetByName(TABS.review);
  var out = {};
  if (!rq || rq.getLastRow() < 2) return out;
  var H = LAYOUT.reviewHeader;
  rq.getRange(2, 1, rq.getLastRow() - 1, H.length).getValues().forEach(function (r) {
    if (String(r[H.indexOf("type")]) === "company_event" && String(r[H.indexOf("status")]) === "Approved") {
      var id = Number(r[H.indexOf("ref")]);
      if (id > 0) out[id] = true;
    }
  });
  return out;
}

/** The approvals the current batch was scored with (stored by Recalculate scores). */
function batchApprovedEvents_() {
  var out = {};
  try {
    JSON.parse(getState_("BATCH_APPROVED_EVENTS") || "[]").forEach(function (id) { out[id] = true; });
  } catch (e) { /* no approvals stored */ }
  return out;
}

function openReviewQueue() {
  SpreadsheetApp.getActive().setActiveSheet(sheet_(TABS.review));
}

/** Daily trigger: refresh and recalculate (with QA). Approval and release stay manual. */
function dailyRefresh() {
  recalculateScores();
}

function installDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "dailyRefresh") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("dailyRefresh").timeBased().everyDays(1).atHour(7).inTimezone("Asia/Jerusalem").create();
  log_("install_trigger", "ok", null, 0, "dailyRefresh at 07:00 Asia/Jerusalem");
  toast_("Daily refresh installed (07:00 Israel time, after the nightly Atlas update).");
}

var RUN_ID_ = null;
function log_(action, status, rows, durationMs, details) {
  try {
    if (!RUN_ID_) RUN_ID_ = Utilities.getUuid().slice(0, 8);
    var sh = SpreadsheetApp.getActive().getSheetByName(TABS.logs);
    if (!sh) return;
    sh.appendRow([nowIso_(), RUN_ID_, action, status, rows === null || rows === undefined ? "" : rows, durationMs || 0, String(details || "").slice(0, 45000)]);
  } catch (e) {
    console.error("log failed: " + e);
  }
}

/**
 * Menu: Add accuracy sample. 100 distinct job titles, picked deterministically (by hash), go to the Review
 * Queue with the predicted function. Approve when it is right; when wrong, write the right function (or
 * "Excluded") in reviewer_note and Reject. "Measure classification accuracy" then scores Active and Draft rules.
 */
function addAccuracySample() {
  withLock_("accuracy_sample", function () {
    var src = fetchSource_();
    var rules = readRules_("active");
    var rq = sheet_(TABS.review);
    var existing = rq.getLastRow() > 1 ? rq.getRange(2, 3, rq.getLastRow() - 1, 2).getValues() : [];
    var known = {};
    existing.forEach(function (r) { if (r[0] === "accuracy") known[r[1]] = true; });
    var seen = {};
    var picks = src.jobs
      .map(function (j) { return { j: j, h: sha256Hex_(j.title.trim().toLowerCase()) }; })
      .sort(function (a, b) { return a.h < b.h ? -1 : a.h > b.h ? 1 : 0; })
      .filter(function (p) { var t = p.j.title.trim(); if (seen[t] || known[t]) return false; seen[t] = true; return true; })
      .slice(0, 100);
    var prepared = AtlasClassify.prepareRules(rules.classification);
    var rows = picks.map(function (p) {
      var r = AtlasClassify.classifyJob(p.j, prepared);
      var predicted = r.excluded ? "Excluded" : r.function;
      return ["A-" + p.h.slice(0, 10), nowIso_(), "accuracy", asText_(p.j.title.trim()),
        "Predicted: " + predicted + ". Approve if right; if wrong, put the right function (or Excluded) in reviewer_note and Reject.",
        "Pending", "", JSON.stringify({ department: p.j.department || null, predicted: predicted })];
    });
    if (rows.length) rq.getRange(rq.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
    toast_(rows.length + " titles added to the Review Queue for labeling.");
    return { rows: rows.length };
  });
}

/** Menu: Measure classification accuracy on the labeled sample, for Active and Draft rules. */
function measureAccuracy() {
  withLock_("accuracy_measure", function () {
    var rq = sheet_(TABS.review);
    var n = Math.max(0, rq.getLastRow() - 1);
    var sample = [], invalid = 0;
    var valid = {};
    AtlasDefaults.FUNCTIONS.forEach(function (f) { valid[f] = true; });
    valid.Excluded = true;
    valid[AtlasClassify.OTHER] = true;
    valid[AtlasClassify.EXEC] = true;
    (n ? rq.getRange(2, 1, n, LAYOUT.reviewHeader.length).getValues() : []).forEach(function (r) {
      if (r[2] !== "accuracy" || (r[5] !== "Approved" && r[5] !== "Rejected")) return;
      var ref = {};
      try { ref = JSON.parse(r[7]); } catch (e) { /* keep empty */ }
      var expected = r[5] === "Approved" ? ref.predicted : String(r[6]).trim();
      if (!valid[expected]) { invalid++; return; }
      sample.push({ title: r[3], department: ref.department || null, expected: expected });
    });
    if (!sample.length) throw new Error("No labeled accuracy rows yet (Approved, or Rejected with the right function in reviewer_note).");
    var active = AtlasClassify.accuracy(sample, readRules_("active").classification);
    var draft = AtlasClassify.accuracy(sample, readRules_("draft").classification);
    var pct = function (a) { return Math.round(a.accuracy * 1000) / 10 + "%"; };
    setOverview_("Classification accuracy (sample)", "Active " + pct(active) + ", Draft " + pct(draft) + " on " + sample.length + " labeled titles" + (invalid ? " (" + invalid + " ignored: unknown function in note)" : ""));
    return { rows: sample.length, details: "active " + pct(active) + ", draft " + pct(draft) + " | wrong (active): " +
      active.wrong.slice(0, 15).map(function (w) { return w.title + " → " + w.got + " (expected " + w.expected + ")"; }).join("; ") };
  });
}
