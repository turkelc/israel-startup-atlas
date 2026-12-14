/**
 * "Report a data issue": a Google Form created by this script, linked from every company page and /signals row
 * of the Atlas (prefilled with the company id and name).
 *
 * onIssueFormSubmit (installable form trigger) screens each submission with AtlasIssues and writes it to the
 * Form Responses tab with a status. Accepted ones become Pending "user_report" items in the Review Queue
 * (without the reporter's email) and the owner gets a short summary (at most 20 a day). Nothing in the Atlas
 * data changes automatically, and the script never emails a reporter.
 *
 * onEdit (simple trigger) records decided_at and decision when a Review Queue status is set, and drafts a reply
 * text for a resolved user report that came with an email.
 */
var ISSUE_PLACEHOLDER_ID_ = "999999999";
var ISSUE_PLACEHOLDER_NAME_ = "ATLASCOMPANYNAME";

/** Admin: create the form once (or show the existing one's prefill template). */
function createIssueForm() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActive();
  var result = withLock_("create_issue_form", function () {
    setupLists_(ss, AtlasDefaults.rules());
    setupReviewQueue_(ss);
    setupFormResponses_(ss);
    var props = PropertiesService.getScriptProperties();
    var form = null, id = props.getProperty("ISSUE_FORM_ID");
    if (id) { try { form = FormApp.openById(id); } catch (e) { form = null; } }
    var created = false;
    if (!form) {
      form = buildIssueForm_();
      props.setProperty("ISSUE_FORM_ID", form.getId());
      created = true;
    }
    ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "onIssueFormSubmit") ScriptApp.deleteTrigger(t); });
    ScriptApp.newTrigger("onIssueFormSubmit").forForm(form).onFormSubmit().create();
    var template = issuePrefillTemplate_(form);
    if (!template) throw new Error("Could not build the prefill template from the form.");
    return { details: (created ? "created " : "existing ") + form.getId(), template: template, editUrl: form.getEditUrl() };
  });
  ui.alert("Data issue form ready",
    "Set this as the Vercel environment variable ISSUE_FORM_PREFILL:\n\n" + result.template +
    "\n\nEdit the form here (optional):\n" + result.editUrl, ui.ButtonSet.OK);
}

function buildIssueForm_() {
  var F = AtlasIssues.FIELDS;
  var form = FormApp.create("Report a data issue – Israel Startup Atlas");
  form.setDescription("Tell us what is wrong about a company on the Israel Startup Atlas. Every report is reviewed by hand; nothing on the site changes automatically.")
    .setCollectEmail(false)
    .setAllowResponseEdits(false)
    .setLimitOneResponsePerUser(false)
    .setShowLinkToRespondAgain(false)
    .setProgressBar(false)
    .setConfirmationMessage("Thank you. We review every report by hand and correct the data when a public source confirms it.");
  try { form.setRequireLogin(false); } catch (e) { /* only for Workspace accounts */ }

  form.addTextItem().setTitle(F.company).setHelpText("Filled in from the page you came from.").setRequired(true);
  form.addTextItem().setTitle(F.company_id).setHelpText("Filled in from the page you came from. Please do not change it.").setRequired(true)
    .setValidation(FormApp.createTextValidation().requireWholeNumber().setHelpText("A number").build());
  form.addMultipleChoiceItem().setTitle(F.type).setChoiceValues(AtlasIssues.ISSUE_TYPES).setRequired(true);
  form.addParagraphTextItem().setTitle(F.details).setHelpText("What is wrong, and what is right? At least 10 characters.").setRequired(true)
    .setValidation(FormApp.createParagraphTextValidation().requireTextLengthGreaterThanOrEqualTo(AtlasIssues.LIMITS.minDetails).build());
  form.addTextItem().setTitle(F.source_url).setHelpText("A public page that shows the correct information.")
    .setValidation(FormApp.createTextValidation().requireTextIsUrl().setHelpText("A link starting with https://").build());
  form.addTextItem().setTitle(F.email).setHelpText(AtlasIssues.EMAIL_NOTE)
    .setValidation(FormApp.createTextValidation().requireTextIsEmail().setHelpText("An email address").build());
  try { form.setPublished(true); } catch (e) { /* older forms are published on creation */ }
  return form;
}

/** The prefilled link with {id} and {name} placeholders, as AtlasIssues.prefillTemplate checks it. */
function issuePrefillTemplate_(form) {
  var byTitle = {};
  form.getItems().forEach(function (it) { byTitle[it.getTitle()] = it; });
  var url = form.createResponse()
    .withItemResponse(byTitle[AtlasIssues.FIELDS.company].asTextItem().createResponse(ISSUE_PLACEHOLDER_NAME_))
    .withItemResponse(byTitle[AtlasIssues.FIELDS.company_id].asTextItem().createResponse(ISSUE_PLACEHOLDER_ID_))
    .toPrefilledUrl();
  return AtlasIssues.prefillTemplate(url.replace(ISSUE_PLACEHOLDER_NAME_, "{name}").replace(ISSUE_PLACEHOLDER_ID_, "{id}"));
}

/** Installable form trigger. Writes only to Form Responses and (when accepted) the Review Queue. */
function onIssueFormSubmit(e) {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(30000)) throw new Error("Data issue handler busy; the response stays in the form.");
  var started = Date.now();
  try {
    var answers = {};
    e.response.getItemResponses().forEach(function (ir) { answers[ir.getItem().getTitle()] = String(ir.getResponse()); });
    var report = AtlasIssues.parseResponse(answers);
    var responseId = e.response.getId();
    var now = e.response.getTimestamp() || new Date();
    var fingerprint = sha256Hex_(AtlasIssues.fingerprintText(report));
    var fr = sheet_(TABS.formResponses);
    var decision = AtlasIssues.screen(report, fingerprint, recentSubmissions_(fr, now.getTime()), processedCompanies_(), now.getTime());
    var accepted = decision.status === AtlasIssues.STATUS.accepted;
    var itemId = accepted ? "user_report:" + responseId : "";

    fr.appendRow([responseId, now.toISOString(), report.company, report.company_id, report.type, report.details, report.source_url,
      report.email, decision.status, decision.reason, fingerprint, itemId].map(asText_));
    if (accepted) {
      var rq = sheet_(TABS.review);
      rq.appendRow(AtlasIssues.reviewRow(report, responseId, now.toISOString()).map(asText_));
      notifyOwnerOfIssue_(report, rq);
    }
    log_("issue_report", accepted ? "ok" : "ignored", 1, Date.now() - started, decision.status + (decision.reason ? ": " + decision.reason : ""));
  } finally {
    lock.releaseLock();
  }
}

/** Submissions of the last 24 hours, for the duplicate and rate checks. */
function recentSubmissions_(fr, nowMs) {
  var n = fr.getLastRow() - 1;
  if (n <= 0) return [];
  var start = Math.max(2, fr.getLastRow() - 499); // the last 500 rows hold far more than a day at the limits
  var H = AtlasIssues.RESPONSES_HEADER;
  return fr.getRange(start, 1, fr.getLastRow() - start + 1, H.length).getValues().map(function (r) {
    var at = r[H.indexOf("submitted_at")];
    return { at: at instanceof Date ? at.getTime() : Date.parse(String(at)), email: String(r[H.indexOf("email")]),
      fingerprint: String(r[H.indexOf("fingerprint")]), status: String(r[H.indexOf("status")]) };
  }).filter(function (h) { return !isNaN(h.at) && nowMs - h.at < 86400000; });
}

/** { company_id: name } from the current batch in Processed Signals. */
function processedCompanies_() {
  var sh = sheet_(TABS.processed);
  var n = sh.getLastRow() - 1;
  var out = {};
  if (n <= 0) return out;
  var idCol = LAYOUT.processedHeader.indexOf("company_id") + 1, nameCol = LAYOUT.processedHeader.indexOf("name") + 1;
  var ids = sh.getRange(2, idCol, n, 1).getValues(), names = sh.getRange(2, nameCol, n, 1).getValues();
  ids.forEach(function (r, i) { if (r[0] !== "") out[String(r[0])] = String(names[i][0]); });
  return out;
}

/** At most LIMITS.ownerMailsPerDay summaries a day; the reporter's email is never in them. */
function notifyOwnerOfIssue_(report, rq) {
  var day = Utilities.formatDate(new Date(), "Asia/Jerusalem", "yyyy-MM-dd");
  var key = "ISSUE_MAILS_" + day;
  var sent = Number(getState_(key) || 0);
  if (sent >= AtlasIssues.LIMITS.ownerMailsPerDay) return;
  var n = rq.getLastRow() - 1;
  var pending = n > 0 ? rq.getRange(2, 3, n, 4).getValues().filter(function (r) { return r[0] === "user_report" && r[3] === "Pending"; }).length : 0;
  var m = AtlasIssues.ownerSummary(report, { pending: pending });
  if (sendOwnerMail_(m.subject, m.body)) setState_(key, sent + 1);
}

/**
 * Simple trigger: when a Review Queue status is changed by hand, record the decision and its date, and draft a
 * reply for a resolved user report that has an email. Runs only for edits that touch the status column.
 */
function onEdit(e) {
  if (!e || !e.range) return;
  var sh = e.range.getSheet();
  if (sh.getName() !== TABS.review) return;
  var statusCol = LAYOUT.reviewHeader.indexOf("status") + 1;
  if (e.range.getColumn() > statusCol || e.range.getLastColumn() < statusCol || e.range.getLastRow() < 2) return;
  recordReviewDecisions_(sh, Math.max(2, e.range.getRow()), e.range.getLastRow());
}

function recordReviewDecisions_(sh, fromRow, toRow) {
  var H = LAYOUT.reviewHeader, col = function (k) { return H.indexOf(k); };
  var rows = sh.getRange(fromRow, 1, toRow - fromRow + 1, H.length).getValues();
  var withEmail = null;
  rows.forEach(function (r, i) {
    if (!r[col("item_id")]) return;
    var type = String(r[col("type")]);
    if (type === "user_report" && withEmail === null) withEmail = responsesWithEmail_();
    var d = AtlasIssues.decisionFor({
      type: type, status: String(r[col("status")]), company: AtlasIssues.companyFromSubject(r[col("subject")]),
      has_email: type === "user_report" && !!withEmail[String(r[col("ref")])],
    }, nowIso_());
    if (!d || String(r[col("decision")]) === d.decision) return; // unchanged: keep the first decision date
    sh.getRange(fromRow + i, col("decided_at") + 1, 1, 3).setValues([[d.decided_at, d.decision, d.reply_text]]);
  });
}

/** { response_id: true } for form responses that came with an email. Only the flag leaves Form Responses. */
function responsesWithEmail_() {
  var fr = SpreadsheetApp.getActive().getSheetByName(TABS.formResponses);
  var out = {};
  if (!fr || fr.getLastRow() < 2) return out;
  var H = AtlasIssues.RESPONSES_HEADER;
  fr.getRange(2, 1, fr.getLastRow() - 1, H.length).getValues().forEach(function (r) {
    if (String(r[H.indexOf("email")]).trim()) out[String(r[H.indexOf("response_id")])] = true;
  });
  return out;
}
