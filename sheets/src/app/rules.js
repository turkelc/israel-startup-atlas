/**
 * Reading the rule tabs into a rule set (Draft or Active), and publishing a Draft.
 * Active columns are the rules production scores use; Draft columns are what the analyst edits and simulates.
 */
function readRules_(which) {
  var draft = which === "draft";
  var sc = sheet_(TABS.scoring);
  var start = LAYOUT.scoring.headerRow + 1;

  var params = {};
  var pRows = sc.getRange(start, 1, paramRowCount_(sc), 3).getValues();
  pRows.forEach(function (r) {
    var v = draft ? r[1] : r[2];
    if (r[0] !== "" && v !== "") params[String(r[0])] = Number(v); // a new Draft-only parameter has no Active value
  });

  var groups = { growth: [] };
  var gRows = sc.getRange(start, 8, growthRowCount_(sc), 6).getValues();
  gRows.forEach(function (r) {
    if (r[0] === "") return;
    if ((draft ? r[2] : r[4]) === "" && (draft ? r[3] : r[5]) === "") return; // a new Draft-only row
    groups.growth.push({ id: String(r[0]), label: String(r[1]), signal: String(draft ? r[2] : r[4]), weight: Number(draft ? r[3] : r[5]) });
  });

  var pf = sheet_(TABS.productFit);
  if (pf.getLastRow() > 1) {
    pf.getRange(2, 1, pf.getLastRow() - 1, 7).getValues().forEach(function (r) {
      if (r[0] === "" || r[1] === "") return;
      var key = String(r[0]);
      var signal = String(draft ? r[3] : r[5]);
      var weight = draft ? r[4] : r[6];
      if (!signal && weight === "") return; // a new draft row not yet published has no active values
      (groups[key] = groups[key] || []).push({ id: String(r[1]), label: String(r[2]), signal: signal, weight: Number(weight) });
    });
  }

  var classification = [];
  var cl = sheet_(TABS.classification);
  if (cl.getLastRow() > 1) {
    cl.getRange(2, 1, cl.getLastRow() - 1, 11).getValues().forEach(function (r) {
      if (r[0] === "") return;
      var o = draft ? 3 : 7;
      if (r[o + 1] === "" && r[o] === "") return;
      classification.push({
        id: String(r[0]), type: String(r[1]), applies_to: String(r[2] || "title"),
        priority: Number(r[o]), pattern: String(r[o + 1]), target: String(r[o + 2] || ""), active: r[o + 3] === true,
      });
    });
  }

  var d = AtlasDefaults.rules();
  var version = String(sc.getRange(LAYOUT.scoring.versionCell).getValue());
  return {
    version: draft ? version + "-draft" : version,
    functions: d.functions,
    labels: d.labels,
    params: params,
    groups: groups,
    classification: classification,
  };
}

function nextVersion_(v) {
  var m = String(v).match(/^v(\d+)$/);
  return "v" + (m ? Number(m[1]) + 1 : 1);
}

/** Menu: Publish rules. Validates the Draft, requires a reason, copies Draft → Active, bumps the version, logs it. */
function publishRules() {
  var ui = SpreadsheetApp.getUi();
  withLock_("publish_rules", function () {
    var sc = sheet_(TABS.scoring);
    var reason = String(sc.getRange(LAYOUT.scoring.reasonCell).getValue()).trim();
    if (!reason) throw new Error("Write the reason for the change in 'Draft change reason' (Scoring Rules!B4) first.");
    var draft = readRules_("draft");
    var check = AtlasScoring.validateRules(draft);
    sc.getRange(LAYOUT.scoring.checkCell).setValue(check.ok ? "PASSED " + nowIso_() : "FAILED: " + check.errors.join("; "));
    if (!check.ok) throw new Error("The draft has errors:\n- " + check.errors.join("\n- "));

    var changes = diffDraftActive_();
    if (!changes.length) throw new Error("Draft and Active are identical: nothing to publish.");
    var oldVersion = String(sc.getRange(LAYOUT.scoring.versionCell).getValue());
    var version = nextVersion_(oldVersion);
    var answer = ui.alert("Publish rules " + version + "?", changes.length + " change(s):\n" + changes.slice(0, 15).join("\n") + (changes.length > 15 ? "\n…" : "") + "\n\nReason: " + reason, ui.ButtonSet.OK_CANCEL);
    if (answer !== ui.Button.OK) return { details: "cancelled" };

    copyDraftToActive_();
    sc.getRange(LAYOUT.scoring.versionCell).setValue(version);
    sc.getRange(LAYOUT.scoring.publishedCell).setValue(nowIso_());
    sc.getRange(LAYOUT.scoring.reasonCell).setValue("");
    log_("rules_publish", "ok", changes.length, 0, oldVersion + " → " + version + " | reason: " + reason + " | " + changes.join("; "));
    toast_("Published rules " + version + ". Recalculate scores to use them.");
    return { rows: changes.length, details: version };
  });
}

/** Human-readable list of Draft vs Active differences across the three rule tabs. */
function diffDraftActive_() {
  var out = [];
  var sc = sheet_(TABS.scoring);
  var start = LAYOUT.scoring.headerRow + 1;
  sc.getRange(start, 1, paramRowCount_(sc), 3).getValues().forEach(function (r) {
    if (r[0] !== "" && r[1] !== r[2]) out.push("param " + r[0] + ": " + r[2] + " → " + r[1]);
  });
  sc.getRange(start, 8, growthRowCount_(sc), 6).getValues().forEach(function (r) {
    if (r[0] === "") return;
    if (r[2] !== r[4]) out.push("growth/" + r[0] + " signal: " + r[4] + " → " + r[2]);
    if (r[3] !== r[5]) out.push("growth/" + r[0] + " weight: " + r[5] + " → " + r[3]);
  });
  var pf = sheet_(TABS.productFit);
  if (pf.getLastRow() > 1) pf.getRange(2, 1, pf.getLastRow() - 1, 7).getValues().forEach(function (r) {
    if (r[0] === "") return;
    if (r[3] !== r[5]) out.push(r[0] + "/" + r[1] + " signal: " + (r[5] || "(new)") + " → " + r[3]);
    if (r[4] !== r[6]) out.push(r[0] + "/" + r[1] + " weight: " + (r[6] === "" ? "(new)" : r[6]) + " → " + r[4]);
  });
  var cl = sheet_(TABS.classification);
  if (cl.getLastRow() > 1) cl.getRange(2, 1, cl.getLastRow() - 1, 11).getValues().forEach(function (r) {
    if (r[0] === "") return;
    var names = ["priority", "pattern", "target", "on"];
    for (var k = 0; k < 4; k++) if (r[3 + k] !== r[7 + k]) out.push("rule " + r[0] + " " + names[k] + ": " + (r[7 + k] === "" ? "(new)" : r[7 + k]) + " → " + r[3 + k]);
  });
  return out;
}

function copyDraftToActive_() {
  var sc = sheet_(TABS.scoring);
  var start = LAYOUT.scoring.headerRow + 1;
  var n = paramRowCount_(sc);
  sc.getRange(start, 3, n, 1).setValues(sc.getRange(start, 2, n, 1).getValues());
  var g = growthRowCount_(sc);
  sc.getRange(start, 12, g, 2).setValues(sc.getRange(start, 10, g, 2).getValues());
  var pf = sheet_(TABS.productFit);
  if (pf.getLastRow() > 1) pf.getRange(2, 6, pf.getLastRow() - 1, 2).setValues(pf.getRange(2, 4, pf.getLastRow() - 1, 2).getValues());
  var cl = sheet_(TABS.classification);
  if (cl.getLastRow() > 1) cl.getRange(2, 8, cl.getLastRow() - 1, 4).setValues(cl.getRange(2, 4, cl.getLastRow() - 1, 4).getValues());
}
