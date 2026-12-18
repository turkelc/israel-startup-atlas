/**
 * Growth Signals core: deterministic, explainable scoring. Plain JavaScript (global AtlasScoring in Apps Script,
 * require in Node: the repo tests and the Turso importer run this same file).
 *
 * Inputs: the source export (GET /api/signals/source) and a rule set (see defaults.js). Output: per company the
 * observed inputs and, per score, the groups with value, weight, points and evidence.
 *
 * Principles (docs/growth-signals-discovery.md, section 11):
 * - Absolute scales: n(x) = clamp((ln(1+x) − ln(1+lo)) / (ln(1+hi) − ln(1+lo)), 0, 1), bounds from the rules.
 *   Percentiles are computed for display only and never feed a score.
 * - A group without data is unavailable (null): excluded, remaining weights renormalized, coverage reported.
 *   Missing job coverage (failed, no_source, stale, unknown) is missing, never zero.
 *   A confirmed zero (the ATS answered with no jobs) is data: hiring activity is 0.
 * - Scores are not probabilities and are comparable only within the same rules version.
 * - Company events (docs/growth-signals-discovery.md Part C) are adjustments, not weighted groups: a group whose
 *   signal is "event:<type>[:filter]" adds weight × value points, "event_penalty:<type>" subtracts them. They are
 *   outside the 100-weight sum, the renormalization and the coverage, so a company without events keeps its score.
 *   value = the newest matching event's 1 − age / event_window_days (0 after the window). Only verified events, and
 *   needs_review events approved in the sheet's Review Queue, are inputs.
 */
var AtlasScoring = (function () {
  function deps() {
    if (typeof require !== "undefined") return { Classify: require("./classify.js") };
    return { Classify: AtlasClassify };
  }

  var HIRING_DATA = { covered: true, covered_partial: true, confirmed_zero: true };
  var DAY = 86400000;

  function round(x, d) {
    var f = Math.pow(10, d);
    return Math.round(x * f) / f;
  }

  function logNorm(x, lo, hi) {
    if (x === null || x === undefined || isNaN(x)) return null;
    var a = Math.log(1 + lo), b = Math.log(1 + hi);
    if (!(b > a)) return null;
    var v = (Math.log(1 + Math.max(0, x)) - a) / (b - a);
    return Math.max(0, Math.min(1, v));
  }

  /** "2026-10" counts from the middle of the month; "2026-10-03" from that day. */
  function parseDate(s) {
    if (!s) return null;
    var m = String(s).match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3]) : 15);
  }

  function monthsBetween(fromStr, asOfMs) {
    var t = parseDate(fromStr);
    if (t === null) return null;
    return Math.max(0, (asOfMs - t) / (DAY * 30.4375));
  }

  function recency(months, halfLife) {
    if (months === null) return null;
    return Math.pow(0.5, months / halfLife);
  }

  // ---------------------------------------------------------------------------------------------------------
  // Observed inputs per company

  /**
   * The events a company's scores may use: verified ones, and needs_review / expired ones approved in the Review
   * Queue (approved: { event_id: true }), which are marked verified_by "review". Only events dated within the
   * window before asOf (and not after it).
   */
  function eventInputs(events, rules, asOfMs, approved) {
    var windowDays = Number(rules.params.event_window_days) || 90;
    approved = approved || {};
    return (events || [])
      .filter(function (e) { return e.status === "verified" || (approved[e.id] && (e.status === "needs_review" || e.status === "expired")); })
      .map(function (e) {
        var t = parseDate(e.event_date);
        var age = t === null ? null : (asOfMs - t) / DAY;
        var d = e.details || {};
        return {
          id: e.id, type: e.event_type, date: e.event_date, text: e.text, function: d.function || null, partner: d.partner || null,
          verified_by: e.status === "verified" ? e.verified_by : "review",
          url: (e.sources && e.sources[0] && e.sources[0].url) || null,
          age_days: age === null ? null : round(Math.max(0, age), 2),
          _age: age,
        };
      })
      .filter(function (e) { return e._age !== null && e._age >= -1 && e._age <= windowDays; })
      .sort(function (a, b) { return (b.date > a.date ? 1 : b.date < a.date ? -1 : 0) || a.id - b.id; })
      .map(function (e) { delete e._age; return e; });
  }

  function buildCompanyInputs(company, rounds, jobs, classified, rules, asOfMs, events) {
    var P = rules.params;
    var webW = Number(P.web_job_weight);
    var hasHiring = !!HIRING_DATA[company.coverage.state];
    var sorted = rounds.slice().sort(function (a, b) {
      var ta = parseDate(a.announced_date) || 0, tb = parseDate(b.announced_date) || 0;
      return tb - ta || b.id - a.id;
    });
    var last = sorted[0] || null;

    var byFunction = {};
    rules.functions.forEach(function (f) { byFunction[f] = 0; });
    var total = 0, weighted = 0, excluded = 0, unclassified = 0, withPosted = 0, recentPosted = 0;
    var countries = {}, atsWithCountry = 0, israel = 0, abroad = 0, noCountry = 0;
    var execRoles = [];
    var recentCutoff = asOfMs - Number(P.recent_posting_days) * DAY;

    jobs.forEach(function (j, i) {
      var c = classified[i];
      if (c.excluded) { excluded++; return; }
      var w = j.source === "web" ? webW : 1;
      total++;
      weighted += w;
      byFunction[c.function] = (byFunction[c.function] || 0) + w;
      if (c.function === deps().Classify.OTHER) unclassified++;
      if (j.posted_at) {
        withPosted++;
        var pt = Date.parse(j.posted_at);
        if (!isNaN(pt) && pt >= recentCutoff) recentPosted++;
      }
      if (j.source !== "web" && j.country) {
        atsWithCountry++;
        countries[j.country] = (countries[j.country] || 0) + 1;
        if (j.country === "IL") israel++; else abroad++;
      } else noCountry++;
      if (c.exec) execRoles.push({ title: j.title, level: c.exec.level, area: c.exec.area, url: j.apply_url, job_id: j.id, location: j.location });
    });
    execRoles = groupRoles(execRoles);

    var verified = last ? /^([2-9]|\d{2,}) sources$/.test(last.verify_status || "") || last.verify_status === "confirmed in source" : false;
    return {
      company_id: company.id,
      status: company.status,
      sector: company.sector,
      tagline: company.tagline,
      coverage_state: company.coverage.state,
      has_hiring_data: hasHiring,
      last_round: last
        ? { id: last.id, type: last.round_type, category: last.category, date: last.announced_date, amount_usd: last.amount_usd,
            source_url: last.source_url, verify_status: last.verify_status, verified: verified,
            investors: last.investors, months_ago: round(monthsBetween(last.announced_date, asOfMs), 2) }
        : null,
      hiring: {
        jobs: total, weighted_jobs: round(weighted, 2), excluded: excluded, unclassified: unclassified,
        by_function: Object.keys(byFunction).reduce(function (o, k) { if (byFunction[k]) o[k] = round(byFunction[k], 2); return o; }, {}),
        countries: Object.keys(countries).sort().map(function (k) { return { country: k, jobs: countries[k] }; }),
        israel_jobs: israel, abroad_jobs: abroad, jobs_without_country: noCountry, ats_jobs_with_country: atsWithCountry,
        with_posted_date: withPosted, posted_recently: recentPosted,
        web_jobs: jobs.filter(function (j, i) { return j.source === "web" && !classified[i].excluded; }).length,
      },
      exec_roles: execRoles,
      events: events || [],
    };
  }

  /** "event:<type>[:filter]" -> { type, filter }. */
  function eventArg(arg) {
    var i = arg.indexOf(":");
    return { type: (i === -1 ? arg : arg.slice(0, i)).trim(), filter: i === -1 ? "" : arg.slice(i + 1).trim() };
  }

  /** True for a group that adjusts a score instead of carrying weight in it. */
  function isAdjustment(signal) {
    var first = String(signal || "").split(/\s+OR\s+/)[0].trim();
    return first.indexOf("event:") === 0 || first.indexOf("event_penalty:") === 0;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Signals: each returns { value: 0..1 | null, evidence: [...], dated: ms | null, inferred?: true }

  function evalSignal(sig, inp, rules, ctx) {
    var P = rules.params;
    var s = String(sig).trim();
    var colon = s.indexOf(":");
    var name = colon === -1 ? s : s.slice(0, colon);
    var arg = colon === -1 ? "" : s.slice(colon + 1).trim();
    var h = inp.hiring;
    var hiringAsOf = { dated: ctx.jobsAsOfMs };
    var lr = inp.last_round;

    function unavailable(reason) { return { value: null, evidence: [{ type: "missing", text: reason }], dated: null }; }
    function hiringMissing() { return unavailable("No reliable job data (" + inp.coverage_state + ")"); }

    switch (name) {
      case "funding_strength": {
        if (!lr) return unavailable("No funding round on record");
        var stage = Number(P["stage:" + lr.category]);
        if (isNaN(stage)) stage = Number(P["stage:Undisclosed"]) || 0;
        var amt = lr.amount_usd ? logNorm(lr.amount_usd, Number(P.amount_lo), Number(P.amount_hi)) : null;
        var base = amt === null ? stage : 0.5 * stage + 0.5 * amt;
        var rec = recency(lr.months_ago, Number(P.half_life_months));
        return {
          value: base * rec,
          evidence: [{ type: "funding", text: lr.type + (lr.amount_usd ? ", $" + Math.round(lr.amount_usd / 1e6) + "M" : ", amount undisclosed") + ", " + lr.date, url: lr.source_url, date: lr.date }],
          dated: parseDate(lr.date),
          detail: { stage: stage, amount: amt, recency: round(rec, 4) },
        };
      }
      case "recent_funding": {
        if (!lr) return unavailable("No funding round on record");
        var r2 = recency(lr.months_ago, Number(P.half_life_months));
        return { value: r2, evidence: [{ type: "funding", text: lr.type + ", " + lr.date, url: lr.source_url, date: lr.date }], dated: parseDate(lr.date) };
      }
      case "hiring_activity": {
        if (!inp.has_hiring_data) return hiringMissing();
        if (inp.coverage_state === "confirmed_zero") return { value: 0, evidence: [{ type: "hiring", text: "No open jobs (confirmed by the job board)" }], dated: hiringAsOf.dated };
        var vol = logNorm(h.weighted_jobs, Number(P.jobs_lo), Number(P.jobs_hi));
        var share = Number(P.recent_posting_share);
        var v = h.with_posted_date ? (1 - share) * vol + share * (h.posted_recently / h.with_posted_date) : vol;
        return {
          value: v,
          evidence: [{ type: "hiring", text: h.jobs + " open jobs" + (h.web_jobs ? " (" + h.web_jobs + " from a career page, counted at half weight)" : "") + (h.with_posted_date ? "; " + h.posted_recently + " posted in the last " + P.recent_posting_days + " days" : "") }],
          dated: hiringAsOf.dated,
        };
      }
      case "open_jobs": {
        if (!inp.has_hiring_data) return hiringMissing();
        return { value: logNorm(h.weighted_jobs, Number(P.jobs_lo), Number(P.jobs_hi)), evidence: [{ type: "hiring", text: h.jobs + " open jobs" }], dated: hiringAsOf.dated };
      }
      case "hiring": {
        if (!inp.has_hiring_data) return hiringMissing();
        var fns = arg.split("+").map(function (x) { return x.trim(); });
        var n = fns.reduce(function (sum, f) { return sum + (h.by_function[f] || 0); }, 0);
        return {
          value: logNorm(n, Number(P.function_jobs_lo), Number(P.function_jobs_hi)),
          evidence: [{ type: "hiring", text: round(n, 1) + " open " + fns.join(" / ") + " jobs" }],
          dated: hiringAsOf.dated,
        };
      }
      case "function_breadth": {
        if (!inp.has_hiring_data) return hiringMissing();
        var C = deps().Classify;
        var count = Object.keys(h.by_function).filter(function (f) { return f !== C.OTHER && f !== C.EXEC && h.by_function[f] > 0; }).length;
        return { value: Math.min(1, count / Number(P.breadth_hi)), evidence: [{ type: "hiring", text: "Hiring in " + count + " functions" }], dated: hiringAsOf.dated };
      }
      case "countries_abroad": {
        if (!inp.has_hiring_data) return hiringMissing();
        if (inp.coverage_state === "confirmed_zero") return { value: 0, evidence: [{ type: "hiring", text: "No open jobs" }], dated: hiringAsOf.dated };
        if (h.ats_jobs_with_country < Number(P.min_jobs_with_country)) return unavailable("Fewer than " + P.min_jobs_with_country + " jobs with a known country");
        var abroad = h.countries.filter(function (c) { return c.country !== "IL"; });
        return {
          value: logNorm(abroad.length, Number(P.countries_lo), Number(P.countries_hi)),
          evidence: [{ type: "hiring", text: abroad.length ? "Hiring outside Israel in " + abroad.map(function (c) { return c.country; }).join(", ") : "No jobs outside Israel" }],
          dated: hiringAsOf.dated,
        };
      }
      case "exec_role": {
        if (!inp.has_hiring_data) return hiringMissing();
        var areas = arg === "any" ? null : arg.split("+").map(function (x) { return x.trim(); });
        var roles = inp.exec_roles.filter(function (r) { return !areas || areas.indexOf(r.area) !== -1; });
        return {
          value: roles.length ? 1 : 0,
          evidence: roles.length
            ? roles.slice(0, 3).map(function (r) { return { type: "exec_role_open", text: "Hiring for: " + r.title, url: r.url }; })
            : [{ type: "exec_role_open", text: "No open executive role" + (areas ? " in " + areas.join(" / ") : "") }],
          dated: hiringAsOf.dated,
        };
      }
      case "sector": {
        if (!inp.sector || inp.sector === "Other") return unavailable("Sector not known");
        var list = arg.split("|").map(function (x) { return x.trim(); });
        var hit = list.indexOf(inp.sector) !== -1;
        return { value: hit ? 1 : 0, evidence: [{ type: "sector", text: "Sector: " + inp.sector }], dated: null };
      }
      case "tagline": {
        if (!inp.tagline) return unavailable("No tagline");
        var match = deps().Classify.compilePattern(arg);
        var yes = match(inp.tagline);
        return { value: yes ? 1 : 0, evidence: [{ type: "tagline", text: (yes ? "Inferred from tagline: " : "Tagline does not suggest it: ") + inp.tagline }], dated: null, inferred: true };
      }
      case "event":
      case "event_penalty": {
        var ea = eventArg(arg);
        var windowDays = Number(P.event_window_days) || 90;
        var fnList = ea.type === "executive_appointment" && ea.filter ? ea.filter.split("+").map(function (x) { return x.trim(); }) : null;
        var textMatch = !fnList && ea.filter ? deps().Classify.compilePattern(ea.filter) : null;
        var hits = (inp.events || []).filter(function (e) {
          if (e.type !== ea.type) return false;
          if (fnList) return fnList.indexOf(e.function) !== -1;
          if (textMatch) return textMatch(e.partner || "") || textMatch(e.text || "");
          return true;
        });
        if (!hits.length) return { value: 0, evidence: [{ type: "event", text: "No recent " + ea.type.replace(/_/g, " ") + (ea.filter ? " (" + ea.filter + ")" : "") }], dated: null };
        var best = hits.reduce(function (b, e) { return e.age_days < b.age_days ? e : b; }, hits[0]);
        return {
          value: Math.max(0, 1 - best.age_days / windowDays),
          evidence: hits.slice(0, 3).map(function (e) {
            return { type: "event", text: e.text + ", " + e.date + (e.verified_by === "review" ? " (approved in review)" : ""), url: e.url, date: e.date };
          }),
          dated: parseDate(best.date),
        };
      }
      default:
        throw new Error("Unknown signal: " + s);
    }
  }

  /** "a OR b": the highest available value; unavailable only if every part is. */
  function evalExpression(expr, inp, rules, ctx) {
    var parts = String(expr).split(/\s+OR\s+/).map(function (p) { return evalSignal(p, inp, rules, ctx); });
    var best = null;
    parts.forEach(function (p) { if (p.value !== null && (best === null || p.value > best.value)) best = p; });
    if (best) return best;
    return { value: null, evidence: parts.reduce(function (a, p) { return a.concat(p.evidence); }, []), dated: null };
  }

  /** Which data a score rests on, for display: "Full data", "Funding data only", "Partial data (missing: …)", "No data". */
  function coverageLabel(contributions) {
    contributions = contributions.filter(function (c) { return !c.adjustment; });
    var avail = contributions.filter(function (c) { return c.value !== null; });
    if (!avail.length) return "No data";
    if (avail.length === contributions.length) return "Full data";
    if (avail.every(function (c) { return /funding/.test(c.signal); })) return "Funding data only";
    return "Partial data (missing: " + contributions.filter(function (c) { return c.value === null; }).map(function (c) { return c.label || c.group; }).join(", ") + ")";
  }

  /** minCoverage: share of the weight that must have data for a score (default params.min_coverage_score). */
  function scoreGroups(groups, inp, rules, ctx, minCoverage) {
    var totalW = 0, availW = 0, sum = 0, adjust = 0;
    var contributions = groups.map(function (g) {
      var w = Number(g.weight);
      var r = evalExpression(g.signal, inp, rules, ctx);
      var c = { group: g.id, label: g.label, signal: g.signal, weight: w, value: r.value === null ? null : round(r.value, 4), evidence: r.evidence, dated: r.dated, inferred: !!r.inferred };
      if (isAdjustment(g.signal)) {
        c.adjustment = String(g.signal).trim().indexOf("event_penalty:") === 0 ? "penalty" : "bonus";
        if (r.value !== null) adjust += (c.adjustment === "penalty" ? -1 : 1) * w * r.value;
        return c;
      }
      totalW += w;
      if (r.value !== null) { availW += w; sum += w * r.value; }
      return c;
    });
    var coverage = totalW ? availW / totalW : 0;
    contributions.forEach(function (c) {
      if (c.adjustment) c.points = c.value === null ? null : round((c.adjustment === "penalty" ? -1 : 1) * c.weight * c.value, 2);
      else c.points = c.value === null || !availW ? null : round((100 * c.weight * c.value) / availW, 2);
    });
    var min = minCoverage === undefined ? Number(rules.params.min_coverage_score) : Number(minCoverage);
    var base = coverage >= min && availW ? (100 * sum) / availW : null;
    var score = base === null ? null : round(Math.max(0, Math.min(100, base + adjust)), 1);
    return { score: score, coverage: round(coverage, 3), coverage_label: coverageLabel(contributions), contributions: contributions };
  }

  function tierFor(result, inp, rules, ctx) {
    var P = rules.params;
    if (inp.status === "Acquired" || inp.status === "Public") return { tier: null, reason: inp.status.toLowerCase() };
    if (result.score === null) return { tier: null, reason: "insufficient data" };
    if (result.coverage < Number(P.min_coverage_tier)) return { tier: null, reason: "coverage below " + P.min_coverage_tier };
    var s = result.score;
    var tier = s >= Number(P.tier1_min) ? 1 : s >= Number(P.tier2_min) ? 2 : s >= Number(P.tier3_min) ? 3 : null;
    if (tier === 1) {
      var positive = result.contributions.filter(function (c) { return c.value !== null && c.value > 0 && c.adjustment !== "penalty"; });
      var cutoff = ctx.asOfMs - Number(P.tier1_recent_days) * DAY;
      var recent = positive.some(function (c) { return c.dated !== null && c.dated >= cutoff; });
      if (positive.length < Number(P.tier1_min_groups) || !recent) return { tier: 2, reason: "tier 1 needs " + P.tier1_min_groups + " signal groups, one within " + P.tier1_recent_days + " days" };
    }
    return { tier: tier, reason: tier ? null : "below tier 3" };
  }

  function confidence(inp, coverage) {
    var points = 0;
    if (inp.last_round && inp.last_round.verified) points++;
    if (inp.coverage_state === "covered" || inp.coverage_state === "confirmed_zero") points++;
    if (inp.sector && inp.sector !== "Other") points++;
    if (coverage >= 0.9) points++;
    return points >= 4 ? "High" : points >= 2 ? "Medium" : "Low";
  }

  /**
   * All scores of one company from its observed inputs. ctx: { asOfMs, jobsAsOfMs }.
   * The importer calls this with the inputs stored in a release to re-check every score.
   */
  /** The context scoreCompany needs, from a batch's batch_date and jobs_as_of (both ISO strings). */
  function batchContext(batchDate, jobsAsOf) {
    return { asOfMs: Date.parse(batchDate), jobsAsOfMs: Date.parse(jobsAsOf || batchDate) };
  }

  function scoreCompany(inp, rules, ctx) {
    var scores = {};
    Object.keys(rules.groups).forEach(function (key) {
      var P = rules.params;
      var r = scoreGroups(rules.groups[key], inp, rules, ctx, key === "growth" && P.min_coverage_growth !== undefined ? P.min_coverage_growth : P.min_coverage_score);
      if (key !== "growth") {
        var t = tierFor(r, inp, rules, ctx);
        r.tier = t.tier;
        r.tier_reason = t.reason;
      } else {
        r.tier = null;
        r.tier_reason = null;
      }
      r.confidence = confidence(inp, r.coverage);
      scores[key] = r;
    });
    return scores;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Batch

  /**
   * Scores every company in the source. opts: { asOf: ISO date (default source.generated_at),
   * approvedEvents: { event_id: true } for needs_review events approved in the Review Queue }.
   * Returns { rules_version, batch_date, population_size, source_hash, classification, companies: [...] }.
   */
  function scoreBatch(source, rules, opts) {
    opts = opts || {};
    var C = deps().Classify;
    var asOf = opts.asOf || source.generated_at;
    var asOfMs = Date.parse(asOf);
    var jobsAsOf = (source.data_as_of && source.data_as_of.jobs_synced_at) || asOf;
    var ctx = batchContext(asOf, jobsAsOf);
    var prepared = C.prepareRules(rules.classification);

    var roundsBy = {}, jobsBy = {};
    source.rounds.forEach(function (r) { (roundsBy[r.company_id] = roundsBy[r.company_id] || []).push(r); });
    source.jobs.forEach(function (j) { (jobsBy[j.company_id] = jobsBy[j.company_id] || []).push(j); });
    var eventsBy = {};
    (source.company_events || []).forEach(function (e) { (eventsBy[e.company_id] = eventsBy[e.company_id] || []).push(e); });

    var allClassified = [];
    var companies = source.companies
      .filter(function (c) { return c.status !== "Shut Down"; })
      .slice()
      .sort(function (a, b) { return a.id - b.id; })
      .map(function (c) {
        var jobs = (jobsBy[c.id] || []).slice().sort(function (a, b) { return a.id - b.id; });
        var classified = jobs.map(function (j) { return C.classifyJob(j, prepared); });
        allClassified = allClassified.concat(classified);
        var inp = buildCompanyInputs(c, roundsBy[c.id] || [], jobs, classified, rules, asOfMs, eventInputs(eventsBy[c.id], rules, asOfMs, opts.approvedEvents));
        return { company_id: c.id, slug: c.slug, name: c.name, inputs: inp, scores: scoreCompany(inp, rules, ctx) };
      });

    // Display percentiles only (never an input).
    Object.keys(rules.groups).forEach(function (key) {
      var vals = companies.map(function (c) { return c.scores[key].score; }).filter(function (s) { return s !== null; }).sort(function (a, b) { return a - b; });
      companies.forEach(function (c) {
        var s = c.scores[key].score;
        if (s === null || !vals.length) { c.scores[key].display_percentile = null; return; }
        var below = 0;
        while (below < vals.length && vals[below] <= s) below++;
        c.scores[key].display_percentile = round((100 * below) / vals.length, 1);
      });
    });

    return {
      rules_version: rules.version,
      batch_date: asOf,
      jobs_as_of: jobsAsOf,
      population_size: companies.length,
      source_hash: source.hash,
      classification: C.classificationStats(allClassified),
      companies: companies,
    };
  }

  /** Score Simulator: what changes between the active and the draft rules (never writes anything). */
  function compareBatches(active, draft) {
    var byId = {};
    draft.companies.forEach(function (c) { byId[c.company_id] = c; });
    var ranks = function (batch, key) {
      var list = batch.companies.filter(function (c) { return c.scores[key] && c.scores[key].score !== null; })
        .sort(function (a, b) { return b.scores[key].score - a.scores[key].score || a.company_id - b.company_id; });
      var out = {};
      list.forEach(function (c, i) { out[c.company_id] = i + 1; });
      return out;
    };
    var rows = [];
    Object.keys(active.companies[0] ? active.companies[0].scores : {}).forEach(function (key) {
      var ra = ranks(active, key), rd = ranks(draft, key);
      active.companies.forEach(function (a) {
        var d = byId[a.company_id];
        if (!d || !d.scores[key]) return;
        var sa = a.scores[key], sd = d.scores[key];
        rows.push({
          company_id: a.company_id, name: a.name, score_type: key,
          active_score: sa.score, draft_score: sd.score,
          delta: sa.score === null || sd.score === null ? null : round(sd.score - sa.score, 1),
          active_rank: ra[a.company_id] || null, draft_rank: rd[a.company_id] || null,
          active_tier: sa.tier, draft_tier: sd.tier, tier_changed: sa.tier !== sd.tier,
        });
      });
    });
    return {
      rows: rows,
      tier_changes: rows.filter(function (r) { return r.tier_changed; }),
    };
  }

  // ---------------------------------------------------------------------------------------------------------
  // Rule validation (before publishing a draft)

  /** The most points one event signal may add or subtract: the published rules and every custom weight (panel, URL). */
  var MAX_EVENT_POINTS = 30;

  var KNOWN_SIGNALS = ["funding_strength", "recent_funding", "hiring_activity", "open_jobs", "hiring", "function_breadth", "countries_abroad", "exec_role", "sector", "tagline", "event", "event_penalty"];
  var EVENT_TYPES = ["executive_appointment", "office_opening", "hiring_plan", "product_launch", "partnership", "company_acquisition", "layoff"];

  function validateRules(rules) {
    var errors = [];
    var P = rules.params || {};
    var num = function (k) { return typeof P[k] === "number" && !isNaN(P[k]); };
    if (!rules.version) errors.push("rules version is missing");
    ["amount", "jobs", "function_jobs", "countries"].forEach(function (b) {
      if (!num(b + "_lo") || !num(b + "_hi") || !(P[b + "_hi"] > P[b + "_lo"]) || P[b + "_lo"] < 0) errors.push("bounds " + b + "_lo / " + b + "_hi must be numbers with 0 ≤ lo < hi");
    });
    if (!num("half_life_months") || P.half_life_months <= 0) errors.push("half_life_months must be > 0");
    if (P.event_window_days !== undefined && (!num("event_window_days") || P.event_window_days <= 0)) errors.push("event_window_days must be > 0");
    if (!num("web_job_weight") || P.web_job_weight < 0 || P.web_job_weight > 1) errors.push("web_job_weight must be between 0 and 1");
    if (!num("recent_posting_share") || P.recent_posting_share < 0 || P.recent_posting_share > 1) errors.push("recent_posting_share must be between 0 and 1");
    ["min_coverage_score", "min_coverage_growth", "min_coverage_tier"].forEach(function (k) { if (!num(k) || P[k] < 0 || P[k] > 1) errors.push(k + " must be between 0 and 1"); });
    if (!(P.tier1_min > P.tier2_min && P.tier2_min > P.tier3_min && P.tier3_min > 0 && P.tier1_min <= 100)) errors.push("tier thresholds must satisfy 100 ≥ tier1 > tier2 > tier3 > 0");
    Object.keys(P).filter(function (k) { return k.indexOf("stage:") === 0; }).forEach(function (k) { if (!num(k) || P[k] < 0 || P[k] > 1) errors.push(k + " must be between 0 and 1"); });

    var functions = rules.functions || [];
    Object.keys(rules.groups || {}).forEach(function (key) {
      var groups = rules.groups[key];
      var sum = 0;
      var ids = {};
      groups.forEach(function (g) {
        var adj = isAdjustment(g.signal);
        if (typeof g.weight !== "number" || isNaN(g.weight) || g.weight < 0) errors.push(key + "/" + g.id + ": weight must be a number ≥ 0");
        else if (adj && g.weight > MAX_EVENT_POINTS) errors.push(key + "/" + g.id + ": an event adjustment can move a score by at most " + MAX_EVENT_POINTS + " points");
        else if (!adj) sum += g.weight;
        if (adj && /\s+OR\s+/.test(String(g.signal))) errors.push(key + "/" + g.id + ": an event signal cannot be combined with OR");
        if (ids[g.id]) errors.push(key + ": duplicate group id " + g.id);
        ids[g.id] = true;
        String(g.signal || "").split(/\s+OR\s+/).forEach(function (part) {
          var name = part.split(":")[0].trim();
          var arg = part.indexOf(":") === -1 ? "" : part.slice(part.indexOf(":") + 1).trim();
          if (KNOWN_SIGNALS.indexOf(name) === -1) errors.push(key + "/" + g.id + ": unknown signal '" + name + "'");
          if ((name === "hiring" || (name === "exec_role" && arg !== "any")) && arg) {
            arg.split("+").forEach(function (f) { if (functions.indexOf(f.trim()) === -1) errors.push(key + "/" + g.id + ": unknown function '" + f.trim() + "'"); });
          }
          if ((name === "sector" || name === "tagline" || name === "hiring" || name === "exec_role") && !arg) errors.push(key + "/" + g.id + ": '" + name + "' needs an argument");
          if (name === "event" || name === "event_penalty") {
            var ea = eventArg(arg);
            if (EVENT_TYPES.indexOf(ea.type) === -1) errors.push(key + "/" + g.id + ": unknown event type '" + ea.type + "'");
            else if (ea.type === "executive_appointment" && ea.filter) {
              ea.filter.split("+").forEach(function (f) { if (functions.indexOf(f.trim()) === -1) errors.push(key + "/" + g.id + ": unknown function '" + f.trim() + "'"); });
            }
          }
        });
      });
      if (Math.abs(sum - 100) > 1e-9) errors.push(key + ": weights add up to " + sum + ", not 100 (event adjustments are not counted)");
    });

    // A spreadsheet error value or a formula in a rule cell means the rule was not stored as text.
    var badCell = function (v) { return /^\s*(=|#(ERROR!|NAME\?|REF!|VALUE!|N\/A|DIV\/0!|NUM!|NULL!))/.test(String(v === undefined || v === null ? "" : v)); };
    Object.keys(rules.groups || {}).forEach(function (key) {
      (rules.groups[key] || []).forEach(function (g) { if (badCell(g.signal)) errors.push(key + "/" + g.id + ": signal cell holds a formula or an error ('" + g.signal + "')"); });
    });
    (rules.classification || []).forEach(function (r) {
      if (badCell(r.pattern)) errors.push("classification " + r.id + ": pattern cell holds a formula or an error ('" + r.pattern + "'); exact matches are written ^title$");
      if (r.active === false) return;
      if (!String(r.pattern || "").trim()) errors.push("classification " + r.id + ": empty pattern");
      if (typeof r.priority !== "number" || isNaN(r.priority)) errors.push("classification " + r.id + ": priority must be a number");
      if (["exclude", "exec_exclude", "exec", "function"].indexOf(r.type) === -1) errors.push("classification " + r.id + ": unknown type '" + r.type + "'");
      if (r.type === "function" && functions.indexOf(r.target) === -1) errors.push("classification " + r.id + ": unknown function '" + r.target + "'");
      if (r.type === "exec" && ["C-level", "VP"].indexOf(r.target) === -1) errors.push("classification " + r.id + ": exec target must be C-level or VP");
    });
    return { ok: errors.length === 0, errors: errors };
  }

  /** A job title compared without case or extra spaces. */
  function normTitle(t) { return String(t === null || t === undefined ? "" : t).replace(/\s+/g, " ").trim().toLowerCase(); }
  /** One key per role at a company: "VP Product Marketing" -> "vp-product-marketing". */
  function roleKey(t) { return normTitle(t).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "role"; }

  /**
   * Postings with the same title at one company are one role: the postings stay (each is a real opening, often one
   * per location), the role lists their locations. The first posting gives the link and id.
   */
  function groupRoles(roles) {
    var out = [], byKey = {};
    roles.forEach(function (r) {
      var k = roleKey(r.title);
      var loc = String(r.location === null || r.location === undefined ? "" : r.location).replace(/\s+/g, " ").trim();
      var known = loc && !/^unspecified$/i.test(loc);
      if (!byKey[k]) {
        byKey[k] = { title: String(r.title).replace(/\s+/g, " ").trim(), level: r.level, area: r.area, url: r.url, job_id: r.job_id,
          role_key: k, job_ids: [], locations: [] };
        out.push(byKey[k]);
      }
      var g = byKey[k];
      g.job_ids.push(r.job_id);
      if (known && g.locations.indexOf(loc) === -1) g.locations.push(loc);
    });
    return out;
  }

  return {
    normTitle: normTitle, roleKey: roleKey, groupRoles: groupRoles,
    logNorm: logNorm, recency: recency, monthsBetween: monthsBetween, parseDate: parseDate,
    buildCompanyInputs: buildCompanyInputs, evalExpression: evalExpression, scoreGroups: scoreGroups, scoreCompany: scoreCompany, batchContext: batchContext, coverageLabel: coverageLabel,
    scoreBatch: scoreBatch, compareBatches: compareBatches, validateRules: validateRules, KNOWN_SIGNALS: KNOWN_SIGNALS,
    eventInputs: eventInputs, isAdjustment: isAdjustment, EVENT_TYPES: EVENT_TYPES, MAX_EVENT_POINTS: MAX_EVENT_POINTS,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasScoring;
