/**
 * Growth Signals core: evidence-based account briefs. Plain JavaScript (Apps Script and Node).
 *
 * Gemini only sees a numbered list of facts we already hold (no web search). It must return structured JSON in
 * which every observed fact and every inferred relevance cites fact ids. validateBrief() then checks the output
 * deterministically; any failure sends the brief to the Review Queue and it is never published.
 */
var AtlasBriefs = (function () {
  var PROMPT_VERSION = "p1";
  var BANNED = [
    /\bwill (buy|purchase)\b/i, /\bplans? to (buy|purchase|invest in)\b/i, /\bintends? to\b/i, /\bbudget(s|ed)?\b/i,
    /\blooking for a (vendor|supplier|provider)\b/i, /\bis (actively )?(buying|shopping)\b/i, /\bpurchas(e|ing) intent\b/i,
    /\bwill need\b/i, /\bguarantee/i, /\bcertainly\b/i, /\bdefinitely\b/i,
  ];
  var LIMITS = { what_it_does: 300, item: 280, items: 6 };

  function money(n) {
    if (n === null || n === undefined) return "undisclosed amount";
    return n >= 1e9 ? "$" + Math.round(n / 1e8) / 10 + "B" : "$" + Math.round(n / 1e6) + "M";
  }

  /** The numbered facts for one company of a batch. Each fact: { id, text, url? }. */
  function buildFacts(company, batch, labels) {
    var inp = company.inputs, h = inp.hiring, facts = [];
    function add(text, url) { facts.push({ id: "F" + (facts.length + 1), text: text, url: url || null }); }
    add("Company: " + company.name + " (Atlas id " + company.company_id + ")");
    if (inp.tagline) add("Tagline on its own website: " + inp.tagline);
    if (inp.sector && inp.sector !== "Other") add("Sector: " + inp.sector);
    add("Status: " + inp.status);
    if (inp.last_round) {
      var lr = inp.last_round;
      add("Latest funding round: " + lr.type + ", " + money(lr.amount_usd) + ", announced " + lr.date +
        (lr.investors && lr.investors.length ? ", investors: " + lr.investors.map(function (i) { return i.name + (i.is_lead ? " (lead)" : ""); }).join(", ") : ""), lr.source_url);
    } else add("No funding round on record in the Atlas");
    if (inp.has_hiring_data) {
      add("Open jobs on " + String(batch.batch_date).slice(0, 10) + ": " + h.jobs + (h.web_jobs ? " (" + h.web_jobs + " read from a career page)" : ""));
      var fns = Object.keys(h.by_function).filter(function (k) { return h.by_function[k] > 0; });
      if (fns.length) add("Open jobs by function: " + fns.map(function (k) { return k + " " + h.by_function[k]; }).join(", "));
      if (h.countries.length) add("Countries with open jobs: " + h.countries.map(function (c) { return c.country + " " + c.jobs; }).join(", "));
      inp.exec_roles.forEach(function (r) { add("Open executive role (hiring for, not an appointment): " + r.title, r.url); });
    } else add("No reliable job data (" + inp.coverage_state + ")");
    Object.keys(company.scores).forEach(function (k) {
      var s = company.scores[k];
      if (s.score === null) return;
      add((labels && labels[k] ? labels[k] : k) + " score " + s.score + " of 100" + (s.tier ? ", Tier " + s.tier : "") + " (rules " + batch.rules_version + ")");
    });
    return facts;
  }

  /** Canonical text whose hash decides whether a cached brief is still valid. */
  function factsKey(facts, rulesVersion) {
    return PROMPT_VERSION + "|" + rulesVersion + "|" + JSON.stringify(facts);
  }

  var RESPONSE_SCHEMA = {
    type: "OBJECT",
    properties: {
      company_id: { type: "INTEGER" },
      what_it_does: { type: "STRING" },
      observed_facts: { type: "ARRAY", items: { type: "OBJECT", properties: { text: { type: "STRING" }, fact_ids: { type: "ARRAY", items: { type: "STRING" } } }, required: ["text", "fact_ids"] } },
      inferred_relevance: { type: "ARRAY", items: { type: "OBJECT", properties: { category: { type: "STRING", enum: ["Digital Advertising", "Cloud Infrastructure", "Recruitment Solutions"] }, text: { type: "STRING" }, fact_ids: { type: "ARRAY", items: { type: "STRING" } } }, required: ["category", "text", "fact_ids"] } },
      limitations: { type: "ARRAY", items: { type: "STRING" } },
    },
    required: ["company_id", "what_it_does", "observed_facts", "inferred_relevance", "limitations"],
  };

  function buildPrompt(company, facts) {
    return [
      "You write a short, factual account brief about an Israeli startup for sales, BD, recruiting and investment analysts.",
      "Use ONLY the numbered facts below. Do not add any other knowledge, numbers, names, dates or links.",
      "observed_facts: restate facts plainly; every item cites the fact ids it uses.",
      "inferred_relevance: why the company MAY be relevant for Digital Advertising, Cloud Infrastructure or Recruitment Solutions,",
      "worded as a possibility (\"may\", \"could\"), never as intent, plans, budgets or demand. Every item cites fact ids. Leave out categories without support.",
      "what_it_does: one sentence from the tagline and sector facts only.",
      "limitations: what the data does not show (for example missing job data, single-source funding, no headcount).",
      "Return company_id " + company.company_id + ". Keep each item under 240 characters.",
      "",
      "FACTS:",
      facts.map(function (f) { return f.id + ". " + f.text; }).join("\n"),
    ].join("\n");
  }

  function numbersIn(text) {
    var out = [];
    String(text).replace(/\d[\d,]*(?:\.\d+)?/g, function (m) { out.push(m.replace(/,/g, "")); return m; });
    return out;
  }

  /** Deterministic checks. Returns { ok, errors }. */
  function validateBrief(brief, facts, company) {
    var errors = [];
    if (!brief || typeof brief !== "object") return { ok: false, errors: ["not a JSON object"] };
    var byId = {};
    facts.forEach(function (f) { byId[f.id] = f; });
    var factUrls = facts.map(function (f) { return f.url; }).filter(Boolean);
    if (brief.company_id !== company.company_id) errors.push("company_id " + brief.company_id + " does not match " + company.company_id);
    if (!brief.what_it_does || String(brief.what_it_does).length > LIMITS.what_it_does) errors.push("what_it_does missing or too long");

    function checkItems(list, field) {
      if (!Array.isArray(list)) { errors.push(field + " is not a list"); return; }
      if (list.length > LIMITS.items) errors.push(field + ": more than " + LIMITS.items + " items");
      list.forEach(function (it, i) {
        var where = field + "[" + i + "]";
        if (!it || !it.text) { errors.push(where + ": empty"); return; }
        if (String(it.text).length > LIMITS.item) errors.push(where + ": too long");
        if (!Array.isArray(it.fact_ids) || !it.fact_ids.length) { errors.push(where + ": cites no fact"); return; }
        var unknown = it.fact_ids.filter(function (id) { return !byId[id]; });
        if (unknown.length) errors.push(where + ": unknown fact ids " + unknown.join(", "));
        var allowed = {};
        it.fact_ids.forEach(function (id) { if (byId[id]) numbersIn(byId[id].text).forEach(function (n) { allowed[n] = true; }); });
        numbersIn(it.text).forEach(function (n) { if (!allowed[n]) errors.push(where + ": number " + n + " is not in the cited facts"); });
      });
    }
    checkItems(brief.observed_facts, "observed_facts");
    checkItems(brief.inferred_relevance, "inferred_relevance");
    numbersIn(brief.what_it_does || "").forEach(function (n) {
      var inAny = facts.some(function (f) { return numbersIn(f.text).indexOf(n) !== -1; });
      if (!inAny) errors.push("what_it_does: number " + n + " is not in the facts");
    });

    var all = JSON.stringify(brief);
    BANNED.forEach(function (re) { if (re.test(all)) errors.push("banned wording: " + re.source); });
    (all.match(/https?:\/\/[^\s"\\]+/g) || []).forEach(function (u) { if (factUrls.indexOf(u) === -1) errors.push("link not in the facts: " + u); });
    (brief.observed_facts || []).forEach(function (it, i) {
      if (/\b(may|might|could|likely|possibly)\b/i.test(it.text || "")) errors.push("observed_facts[" + i + "]: inference wording in a fact field");
    });
    if (!Array.isArray(brief.limitations)) errors.push("limitations is not a list");
    return { ok: errors.length === 0, errors: errors };
  }

  return { PROMPT_VERSION: PROMPT_VERSION, RESPONSE_SCHEMA: RESPONSE_SCHEMA, buildFacts: buildFacts, factsKey: factsKey, buildPrompt: buildPrompt, validateBrief: validateBrief, numbersIn: numbersIn };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasBriefs;
