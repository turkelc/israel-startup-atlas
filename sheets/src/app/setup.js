/**
 * "Set up sheet": builds every tab from code, seeds the rules (Draft = Active = AtlasDefaults v1) and adds
 * data validation, named ranges, protection and conditional formatting. Safe to re-run: existing rule tabs are
 * kept (so analyst edits are never overwritten); missing tabs are created.
 */
var LAYOUT = {
  scoring: { versionCell: "B3", reasonCell: "B4", publishedCell: "B5", checkCell: "B6", headerRow: 8 },
  processedHeader: ["batch_id", "rules_version", "batch_date", "population_size", "company_id", "slug", "name", "status",
    "coverage_state", "confidence", "growth_score", "growth_coverage", "digital_ads_score", "digital_ads_tier",
    "cloud_score", "cloud_tier", "recruitment_score", "recruitment_tier", "open_jobs", "by_function", "countries",
    "exec_roles_open", "last_round", "scores_json", "inputs_json", "growth_data"],
  simulatorHeader: ["score_type", "company", "active_score", "draft_score", "delta", "active_rank", "draft_rank", "active_tier", "draft_tier", "tier_changed"],
  briefsHeader: ["batch_id", "company_id", "name", "brief_json", "facts_hash", "prompt_version", "model", "generated_at", "validation", "review_status"],
  reviewHeader: ["item_id", "created_at", "type", "subject", "reason", "status", "reviewer_note", "ref", "decided_at", "decision", "reply_text"],
  logsHeader: ["time", "run_id", "action", "status", "rows", "duration_ms", "details"],
  classificationHeader: ["Rule id", "Type", "Applies to", "Draft priority", "Draft pattern", "Draft target", "Draft on", "Active priority", "Active pattern", "Active target", "Active on", "Note"],
  productFitHeader: ["Score", "Group", "Label", "Draft signal", "Draft weight", "Active signal", "Active weight", "Rationale"],
  growthHeader: ["Growth group", "Label", "Draft signal", "Draft weight", "Active signal", "Active weight", "Rationale"],
  paramsHeader: ["Parameter", "Draft", "Active", "Min", "Max", "Description"],
};

var PARAM_META = {
  amount_lo: [0, 1e10, "Round amount (USD) that scores 0 on the log scale"],
  amount_hi: [1, 1e11, "Round amount (USD) that scores 1 on the log scale"],
  jobs_lo: [0, 10000, "Open jobs (weighted) that score 0"],
  jobs_hi: [1, 10000, "Open jobs (weighted) that score 1"],
  function_jobs_lo: [0, 10000, "Jobs in a function that score 0"],
  function_jobs_hi: [1, 10000, "Jobs in a function that score 1"],
  countries_lo: [0, 100, "Countries outside Israel that score 0"],
  countries_hi: [1, 100, "Countries outside Israel that score 1"],
  breadth_hi: [1, 10, "Functions hiring for full breadth"],
  half_life_months: [0.5, 60, "Funding recency halves every N months"],
  web_job_weight: [0, 1, "Weight of a job read from a career page (ATS jobs count 1)"],
  min_jobs_with_country: [0, 100, "International hiring needs at least this many jobs with a known country"],
  recent_posting_days: [1, 365, "A posting is recent within this many days"],
  recent_posting_share: [0, 1, "Share of the hiring group given to recent postings"],
  min_coverage_score: [0, 1, "Minimum share of weight with data to show a GTM score"],
  min_coverage_growth: [0, 1, "Minimum share of weight with data to show the Growth score (0.4 = funding alone)"],
  min_coverage_tier: [0, 1, "Minimum share of weight with data to assign a tier"],
  tier1_min: [0, 100, "Tier 1 from this GTM score"],
  tier2_min: [0, 100, "Tier 2 from this GTM score"],
  tier3_min: [0, 100, "Tier 3 from this GTM score"],
  tier1_min_groups: [1, 10, "Tier 1 needs this many signal groups with a positive value"],
  tier1_recent_days: [1, 1000, "…and one of them dated within this many days"],
  event_window_days: [1, 365, "A company event's points fade to 0 over this many days"],
};

var OVERVIEW_ROWS = [
  "Last source refresh", "Source data as of (jobs)", "Source data as of (funding)", "Companies in source", "Source hash",
  "Current batch", "Batch rules version", "Batch status", "Classification coverage", "Classification accuracy (sample)", "Last QA result", "Released batch",
  "Live batch on Atlas", "Active rules version", "Pending reviews",
];

function setupSheet() {
  var ss = SpreadsheetApp.getActive();
  var defaults = AtlasDefaults.rules();

  setupLists_(ss, defaults);
  setupScoringRules_(ss, defaults);
  setupProductFit_(ss, defaults);
  setupClassification_(ss, defaults);
  plainTab_(ss, TABS.simulator, LAYOUT.simulatorHeader, 4);
  plainTab_(ss, TABS.processed, LAYOUT.processedHeader, 1);
  plainTab_(ss, TABS.briefs, LAYOUT.briefsHeader, 1);
  setupReviewQueue_(ss);
  setupFormResponses_(ss);
  setupRelease_(ss);
  plainTab_(ss, TABS.logs, LAYOUT.logsHeader, 1);
  setupOverview_(ss);
  setupFormatting_(ss);
  setupProtection_(ss);

  var order = [TABS.overview, TABS.scoring, TABS.classification, TABS.productFit, TABS.simulator, TABS.processed, TABS.briefs, TABS.review, TABS.formResponses, TABS.release, TABS.logs, TABS.lists];
  order.forEach(function (name, i) { ss.setActiveSheet(ss.getSheetByName(name)); ss.moveActiveSheet(i + 1); });
  ss.getSheetByName(TABS.lists).hideSheet();
  var blank = ss.getSheetByName("Sheet1");
  if (blank && blank.getLastRow() === 0) ss.deleteSheet(blank);
  ss.setActiveSheet(ss.getSheetByName(TABS.overview));
  log_("setup", "ok", null, 0, "tabs, rules v1, validation, protection");
  toast_("Sheet set up. Next: Refresh source data.");
}

function getOrCreate_(ss, name) {
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function header_(sh, row, col, values) {
  sh.getRange(row, col, 1, values.length).setValues([values]).setFontWeight("bold").setBackground("#0B1F44").setFontColor("#FFFFFF");
}

function plainTab_(ss, name, header, headerRow) {
  var sh = getOrCreate_(ss, name);
  header_(sh, headerRow, 1, header);
  sh.setFrozenRows(headerRow);
  return sh;
}

function setupLists_(ss, d) {
  var sh = getOrCreate_(ss, TABS.lists);
  sh.clear();
  var cols = [
    ["Functions"].concat(d.functions),
    ["Rule types", "function", "exclude", "exec", "exec_exclude"],
    ["Applies to", "title", "department"],
    ["Targets"].concat(d.functions).concat(["C-level", "VP"]),
    ["Scores"].concat(Object.keys(d.groups)),
    ["Review status", "Pending", "Approved", "Rejected", "Resolved – fixed", "Resolved – no change"],
    ["Signals"].concat(AtlasScoring.KNOWN_SIGNALS),
  ];
  cols.forEach(function (c, i) {
    sh.getRange(1, i + 1, c.length, 1).setValues(c.map(function (v) { return [v]; }));
    ss.setNamedRange("LIST_" + c[0].toUpperCase().replace(/\W+/g, "_"), sh.getRange(2, i + 1, c.length - 1, 1));
  });
  sh.getRange(1, 1, 1, cols.length).setFontWeight("bold");
}

function setupScoringRules_(ss, d) {
  var exists = !!ss.getSheetByName(TABS.scoring);
  var sh = getOrCreate_(ss, TABS.scoring);
  var L = LAYOUT.scoring;
  if (!exists) {
    sh.getRange("A1").setValue("Growth Signals: scoring rules. Edit the Draft columns, check them in Score Simulator, then publish (menu).").setFontWeight("bold");
    sh.getRange("A3:B6").setValues([
      ["Active rules version", d.version], ["Draft change reason (required to publish)", ""],
      ["Last published", nowIso_()], ["Draft check", "not run"],
    ]);
    var keys = Object.keys(d.params);
    header_(sh, L.headerRow, 1, LAYOUT.paramsHeader);
    sh.getRange(L.headerRow + 1, 1, keys.length, 6).setValues(keys.map(function (k) {
      var m = PARAM_META[k] || (k.indexOf("stage:") === 0 ? [0, 1, "Stage value of " + k.slice(6) + " (0–1)"] : [null, null, ""]);
      return [k, d.params[k], d.params[k], m[0], m[1], m[2]];
    }));
    header_(sh, L.headerRow, 8, LAYOUT.growthHeader);
    var g = d.groups.growth;
    sh.getRange(L.headerRow + 1, 8, g.length, 7).setValues(g.map(function (x) { return [x.id, x.label, x.signal, x.weight, x.signal, x.weight, ""]; }));
    var totalRow = L.headerRow + 1 + g.length + 1;
    sh.getRange(totalRow, 8).setValue("Total (must be 100)").setFontWeight("bold");
    setGrowthTotals_(sh, totalRow);
    sh.setFrozenRows(L.headerRow);
    sh.autoResizeColumns(1, 14);
  } else {
    addEventDraftsScoring_(sh, d);
  }
  ss.setNamedRange("RULES_VERSION", sh.getRange(L.versionCell));
  ss.setNamedRange("DRAFT_REASON", sh.getRange(L.reasonCell));
  var n = paramRowCount_(sh);
  sh.getRange(L.headerRow + 1, 2, n, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireFormulaSatisfied("=AND(ISNUMBER(B" + (L.headerRow + 1) + "),OR(D" + (L.headerRow + 1) + "=\"\",B" + (L.headerRow + 1) + ">=D" + (L.headerRow + 1) + "),OR(E" + (L.headerRow + 1) + "=\"\",B" + (L.headerRow + 1) + "<=E" + (L.headerRow + 1) + "))")
      .setAllowInvalid(false).setHelpText("A number between Min and Max").build());
  var gN = growthRowCount_(sh);
  sh.getRange(L.headerRow + 1, 11, gN, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireNumberBetween(0, 100).setAllowInvalid(false).build());
}

/** Total weights of the growth table, without the event adjustments (they are outside the 100). */
function setGrowthTotals_(sh, totalRow) {
  var first = LAYOUT.scoring.headerRow + 1, last = totalRow - 2;
  sh.getRange(totalRow, 8).setValue("Total (must be 100)");
  sh.getRange(totalRow, 9).setValue("event rows not counted");
  sh.getRange(totalRow, 11).setFormula("=SUMIFS(K" + first + ":K" + last + ",J" + first + ":J" + last + ",\"<>event*\")");
  sh.getRange(totalRow, 13).setFormula("=SUMIFS(M" + first + ":M" + last + ",L" + first + ":L" + last + ",\"<>event*\")");
}

/**
 * On a sheet set up before company events (Part C): adds the new parameters and growth groups as Draft only
 * (Active empty), so nothing changes until the analyst simulates and publishes them. Rows that exist are kept.
 */
function addEventDraftsScoring_(sh, d) {
  var start = LAYOUT.scoring.headerRow + 1;
  var n = paramRowCount_(sh);
  var have = {};
  sh.getRange(start, 1, n, 1).getValues().forEach(function (r) { have[String(r[0])] = true; });
  var newParams = Object.keys(d.params).filter(function (k) { return !have[k]; });
  if (newParams.length) {
    sh.getRange(start + n, 1, newParams.length, 6).setValues(newParams.map(function (k) {
      var m = PARAM_META[k] || [null, null, ""];
      return [k, d.params[k], "", m[0], m[1], m[2]];
    }));
  }
  var g = growthRowCount_(sh);
  var ids = {};
  sh.getRange(start, 8, g, 1).getValues().forEach(function (r) { ids[String(r[0])] = true; });
  var add = d.groups.growth.filter(function (x) { return !ids[x.id]; });
  if (add.length) {
    // Only the growth table's cells move down (columns H–N), never the parameters beside it.
    sh.getRange(start + g, 8, add.length, 7).insertCells(SpreadsheetApp.Dimension.ROWS);
    sh.getRange(start + g, 8, add.length, 7).setValues(add.map(function (x) { return [x.id, x.label, x.signal, x.weight, "", "", "Company event (Part C): Draft only until published"]; }));
  }
  var vals = sh.getRange(start, 8, Math.max(1, sh.getLastRow() - start + 1), 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0]).indexOf("Total") === 0) { setGrowthTotals_(sh, start + i); break; }
  }
  return newParams.length + add.length;
}

/** Same for the Product Fit tab: new event groups appended as Draft-only rows. */
function addEventDraftsProductFit_(sh, d) {
  var have = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) { have[r[0] + "/" + r[1]] = true; });
  var rows = [];
  Object.keys(d.groups).filter(function (k) { return k !== "growth"; }).forEach(function (k) {
    d.groups[k].forEach(function (g) {
      if (!have[k + "/" + g.id]) rows.push([k, g.id, g.label, g.signal, g.weight, "", "", "Company event (Part C): Draft only until published"]);
    });
  });
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  return rows.length;
}

function paramRowCount_(sh) {
  var start = LAYOUT.scoring.headerRow + 1;
  var vals = sh.getRange(start, 1, Math.max(1, sh.getLastRow() - start + 1), 1).getValues();
  var n = 0;
  while (n < vals.length && vals[n][0] !== "") n++;
  return Math.max(1, n);
}

function growthRowCount_(sh) {
  var start = LAYOUT.scoring.headerRow + 1;
  var vals = sh.getRange(start, 8, Math.max(1, sh.getLastRow() - start + 1), 1).getValues();
  var n = 0;
  while (n < vals.length && vals[n][0] !== "" && String(vals[n][0]).indexOf("Total") !== 0) n++;
  return Math.max(1, n);
}

function setupProductFit_(ss, d) {
  var exists = !!ss.getSheetByName(TABS.productFit);
  var sh = getOrCreate_(ss, TABS.productFit);
  if (!exists) {
    header_(sh, 1, 1, LAYOUT.productFitHeader);
    var rows = [];
    Object.keys(d.groups).filter(function (k) { return k !== "growth"; }).forEach(function (k) {
      d.groups[k].forEach(function (g) { rows.push([k, g.id, g.label, g.signal, g.weight, g.signal, g.weight, ""]); });
    });
    sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
    sh.setFrozenRows(1);
    sh.autoResizeColumns(1, 8);
  } else {
    addEventDraftsProductFit_(sh, d);
  }
  var last = Math.max(2, sh.getLastRow());
  sh.getRange(2, 1, last - 1, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(ss.getRangeByName("LIST_SCORES"), true).build());
  sh.getRange(2, 5, last - 1, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireNumberBetween(0, 100).setAllowInvalid(false).build());
}

function setupClassification_(ss, d) {
  var exists = !!ss.getSheetByName(TABS.classification);
  var sh = getOrCreate_(ss, TABS.classification);
  if (!exists) {
    header_(sh, 1, 1, LAYOUT.classificationHeader);
    var rows = d.classification.map(function (r) {
      return [r.id, r.type, r.applies_to || "title", r.priority, r.pattern, r.target || "", true, r.priority, r.pattern, r.target || "", true, ""];
    });
    sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
    sh.setFrozenRows(1);
    sh.autoResizeColumns(1, 12);
  }
  var n = Math.max(200, sh.getLastRow() + 50) - 1;
  sh.getRange(2, 2, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(ss.getRangeByName("LIST_RULE_TYPES"), true).build());
  sh.getRange(2, 3, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(ss.getRangeByName("LIST_APPLIES_TO"), true).build());
  sh.getRange(2, 4, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireNumberBetween(0, 10000).setAllowInvalid(false).build());
  sh.getRange(2, 6, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(ss.getRangeByName("LIST_TARGETS"), true).setAllowInvalid(true).build());
  sh.getRange(2, 7, n, 1).insertCheckboxes();
}

function setupReviewQueue_(ss) {
  var sh = plainTab_(ss, TABS.review, LAYOUT.reviewHeader, 1);
  sh.getRange(2, 6, 999, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(ss.getRangeByName("LIST_REVIEW_STATUS"), true).setAllowInvalid(false).build());
}

/** Data issue reports as they arrive, with the screening result. The only place a reporter's email is kept. */
function setupFormResponses_(ss) {
  var sh = plainTab_(ss, TABS.formResponses, AtlasIssues.RESPONSES_HEADER, 1);
  sh.getRange(1, 1).setNote("Written by the data issue form handler. Reporter emails stay in this tab only.");
  return sh;
}

function setupRelease_(ss) {
  var sh = getOrCreate_(ss, TABS.release);
  if (sh.getLastRow() === 0) {
    sh.getRange("A1").setValue("Release: the frozen, approved batch. Written only by 'Publish approved release'; read by GitHub Actions.").setFontWeight("bold");
    header_(sh, 2, 1, ["Manifest key", "Value"]);
    header_(sh, RELEASE_ROWS_HEADER_ROW, 1, RELEASE_ROWS_HEADER);
  }
}

function setupOverview_(ss) {
  var sh = getOrCreate_(ss, TABS.overview);
  sh.getRange("A1").setValue("Israel Startup Atlas: Growth Signals operations").setFontWeight("bold").setFontSize(14);
  header_(sh, 3, 1, ["Item", "Value"]);
  var existing = sh.getRange(4, 1, OVERVIEW_ROWS.length, 1).getValues().map(function (r) { return r[0]; });
  OVERVIEW_ROWS.forEach(function (label, i) { if (existing[i] !== label) sh.getRange(4 + i, 1).setValue(label); });
  setOverview_("Active rules version", "=RULES_VERSION");
  setOverview_("Pending reviews", "=COUNTIF('" + TABS.review + "'!F2:F,\"Pending\")");
  var r = 4 + OVERVIEW_ROWS.length + 1;
  sh.getRange(r, 1).setValue("Tiers in the current batch").setFontWeight("bold");
  sh.getRange(r + 1, 1).setFormula(
    "=IFERROR(QUERY({'" + TABS.processed + "'!N2:N,'" + TABS.processed + "'!P2:P,'" + TABS.processed + "'!R2:R}," +
    "\"select count(Col1), count(Col2), count(Col3) where Col1 is not null or Col2 is not null or Col3 is not null label count(Col1) 'Digital Ads tiered', count(Col2) 'Cloud tiered', count(Col3) 'Recruitment tiered'\",0),\"no batch yet\")");
  sh.getRange(r + 4, 1).setValue("Product Fit weights (each score must total 100)").setFontWeight("bold");
  sh.getRange(r + 5, 1).setFormula("=IFERROR(QUERY('" + TABS.productFit + "'!A2:G,\"select A, sum(E), sum(G) where A is not null group by A label sum(E) 'Draft total', sum(G) 'Active total'\",0),\"\")");
  sh.getRange(r + 11, 1).setValue("Last 10 runs").setFontWeight("bold");
  sh.getRange(r + 12, 1).setFormula("=IFERROR(QUERY('" + TABS.logs + "'!A2:G,\"select A, C, D, E, G where A is not null order by A desc limit 10\",0),\"\")");
  sh.setColumnWidth(1, 280);
  sh.setColumnWidth(2, 380);
}

function setupFormatting_(ss) {
  var ov = ss.getSheetByName(TABS.overview);
  var qaCell = ov.getRange(4 + OVERVIEW_ROWS.indexOf("Last QA result"), 2);
  var statusCell = ov.getRange(4 + OVERVIEW_ROWS.indexOf("Batch status"), 2);
  ov.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenTextStartsWith("PASSED").setBackground("#D1FAE5").setRanges([qaCell]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextStartsWith("FAILED").setBackground("#FEE2E2").setRanges([qaCell]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("qa_failed").setBackground("#FEE2E2").setRanges([statusCell]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("released").setBackground("#D1FAE5").setRanges([statusCell]).build(),
  ]);

  var pr = ss.getSheetByName(TABS.processed);
  var tierCols = ["N2:N", "P2:P", "R2:R"].map(function (a) { return pr.getRange(a); });
  pr.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenNumberEqualTo(1).setBackground("#BBF7D0").setRanges(tierCols).build(),
    SpreadsheetApp.newConditionalFormatRule().whenNumberEqualTo(2).setBackground("#DBEAFE").setRanges(tierCols).build(),
    SpreadsheetApp.newConditionalFormatRule().whenNumberEqualTo(3).setBackground("#F1F5F9").setRanges(tierCols).build(),
  ]);

  var sim = ss.getSheetByName(TABS.simulator);
  sim.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied("=$J5=TRUE").setBackground("#FEF3C7").setRanges([sim.getRange("A5:J")]).build(),
  ]);

  var sc = ss.getSheetByName(TABS.scoring);
  var growthTotalRow = LAYOUT.scoring.headerRow + 1 + growthRowCount_(sc) + 1;
  sc.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenNumberNotEqualTo(100).setBackground("#FEE2E2").setRanges([sc.getRange(growthTotalRow, 11), sc.getRange(growthTotalRow, 13)]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied("=$B9<>$C9").setBackground("#FEF3C7").setRanges([sc.getRange("B9:B")]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextStartsWith("FAILED").setBackground("#FEE2E2").setRanges([sc.getRange(LAYOUT.scoring.checkCell)]).build(),
  ]);

  var cl = ss.getSheetByName(TABS.classification);
  cl.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied("=OR($D2<>$H2,$E2<>$I2,$F2<>$J2,$G2<>$K2)").setBackground("#FEF3C7").setRanges([cl.getRange("D2:G")]).build(),
  ]);
  var pf = ss.getSheetByName(TABS.productFit);
  pf.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied("=OR($D2<>$F2,$E2<>$G2)").setBackground("#FEF3C7").setRanges([pf.getRange("D2:E")]).build(),
  ]);
}

/**
 * Only rule Draft columns, the change reason and review decisions are meant to be edited by hand. Everything else
 * is protected in warning-only mode: Sheets asks for confirmation before a manual edit. The sheet has one editor
 * (the owner, who can always edit protected ranges), so restricting editors would add nothing and would need the
 * extra userinfo.email scope.
 */
function setupProtection_(ss) {
  function lockAll(sh, editable) {
    sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) { p.remove(); });
    var p = sh.protect().setDescription("Growth Signals: written by the script" + (editable ? "; Draft columns are editable" : ""));
    if (editable) p.setUnprotectedRanges(editable);
    p.setWarningOnly(true);
  }
  var sc = ss.getSheetByName(TABS.scoring);
  lockAll(sc, [sc.getRange(LAYOUT.scoring.reasonCell), sc.getRange("B9:B"), sc.getRange("J9:K")]);
  var cl = ss.getSheetByName(TABS.classification);
  lockAll(cl, [cl.getRange("A2:G"), cl.getRange("L2:L")]);
  var pf = ss.getSheetByName(TABS.productFit);
  lockAll(pf, [pf.getRange("A2:E"), pf.getRange("H2:H")]);
  var rq = ss.getSheetByName(TABS.review);
  lockAll(rq, [rq.getRange("F2:G")]);
  [TABS.overview, TABS.simulator, TABS.processed, TABS.briefs, TABS.formResponses, TABS.release, TABS.logs, TABS.lists].forEach(function (n) { lockAll(ss.getSheetByName(n), null); });
}

function setOverview_(label, value) {
  var sh = sheet_(TABS.overview);
  var i = OVERVIEW_ROWS.indexOf(label);
  if (i === -1) throw new Error("Unknown overview row " + label);
  var cell = sh.getRange(4 + i, 2);
  if (typeof value === "string" && value.charAt(0) === "=") cell.setFormula(value); else cell.setValue(value);
}
