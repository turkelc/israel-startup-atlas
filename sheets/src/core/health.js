/**
 * Growth Signals core: the morning health check of the Atlas update (pure functions, tested in Node).
 * Reads the Atlas GET /api/health answer and the list of installed triggers; says what is wrong. The app side
 * (src/app/health.js) mails the owner only when something is wrong or a new company was hidden for review.
 */
var AtlasHealth = (function () {
  var SCHEMA_VERSION = 1;
  /** A mode is healthy when it succeeded within this many hours (quick runs 3 times a day, full once). */
  var MAX_AGE_HOURS = { quick: 8, full: 26 };
  var GITHUB_REPO = "turkelc/israel-startup-atlas";
  var WORKFLOW = "nightly.yml";

  /** The time-based triggers the sheet needs: handler, how many, label. */
  var REQUIRED_TRIGGERS = [
    { handler: "dispatchFull", count: 1, label: "Full Atlas update start (03:00)" },
    { handler: "dispatchQuick", count: 3, label: "Quick Atlas update starts (07:00, 13:00, 19:00)" },
    { handler: "morningHealthCheck", count: 1, label: "Morning health check (09:00)" },
    { handler: "dailyRefresh", count: 1, label: "Daily refresh (07:00)" },
    { handler: "weeklyReportTrigger", count: 1, label: "Weekly report (Mondays 09:00)" },
  ];

  function hoursSince(iso, nowMs) {
    var t = Date.parse(iso || "");
    return isNaN(t) ? null : (nowMs - t) / 3600000;
  }

  function missingTriggers(handlers) {
    var have = {};
    (handlers || []).forEach(function (h) { have[h] = (have[h] || 0) + 1; });
    return REQUIRED_TRIGGERS.filter(function (t) { return (have[t.handler] || 0) < t.count; });
  }

  function runProblems(mode, run, nowMs) {
    var out = [];
    var max = MAX_AGE_HOURS[mode];
    if (!run || !run.last_run_at) return ["No " + mode + " run is recorded."];
    var sinceRun = hoursSince(run.last_run_at, nowMs);
    var sinceOk = hoursSince(run.last_success_at, nowMs);
    if (sinceRun > max) out.push("No " + mode + " run finished in the last " + max + " hours (last: " + run.last_run_at + ").");
    if (run.failed_steps && run.failed_steps.length) out.push("Steps failed in the last " + mode + " run: " + run.failed_steps.join(", ") + ".");
    else if (sinceRun <= max && (sinceOk === null || sinceOk > max)) out.push("No fully successful " + mode + " run in the last " + max + " hours.");
    return out;
  }

  /**
   * What is wrong, as sentences for the owner. health: the parsed /api/health answer, or null when it could not be
   * read. ctx: { handlers: installed trigger handlers, tokenSet: GITHUB_DISPATCH_TOKEN present,
   * dispatches: { quick: { at, ok, code }, full: { at, ok, code } } }.
   */
  function problems(health, nowMs, ctx) {
    ctx = ctx || {};
    var out = [];
    if (!health || health.schema_version !== SCHEMA_VERSION || !health.runs) {
      out.push("The Atlas health report (/api/health) could not be read.");
    } else {
      out = out.concat(runProblems("quick", health.runs.quick, nowMs), runProblems("full", health.runs.full, nowMs));
    }
    missingTriggers(ctx.handlers).forEach(function (t) {
      out.push("Trigger not installed: " + t.label + ". Run Growth Signals → Admin → Install all triggers.");
    });
    if (!ctx.tokenSet) out.push("GITHUB_DISPATCH_TOKEN is not set in Script Properties: the Atlas updates cannot be started.");
    geminiAlerts(health, nowMs).forEach(function (a) { out.push(a.text); });
    ["full", "quick"].forEach(function (mode) {
      var d = ctx.dispatches && ctx.dispatches[mode];
      if (d && d.ok === false && hoursSince(d.at, nowMs) <= MAX_AGE_HOURS[mode]) {
        out.push("Starting the " + mode + " update failed at " + d.at + " (GitHub answered HTTP " + d.code + ")." +
          (d.code === 401 || d.code === 403 ? " The token may have expired: make a new one." : ""));
      }
    });
    return out;
  }

  // ---- Gemini (health.gemini, from src/lib/gemini-budget.ts): credits, quota, budget ----
  var RECENT_ERROR_HOURS = 26;

  /**
   * The Gemini alerts, each with its own heading in the mail: HTTP 402 (prepaid credits used up), HTTP 429 (quota
   * or rate limit), and the monthly budget reached. From today's error counts and the last error (within 26 hours,
   * so last evening's quick run counts in the morning).
   */
  function geminiAlerts(health, nowMs) {
    var g = health && health.gemini;
    if (!g) return [];
    var errors = (g.today && g.today.errors) || {};
    var last = g.last_error;
    var recent = function (status) {
      return (errors[status] || 0) > 0 || (last && last.status === status && hoursSince(last.at, nowMs) <= RECENT_ERROR_HOURS);
    };
    var lastText = function (status) {
      return last && last.status === status ? " Last: " + last.at + " in " + last.step + ": " + last.summary : "";
    };
    var out = [];
    if (recent("402")) {
      out.push({ kind: "402", heading: "GEMINI CREDITS USED UP (HTTP 402)", subject: "Gemini credits used up (HTTP 402)",
        text: "Gemini answered HTTP 402: the prepaid credits are used up. Every Gemini step is skipped until you add credit in Google AI Studio (Billing)." + lastText("402") });
    }
    if (recent("429")) {
      out.push({ kind: "429", heading: "GEMINI QUOTA (HTTP 429)", subject: "Gemini quota (HTTP 429)",
        text: "Gemini answered HTTP 429 (rate limit or quota). Grounded search pauses for 6 hours; the rest retries on the next run." + lastText("429") });
    }
    if (g.budget_reached) {
      out.push({ kind: "budget", heading: "GEMINI MONTHLY BUDGET REACHED", subject: "Gemini monthly budget reached",
        text: "This month's Gemini budget is used ($" + g.month.cost_usd + " of $" + g.limits.monthly_usd + "): Gemini steps are skipped until next month." });
    } else if (g.budget_warning_pct) {
      // 50% and 80% of the monthly cap: a warning while there is still money left (and before prepaid credits run out).
      out.push({ kind: "budget_" + g.budget_warning_pct, heading: "GEMINI BUDGET " + g.budget_warning_pct + "% USED",
        subject: "Gemini budget " + g.budget_warning_pct + "% used",
        text: "Gemini this month: $" + g.month.cost_usd + " of the $" + g.limits.monthly_usd + " cap (" + g.budget_pct + "%)." +
          (g.by_step && g.by_step.length ? " Most of it: " + topSteps(g.by_step) + "." : "") +
          " Check the prepaid credits in Google AI Studio (Billing) before they run out." });
    }
    return out;
  }

  /** The three steps that cost most this month: "extraction $0.41, round_verify $0.12, origin $0.05". */
  function topSteps(steps) {
    return steps.slice(0, 3).map(function (s) { return s.step + " $" + s.cost_usd; }).join(", ");
  }

  /** One line: this month's spend against the cap, the costliest steps and today's grounded searches, for every mail. */
  function geminiUsageLine(health) {
    var g = health && health.gemini;
    if (!g) return null;
    return "Gemini this month (counter): $" + g.month.cost_usd + " (about " + g.month.cost_nis + " NIS) of the $" + g.limits.monthly_usd + " cap" +
      (g.budget_pct !== undefined && g.budget_pct !== null ? " (" + g.budget_pct + "%)" : "") +
      (g.by_step && g.by_step.length ? ", most of it " + topSteps(g.by_step) : "") +
      "; grounded searches today " + g.today.grounded + " of " + g.limits.grounded_per_day + ", search queries this month " + g.month.queries +
      " of " + g.limits.grounded_queries_per_month + "; skipped calls this month " + g.month.skipped + ".";
  }

  function list(health, key) {
    var h = health && health.hidden_review && health.hidden_review[key];
    return h && Array.isArray(h.items) ? h.items : [];
  }
  function count(health, key) {
    var h = health && health.hidden_review && health.hidden_review[key];
    return (h && h.count) || list(health, key).length;
  }

  /** Every hidden new company in the health answer: origin not confirmed, shown to be foreign, suspect name. */
  function hiddenItems(health) {
    return list(health, "origin_not_confirmed").concat(list(health, "foreign_per_source"), list(health, "suspect_name"));
  }

  /** Hidden companies not yet in a morning mail (by slug). */
  function newHidden(items, reportedSlugs) {
    var seen = {};
    (reportedSlugs || []).forEach(function (s) { seen[s] = true; });
    return items.filter(function (i) { return i.slug && !seen[i.slug]; });
  }

  /** Mail only when something is wrong or a new company was hidden; a quiet morning sends nothing. */
  function shouldMail(problemList, newItems) {
    return problemList.length > 0 || newItems.length > 0;
  }

  function originLines(items, total) {
    var lines = items.map(function (i) {
      return "- " + i.name + " (added " + String(i.added_at || "?").slice(0, 10) + ")" +
        (i.searched_at ? ", searched " + String(i.searched_at).slice(0, 10) + ": no source found" : ", not searched yet") +
        (i.source_url ? "\n  " + i.source_url : "");
    });
    if (total > items.length) lines.push("… and " + (total - items.length) + " more.");
    return lines;
  }

  function foreignLines(items, total) {
    var lines = items.map(function (i) {
      return "- " + i.name + " (added " + String(i.added_at || "?").slice(0, 10) + ")" +
        (i.foreign_quote ? ": \"" + i.foreign_quote + "\"" : "") + (i.foreign_url ? "\n  " + i.foreign_url : "") +
        (i.source_url ? "\n  reported in: " + i.source_url : "");
    });
    if (total > items.length) lines.push("… and " + (total - items.length) + " more.");
    return lines;
  }

  function suspectLines(items, total) {
    var lines = items.map(function (i) {
      return "- " + i.name + " (added " + String(i.added_at || "?").slice(0, 10) + "): " + (i.reason || "suspect name") +
        (i.source_url ? "\n  " + i.source_url : "");
    });
    if (total > items.length) lines.push("… and " + (total - items.length) + " more.");
    return lines;
  }

  function hiddenSections(health, newItems) {
    var lines = [];
    var origin = list(health, "origin_not_confirmed"), foreign = list(health, "foreign_per_source"), suspect = list(health, "suspect_name");
    var isNew = {};
    (newItems || []).forEach(function (i) { isNew[i.slug] = true; });
    var newIn = function (items) { return items.filter(function (i) { return isNew[i.slug]; }).length; };
    if (suspect.length) {
      lines.push("Hidden: the name looks like a description, a known foreign company or an investor (" + count(health, "suspect_name") + ")" +
        (newIn(suspect) ? ", " + newIn(suspect) + " new" : "") + ":");
      lines = lines.concat(suspectLines(suspect, count(health, "suspect_name")), [""]);
    }
    if (foreign.length) {
      lines.push("Hidden: reported by an Israeli outlet, but a source shows a foreign company (" + count(health, "foreign_per_source") + ")" +
        (newIn(foreign) ? ", " + newIn(foreign) + " new" : "") + ":");
      lines = lines.concat(foreignLines(foreign, count(health, "foreign_per_source")), [""]);
    }
    if (origin.length) {
      lines.push("Hidden until their Israeli origin is confirmed (" + count(health, "origin_not_confirmed") + ")" +
        (newIn(origin) ? ", " + newIn(origin) + " new" : "") + ":");
      lines = lines.concat(originLines(origin, count(health, "origin_not_confirmed")), [""]);
    }
    if (lines.length) lines.push("To show one, confirm it yourself and clear its hidden_reason.");
    return lines;
  }

  function val(x) { return x === null || x === undefined ? "?" : String(x); }

  /** The morning mail: Gemini alerts under their own headings, other problems, the last runs, the hidden companies. */
  function mailText(problemList, health, newItems, nowMs) {
    var lines = [];
    var alerts = geminiAlerts(health, nowMs === undefined ? Date.now() : nowMs);
    var alertTexts = {};
    alerts.forEach(function (a) {
      alertTexts[a.text] = true;
      lines.push(a.heading, a.text, "");
    });
    var others = problemList.filter(function (p) { return !alertTexts[p]; });
    if (others.length) {
      lines.push("Something needs a look:");
      others.forEach(function (p) { lines.push("- " + p); });
      lines.push("");
    }
    if (health && health.runs) {
      var q = health.runs.quick || {}, f = health.runs.full || {};
      lines.push("Last quick run: " + (q.last_run_at || "none") + ". New headlines: " + val(q.headlines) + ", candidates: " + val(q.candidates) +
        ", deal events: " + val(q.events) + ", new companies: " + val(q.new_companies) + ".");
      lines.push("Last full run: " + (f.last_run_at || "none") + ".");
      lines.push("Companies pending review (all reasons): " + val(health.hidden_review && health.hidden_review.pending_count) + ".");
      var usage = geminiUsageLine(health);
      if (usage) lines.push(usage);
      lines.push("");
    }
    lines = lines.concat(hiddenSections(health, newItems));
    var subject = alerts.length ? "Atlas health: " + alerts.map(function (a) { return a.subject; }).join("; ")
      : problemList.length ? "Atlas health: " + problemList.length + " problem" + (problemList.length === 1 ? "" : "s")
      : "Atlas health: " + newItems.length + " new hidden compan" + (newItems.length === 1 ? "y" : "ies") + " to review";
    return { subject: subject, body: lines.join("\n") };
  }

  /**
   * For the owner's weekly report email: the hidden lists, and how many company events wait in the optional Review
   * Queue (the count only; unreviewed ones expire after 14 days). "" when there is nothing to say.
   */
  function weeklyHiddenText(health) {
    var lines = hiddenSections(health, []);
    var ev = health && health.company_events;
    if (ev && ev.needs_review > 0) {
      if (lines.length) lines.push("");
      lines.push("Company events waiting in the Review Queue (optional): " + ev.needs_review + ". Unreviewed ones expire after 14 days.");
    }
    return lines.length ? "\n\n" + lines.join("\n") : "";
  }

  /** The GitHub request that starts the update workflow on main in one mode. The token goes only into the header. */
  function dispatchRequest(token, repo, mode) {
    return {
      url: "https://api.github.com/repos/" + (repo || GITHUB_REPO) + "/actions/workflows/" + WORKFLOW + "/dispatches",
      options: {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify({ ref: "main", inputs: { mode: mode === "quick" ? "quick" : "full" } }),
        headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
        muteHttpExceptions: true,
      },
    };
  }

  /** A failed start is tried once more after this many minutes. */
  var DISPATCH_RETRY_MINUTES = 10;

  /**
   * The error of a failed start, the same for both modes: "no token", or "HTTP <code>" (HTTP 0: the request never
   * reached GitHub). One mail per error per Israel day.
   */
  function dispatchErrorKey(code, tokenMissing) {
    return tokenMissing ? "no token" : "HTTP " + code;
  }

  /**
   * Whether this error is mailed today. sent: the stored { day, keys } (or null); day: today in Israel (yyyy-MM-dd).
   * Returns { due, sent }: sent is what to store once the mail went out (a new day starts an empty list).
   */
  function dispatchMailDue(sent, key, day) {
    var keys = sent && sent.day === day && Array.isArray(sent.keys) ? sent.keys : [];
    if (keys.indexOf(key) >= 0) return { due: false, sent: { day: day, keys: keys } };
    return { due: true, sent: { day: day, keys: keys.concat([key]) } };
  }

  /**
   * The owner's mail about a failed start. f: { mode, code, tokenMissing, detail (the exception text, if any),
   * isRetry (this was the automatic retry), retryScheduled (a retry is set for 10 minutes later) }.
   */
  function dispatchFailureMail(f) {
    var lines = [];
    var what = f.tokenMissing ? "GITHUB_DISPATCH_TOKEN is not set" : "GitHub answered HTTP " + f.code;
    lines.push("Starting the " + f.mode + " Atlas update on GitHub failed (" + what + ")" + (f.isRetry ? " on the automatic retry." : "."));
    if (f.detail) lines.push("Error: " + f.detail);
    if (f.tokenMissing) {
      lines.push("Add GITHUB_DISPATCH_TOKEN in Project Settings → Script Properties.");
    } else if (f.code === 0) {
      lines.push("The request never reached GitHub. Possible cause: Apps Script may be asking for authorization again: in the editor, run dispatchQuick once.");
    } else if (f.code === 401 || f.code === 403) {
      lines.push("The token may have expired or lost its Actions permission: make a new one and set GITHUB_DISPATCH_TOKEN.");
    }
    if (f.retryScheduled) lines.push("It will be tried once more automatically in " + DISPATCH_RETRY_MINUTES + " minutes.");
    else if (f.isRetry) lines.push("It is not tried again automatically.");
    else if (!f.tokenMissing) lines.push("The automatic retry could not be scheduled.");
    if (f.mode === "full") lines.push("GitHub's own schedule still starts the full run later today as a fallback.");
    lines.push("You get at most one mail a day for the same error. See the QA & Run Logs tab.");
    return { subject: "Atlas " + f.mode + " update did not start (" + what + ")", body: lines.join("\n\n") };
  }

  return {
    DISPATCH_RETRY_MINUTES: DISPATCH_RETRY_MINUTES, dispatchErrorKey: dispatchErrorKey, dispatchMailDue: dispatchMailDue,
    dispatchFailureMail: dispatchFailureMail,
    SCHEMA_VERSION: SCHEMA_VERSION, MAX_AGE_HOURS: MAX_AGE_HOURS, GITHUB_REPO: GITHUB_REPO, REQUIRED_TRIGGERS: REQUIRED_TRIGGERS,
    problems: problems, missingTriggers: missingTriggers, hiddenItems: hiddenItems, newHidden: newHidden, shouldMail: shouldMail,
    mailText: mailText, weeklyHiddenText: weeklyHiddenText, dispatchRequest: dispatchRequest,
    geminiAlerts: geminiAlerts, geminiUsageLine: geminiUsageLine,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasHealth;
