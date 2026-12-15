/**
 * Growth Signals core: the morning health check of the Atlas pipeline (pure functions, tested in Node).
 * Reads the Atlas GET /api/health answer and the list of installed triggers; says what is wrong. The app side
 * (src/app/health.js) mails the owner only when something is wrong or a new company was hidden for review.
 */
var AtlasHealth = (function () {
  var SCHEMA_VERSION = 1;
  var STALE_HOURS = 26;
  var GITHUB_REPO = "turkelc/israel-startup-atlas";
  var WORKFLOW = "nightly.yml";

  /** The time-based triggers the sheet needs, by handler function. */
  var REQUIRED_TRIGGERS = [
    { handler: "nightlyDispatch", label: "Nightly Atlas update start (03:00)" },
    { handler: "morningHealthCheck", label: "Morning health check (08:00)" },
    { handler: "dailyRefresh", label: "Daily refresh (07:00)" },
    { handler: "weeklyReportTrigger", label: "Weekly report (Mondays 09:00)" },
  ];

  function hoursSince(iso, nowMs) {
    var t = Date.parse(iso || "");
    return isNaN(t) ? null : (nowMs - t) / 3600000;
  }

  function missingTriggers(handlers) {
    var have = {};
    (handlers || []).forEach(function (h) { have[h] = true; });
    return REQUIRED_TRIGGERS.filter(function (t) { return !have[t.handler]; });
  }

  /**
   * What is wrong, as sentences for the owner. health: the parsed /api/health answer, or null when it could not be
   * read. ctx: { handlers: installed trigger handlers, tokenSet: GITHUB_DISPATCH_TOKEN present, lastDispatch: { at, ok, code } }.
   */
  function problems(health, nowMs, ctx) {
    ctx = ctx || {};
    var out = [];
    if (!health || health.schema_version !== SCHEMA_VERSION || !health.nightly) {
      out.push("The Atlas health report (/api/health) could not be read.");
    } else {
      var n = health.nightly;
      var sinceRun = hoursSince(n.last_run_at, nowMs);
      var sinceOk = hoursSince(n.last_success_at, nowMs);
      if (sinceRun === null) out.push("No nightly run is recorded.");
      else if (sinceRun > STALE_HOURS) out.push("No nightly run finished in the last " + STALE_HOURS + " hours (last: " + n.last_run_at + ").");
      if (n.failed_steps && n.failed_steps.length) out.push("Steps failed in the last nightly run: " + n.failed_steps.join(", ") + ".");
      else if (sinceRun !== null && sinceRun <= STALE_HOURS && (sinceOk === null || sinceOk > STALE_HOURS)) {
        out.push("No fully successful nightly run in the last " + STALE_HOURS + " hours.");
      }
    }
    missingTriggers(ctx.handlers).forEach(function (t) {
      out.push("Trigger not installed: " + t.label + ". Run Growth Signals → Admin → Install all triggers.");
    });
    if (!ctx.tokenSet) out.push("GITHUB_DISPATCH_TOKEN is not set in Script Properties: the 03:00 start cannot run.");
    if (ctx.lastDispatch && ctx.lastDispatch.ok === false && hoursSince(ctx.lastDispatch.at, nowMs) <= STALE_HOURS) {
      out.push("Starting the nightly update failed at " + ctx.lastDispatch.at + " (GitHub answered HTTP " + ctx.lastDispatch.code + ")." +
        (ctx.lastDispatch.code === 401 || ctx.lastDispatch.code === 403 ? " The token may have expired: make a new one." : ""));
    }
    return out;
  }

  /** Companies hidden until their Israeli origin is confirmed, from the health answer. */
  function hiddenItems(health) {
    var h = health && health.hidden_review && health.hidden_review.origin_not_confirmed;
    return h && Array.isArray(h.items) ? h.items : [];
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

  function hiddenLines(items, total) {
    if (!items.length) return [];
    var lines = items.map(function (i) {
      return "- " + i.name + " (added " + String(i.added_at || "?").slice(0, 10) + ")" +
        (i.searched_at ? ", searched " + String(i.searched_at).slice(0, 10) + ": no source found" : ", not searched yet") +
        (i.source_url ? "\n  " + i.source_url : "");
    });
    if (total > items.length) lines.push("… and " + (total - items.length) + " more.");
    return lines;
  }

  /** The morning mail: problems first, then the hidden companies (new ones marked). */
  function mailText(problemList, health, newItems) {
    var items = hiddenItems(health);
    var total = (health && health.hidden_review && health.hidden_review.origin_not_confirmed && health.hidden_review.origin_not_confirmed.count) || items.length;
    var n = (health && health.nightly) || {};
    var lines = [];
    if (problemList.length) {
      lines.push("Something needs a look:");
      problemList.forEach(function (p) { lines.push("- " + p); });
      lines.push("");
    }
    if (health && health.nightly) {
      lines.push("Last nightly run: " + (n.last_run_at || "none") + ". New headlines: " + val(n.headlines) + ", candidates: " + val(n.candidates) +
        ", deal events: " + val(n.events) + ", new companies: " + val(n.new_companies) + ".");
      lines.push("Companies pending review (all reasons): " + val(health.hidden_review && health.hidden_review.pending_count) + ".");
      lines.push("");
    }
    if (items.length) {
      lines.push("Hidden until their Israeli origin is confirmed (" + total + ")" + (newItems.length ? ", " + newItems.length + " new since the last mail" : "") + ":");
      lines = lines.concat(hiddenLines(items, total));
      lines.push("");
      lines.push("Each one stays hidden until a page that states its Israeli origin is found. To show one, confirm it yourself and clear its hidden_reason.");
    }
    var subject = problemList.length ? "Atlas health: " + problemList.length + " problem" + (problemList.length === 1 ? "" : "s")
      : "Atlas health: " + newItems.length + " new hidden compan" + (newItems.length === 1 ? "y" : "ies") + " to review";
    return { subject: subject, body: lines.join("\n") };
  }

  /** For the owner's weekly report email: the hidden list, or "" when there is none. */
  function weeklyHiddenText(health) {
    var items = hiddenItems(health);
    if (!items.length) return "";
    var total = health.hidden_review.origin_not_confirmed.count || items.length;
    return ["", "Hidden new companies, Israeli origin not confirmed (" + total + "):"].concat(hiddenLines(items, total)).join("\n");
  }

  function val(x) { return x === null || x === undefined ? "?" : String(x); }

  /** The GitHub request that starts the nightly workflow on main. The token goes only into the header. */
  function dispatchRequest(token, repo) {
    return {
      url: "https://api.github.com/repos/" + (repo || GITHUB_REPO) + "/actions/workflows/" + WORKFLOW + "/dispatches",
      options: {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify({ ref: "main" }),
        headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
        muteHttpExceptions: true,
      },
    };
  }

  return {
    SCHEMA_VERSION: SCHEMA_VERSION, STALE_HOURS: STALE_HOURS, GITHUB_REPO: GITHUB_REPO, REQUIRED_TRIGGERS: REQUIRED_TRIGGERS,
    problems: problems, missingTriggers: missingTriggers, hiddenItems: hiddenItems, newHidden: newHidden, shouldMail: shouldMail,
    mailText: mailText, weeklyHiddenText: weeklyHiddenText, dispatchRequest: dispatchRequest,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasHealth;
