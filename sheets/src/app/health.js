/**
 * Reliable Atlas updates and the morning health check (Israel time).
 * - dispatchFull (03:00) and dispatchQuick (07:00, 13:00, 19:00) start the Atlas workflow nightly.yml on GitHub
 *   (workflow_dispatch, mode full or quick). GitHub's own schedule stays as a fallback for the full run; the workflow
 *   never overlaps itself and skips a full run when today's already succeeded.
 *   The token is a fine-grained GitHub token for this repository only, with Actions read and write, kept in the Script
 *   Property GITHUB_DISPATCH_TOKEN (set by hand, never in code, the sheet or the logs).
 * - morningHealthCheck (09:00, after the 07:00 quick run): reads the Atlas GET /api/health and the installed
 *   triggers; mails the owner only when something is wrong or a new company was hidden. A quiet morning sends nothing.
 * - installAllTriggers (Admin menu): installs every time-based trigger.
 */
var HEALTH_TZ_ = "Asia/Jerusalem";
var QUICK_HOURS_ = [7, 13, 19];

function dispatchFull() { dispatchAtlasUpdate_("full"); }
function dispatchQuick() { dispatchAtlasUpdate_("quick"); }

function dispatchAtlasUpdate_(mode) {
  var token = PropertiesService.getScriptProperties().getProperty("GITHUB_DISPATCH_TOKEN");
  var at = nowIso_();
  if (!token) {
    setState_("DISPATCH_" + mode, JSON.stringify({ at: at, ok: false, code: 0 }));
    log_("atlas_dispatch", "error", null, 0, mode + ": GITHUB_DISPATCH_TOKEN is not set");
    return;
  }
  var req = AtlasHealth.dispatchRequest(token, prop_("GITHUB_REPO", AtlasHealth.GITHUB_REPO), mode);
  var code = 0;
  try {
    code = UrlFetchApp.fetch(req.url, req.options).getResponseCode();
  } catch (e) {
    code = 0;
  }
  var ok = code === 204;
  setState_("DISPATCH_" + mode, JSON.stringify({ at: at, ok: ok, code: code }));
  log_("atlas_dispatch", ok ? "ok" : "error", null, 0, mode + ": GitHub answered HTTP " + code);
  if (!ok) {
    sendOwnerMail_("Atlas " + mode + " update did not start",
      "Starting the " + mode + " Atlas update on GitHub failed (HTTP " + code + ")." +
      (code === 401 || code === 403 ? " The token may have expired or lost its Actions permission: make a new one and set GITHUB_DISPATCH_TOKEN." : "") +
      (mode === "full" ? "\n\nGitHub's own schedule still starts the full run later today as a fallback." : "") + "\n\nSee the QA & Run Logs tab.");
  }
}

/** GET /api/health: public pipeline state only; the request carries nothing. Null when it cannot be read. */
function fetchHealth_() {
  var base = prop_("ATLAS_API_BASE", DEFAULT_ATLAS_API_BASE).replace(/\/$/, "");
  try {
    var res = UrlFetchApp.fetch(base + "/api/health", { muteHttpExceptions: true, headers: { Accept: "application/json" } });
    return res.getResponseCode() === 200 ? JSON.parse(res.getContentText()) : null;
  } catch (e) {
    return null;
  }
}

function installedHandlers_() {
  return ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
}

function stateJson_(key, fallback) {
  try { return JSON.parse(getState_(key) || "null") || fallback; } catch (e) { return fallback; }
}

function morningHealthCheck() {
  var health = fetchHealth_();
  var problems = AtlasHealth.problems(health, Date.now(), {
    handlers: installedHandlers_(),
    tokenSet: !!PropertiesService.getScriptProperties().getProperty("GITHUB_DISPATCH_TOKEN"),
    dispatches: { quick: stateJson_("DISPATCH_quick", null), full: stateJson_("DISPATCH_full", null) },
  });
  var reported = stateJson_("HEALTH_HIDDEN_REPORTED", []);
  var items = AtlasHealth.hiddenItems(health);
  var fresh = AtlasHealth.newHidden(items, reported);
  log_("health_check", problems.length ? "warning" : "ok", items.length, 0, problems.length ? problems.join(" | ") : "all good");
  if (!AtlasHealth.shouldMail(problems, fresh)) return;
  var mail = AtlasHealth.mailText(problems, health, fresh, Date.now());
  if (sendOwnerMail_(mail.subject, mail.body)) {
    var slugs = reported.concat(fresh.map(function (i) { return i.slug; }));
    setState_("HEALTH_HIDDEN_REPORTED", JSON.stringify(slugs.slice(-300)));
  }
}

function installDispatchTriggers_() {
  deleteTriggers_("dispatchFull");
  deleteTriggers_("dispatchQuick");
  ScriptApp.newTrigger("dispatchFull").timeBased().everyDays(1).atHour(3).inTimezone(HEALTH_TZ_).create();
  QUICK_HOURS_.forEach(function (h) {
    ScriptApp.newTrigger("dispatchQuick").timeBased().everyDays(1).atHour(h).inTimezone(HEALTH_TZ_).create();
  });
}

function installHealthCheckTrigger_() {
  deleteTriggers_("morningHealthCheck");
  ScriptApp.newTrigger("morningHealthCheck").timeBased().everyDays(1).atHour(9).inTimezone(HEALTH_TZ_).create();
}

/** Admin menu: every time-based trigger the sheet needs, each replaced if it was there already. */
function installAllTriggers() {
  installDispatchTriggers_();
  installHealthCheckTrigger_();
  installDailyTrigger();
  installWeeklyReportTrigger();
  var missing = AtlasHealth.missingTriggers(installedHandlers_());
  log_("install_trigger", missing.length ? "error" : "ok", null, 0,
    "all triggers: dispatchFull 03:00, dispatchQuick 07:00/13:00/19:00, dailyRefresh 07:00, morningHealthCheck 09:00, weeklyReportTrigger Mon 09:00");
  var token = !!PropertiesService.getScriptProperties().getProperty("GITHUB_DISPATCH_TOKEN");
  SpreadsheetApp.getUi().alert("Triggers installed (Israel time):\n" +
    "• 03:00 full Atlas update\n• 07:00, 13:00, 19:00 quick Atlas update (news and new deals)\n• 07:00 daily refresh\n" +
    "• 09:00 health check (mail only when something is wrong)\n• Mondays 09:00 weekly report\n\n" +
    (missing.length ? "Missing after install: " + missing.map(function (t) { return t.label; }).join(", ") + "\n\n" : "") +
    (token ? "GITHUB_DISPATCH_TOKEN is set." : "GITHUB_DISPATCH_TOKEN is NOT set yet: add it in Project Settings → Script Properties."));
}
