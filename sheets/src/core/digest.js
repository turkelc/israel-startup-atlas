/**
 * Growth Signals core: the weekly "GTM Signals digest" email. Plain JavaScript (Apps Script and Node).
 *
 * Subscriptions are double opt-in, through two Google Forms: the subscribe form (email + consent) and the manage
 * form (token + action: confirm or unsubscribe). Nothing here sends mail or touches a sheet; the app layer does,
 * with the decisions made here. A subscriber's token is an HMAC of a random nonce (see formatToken); the tab stores
 * the nonce and the token's SHA-256 hash, never the token.
 *
 * Privacy: email addresses exist only in the Subscribers tab. An unsubscribed or expired row keeps only a hash of
 * the address. Nothing in this file puts an address in a log line.
 */
var AtlasDigest = (function () {
  var CONSENT = "I agree to receive a weekly email, unsubscribe anytime";
  var FIELDS = { email: "Your email", consent: "Consent", token: "Token", action: "What would you like to do?" };
  var ACTIONS = { confirm: "Confirm my subscription", unsubscribe: "Unsubscribe" };
  var STATUS = { pending: "pending", active: "active", unsubscribed: "unsubscribed", expired: "expired" };
  var HEADER = ["subscriber_id", "email", "status", "consent_text", "subscribed_at", "confirm_sent_at", "confirmed_at", "unsubscribed_at",
    "token_hash", "token_nonce", "last_sent_week", "updated_at"];
  var LIMITS = { confirmPerEmailHours: 24, confirmsPerDay: 20, pendingDays: 7, quotaReserve: 10, sectionItems: 8, inferredItems: 5 };
  var HOUR = 3600000, DAY = 24 * HOUR;

  function deps() {
    if (typeof require !== "undefined") return { Report: require("./report.js") };
    return { Report: AtlasReport };
  }

  function str(v) { return v === null || v === undefined ? "" : String(v).trim(); }
  function normEmail(s) { return str(s).toLowerCase(); }
  function isEmail(s) { return !!s && s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s); }
  function isToken(s) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(str(s).toLowerCase()); }
  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function ms(v) { if (v instanceof Date) return v.getTime(); var t = Date.parse(str(v)); return isNaN(t) ? null : t; }

  // ---------------------------------------------------------------------------------------------------------
  // Subscriptions

  /** answers: { [item title]: answer } of the subscribe form (a checkbox answer is a list). */
  function parseSubscribe(answers) {
    var a = answers || {};
    var consent = a[FIELDS.consent];
    var list = Array.isArray(consent) ? consent : consent ? [consent] : [];
    return { email: normEmail(a[FIELDS.email]), consent: list.map(str).indexOf(CONSENT) !== -1 };
  }

  /**
   * What to do with a subscribe submission. rows: [{ email, status, confirm_sent_at }] from the Subscribers tab;
   * confirmsToday: confirmation emails sent today. Returns { action: "new" | "resend" | "ignore", reason, row? }.
   * An address that is already active gets no email (and the response does not say whether it is subscribed).
   */
  function screenSubscribe(sub, rows, confirmsToday, nowMs) {
    if (!isEmail(sub.email)) return { action: "ignore", reason: "invalid email" };
    if (!sub.consent) return { action: "ignore", reason: "no consent" };
    var mine = rows.filter(function (r) { return normEmail(r.email) === sub.email && (r.status === STATUS.pending || r.status === STATUS.active); });
    if (mine.some(function (r) { return r.status === STATUS.active; })) return { action: "ignore", reason: "already active" };
    var pending = mine[0] || null;
    var sent = pending ? ms(pending.confirm_sent_at) : null;
    if (sent !== null && nowMs - sent < LIMITS.confirmPerEmailHours * HOUR) return { action: "ignore", reason: "confirmation already sent in the last 24 hours" };
    if (confirmsToday >= LIMITS.confirmsPerDay) return { action: "ignore", reason: "daily confirmation limit reached" };
    return pending ? { action: "resend", reason: "", row: pending } : { action: "new", reason: "" };
  }

  /** answers of the manage form → { token, action: "confirm" | "unsubscribe" } or null. */
  function parseManage(answers) {
    var a = answers || {};
    var token = str(a[FIELDS.token]).toLowerCase();
    var act = str(a[FIELDS.action]);
    var action = act === ACTIONS.confirm ? "confirm" : act === ACTIONS.unsubscribe ? "unsubscribe" : null;
    return isToken(token) && action ? { token: token, action: action } : null;
  }

  /**
   * The new state of a subscriber row after a manage action. emailHash: hash of the address (the caller computes it),
   * stored instead of the address once a subscriber leaves. Returns { changes, welcome } or { changes: null, reason }.
   */
  function applyManage(row, action, nowMs, emailHash) {
    var iso = new Date(nowMs).toISOString();
    if (action === "confirm") {
      if (row.status === STATUS.active) return { changes: null, reason: "already active" };
      if (row.status !== STATUS.pending) return { changes: null, reason: "not pending (" + row.status + ")" };
      var sent = ms(row.confirm_sent_at);
      if (sent === null || nowMs - sent > LIMITS.pendingDays * DAY) return { changes: { status: STATUS.expired, email: "sha256:" + emailHash, updated_at: iso }, reason: "confirmation link expired" };
      return { changes: { status: STATUS.active, confirmed_at: iso, updated_at: iso }, welcome: true };
    }
    if (action === "unsubscribe") {
      if (row.status === STATUS.unsubscribed) return { changes: null, reason: "already unsubscribed" };
      return { changes: { status: STATUS.unsubscribed, email: "sha256:" + emailHash, unsubscribed_at: iso, updated_at: iso } };
    }
    return { changes: null, reason: "unknown action" };
  }

  /** Pending rows whose confirmation is older than 7 days. */
  function expiredPending(rows, nowMs) {
    return rows.filter(function (r) {
      var sent = ms(r.confirm_sent_at);
      if (sent === null) sent = ms(r.subscribed_at); // the confirmation was not sent (quota): counted from the request
      return r.status === STATUS.pending && (sent === null || nowMs - sent > LIMITS.pendingDays * DAY);
    });
  }

  /**
   * A subscriber's token, shaped like a UUID, from the hex HMAC of their random nonce under a secret kept in Script
   * Properties. The sheet stores the nonce and the token's hash, never the token, so the sheet alone cannot make links.
   */
  function formatToken(hex) {
    var h = str(hex).toLowerCase().replace(/[^0-9a-f]/g, "");
    if (h.length < 32) return null;
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20, 32);
  }

  // ---------------------------------------------------------------------------------------------------------
  // Sending

  /** ISO week of a YYYY-MM-DD date, e.g. "2026-W51". */
  function weekId(day) {
    var m = str(day).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    var dow = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dow);
    var y0 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    var w = Math.ceil(((d - y0) / DAY + 1) / 7);
    return d.getUTCFullYear() + "-W" + (w < 10 ? "0" : "") + w;
  }

  /** A week without a new release is skipped: no digest at all. */
  function shouldSend(meta) {
    return !meta.same_batch;
  }

  /** How many to send now, keeping a reserve of the daily quota for alerts to the owner. */
  function planSends(waiting, remainingQuota, reserve) {
    var r = reserve === undefined ? LIMITS.quotaReserve : reserve;
    return Math.max(0, Math.min(waiting, Math.floor(remainingQuota) - r));
  }

  /** Subscribers who should get this week's digest. */
  function recipients(rows, week) {
    return rows.filter(function (r) { return r.status === STATUS.active && isEmail(normEmail(r.email)) && str(r.last_sent_week) !== week; });
  }

  /** The manage form link for one token: the template has {token} (the action is fixed in the template). */
  function manageUrl(template, token) {
    if (!/^https:\/\/docs\.google\.com\/forms\/d\/e\/[A-Za-z0-9_-]+\/viewform\?/.test(str(template)) || str(template).split("{token}").length !== 2 || !isToken(token)) return null;
    return template.replace("{token}", encodeURIComponent(token));
  }

  // ---------------------------------------------------------------------------------------------------------
  // Content

  var FOOTER_TEXT = "You get this email because you subscribed to the GTM Signals digest of the Israel Startup Atlas and confirmed it.";

  function layout(title, bodyHtml, footerHtml) {
    return '<div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;max-width:640px;margin:0 auto;line-height:1.45">' +
      '<div style="background:#0B1F44;color:#fff;padding:16px 20px;border-radius:8px 8px 0 0"><div style="font-size:12px;opacity:.8">Israel Startup Atlas</div>' +
      '<div style="font-size:20px;font-weight:bold">' + esc(title) + "</div></div>" +
      '<div style="border:1px solid #e2e8f0;border-top:0;padding:16px 20px;border-radius:0 0 8px 8px">' + bodyHtml + "</div>" +
      '<div style="font-size:11px;color:#64748b;padding:12px 4px">' + footerHtml + "</div></div>";
  }
  function link(url, text) { return url ? '<a href="' + esc(url) + '" style="color:#2563EB">' + esc(text) + "</a>" : esc(text); }

  /** The confirmation request (the only email an unconfirmed address ever gets). */
  function confirmEmail(confirmUrl, atlasBase) {
    var text = [
      "Please confirm your subscription to the weekly GTM Signals digest of the Israel Startup Atlas:",
      confirmUrl,
      "",
      "Open the link and press Submit. If you did not ask for this, ignore this email: you will not hear from us again.",
      "The link expires in " + LIMITS.pendingDays + " days.",
      "",
      atlasBase + "/signals",
    ].join("\n");
    var html = layout("Confirm your subscription",
      "<p>Please confirm your subscription to the weekly GTM Signals digest.</p>" +
      '<p><a href="' + esc(confirmUrl) + '" style="display:inline-block;background:#2563EB;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Confirm my subscription</a></p>' +
      "<p>Open the link and press Submit. If you did not ask for this, ignore this email: you will not hear from us again. The link expires in " + LIMITS.pendingDays + " days.</p>",
      link(atlasBase + "/signals", "Israel Startup Atlas · Growth Signals"));
    return { subject: "Confirm your GTM Signals digest subscription", text: text, html: html };
  }

  function welcomeEmail(unsubscribeUrl, atlasBase) {
    var text = [
      "You are subscribed to the weekly GTM Signals digest of the Israel Startup Atlas.",
      "It arrives on Mondays when a new release is published: new funding rounds, executive hiring and tier changes, each with its source.",
      "",
      atlasBase + "/signals",
      "",
      "Unsubscribe anytime: " + unsubscribeUrl,
    ].join("\n");
    var html = layout("You are subscribed",
      "<p>You will get the GTM Signals digest on Mondays when a new release is published: new funding rounds, executive hiring and tier changes, each with its source.</p>" +
      "<p>" + link(atlasBase + "/signals", "Open Growth Signals on the Atlas") + "</p>",
      esc(FOOTER_TEXT) + " " + link(unsubscribeUrl, "Unsubscribe"));
    return { subject: "Welcome to the GTM Signals digest", text: text, html: html };
  }

  /**
   * The weekly digest from AtlasReport.weeklyReportData. The unsubscribe link is the placeholder {{unsubscribe_url}},
   * filled per recipient by personalize(). Observed facts and inferred fit are separate sections.
   */
  function digestContent(d, deckUrl) {
    var R = deps().Report;
    var m = d.meta, o = d.observed, base = m.atlas_base || "";
    var N = LIMITS.sectionItems;
    var sections = [];

    var rounds = o.new_rounds.slice(0, N).map(function (r) {
      return { text: r.company.name + ": " + r.round_type + ", " + r.amount_text + (r.date ? ", " + r.date : ""), url: r.company.url, source: r.sources[0] || null };
    });
    if (rounds.length) sections.push({ title: "Funding rounds (" + m.rounds_basis + ")", items: rounds, more: o.new_rounds.length - rounds.length });

    var roles = o.exec_roles.slice(0, N).map(function (r) {
      return { text: r.company.name + ": hiring " + r.title, url: r.company.url, source: r.sources[0] || null, sourceText: "job posting" };
    });
    if (roles.length) sections.push({ title: "Executive roles (" + m.roles_basis + ")", items: roles, more: o.exec_roles.length - roles.length });

    var tiers = o.tier_changes.filter(function (t) { return t.to_tier === 1 || t.to_tier === 2 || t.from_tier === 1 || t.from_tier === 2; }).slice(0, N).map(function (t) {
      return { text: t.company.name + ": " + t.label + ", " + t.from + " → " + t.to, url: t.company.url, source: null };
    });
    if (tiers.length) sections.push({ title: "Top tier changes", items: tiers, more: 0 });

    var inferred = [];
    d.inferred.forEach(function (g) {
      g.items.slice(0, LIMITS.inferredItems).forEach(function (it) {
        inferred.push({ text: it.company.name + ": possible fit for " + g.label + " (" + it.to + ")", url: it.company.url, source: null });
      });
    });

    var subject = "GTM Signals digest, " + R.dateLabel(m.report_date);
    var signalsUrl = base + "/signals";
    var htmlSections = sections.map(function (s) {
      return '<h3 style="font-size:14px;margin:18px 0 6px">' + esc(s.title) + '</h3><ul style="padding-left:18px;margin:0">' +
        s.items.map(function (i) { return '<li style="margin:3px 0">' + link(i.url, i.text) + (i.source ? " · " + link(i.source, i.sourceText || "source") : "") + "</li>"; }).join("") +
        "</ul>" + (s.more > 0 ? '<div style="font-size:12px;color:#64748b">+' + s.more + " more on the Atlas</div>" : "");
    }).join("");
    var htmlInferred = inferred.length
      ? '<h3 style="font-size:14px;margin:18px 0 6px">Possible fit <span style="font-weight:normal;color:#92400E;background:#FEF3C7;padding:1px 6px;border-radius:4px;font-size:11px">' +
        esc(R.INFERRED_LABEL) + '</span></h3><ul style="padding-left:18px;margin:0">' +
        inferred.map(function (i) { return '<li style="margin:3px 0">' + link(i.url, i.text) + "</li>"; }).join("") + "</ul>"
      : "";
    var intro = "<p style=\"margin:0 0 4px\">" + esc(R.comparisonLine(m)) + "</p>" +
      '<p style="font-size:12px;color:#64748b;margin:0">Release ' + esc(m.batch_id) + " · scoring rules " + esc(m.rules_version) + "</p>";
    var none = sections.length || inferred.length ? "" : "<p>No new funding rounds, executive roles or tier changes in this release.</p>";
    var links = '<p style="margin-top:18px">' + link(signalsUrl, "Open Growth Signals") + (deckUrl ? " · " + link(deckUrl, "Weekly report deck") : "") +
      " · " + link(base + "/about#growth-signals", "How the scores work") + "</p>";
    var html = layout(subject, intro + none + htmlSections + htmlInferred + links,
      esc(FOOTER_TEXT) + " " + link("{{unsubscribe_url}}", "Unsubscribe"));

    var text = [subject, "", R.comparisonLine(m), "Release " + m.batch_id + ", scoring rules " + m.rules_version + "."];
    sections.forEach(function (s) {
      text.push("", s.title.toUpperCase());
      s.items.forEach(function (i) { text.push("- " + i.text + (i.source ? " (" + i.source + ")" : "")); });
      if (s.more > 0) text.push("  +" + s.more + " more on the Atlas");
    });
    if (inferred.length) {
      text.push("", "POSSIBLE FIT (" + R.INFERRED_LABEL + ")");
      inferred.forEach(function (i) { text.push("- " + i.text); });
    }
    if (none) text.push("", "No new funding rounds, executive roles or tier changes in this release.");
    text.push("", "Growth Signals: " + signalsUrl);
    if (deckUrl) text.push("Weekly report deck: " + deckUrl);
    text.push("", FOOTER_TEXT, "Unsubscribe: {{unsubscribe_url}}");
    return { subject: subject, text: text.join("\n"), html: html, week: weekId(m.report_date), batch_id: m.batch_id };
  }

  /** One recipient's copy: the unsubscribe placeholder filled with their own link. */
  function personalize(content, unsubscribeUrl) {
    return {
      subject: content.subject,
      text: content.text.split("{{unsubscribe_url}}").join(unsubscribeUrl),
      html: content.html.split("{{unsubscribe_url}}").join(esc(unsubscribeUrl)),
    };
  }

  return {
    CONSENT: CONSENT, FIELDS: FIELDS, ACTIONS: ACTIONS, STATUS: STATUS, HEADER: HEADER, LIMITS: LIMITS,
    parseSubscribe: parseSubscribe, screenSubscribe: screenSubscribe, parseManage: parseManage, applyManage: applyManage,
    expiredPending: expiredPending, weekId: weekId, shouldSend: shouldSend, planSends: planSends, recipients: recipients,
    manageUrl: manageUrl, formatToken: formatToken, confirmEmail: confirmEmail, welcomeEmail: welcomeEmail, digestContent: digestContent, personalize: personalize,
    isEmail: isEmail, isToken: isToken, normEmail: normEmail, esc: esc,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasDigest;
