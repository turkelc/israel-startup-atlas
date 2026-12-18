/**
 * Growth Signals scoring explorer: the logic behind the public web app. Plain JavaScript, no Apps Script APIs.
 *
 * - Server (Apps Script web app): buildPayload() turns the published Release tab into the data the page needs.
 * - Browser: rank() re-scores every company with the visitor's weights using the same core as the official scores
 *   (AtlasScoring.scoreCompany), so with the published weights it reproduces the published scores exactly.
 * - Node: the tests require this file directly.
 *
 * Read-only by design: nothing here writes, calls a model or needs a secret.
 */
var AtlasExplorer = (function () {
  function scoring() {
    if (typeof require !== "undefined") return require("../../src/core/scoring.js");
    return AtlasScoring;
  }

  var FORMAT_VERSION = 1;
  var NO_FUNDING = "No funding data";
  var cell = function (v) { return v === undefined || v === null ? "" : String(v); };

  /** Manifest [[key, value]] and rows [[kind, key, company_id, json]] as the Sheets API returns them. */
  function parseRelease(manifestValues, rowValues) {
    var manifest = {};
    (manifestValues || []).forEach(function (r) { if (r && cell(r[0])) manifest[cell(r[0])] = cell(r[1]); });
    var rows = (rowValues || [])
      .filter(function (r) { return r && r.some(function (v) { return cell(v) !== ""; }); })
      .map(function (r) { return [cell(r[0]), cell(r[1]), Number(cell(r[2])), cell(r[3])]; });
    return { manifest: manifest, rows: rows };
  }

  /**
   * The page data from a published release. Only an approved, validated release is accepted; anything else
   * (a draft, an empty tab, a half-written release) gives { ok: false } and the page shows no scores.
   * checksumOf(text) is injected: Utilities.computeDigest in Apps Script, crypto in Node.
   */
  function buildPayload(parsed, releaseText, checksumOf) {
    var m = parsed.manifest;
    var fail = function (why) { return { ok: false, error: why }; };
    if (!m.batch_id) return fail("No published release yet.");
    if (Number(m.format_version) !== FORMAT_VERSION) return fail("Unsupported release format " + m.format_version + ".");
    if (m.approval_status !== "approved" || m.validation_status !== "passed") return fail("The latest release is not approved.");
    if (Number(m.record_count) !== parsed.rows.length) return fail("The release is incomplete (" + parsed.rows.length + " of " + m.record_count + " rows).");
    if (checksumOf(releaseText(parsed.rows)) !== m.checksum) return fail("The release failed its checksum.");
    var rules;
    try { rules = JSON.parse(m.rules_json); } catch (e) { return fail("The release rules are unreadable."); }
    if (!rules || rules.version !== m.rules_version || !rules.groups) return fail("The release rules do not match the release.");

    var byId = {};
    var order = [];
    parsed.rows.forEach(function (r) {
      var kind = r[0], key = r[1], id = r[2], data;
      if (kind !== "company" && kind !== "score") return; // events and briefs are not needed here
      try { data = JSON.parse(r[3]); } catch (e) { return; }
      if (!byId[id]) { byId[id] = { id: id, official: {} }; order.push(id); }
      if (kind === "company") {
        byId[id].slug = data.slug;
        byId[id].name = data.name;
        byId[id].inputs = data.inputs;
      } else {
        byId[id].official[key] = { score: data.score, tier: data.tier, coverage_label: data.coverage_label };
      }
    });
    var companies = order.map(function (id) { return byId[id]; }).filter(function (c) { return c.inputs; });

    return {
      ok: true,
      release: {
        batch_id: m.batch_id, rules_version: m.rules_version, batch_date: m.batch_date, jobs_as_of: m.jobs_as_of || m.batch_date,
        approved_at: m.approved_at, population_size: Number(m.population_size), checksum: m.checksum,
      },
      rules: rules,
      companies: companies,
    };
  }

  /** JSON that is safe inside an inline script element: no closing tag, HTML comment or line-separator surprises. */
  function jsonForHtml(value) {
    return JSON.stringify(value)
      .replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
      .replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  }

  /** Split a long string into pieces for CacheService (100 KB per value). */
  function chunk(text, size) {
    var out = [];
    for (var i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
    return out.length ? out : [""];
  }

  // -------------------------------------------------------------------------------------------------------
  // Browser side

  function publishedWeights(rules, key) {
    var w = {};
    (rules.groups[key] || []).forEach(function (g) { w[g.id] = Number(g.weight); });
    return w;
  }

  /**
   * The most points one event signal may add or subtract, as in the published rules (AtlasScoring.MAX_EVENT_POINTS;
   * a test keeps the two equal). Kept here too because the Apps Script server loads this file without scoring.js.
   */
  var EVENT_MAX_POINTS = 30;

  /** True for an event bonus or penalty group ("event:…" / "event_penalty:…"): points, capped at EVENT_MAX_POINTS. */
  function isEventGroup(g) {
    var sig = String((g && g.signal) || "").trim();
    return sig.indexOf("event:") === 0 || sig.indexOf("event_penalty:") === 0;
  }

  /** The rules with one score type only and the visitor's weights (missing ids keep the published weight). */
  function rulesWithWeights(rules, key, weights) {
    var groups = {};
    groups[key] = (rules.groups[key] || []).map(function (g) {
      var w = weights && weights[g.id] !== undefined ? Number(weights[g.id]) : Number(g.weight);
      w = isNaN(w) || w < 0 ? 0 : w;
      if (isEventGroup(g)) w = Math.min(w, EVENT_MAX_POINTS); // never more points than the rules allow
      return { id: g.id, label: g.label, signal: g.signal, weight: w };
    });
    return { version: rules.version, functions: rules.functions, params: rules.params, labels: rules.labels, groups: groups };
  }

  function stageOf(c) { return c.inputs.last_round ? c.inputs.last_round.category || "Undisclosed" : NO_FUNDING; }
  function sectorOf(c) { return c.inputs.sector || "Other"; }

  /** Sector and stage options with counts, for the filters. */
  function facets(payload) {
    var sectors = {}, stages = {};
    payload.companies.forEach(function (c) {
      sectors[sectorOf(c)] = (sectors[sectorOf(c)] || 0) + 1;
      stages[stageOf(c)] = (stages[stageOf(c)] || 0) + 1;
    });
    var list = function (o) { return Object.keys(o).sort().map(function (k) { return { value: k, count: o[k] }; }); };
    return { sectors: list(sectors), stages: list(stages) };
  }

  /**
   * Every company scored with the given weights, best first. filters: { sector, stage } ("" = all).
   * Returns { ranked: [{ company, result }], unscored: n } where result is AtlasScoring's score object for `key`.
   */
  function rank(payload, key, weights, filters) {
    var S = scoring();
    var f = filters || {};
    var ctx = S.batchContext(payload.release.batch_date, payload.release.jobs_as_of);
    var rules = rulesWithWeights(payload.rules, key, weights);
    var ranked = [], unscored = 0;
    payload.companies.forEach(function (c) {
      if (f.sector && sectorOf(c) !== f.sector) return;
      if (f.stage && stageOf(c) !== f.stage) return;
      var result = S.scoreCompany(c.inputs, rules, ctx)[key];
      if (result.score === null) unscored++;
      else ranked.push({ company: c, result: result });
    });
    ranked.sort(function (a, b) { return b.result.score - a.result.score || a.company.id - b.company.id; });
    return { ranked: ranked, unscored: unscored };
  }

  /**
   * The "why" panel: observed facts (with sources) kept apart from inferred relevance.
   * observed: funding, hiring by function and country, open executive roles, sector, from the stored inputs.
   * inferred: the score groups that rest on an inference (e.g. a tagline match) and how each group adds up.
   */
  function explain(c, result, atlasBase) {
    var inp = c.inputs, observed = [], inferred = [];
    var profile = atlasBase ? atlasBase.replace(/\/$/, "") + "/companies/" + c.slug : null;
    var lr = inp.last_round;
    if (lr) {
      observed.push({
        kind: "funding",
        text: "Latest round: " + lr.type + (lr.amount_usd ? ", $" + Math.round(lr.amount_usd / 1e6) + "M" : ", amount undisclosed") + ", " + lr.date +
          (lr.investors && lr.investors.length ? " (" + lr.investors.slice(0, 3).map(function (i) { return i.name; }).join(", ") + ")" : "") +
          (lr.verified ? ", confirmed by a second source" : ""),
        url: lr.source_url || null,
      });
    } else observed.push({ kind: "funding", text: "No funding round on record", url: null });

    var h = inp.hiring;
    if (!inp.has_hiring_data) {
      observed.push({ kind: "hiring", text: "No reliable job data (" + String(inp.coverage_state).replace(/_/g, " ") + ")", url: null });
    } else if (inp.coverage_state === "confirmed_zero") {
      observed.push({ kind: "hiring", text: "No open jobs (confirmed by the job board)", url: profile });
    } else {
      var fns = Object.keys(h.by_function).sort(function (a, b) { return h.by_function[b] - h.by_function[a]; })
        .map(function (f) { return f + " " + Math.round(h.by_function[f] * 10) / 10; });
      observed.push({ kind: "hiring", text: h.jobs + " open jobs" + (fns.length ? ": " + fns.join(", ") : ""), url: profile });
      if (h.countries.length) {
        observed.push({ kind: "countries", text: "Jobs by country: " + h.countries.map(function (x) { return x.country + " " + x.jobs; }).join(", ") +
          (h.jobs_without_country ? " (" + h.jobs_without_country + " without a country)" : ""), url: profile });
      }
    }
    (inp.exec_roles || []).slice(0, 5).forEach(function (r) {
      observed.push({ kind: "exec_role", text: "Hiring for: " + r.title + " (" + r.level + ", " + r.area + ")", url: r.url || null });
    });
    if (inp.sector && inp.sector !== "Other") observed.push({ kind: "sector", text: "Sector: " + inp.sector, url: profile });

    (result ? result.contributions : []).forEach(function (g) {
      inferred.push({
        group: g.label || g.group,
        inferred: g.inferred,
        available: g.value !== null,
        value: g.value,
        points: g.points,
        weight: g.weight,
        text: g.evidence.map(function (e) { return e.text; }).join("; "),
      });
    });
    return { observed: observed, groups: inferred };
  }

  // ---------------------------------------------------------------------------------------------------------
  // Slider labels: raw weights are relative, so each is shown with its effective share after scaling

  /**
   * { id: whole-number percent } that sum to exactly 100 (largest remainder), or all 0 when the total is 0.
   * The score itself uses the exact proportions; the rounding is only for display.
   */
  function effectiveShares(weights, adjust) {
    adjust = adjust || {};
    var all = Object.keys(weights || {});
    var ids = all.filter(function (id) { return !adjust[id]; });
    var total = ids.reduce(function (s, id) { return s + Math.max(0, Number(weights[id]) || 0); }, 0);
    var out = {};
    if (!total) { ids.forEach(function (id) { out[id] = 0; }); return out; }
    var parts = ids.map(function (id, i) {
      var exact = (100 * Math.max(0, Number(weights[id]) || 0)) / total;
      out[id] = Math.floor(exact);
      return { id: id, rest: exact - Math.floor(exact), i: i };
    });
    var left = 100 - ids.reduce(function (s, id) { return s + out[id]; }, 0);
    parts.sort(function (a, b) { return b.rest - a.rest || a.i - b.i; });
    for (var k = 0; k < left; k++) out[parts[k].id]++;
    all.forEach(function (id) { if (adjust[id]) out[id] = adjust[id]; });
    return out;
  }

  /**
   * "88 → 32%": the slider value and its effective share. A company-event group adds or subtracts points instead
   * of taking a share: "8 → +8 pts" / "10 → −10 pts" (at most, for an event today).
   */
  function weightText(raw, share) {
    if (share === "bonus") return String(raw) + " \u2192 +" + raw + " pts";
    if (share === "penalty") return String(raw) + " \u2192 \u2212" + raw + " pts";
    return String(raw) + " \u2192 " + share + "%";
  }

  /** { group id: "bonus" | "penalty" } for the company-event groups of one score type (outside the shares). */
  function adjustmentsOf(rules, key) {
    var out = {};
    ((rules && rules.groups && rules.groups[key]) || []).forEach(function (g) {
      var sig = String(g.signal || "").trim();
      if (sig.indexOf("event_penalty:") === 0) out[g.id] = "penalty";
      else if (sig.indexOf("event:") === 0) out[g.id] = "bonus";
    });
    return out;
  }

  /**
   * The sliders of one score type in two sections: the weighted groups (relative weights, shown as % shares) and
   * the company-event groups that add or subtract points (outside the weights). Rule order is kept in each.
   */
  function weightSections(rules, key) {
    var adjust = adjustmentsOf(rules, key);
    var groups = (rules && rules.groups && rules.groups[key]) || [];
    return {
      weighted: groups.filter(function (g) { return !adjust[g.id]; }),
      adjustments: groups.filter(function (g) { return !!adjust[g.id]; }),
    };
  }

  /** The total shown beside the sliders: the weighted groups only. Event bonuses and penalties are points, not weights. */
  function weightedTotal(weights, adjust) {
    adjust = adjust || {};
    return Object.keys(weights || {}).reduce(function (s, id) { return adjust[id] ? s : s + Math.max(0, Number(weights[id]) || 0); }, 0);
  }

  // ---------------------------------------------------------------------------------------------------------
  // Control panel cards: four fixed cards (the top published weights) and one "Additional signal" card

  var FIXED_CARDS = 4;

  /** The weighted signals with the highest published weight, best first (rule order breaks ties). */
  function topSignals(rules, key, n) {
    n = n || FIXED_CARDS;
    return weightSections(rules, key).weighted
      .map(function (g, i) { return { id: g.id, w: Number(g.weight) || 0, i: i }; })
      .sort(function (a, b) { return b.w - a.w || a.i - b.i; })
      .slice(0, n)
      .map(function (x) { return x.id; });
  }

  /**
   * The panel's cards for one score type: fixed = the top published weights; extra = every other signal, in two
   * groups (weighted signals, event bonuses & penalties), for the "Additional signal" drop-down.
   */
  function panelCards(rules, key) {
    var fixed = topSignals(rules, key);
    var sec = weightSections(rules, key);
    var rest = function (g) { return fixed.indexOf(g.id) === -1; };
    return { fixed: fixed, extra: { weighted: sec.weighted.filter(rest), adjustments: sec.adjustments.filter(rest) } };
  }

  /**
   * The one value a card shows: the effective share ("38%") or the points ("+8 pts", "−10 pts"). A weight above 0
   * whose share rounds to 0 shows "<1%": it still counts, and only a weight the user sets to 0 shows "0%".
   */
  function valueText(weights, adjust, id) {
    var kind = adjust[id];
    var v = Math.max(0, Number(weights[id]) || 0);
    if (kind === "bonus") return "+" + v + " pts";
    if (kind === "penalty") return "\u2212" + v + " pts";
    var share = effectiveShares(weights, adjust)[id];
    return share === 0 && v > 0 ? "<1%" : share + "%";
  }

  /**
   * Every signal's value for the cards: { id: { text, was, changed } }. changed = its weight was moved away from the
   * published weight (the drop-down marks it); was = the published value ("(was 40%)"), only for a changed signal.
   * Another signal's share moves when one weight moves, but it shows no "(was …)": only the card that was set does.
   */
  function cardValues(rules, key, weights) {
    var adjust = adjustmentsOf(rules, key);
    var pub = publishedWeights(rules, key);
    var w = {};
    Object.keys(pub).forEach(function (id) { w[id] = weights && weights[id] !== undefined ? Number(weights[id]) : pub[id]; });
    var out = {};
    Object.keys(pub).forEach(function (id) {
      var text = valueText(w, adjust, id), before = valueText(pub, adjust, id);
      var changed = w[id] !== pub[id];
      out[id] = { text: text, was: changed && text !== before ? before : null, changed: changed };
    });
    return out;
  }

  /**
   * The "More signals" card's signal on opening: the first changed one (custom weights from the iframe URL), so a
   * changed weight is never hidden; otherwise null, and the card waits for a choice ("Choose one to adjust").
   */
  function firstExtra(rules, key, weights) {
    var c = panelCards(rules, key), list = c.extra.weighted.concat(c.extra.adjustments);
    var vals = cardValues(rules, key, weights);
    var changed = list.filter(function (g) { return vals[g.id].changed; })[0];
    return changed ? changed.id : null;
  }

  /** How many signals the "More signals (N)" card offers: every signal not on a fixed card, weighted and event. */
  function moreCount(rules, key) {
    var c = panelCards(rules, key);
    return c.extra.weighted.length + c.extra.adjustments.length;
  }

  /**
   * The line under the score tabs, one per score type (profile). The only place these texts live: a new score type
   * adds its line here (the tests check every default profile has one). A profile without a line shows none.
   */
  var PROFILE_LINES = {
    growth: "Find companies that just raised and are scaling fast.",
    gtm_digital_advertising: "Find companies about to spend on marketing and ads.",
    gtm_cloud_infrastructure: "Find companies building tech that needs cloud and AI capacity.",
    gtm_recruitment: "Find companies hiring the most, right now.",
  };
  function profileLine(key) {
    return Object.prototype.hasOwnProperty.call(PROFILE_LINES, key) ? PROFILE_LINES[key] : "";
  }

  /** The fixed line under the cards, the same on every tab. */
  var CARDS_NOTE = "Every signal counts. Weights always total 100%; event signals add or subtract points.";

  // ---------------------------------------------------------------------------------------------------------
  // Control panel (?view=panel), embedded on the Atlas /signals page

  /** "https://host" of an http(s) URL, or null. The panel posts only to this origin. */
  function originOf(url) {
    var m = /^(https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?)(?:[/?#]|$)/.exec(String(url || ""));
    return m ? m[1].toLowerCase() : null;
  }

  /** Where the Atlas is served: the site address, the bare domain (it redirects to www) and the old Vercel address. */
  var ATLAS_ORIGINS = ["https://www.israelstartupatlas.com", "https://israelstartupatlas.com", "https://israel-startup-atlas.vercel.app"];

  /**
   * The origins the panel may post to: the configured Atlas address first, then the known Atlas addresses. A message
   * reaches only the page whose origin matches (postMessage drops the others), never "*".
   */
  function atlasOrigins(atlasBase) {
    var out = [];
    [originOf(atlasBase)].concat(ATLAS_ORIGINS).forEach(function (o) { if (o && out.indexOf(o) === -1) out.push(o); });
    return out;
  }

  /**
   * The panel's starting state from the iframe URL the Atlas builds (?view=panel&custom=1&rv=v1&score=…&w=id:40,…).
   * Everything is checked against the published rules; anything unexpected falls back to the published weights.
   */
  function panelInit(rules, params) {
    var p = params || {};
    var keys = Object.keys(rules.groups);
    var score = keys.indexOf(String(p.score)) !== -1 ? String(p.score) : keys.indexOf("growth") !== -1 ? "growth" : keys[0];
    var weights = publishedWeights(rules, score);
    var custom = false;
    if (String(p.score) === score && /^[A-Za-z0-9_]{1,40}:\d{1,3}(,[A-Za-z0-9_]{1,40}:\d{1,3}){0,19}$/.test(String(p.w || ""))) {
      var next = {}, ok = true, adjust = adjustmentsOf(rules, score);
      Object.keys(weights).forEach(function (id) { next[id] = weights[id]; });
      String(p.w).split(",").forEach(function (part) {
        var kv = part.split(":"), v = Number(kv[1]);
        if (!Object.prototype.hasOwnProperty.call(weights, kv[0])) ok = false;
        else if (adjust[kv[0]]) next[kv[0]] = Math.min(v, EVENT_MAX_POINTS); // an event above the cap is clamped, not rejected
        else if (v > 100) ok = false;
        else next[kv[0]] = v;
      });
      var total = Object.keys(next).reduce(function (s, k) { return s + next[k]; }, 0);
      if (ok && total > 0) { weights = next; custom = true; }
    }
    return {
      score: score, weights: weights, custom: custom,
      available: String(p.custom) === "1",
      atlasRulesVersion: /^[A-Za-z0-9_.-]{1,40}$/.test(String(p.rv || "")) ? String(p.rv) : null,
    };
  }

  // ---------------------------------------------------------------------------------------------------------
  // Latest weekly report (?view=report), read by the Atlas server

  var DECK_URL = /^https:\/\/docs\.google\.com\/presentation\/d\/[A-Za-z0-9_-]{20,100}\/edit\?usp=sharing$/;

  /**
   * The LATEST_REPORT named range ([["url", …], ["date", …], ["batch_id", …]]) as the public JSON. Only a Google
   * Slides link, a YYYY-MM-DD date and a batch id pass; anything else gives { ok: false } and no link is shown.
   */
  function latestReport(values) {
    var m = {};
    (values || []).forEach(function (r) { if (r && cell(r[0])) m[cell(r[0])] = cell(r[1]).trim(); });
    if (!DECK_URL.test(m.url || "") || !/^\d{4}-\d{2}-\d{2}$/.test(m.date || "") || !/^[A-Za-z0-9_.-]{1,60}$/.test(m.batch_id || "")) {
      return { ok: false };
    }
    return { ok: true, url: m.url, date: m.date, batch_id: m.batch_id };
  }

  return {
    FORMAT_VERSION: FORMAT_VERSION, NO_FUNDING: NO_FUNDING, originOf: originOf, atlasOrigins: atlasOrigins, ATLAS_ORIGINS: ATLAS_ORIGINS, panelInit: panelInit, latestReport: latestReport,
    effectiveShares: effectiveShares, weightText: weightText, adjustmentsOf: adjustmentsOf, weightSections: weightSections, weightedTotal: weightedTotal,
    EVENT_MAX_POINTS: EVENT_MAX_POINTS, isEventGroup: isEventGroup,
    FIXED_CARDS: FIXED_CARDS, topSignals: topSignals, panelCards: panelCards, valueText: valueText, cardValues: cardValues, firstExtra: firstExtra,
    moreCount: moreCount, PROFILE_LINES: PROFILE_LINES, profileLine: profileLine, CARDS_NOTE: CARDS_NOTE,
    parseRelease: parseRelease, buildPayload: buildPayload, jsonForHtml: jsonForHtml, chunk: chunk,
    publishedWeights: publishedWeights, rulesWithWeights: rulesWithWeights, facets: facets, rank: rank, explain: explain,
    stageOf: stageOf, sectorOf: sectorOf,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasExplorer;
