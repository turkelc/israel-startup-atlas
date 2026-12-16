// Safety checks on the operations project (sheet-bound Apps Script) and the web app's ?view=report.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const X = require("../webapp/lib/explorer.js");

const SRC = path.join(__dirname, "..", "src");
const files = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => path.join(dir, f));
const ops = [...files(path.join(SRC, "app")), ...files(path.join(SRC, "core"))];
const read = (f) => fs.readFileSync(f, "utf8");
const allOps = ops.map(read).join("\n");
const webDir = path.join(__dirname, "..", "webapp", "src");
const allWeb = fs.readdirSync(webDir).map((f) => read(path.join(webDir, f))).join("\n");

/** The text of a top-level function, from "function name(" to the closing brace at column 0. */
function body(name) {
  const src = ops.map(read).find((s) => s.includes("function " + name + "("));
  assert.ok(src, name + " exists");
  const start = src.indexOf("function " + name + "(");
  return src.slice(start, src.indexOf("\n}\n", start) + 2);
}

test("operations scopes: exactly the approved list", () => {
  const manifest = JSON.parse(read(path.join(SRC, "appsscript.json")));
  assert.deepEqual([...manifest.oauthScopes].sort(), [
    "https://www.googleapis.com/auth/drive.file",
    "https://www.googleapis.com/auth/forms",
    "https://www.googleapis.com/auth/presentations",
    "https://www.googleapis.com/auth/script.container.ui",
    "https://www.googleapis.com/auth/script.external_request",
    "https://www.googleapis.com/auth/script.scriptapp",
    "https://www.googleapis.com/auth/script.send_mail",
    "https://www.googleapis.com/auth/spreadsheets.currentonly",
    "https://www.googleapis.com/auth/userinfo.email",
  ]);
  assert.ok(!manifest.oauthScopes.some((s) => /auth\/drive$|auth\/spreadsheets$|gmail|mail\.google/.test(s)), "no full Drive, Sheets or Gmail access");
});

test("email: MailApp.sendEmail in two functions only: the owner, and one checked digest subscriber; no Gmail", () => {
  assert.equal((allOps.match(/MailApp\.sendEmail\(/g) || []).length, 2, "two send calls");
  assert.deepEqual([...new Set((allOps.match(/MailApp\.\w+/g) || []))].sort(), ["MailApp.getRemainingDailyQuota", "MailApp.sendEmail"]);
  const send = body("sendOwnerMail_");
  assert.match(send, /var message = \{ to: owner,/);
  assert.match(send, /var owner = Session\.getEffectiveUser\(\)\.getEmail\(\);/);
  assert.match(send, /MailApp\.sendEmail\(message\)/);
  const sub = body("sendSubscriberMail_");
  assert.match(sub, /MailApp\.sendEmail\(\{ to: to,/);
  assert.match(sub, /var allowed = \(kind === "welcome" \|\| kind === "digest"\) && row\.status === S\.active;/,
    "a welcome or a digest, and only to an active row");
  // Single opt-in: the subscribe trigger sends only the welcome; the one-time activation asks first and sends nothing.
  const subscribe = body("onDigestSubscribe");
  assert.deepEqual([...subscribe.matchAll(/sendSubscriberMail_\(row, "(\w+)"/g)].map((m) => m[1]), ["welcome"]);
  assert.match(subscribe, /AtlasDigest\.welcomeEmail\(unsub\)/, "the welcome carries only the Unsubscribe link");
  const activate = body("activatePendingSubscribers");
  assert.match(activate, /ui\.ButtonSet\.YES_NO\);\s*if \(answer !== ui\.Button\.YES\) \{[^}]*return; \}/, "asks before changing anything");
  assert.ok(!/sendSubscriberMail_|MailApp|sendOwnerMail_/.test(activate), "activation sends no email");
  assert.ok(!/activatePendingSubscribers\(/.test(allOps.replace("function activatePendingSubscribers(", "")), "only from the menu");
  assert.match(sub, /getRemainingDailyQuota\(\) <= AtlasDigest\.LIMITS\.quotaReserve\) return false/, "keeps the quota reserve");
  assert.match(sub, /catch \(e\) \{\s*throw new Error\("sending to subscriber " \+ row\.subscriber_id \+ " failed"\)/, "errors carry the id, not the address");
  assert.ok(!/\b(cc|bcc|replyTo)\b/.test(send + sub), "no other recipients");
  assert.ok(!/GmailApp|Gmail\./.test(allOps + allWeb), "no Gmail service anywhere");
});

test("digest: DIGEST_ENABLED is set to yes only by the confirmed Admin command; sending checks it", () => {
  const setters = [...allOps.matchAll(/setProperty\("DIGEST_ENABLED", "(\w+)"\)/g)].map((m) => m[1]);
  assert.deepEqual(setters.sort(), ["no", "no", "yes"]);
  const uses = [...allOps.matchAll(/(\w+)\("DIGEST_ENABLED"/g)].map((m) => m[1]);
  assert.equal(uses.length, (allOps.match(/"DIGEST_ENABLED"/g) || []).length, "always a direct call");
  assert.deepEqual([...new Set(uses)].sort(), ["getProperty", "prop_", "setProperty"], "reads, and the three writes above");
  const enable = body("enableDigestSending");
  assert.match(enable, /ui\.alert\([\s\S]*ui\.ButtonSet\.YES_NO\);\s*if \(answer !== ui\.Button\.YES\) \{[^}]*return; \}\s*PropertiesService\.getScriptProperties\(\)\.setProperty\("DIGEST_ENABLED", "yes"\)/);
  assert.match(body("createDigestForms"), /if \(props\.getProperty\("DIGEST_ENABLED"\) === null\) props\.setProperty\("DIGEST_ENABLED", "no"\)/);
  assert.match(body("sendDigestBatch_"), /if \(prop_\("DIGEST_ENABLED", "no"\) !== "yes"\) return/);
  assert.ok(!/setProperties\(|deleteAllProperties/.test(allOps), "no bulk property writes");
  const menu = read(path.join(SRC, "app", "menu.js"));
  assert.match(menu, /\.addItem\("Enable digest sending", "enableDigestSending"\)/);
  assert.ok(!/enableDigestSending\(/.test(allOps.replace("function enableDigestSending(", "")), "never called from code");
  assert.ok(!/newTrigger\("enableDigestSending"\)/.test(allOps));
});

test("digest: addresses stay in the Subscribers tab; the test digest goes to the owner only", () => {
  const app = read(path.join(SRC, "app", "digest.js"));
  const logs = [...app.matchAll(/(?:log_|console\.\w+)\(([^;]*)\);/g)].map((m) => m[1]);
  assert.ok(logs.length >= 8);
  logs.forEach((l) => {
    const code = l.replace(/"(?:[^"\\]|\\.)*"/g, '""'); // variables only, not the words in messages
    assert.ok(!/\.email\b|\bemail\b|\bto\b|\bsub\b/.test(code), "no address in a log line: " + l);
  });
  assert.ok(!/sendSubscriberMail_/.test(body("sendTestDigest")));
  assert.match(body("sendTestDigest"), /var tag = [^;]*"\[Test\] "[^;]*;\s*var sent = sendOwnerMail_\(tag \+ mail\.subject,/);
  assert.ok(!/Subscribers|TABS\.subscribers|DIGEST_/.test(allWeb), "the public web app never reads the subscriber list");
  // Form responses are deleted once handled, in both handlers.
  ["onDigestSubscribe", "onDigestManage"].forEach((f) => assert.match(body(f), /deleteFormResponse_\(e\);/));
  assert.match(body("deleteFormResponse_"), /e\.source\.deleteResponse\(e\.response\.getId\(\)\)/);
  // The Monday trigger runs the digest on its own (after the report, even if it failed); a manual report build never sends it.
  assert.match(body("weeklyReportTrigger"), /try \{\s*gtm = runWeeklyReport_\(\)\.gtm \|\| null;\s*\} catch[\s\S]*runWeeklyDigest_\(gtm\);/);
  const reportCode = body("buildWeeklyReport") + body("runWeeklyReport_");
  assert.ok(!/runWeeklyDigest_|sendSubscriberMail_|digestContent|readSubscribers_|Subscribers/.test(reportCode), "the menu build and the report itself send no digest");
  assert.ok(!/fetchWeeklyDigestData_\([^)]/.test(reportCode), "the report reads the Atlas week with the same plain GET (no arguments)");
  assert.match(body("runWeeklyDigest_"), /if \(!AtlasDigest\.shouldSend\(weekly\)\) \{\s*writeDigestContent_\(null\);/, "no round and no exit: no digest");
  // The Atlas request is a plain GET: nothing about subscribers goes out.
  const fetch = body("fetchWeeklyDigestData_");
  assert.match(fetch, /UrlFetchApp\.fetch\(base \+ "\/api\/digest\/weekly", \{ muteHttpExceptions: true, headers: \{ Accept: "application\/json" \} \}\)/);
  assert.ok(!/payload|method|readSubscribers_|email/.test(fetch));
  assert.ok(!/docs\.google\.com\/presentation|deckUrl/.test(read(path.join(SRC, "core", "digest.js"))), "the Slides report is not in the subscribers' digest");
});

test("form handler writes only to Form Responses and the Review Queue, and changes no data", () => {
  const fns = ["onIssueFormSubmit", "recentSubmissions_", "processedCompanies_", "notifyOwnerOfIssue_"].map(body).join("\n");
  const tabs = [...fns.matchAll(/sheet_\(TABS\.(\w+)\)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(tabs)].sort(), ["formResponses", "processed", "review"]);
  const writes = [...fns.matchAll(/(\w+)\.(appendRow|setValues?|clear\w*|deleteRows?|insertRows?)\(/g)].map((m) => m[1] + "." + m[2]);
  assert.deepEqual(writes.sort(), ["fr.appendRow", "rq.appendRow"]);
  assert.ok(!/UrlFetchApp|Drive\.|FormApp|setProperty|publishRelease|AtlasRelease/.test(body("onIssueFormSubmit")), "no fetch, Drive, release or property writes");
});

test("review decisions write only decided_at, decision and reply_text", () => {
  const fns = body("onEdit") + body("recordReviewDecisions_") + body("responsesWithEmail_");
  const writes = [...fns.matchAll(/\.(setValues?|appendRow|clear\w*)\(/g)].map((m) => m[1]);
  assert.deepEqual(writes, ["setValues"]);
  assert.match(fns, /col\("decided_at"\) \+ 1, 1, 3\)\.setValues/);
  assert.ok(!/email/.test(body("recordReviewDecisions_").replace(/has_email|withEmail|responsesWithEmail_/g, "")), "the email itself never leaves Form Responses");
});

test("weekly report: Drive only through drive.file files the script created, read-only sharing", () => {
  const rep = read(path.join(SRC, "app", "report.js"));
  assert.ok(!/DriveApp\./.test(allOps), "no DriveApp (it needs full Drive access)");
  assert.deepEqual([...rep.matchAll(/Drive\.Permissions\.create\(([^)]*)\)/g)].map((m) => m[1]), ['{ type: "anyone", role: "reader" }, deckId']);
  assert.match(body("runWeeklyReport_"), /readVerifiedRelease_\(\)/, "built from the verified release");
  assert.ok(!/TABS\.processed|TABS\.scoring|Draft/.test(body("readVerifiedRelease_")), "never from drafts");
});

test("web app: ?view=report returns only a validated Slides link", () => {
  assert.match(allWeb, /if \(params\.view === "report"\) return latestReportOutput_\(\);/);
  const deck = "https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789/edit?usp=sharing";
  assert.deepEqual(X.latestReport([["url", deck], ["date", "2026-12-21"], ["batch_id", "B-20261221-070000-v2"]]),
    { ok: true, url: deck, date: "2026-12-21", batch_id: "B-20261221-070000-v2" });
  assert.deepEqual(X.latestReport([]), { ok: false });
  assert.deepEqual(X.latestReport([["url", "https://evil.example/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit?usp=sharing"], ["date", "2026-12-21"], ["batch_id", "B"]]), { ok: false });
  assert.deepEqual(X.latestReport([["url", deck], ["date", "Dec 21"], ["batch_id", "B"]]), { ok: false });
  assert.deepEqual(X.latestReport([["url", deck + "#x"], ["date", "2026-12-21"], ["batch_id", "B"]]), { ok: false });
});

test("nightly start and health check: GitHub only through one dispatch call; the token never leaves the header", () => {
  const manifest = JSON.parse(read(path.join(SRC, "appsscript.json")));
  assert.deepEqual(manifest.urlFetchWhitelist, [
    "https://www.israelstartupatlas.com/",
    "https://israelstartupatlas.com/",
    "https://israel-startup-atlas.vercel.app/",
    "https://generativelanguage.googleapis.com/",
    "https://api.github.com/",
  ]);
  assert.equal((allOps.match(/api\.github\.com/g) || []).length, 1, "one GitHub URL, built in AtlasHealth.dispatchRequest");
  assert.equal((allOps.match(/GITHUB_DISPATCH_TOKEN"\)/g) || []).length, 3, "read in three places, never written");
  assert.ok(!/setProperty\("GITHUB_DISPATCH_TOKEN"/.test(allOps), "the owner sets the token by hand");
  const dispatch = body("dispatchAtlasUpdate_");
  assert.match(body("dispatchFull"), /dispatchAtlasUpdate_\("full"\)/);
  assert.match(body("dispatchQuick"), /dispatchAtlasUpdate_\("quick"\)/);
  assert.match(dispatch, /UrlFetchApp\.fetch\(req\.url, req\.options\)/);
  // a failed start: mailed at once (one mail per error per day), retried once 10 minutes later, never from the retry
  assert.match(dispatch, /if \(ok\) return;/);
  assert.match(dispatch, /var retryScheduled = !isRetry && !tokenMissing && scheduleDispatchRetry_\(mode\);/);
  assert.match(dispatch, /if \(!check\.due\) \{/);
  assert.match(dispatch, /if \(sendOwnerMail_\(mail\.subject, mail\.body\)\) setState_\("DISPATCH_MAILED", JSON\.stringify\(check\.sent\)\);/);
  assert.match(body("scheduleDispatchRetry_"), /deleteTriggers_\("retryAtlasDispatch"\);[\s\S]*newTrigger\("retryAtlasDispatch"\)\.timeBased\(\)\.after\(AtlasHealth\.DISPATCH_RETRY_MINUTES \* 60 \* 1000\)\.create\(\)/);
  const retry = body("retryAtlasDispatch");
  assert.match(retry, /^function retryAtlasDispatch\(\) \{\n  deleteTriggers_\("retryAtlasDispatch"\);/, "the one-off trigger removes itself first");
  assert.match(retry, /dispatchAtlasUpdate_\(mode, true\)/, "the retry never schedules another");
  for (const call of body("scheduleDispatchRetry_").match(/(log_|setState_)\([^;]*;/g) || []) {
    assert.ok(!/\b(token|req)\b/.test(call.replace(/"(?:[^"\\]|\\.)*"/g, '""')), "no token: " + call);
  }
  for (const call of dispatch.match(/(log_|sendOwnerMail_|setState_)\([^;]*;/g) || []) {
    const code = call.replace(/"(?:[^"\\]|\\.)*"/g, '""'); // the words of a message may say "token"; its values may not
    assert.ok(!/\b(token|req)\b/.test(code), "no token in logs, state or mail: " + call);
  }
  const check = body("morningHealthCheck") + body("fetchHealth_");
  assert.match(body("fetchHealth_"), /UrlFetchApp\.fetch\(base \+ "\/api\/health", \{ muteHttpExceptions: true, headers: \{ Accept: "application\/json" \} \}\)/);
  assert.ok(!/payload|method|readSubscribers_|sendSubscriberMail_/.test(check), "a plain GET; only the owner is mailed");
  assert.match(body("morningHealthCheck"), /if \(!AtlasHealth\.shouldMail\(problems, fresh\)\) return;/, "a quiet morning sends nothing");
  assert.match(read(path.join(SRC, "app", "menu.js")), /\.addItem\("Install all triggers", "installAllTriggers"\)/);
  const install = body("installAllTriggers");
  for (const f of ["installDispatchTriggers_", "installHealthCheckTrigger_", "installDailyTrigger", "installWeeklyReportTrigger"]) assert.ok(install.includes(f + "()"), f);
  assert.match(body("installDispatchTriggers_"), /newTrigger\("dispatchFull"\)\.timeBased\(\)\.everyDays\(1\)\.atHour\(3\)\.inTimezone\(HEALTH_TZ_\)/);
  assert.match(body("installDispatchTriggers_"), /QUICK_HOURS_\.forEach[\s\S]*newTrigger\("dispatchQuick"\)\.timeBased\(\)\.everyDays\(1\)\.atHour\(h\)\.inTimezone\(HEALTH_TZ_\)/);
  assert.match(allOps, /var QUICK_HOURS_ = \[7, 13, 19\];/);
  assert.match(body("installHealthCheckTrigger_"), /atHour\(9\)\.inTimezone\(HEALTH_TZ_\)/, "after the 07:00 quick run");
  assert.match(body("runWeeklyReport_"), /sendOwnerMail_\("Israel Startup Weekly: " \+ week, AtlasReport\.emailText\(data, url\) \+ AtlasHealth\.weeklyHiddenText\(fetchHealth_\(\)\)\)/,
    "the hidden list goes only into the owner's email, not the deck or the digest");
});
