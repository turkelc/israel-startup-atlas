/**
 * Menu: Generate AI briefs. Tier 1 companies of the current batch only, capped per run and per day.
 * Gemini sees only the numbered facts (no web search). Every brief, valid or not, goes to the Review Queue as
 * Pending; only briefs a reviewer approves, that pass validation and whose facts are unchanged are released.
 * Script Properties: GEMINI_API_KEY (required), GEMINI_MODEL, GEMINI_MAX_CALLS_PER_RUN, GEMINI_MAX_CALLS_PER_DAY.
 */
var DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

/** Recomputes the current batch from the live source; refuses when the source changed since the batch. */
function currentBatch_() {
  var batchId = getState_("BATCH_ID");
  if (!batchId) throw new Error("No batch yet: run Recalculate scores first.");
  var src = fetchSource_();
  if (src.hash !== getState_("BATCH_SOURCE_HASH")) throw new Error("Atlas data changed since batch " + batchId + ". Run Recalculate scores again.");
  var rules = readRules_("active");
  if (batchId.slice(batchId.lastIndexOf("-") + 1) !== rules.version) throw new Error("Active rules changed since batch " + batchId + ". Run Recalculate scores again.");
  var batch = AtlasScoring.scoreBatch(src, rules, { asOf: getState_("BATCH_AS_OF"), approvedEvents: batchApprovedEvents_() });
  return { batchId: batchId, src: src, rules: rules, batch: batch };
}

function tier1Companies_(batch) {
  return batch.companies.filter(function (c) {
    return Object.keys(c.scores).some(function (k) { return c.scores[k].tier === 1; });
  }).sort(function (a, b) {
    function best(c) { return Math.max.apply(null, Object.keys(c.scores).filter(function (k) { return k !== "growth"; }).map(function (k) { return c.scores[k].score || 0; })); }
    return best(b) - best(a) || a.company_id - b.company_id;
  });
}

/** facts_hash → the latest AI Briefs row for it. */
function briefRows_() {
  var sh = sheet_(TABS.briefs);
  var n = Math.max(0, sh.getLastRow() - 1);
  var rows = n ? sh.getRange(2, 1, n, LAYOUT.briefsHeader.length).getValues() : [];
  var byHash = {};
  rows.forEach(function (r) {
    var o = {};
    LAYOUT.briefsHeader.forEach(function (h, i) { o[h] = r[i]; });
    byHash[o.facts_hash] = o;
  });
  return byHash;
}

function generateBriefs() {
  var ui = SpreadsheetApp.getUi();
  var key = prop_("GEMINI_API_KEY", null);
  if (!key) throw new Error("Script Property GEMINI_API_KEY is not set (Project Settings → Script Properties).");
  var model = prop_("GEMINI_MODEL", DEFAULT_GEMINI_MODEL);
  var perRun = Number(prop_("GEMINI_MAX_CALLS_PER_RUN", "30"));
  var perDay = Number(prop_("GEMINI_MAX_CALLS_PER_DAY", "100"));
  var dayKey = "GEMINI_CALLS_" + Utilities.formatDate(new Date(), "Asia/Jerusalem", "yyyy-MM-dd");
  var usedToday = Number(getState_(dayKey) || 0);

  var cur = currentBatch_();
  var existing = briefRows_();
  var todo = [];
  var cached = 0;
  tier1Companies_(cur.batch).forEach(function (c) {
    var facts = AtlasBriefs.buildFacts(c, cur.batch, cur.rules.labels);
    var hash = sha256Hex_(AtlasBriefs.factsKey(facts, cur.rules.version));
    if (existing[hash]) cached++;
    else todo.push({ company: c, facts: facts, hash: hash });
  });
  var allowed = Math.max(0, Math.min(perRun, perDay - usedToday));
  var calls = Math.min(todo.length, allowed);
  if (!todo.length) { ui.alert("Every Tier 1 company already has a brief for its current facts (" + cached + "). No Gemini calls needed."); return; }
  var answer = ui.alert("Generate AI briefs",
    todo.length + " Tier 1 companies need a brief (" + cached + " already have one for the same facts).\n" +
    "This run will make " + calls + " Gemini call(s) with " + model + " (cap " + perRun + " per run, " + perDay + " per day; " + usedToday + " used today).\nContinue?",
    ui.ButtonSet.YES_NO);
  if (answer !== ui.Button.YES || !calls) return;

  withLock_("generate_briefs", function () {
    var briefs = sheet_(TABS.briefs), rq = sheet_(TABS.review);
    var made = 0, valid = 0, failedCalls = 0;
    todo.slice(0, calls).forEach(function (t) {
      setState_(dayKey, ++usedToday);
      var brief = null, validation;
      try {
        brief = callGemini_(key, model, AtlasBriefs.buildPrompt(t.company, t.facts));
        var v = AtlasBriefs.validateBrief(brief, t.facts, t.company);
        validation = v.ok ? "ok" : v.errors.join("; ");
      } catch (e) {
        failedCalls++;
        validation = "call failed: " + String(e && e.message ? e.message : e).slice(0, 300);
      }
      if (validation === "ok") valid++;
      made++;
      briefs.appendRow([cur.batchId, t.company.company_id, asText_(t.company.name), brief ? cellJson_(brief) : "", t.hash,
        AtlasBriefs.PROMPT_VERSION, model, nowIso_(), validation, "Pending"]);
      rq.appendRow(["BR-" + t.hash.slice(0, 12), nowIso_(), "brief", asText_(t.company.name),
        validation === "ok" ? "Check the brief in 'AI Briefs' against its facts, then Approve or Reject" : "Failed validation, will not be published: " + validation,
        "Pending", "", t.hash]);
    });
    toast_(made + " brief(s): " + valid + " passed validation, " + failedCalls + " call(s) failed. All are Pending in the Review Queue.");
    return { rows: made, details: valid + " valid, " + failedCalls + " failed calls, model " + model };
  });
}

function callGemini_(key, model, prompt) {
  var url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent";
  var res = UrlFetchApp.fetch(url, {
    method: "post", contentType: "application/json", muteHttpExceptions: true,
    headers: { "x-goog-api-key": key },
    payload: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, responseMimeType: "application/json", responseSchema: AtlasBriefs.RESPONSE_SCHEMA },
    }),
  });
  if (res.getResponseCode() !== 200) throw new Error("Gemini HTTP " + res.getResponseCode() + ": " + res.getContentText().slice(0, 200));
  var body = JSON.parse(res.getContentText());
  var text = body.candidates && body.candidates[0] && body.candidates[0].content && body.candidates[0].content.parts &&
    body.candidates[0].content.parts.map(function (p) { return p.text || ""; }).join("");
  if (!text) throw new Error("Gemini returned no text");
  return JSON.parse(text);
}
