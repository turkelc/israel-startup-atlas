/**
 * Growth Signals core: "Report a data issue" submissions. Plain JavaScript (Apps Script and Node).
 *
 * A form submission is checked here and either accepted (it becomes a Pending "user_report" item in the Review
 * Queue) or ignored (it stays in the Form Responses tab with the reason). Nothing in the Atlas data changes
 * automatically. The reporter's email is kept only in Form Responses: never in the Review Queue, never in a
 * notification, never in a reply sent by the script (the script sends none; it only drafts a reply text).
 */
var AtlasIssues = (function () {
  var ISSUE_TYPES = ["Wrong company details", "Not an Israeli company", "Wrong funding data", "Wrong sector", "Duplicate of another company", "Other"];
  var FIELDS = {
    company: "Company",
    company_id: "Company id",
    type: "What kind of issue?",
    details: "What is wrong?",
    source_url: "Source link (optional)",
    email: "Your email (optional)",
  };
  var EMAIL_NOTE = "Optional. Used only to reply about this report, never shared or added to any list.";
  var STATUS = {
    accepted: "Accepted",
    invalid: "Ignored – invalid",
    duplicate: "Ignored – duplicate",
    rateEmail: "Ignored – too many from this email",
    rateGlobal: "Ignored – too many this hour",
  };
  var LIMITS = { perEmailDay: 3, acceptedPerHour: 20, ownerMailsPerDay: 20, minDetails: 10, maxDetails: 5000, maxUrl: 500, maxEmail: 254 };
  var RESOLVED = { "Resolved – fixed": "fixed", "Resolved – no change": "no change" };
  var DECISIONS = { Approved: "approved", Rejected: "rejected", "Resolved – fixed": "fixed", "Resolved – no change": "no change" };
  var RESPONSES_HEADER = ["response_id", "submitted_at", "company", "company_id", "issue_type", "details", "source_url", "email", "status", "reason", "fingerprint", "review_item"];
  var HOUR = 3600000, DAY = 24 * HOUR;

  function str(v) { return v === null || v === undefined ? "" : String(v).trim(); }
  function normName(s) { return str(s).toLowerCase().replace(/\s+/g, " "); }
  function normEmail(s) { return str(s).toLowerCase(); }

  /** answers: { [item title]: answer } as the form returns them. */
  function parseResponse(answers) {
    var a = answers || {};
    return {
      company: str(a[FIELDS.company]), company_id: str(a[FIELDS.company_id]), type: str(a[FIELDS.type]),
      details: str(a[FIELDS.details]), source_url: str(a[FIELDS.source_url]), email: str(a[FIELDS.email]),
    };
  }

  function isHttpUrl(s) {
    if (!s || s.length > LIMITS.maxUrl || /\s/.test(s)) return false;
    return /^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?(\/[^\s]*)?$/i.test(s);
  }
  function isEmail(s) {
    return !!s && s.length <= LIMITS.maxEmail && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
  }

  /** companies: { [company_id]: name } from Processed Signals. */
  function validate(r, companies) {
    var errors = [];
    if (!/^[1-9]\d{0,9}$/.test(r.company_id)) errors.push("company id is not a number");
    else if (!Object.prototype.hasOwnProperty.call(companies, r.company_id)) errors.push("company id " + r.company_id + " is not in Processed Signals");
    else if (normName(companies[r.company_id]) !== normName(r.company)) errors.push("company name does not match id " + r.company_id);
    if (ISSUE_TYPES.indexOf(r.type) < 0) errors.push("unknown issue type");
    if (r.details.length < LIMITS.minDetails) errors.push("details shorter than " + LIMITS.minDetails + " characters");
    if (r.details.length > LIMITS.maxDetails) errors.push("details longer than " + LIMITS.maxDetails + " characters");
    if (r.source_url && !isHttpUrl(r.source_url)) errors.push("source link is not an http(s) URL");
    if (r.email && !isEmail(r.email)) errors.push("email is not well formed");
    return { ok: errors.length === 0, errors: errors };
  }

  /** The text two identical reports share (the caller hashes it). */
  function fingerprintText(r) {
    return [r.company_id, r.type, normName(r.details), str(r.source_url).toLowerCase()].join("\u0001");
  }

  /**
   * Decide what happens to a report. history: earlier submissions [{ at (ms), email, fingerprint, status }].
   * Order: invalid, duplicate (same report accepted in the last 24 hours), more than 3 per email in 24 hours,
   * more than 20 accepted in the last hour overall.
   */
  function screen(r, fingerprint, history, companies, nowMs) {
    var v = validate(r, companies);
    if (!v.ok) return { status: STATUS.invalid, reason: v.errors.join("; ") };
    var day = history.filter(function (h) { return nowMs - h.at >= 0 && nowMs - h.at < DAY; });
    if (day.some(function (h) { return h.fingerprint === fingerprint && h.status === STATUS.accepted; })) {
      return { status: STATUS.duplicate, reason: "same report accepted in the last 24 hours" };
    }
    if (r.email) {
      var mine = day.filter(function (h) { return normEmail(h.email) === normEmail(r.email); }).length;
      if (mine >= LIMITS.perEmailDay) return { status: STATUS.rateEmail, reason: "more than " + LIMITS.perEmailDay + " reports from this email in 24 hours" };
    }
    var hour = day.filter(function (h) { return nowMs - h.at < HOUR && h.status === STATUS.accepted; }).length;
    if (hour >= LIMITS.acceptedPerHour) return { status: STATUS.rateGlobal, reason: "more than " + LIMITS.acceptedPerHour + " accepted reports in the last hour" };
    return { status: STATUS.accepted, reason: "" };
  }

  function clip(s, n) { s = str(s); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

  /** The Review Queue row for an accepted report (reviewHeader order). No reporter email. */
  function reviewRow(r, responseId, createdIso) {
    return [
      "user_report:" + responseId, createdIso, "user_report", r.company + " (id " + r.company_id + ")",
      r.type + ": " + clip(r.details, 1500) + (r.source_url ? " | Source: " + r.source_url : ""),
      "Pending", "", responseId, "", "", "",
    ];
  }

  /**
   * After a reviewer changes a Review Queue status: what to write in decided_at, decision and reply_text.
   * Returns null when nothing should be written (blank or Pending clears nothing: the earlier decision stays
   * visible until a new one is made). A reply text is drafted only for a resolved user report with an email.
   */
  function decisionFor(item, nowIso) {
    var decision = DECISIONS[item.status];
    if (!decision) return null;
    var reply = "";
    if (item.type === "user_report" && RESOLVED[item.status] && item.has_email) reply = replyText(RESOLVED[item.status], item.company);
    return { decided_at: nowIso, decision: decision, reply_text: reply };
  }

  /** A ready-to-send reply. The owner sends it by hand, if at all; the script never emails a reporter. */
  function replyText(outcome, company) {
    var hello = "Hello,\n\nThank you for reporting an issue with " + (company || "a company") + " on the Israel Startup Atlas.";
    var body = outcome === "fixed"
      ? " We checked your report and corrected the data. The correction appears on the site after the next data update."
      : " We checked your report against our sources and kept the data as it is. If you have a public source that shows otherwise, you are welcome to send another report with the link.";
    return hello + body + "\n\nBest regards,\nIsrael Startup Atlas";
  }

  /** The company name from a Review Queue subject "Name (id 12)". */
  function companyFromSubject(subject) {
    var m = str(subject).match(/^(.*) \(id \d+\)$/);
    return m ? m[1] : str(subject);
  }

  /** Notification for the owner about an accepted report. Never includes the reporter's email. */
  function ownerSummary(r, counts) {
    return {
      subject: "Atlas data issue: " + clip(r.company, 80) + " (" + r.type + ")",
      body: [
        "A new data issue report is waiting in the Review Queue.",
        "",
        "Company: " + r.company + " (id " + r.company_id + ")",
        "Issue: " + r.type,
        "Details: " + clip(r.details, 1500),
        "Source: " + (r.source_url || "none given"),
        "Reply possible: " + (r.email ? "yes (the email is in the Form Responses tab)" : "no email given"),
        "",
        "Pending user reports: " + counts.pending + ". Nothing in the Atlas changes until you review it.",
      ].join("\n"),
    };
  }

  /**
   * The prefilled link template for the Atlas (ISSUE_FORM_PREFILL): the form's prefilled URL with the
   * placeholders written as {id} and {name}. Returns null when the URL does not look like a Google Form link.
   */
  function prefillTemplate(prefilledUrl) {
    var url = str(prefilledUrl).replace(/%7Bid%7D/gi, "{id}").replace(/%7Bname%7D/gi, "{name}");
    if (!/^https:\/\/docs\.google\.com\/forms\/d\/e\/[A-Za-z0-9_-]+\/viewform\?/.test(url)) return null;
    if (url.split("{id}").length !== 2 || url.split("{name}").length !== 2) return null;
    return url;
  }

  return {
    ISSUE_TYPES: ISSUE_TYPES, FIELDS: FIELDS, EMAIL_NOTE: EMAIL_NOTE, STATUS: STATUS, LIMITS: LIMITS, RESOLVED: RESOLVED,
    RESPONSES_HEADER: RESPONSES_HEADER,
    parseResponse: parseResponse, validate: validate, fingerprintText: fingerprintText, screen: screen, reviewRow: reviewRow,
    decisionFor: decisionFor, replyText: replyText, companyFromSubject: companyFromSubject, ownerSummary: ownerSummary,
    prefillTemplate: prefillTemplate, isHttpUrl: isHttpUrl, isEmail: isEmail,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasIssues;
