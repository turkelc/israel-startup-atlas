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
    ["full", "quick"].forEach(function (mode) {
      var d = ctx.dispatches && ctx.dispatches[mode];
      if (d && d.ok === false && hoursSince(d.at, nowMs) <= MAX_AGE_HOURS[mode]) {
        out.push("Starting the " + mode + " update failed at " + d.at + " (GitHub answered HTTP " + d.code + ")." +
          (d.code === 401 || d.code === 403 ? " The token may have expired: make a new one." : ""));
      }
    });
    return out;
  }

  function list(health, key) {
    var h = health && health.hidden_review && health.hidden_review[key];
    return h && Array.isArray(h.items) ? h.items : [];
  }
  function count(health, key) {
    var h = health && health.hidden_review && health.hidden_review[key];
    return (h && h.count) || list(health, key).length;
  }

  /** Every hidden new company in the health answer: origin not confirmed, then shown to be foreign. */
  function hiddenItems(health) {
    return list(health, "origin_not_confirmed").concat(list(health, "foreign_per_source"));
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

  function hiddenSections(health, newItems) {
    var lines = [];
    var origin = list(health, "origin_not_confirmed"), foreign = list(health, "foreign_per_source");
    var isNew = {};
    (newItems || []).forEach(function (i) { isNew[i.slug] = true; });
    var newIn = function (items) { return items.filter(function (i) { return isNew[i.slug]; }).length; };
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

  /** The morning mail: problems first, then the last runs, then the hidden companies. */
  function mailText(problemList, health, newItems) {
    var lines = [];
    if (problemList.length) {
      lines.push("Something needs a look:");
      problemList.forEach(function (p) { lines.push("- " + p); });
      lines.push("");
    }
    if (health && health.runs) {
      var q = health.runs.quick || {}, f = health.runs.full || {};
      lines.push("Last quick run: " + (q.last_run_at || "none") + ". New headlines: " + val(q.headlines) + ", candidates: " + val(q.candidates) +
        ", deal events: " + val(q.events) + ", new companies: " + val(q.new_companies) + ".");
      lines.push("Last full run: " + (f.last_run_at || "none") + ".");
      lines.push("Companies pending review (all reasons): " + val(health.hidden_review && health.hidden_review.pending_count) + ".");
      lines.push("");
    }
    lines = lines.concat(hiddenSections(health, newItems));
    var subject = problemList.length ? "Atlas health: " + problemList.length + " problem" + (problemList.length === 1 ? "" : "s")
      : "Atlas health: " + newItems.length + " new hidden compan" + (newItems.length === 1 ? "y" : "ies") + " to review";
    return { subject: subject, body: lines.join("\n") };
  }

  /** For the owner's weekly report email: the hidden lists, or "" when there are none. */
  function weeklyHiddenText(health) {
    var lines = hiddenSections(health, []);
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

  return {
    SCHEMA_VERSION: SCHEMA_VERSION, MAX_AGE_HOURS: MAX_AGE_HOURS, GITHUB_REPO: GITHUB_REPO, REQUIRED_TRIGGERS: REQUIRED_TRIGGERS,
    problems: problems, missingTriggers: missingTriggers, hiddenItems: hiddenItems, newHidden: newHidden, shouldMail: shouldMail,
    mailText: mailText, weeklyHiddenText: weeklyHiddenText, dispatchRequest: dispatchRequest,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasHealth;
