// Growth Signals scoring explorer (public web app): payload from a published release, client-side re-scoring,
// the "why" panel, and the web app's safety properties.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const E = require("../src/core/events.js");
const R = require("../src/core/release.js");
const X = require("../webapp/lib/explorer.js");
const { build } = require("../webapp/build.cjs");

const sha256 = (s) => crypto.createHash("sha256").update(s, "utf8").digest("hex");
const { AS_OF, fixture } = require("./fixture.cjs");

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

test("control panel: posts only to the Atlas origin, starts from validated URL weights", () => {
  const panel = fs.readFileSync(path.join(__dirname, "../webapp/src/Panel.html"), "utf8");
  const posts = [...panel.matchAll(/postMessage\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(posts, ["message, origin"], "exactly one postMessage, restricted to the Atlas origins");
  assert.match(panel, /CONFIG\.atlasOrigins\.forEach\(function \(origin\) \{ window\.top\.postMessage\(message, origin\); \}\)/);
  assert.ok(!/postMessage\([^)]*["']\*["']/.test(panel), "never targetOrigin *");
  assert.ok(!/addEventListener\(\s*["']message["']/.test(panel), "the panel does not accept messages");

  assert.equal(X.originOf("https://israel-startup-atlas.vercel.app/"), "https://israel-startup-atlas.vercel.app");
  assert.equal(X.originOf("https://Example.com:8443/x?y"), "https://example.com:8443");
  for (const bad of ["javascript:alert(1)", "", null, "//evil.com", "https://"]) assert.equal(X.originOf(bad), null, String(bad));
  assert.deepEqual(X.atlasOrigins("https://www.israelstartupatlas.com/"),
    ["https://www.israelstartupatlas.com", "https://israelstartupatlas.com", "https://israel-startup-atlas.vercel.app"]);
  assert.deepEqual(X.atlasOrigins("https://staging.example/"), ["https://staging.example", ...X.ATLAS_ORIGINS], "a configured address comes first");
  assert.deepEqual(X.atlasOrigins("javascript:alert(1)"), X.ATLAS_ORIGINS, "a bad address adds nothing");
  assert.ok(X.ATLAS_ORIGINS.every((o) => /^https:\/\/[a-z0-9.-]+$/.test(o)), "https origins only, no wildcard");

  const { rules } = fixture();
  const pub = X.publishedWeights(rules, "gtm_recruitment");
  const [first] = Object.keys(pub);
  const ok = X.panelInit(rules, { score: "gtm_recruitment", w: `${first}:5`, custom: "1", rv: rules.version });
  assert.deepEqual(ok, { score: "gtm_recruitment", weights: { ...pub, [first]: 5 }, custom: true, available: true, atlasRulesVersion: rules.version });
  const fallback = (p) => X.panelInit(rules, p);
  assert.deepEqual(fallback({}).weights, X.publishedWeights(rules, "growth"));
  assert.equal(fallback({}).available, false);
  for (const w of [`nope:5`, `${first}:500`, `${first}:5;x`, "<script>", Object.keys(pub).map((k) => `${k}:0`).join(",")]) {
    const r = fallback({ score: "gtm_recruitment", w, custom: "1" });
    assert.deepEqual([r.weights, r.custom], [pub, false], w);
  }
  assert.equal(fallback({ score: "__proto__" }).score, "growth");
  assert.equal(fallback({ rv: "<b>" }).atlasRulesVersion, null);
});

test("slider labels: effective shares sum to 100 and follow the proportions", () => {
  assert.deepEqual(X.effectiveShares({ a: 88, b: 100, c: 50, d: 37 }), { a: 32, b: 36, c: 18, d: 14 });
  assert.deepEqual(X.effectiveShares({ a: 40, b: 35, c: 15, d: 10 }), { a: 40, b: 35, c: 15, d: 10 });
  assert.deepEqual(X.effectiveShares({ a: 1, b: 1, c: 1 }), { a: 34, b: 33, c: 33 });
  assert.deepEqual(X.effectiveShares({ a: 0, b: 0 }), { a: 0, b: 0 });
  assert.deepEqual(X.effectiveShares({ a: 0, b: 7 }), { a: 0, b: 100 });
  assert.equal(X.weightText(88, 32), "88 → 32%");
  for (const w of [{ a: 3, b: 3, c: 3 }, { a: 99, b: 1, c: 1, d: 1 }, { a: 13, b: 29, c: 71 }]) {
    assert.equal(Object.values(X.effectiveShares(w)).reduce((s, v) => s + v, 0), 100);
  }
});

test("sliders in two sections: weighted signals (total 100) and event bonuses & penalties (points, not in the total)", () => {
  const D = require("../src/core/defaults.js");
  const rules = D.rules();
  const sec = X.weightSections(rules, "gtm_digital_advertising");
  assert.deepEqual(sec.weighted.map((g) => g.id), ["marketing_hiring", "consumer", "marketing_exec", "international", "funding"]);
  assert.deepEqual(sec.adjustments.map((g) => g.id), ["ev_marketing_exec", "ev_launch", "ev_ads_partner", "ev_office", "ev_layoff"]);
  for (const key of Object.keys(rules.groups)) {
    const w = X.publishedWeights(rules, key);
    assert.equal(X.weightedTotal(w, X.adjustmentsOf(rules, key)), 100, `${key}: was 133 for digital advertising with the events counted`);
  }
  assert.equal(X.weightedTotal({ a: 30, b: 0, pen: 10 }, { pen: "penalty" }), 30, "a penalty is never added as a positive weight");
  assert.equal(X.weightText(10, "penalty"), "10 → −10 pts");
});

test("panel cards: four fixed cards (top published weights), every other signal in the additional card", () => {
  const D = require("../src/core/defaults.js");
  const rules = D.rules();
  assert.equal(X.FIXED_CARDS, 4);
  assert.deepEqual(X.topSignals(rules, "growth"), ["funding", "hiring", "international", "executive"]);
  assert.deepEqual(X.topSignals(rules, "gtm_digital_advertising"), ["marketing_hiring", "funding", "marketing_exec", "international"], "ties keep rule order");
  const c = X.panelCards(rules, "gtm_digital_advertising");
  assert.deepEqual(c.extra.weighted.map((g) => g.id), ["consumer"]);
  assert.deepEqual(c.extra.adjustments.map((g) => g.id), ["ev_marketing_exec", "ev_launch", "ev_ads_partner", "ev_office", "ev_layoff"]);
  for (const key of Object.keys(rules.groups)) {
    const k = X.panelCards(rules, key);
    const all = k.fixed.concat(k.extra.weighted.map((g) => g.id), k.extra.adjustments.map((g) => g.id));
    assert.equal(all.length, rules.groups[key].length, `${key}: every signal once`);
    assert.equal(new Set(all).size, all.length, `${key}: no signal twice`);
    assert.ok(k.fixed.every((id) => !X.adjustmentsOf(rules, key)[id]), `${key}: fixed cards are weighted signals`);
  }
  const pub = X.publishedWeights(rules, "gtm_digital_advertising");
  assert.equal(X.firstExtra(rules, "gtm_digital_advertising", pub), null, "nothing chosen: the card reads 'Choose one to adjust'");
  assert.equal(X.firstExtra(rules, "gtm_digital_advertising", { ...pub, ev_launch: 9 }), "ev_launch", "a changed signal (URL weights) is shown first");
});

test("panel values: one value (share or points), '(was …)' only on a signal whose weight was moved", () => {
  const D = require("../src/core/defaults.js");
  const rules = D.rules();
  const pub = X.publishedWeights(rules, "gtm_digital_advertising");
  const v = X.cardValues(rules, "gtm_digital_advertising", pub);
  assert.deepEqual([v.funding, v.ev_marketing_exec, v.ev_layoff], [
    { text: "25%", was: null, changed: false }, { text: "+8 pts", was: null, changed: false }, { text: "−10 pts", was: null, changed: false },
  ]);
  assert.ok(Object.values(v).every((x) => !/→/.test(x.text)), "no arrows");
  // Custom weights from the iframe URL.
  const init = X.panelInit(rules, { score: "growth", w: "funding:20,ev_layoff:25", custom: "1" });
  const g = X.cardValues(rules, "growth", init.weights);
  assert.deepEqual(g.funding, { text: "25%", was: "40%", changed: true });
  assert.deepEqual(g.hiring, { text: "44%", was: null, changed: false }, "its share moved, its weight did not: no (was …)");
  assert.deepEqual(X.cardValues(rules, "growth", { ...X.publishedWeights(rules, "growth"), hiring: 35 }).hiring.was, null, "set back to the published weight");
  assert.deepEqual(g.ev_layoff, { text: "−25 pts", was: "−10 pts", changed: true });
});

test("clean panel layout: full-name tabs, five cards in one row (2 x 2 + full width on phones), no summary or total, fixed height", () => {
  const panel = fs.readFileSync(path.join(__dirname, "../webapp/src/Panel.html"), "utf8");
  assert.match(panel, /growth: "Growth", gtm_digital_advertising: "Digital Advertising", gtm_cloud_infrastructure: "Cloud Infrastructure", gtm_recruitment: "Recruitment"/);
  assert.match(panel, /\.tabs button \{[^}]*white-space: nowrap;/);
  assert.ok(!/\.tabs button \{[^}]*text-overflow/.test(panel), "tab names are never cut");
  assert.match(panel, /\.cards \{\s*display: grid; grid-template-columns: repeat\(5, minmax\(0, 1fr\)\);[^}]*grid-template-areas: "line line line line more" "c1 c2 c3 c4 c5";/);
  assert.match(panel, /\.card \{ height: 66px;/, "fixed card height");
  assert.match(panel, /@media \(max-width: 639px\) \{[\s\S]*?\.cards \{ grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\); grid-template-areas: "line line" "c1 c2" "c3 c4" "more more" "c5 c5"; \}/, "phones: 2 x 2, then the label and the fifth card full width");
  assert.match(panel, /<select id="extra" aria-label="More signals \(' \+ n \+ '\)"/);
  assert.match(panel, /<optgroup label="Weighted signals">/);
  assert.match(panel, /<optgroup label="Event bonuses &amp; penalties">/);
  assert.match(panel, /\(vals\[g\.id\]\.changed \? " \(changed\)" : ""\)/);
  assert.match(panel, /'<span class="was">\(was '/);
  assert.match(panel, /<button class="reset-link" id="reset" type="button">Reset<\/button>/);
  for (const gone of [/Weights total/, /class="chips"/, /weightText/, /\.slot\.active|\.card\.active/]) assert.ok(!gone.test(panel), String(gone));
  assert.match(panel, /window\.addEventListener\("resize", reportHeight\)/);
  const app = fs.readFileSync(path.join(__dirname, "../webapp/src/App.html"), "utf8");
  assert.match(app, /X\.weightedTotal\(w, X\.adjustmentsOf\(DATA\.rules, state\.type\)\)/, "the full page is unchanged");
});

test("panel texts: one line per profile from one map, the fixed cards note, More signals (N) computed", () => {
  const D = require("../src/core/defaults.js");
  const rules = D.rules();
  assert.deepEqual(X.PROFILE_LINES, {
    growth: "Find companies that just raised and are scaling fast.",
    gtm_digital_advertising: "Find companies about to spend on marketing and ads.",
    gtm_cloud_infrastructure: "Find companies building tech that needs cloud and AI capacity.",
    gtm_recruitment: "Find companies hiring the most, right now.",
  });
  for (const key of Object.keys(rules.groups)) assert.ok(X.profileLine(key), `${key}: a new profile must add its line to PROFILE_LINES`);
  assert.equal(X.profileLine("gtm_new_profile"), "", "a missing line shows nothing, no error");
  assert.equal(X.profileLine("__proto__"), "");
  assert.equal(X.CARDS_NOTE, "Every signal counts. Weights always total 100%; event signals add or subtract points.");
  // N = every signal not on the four fixed cards, weighted and event.
  assert.deepEqual(Object.keys(rules.groups).map((k) => [k, X.moreCount(rules, k)]), [
    ["growth", 1], ["gtm_digital_advertising", 6], ["gtm_cloud_infrastructure", 5], ["gtm_recruitment", 5],
  ]);
  for (const key of Object.keys(rules.groups)) assert.equal(X.moreCount(rules, key), rules.groups[key].length - X.topSignals(rules, key).length);

  const panel = fs.readFileSync(path.join(__dirname, "../webapp/src/Panel.html"), "utf8");
  assert.match(panel, /var line = X\.profileLine\(state\.type\);/, "the panel reads the line from the map");
  assert.match(panel, /\$\("cards-note"\)\.textContent = DATA\.ok \? X\.CARDS_NOTE : "";/);
  assert.match(panel, /'<div class="more-label">More signals \(' \+ n \+ "\)<\/div>"/, "N is computed");
  assert.match(panel, /<option value="" selected disabled hidden>Choose one to adjust<\/option>/);
  assert.match(panel, /\.card\.extra\.empty \{ border-style: dashed; \}/);
  assert.match(panel, /\(extra \? slider\(extra/, "no slider until a signal is chosen");
  assert.match(panel, /\.profile-line \{[^}]*font-size: 12px;[^}]*color: var\(--muted\);/, "the Atlas subtitle's style (text-xs, slate-500)");
  for (const gone of ["Additional signal", "Find companies"]) assert.ok(!panel.includes(gone), `${gone}: not hard-coded in the panel`);
});

// ---------------------------------------------------------------------------------------------------------
// The panel's scoring rules (Dec 2026): one test per rule.

test("rule 1: with no user changes, the panel's weights score exactly like the published release", () => {
  const { batch, rules } = fixture();
  const S = require("../src/core/scoring.js");
  const ctx = S.batchContext(batch.batch_date, batch.jobs_as_of);
  let n = 0;
  for (const key of Object.keys(rules.groups)) {
    const init = X.panelInit(rules, { score: key, custom: "1" }); // what the panel starts with
    assert.deepEqual(init.weights, X.publishedWeights(rules, key));
    for (const c of batch.companies) {
      const mine = S.scoreCompany(c.inputs, X.rulesWithWeights(rules, key, init.weights), ctx)[key];
      assert.deepEqual([mine.score, mine.tier], [c.scores[key].score, c.scores[key].tier], `${c.slug} ${key}`);
      n++;
    }
  }
  assert.ok(n >= 20);
});

test("rule 2: a signal on no card and not chosen in More signals still counts at its weight", () => {
  const D = require("../src/core/defaults.js");
  const rules = D.rules();
  const key = "gtm_digital_advertising";
  assert.deepEqual(X.panelCards(rules, key).extra.weighted.map((g) => g.id), ["consumer"], "consumer is not on a card");
  // The panel keeps and applies every weight of the score type, shown or not.
  const panel = fs.readFileSync(path.join(__dirname, "../webapp/src/Panel.html"), "utf8");
  assert.match(panel, /Object\.keys\(state\.weights\[state\.type\]\)\.forEach\(function \(id\) \{ w\[id\] = Number\(state\.weights\[state\.type\]\[id\]\); \}\);/);
  const r = X.rulesWithWeights(rules, key, { marketing_hiring: 100 });
  assert.equal(r.groups[key].find((g) => g.id === "consumer").weight, 10, "a weight not sent keeps its published value, never 0");
  // Its share is never 0 when the cards move.
  const w = { ...X.publishedWeights(rules, key), marketing_hiring: 100, funding: 100, marketing_exec: 100, international: 100 };
  const share = (100 * w.consumer) / X.weightedTotal(w, X.adjustmentsOf(rules, key));
  assert.ok(Math.abs(share - 2.439) < 0.001, String(share));
  assert.equal(X.cardValues(rules, key, w).consumer.text, "3%");
  // A company whose tagline matches "consumer" scores differently when consumer is set to 0: it counts.
  const S = require("../src/core/scoring.js");
  const inputs = { has_hiring_data: true, coverage_state: "covered", tagline: "Shopping app for consumers", sector: "Consumer", hiring: { jobs: 4, weighted_jobs: 4, by_function: { "Marketing & Growth": 1 }, countries: [], jobs_without_country: 4 }, exec_roles: [], events: [] };
  const ctx = S.batchContext("2026-12-18", "2026-12-18");
  const pub = S.scoreCompany(inputs, X.rulesWithWeights(rules, key, X.publishedWeights(rules, key)), ctx)[key];
  const zero = S.scoreCompany(inputs, X.rulesWithWeights(rules, key, { consumer: 0 }), ctx)[key];
  assert.ok(pub.contributions.find((g) => g.group === "consumer").points > 0, "consumer adds points at its published weight");
  assert.notEqual(pub.score, zero.score);
});

test("rule 3: weighted signals always total 100%; one change scales every other weighted signal proportionally", () => {
  const D = require("../src/core/defaults.js");
  const rules = D.rules();
  const sharesOf = (key, w) => {
    const adj = X.adjustmentsOf(rules, key), t = X.weightedTotal(w, adj);
    return Object.fromEntries(Object.keys(w).filter((id) => !adj[id]).map((id) => [id, (100 * w[id]) / t]));
  };
  for (const key of Object.keys(rules.groups)) {
    const adj = X.adjustmentsOf(rules, key);
    for (const w of [X.publishedWeights(rules, key), Object.fromEntries(Object.keys(adj).length ? Object.keys(X.publishedWeights(rules, key)).map((id, i) => [id, (i * 37) % 101]) : [])]) {
      if (!X.weightedTotal(w, adj)) continue;
      const shown = X.effectiveShares(w, adj);
      assert.equal(Object.keys(shown).filter((id) => !adj[id]).reduce((s, id) => s + shown[id], 0), 100, `${key}: shown shares total 100`);
    }
  }
  // Cloud Infrastructure, the four fixed cards at max: its four fixed cards are ALL its weighted signals (its five
  // "More signals" are events), so 25% each is right and nothing hidden drops to 0.
  const cloud = X.panelCards(rules, "gtm_cloud_infrastructure");
  assert.deepEqual(cloud.extra.weighted, []);
  const cw = { ...X.publishedWeights(rules, "gtm_cloud_infrastructure") };
  cloud.fixed.forEach((id) => (cw[id] = 100));
  assert.deepEqual(cloud.fixed.map((id) => X.cardValues(rules, "gtm_cloud_infrastructure", cw)[id].text), ["25%", "25%", "25%", "25%"]);
  assert.deepEqual(cloud.extra.adjustments.map((g) => X.cardValues(rules, "gtm_cloud_infrastructure", cw)[g.id].text), ["+8 pts", "+6 pts", "+6 pts", "+5 pts", "−10 pts"], "events keep their points");
  // Recruitment has a hidden weighted signal: it keeps its proportion.
  const rw = { ...X.publishedWeights(rules, "gtm_recruitment") };
  X.panelCards(rules, "gtm_recruitment").fixed.forEach((id) => (rw[id] = 100));
  assert.ok(Math.abs(sharesOf("gtm_recruitment", rw).hr_exec - 2.439) < 0.001);
  // Proportional fill: every other weighted signal, shown or hidden, scales by the same factor.
  const pub = X.publishedWeights(rules, "gtm_digital_advertising");
  const before = sharesOf("gtm_digital_advertising", pub), after = sharesOf("gtm_digital_advertising", { ...pub, marketing_hiring: 70 });
  const ratios = Object.keys(before).filter((id) => id !== "marketing_hiring").map((id) => after[id] / before[id]);
  assert.ok(ratios.every((r) => Math.abs(r - ratios[0]) < 1e-12) && ratios[0] < 1, ratios.join(","));
  assert.ok(Math.abs(Object.values(after).reduce((s, v) => s + v, 0) - 100) < 1e-9);
  // Nothing shows 0% unless the user set it to 0.
  const tiny = { ...pub, marketing_hiring: 100, funding: 100, marketing_exec: 100, international: 100, consumer: 1 };
  assert.equal(X.cardValues(rules, "gtm_digital_advertising", tiny).consumer.text, "<1%");
  assert.equal(X.cardValues(rules, "gtm_digital_advertising", { ...tiny, consumer: 0 }).consumer.text, "0%");
});

test("rule 4: event bonuses and penalties are points on top of the score, outside the 100%", () => {
  const D = require("../src/core/defaults.js");
  const S = require("../src/core/scoring.js");
  const rules = D.rules();
  const key = "growth", w = X.publishedWeights(rules, key), adj = X.adjustmentsOf(rules, key);
  assert.deepEqual(X.effectiveShares({ ...w, ev_layoff: 30 }, adj), { ...X.effectiveShares(w, adj), ev_layoff: "penalty" }, "the penalty moves no share");
  assert.equal(X.weightedTotal({ ...w, ev_layoff: 30 }, adj), 100);
  const { batch } = fixture();
  const ctx = S.batchContext(batch.batch_date, batch.jobs_as_of);
  const layoff = { id: 9, type: "layoff", date: batch.batch_date.slice(0, 10), text: "Layoffs", age_days: 0, verified_by: "atlas" };
  let checked = 0;
  for (const c of batch.companies) {
    const base = S.scoreCompany({ ...c.inputs, events: [] }, X.rulesWithWeights(rules, key, w), ctx)[key].score;
    if (base === null) continue;
    for (const pts of [0, 10, 25]) {
      const r = S.scoreCompany({ ...c.inputs, events: [layoff] }, X.rulesWithWeights(rules, key, { ...w, ev_layoff: pts }), ctx)[key];
      assert.equal(r.score, Math.max(0, Math.round((base - pts) * 10) / 10), `${c.slug} −${pts}`);
      checked++;
    }
  }
  assert.ok(checked >= 6, String(checked));
});

test("rule 5: edits persist when the More signals choice changes (edit A, choose B, A keeps its value)", () => {
  const panel = fs.readFileSync(path.join(__dirname, "../webapp/src/Panel.html"), "utf8");
  // Weights live per score type for the whole session; choosing a signal only changes which one the card shows.
  const onChange = panel.slice(panel.indexOf('$("cards").addEventListener("change"'), panel.indexOf("function status("));
  assert.match(onChange, /state\.extra\[state\.type\] = e\.target\.value;/);
  assert.ok(!/state\.weights/.test(onChange), "choosing a signal never touches a weight");
  assert.match(panel, /types\.forEach\(function \(k\) \{ state\.weights\[k\] = X\.publishedWeights\(rules, k\); \}\);\s*state\.weights\[init\.score\] = init\.weights;/, "weights are set once, on opening");
  const D = require("../src/core/defaults.js");
  const rules = D.rules();
  const w = { ...X.publishedWeights(rules, "gtm_digital_advertising"), ev_launch: 12 };
  assert.deepEqual(X.cardValues(rules, "gtm_digital_advertising", w).ev_launch, { text: "+12 pts", was: "+5 pts", changed: true }, "A is marked (changed) in the list");
});

test("event sliders stop at 30 points, as in the published rules; URL values above 30 are clamped, not rejected", () => {
  const S = require("../src/core/scoring.js");
  const D = require("../src/core/defaults.js");
  const rules = D.rules();
  assert.equal(X.EVENT_MAX_POINTS, 30);
  assert.equal(X.EVENT_MAX_POINTS, S.MAX_EVENT_POINTS, "the panel's cap is the rules' cap");
  // The published rules reject an event above the cap and accept it at the cap.
  const withLayoff = (w) => ({ ...rules, groups: { ...rules.groups, growth: rules.groups.growth.map((g) => (g.id === "ev_layoff" ? { ...g, weight: w } : g)) } });
  assert.ok(S.validateRules(withLayoff(30)).ok, S.validateRules(withLayoff(30)).errors.join("; "));
  assert.ok(S.validateRules(withLayoff(31)).errors.some((e) => /at most 30 points/.test(e)));
  // The panel's iframe URL (a shared link): clamped.
  const init = X.panelInit(rules, { score: "growth", w: "ev_layoff:45,funding:20", custom: "1" });
  assert.deepEqual([init.custom, init.weights.ev_layoff, init.weights.funding], [true, 30, 20]);
  assert.equal(X.panelInit(rules, { score: "growth", w: "ev_layoff:999", custom: "1" }).weights.ev_layoff, 30);
  assert.equal(X.panelInit(rules, { score: "growth", w: "funding:500", custom: "1" }).custom, false, "a weighted signal above 100 still falls back");
  // Scoring with a weight above 30 uses 30.
  assert.equal(X.rulesWithWeights(rules, "growth", { ev_layoff: 80 }).groups.growth.find((g) => g.id === "ev_layoff").weight, 30);
  assert.equal(X.rulesWithWeights(rules, "growth", { funding: 80 }).groups.growth.find((g) => g.id === "funding").weight, 80, "weighted signals are not capped at 30");
  // The slider.
  const panel = fs.readFileSync(path.join(__dirname, "../webapp/src/Panel.html"), "utf8");
  assert.match(panel, /var max = X\.adjustmentsOf\(rules, state\.type\)\[id\] \? X\.EVENT_MAX_POINTS : 100;/);
  assert.match(panel, /'<input type="range" min="0" max="' \+ max \+ '"/);
  assert.ok(!/max="100"/.test(panel), "no slider has a fixed 0-100 range");
});
