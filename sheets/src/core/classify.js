/**
 * Growth Signals core: job title → function classification. Plain JavaScript, no Google services:
 * runs in Apps Script (global AtlasClassify) and in Node (require) for tests and the importer.
 *
 * Rules (from the Job Classification tab) are rows:
 *   { id, priority, type, applies_to, pattern, target, active }
 *   type       "exclude"      not a job ("Career", "Open positions"): dropped from every count
 *              "exec_exclude" titles that look senior but are not executive roles ("Chief of Staff")
 *              "exec"         executive level; target "C-level" or "VP"
 *              "function"     target = one of the functions
 *   applies_to "title" (default) or "department" (the ATS department field)
 *   pattern    alternatives separated by "|"; each is a word or phrase matched on word boundaries, case-insensitive.
 *              "*" inside matches anything ("chief * officer"), at the end of a word any ending ("recruit*").
 *              "^...$" means the whole title must equal it ("^careers$"). Never start a pattern with "=": in
 *              Google Sheets that makes the cell a formula.
 *   priority   lower number wins; the first matching rule decides.
 */
var AtlasClassify = (function () {
  var OTHER = "Other / Unclassified";
  var EXEC = "Executive & Leadership";

  function escapeRe(s) {
    return s.replace(/[.+?^${}()[\]\\]/g, "\\$&");
  }

  function normalize(s) {
    return String(s || "").toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
  }

  /** Compiles "a|b c|^exact title$|chief * officer|recruit*" into one matcher. */
  function compilePattern(pattern) {
    var exact = [];
    var parts = [];
    String(pattern || "").split("|").forEach(function (raw) {
      var p = normalize(raw);
      if (!p) return;
      if (p.length > 2 && p.charAt(0) === "^" && p.charAt(p.length - 1) === "$") {
        exact.push(p.slice(1, -1).trim());
        return;
      }
      var body = p.split(" * ").map(function (seg) {
        return seg.split(" ").map(function (w) {
          if (w.length > 1 && w.charAt(w.length - 1) === "*") return escapeRe(w.slice(0, -1)) + "[\\w&-]*";
          return escapeRe(w);
        }).join("\\s+");
      }).join("\\b.*\\b");
      parts.push("(?:^|[^\\w&])" + body + "(?=$|[^\\w&])");
    });
    var re = parts.length ? new RegExp(parts.join("|"), "i") : null;
    return function (text) {
      var t = normalize(text);
      if (!t) return false;
      if (exact.indexOf(t) !== -1) return true;
      return re ? re.test(t) : false;
    };
  }

  /** Prepares active rules once: compiled matchers, sorted by priority (then id, for determinism). */
  function prepareRules(rules) {
    return (rules || [])
      .filter(function (r) { return r && r.active !== false && String(r.pattern || "").trim(); })
      .map(function (r) {
        return {
          id: String(r.id),
          priority: Number(r.priority),
          type: String(r.type || "function"),
          appliesTo: String(r.applies_to || "title"),
          target: String(r.target || ""),
          match: compilePattern(r.pattern),
        };
      })
      .sort(function (a, b) { return a.priority - b.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
  }

  function firstFunctionRule(prepared, title, department) {
    for (var i = 0; i < prepared.length; i++) {
      var r = prepared[i];
      if (r.type !== "function") continue;
      var text = r.appliesTo === "department" ? department : title;
      if (text && r.match(text)) return r;
    }
    return null;
  }

  /**
   * Classifies one job. Returns
   *   { excluded, function, rule_id, matched_on, exec: null | { level, area, rule_id } }
   * An executive role counts as "Executive & Leadership"; its area (e.g. "Marketing & Growth") comes from the
   * function rules, so "VP Marketing" is an executive role in marketing.
   */
  function classifyJob(job, prepared) {
    var title = job.title || "";
    var dept = job.department || "";
    var i, r;
    for (i = 0; i < prepared.length; i++) {
      r = prepared[i];
      if (r.type === "exclude" && r.match(title)) {
        return { excluded: true, function: null, rule_id: r.id, matched_on: "title", exec: null };
      }
    }
    var fn = firstFunctionRule(prepared, title, dept);
    var execBlocked = prepared.some(function (x) { return x.type === "exec_exclude" && x.match(title); });
    var exec = null;
    if (!execBlocked) {
      for (i = 0; i < prepared.length; i++) {
        r = prepared[i];
        if (r.type === "exec" && r.match(title)) {
          exec = { level: r.target, area: fn ? fn.target : OTHER, rule_id: r.id };
          break;
        }
      }
    }
    if (exec) return { excluded: false, function: EXEC, rule_id: exec.rule_id, matched_on: "title", exec: exec };
    if (fn) return { excluded: false, function: fn.target, rule_id: fn.id, matched_on: fn.appliesTo, exec: null };
    return { excluded: false, function: OTHER, rule_id: null, matched_on: null, exec: null };
  }

  function classifyJobs(jobs, rules) {
    var prepared = prepareRules(rules);
    return jobs.map(function (j) { return classifyJob(j, prepared); });
  }

  /** Coverage: share of real jobs (not excluded) that got a function other than Other / Unclassified. */
  function classificationStats(results) {
    var total = results.length;
    var excluded = results.filter(function (r) { return r.excluded; }).length;
    var jobs = total - excluded;
    var unclassified = results.filter(function (r) { return !r.excluded && r.function === OTHER; }).length;
    return {
      total: total, excluded: excluded, jobs: jobs, classified: jobs - unclassified, unclassified: unclassified,
      coverage: jobs ? Math.round(((jobs - unclassified) / jobs) * 1000) / 1000 : null,
    };
  }

  /** Accuracy on a hand-labelled sample: [{ title, department, expected }] (expected = a function or "Excluded"). */
  function accuracy(sample, rules) {
    var prepared = prepareRules(rules);
    var wrong = [];
    sample.forEach(function (s) {
      var r = classifyJob(s, prepared);
      var got = r.excluded ? "Excluded" : r.function;
      if (got !== s.expected) wrong.push({ title: s.title, expected: s.expected, got: got, rule_id: r.rule_id });
    });
    return {
      sample: sample.length, correct: sample.length - wrong.length,
      accuracy: sample.length ? Math.round(((sample.length - wrong.length) / sample.length) * 1000) / 1000 : null,
      wrong: wrong,
    };
  }

  return {
    OTHER: OTHER, EXEC: EXEC,
    compilePattern: compilePattern, prepareRules: prepareRules, classifyJob: classifyJob, classifyJobs: classifyJobs,
    classificationStats: classificationStats, accuracy: accuracy,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasClassify;
