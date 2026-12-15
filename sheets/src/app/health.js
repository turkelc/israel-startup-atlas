/**
 * Reliable nightly update and the morning health check.
 * - nightlyDispatch (03:00 Israel time): starts the Atlas nightly workflow on GitHub (workflow_dispatch). GitHub's own
 *   schedule stays as a fallback; the workflow skips itself when today's run already succeeded.
 *   The token is a fine-grained GitHub token for this repository only, with Actions read and write, kept in the Script
 *   Property GITHUB_DISPATCH_TOKEN (set by hand, never in code, the sheet or the logs).
 * - morningHealthCheck (08:00): reads the Atlas GET /api/health and the installed triggers; mails the owner only when
 *   something is wrong or a new company was hidden for review. A quiet morning sends nothing.
 * - installAllTriggers (Admin menu): installs the four time-based triggers.
 */
var HEALTH_TZ_ = "Asia/Jerusalem";

function nightlyDispatch() {
  var token = PropertiesService.getScriptProperties().getProperty("GITHUB_DISPATCH_TOKEN");
  var at = nowIso_();
  if (!token) {
    setState_("NIGHTLY_DISPATCH", JSON.stringify({ at: at, ok: false, code: 0 }));
    log_("nightly_dispatch", "error", null, 0, "GITHUB_DISPATCH_TOKEN is not set");
    return;
  }
  var req = AtlasHealth.dispatchRequest(token, prop_("GITHUB_REPO", AtlasHealth.GITHUB_REPO));
  var code = 0;
  try {
    code = UrlFetchApp.fetch(req.url, req.options).getResponseCode();
  } catch (e) {
    code = 0;
  }
  var ok = code === 204;
  setState_("NIGHTLY_DISPATCH", JSON.stringify({ at: at, ok: ok, code: code }));
  log_("nightly_dispatch", ok ? "ok" : "error", null, 0, "GitHub answered HTTP " + code);
  if (!ok) {
    sendOwnerMail_("Atlas nightly update did not start",
      "Starting the nightly update on GitHub failed (HTTP " + code + ")." +
      (code === 401 || code === 403 ? " The token may have expired or lost its Actions permission: make a new one and set GITHUB_DISPATCH_TOKEN." : "") +
      "\n\nGitHub's own schedule still runs later today as a fallback. See the QA & Run Logs tab.");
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

function morningHealthCheck() {
  var health = fetchHealth_();
  var lastDispatch = null;
  try { lastDispatch = JSON.parse(getState_("NIGHTLY_DISPATCH") || "null"); } catch (e) { lastDispatch = null; }
  var problems = AtlasHealth.problems(health, Date.now(), {
    handlers: installedHandlers_(),
    tokenSet: !!PropertiesService.getScriptProperties().getProperty("GITHUB_DISPATCH_TOKEN"),
    lastDispatch: lastDispatch,
  });
  var reported = [];
  try { reported = JSON.parse(getState_("HEALTH_HIDDEN_REPORTED") || "[]"); } catch (e) { reported = []; }
  var items = AtlasHealth.hiddenItems(health);
  var fresh = AtlasHealth.newHidden(items, reported);
  log_("health_check", problems.length ? "warning" : "ok", items.length, 0, problems.length ? problems.join(" | ") : "all good");
  if (!AtlasHealth.shouldMail(problems, fresh)) return;
  var mail = AtlasHealth.mailText(problems, health, fresh);
  if (sendOwnerMail_(mail.subject, mail.body)) {
    var slugs = reported.concat(fresh.map(function (i) { return i.slug; }));
    setState_("HEALTH_HIDDEN_REPORTED", JSON.stringify(slugs.slice(-300)));
  }
}

function installNightlyDispatchTrigger_() {
  deleteTriggers_("nightlyDispatch");
  ScriptApp.newTrigger("nightlyDispatch").timeBased().everyDays(1).atHour(3).inTimezone(HEALTH_TZ_).create();
}

function installHealthCheckTrigger_() {
  deleteTriggers_("morningHealthCheck");
  ScriptApp.newTrigger("morningHealthCheck").timeBased().everyDays(1).atHour(8).inTimezone(HEALTH_TZ_).create();
}

/** Admin menu: every time-based trigger the sheet needs, each replaced if it was there already. */
function installAllTriggers() {
  installNightlyDispatchTrigger_();
  installHealthCheckTrigger_();
  installDailyTrigger();
  installWeeklyReportTrigger();
  var missing = AtlasHealth.missingTriggers(installedHandlers_());
  log_("install_trigger", missing.length ? "error" : "ok", null, 0, "all triggers: nightlyDispatch 03:00, dailyRefresh 07:00, morningHealthCheck 08:00, weeklyReportTrigger Mon 09:00");
  var token = !!PropertiesService.getScriptProperties().getProperty("GITHUB_DISPATCH_TOKEN");
  SpreadsheetApp.getUi().alert("Triggers installed (Israel time):\n" +
    "• 03:00 start the Atlas nightly update\n• 07:00 daily refresh\n• 08:00 health check (mail only when something is wrong)\n• Mondays 09:00 weekly report\n\n" +
    (missing.length ? "Missing after install: " + missing.map(function (t) { return t.label; }).join(", ") + "\n\n" : "") +
    (token ? "GITHUB_DISPATCH_TOKEN is set." : "GITHUB_DISPATCH_TOKEN is NOT set yet: add it in Project Settings → Script Properties."));
}
