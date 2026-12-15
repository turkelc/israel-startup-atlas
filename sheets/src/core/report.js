/**
 * Growth Signals core: the weekly report "Israel Startup Weekly", an outward-facing deck. Plain JavaScript (Apps
 * Script and Node), no Apps Script APIs.
 *
 * Inputs:
 *   - the published release (the Release tab: approved, validated, checksummed), never drafts: scores, tier changes,
 *     movers, sectors and the inferred GTM entries, plus the release's own job classification rules;
 *   - the Atlas week (GET /api/digest/weekly, parsed by AtlasDigest.parseWeekly), the same data as the digest email:
 *     the week's funding rounds and the postings first seen in the week (classified here into executive roles).
 *   fromRelease(manifest, rows)             → the current release as companies + events
 *   snapshot(current, reportDate)           → the compact baseline stored after each report ("Report Baseline" tab)
 *   weeklyReportData(current, baseline, o)  → every number and list in the report, each with its source
 *   slidePlan(data)                         → the slides to render (the app layer only draws them)
 *
 * No internal notes in the deck (release ids, rules, coverage). Inferred GTM entries stay labeled "Inferred, not
 * purchase intent". Nothing is estimated or filled in: a missing amount is "undisclosed", a missing company summary
 * stays empty, and a section with nothing to show is left out.
 */
var AtlasReport = (function () {
  var SNAPSHOT_VERSION = 1;
  var SCORE_KEYS = ["growth", "gtm_digital_advertising", "gtm_cloud_infrastructure", "gtm_recruitment"];
  var GTM_KEYS = SCORE_KEYS.slice(1);
  var MIN_MOVERS = 5;
  var TOP_N = 5;
  var TABLE_ROWS = 10;
  var INFERRED_LABEL = "Inferred, not purchase intent";
  var DAY = 86400000;
  var CARDS_PER_SLIDE = 4;

  function deps() {
    if (typeof require !== "undefined") return { Classify: require("./classify.js"), Scoring: require("./scoring.js") };
    return { Classify: AtlasClassify, Scoring: AtlasScoring };
  }

  function parseDay(s) {
    var m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }

  function usd(n) {
    if (n === null || n === undefined || n === "" || isNaN(Number(n)) || Number(n) <= 0) return "undisclosed";
    n = Number(n);
    if (n >= 1e9) return "$" + trim(n / 1e9) + "B";
    if (n >= 1e6) return "$" + trim(n / 1e6) + "M";
    if (n >= 1e3) return "$" + trim(n / 1e3) + "K";
    return "$" + Math.round(n);
  }
  function trim(x) { return String(Math.round(x * 10) / 10); }
  /** "Acme Robotics" -> "AR": the badge shown when a company has no usable logo. */
  function initials(name) {
    var w = String(name || "").replace(/[^A-Za-z0-9 ]+/g, " ").trim().split(/\s+/).filter(Boolean);
    return ((w[0] || "?").charAt(0) + (w.length > 1 ? w[1].charAt(0) : (w[0] || "").charAt(1) || "")).toUpperCase();
  }
  /** The Monday of a YYYY-MM-DD date's week (ISO weeks start on Monday), as YYYY-MM-DD. */
  function mondayOf(day) {
    var t = parseDay(day);
    if (t === null) return day || "";
    var d = new Date(t), dow = d.getUTCDay() || 7;
    return new Date(t - (dow - 1) * DAY).toISOString().slice(0, 10);
  }
  /** "2026-12-14" -> "14/12/2026" */
  function dmy(day) {
    var m = String(day || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[3] + "/" + m[2] + "/" + m[1] : String(day || "");
  }
  function num(x) { return x === null || x === undefined || x === "" || isNaN(Number(x)) ? null : Number(x); }
  function tierText(t) { return t ? "Tier " + t : "no tier"; }
  function byName(a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; }

  // ---------------------------------------------------------------------------------------------------------
  // The release

  /** manifest: {key: value} (strings); rows: [[kind, key, company_id, json]]. */
  function fromRelease(manifest, rows) {
    var rules = {};
    try { rules = JSON.parse(manifest.rules_json || "{}") || {}; } catch (e) { rules = {}; }
    var byId = {}, order = [], events = [];
    rows.forEach(function (r) {
      var kind = r[0], key = r[1], id = Number(r[2]), data;
      try { data = JSON.parse(r[3]); } catch (e) { return; }
      if (kind === "event") { events.push(data); return; }
      if (kind !== "company" && kind !== "score") return;
      if (!byId[id]) { byId[id] = { id: id, scores: {} }; order.push(id); }
      var c = byId[id];
      if (kind === "company") {
        var inp = data.inputs || {};
        c.slug = data.slug; c.name = data.name; c.inputs = inp;
        c.sector = inp.sector || "Other"; c.status = inp.status || ""; c.coverage_state = inp.coverage_state || "unknown";
      } else {
        c.scores[key] = { score: num(data.score), tier: data.tier || null, tier_reason: data.tier_reason || "", coverage_label: data.coverage_label || "" };
      }
    });
    return {
      batch_id: manifest.batch_id, rules_version: manifest.rules_version, batch_date: manifest.batch_date,
      jobs_as_of: manifest.jobs_as_of, labels: rules.labels || {}, classification: Array.isArray(rules.classification) ? rules.classification : [],
      companies: order.map(function (id) { return byId[id]; }).filter(function (c) { return c.name; }),
      events: events,
    };
  }

  function fundingByCompany(events) {
    var f = {};
    events.forEach(function (e) {
      if (e.event_type !== "funding") return;
      var a = num(e.facts && e.facts.amount_usd);
      f[e.company_id] = (f[e.company_id] || 0) + (a && a > 0 ? a : 0);
    });
    return f;
  }

  /** The baseline kept for next week: names, sectors, coverage, scores, 12-month funding and event ids. */
  function snapshot(current, reportDate) {
    var funding = fundingByCompany(current.events);
    var companies = {};
    current.companies.forEach(function (c) {
      var sc = {};
      SCORE_KEYS.forEach(function (k) { var s = c.scores[k]; if (s) sc[k] = [s.score, s.tier]; });
      companies[c.id] = [c.name, c.sector, c.coverage_state, sc, funding[c.id] || 0];
    });
    return {
      v: SNAPSHOT_VERSION, report_date: reportDate, batch_id: current.batch_id, rules_version: current.rules_version,
      companies: companies,
      events: current.events.filter(function (e) { return e.event_type === "funding" || e.event_type === "executive_role_open"; })
        .map(function (e) { return e.event_id; }).sort(),
    };
  }

  /** A snapshot as cell texts of at most `size` characters (a cell holds 50,000). */
  function snapshotCells(snap, size) {
    var s = JSON.stringify(snap), out = [];
    size = size || 45000;
    for (var i = 0; i < s.length; i += size) out.push(s.slice(i, i + size));
    return out;
  }

  /** The snapshot back from its cells, or null when there is none or it is unreadable (treated as first report). */
  function parseSnapshot(cells) {
    var s = (cells || []).map(function (c) { return c === null || c === undefined ? "" : String(c); }).join("");
    if (!s) return null;
    try {
      var snap = JSON.parse(s);
      return snap && snap.v === SNAPSHOT_VERSION && snap.companies && snap.events ? snap : null;
    } catch (e) { return null; }
  }

  // ---------------------------------------------------------------------------------------------------------
  // The report data

  function companyPage(base, c) { return base ? base + "/companies/" + encodeURIComponent(c.slug) : null; }
  function ref(c, base) { return { company_id: c.id, name: c.name, slug: c.slug, url: companyPage(base, c) }; }

  /** opts: { reportDate: "YYYY-MM-DD", atlasBase: "https://…" } */
  function weeklyReportData(current, baseline, opts) {
    opts = opts || {};
    var base = (opts.atlasBase || "").replace(/\/$/, "");
    var first = !baseline;
    var prev = baseline ? baseline.companies : {};
    var byId = {};
    current.companies.forEach(function (c) { byId[c.id] = c; });
    var label = function (k) { return current.labels[k] || k; };

    // The week's funding rounds and new executive roles come from the Atlas week (the digest's data).
    var weekly = opts.weekly || null;
    var atlasRef = function (c) {
      return { name: c.name, url: base + c.path, tagline: c.tagline || "", logo_url: c.logo_url || null, initials: initials(c.name) };
    };
    var rounds = (weekly ? weekly.rounds : []).map(function (r) {
      return {
        company: atlasRef(r.company), round_type: r.round_type || "Undisclosed", amount_usd: num(r.amount_usd), amount_text: usd(r.amount_usd),
        date: r.announced_date || "", investors: (r.investors || []).map(function (i) { return i.name + (i.is_lead ? " (lead)" : ""); }),
        sources: r.source_url ? [r.source_url] : [],
      };
    }).sort(function (a, b) { return (b.amount_usd || 0) - (a.amount_usd || 0) || byName(a.company, b.company); });

    // New executive roles: postings first seen this week, classified with the release's own rules, one per title.
    // Left out entirely (null) when the job archive is too young to tell new postings from old ones.
    var roles = null;
    if (weekly && weekly.new_jobs_available) {
      var C = deps().Classify, S = deps().Scoring;
      var results = C.classifyJobs(weekly.new_jobs, current.classification || []);
      var byCompany = {}, order = [];
      weekly.new_jobs.forEach(function (j, i) {
        var x = results[i];
        if (!x || x.excluded || !x.exec) return;
        var k = j.company.path;
        if (!byCompany[k]) { byCompany[k] = { company: j.company, jobs: [] }; order.push(k); }
        byCompany[k].jobs.push({ title: j.title, level: x.exec.level, area: x.exec.area, url: j.url, job_id: j.url, location: j.location });
      });
      roles = [];
      order.forEach(function (k) {
        S.groupRoles(byCompany[k].jobs).forEach(function (g) {
          roles.push({ company: atlasRef(byCompany[k].company), title: g.title, level: g.level || "", area: g.area || "", locations: g.locations, sources: [g.url] });
        });
      });
      roles.sort(function (a, b) { return byName(a.company, b.company) || (a.title < b.title ? -1 : 1); });
    }

    // Company events verified this week (Part C), grouped by type in a fixed order.
    var companyEvents = (weekly && weekly.company_events ? weekly.company_events : []).map(function (e) {
      return { company: atlasRef(e.company), type: e.event_type, type_label: EVENT_LABELS[e.event_type] || e.event_type, text: e.text,
        date: e.event_date, review: e.verified_by === "review", sources: e.source_url ? [e.source_url] : [] };
    }).sort(function (a, b) { return EVENT_ORDER.indexOf(a.type) - EVENT_ORDER.indexOf(b.type) || byName(a.company, b.company); });

    // Tier changes per GTM score (a company new to the population counts as "not in last report").
    var tierChanges = [];
    if (!first) {
      current.companies.forEach(function (c) {
        GTM_KEYS.forEach(function (k) {
          var s = c.scores[k];
          if (!s) return;
          var p = prev[c.id], pt = p && p[3][k] ? p[3][k][1] : null;
          if ((pt || null) === (s.tier || null)) return;
          tierChanges.push({ key: k, label: label(k), company: ref(c, base), from: p ? tierText(pt) : "not in last report", to: tierText(s.tier),
            from_tier: pt || null, to_tier: s.tier || null, score: s.score });
        });
      });
      tierChanges.sort(function (a, b) {
        return GTM_KEYS.indexOf(a.key) - GTM_KEYS.indexOf(b.key) || (a.to_tier || 9) - (b.to_tier || 9) || byName(a.company, b.company);
      });
    }

    // Top movers per score: only companies with a score in both reports, and only when at least 5 have one.
    var movers = {};
    SCORE_KEYS.forEach(function (k) {
      if (first) { movers[k] = { label: label(k), available: false, reason: "First report: no comparison yet.", up: [], down: [] }; return; }
      var both = [];
      current.companies.forEach(function (c) {
        var s = c.scores[k], p = prev[c.id];
        var ps = p && p[3][k] ? num(p[3][k][0]) : null;
        if (!s || s.score === null || ps === null) return;
        both.push({ company: ref(c, base), from: ps, to: s.score, delta: Math.round((s.score - ps) * 10) / 10 });
      });
      if (both.length < MIN_MOVERS) {
        movers[k] = { label: label(k), available: false, reason: "Fewer than " + MIN_MOVERS + " companies have this score in both reports.", up: [], down: [] };
        return;
      }
      var cmp = function (a, b) { return Math.abs(b.delta) - Math.abs(a.delta) || byName(a.company, b.company); };
      movers[k] = { label: label(k), available: true, reason: "", compared: both.length,
        up: both.filter(function (m) { return m.delta > 0; }).sort(cmp).slice(0, TOP_N),
        down: both.filter(function (m) { return m.delta < 0; }).sort(cmp).slice(0, TOP_N) };
    });

    // Sector trends: count, average Growth score, companies in Tier 1–2 of any GTM score, 12-month funding.
    var funding = fundingByCompany(current.events);
    function sectorStats(list) {
      var out = {};
      list.forEach(function (x) {
        var o = out[x.sector] || (out[x.sector] = { sector: x.sector, companies: 0, growth_sum: 0, growth_n: 0, tier12: 0, funding_usd: 0 });
        o.companies++;
        if (x.growth !== null && x.growth !== undefined) { o.growth_sum += x.growth; o.growth_n++; }
        if (x.tiers.some(function (t) { return t === 1 || t === 2; })) o.tier12++;
        o.funding_usd += x.funding || 0;
      });
      Object.keys(out).forEach(function (s) {
        var o = out[s];
        o.avg_growth = o.growth_n ? Math.round(o.growth_sum / o.growth_n * 10) / 10 : null;
        delete o.growth_sum; delete o.growth_n;
      });
      return out;
    }
    var cur = sectorStats(current.companies.map(function (c) {
      return { sector: c.sector, growth: c.scores.growth ? c.scores.growth.score : null,
        tiers: GTM_KEYS.map(function (k) { return c.scores[k] ? c.scores[k].tier : null; }), funding: funding[c.id] };
    }));
    var before = first ? {} : sectorStats(Object.keys(prev).map(function (id) {
      var p = prev[id];
      return { sector: p[1], growth: p[3].growth ? num(p[3].growth[0]) : null,
        tiers: GTM_KEYS.map(function (k) { return p[3][k] ? p[3][k][1] : null; }), funding: p[4] };
    }));
    var sectors = Object.keys(cur).map(function (s) {
      var o = cur[s];
      o.prev = first ? null : before[s] ? { companies: before[s].companies, avg_growth: before[s].avg_growth, tier12: before[s].tier12, funding_usd: before[s].funding_usd } : { companies: 0, avg_growth: null, tier12: 0, funding_usd: 0 };
      return o;
    }).sort(function (a, b) {
      return (a.sector === "Other") - (b.sector === "Other") || b.companies - a.companies || (a.sector < b.sector ? -1 : 1); // "Other" last
    });

    // Inferred: companies entering Tier 1–2 of a GTM score, with the observed facts behind it.
    var inferred = GTM_KEYS.map(function (k) {
      var items = [];
      if (!first) {
        current.companies.forEach(function (c) {
          var s = c.scores[k];
          if (!s || !(s.tier === 1 || s.tier === 2)) return;
          var p = prev[c.id], pt = p && p[3][k] ? p[3][k][1] : null;
          if (pt === 1 || pt === 2) return;
          items.push({ company: ref(c, base), from: p ? tierText(pt) : "not in last report", to: tierText(s.tier), to_tier: s.tier,
            score: s.score, tier_reason: s.tier_reason, facts: factsBehind(c) });
        });
        items.sort(function (a, b) { return a.to_tier - b.to_tier || (b.score || 0) - (a.score || 0) || byName(a.company, b.company); });
      }
      return { key: k, label: label(k), items: items };
    });

    var tier12 = {};
    GTM_KEYS.forEach(function (k) {
      tier12[k] = current.companies.filter(function (c) { return c.scores[k] && (c.scores[k].tier === 1 || c.scores[k].tier === 2); }).length;
    });

    return {
      meta: {
        report_date: opts.reportDate, week_of: mondayOf(opts.reportDate), batch_id: current.batch_id, rules_version: current.rules_version, batch_date: current.batch_date,
        jobs_as_of: current.jobs_as_of || "", atlas_base: base, first_report: first, atlas_week: !!weekly, roles_available: roles !== null,
        baseline_batch_id: baseline ? baseline.batch_id : null, baseline_report_date: baseline ? baseline.report_date : null,
        same_batch: !!baseline && baseline.batch_id === current.batch_id,
        rules_changed: !!baseline && baseline.rules_version !== current.rules_version,
        baseline_rules_version: baseline ? baseline.rules_version : null,
      },
      kpis: {
        new_rounds: rounds.length,
        new_rounds_usd: rounds.reduce(function (s, r) { return s + (r.amount_usd || 0); }, 0),
        undisclosed_rounds: rounds.filter(function (r) { return !r.amount_usd; }).length,
        exec_roles: roles === null ? null : roles.length, tier12: tier12,
      },
      observed: { new_rounds: rounds, exec_roles: roles, company_events: companyEvents, tier_changes: tierChanges, movers: movers, sectors: sectors },
      inferred: inferred,
    };
  }

  /** Observed facts behind an inference, each with its source link where one exists. */
  function factsBehind(c) {
    var inp = c.inputs || {}, out = [];
    var lr = inp.last_round;
    if (lr && lr.type) out.push({ text: "Last round: " + lr.type + ", " + usd(lr.amount_usd) + (lr.date ? ", " + lr.date : ""), url: lr.source_url || null });
    var h = inp.hiring;
    if (inp.has_hiring_data && h) {
      var fn = Object.keys(h.by_function || {}).sort(function (a, b) { return h.by_function[b] - h.by_function[a] || (a < b ? -1 : 1); })
        .slice(0, 3).map(function (k) { return k + " " + h.by_function[k]; });
      out.push({ text: h.jobs + " open job" + (h.jobs === 1 ? "" : "s") + (fn.length ? " (" + fn.join(", ") + ")" : "") +
        (inp.coverage_state === "covered_partial" ? ", read from a career page" : ""), url: null });
    }
    (inp.exec_roles || []).slice(0, 2).forEach(function (r) { out.push({ text: "Hiring: " + r.title, url: r.url || null }); });
    return out;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Slides

  function cellLink(text, url) { return url ? { text: text, url: url } : text; }
  function cap(rows, total) {
    return { rows: rows.slice(0, TABLE_ROWS), more: Math.max(0, total - TABLE_ROWS) };
  }
  function signed(x) { return (x > 0 ? "+" : "") + x; }
  function dateLabel(d) {
    var t = parseDay(d);
    if (t === null) return d || "";
    var M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var x = new Date(t);
    return M[x.getUTCMonth()] + " " + x.getUTCDate() + ", " + x.getUTCFullYear();
  }

  /** The comparison line in the owner's email (never in the deck). */
  function comparisonLine(m) {
    if (m.first_report) return "First report: no comparison with an earlier week.";
    var s = "Compared with the report of " + dateLabel(m.baseline_report_date) + " (release " + m.baseline_batch_id + ").";
    if (m.same_batch) s += " No new release since then, so nothing changed.";
    if (m.rules_changed) s += " Scoring rules changed from " + m.baseline_rules_version + " to " + m.rules_version + ": score moves include the rule change.";
    return s;
  }

  /** "Week of 14/12/2026" */
  function weekLabel(m) { return "Week of " + dmy(m.week_of); }

  /**
   * Slides in order. Each: { layout, tokens, table?, chart?, cards?, kpis?, logo?, link? }.
   * Layouts: title, kpi, cards, table, chart, inferred, end. A table cell is text or { text, url }.
   * A section with nothing to show is left out, except the funding rounds (the week's main content), which say so.
   */
  var EVENT_ORDER = ["executive_appointment", "office_opening", "hiring_plan", "product_launch", "partnership", "company_acquisition", "layoff"];
  var EVENT_LABELS = {
    executive_appointment: "Executive appointments", office_opening: "New offices and countries", hiring_plan: "Hiring plans",
    product_launch: "Product launches", partnership: "Partnerships", company_acquisition: "Acquisitions by the company", layoff: "Layoffs",
  };

  function slidePlan(d) {
    var m = d.meta, k = d.kpis, o = d.observed, slides = [];
    var base = m.atlas_base;

    slides.push({ layout: "title", logo: true, tokens: { title: "Israel Startup Weekly", subtitle: weekLabel(m) } });

    var kpis = [
      { value: k.new_rounds + (k.undisclosed_rounds ? " (" + k.undisclosed_rounds + " undisclosed)" : ""), label: "Funding rounds" },
      { value: k.new_rounds_usd ? usd(k.new_rounds_usd) : "–", label: "Disclosed funding" },
    ];
    if (m.roles_available) kpis.push({ value: String(k.exec_roles), label: "New executive roles" });
    slides.push({ layout: "kpi", kpis: kpis, tokens: { title: "This week at a glance", note: "" } });

    // Funding rounds: one card per round, 4 per slide.
    var cards = o.new_rounds.map(function (r) {
      return {
        name: r.company.name, url: r.company.url, tagline: r.company.tagline, logo_url: r.company.logo_url, initials: r.company.initials,
        line: r.round_type + " · " + (r.amount_usd ? r.amount_text : "Amount undisclosed"),
        investors: r.investors.length ? "Investors: " + r.investors.slice(0, 5).join(", ") + (r.investors.length > 5 ? " and " + (r.investors.length - 5) + " more" : "") : "",
        source: r.sources[0] || null,
      };
    });
    var pages = Math.max(1, Math.ceil(cards.length / CARDS_PER_SLIDE));
    for (var p = 0; p < pages; p++) {
      slides.push({ layout: "cards", tokens: { title: "Funding rounds" + (pages > 1 ? " (" + (p + 1) + "/" + pages + ")" : ""), note: "" },
        cards: cards.slice(p * CARDS_PER_SLIDE, (p + 1) * CARDS_PER_SLIDE), empty: "No new funding rounds this week." });
    }

    // New executive roles: only when the job archive can tell new postings from old ones.
    if (m.roles_available) {
      var er = o.exec_roles.map(function (r) {
        return [cellLink(r.company.name, r.company.url), r.title, r.locations.join(", ") || "–", r.sources.length ? cellLink("Job posting", r.sources[0]) : "–"];
      });
      var c2 = cap(er, er.length);
      slides.push({ layout: "table", tokens: { title: "New executive roles", note: "" },
        table: { header: ["Company", "Role", "Location", "Link"], rows: c2.rows, more: c2.more, more_text: base ? "Every open job: " + base + "/jobs" : "", empty: "No new executive roles this week." } });
    }

    // This week's company events: one table grouped by type; no slide when there are none.
    if (o.company_events && o.company_events.length) {
      var evRows = o.company_events.map(function (e) {
        return [e.type_label, cellLink(e.company.name, e.company.url), e.text + (e.review ? " (approved in review)" : ""), e.sources.length ? cellLink("Source", e.sources[0]) : "–"];
      });
      var c4 = cap(evRows, evRows.length);
      slides.push({ layout: "table", tokens: { title: "This week's company events", note: "" },
        table: { header: ["Type", "Company", "Event", "Link"], rows: c4.rows, more: c4.more, more_text: "", empty: "" } });
    }

    if (!m.first_report) {
      var tc = o.tier_changes.map(function (t) { return [cellLink(t.company.name, t.company.url), t.label, t.from, t.to, t.score === null ? "–" : String(t.score)]; });
      if (tc.length) {
        var c3 = cap(tc, tc.length);
        slides.push({ layout: "table", tokens: { title: "Tier changes by GTM score", note: "" },
          table: { header: ["Company", "GTM score", "Last week", "Now", "Score"], rows: c3.rows, more: c3.more, more_text: base ? "All scores: " + base + "/signals" : "", empty: "" } });
      }

      var mv = [];
      SCORE_KEYS.forEach(function (key) {
        var x = o.movers[key];
        if (!x.available) return;
        x.up.slice(0, 3).forEach(function (r) { mv.push([x.label, cellLink(r.company.name, r.company.url), r.from + " → " + r.to, signed(r.delta)]); });
        x.down.slice(0, 3).forEach(function (r) { mv.push([x.label, cellLink(r.company.name, r.company.url), r.from + " → " + r.to, signed(r.delta)]); });
      });
      if (mv.length) {
        slides.push({ layout: "table", tokens: { title: "Top movers by score", note: "" },
          table: { header: ["Score", "Company", "Last week → now", "Change"], rows: mv.slice(0, 24), more: 0, empty: "" } });
      }
    }

    var sec = o.sectors.slice(0, TABLE_ROWS).map(function (s) {
      var p = s.prev;
      var d = function (now, before) { return p ? " (" + signed(Math.round((now - before) * 10) / 10) + ")" : ""; };
      return [s.sector, s.companies + d(s.companies, p && p.companies), s.avg_growth === null ? "–" : s.avg_growth + (p && p.avg_growth !== null ? d(s.avg_growth, p.avg_growth) : ""),
        s.tier12 + d(s.tier12, p && p.tier12), s.funding_usd ? usd(s.funding_usd) : "–"];
    });
    slides.push({ layout: "chart", chart: "sectors", tokens: { title: "Sector trends", note: m.first_report ? "" : "Change since last week in brackets." },
      table: { header: ["Sector", "Companies", "Avg Growth", "Tier 1–2", "Funding (12 mo)"], rows: sec, more: Math.max(0, o.sectors.length - TABLE_ROWS), more_text: "", empty: "" } });

    (m.first_report ? [] : d.inferred).forEach(function (g) {
      if (!g.items.length) return;
      var rows = g.items.map(function (it) {
        var facts = it.facts.map(function (f) { return f.text; }).join("; ") || "–";
        var src = it.facts.filter(function (f) { return f.url; })[0];
        return [cellLink(it.company.name, it.company.url), facts, src ? cellLink("Source", src.url) : "–", it.from + " → " + it.to];
      });
      var c = cap(rows, rows.length);
      slides.push({ layout: "inferred", tokens: { title: "Possible fit: " + g.label, banner: INFERRED_LABEL,
        note: "Companies that entered Tier 1–2 for " + g.label + ". The tier is inferred from the facts shown; it is not a sign of purchase intent." },
        table: { header: ["Company", "Facts", "Source", "Tier"], rows: c.rows, more: c.more, more_text: base ? "All scores: " + base + "/signals" : "", empty: "" } });
    });

    var about = base ? base + "/about" : "";
    slides.push({ layout: "end", link: about || null, tokens: { line: "Data and methodology: " + (about || "the Israel Startup Atlas About page") } });
    return slides;
  }

  /** Chart data (rows for the hidden Report Data tab): header + rows. */
  function chartData(d, id) {
    if (id === "sectors") {
      return [["Sector", "Companies", "Tier 1–2"]].concat(d.observed.sectors.slice(0, 10).map(function (s) { return [s.sector, s.companies, s.tier12]; }));
    }
    throw new Error("unknown chart " + id);
  }

  /** The owner's email: a short summary and the deck link. No reporter data, no private configuration. */
  function emailText(d, deckUrl) {
    var m = d.meta, k = d.kpis;
    var lines = [
      "Israel Startup Weekly: " + weekLabel(m),
      "",
      deckUrl,
      "",
      comparisonLine(m),
      "Release " + m.batch_id + ", scoring rules " + m.rules_version + ".",
      "",
      "- " + k.new_rounds + " funding round(s) this week" + (k.new_rounds_usd ? ", " + usd(k.new_rounds_usd) + " disclosed" : ""),
      "- " + (k.exec_roles === null ? "new executive roles left out (job archive younger than 8 days)" : k.exec_roles + " new executive role(s)"),
      "- " + d.observed.tier_changes.length + " tier change(s)",
      "",
      "Inferred (not purchase intent):",
    ];
    d.inferred.forEach(function (g) { lines.push("- " + g.label + ": " + g.items.length + " compan" + (g.items.length === 1 ? "y" : "ies") + " entered Tier 1–2"); });
    return lines.join("\n");
  }

  return {
    SCORE_KEYS: SCORE_KEYS, GTM_KEYS: GTM_KEYS, INFERRED_LABEL: INFERRED_LABEL, MIN_MOVERS: MIN_MOVERS, TABLE_ROWS: TABLE_ROWS,
    fromRelease: fromRelease, snapshot: snapshot, snapshotCells: snapshotCells, parseSnapshot: parseSnapshot,
    weeklyReportData: weeklyReportData, slidePlan: slidePlan, chartData: chartData, emailText: emailText,
    comparisonLine: comparisonLine, usd: usd, dateLabel: dateLabel, mondayOf: mondayOf, dmy: dmy, weekLabel: weekLabel, initials: initials,
    CARDS_PER_SLIDE: CARDS_PER_SLIDE, EVENT_ORDER: EVENT_ORDER, EVENT_LABELS: EVENT_LABELS,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasReport;
