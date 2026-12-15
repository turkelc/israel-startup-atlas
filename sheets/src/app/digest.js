/**
 * The weekly Israel Startup Digest by email (single opt-in). Decisions live in core/digest.js; this file runs them.
 *
 * Admin → Create digest forms: the subscribe form (linked from the Atlas as DIGEST_FORM_URL), the manage form
 * (unsubscribe, opened only from links in our emails), their triggers and the Subscribers tab. Re-running it keeps
 * the forms and refreshes their texts.
 *
 * onDigestSubscribe: an active row and one welcome email whose only link is Unsubscribe (limits in
 * AtlasDigest.LIMITS); the form response is deleted once handled. onDigestManage: unsubscribe → the address is
 * replaced by its hash (a confirm link from the double opt-in era still activates its pending row).
 * Admin → Activate pending subscribers: a one-time command for rows left pending by the double opt-in. The Monday trigger builds the "Israel Startup Digest" from the Atlas (/api/digest/weekly; skipped in a
 * week with no new round and no exit) and sends it to active subscribers, but only while DIGEST_ENABLED is "yes". Nothing in the code sets it to
 * "yes" except enableDigestSending, an Admin menu command that asks for confirmation.
 *
 * Tokens: token = HMAC(random nonce, DIGEST_TOKEN_SECRET). The tab stores the nonce and SHA-256(token), never the
 * token; the secret is a random value created here and kept only in Script Properties.
 *
 * Addresses exist only in the Subscribers tab: logs, errors and owner alerts carry counts and subscriber ids only.
 */
var EXEC_STARTED_ = Date.now(); // evaluated at the start of every execution
var DIGEST_TZ_ = "Asia/Jerusalem";
var DIGEST_TIME_BUDGET_MS_ = 270000; // stop sending after 4.5 minutes; Apps Script stops a run at 6
var DIGEST_CONTENT_COL_ = 10; // column J of the hidden Report Data tab holds this week's digest (JSON, in chunks)
var DIGEST_TOKEN_PLACEHOLDER_ = "ATLASTOKENPLACEHOLDER";

// -----------------------------------------------------------------------------------------------------------
// Admin

/** Admin: create the two forms once (re-running keeps them), the triggers, the secret and the Subscribers tab. */
function createDigestForms() {
  var ui = SpreadsheetApp.getUi();
  var result = withLock_("create_digest_forms", function () {
    var props = PropertiesService.getScriptProperties();
    var subscribe = openForm_(props.getProperty("DIGEST_SUBSCRIBE_FORM_ID")) || buildSubscribeForm_();
    var manage = openForm_(props.getProperty("DIGEST_MANAGE_FORM_ID")) || buildManageForm_();
    subscribeFormTexts_(subscribe);
    manage.setDescription("Opened from the Unsubscribe link in an Israel Startup Digest email. Press Submit to unsubscribe.")
      .setConfirmationMessage("Done. If you unsubscribed, you will get no more digest emails.");
    props.setProperty("DIGEST_SUBSCRIBE_FORM_ID", subscribe.getId());
    props.setProperty("DIGEST_MANAGE_FORM_ID", manage.getId());
    if (!props.getProperty("DIGEST_TOKEN_SECRET")) props.setProperty("DIGEST_TOKEN_SECRET", Utilities.getUuid() + Utilities.getUuid());
    props.setProperty("DIGEST_UNSUBSCRIBE_TEMPLATE", manageTemplate_(manage, AtlasDigest.ACTIONS.unsubscribe));
    props.setProperty("DIGEST_MANAGE_FORM_URL", manage.getPublishedUrl());
    if (props.getProperty("DIGEST_ENABLED") === null) props.setProperty("DIGEST_ENABLED", "no");

    ScriptApp.getProjectTriggers().forEach(function (t) {
      var h = t.getHandlerFunction();
      if (h === "onDigestSubscribe" || h === "onDigestManage") ScriptApp.deleteTrigger(t);
    });
    ScriptApp.newTrigger("onDigestSubscribe").forForm(subscribe).onFormSubmit().create();
    ScriptApp.newTrigger("onDigestManage").forForm(manage).onFormSubmit().create();
    setupSubscribers_(SpreadsheetApp.getActive());
    return { details: "subscribe " + subscribe.getId() + ", manage " + manage.getId(), url: subscribe.getPublishedUrl(),
      editSubscribe: subscribe.getEditUrl(), editManage: manage.getEditUrl() };
  });
  ui.alert("Digest forms ready",
    "Set this as the Vercel environment variable DIGEST_FORM_URL:\n\n" + result.url +
    "\n\nSending stays off until you run Admin → Enable digest sending.\n\nEdit the forms (optional):\n" + result.editSubscribe + "\n" + result.editManage,
    ui.ButtonSet.OK);
}

function openForm_(id) {
  if (!id) return null;
  try { return FormApp.openById(id); } catch (e) { return null; }
}

function baseFormSettings_(form) {
  form.setCollectEmail(false).setAllowResponseEdits(false).setLimitOneResponsePerUser(false).setShowLinkToRespondAgain(false).setProgressBar(false);
  try { form.setRequireLogin(false); } catch (e) { /* only for Workspace accounts */ }
  try { form.setPublished(true); } catch (e) { /* older forms are published on creation */ }
  return form;
}

function buildSubscribeForm_() {
  var F = AtlasDigest.FIELDS;
  var form = FormApp.create("Israel Startup Digest – weekly email from the Israel Startup Atlas");
  subscribeFormTexts_(form);
  form.addTextItem().setTitle(F.email).setRequired(true)
    .setValidation(FormApp.createTextValidation().requireTextIsEmail().setHelpText("An email address").build());
  form.addCheckboxItem().setTitle(F.consent).setChoiceValues([AtlasDigest.CONSENT]).setRequired(true);
  return baseFormSettings_(form);
}

/** The subscribe form's texts (single opt-in), set on new and existing forms. */
function subscribeFormTexts_(form) {
  form.setDescription("A weekly email with new funding rounds, new startups, exits and hiring growth in Israeli tech, each with its source. " +
    "It arrives on Mondays in weeks with new funding rounds or exits. Your address is used only for this email, and every email has an Unsubscribe link.")
    .setConfirmationMessage("Thank you, you are subscribed. A welcome email is on its way.");
  return form;
}

function buildManageForm_() {
  var F = AtlasDigest.FIELDS, A = AtlasDigest.ACTIONS;
  var form = FormApp.create("Manage your Israel Startup Digest subscription");
  form.setDescription("Opened from a link in an Israel Startup Digest email. Press Submit to confirm or unsubscribe.")
    .setConfirmationMessage("Done. If you unsubscribed, you will get no more digest emails.");
  form.addTextItem().setTitle(F.token).setHelpText("Filled in from the link in your email. Please do not change it.").setRequired(true);
  form.addMultipleChoiceItem().setTitle(F.action).setChoiceValues([A.confirm, A.unsubscribe]).setRequired(true);
  return baseFormSettings_(form);
}

/** The manage form's prefilled link for one action, with a {token} placeholder. */
function manageTemplate_(form, actionLabel) {
  var byTitle = {};
  form.getItems().forEach(function (it) { byTitle[it.getTitle()] = it; });
  var url = form.createResponse()
    .withItemResponse(byTitle[AtlasDigest.FIELDS.token].asTextItem().createResponse(DIGEST_TOKEN_PLACEHOLDER_))
    .withItemResponse(byTitle[AtlasDigest.FIELDS.action].asMultipleChoiceItem().createResponse(actionLabel))
    .toPrefilledUrl()
    .replace(DIGEST_TOKEN_PLACEHOLDER_, "{token}");
  if (!AtlasDigest.manageUrl(url, "00000000-0000-4000-8000-000000000000")) throw new Error("Could not build the manage form link.");
  return url;
}

function setupSubscribers_(ss) {
  var sh = plainTab_(ss, TABS.subscribers, AtlasDigest.HEADER, 1);
  sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), AtlasDigest.HEADER.length).setNumberFormat("@");
  sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) { p.remove(); });
  sh.protect().setDescription("Growth Signals: subscriber list, written by the digest forms. Private: never copy it elsewhere.").setWarningOnly(true);
  return sh;
}

/** Admin: the only place that turns sending on. Asks first. */
function enableDigestSending() {
  var ui = SpreadsheetApp.getUi();
  var active = readSubscribers_().rows.filter(function (r) { return r.status === AtlasDigest.STATUS.active; }).length;
  var answer = ui.alert("Enable digest sending?",
    "The Israel Startup Digest will go to " + active + " active subscriber(s) every Monday with a new funding round or exit.\n\nTurn sending on?",
    ui.ButtonSet.YES_NO);
  if (answer !== ui.Button.YES) { toast_("Digest sending unchanged."); return; }
  PropertiesService.getScriptProperties().setProperty("DIGEST_ENABLED", "yes");
  log_("digest_enable", "ok", active, 0, "sending on");
  toast_("Digest sending is on.");
}

/**
 * Admin, one time: rows left pending by the double opt-in become active (no email is sent). Asks first. The flow no
 * longer creates pending rows, so a second run finds none.
 */
function activatePendingSubscribers() {
  var ui = SpreadsheetApp.getUi();
  var list = readSubscribers_();
  var pending = list.rows.filter(function (r) { return r.status === AtlasDigest.STATUS.pending && AtlasDigest.isEmail(AtlasDigest.normEmail(r.email)); });
  if (!pending.length) { toast_("No pending subscribers."); return; }
  var answer = ui.alert("Activate pending subscribers?",
    pending.length + " subscriber(s) asked for the digest but did not confirm under the old double opt-in. Make them active? No email is sent now; they get the next digest, with its Unsubscribe link.",
    ui.ButtonSet.YES_NO);
  if (answer !== ui.Button.YES) { toast_("Nothing changed."); return; }
  var iso = new Date().toISOString();
  pending.forEach(function (r) {
    updateSubscriber_(list.sh, r, { status: AtlasDigest.STATUS.active, confirmed_at: iso, updated_at: iso });
  });
  log_("digest_activate_pending", "ok", pending.length, 0, "pending → active (one-time, single opt-in)");
  toast_(pending.length + " subscriber(s) are now active.");
}

/** Admin: turn sending off and cancel any scheduled continuation. */
function disableDigestSending() {
  PropertiesService.getScriptProperties().setProperty("DIGEST_ENABLED", "no");
  deleteTriggers_("digestContinue");
  log_("digest_disable", "ok", null, 0, "sending off");
  toast_("Digest sending is off.");
}

/**
 * Admin: a digest built now from the Atlas, to the owner only. Subscribers get nothing. A week that would be
 * skipped (no new round or exit) is still sent here, marked as such.
 */
function sendTestDigest() {
  var weekly = fetchWeeklyDigestData_();
  var content = AtlasDigest.digestContent(weekly, null, digestOptions_(weekly));
  var mail = AtlasDigest.personalize(content, prop_("DIGEST_MANAGE_FORM_URL", prop_("ATLAS_API_BASE", DEFAULT_ATLAS_API_BASE) + "/"));
  var tag = AtlasDigest.shouldSend(weekly) ? "[Test] " : "[Test, would be skipped: no new round or exit] ";
  var sent = sendOwnerMail_(tag + mail.subject, mail.text, mail.html);
  log_("digest_test", sent ? "ok" : "error", sent ? 1 : 0, 0, "test digest to the owner only (GTM section not included in tests)");
  toast_(sent ? "Test digest sent to you." : "Test digest not sent (no owner address or no quota).");
}

// -----------------------------------------------------------------------------------------------------------
// Form triggers

function formAnswers_(response) {
  var out = {};
  response.getItemResponses().forEach(function (ir) { out[ir.getItem().getTitle()] = ir.getResponse(); });
  return out;
}

/** Subscribe form trigger: an active row and one welcome email (only link: Unsubscribe), then the response is deleted. */
function onDigestSubscribe(e) {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(30000)) throw new Error("Digest subscribe handler busy; the response stays in the form.");
  var started = Date.now(), outcome = "ignored", reason = "";
  try {
    var sub = AtlasDigest.parseSubscribe(formAnswers_(e.response));
    var now = Date.now();
    var list = readSubscribers_();
    var dayKey = "DIGEST_WELCOMES_" + Utilities.formatDate(new Date(), DIGEST_TZ_, "yyyy-MM-dd");
    var welcomesToday = Number(getState_(dayKey) || 0);
    var decision = AtlasDigest.screenSubscribe(sub, list.rows, welcomesToday, now, AtlasDigest.isEmail(sub.email) ? sha256Hex_(sub.email) : null);
    reason = decision.reason;
    if (decision.action === "new" || decision.action === "activate") {
      var nonce = Utilities.getUuid();
      var token = tokenFor_(nonce);
      var iso = new Date(now).toISOString();
      var unsub = AtlasDigest.manageUrl(prop_("DIGEST_UNSUBSCRIBE_TEMPLATE", ""), token);
      if (!unsub) throw new Error("DIGEST_UNSUBSCRIBE_TEMPLATE is missing. Run Admin → Create digest forms.");
      var row;
      if (decision.action === "new") {
        row = { subscriber_id: "S-" + Utilities.getUuid().slice(0, 8), email: sub.email, status: AtlasDigest.STATUS.active, consent_text: AtlasDigest.CONSENT,
          subscribed_at: iso, confirm_sent_at: "", confirmed_at: iso, unsubscribed_at: "", token_hash: sha256Hex_(token), token_nonce: nonce, last_sent_week: "", updated_at: iso };
        list.sh.appendRow(AtlasDigest.HEADER.map(function (k) { return asText_(row[k]); }));
        row._row = list.sh.getLastRow();
      } else {
        row = decision.row;
        var changes = { status: AtlasDigest.STATUS.active, confirmed_at: iso, token_hash: sha256Hex_(token), token_nonce: nonce, updated_at: iso };
        updateSubscriber_(list.sh, row, changes);
        Object.keys(changes).forEach(function (k) { row[k] = changes[k]; });
      }
      outcome = "ok";
      if (sendSubscriberMail_(row, "welcome", AtlasDigest.welcomeEmail(unsub))) {
        updateSubscriber_(list.sh, row, { confirm_sent_at: iso }); // the welcome's time (column name kept)
        setState_(dayKey, welcomesToday + 1);
        reason = (decision.action === "new" ? "subscribed" : "pending → active") + ", welcome sent (" + row.subscriber_id + ")";
      } else {
        reason = (decision.action === "new" ? "subscribed" : "pending → active") + ", welcome not sent: mail quota low (" + row.subscriber_id + ")";
      }
    }
    deleteFormResponse_(e);
    log_("digest_subscribe", outcome, 1, Date.now() - started, reason);
  } finally {
    lock.releaseLock();
  }
}

/** Manage form trigger: confirm or unsubscribe by token, then the response is deleted from the form. */
function onDigestManage(e) {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(30000)) throw new Error("Digest manage handler busy; the response stays in the form.");
  var started = Date.now(), outcome = "ignored", reason = "";
  try {
    var req = AtlasDigest.parseManage(formAnswers_(e.response));
    if (!req) {
      reason = "invalid token or action";
    } else {
      var list = readSubscribers_();
      var hash = sha256Hex_(req.token);
      var row = list.rows.filter(function (r) { return r.token_hash === hash; })[0];
      if (!row) {
        reason = "unknown token";
      } else {
        var now = Date.now();
        var addressHash = String(row.email).indexOf("sha256:") === 0 ? String(row.email).slice(7) : sha256Hex_(AtlasDigest.normEmail(row.email));
        var r = AtlasDigest.applyManage(row, req.action, now, addressHash);
        if (!r.changes) {
          reason = r.reason;
        } else {
          if (r.changes.status !== AtlasDigest.STATUS.active) r.changes.token_nonce = ""; // no links for a row that left
          updateSubscriber_(list.sh, row, r.changes);
          Object.keys(r.changes).forEach(function (k) { row[k] = r.changes[k]; });
          outcome = "ok";
          reason = req.action + " → " + row.status + " (" + row.subscriber_id + ")";
          if (r.welcome) {
            var unsub = AtlasDigest.manageUrl(prop_("DIGEST_UNSUBSCRIBE_TEMPLATE", ""), req.token);
            if (unsub && !sendSubscriberMail_(row, "welcome", AtlasDigest.welcomeEmail(unsub))) reason += ", welcome not sent (quota)";
          }
        }
      }
    }
    deleteFormResponse_(e);
    log_("digest_manage", outcome, 1, Date.now() - started, reason);
  } finally {
    lock.releaseLock();
  }
}

/** The response leaves the form once handled: addresses and tokens stay only in the Subscribers tab. */
function deleteFormResponse_(e) {
  try { e.source.deleteResponse(e.response.getId()); } catch (err) { console.warn("could not delete a digest form response"); }
}

// -----------------------------------------------------------------------------------------------------------
// Weekly sending

/**
 * The Monday digest: data from the Atlas (/api/digest/weekly), the GTM section from the weekly report (or none).
 * Stores this week's digest, or nothing when the week has no new round and no exit, then sends (only while
 * DIGEST_ENABLED is "yes"). Never throws: errors become a log line and an owner alert.
 */
function runWeeklyDigest_(gtm) {
  var ready = false;
  try {
    ready = withLock_("digest_prepare", function () {
      var weekly = fetchWeeklyDigestData_();
      if (!AtlasDigest.shouldSend(weekly)) {
        writeDigestContent_(null);
        return { rows: 0, details: "no new funding round or exit this week: no digest" };
      }
      var content = AtlasDigest.digestContent(weekly, gtm, digestOptions_(weekly));
      writeDigestContent_(content);
      return { rows: weekly.rounds.length + weekly.exits.length, details: "digest for " + content.week + ": " + weekly.rounds.length + " rounds, " +
        weekly.new_companies.length + " new companies, " + weekly.exits.length + " exits, " + weekly.hiring.length + " hiring" + (gtm ? ", GTM section" : "") };
    }).rows > 0;
  } catch (e) {
    sendOwnerMail_("Israel Startup Digest: not prepared", "This week's digest could not be prepared, so nothing was sent:\n\n" +
      String(e && e.message ? e.message : e) + "\n\nSee the QA & Run Logs tab.");
    return;
  }
  if (ready) sendDigestSafely_();
}

/** GET /api/digest/weekly: public data only; the request carries nothing about subscribers. */
function fetchWeeklyDigestData_() {
  var base = prop_("ATLAS_API_BASE", DEFAULT_ATLAS_API_BASE);
  var res = UrlFetchApp.fetch(base + "/api/digest/weekly", { muteHttpExceptions: true, headers: { Accept: "application/json" } });
  if (res.getResponseCode() !== 200) throw new Error("Atlas /api/digest/weekly answered HTTP " + res.getResponseCode());
  var weekly;
  try { weekly = AtlasDigest.parseWeekly(JSON.parse(res.getContentText())); } catch (e) { weekly = null; }
  if (!weekly) throw new Error("Atlas /api/digest/weekly returned an unexpected answer (schema " + AtlasDigest.SCHEMA_VERSION + " expected)");
  return weekly;
}

function digestOptions_(weekly) {
  var today = Utilities.formatDate(new Date(), DIGEST_TZ_, "yyyy-MM-dd");
  var from = Date.parse(weekly.window.from);
  return {
    atlasBase: prop_("ATLAS_API_BASE", DEFAULT_ATLAS_API_BASE),
    weekOf: isNaN(from) ? today : Utilities.formatDate(new Date(from), DIGEST_TZ_, "yyyy-MM-dd"),
    week: AtlasDigest.weekId(today),
  };
}

/** One-time trigger target: the next part of this week's sending (after the quota or time limit). */
function digestContinue() {
  deleteTriggers_("digestContinue");
  sendDigestSafely_();
}

/** Sends, and turns any error into a log line and an owner alert without addresses. */
function sendDigestSafely_() {
  try {
    sendDigestBatch_();
  } catch (e) {
    var msg = String(e && e.message ? e.message : e);
    log_("digest_send", "error", null, 0, msg);
    sendOwnerMail_("Israel Startup Digest: sending stopped", "Sending the weekly digest stopped with an error:\n\n" + msg + "\n\nSee the QA & Run Logs tab.");
  }
}

function sendDigestBatch_() {
  withLock_("digest_send", function () {
    if (prop_("DIGEST_ENABLED", "no") !== "yes") return { rows: 0, details: "sending is off (DIGEST_ENABLED is not yes): nothing sent" };
    var content = readDigestContent_();
    if (!content) return { rows: 0, details: "no digest prepared" };
    var week = AtlasDigest.weekId(Utilities.formatDate(new Date(), DIGEST_TZ_, "yyyy-MM-dd"));
    var list = readSubscribers_();
    if (content.week !== week) {
      var dropped = AtlasDigest.recipients(list.rows, content.week).length;
      writeDigestContent_(null);
      return { rows: 0, details: "digest of " + content.week + " dropped in " + week + ": " + dropped + " unsent" };
    }
    var waiting = AtlasDigest.recipients(list.rows, week);
    var template = prop_("DIGEST_UNSUBSCRIBE_TEMPLATE", "");
    var budget = AtlasDigest.planSends(waiting.length, MailApp.getRemainingDailyQuota(), AtlasDigest.LIMITS.quotaReserve);
    var sent = 0, failed = 0, stopped = "";
    for (var i = 0; i < waiting.length; i++) {
      if (sent + failed >= budget) { stopped = "quota"; break; }
      if (Date.now() - EXEC_STARTED_ > DIGEST_TIME_BUDGET_MS_) { stopped = "time"; break; }
      var row = rereadSubscriber_(list.sh, waiting[i]._row); // a subscriber may have left since the list was read
      if (!row || AtlasDigest.recipients([row], week).length === 0) continue;
      var url = AtlasDigest.manageUrl(template, row.token_nonce ? tokenFor_(row.token_nonce) : "");
      if (!url) { failed++; continue; }
      try {
        if (!sendSubscriberMail_(row, "digest", AtlasDigest.personalize(content, url))) { stopped = "quota"; break; }
        updateSubscriber_(list.sh, row, { last_sent_week: week });
        sent++;
      } catch (e) {
        failed++;
        console.warn(String(e && e.message)); // the message names only the subscriber id
      }
    }
    var left = AtlasDigest.recipients(readSubscribers_().rows, week).length;
    if (left > 0 && stopped === "quota") {
      scheduleDigestContinue_(true);
      sendOwnerMail_("Israel Startup Digest: daily mail quota reached",
        sent + " sent, " + left + " left. The rest go out tomorrow at 09:00 Israel time (same week only).");
    } else if (left > 0 && stopped === "time") {
      scheduleDigestContinue_(false);
    }
    return { rows: sent, details: "week " + week + ": " + sent + " sent, " + failed + " failed, " + left + " left" + (stopped ? " (stopped: " + stopped + ")" : "") };
  });
}

/** tomorrow: next day 09:00 Israel time; otherwise in two minutes. Only one continuation is ever scheduled. */
function scheduleDigestContinue_(tomorrow) {
  deleteTriggers_("digestContinue");
  var at;
  if (tomorrow) {
    var day = Utilities.formatDate(new Date(Date.now() + 86400000), DIGEST_TZ_, "yyyy-MM-dd");
    var offset = Utilities.formatDate(new Date(), DIGEST_TZ_, "XXX");
    at = new Date(day + "T09:00:00" + offset);
  } else {
    at = new Date(Date.now() + 120000);
  }
  ScriptApp.newTrigger("digestContinue").timeBased().at(at).create();
}

function deleteTriggers_(handler) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === handler) ScriptApp.deleteTrigger(t); });
}

// -----------------------------------------------------------------------------------------------------------
// Storage

function tokenFor_(nonce) {
  var secret = PropertiesService.getScriptProperties().getProperty("DIGEST_TOKEN_SECRET");
  if (!secret) throw new Error("DIGEST_TOKEN_SECRET is missing. Run Admin → Create digest forms.");
  var bytes = Utilities.computeHmacSha256Signature(String(nonce), secret);
  return AtlasDigest.formatToken(bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, "0"); }).join(""));
}

/** { sh, rows } with each row an object keyed by HEADER plus _row (sheet row). optional: null when the tab is missing. */
function readSubscribers_(optional) {
  var sh = SpreadsheetApp.getActive().getSheetByName(TABS.subscribers);
  if (!sh) {
    if (optional) return null;
    throw new Error("Tab '" + TABS.subscribers + "' is missing. Run Growth Signals → Admin → Create digest forms first.");
  }
  var H = AtlasDigest.HEADER, n = sh.getLastRow() - 1;
  var values = n > 0 ? sh.getRange(2, 1, n, H.length).getValues() : [];
  return { sh: sh, rows: values.map(function (v, i) { return subscriberRow_(v, i + 2); }).filter(function (r) { return r.subscriber_id; }) };
}

function subscriberRow_(values, rowNumber) {
  var o = { _row: rowNumber };
  AtlasDigest.HEADER.forEach(function (k, j) { o[k] = values[j] instanceof Date ? values[j].toISOString() : String(values[j]); });
  return o;
}

function rereadSubscriber_(sh, rowNumber) {
  var r = subscriberRow_(sh.getRange(rowNumber, 1, 1, AtlasDigest.HEADER.length).getValues()[0], rowNumber);
  return r.subscriber_id ? r : null;
}

/** Writes only the named columns of one subscriber row. */
function updateSubscriber_(sh, row, changes) {
  Object.keys(changes).forEach(function (k) {
    var col = AtlasDigest.HEADER.indexOf(k);
    if (col === -1) throw new Error("unknown subscriber column " + k);
    sh.getRange(row._row, col + 1).setValue(asText_(changes[k]));
  });
}

/** This week's digest in column J of Report Data (no addresses in it). null clears it. */
function writeDigestContent_(content) {
  var sh = sheet_(TABS.reportData);
  sh.getRange(1, DIGEST_CONTENT_COL_, sh.getMaxRows(), 1).clearContent();
  if (!content) return;
  var s = JSON.stringify(content), parts = [];
  for (var i = 0; i < s.length; i += 40000) parts.push([s.slice(i, i + 40000)]);
  if (parts.length > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), parts.length - sh.getMaxRows());
  sh.getRange(1, DIGEST_CONTENT_COL_, parts.length, 1).setNumberFormat("@").setValues(parts);
}

function readDigestContent_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(TABS.reportData);
  if (!sh || sh.getLastRow() < 1) return null;
  var s = sh.getRange(1, DIGEST_CONTENT_COL_, sh.getLastRow(), 1).getValues().map(function (r) { return String(r[0]); }).join("");
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) { return null; }
}
