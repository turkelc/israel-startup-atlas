/**
 * Growth Signals core: the weekly executive report. Plain JavaScript (Apps Script and Node), no Apps Script APIs.
 *
 * Input is the published release only (the Release tab: approved, validated, checksummed), never drafts.
 *   fromRelease(manifest, rows)             → the current release as companies + events
 *   snapshot(current, reportDate)           → the compact baseline stored after each report ("Report Baseline" tab)
 *   weeklyReportData(current, baseline, o)  → every number and list in the report, each with its source
 *   slidePlan(data)                         → the slides to render (the app layer only draws them)
 *
 * Observed facts (funding rounds, open executive roles, score and tier changes, sector and coverage counts) and
 * inferred opportunities (a company entering Tier 1–2 for a GTM category) are kept in separate sections and the
 * inferred ones are always labeled "Inferred, not purchase intent". Nothing is estimated or filled in: a missing
 * amount is shown as "undisclosed", a missing comparison as "first report".
 */
var AtlasReport = (function () {
  var SNAPSHOT_VERSION = 1;
  var SCORE_KEYS = ["growth", "gtm_digital_advertising", "gtm_cloud_infrastructure", "gtm_recruitment"];
  var GTM_KEYS = SCORE_KEYS.slice(1);
  var MIN_MOVERS = 5;
  var TOP_N = 5;
  var TABLE_ROWS = 10;
  var FIRST_REPORT_DAYS = 7;
  var INFERRED_LABEL = "Inferred, not purchase intent";
  var COVERAGE_LABELS = {
    covered: "Job board read in full",
    covered_partial: "Career page read (may be incomplete)",
    confirmed_zero: "Job board read, no open jobs",
    no_source: "No job source found",
    unknown: "Job source not checked yet",
  };
  var DAY = 86400000;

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
      jobs_as_of: manifest.jobs_as_of, labels: rules.labels || {},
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
    var reportMs = parseDay(opts.reportDate);
    var first = !baseline;
    var prev = baseline ? baseline.companies : {};
    var prevEvents = {};
    (baseline ? baseline.events : []).forEach(function (id) { prevEvents[id] = true; });
    var byId = {};
    current.companies.forEach(function (c) { byId[c.id] = c; });
    var label = function (k) { return current.labels[k] || k; };

    // New funding rounds: not in last week's release; on the first report, announced in the last 7 days.
    var rounds = current.events.filter(function (e) {
      if (e.event_type !== "funding" || !byId[e.company_id]) return false;
      if (!first) return !prevEvents[e.event_id];
      var t = parseDay(e.event_date);
      return t !== null && reportMs !== null && reportMs - t >= 0 && reportMs - t <= FIRST_REPORT_DAYS * DAY;
    }).map(function (e) {
      var f = e.facts || {};
      return {
        company: ref(byId[e.company_id], base), event_id: e.event_id, round_type: f.round_type || f.category || "Round",
        amount_usd: num(f.amount_usd), amount_text: usd(f.amount_usd), date: e.event_date || "",
        investors: (f.investors || []).map(function (i) { return typeof i === "string" ? i : i && i.name; }).filter(Boolean),
        verify_status: f.verify_status || "", sources: (e.source_urls || []).filter(Boolean),
      };
    }).sort(function (a, b) { return (b.amount_usd || 0) - (a.amount_usd || 0) || byName(a.company, b.company); });

    // Open executive roles: new since last week; on the first report, every role open now.
    var roles = current.events.filter(function (e) {
      return e.event_type === "executive_role_open" && byId[e.company_id] && (first || !prevEvents[e.event_id]);
    }).map(function (e) {
      var f = e.facts || {};
      return { company: ref(byId[e.company_id], base), event_id: e.event_id, title: f.title || "", level: f.level || "", area: f.area || "",
        locations: Array.isArray(f.locations) ? f.locations : [], sources: (e.source_urls || []).filter(Boolean) };
    }).sort(function (a, b) { return byName(a.company, b.company) || (a.title < b.title ? -1 : 1); });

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

    // Data coverage: how each company's hiring data was read.
    var covNow = {}, covPrev = {};
    current.companies.forEach(function (c) { covNow[c.coverage_state] = (covNow[c.coverage_state] || 0) + 1; });
    Object.keys(prev).forEach(function (id) { var st = prev[id][2]; covPrev[st] = (covPrev[st] || 0) + 1; });
    var states = Object.keys(COVERAGE_LABELS).concat(Object.keys(covNow).filter(function (s) { return !COVERAGE_LABELS[s]; }).sort());
    var coverage = states.filter(function (s) { return covNow[s] || covPrev[s]; }).map(function (s) {
      return { state: s, label: COVERAGE_LABELS[s] || s, companies: covNow[s] || 0, prev: first ? null : covPrev[s] || 0 };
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
        report_date: opts.reportDate, batch_id: current.batch_id, rules_version: current.rules_version, batch_date: current.batch_date,
        jobs_as_of: current.jobs_as_of || "", atlas_base: base, first_report: first,
        baseline_batch_id: baseline ? baseline.batch_id : null, baseline_report_date: baseline ? baseline.report_date : null,
        same_batch: !!baseline && baseline.batch_id === current.batch_id,
        rules_changed: !!baseline && baseline.rules_version !== current.rules_version,
        baseline_rules_version: baseline ? baseline.rules_version : null,
        rounds_basis: first ? "announced in the last " + FIRST_REPORT_DAYS + " days" : "new since the last report",
        roles_basis: first ? "open now" : "new since the last report",
      },
      kpis: {
        companies: current.companies.length, new_rounds: rounds.length,
        new_rounds_usd: rounds.reduce(function (s, r) { return s + (r.amount_usd || 0); }, 0),
        undisclosed_rounds: rounds.filter(function (r) { return !r.amount_usd; }).length,
        exec_roles: roles.length, tier12: tier12,
      },
      observed: { new_rounds: rounds, exec_roles: roles, tier_changes: tierChanges, movers: movers, sectors: sectors, coverage: coverage },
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

  /** The comparison line used on the title and in the email. */
  function comparisonLine(m) {
    if (m.first_report) return "First report: no comparison with an earlier week.";
    var s = "Compared with the report of " + dateLabel(m.baseline_report_date) + " (release " + m.baseline_batch_id + ").";
    if (m.same_batch) s += " No new release since then, so nothing changed.";
    if (m.rules_changed) s += " Scoring rules changed from " + m.baseline_rules_version + " to " + m.rules_version + ": score moves include the rule change.";
    return s;
  }

  /**
   * Slides in order. Each: { layout, tokens, table?: { header, rows, more, empty }, chart?: id }.
   * Layouts: title, kpi, table, chart, inferred, method. A cell is text or { text, url }.
   */
  function slidePlan(d) {
    var m = d.meta, k = d.kpis, o = d.observed, slides = [];
    var releaseLine = "Release " + m.batch_id + " · scoring rules " + m.rules_version + " · job data as of " + dateLabel(String(m.jobs_as_of || m.batch_date).slice(0, 10));

    slides.push({ layout: "title", tokens: { title: "Growth Signals weekly report", subtitle: dateLabel(m.report_date), release: releaseLine, comparison: comparisonLine(m) } });

    var roundsText = k.new_rounds + (k.undisclosed_rounds ? " (" + k.undisclosed_rounds + " undisclosed)" : "");
    slides.push({ layout: "kpi", tokens: {
      title: "This week at a glance", note: "Observed facts from the published release. " + comparisonLine(m),
      kpi1_value: String(k.companies), kpi1_label: "Companies scored",
      kpi2_value: roundsText, kpi2_label: "Funding rounds, " + m.rounds_basis,
      kpi3_value: k.new_rounds_usd ? usd(k.new_rounds_usd) : "–", kpi3_label: "Disclosed in those rounds",
      kpi4_value: String(k.exec_roles), kpi4_label: "Executive roles, " + m.roles_basis,
    } });

    var rr = o.new_rounds.map(function (r) {
      return [cellLink(r.company.name, r.company.url), r.round_type, r.amount_text, r.date, r.investors.slice(0, 3).join(", ") || "–",
        r.sources.length ? cellLink("source", r.sources[0]) : "–"];
    });
    var c1 = cap(rr, rr.length);
    slides.push({ layout: "table", tokens: { title: "Funding rounds (" + m.rounds_basis + ")", note: "Observed. Each round links to the article it was taken from." },
      table: { header: ["Company", "Round", "Amount", "Date", "Investors", "Source"], rows: c1.rows, more: c1.more, empty: "No funding rounds " + m.rounds_basis + "." } });

    var er = o.exec_roles.map(function (r) {
      return [cellLink(r.company.name, r.company.url), r.title + (r.locations.length ? " (" + r.locations.join(", ") + ")" : ""), r.level || "–", r.area || "–", r.sources.length ? cellLink("job posting", r.sources[0]) : "–"];
    });
    var c2 = cap(er, er.length);
    slides.push({ layout: "table", tokens: { title: "Executive roles (" + m.roles_basis + ")", note: "Observed open job postings. A posting shows hiring, not an appointment." },
      table: { header: ["Company", "Role", "Level", "Area", "Link"], rows: c2.rows, more: c2.more, empty: "No executive roles " + m.roles_basis + "." } });

    // Without a comparison (first report) the comparison slides would be empty: they are left out; the title slide says why.
    if (!m.first_report) {
      var tc = o.tier_changes.map(function (t) { return [cellLink(t.company.name, t.company.url), t.label, t.from, t.to, t.score === null ? "–" : String(t.score)]; });
      var c3 = cap(tc, tc.length);
      slides.push({ layout: "table", tokens: { title: "Tier changes by GTM score", note: "Observed change in the published scores. " + (m.rules_changed ? "Includes the effect of the rule change." : "") },
        table: { header: ["Company", "GTM score", "Last report", "Now", "Score"], rows: c3.rows, more: c3.more,
          empty: m.first_report ? "First report: tier changes appear from next week." : "No tier changes." } });

      var mv = [];
      SCORE_KEYS.forEach(function (key) {
        var x = o.movers[key];
        if (!x.available) { mv.push([x.label, "–", "–", x.reason]); return; }
        x.up.slice(0, 3).forEach(function (r) { mv.push([x.label, cellLink(r.company.name, r.company.url), r.from + " → " + r.to, signed(r.delta)]); });
        x.down.slice(0, 3).forEach(function (r) { mv.push([x.label, cellLink(r.company.name, r.company.url), r.from + " → " + r.to, signed(r.delta)]); });
        if (!x.up.length && !x.down.length) mv.push([x.label, "–", "–", "No score moved."]);
      });
      slides.push({ layout: "table", tokens: { title: "Top movers by score", note: "Observed. Up to 3 up and 3 down per score, among companies scored in both reports (at least " + MIN_MOVERS + ")." },
        table: { header: ["Score", "Company", "Last report → now", "Change"], rows: mv.slice(0, 24), more: 0, empty: "" } });
    }

    var sec = o.sectors.slice(0, TABLE_ROWS).map(function (s) {
      var p = s.prev;
      var d = function (now, before) { return p ? " (" + signed(Math.round((now - before) * 10) / 10) + ")" : ""; };
      return [s.sector, s.companies + d(s.companies, p && p.companies), s.avg_growth === null ? "–" : s.avg_growth + (p && p.avg_growth !== null ? d(s.avg_growth, p.avg_growth) : ""),
        s.tier12 + d(s.tier12, p && p.tier12), s.funding_usd ? usd(s.funding_usd) : "–"];
    });
    slides.push({ layout: "chart", chart: "sectors", tokens: { title: "Sector trends", note: "Observed. Change since the last report in brackets. Tier 1–2 counts a company once if it is in Tier 1 or 2 of any GTM score. Funding is the disclosed total of rounds in the last 12 months." },
      table: { header: ["Sector", "Companies", "Avg Growth", "Tier 1–2", "Funding (12 mo)"], rows: sec, more: Math.max(0, o.sectors.length - TABLE_ROWS), empty: "" } });

    var cov = o.coverage.map(function (c) { return [c.label, c.companies + (c.prev === null ? "" : " (" + signed(c.companies - c.prev) + ")")]; });
    slides.push({ layout: "chart", chart: "coverage", tokens: { title: "Data coverage", note: "How each company's hiring data was read. Scores with little data carry a low-coverage label and no tier." },
      table: { header: ["Hiring data", "Companies"], rows: cov, more: 0, empty: "" } });

    (m.first_report ? [] : d.inferred).forEach(function (g) {
      var rows = g.items.map(function (it) {
        var facts = it.facts.map(function (f) { return f.text; }).join("; ") || "–";
        var src = it.facts.filter(function (f) { return f.url; })[0];
        return [cellLink(it.company.name, it.company.url), facts, src ? cellLink("source", src.url) : "–", it.from + " → " + it.to + (it.score === null ? "" : " (score " + it.score + ")")];
      });
      var c = cap(rows, rows.length);
      slides.push({ layout: "inferred", tokens: { title: "Possible fit: " + g.label, banner: INFERRED_LABEL,
        note: "Companies that entered Tier 1–2 for " + g.label + ". The tier is inferred from the observed facts shown; it is not a sign of purchase intent." },
        table: { header: ["Company", "Observed facts", "Source", "Inferred tier"], rows: c.rows, more: c.more,
          empty: m.first_report ? "First report: companies entering Tier 1–2 appear from next week." : "No company entered Tier 1–2 this week." } });
    });

    slides.push({ layout: "method", tokens: { title: "Method and limits", body: methodText(m) } });
    return slides;
  }

  function methodText(m) {
    return [
      "Source: the published Growth Signals release " + m.batch_id + " (scoring rules " + m.rules_version + "), approved in the operations sheet and imported into the Israel Startup Atlas. Drafts are never used.",
      "Observed facts: funding rounds from news articles (each linked), open jobs read from company job boards and career pages, and the published scores.",
      "Inferred: a GTM tier is a rule-based estimate of possible product relevance. It is not purchase intent and not a buying signal.",
      "Limits: job data covers only companies whose job board could be read; amounts are shown only when disclosed; a company with little data gets no tier. Nothing in this report is estimated or filled in.",
      "Comparison: " + comparisonLine(m),
      "Methodology: " + (m.atlas_base ? m.atlas_base + "/about#growth-signals" : "see the Atlas About page"),
    ].join("\n\n");
  }

  /** Chart data (rows for the hidden Report Data tab): header + rows. */
  function chartData(d, id) {
    if (id === "sectors") {
      return [["Sector", "Companies", "Tier 1–2"]].concat(d.observed.sectors.slice(0, 10).map(function (s) { return [s.sector, s.companies, s.tier12]; }));
    }
    if (id === "coverage") {
      return [["Hiring data", "Companies"]].concat(d.observed.coverage.map(function (c) { return [c.label, c.companies]; }));
    }
    throw new Error("unknown chart " + id);
  }

  /** The owner's email: a short summary and the deck link. No reporter data, no private configuration. */
  function emailText(d, deckUrl) {
    var m = d.meta, k = d.kpis;
    var lines = [
      "Growth Signals weekly report, " + dateLabel(m.report_date),
      "",
      deckUrl,
      "",
      comparisonLine(m),
      "Release " + m.batch_id + ", scoring rules " + m.rules_version + ".",
      "",
      "Observed:",
      "- " + k.companies + " companies scored",
      "- " + k.new_rounds + " funding round(s) " + m.rounds_basis + (k.new_rounds_usd ? ", " + usd(k.new_rounds_usd) + " disclosed" : ""),
      "- " + k.exec_roles + " executive role(s) " + m.roles_basis,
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
    comparisonLine: comparisonLine, usd: usd, dateLabel: dateLabel,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasReport;
