/**
 * Growth Signals operations sheet: names, settings and small helpers shared by the app files.
 * Secrets (the Gemini key) live only in Script Properties, never in code or in the sheet.
 */
var TABS = {
  overview: "Overview",
  scoring: "Scoring Rules",
  classification: "Job Classification",
  productFit: "Product Fit Rules",
  simulator: "Score Simulator",
  processed: "Processed Signals",
  briefs: "AI Briefs",
  review: "Review Queue",
  release: "Release",
  logs: "QA & Run Logs",
  lists: "Lists",
  formResponses: "Form Responses",
  reportBaseline: "Report Baseline",
  reportData: "Report Data",
  subscribers: "Subscribers",
};

var DEFAULT_ATLAS_API_BASE = "https://israel-startup-atlas.vercel.app";

function prop_(key, fallback) {
  var v = PropertiesService.getScriptProperties().getProperty(key);
  return v === null || v === "" ? fallback : v;
}

function setState_(key, value) {
  PropertiesService.getScriptProperties().setProperty("STATE_" + key, String(value));
}

function getState_(key) {
  return PropertiesService.getScriptProperties().getProperty("STATE_" + key);
}

function sheet_(name) {
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error("Tab '" + name + "' is missing. Run Growth Signals → Set up sheet first.");
  return sh;
}

function nowIso_() {
  return new Date().toISOString();
}

function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, "0"); }).join("");
}

/** One run at a time: menu actions and the daily trigger share a script lock. */
function withLock_(action, fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error("Another Growth Signals run is in progress. Try again in a minute.");
  var started = Date.now();
  try {
    var result = fn();
    log_(action, "ok", result && result.rows, Date.now() - started, result && result.details);
    return result;
  } catch (e) {
    log_(action, "error", null, Date.now() - started, String(e && e.message ? e.message : e));
    throw e;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Text from outside data (job titles, company names) written as plain text: Sheets would turn a value starting
 * with = + - @ into a formula. The leading apostrophe is not part of the value that getValues returns.
 */
function asText_(v) {
  var s = v === null || v === undefined ? "" : String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

/** Cells hold at most 50,000 characters. */
function cellJson_(obj) {
  var s = JSON.stringify(obj);
  return s.length > 49000 ? s.slice(0, 48990) + "…[cut]" : s;
}

function toast_(msg) {
  try { SpreadsheetApp.getActive().toast(msg, "Growth Signals", 8); } catch (e) { /* no UI in triggers */ }
}

/**
 * Email to the owner of the script (the account that runs it), never to anyone else: the weekly report link, data
 * issue summaries, digest alerts and the test digest. Returns false when no address is known or the quota is used up.
 * The only other sender is sendSubscriberMail_.
 */
function sendOwnerMail_(subject, body, htmlBody) {
  var owner = Session.getEffectiveUser().getEmail();
  if (!owner) { console.warn("owner email unknown: mail skipped"); return false; }
  if (MailApp.getRemainingDailyQuota() < 1) { console.warn("daily mail quota used up: owner mail skipped"); return false; }
  var message = { to: owner, subject: subject, body: body, name: MAIL_SENDER_NAME_ };
  if (htmlBody) message.htmlBody = htmlBody;
  MailApp.sendEmail(message);
  return true;
}

var MAIL_SENDER_NAME_ = "Israel Startup Atlas";

/**
 * The only email to anyone other than the owner: one digest subscriber, by kind. A confirmation request goes only to
 * a pending row, a welcome or a digest only to an active (confirmed) row. Keeps the daily quota reserve for the
 * owner's alerts: returns false instead of sending when the quota is at the reserve. An error never carries the
 * address (only the subscriber id).
 */
function sendSubscriberMail_(row, kind, content) {
  var S = AtlasDigest.STATUS;
  var allowed = kind === "confirm" ? row.status === S.pending : (kind === "welcome" || kind === "digest") && row.status === S.active;
  if (!allowed) throw new Error("subscriber mail refused: " + kind + " for a " + row.status + " subscriber (" + row.subscriber_id + ")");
  var to = AtlasDigest.normEmail(row.email);
  if (!AtlasDigest.isEmail(to)) throw new Error("subscriber mail refused: no address for " + row.subscriber_id);
  if (MailApp.getRemainingDailyQuota() <= AtlasDigest.LIMITS.quotaReserve) return false;
  try {
    MailApp.sendEmail({ to: to, subject: content.subject, body: content.text, htmlBody: content.html, name: MAIL_SENDER_NAME_ });
  } catch (e) {
    throw new Error("sending to subscriber " + row.subscriber_id + " failed"); // the original message may contain the address
  }
  return true;
}
