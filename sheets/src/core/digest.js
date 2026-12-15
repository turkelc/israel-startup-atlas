/**
 * Growth Signals core: the weekly "Israel Startup Digest" email for subscribers. Plain JavaScript (Apps Script and
 * Node). Its data comes from the Atlas (GET /api/digest/weekly: rounds, new companies, exits, hiring growth, all
 * sourced) plus a short GTM section from the approved Growth Signals release. The Slides report is separate.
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
  var LIMITS = { confirmPerEmailHours: 24, confirmsPerDay: 20, pendingDays: 7, quotaReserve: 10, roundItems: 15, sectionItems: 8, inferredItems: 5 };
  var NAME = "Israel Startup Digest";
  var SCHEMA_VERSION = 1; // of /api/digest/weekly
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

  /** A week with no new funding round and no exit is skipped: no digest at all. */
  function shouldSend(weekly) {
    return !!weekly && (weekly.rounds.length > 0 || weekly.exits.length > 0);
  }

  function isHttp(u) { return typeof u === "string" && /^https?:\/\/[^\s"'<>]+$/.test(u); }
  function isDay(d) { return /^\d{4}-\d{2}(-\d{2})?$/.test(str(d)); }
  function companyRef(c) {
    return c && typeof c.name === "string" && c.name.trim() && /^\/companies\/[a-z0-9][a-z0-9-]*$/.test(str(c.path)) ? { name: c.name.trim(), path: c.path } : null;
  }
  function amount(n) { return typeof n === "number" && isFinite(n) && n > 0 ? n : null; }

  /**
   * The Atlas answer, checked item by item: anything without a company page and an http(s) source is dropped, so
   * the email can only show sourced records. Returns null when the answer is not the expected shape.
   */
  function parseWeekly(json) {
    var d = json || {};
    if (d.schema_version !== SCHEMA_VERSION || !d.window || !Array.isArray(d.rounds) || !Array.isArray(d.exits) ||
      !Array.isArray(d.new_companies) || !Array.isArray(d.hiring)) return null;
    var rounds = d.rounds.map(function (r) {
      var c = companyRef(r.company);
      if (!c || !isHttp(r.source_url) || !isDay(r.announced_date)) return null;
      var inv = (Array.isArray(r.investors) ? r.investors : []).filter(function (i) { return i && typeof i.name === "string" && i.name.trim(); })
        .map(function (i) { return { name: i.name.trim(), is_lead: i.is_lead === true }; });
      return { company: c, round_type: str(r.round_type) || "Undisclosed", amount_usd: amount(r.amount_usd), announced_date: str(r.announced_date), investors: inv, source_url: r.source_url };
    }).filter(Boolean);
    var news = d.new_companies.map(function (n) {
      var c = companyRef(n.company);
      return c && isHttp(n.source_url) ? { company: c, sector: str(n.sector), tagline: str(n.tagline), source_url: n.source_url } : null;
    }).filter(Boolean);
    var exits = d.exits.map(function (e) {
      var c = companyRef(e.company);
      if (!c || !isHttp(e.source_url) || !isDay(e.announced_date) || (e.exit_type !== "IPO" && e.exit_type !== "Acquisition")) return null;
      return { company: c, exit_type: e.exit_type, acquirer: str(e.acquirer), price_usd: amount(e.price_usd), announced_date: str(e.announced_date), source_url: e.source_url };
    }).filter(Boolean);
    var hiring = d.hiring.map(function (h) {
      var c = companyRef(h.company);
      var a = Number(h.open_before), b = Number(h.open_now);
      return c && isFinite(a) && isFinite(b) && b > a ? { company: c, open_before: a, open_now: b, growth: b - a } : null;
    }).filter(Boolean);
    return { window: { from: str(d.window.from), to: str(d.window.to) }, rounds: rounds, new_companies: news, exits: exits, hiring: hiring };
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

  var FOOTER_TEXT = "You get this email because you subscribed to the weekly Israel Startup Digest of the Israel Startup Atlas and confirmed it.";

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
      "Please confirm your subscription to the weekly Israel Startup Digest of the Israel Startup Atlas:",
      confirmUrl,
      "",
      "Open the link and press Submit. If you did not ask for this, ignore this email: you will not hear from us again.",
      "The link expires in " + LIMITS.pendingDays + " days.",
      "",
      atlasBase + "/",
    ].join("\n");
    var html = layout("Confirm your subscription",
      "<p>Please confirm your subscription to the weekly Israel Startup Digest.</p>" +
      '<p><a href="' + esc(confirmUrl) + '" style="display:inline-block;background:#2563EB;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Confirm my subscription</a></p>' +
      "<p>Open the link and press Submit. If you did not ask for this, ignore this email: you will not hear from us again. The link expires in " + LIMITS.pendingDays + " days.</p>",
      link(atlasBase + "/", "Israel Startup Atlas"));
    return { subject: "Confirm your " + NAME + " subscription", text: text, html: html };
  }

  function welcomeEmail(unsubscribeUrl, atlasBase) {
    var text = [
      "You are subscribed to the weekly Israel Startup Digest of the Israel Startup Atlas.",
      "It arrives on Mondays in weeks with new funding rounds or exits: rounds, new startups, exits and hiring growth, each with its source.",
      "",
      atlasBase + "/",
      "",
      "Unsubscribe anytime: " + unsubscribeUrl,
    ].join("\n");
    var html = layout("You are subscribed",
      "<p>You will get the Israel Startup Digest on Mondays in weeks with new funding rounds or exits: rounds, new startups, exits and hiring growth, each with its source.</p>" +
      "<p>" + link(atlasBase + "/", "Open the Israel Startup Atlas") + "</p>",
      esc(FOOTER_TEXT) + " " + link(unsubscribeUrl, "Unsubscribe"));
    return { subject: "Welcome to the " + NAME, text: text, html: html };
  }

  function roundText(R, r) {
    var inv = r.investors.map(function (i) { return i.name + (i.is_lead ? " (lead)" : ""); });
    return {
      head: r.company.name + ": " + (r.amount_usd ? R.usd(r.amount_usd) + " " : "") + r.round_type,
      detail: "announced " + R.dateLabel(r.announced_date) + (r.amount_usd ? "" : ", amount undisclosed") +
        (inv.length ? ". Investors: " + inv.join(", ") : ". Investors not named in the sources"),
    };
  }
  function exitText(R, e) {
    var head = e.exit_type === "IPO"
      ? e.company.name + ": IPO" + (e.acquirer ? " (" + e.acquirer + ")" : "") + (e.price_usd ? ", raised " + R.usd(e.price_usd) : "")
      : e.company.name + ": acquired by " + (e.acquirer || "an undisclosed buyer") + (e.price_usd ? " for " + R.usd(e.price_usd) : "");
    return { head: head, detail: "announced " + R.dateLabel(e.announced_date) };
  }

  /**
   * The weekly digest. weekly: parseWeekly(Atlas answer). gtm: AtlasReport.weeklyReportData(...).inferred of a new
   * release, or null (the section is then left out). o: { atlasBase, weekOf: YYYY-MM-DD, week: ISO week id }.
   * Sections, in order: rounds, new companies, exits, hiring growth, then the GTM section. Empty ones are left out.
   * The unsubscribe link is the placeholder {{unsubscribe_url}}, filled per recipient by personalize().
   */
  function digestContent(weekly, gtm, o) {
    var R = deps().Report;
    var base = o.atlasBase || "";
    var page = function (c) { return base + c.path; };
    var sections = [];
    var N = LIMITS.roundItems, M = LIMITS.sectionItems;
    function more(list, n) { return list.length - Math.min(n, list.length); }

    if (weekly.rounds.length) sections.push({ title: "Funding rounds this week", more: more(weekly.rounds, N),
      items: weekly.rounds.slice(0, N).map(function (r) { var t = roundText(R, r); return { url: page(r.company), head: t.head, detail: t.detail, source: r.source_url }; }) });
    if (weekly.new_companies.length) sections.push({ title: "New on the Atlas", more: more(weekly.new_companies, M),
      items: weekly.new_companies.slice(0, M).map(function (n) { return { url: page(n.company), head: n.company.name, detail: [n.sector, n.tagline].filter(Boolean).join(" · "), source: n.source_url }; }) });
    if (weekly.exits.length) sections.push({ title: "Exits", more: more(weekly.exits, M),
      items: weekly.exits.slice(0, M).map(function (e) { var t = exitText(R, e); return { url: page(e.company), head: t.head, detail: t.detail, source: e.source_url }; }) });
    if (weekly.hiring.length) sections.push({ title: "Biggest growth in open jobs", note: "Over the last 7 days, for companies whose jobs come from an applicant tracking system.", more: 0,
      items: weekly.hiring.slice(0, M).map(function (h) { return { url: page(h.company), head: h.company.name + ": " + h.open_before + " → " + h.open_now + " open jobs (+" + h.growth + ")", detail: "", source: null }; }) });

    var inferred = [];
    (gtm || []).forEach(function (g) {
      (g.items || []).slice(0, LIMITS.inferredItems).forEach(function (it) {
        inferred.push({ url: it.company.url, head: it.company.name + ": " + g.label + " (" + it.to + ")" });
      });
    });

    var subject = NAME + ": week of " + R.dateLabel(o.weekOf);
    var signalsUrl = base + "/signals";
    var intro = "Funding rounds, new startups, exits and hiring from the Israel Startup Atlas. Every item links to its source.";
    var html = sections.map(function (s) {
      return '<h3 style="font-size:15px;margin:20px 0 6px">' + esc(s.title) + "</h3>" +
        (s.note ? '<div style="font-size:12px;color:#64748b;margin-bottom:4px">' + esc(s.note) + "</div>" : "") +
        '<ul style="padding-left:18px;margin:0">' + s.items.map(function (i) {
          var src = i.source ? " · " + link(i.source, "source") : "";
          return '<li style="margin:5px 0">' + link(i.url, i.head) +
            (i.detail ? '<div style="font-size:12px;color:#475569">' + esc(i.detail) + src + "</div>" : src) + "</li>";
        }).join("") + "</ul>" + (s.more > 0 ? '<div style="font-size:12px;color:#64748b">+' + s.more + " more on the Atlas</div>" : "");
    }).join("");
    if (inferred.length) {
      html += '<div style="margin-top:22px;padding:10px 12px;background:#F8FAFC;border-radius:6px"><div style="font-size:13px;font-weight:bold">GTM signals: companies that entered Tier 1–2 ' +
        '<span style="font-weight:normal;color:#92400E;background:#FEF3C7;padding:1px 6px;border-radius:4px;font-size:11px">' + esc(R.INFERRED_LABEL) + "</span></div>" +
        '<ul style="padding-left:18px;margin:6px 0 0;font-size:12px">' + inferred.map(function (i) { return "<li>" + link(i.url, i.head) + "</li>"; }).join("") + "</ul>" +
        '<div style="font-size:12px;margin-top:6px">' + link(signalsUrl, "Open Growth Signals") + "</div></div>";
    }
    html = layout(subject, '<p style="margin:0;font-size:13px;color:#475569">' + esc(intro) + "</p>" + html +
      '<p style="margin-top:18px">' + link(base + "/", "Open the Israel Startup Atlas") + "</p>",
      esc(FOOTER_TEXT) + " " + link("{{unsubscribe_url}}", "Unsubscribe"));

    var text = [subject, "", intro];
    sections.forEach(function (s) {
      text.push("", s.title.toUpperCase());
      if (s.note) text.push(s.note);
      s.items.forEach(function (i) {
        text.push("- " + i.head + (i.detail ? ", " + i.detail : ""));
        text.push("  " + i.url + (i.source ? "  (source: " + i.source + ")" : ""));
      });
      if (s.more > 0) text.push("  +" + s.more + " more on the Atlas");
    });
    if (inferred.length) {
      text.push("", "GTM SIGNALS: COMPANIES THAT ENTERED TIER 1–2 (" + R.INFERRED_LABEL + ")");
      inferred.forEach(function (i) { text.push("- " + i.head); });
      text.push("Growth Signals: " + signalsUrl);
    }
    text.push("", "Israel Startup Atlas: " + base + "/", "", FOOTER_TEXT, "Unsubscribe: {{unsubscribe_url}}");
    return { subject: subject, text: text.join("\n"), html: html, week: o.week };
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
    expiredPending: expiredPending, weekId: weekId, shouldSend: shouldSend, parseWeekly: parseWeekly, NAME: NAME, SCHEMA_VERSION: SCHEMA_VERSION, planSends: planSends, recipients: recipients,
    manageUrl: manageUrl, formatToken: formatToken, confirmEmail: confirmEmail, welcomeEmail: welcomeEmail, digestContent: digestContent, personalize: personalize,
    isEmail: isEmail, isToken: isToken, normEmail: normEmail, esc: esc,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasDigest;
