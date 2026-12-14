// Growth Signals scoring explorer (public web app): payload from a published release, client-side re-scoring,
// the "why" panel, and the web app's safety properties.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const S = require("../src/core/scoring.js");
const D = require("../src/core/defaults.js");
const E = require("../src/core/events.js");
const R = require("../src/core/release.js");
const X = require("../webapp/lib/explorer.js");
const { build } = require("../webapp/build.cjs");

const sha256 = (s) => crypto.createHash("sha256").update(s, "utf8").digest("hex");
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
  source_url: "https://news.example/" + id, verify_status: "2 sources", verify_sources: [], investors: [{ name: "Fund A", is_lead: true }], ...extra,
});

/** A varied population: full data, funding only, no job source, confirmed zero, public, consumer tagline, no data. */
function fixture() {
  const companies = [
    company(1),
    company(2, { coverage: { state: "no_source", source: null, last_success_at: null, last_attempt_at: null } }),
    company(3, { sector: "E-commerce", tagline: "A marketplace for shoppers and brands" }),
    company(4, { coverage: { state: "confirmed_zero", source: "lever", last_success_at: AS_OF, last_attempt_at: AS_OF } }),
    company(5, { status: "Public", sector: "Fintech" }),
    company(6, { sector: "Other", tagline: "", coverage: { state: "unknown", source: null, last_success_at: null, last_attempt_at: null } }),
    company(7, { sector: "AI & ML", tagline: "GPU cloud for LLM training" }),
  ];
  const rounds = [
    round(10, 1), round(11, 1, { announced_date: "2024-01", round_type: "Seed", category: "Seed", amount_usd: 5e6 }), round(12, 2),
    round(13, 3, { round_type: "Seed", category: "Seed", amount_usd: 8e6, announced_date: "2026-11" }), round(14, 4, { announced_date: "2025-03" }),
    round(15, 5, { round_type: "Growth", category: "Growth", amount_usd: 2e8 }), round(16, 7, { round_type: "Series A", category: "Series A", amount_usd: null }),
  ];
  const jobs = [
    job(1, "Senior Backend Engineer"), job(1, "VP Marketing"), job(1, "Account Executive", { country: "US", is_israel: false, location: "New York" }),
    job(3, "Growth Marketing Manager"), job(3, "Performance Marketing Lead", { country: "GB", is_israel: false }), job(3, "Data Scientist"),
    job(5, "Chief People Officer"), job(5, "Recruiter"), job(5, "Software Engineer"),
    job(7, "ML Engineer"), job(7, "CTO", { source: "web", country: null }), job(7, "DevOps Engineer", { posted_at: "2026-12-15" }),
  ];
  const source = { schema_version: 1, generated_at: AS_OF, data_as_of: { jobs_synced_at: "2026-12-19T06:00:00.000Z", funding_updated_at: AS_OF }, archive_available: true,
    counts: {}, companies, rounds, jobs, hash: "h" };
  const rules = D.rules();
  const batch = S.scoreBatch(source, rules, { asOf: AS_OF });
  return { source, rules, batch };
}

/** The Release tab as the Sheets API returns it (strings), exactly as publishRelease writes it. */
function releaseValues(over = {}) {
  const { source, rules, batch } = fixture();
  const rows = R.buildRows(batch, E.buildEvents(source, batch), []);
  const manifest = R.manifest({
    format_version: R.FORMAT_VERSION, batch_id: "B-1", rules_version: rules.version, prompt_version: "p1", processed_at: AS_OF, batch_date: batch.batch_date,
    jobs_as_of: batch.jobs_as_of, source_data_as_of: AS_OF, source_hash: "h", population_size: batch.population_size, approval_status: "approved",
    approved_at: AS_OF, validation_status: "passed", record_count: rows.length, checksum: sha256(R.releaseText(rows)), rules_json: JSON.stringify(rules), ...over,
  });
  return { batch, manifest: manifest.map(([k, v]) => [k, String(v)]), rows: rows.map((r) => [r[0], r[1], String(r[2]), r[3]]) };
}
const payloadFrom = (v) => X.buildPayload(X.parseRelease(v.manifest, v.rows), R.releaseText, sha256);

test("with the published weights, client-side scores equal the official scores for every company and score type", () => {
  const v = releaseValues();
  const p = payloadFrom(v);
  assert.equal(p.ok, true, p.error);
  assert.equal(p.companies.length, v.batch.companies.length);
  let compared = 0;
  for (const key of Object.keys(p.rules.groups)) {
    const out = X.rank(p, key, X.publishedWeights(p.rules, key), {});
    const byId = new Map(out.ranked.map((r) => [r.company.id, r.result]));
    for (const c of v.batch.companies) {
      const official = c.scores[key];
      const mine = byId.get(c.company_id);
      if (official.score === null) { assert.equal(mine, undefined, `${c.slug} ${key} should be unscored`); continue; }
      assert.equal(mine.score, official.score, `${c.slug} ${key} score`);
      assert.equal(mine.tier, official.tier, `${c.slug} ${key} tier`);
      assert.equal(mine.coverage_label, official.coverage_label, `${c.slug} ${key} coverage label`);
      assert.equal(mine.confidence, official.confidence, `${c.slug} ${key} confidence`);
      assert.deepEqual(mine.contributions.map((g) => g.points), official.contributions.map((g) => g.points));
      assert.equal(p.companies.find((x) => x.id === c.company_id).official[key].score, official.score, "payload keeps the official score");
      compared++;
    }
    assert.equal(out.unscored, v.batch.companies.filter((c) => c.scores[key].score === null).length);
  }
  assert.ok(compared >= 15, `compared ${compared} scores`);
  // The fixture exercises the cases that matter.
  const labels = new Set(v.batch.companies.flatMap((c) => Object.values(c.scores).map((s) => s.coverage_label)));
  assert.ok(labels.has("Funding data only") && labels.has("Full data"), [...labels].join(", "));
  assert.ok(v.batch.companies.some((c) => c.scores.gtm_recruitment.tier_reason === "public"), "a public company gets no tier");
});

test("ranking: best first, weights are relative, zero weights score nothing, a changed weight changes the order", () => {
  const p = payloadFrom(releaseValues());
  const key = "gtm_digital_advertising";
  const base = X.rank(p, key, X.publishedWeights(p.rules, key), {});
  const scores = base.ranked.map((r) => r.result.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  const doubled = Object.fromEntries(Object.entries(X.publishedWeights(p.rules, key)).map(([k, w]) => [k, w * 2]));
  assert.deepEqual(X.rank(p, key, doubled, {}).ranked.map((r) => [r.company.id, r.result.score, r.result.tier]), base.ranked.map((r) => [r.company.id, r.result.score, r.result.tier]));
  const zero = Object.fromEntries(Object.keys(doubled).map((k) => [k, 0]));
  assert.equal(X.rank(p, key, zero, {}).ranked.length, 0);
  const onlyFunding = Object.fromEntries(Object.keys(doubled).map((k) => [k, k === "funding" ? 100 : 0]));
  const f = X.rank(p, key, onlyFunding, {});
  assert.notDeepEqual(f.ranked.map((r) => [r.company.id, r.result.score]), base.ranked.map((r) => [r.company.id, r.result.score]));
  // Weights for unknown groups are ignored; missing groups keep the published weight.
  assert.deepEqual(X.rank(p, key, { nonsense: 50 }, {}).ranked.map((r) => r.result.score), scores);
});

test("filters by sector and funding stage", () => {
  const p = payloadFrom(releaseValues());
  const F = X.facets(p);
  assert.ok(F.sectors.some((s) => s.value === "Cybersecurity" && s.count === 3), JSON.stringify(F.sectors));
  assert.ok(F.stages.some((s) => s.value === "Seed"));
  const out = X.rank(p, "growth", X.publishedWeights(p.rules, "growth"), { sector: "Cybersecurity" });
  assert.ok(out.ranked.length > 0 && out.ranked.every((r) => r.company.inputs.sector === "Cybersecurity"));
  const st = X.rank(p, "growth", X.publishedWeights(p.rules, "growth"), { stage: "Seed" });
  assert.ok(st.ranked.length > 0 && st.ranked.every((r) => X.stageOf(r.company) === "Seed"));
  const noFunding = { ...p, companies: p.companies.map((c) => (c.id === 6 ? { ...c, inputs: { ...c.inputs, last_round: null } } : c)) };
  assert.equal(X.stageOf(noFunding.companies.find((c) => c.id === 6)), X.NO_FUNDING);
});

test("only an approved, complete, untampered release is shown", () => {
  assert.equal(payloadFrom({ manifest: [], rows: [] }).ok, false, "empty Release tab");
  assert.match(payloadFrom(releaseValues({ approval_status: "draft" })).error, /not approved/);
  assert.equal(payloadFrom(releaseValues({ validation_status: "failed" })).ok, false);
  assert.match(payloadFrom(releaseValues({ format_version: 2 })).error, /format/);
  const v = releaseValues();
  assert.match(payloadFrom({ ...v, rows: v.rows.slice(1) }).error, /incomplete/);
  const tampered = v.rows.map((r, i) => (i === 0 ? [r[0], r[1], r[2], r[3].replace("Company 1", "Company X")] : r));
  assert.match(payloadFrom({ ...v, rows: tampered }).error, /checksum/);
  assert.match(payloadFrom(releaseValues({ rules_version: "v9" })).error, /rules/);
});

test("why panel: observed facts with sources, kept apart from inferred groups", () => {
  const p = payloadFrom(releaseValues());
  const key = "gtm_digital_advertising";
  const ranked = X.rank(p, key, X.publishedWeights(p.rules, key), {}).ranked;
  const r = ranked.find((x) => x.company.id === 3);
  const ex = X.explain(r.company, r.result, "https://atlas.example/");
  const funding = ex.observed.find((o) => o.kind === "funding");
  assert.match(funding.text, /Seed, \$8M, 2026-11/);
  assert.equal(funding.url, "https://news.example/13");
  assert.ok(ex.observed.some((o) => o.kind === "hiring" && /Marketing & Growth 2/.test(o.text) && o.url === "https://atlas.example/companies/c3"), JSON.stringify(ex.observed));
  assert.ok(ex.observed.some((o) => o.kind === "countries" && /GB 1/.test(o.text)));
  const consumer = ex.groups.find((g) => g.inferred);
  assert.ok(consumer && /tagline/i.test(consumer.text), "the tagline group is marked inferred");
  assert.ok(ex.observed.every((o) => !/Inferred/.test(o.text)), "no inference among observed facts");
  const total = ex.groups.filter((g) => g.available).reduce((s, g) => s + g.points, 0);
  assert.ok(Math.abs(total - r.result.score) < 0.1, `points add up to the score (${total} vs ${r.result.score})`);
  const c1 = ranked.find((x) => x.company.id === 1);
  const exec = X.explain(c1.company, c1.result, "https://atlas.example");
  assert.ok(exec.observed.some((o) => o.kind === "exec_role" && /VP Marketing/.test(o.text) && /^https:\/\/jobs\.example\//.test(o.url)));
  const none = X.explain(p.companies.find((c) => c.id === 2), null, "https://atlas.example");
  assert.ok(none.observed.some((o) => /No reliable job data \(no source\)/.test(o.text)));
});

test("payload JSON is safe inside an inline script", () => {
  const evil = { ok: true, name: "</script><script>alert(1)</script> & <!-- \u2028" };
  const json = X.jsonForHtml(evil);
  assert.ok(!/[<>&\u2028]/.test(json));
  assert.deepEqual(JSON.parse(json), evil);
  assert.deepEqual(X.chunk("abcdefg", 3), ["abc", "def", "g"]);
});

test("generated web app files are up to date with the shared core", () => {
  for (const [file, content] of Object.entries(build())) {
    assert.equal(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), content, `sheets/${file} is stale: run node sheets/webapp/build.cjs`);
  }
});

test("the browser bundle runs on its own and scores like Node", () => {
  const html = fs.readFileSync(path.join(__dirname, "../webapp/src/ScoringBundle.html"), "utf8");
  const js = html.slice(html.indexOf("<script>") + "<script>".length, html.lastIndexOf("</script>"));
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(js + "\nthis.X = AtlasExplorer;", sandbox); // no require, no module: like a browser
  const p = payloadFrom(releaseValues());
  for (const key of Object.keys(p.rules.groups)) {
    const w = X.publishedWeights(p.rules, key);
    const a = sandbox.X.rank(p, key, w, {}).ranked.map((r) => [r.company.id, r.result.score, r.result.tier]);
    const b = X.rank(p, key, w, {}).ranked.map((r) => [r.company.id, r.result.score, r.result.tier]);
    assert.deepEqual(JSON.parse(JSON.stringify(a)), b, key);
  }
});

test("web app safety: only doGet is callable from the browser, read-only scope, no secrets in the page", () => {
  const dir = path.join(__dirname, "../webapp/src");
  const callable = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    for (const m of fs.readFileSync(path.join(dir, f), "utf8").matchAll(/^function\s+([A-Za-z0-9_$]+)\s*\(/gm)) if (!m[1].endsWith("_")) callable.push(m[1]);
  }
  assert.deepEqual(callable, ["doGet"], "google.script.run can call every top-level function without a trailing _");
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "appsscript.json"), "utf8"));
  assert.deepEqual(manifest.oauthScopes, ["https://www.googleapis.com/auth/spreadsheets.readonly"]);
  assert.deepEqual(manifest.webapp, { executeAs: "USER_DEPLOYING", access: "ANYONE_ANONYMOUS" });
  const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const all = fs.readdirSync(dir).map((f) => stripComments(fs.readFileSync(path.join(dir, f), "utf8"))).join("\n");
  assert.ok(!/google\.script\.run/.test(all), "the page makes no server calls");
  assert.ok(!/GEMINI|generativelanguage|UrlFetchApp|\.setValues?\(|appendRow|\.setProperty\(/.test(all), "no model calls, no writes");
  assert.ok(!/[0-9A-Za-z_-]{40,}/.test(fs.readFileSync(path.join(dir, "Code.js"), "utf8")), "no sheet id or key in the code");
});
