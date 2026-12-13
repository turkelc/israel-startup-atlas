// Growth Signals core: events, briefs (facts + validator) and the release format.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const S = require("../src/core/scoring.js");
const D = require("../src/core/defaults.js");
const E = require("../src/core/events.js");
const B = require("../src/core/briefs.js");
const R = require("../src/core/release.js");

const AS_OF = "2026-12-20T00:00:00.000Z";
let n = 1;
const job = (company_id, title, extra = {}) => ({
  id: n++, company_id, job_key: "id:" + n, external_id: String(n), title, department: null, location: "Tel Aviv, Israel",
  country: "IL", is_israel: true, source: "greenhouse", apply_url: "https://jobs.example/" + n, posted_at: null, first_seen_at: null, ...extra,
});
const company = (id, extra = {}) => ({
  id, slug: "c" + id, name: "Company " + id, sector: "Cybersecurity", tagline: "Security for cloud infrastructure", status: "Active",
  hq_city: "Tel Aviv", total_funding_usd: 0, last_round_type: null, last_round_date: null, stage: "Series B",
  coverage: { state: "covered", source: "greenhouse", last_success_at: AS_OF, last_attempt_at: AS_OF }, ...extra,
});
const round = (id, company_id, extra = {}) => ({
  id, company_id, round_type: "Series B", category: "Series B", announced_date: "2026-10", amount_usd: 40000000,
  source_url: "https://news.example/" + id, verify_status: "2 sources", verify_sources: ["https://second.example/" + id], investors: [{ name: "Fund A", is_lead: true }], ...extra,
});
function fixture() {
  const companies = [company(1), company(2, { coverage: { state: "no_source", source: null, last_success_at: null, last_attempt_at: null } })];
  const rounds = [round(10, 1), round(11, 1, { announced_date: "2024-01", round_type: "Seed", category: "Seed", amount_usd: 5e6 }), round(12, 2)];
  const jobs = [job(1, "Senior Backend Engineer"), job(1, "VP Marketing"), job(1, "Account Executive", { country: "US", is_israel: false, location: "New York" })];
  const source = { schema_version: 1, generated_at: AS_OF, data_as_of: { jobs_synced_at: AS_OF, funding_updated_at: AS_OF }, archive_available: true,
    counts: { companies: 2, rounds: 3, jobs: 3 }, companies, rounds, jobs, hash: "h" };
  return { source, batch: S.scoreBatch(source, D.rules(), { asOf: AS_OF }) };
}

test("events: funding within a year, hiring snapshot only with job data, open exec roles", () => {
  const { source, batch } = fixture();
  const ev = E.buildEvents(source, batch);
  const ids = ev.map((e) => e.event_id);
  assert.ok(ids.includes("funding:10") && ids.includes("funding:12"));
  assert.ok(!ids.includes("funding:11"), "a 2024 round is older than 365 days");
  assert.ok(ids.includes("hiring:1:2026-12-20"));
  assert.ok(!ids.some((i) => i.startsWith("hiring:2:")), "no job source, no hiring snapshot");
  const exec = ev.filter((e) => e.event_type === "executive_role_open");
  assert.equal(exec.length, 1);
  assert.equal(exec[0].facts.label, "Hiring for");
  const f = ev.find((e) => e.event_id === "funding:10");
  assert.deepEqual(f.source_urls, ["https://news.example/10", "https://second.example/10"]);
  assert.equal(f.confidence, "High");
  assert.deepEqual(E.buildEvents(source, batch), ev, "deterministic");
});

function goodBrief(facts) {
  const round = facts.find((f) => f.text.startsWith("Latest funding round"));
  const jobs = facts.find((f) => f.text.startsWith("Open jobs on"));
  return {
    company_id: 1,
    what_it_does: "Builds security for cloud infrastructure.",
    observed_facts: [
      { text: "Raised a $40M Series B in 2026.", fact_ids: [round.id] },
      { text: "Has 3 open jobs.", fact_ids: [jobs.id] },
    ],
    inferred_relevance: [{ category: "Recruitment Solutions", text: "Hiring across functions may create demand for recruiting help.", fact_ids: [jobs.id] }],
    limitations: ["No headcount data."],
  };
}

test("briefs: facts are numbered and the prompt contains only them", () => {
  const { batch } = fixture();
  const c = batch.companies.find((x) => x.company_id === 1);
  const facts = B.buildFacts(c, batch);
  assert.equal(facts[0].id, "F1");
  assert.ok(facts.some((f) => f.text.includes("$40M") && f.url === "https://news.example/10"));
  assert.ok(facts.some((f) => f.text.startsWith("Open executive role (hiring for, not an appointment)")));
  const prompt = B.buildPrompt(c, facts);
  facts.forEach((f) => assert.ok(prompt.includes(f.id + ". " + f.text)));
  assert.notEqual(B.factsKey(facts, "v1"), B.factsKey(facts, "v2"), "a rules change invalidates the cache");
});

test("briefs: validator accepts a grounded brief and rejects each kind of violation", () => {
  const { batch } = fixture();
  const c = batch.companies.find((x) => x.company_id === 1);
  const facts = B.buildFacts(c, batch);
  assert.deepEqual(B.validateBrief(goodBrief(facts), facts, c), { ok: true, errors: [] });

  const bad = (mut, re) => {
    const b = goodBrief(facts); mut(b);
    const r = B.validateBrief(b, facts, c);
    assert.equal(r.ok, false); assert.ok(r.errors.some((e) => re.test(e)), r.errors.join("; "));
  };
  bad((b) => { b.company_id = 2; }, /company_id/);
  bad((b) => { b.observed_facts[0].fact_ids = ["F99"]; }, /unknown fact ids/);
  bad((b) => { b.observed_facts[0].fact_ids = []; }, /cites no fact/);
  bad((b) => { b.observed_facts[0].text = "Raised a $45M Series B."; }, /number 45/);
  bad((b) => { b.inferred_relevance[0].text = "The company will buy a recruiting platform."; }, /banned/);
  bad((b) => { b.inferred_relevance[0].text = "It has a budget for ads."; }, /banned/);
  bad((b) => { b.limitations.push("See https://evil.example/x"); }, /link not in the facts/);
  bad((b) => { b.observed_facts[1].text = "It may have 3 open jobs."; }, /inference wording/);
  bad((b) => { b.what_it_does = "Founded in 1999."; }, /what_it_does: number 1999/);
  bad((b) => { b.observed_facts = Array(7).fill(b.observed_facts[0]); }, /more than 6/);
  assert.equal(B.validateBrief(null, facts, c).ok, false);
});

test("release: rows, text and checksum are deterministic and cover every company", () => {
  const { source, batch } = fixture();
  const ev = E.buildEvents(source, batch);
  const rows = R.buildRows(batch, ev, [{ company_id: 1, brief: { x: 1 } }]);
  assert.equal(rows.filter((r) => r[0] === "company").length, batch.companies.length);
  assert.equal(rows.filter((r) => r[0] === "event").length, ev.length);
  assert.equal(rows.filter((r) => r[0] === "brief").length, 1);
  const sha = (t) => crypto.createHash("sha256").update(t, "utf8").digest("hex");
  const again = R.buildRows(S.scoreBatch(source, D.rules(), { asOf: AS_OF }), E.buildEvents(source, batch), [{ company_id: 1, brief: { x: 1 } }]);
  assert.equal(sha(R.releaseText(rows)), sha(R.releaseText(again)));
  const inputs = JSON.parse(rows.find((r) => r[0] === "company" && r[2] === 1)[3]);
  const recomputed = S.scoreCompany(inputs.inputs, D.rules(), S.batchContext(batch.batch_date, batch.jobs_as_of));
  const stored = JSON.parse(rows.find((r) => r[0] === "score" && r[1] === "growth" && r[2] === 1)[3]);
  assert.equal(recomputed.growth.score, stored.score, "the importer can recompute a score from the stored inputs");
  for (const k of Object.keys(recomputed)) assert.equal(JSON.stringify(recomputed[k].contributions), JSON.stringify(JSON.parse(rows.find((r) => r[0] === "score" && r[1] === k && r[2] === 1)[3]).contributions), k);
  const m = R.manifest({ batch_id: "B1", rules_version: "v1" });
  assert.deepEqual(m.map((x) => x[0]), R.MANIFEST_KEYS);
  assert.equal(m.find((x) => x[0] === "checksum")[1], "");
});
