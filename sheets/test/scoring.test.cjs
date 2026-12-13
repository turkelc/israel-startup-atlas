// Growth Signals core: scoring (the same file Apps Script and the importer run).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/core/scoring.js");
const D = require("../src/core/defaults.js");

const AS_OF = "2026-12-20T00:00:00.000Z";
let nextJob = 1;
const job = (company_id, title, extra = {}) => ({
  id: nextJob++, company_id, job_key: "id:" + nextJob, external_id: String(nextJob), title, department: null,
  location: "Tel Aviv, Israel", country: "IL", is_israel: true, source: "greenhouse", apply_url: "https://jobs/" + nextJob,
  posted_at: null, first_seen_at: null, ...extra,
});
const company = (id, extra = {}) => ({
  id, slug: "c" + id, name: "Company " + id, sector: "Cybersecurity", tagline: "Security for cloud infrastructure", status: "Active",
  hq_city: "Tel Aviv", total_funding_usd: 0, last_round_type: null, last_round_date: null, stage: "No funding data",
  coverage: { state: "covered", source: "greenhouse", last_success_at: AS_OF, last_attempt_at: AS_OF }, ...extra,
});
const roundOf = (id, company_id, extra = {}) => ({
  id, company_id, round_type: "Series B", category: "Series B", announced_date: "2026-10", amount_usd: 40000000,
  source_url: "https://news/" + id, verify_status: "2 sources", verify_sources: [], investors: [], ...extra,
});
const source = (companies, rounds, jobs) => ({
  schema_version: 1, generated_at: AS_OF, data_as_of: { jobs_synced_at: AS_OF, funding_updated_at: AS_OF }, archive_available: true,
  counts: { companies: companies.length, rounds: rounds.length, jobs: jobs.length }, companies, rounds, jobs, hash: "h",
});
const byId = (batch, id) => batch.companies.find((c) => c.company_id === id);

test("log scaling with fixed bounds", () => {
  assert.equal(S.logNorm(1e6, 1e6, 3e8), 0);
  assert.equal(S.logNorm(3e8, 1e6, 3e8), 1);
  assert.equal(S.logNorm(5e9, 1e6, 3e8), 1, "capped at hi");
  assert.equal(S.logNorm(0, 0, 200), 0);
  const mid = S.logNorm(20, 0, 200);
  assert.ok(mid > 0.5 && mid < 0.6, "log scale: 20 of 200 jobs is already above half");
  assert.equal(S.logNorm(null, 0, 1), null);
});

test("recency halves every half-life; month dates count from mid-month", () => {
  assert.equal(S.recency(6, 6), 0.5);
  assert.equal(S.recency(0, 6), 1);
  const asOf = Date.parse("2026-10-15T00:00:00Z");
  assert.equal(S.monthsBetween("2026-10", asOf), 0);
});

test("scores are absolute: a company's score does not depend on the other companies in the batch", () => {
  const rules = D.rules();
  const a = company(1);
  const jobsA = [job(1, "Backend Engineer"), job(1, "Account Executive")];
  const alone = S.scoreBatch(source([a], [roundOf(10, 1)], jobsA), rules);
  const big = company(2);
  const jobsB = Array.from({ length: 150 }, () => job(2, "Software Engineer"));
  const withOther = S.scoreBatch(source([a, big], [roundOf(10, 1), roundOf(11, 2, { amount_usd: 900000000, category: "Series D+" })], [...jobsA, ...jobsB]), rules);
  for (const key of Object.keys(rules.groups)) assert.equal(byId(alone, 1).scores[key].score, byId(withOther, 1).scores[key].score, key);
  assert.notEqual(byId(withOther, 1).scores.growth.display_percentile, byId(alone, 1).scores.growth.display_percentile, "only the display percentile changes");
});

test("confirmed zero gives hiring activity 0; missing coverage is unavailable, not zero", () => {
  const rules = D.rules();
  const zero = company(1, { coverage: { state: "confirmed_zero", source: "lever", last_success_at: AS_OF, last_attempt_at: AS_OF } });
  const failed = company(2, { coverage: { state: "failed", source: "lever", last_success_at: null, last_attempt_at: AS_OF } });
  const b = S.scoreBatch(source([zero, failed], [roundOf(10, 1), roundOf(11, 2)], []), rules);
  const hz = byId(b, 1).scores.growth.contributions.find((c) => c.group === "hiring");
  assert.equal(hz.value, 0);
  assert.equal(byId(b, 1).scores.growth.coverage, 1, "confirmed zero is data: full coverage");
  const hf = byId(b, 2).scores.growth.contributions.find((c) => c.group === "hiring");
  assert.equal(hf.value, null);
  assert.equal(byId(b, 2).scores.growth.coverage, 0.4, "only funding (40) is available");
  assert.equal(byId(b, 1).scores.growth.coverage_label, "Full data");
  assert.notEqual(byId(b, 2).scores.growth.score, null, "funding alone is enough for a Growth score (min_coverage_growth 0.4)");
  assert.equal(byId(b, 2).scores.growth.coverage_label, "Funding data only");
  for (const k of ["gtm_digital_advertising", "gtm_cloud_infrastructure", "gtm_recruitment"]) {
    const s = byId(b, 2).scores[k];
    assert.ok(s.score === null || s.coverage >= 0.6, k + ": GTM scores keep the 60% minimum");
    assert.equal(s.tier, null, k + ": no tier on funding data only");
  }
  const none = S.scoreBatch(source([company(3, { coverage: { state: "failed", source: "lever", last_success_at: null, last_attempt_at: AS_OF } })], [], []), rules);
  assert.equal(byId(none, 3).scores.growth.score, null, "no funding and no hiring data: no score");
  assert.equal(byId(none, 3).scores.growth.coverage_label, "No data");
});

test("missing groups are excluded and the remaining weights renormalized", () => {
  const rules = D.rules();
  rules.params.min_coverage_score = 0.3;
  const c = company(1, { coverage: { state: "no_source", source: null, last_success_at: null, last_attempt_at: AS_OF } });
  const b = S.scoreBatch(source([c], [roundOf(10, 1, { announced_date: "2026-12-15" })], []), rules);
  const g = byId(b, 1).scores.growth;
  const funding = g.contributions.find((x) => x.group === "funding");
  assert.equal(g.score, Math.round(funding.value * 1000) / 10, "score = funding value on a 0-100 scale");
  assert.equal(funding.points, g.score);
});

test("web-scraped jobs count half and are left out of countries", () => {
  const rules = D.rules();
  const c = company(1);
  const jobs = [
    job(1, "Backend Engineer"), job(1, "Frontend Engineer", { source: "web", country: "US", location: "New York, NY" }),
  ];
  const inp = byId(S.scoreBatch(source([c], [], jobs), rules), 1).inputs;
  assert.equal(inp.hiring.weighted_jobs, 1.5);
  assert.deepEqual(inp.hiring.countries, [{ country: "IL", jobs: 1 }]);
  assert.equal(inp.hiring.jobs_without_country, 1);
});

test("international hiring needs at least 5 jobs with a country", () => {
  const rules = D.rules();
  const few = [job(1, "Engineer", { country: "US" }), job(1, "Engineer", { country: "GB" })];
  const many = ["US", "GB", "DE", "IL", "IL"].map((cc) => job(2, "Engineer", { country: cc }));
  const b = S.scoreBatch(source([company(1), company(2)], [], [...few, ...many]), rules);
  const intl = (id) => byId(b, id).scores.growth.contributions.find((x) => x.group === "international").value;
  assert.equal(intl(1), null);
  assert.equal(intl(2), Math.round(S.logNorm(3, 0, 5) * 10000) / 10000);
});

test("open executive roles are 'hiring for' evidence, never appointments", () => {
  const rules = D.rules();
  const b = S.scoreBatch(source([company(1)], [], [job(1, "VP Marketing"), job(1, "Chief of Staff")]), rules);
  const c = byId(b, 1);
  assert.deepEqual(c.inputs.exec_roles.map((r) => [r.title, r.level, r.area]), [["VP Marketing", "VP", "Marketing & Growth"]]);
  const ev = c.scores.gtm_digital_advertising.contributions.find((x) => x.group === "marketing_exec").evidence;
  assert.ok(ev.every((e) => e.type === "exec_role_open" && /^Hiring for: /.test(e.text)));
  assert.ok(!JSON.stringify(c).includes("appoint"), "no appointment wording anywhere");
});

test("tiers: thresholds, the Tier 1 evidence rule, and no tier for acquired or public companies", () => {
  const rules = D.rules();
  rules.params.tier1_min = 10; rules.params.tier2_min = 5; rules.params.tier3_min = 1;
  const jobs = Array.from({ length: 40 }, () => job(1, "Software Engineer"));
  const fresh = S.scoreBatch(source([company(1)], [roundOf(10, 1, { announced_date: "2026-12-01" })], jobs), rules);
  assert.equal(byId(fresh, 1).scores.gtm_cloud_infrastructure.tier, 1);

  const pub = company(2, { status: "Public" });
  const p = S.scoreBatch(source([pub], [roundOf(11, 2)], jobs.map((j) => ({ ...j, company_id: 2 }))), rules);
  assert.equal(byId(p, 2).scores.gtm_cloud_infrastructure.tier, null);
  assert.equal(byId(p, 2).scores.gtm_cloud_infrastructure.tier_reason, "public");
  assert.notEqual(byId(p, 2).scores.growth.score, null, "public companies keep their Growth score");

  // One positive group only → capped at Tier 2.
  const r2 = D.rules();
  r2.params.tier1_min = 1; r2.params.tier2_min = 0.5; r2.params.tier3_min = 0.1; r2.params.min_coverage_tier = 0;
  const one = S.scoreBatch(source([company(3, { sector: "Other", tagline: "" })], [roundOf(12, 3, { announced_date: "2026-12-01" })], []), r2);
  assert.equal(byId(one, 3).scores.gtm_cloud_infrastructure.tier, 2);
  assert.match(byId(one, 3).scores.gtm_cloud_infrastructure.tier_reason, /tier 1 needs 2 signal groups/);
});

test("deterministic: the same source and rules give identical output", () => {
  const rules = D.rules();
  const src = source([company(1), company(2, { sector: "Other" })], [roundOf(10, 1), roundOf(11, 2, { amount_usd: null })], [job(1, "VP Sales"), job(2, "Engineer")]);
  assert.deepEqual(S.scoreBatch(src, rules), S.scoreBatch(src, rules));
  const b = S.scoreBatch(src, rules);
  assert.equal(b.rules_version, "v1");
  assert.equal(b.population_size, 2);
  assert.equal(b.batch_date, AS_OF);
});

test("tagline signals are marked as inferred; 'OR' takes the best available part", () => {
  const rules = D.rules();
  const b = S.scoreBatch(source([company(1, { sector: "FinTech", tagline: "Kubernetes cost observability" })], [], [job(1, "Engineer")]), rules);
  const infra = byId(b, 1).scores.gtm_cloud_infrastructure.contributions.find((x) => x.group === "infra_model");
  assert.equal(infra.value, 1);
  assert.equal(infra.inferred, true);
});

test("rule validation rejects rule cells that Sheets turned into a formula or an error", () => {
  const r = D.rules();
  r.classification[0].pattern = "#ERROR!";
  r.groups.growth[0].signal = "#NAME?";
  const v = S.validateRules(r);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => /classification X1: pattern cell holds a formula or an error/.test(e)), v.errors.join("; "));
  assert.ok(v.errors.some((e) => /growth\/funding: signal cell holds/.test(e)), v.errors.join("; "));
  assert.equal(S.validateRules(D.rules()).ok, true);
});

test("rule validation rejects bad weights, bounds, thresholds and unknown names", () => {
  assert.deepEqual(S.validateRules(D.rules()), { ok: true, errors: [] });
  const r = D.rules();
  r.groups.growth[0].weight = 50;
  r.params.jobs_hi = 0;
  r.params.tier2_min = 80;
  r.groups.gtm_recruitment[0].signal = "hiring:Astronauts";
  r.groups.gtm_cloud_infrastructure[0].signal = "magic";
  r.classification.push({ id: "BAD", priority: 1, type: "function", target: "Nope", pattern: "x" });
  const v = S.validateRules(r);
  assert.equal(v.ok, false);
  const text = v.errors.join("\n");
  for (const want of [/growth: weights add up to 110/, /jobs_lo \/ jobs_hi/, /tier thresholds/, /unknown function 'Astronauts'/, /unknown signal 'magic'/, /classification BAD: unknown function/]) {
    assert.match(text, want);
  }
});

test("simulator: draft vs active lists tier changes and never alters the active result", () => {
  const active = D.rules();
  active.params.tier1_min = 40; active.params.tier2_min = 20; active.params.tier3_min = 5;
  const draft = JSON.parse(JSON.stringify(active));
  draft.version = "v2-draft";
  draft.params.tier1_min = 95; draft.params.tier2_min = 90; draft.params.tier3_min = 85;
  const src = source([company(1)], [roundOf(10, 1, { announced_date: "2026-12-01" })], Array.from({ length: 30 }, () => job(1, "Software Engineer")));
  const a = S.scoreBatch(src, active);
  const before = JSON.stringify(a);
  const cmp = S.compareBatches(a, S.scoreBatch(src, draft));
  assert.equal(JSON.stringify(a), before, "active result untouched");
  assert.ok(cmp.tier_changes.some((r) => r.score_type === "gtm_cloud_infrastructure" && r.active_tier !== null && r.draft_tier === null));
  assert.ok(cmp.rows.every((r) => r.delta === null || r.delta === 0), "thresholds change tiers, not scores");
});
