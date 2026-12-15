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

test("email: MailApp in one function, only to the script's own user; no Gmail access", () => {
  assert.equal((allOps.match(/MailApp\./g) || []).length, 1, "a single MailApp call");
  const send = body("sendOwnerMail_");
  assert.match(send, /MailApp\.sendEmail\(\{ to: owner,/);
  assert.match(send, /var owner = Session\.getEffectiveUser\(\)\.getEmail\(\);/);
  assert.ok(!/\b(cc|bcc|replyTo)\b/.test(send), "no other recipients");
  assert.ok(!/GmailApp|Gmail\./.test(allOps + allWeb), "no Gmail service anywhere");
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
