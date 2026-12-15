/**
 * Growth Signals core: typed events (observed facts) for a batch. Plain JavaScript (Apps Script and Node).
 *   event = { event_id, company_id, event_type, event_date, facts, source_urls, confidence }
 * Types: funding, hiring_snapshot, executive_role_open, and the company events from the news (Phase 1b, Part C):
 * executive_appointment, office_opening, hiring_plan, product_launch, partnership, company_acquisition, layoff.
 * A company event is in a batch when it is one of the company's scoring inputs (verified, or approved in review).
 */
var AtlasEvents = (function () {
  var COMPANY_EVENT_TYPES = ["executive_appointment", "office_opening", "hiring_plan", "product_launch", "partnership", "company_acquisition", "layoff"];
  var TYPES = ["funding", "hiring_snapshot", "executive_role_open"].concat(COMPANY_EVENT_TYPES);

  function deps() {
    if (typeof require !== "undefined") return { Scoring: require("./scoring.js") };
    return { Scoring: AtlasScoring };
  }

  /** opts: { fundingDays: rounds announced within this many days of the batch date (default 365) } */
  function buildEvents(source, batch, opts) {
    opts = opts || {};
    var S = deps().Scoring;
    var asOfMs = Date.parse(batch.batch_date);
    var fundingDays = opts.fundingDays || 365;
    var inBatch = {};
    batch.companies.forEach(function (c) { inBatch[c.company_id] = c; });
    var events = [];

    source.rounds.forEach(function (r) {
      if (!inBatch[r.company_id]) return;
      var t = S.parseDate(r.announced_date);
      if (t === null || asOfMs - t > fundingDays * 86400000) return;
      var verified = /^([2-9]|\d{2,}) sources$/.test(r.verify_status || "") || r.verify_status === "confirmed in source";
      events.push({
        event_id: "funding:" + r.id, company_id: r.company_id, event_type: "funding", event_date: r.announced_date,
        facts: { round_id: r.id, round_type: r.round_type, category: r.category, amount_usd: r.amount_usd, investors: r.investors, verify_status: r.verify_status },
        source_urls: [r.source_url].concat(r.verify_sources || []).filter(Boolean),
        confidence: verified ? "High" : "Medium",
      });
    });

    batch.companies.forEach(function (c) {
      (c.inputs.events || []).forEach(function (e) {
        events.push({
          event_id: "company_event:" + e.id, company_id: c.company_id, event_type: e.type, event_date: e.date,
          facts: { text: e.text, function: e.function, partner: e.partner, verified_by: e.verified_by, atlas_event_id: e.id },
          source_urls: [e.url].filter(Boolean),
          confidence: e.verified_by === "review" ? "Medium" : "High",
        });
      });
    });

    batch.companies.forEach(function (c) {
      var inp = c.inputs;
      if (!inp.has_hiring_data) return;
      var day = String(batch.batch_date).slice(0, 10);
      events.push({
        event_id: "hiring:" + c.company_id + ":" + day, company_id: c.company_id, event_type: "hiring_snapshot", event_date: day,
        facts: { coverage_state: inp.coverage_state, jobs: inp.hiring.jobs, by_function: inp.hiring.by_function, countries: inp.hiring.countries,
          jobs_without_country: inp.hiring.jobs_without_country, web_jobs: inp.hiring.web_jobs },
        source_urls: [],
        confidence: inp.coverage_state === "covered_partial" ? "Low" : "High",
      });
      inp.exec_roles.forEach(function (r) {
        events.push({
          // One event per role (same title = one role, its postings' locations listed), not per posting.
          event_id: "exec_role:" + c.company_id + ":" + (r.role_key || S.roleKey(r.title)), company_id: c.company_id, event_type: "executive_role_open", event_date: day,
          facts: { title: r.title, level: r.level, area: r.area, label: "Hiring for", locations: r.locations || [], postings: (r.job_ids || [r.job_id]).length },
          source_urls: [r.url].filter(Boolean),
          confidence: "Medium",
        });
      });
    });

    events.sort(function (a, b) { return a.company_id - b.company_id || (a.event_id < b.event_id ? -1 : a.event_id > b.event_id ? 1 : 0); });
    return events;
  }

  return { TYPES: TYPES, COMPANY_EVENT_TYPES: COMPANY_EVENT_TYPES, buildEvents: buildEvents };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasEvents;
