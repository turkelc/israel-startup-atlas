// Growth Signals core: the weekly executive report (report.js).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/core/scoring.js");
const E = require("../src/core/events.js");
const R = require("../src/core/release.js");
const P = require("../src/core/report.js");
const { AS_OF, fixture } = require("./fixture.cjs");

const BASE = "https://atlas.example";

/** The fixture as a published release, optionally with extra source rounds, read back like the Release tab. */
function release(batchId = "B-2", extraRounds = []) {
  const { source, rules } = fixture();
  source.rounds.push(...extraRounds);
  const batch = S.scoreBatch(source, rules, { asOf: AS_OF });
  const rows = R.buildRows(batch, E.buildEvents(source, batch), []);
  const manifest = { batch_id: batchId, rules_version: rules.version, batch_date: batch.batch_date, jobs_as_of: batch.jobs_as_of, rules_json: JSON.stringify(rules) };
  return P.fromRelease(manifest, rows.map((r) => [r[0], r[1], String(r[2]), r[3]]));
}
const dayRound = { id: 99, company_id: 5, round_type: "Series C", category: "Series C", announced_date: "2026-12-17", amount_usd: 6e7,
  source_url: "https://news.example/99", verify_status: "2 sources", verify_sources: ["https://second.example/99"], investors: [{ name: "Fund Z", is_lead: true }] };
const oldDayRound = { ...dayRound, id: 98, announced_date: "2026-12-01", source_url: "https://news.example/98" };

/** Last week's snapshot: the same release with a few differences, as stored in the Report Baseline tab. */
function lastWeek(cur, edit) {
  const snap = JSON.parse(JSON.stringify(P.snapshot(cur, "2026-12-14")));
  snap.batch_id = "B-1";
  edit(snap);
  return P.parseSnapshot(P.snapshotCells(snap, 50)); // through the cells, as the app stores it
}

test("first report: no comparison, rounds of the last 7 days, all open executive roles", () => {
  const cur = release("B-2", [dayRound, oldDayRound]);
  const d = P.weeklyReportData(cur, null, { reportDate: "2026-12-21", atlasBase: BASE });
  assert.equal(d.meta.first_report, true);
  assert.deepEqual(d.observed.new_rounds.map((r) => r.event_id), ["funding:99"], "only the day-dated round within 7 days");
  const r = d.observed.new_rounds[0];
  assert.equal(r.amount_text, "$60M");
  assert.deepEqual(r.sources, ["https://news.example/99", "https://second.example/99"]);
  assert.equal(r.company.url, BASE + "/companies/c5");
  assert.equal(d.observed.exec_roles.length, 3);
  d.observed.exec_roles.forEach((x) => assert.ok(x.sources[0].startsWith("https://jobs.example/"), "every role links to its posting"));
  assert.deepEqual(d.observed.tier_changes, []);
  Object.values(d.observed.movers).forEach((m) => { assert.equal(m.available, false); assert.match(m.reason, /First report/); });
  d.inferred.forEach((g) => assert.deepEqual(g.items, []));
  assert.ok(d.observed.sectors.every((s) => s.prev === null));
  assert.match(P.comparisonLine(d.meta), /^First report: no comparison/);
});

test("weekly comparison: new rounds and roles, tier changes, movers, inferred entries with their facts", () => {
  const cur = release("B-2", [dayRound]);
  const role7 = cur.events.find((e) => e.event_type === "executive_role_open" && e.company_id === 7).event_id;
  const base = lastWeek(cur, (s) => {
    s.events = s.events.filter((id) => id !== "funding:99" && id !== role7);
    s.companies[7][3].gtm_cloud_infrastructure[1] = 3; // Company 7 was Tier 3 for Cloud last week, Tier 2 now
    s.companies[1][3].gtm_recruitment[1] = null; // Company 1 had no Recruitment tier, Tier 3 now
    Object.values(s.companies).forEach((c, i) => { if (c[3].growth && c[3].growth[0] !== null) c[3].growth[0] -= i; });
    delete s.companies[3]; // Company 3 was not in last week's population
  });
  const d = P.weeklyReportData(cur, base, { reportDate: "2026-12-21", atlasBase: BASE });
  assert.equal(d.meta.first_report, false);
  assert.equal(d.meta.same_batch, false);
  assert.deepEqual(d.observed.new_rounds.map((r) => r.event_id), ["funding:99"]);
  assert.deepEqual(d.observed.exec_roles.map((r) => r.event_id), [role7]);

  const tc = d.observed.tier_changes.map((t) => `${t.company.name}|${t.key}|${t.from}|${t.to}`);
  assert.ok(tc.includes("Company 7|gtm_cloud_infrastructure|Tier 3|Tier 2"));
  assert.ok(tc.includes("Company 1|gtm_recruitment|no tier|Tier 3"));
  assert.ok(tc.includes("Company 3|gtm_digital_advertising|not in last report|Tier 3"));

  const g = d.observed.movers.growth;
  assert.equal(g.available, true);
  assert.ok(g.compared >= P.MIN_MOVERS);
  assert.ok(g.up.length > 0 && g.up.every((m) => m.delta > 0));
  assert.ok(g.up.every((m, i) => i === 0 || Math.abs(g.up[i - 1].delta) >= Math.abs(m.delta)), "largest move first");

  const cloud = d.inferred.find((x) => x.key === "gtm_cloud_infrastructure");
  assert.equal(cloud.items.length, 1);
  const it = cloud.items[0];
  assert.equal(it.company.name, "Company 7");
  assert.equal(it.from, "Tier 3");
  assert.ok(it.facts.length > 0, "the facts behind the inference");
  assert.ok(it.facts.some((f) => f.url), "at least one fact links to its source");
  assert.equal(d.inferred.find((x) => x.key === "gtm_recruitment").items.length, 0, "Tier 3 is not an opportunity");

  const cyber = d.observed.sectors.find((s) => s.sector === "Cybersecurity");
  assert.equal(cyber.companies, 3);
  assert.equal(cyber.prev.companies, 3);
  const ecom = d.observed.sectors.find((s) => s.sector === "E-commerce");
  assert.equal(ecom.prev.companies, 0, "a sector absent last week compares with zero");
  assert.ok(d.observed.coverage.every((c) => typeof c.prev === "number"));
});

test("no new release since the last report: nothing new, and the comparison line says so", () => {
  const cur = release("B-2");
  const base = P.parseSnapshot(P.snapshotCells(P.snapshot(cur, "2026-12-14")));
  const d = P.weeklyReportData(cur, base, { reportDate: "2026-12-21", atlasBase: BASE });
  assert.equal(d.meta.same_batch, true);
  assert.deepEqual(d.observed.new_rounds, []);
  assert.deepEqual(d.observed.exec_roles, []);
  assert.deepEqual(d.observed.tier_changes, []);
  d.inferred.forEach((g) => assert.deepEqual(g.items, []));
  assert.match(P.comparisonLine(d.meta), /No new release since then/);
});

test("movers need at least 5 companies scored in both reports; a rule change is stated", () => {
  const cur = release("B-2");
  const base = lastWeek(cur, (s) => {
    s.rules_version = "v0";
    Object.keys(s.companies).slice(3).forEach((id) => delete s.companies[id]);
  });
  const d = P.weeklyReportData(cur, base, { reportDate: "2026-12-21" });
  assert.equal(d.observed.movers.growth.available, false);
  assert.match(d.observed.movers.growth.reason, /Fewer than 5/);
  assert.equal(d.meta.rules_changed, true);
  assert.match(P.comparisonLine(d.meta), /rules changed from v0 to/);
});

test("snapshot cells: round trip; empty or unreadable means first report", () => {
  const cur = release("B-2");
  const snap = P.snapshot(cur, "2026-12-21");
  const cells = P.snapshotCells(snap, 100);
  assert.ok(cells.length > 1 && cells.every((c) => c.length <= 100));
  assert.deepEqual(P.parseSnapshot(cells), JSON.parse(JSON.stringify(snap)));
  assert.equal(P.parseSnapshot([]), null);
  assert.equal(P.parseSnapshot(["{not json"]), null);
  assert.equal(P.parseSnapshot([JSON.stringify({ v: 99, companies: {}, events: [] })]), null);
  assert.ok(!JSON.stringify(snap).includes("@"), "no personal data in the baseline");
});

test("slides: observed and inferred apart, inferred labeled, rounds sourced, long tables capped", () => {
  const many = Array.from({ length: 13 }, (_, i) => ({ ...dayRound, id: 200 + i, company_id: 1 + (i % 7), source_url: "https://news.example/" + (200 + i) }));
  const cur = release("B-2", many);
  const d = P.weeklyReportData(cur, null, { reportDate: "2026-12-21", atlasBase: BASE });
  const slides = P.slidePlan(d);
  assert.deepEqual(slides.map((s) => s.layout), ["title", "kpi", "table", "table", "chart", "chart", "method"],
    "first report: no empty comparison slides (tier changes, movers, possible fit)");
  assert.ok(!slides.some((s) => /Tier changes|Top movers|Possible fit/.test(s.tokens.title)));
  assert.match(slides[0].tokens.comparison, /First report/);

  const later = P.slidePlan(P.weeklyReportData(cur, lastWeek(cur, () => {}), { reportDate: "2026-12-21", atlasBase: BASE }));
  assert.deepEqual(later.map((s) => s.layout), ["title", "kpi", "table", "table", "table", "table", "chart", "chart", "inferred", "inferred", "inferred", "method"]);

  const rounds = slides[2];
  assert.equal(rounds.table.rows.length, P.TABLE_ROWS);
  assert.equal(rounds.table.more, 3);
  rounds.table.rows.forEach((r) => assert.ok(r[5].url && r[5].url.startsWith("https://news.example/"), "every round has its source link"));

  later.filter((s) => s.layout === "inferred").forEach((s) => {
    assert.equal(s.tokens.banner, "Inferred, not purchase intent");
    assert.match(s.tokens.note, /not a sign of purchase intent/);
    assert.match(s.table.empty, /No company entered Tier 1–2/);
  });
  later.filter((s) => s.layout !== "inferred" && s.layout !== "method").forEach((s) => {
    assert.ok(!/inferred/i.test(JSON.stringify(s.tokens)), "observed slides carry no inferred content: " + s.tokens.title);
  });
  assert.match(slides.at(-1).tokens.body, /not purchase intent/);
  assert.match(slides.at(-1).tokens.body, /atlas\.example\/about#growth-signals/);

  assert.deepEqual(P.chartData(d, "sectors")[0], ["Sector", "Companies", "Tier 1–2"]);
  assert.equal(P.chartData(d, "coverage").length, d.observed.coverage.length + 1);
  assert.throws(() => P.chartData(d, "nope"));
});

test("email and formatting: deck link, inferred labeled, nothing estimated", () => {
  const cur = release("B-2", [{ ...dayRound, amount_usd: null }]);
  const d = P.weeklyReportData(cur, null, { reportDate: "2026-12-21" });
  assert.equal(d.observed.new_rounds[0].amount_text, "undisclosed");
  assert.equal(d.kpis.undisclosed_rounds, 1);
  const text = P.emailText(d, "https://docs.google.com/presentation/d/abc/edit");
  assert.match(text, /https:\/\/docs\.google\.com\/presentation\/d\/abc\/edit/);
  assert.match(text, /Inferred \(not purchase intent\)/);
  assert.equal(P.usd(1.25e9), "$1.3B");
  assert.equal(P.usd(4e6), "$4M");
  assert.equal(P.usd(0), "undisclosed");
  assert.equal(P.dateLabel("2026-12-21"), "Dec 21, 2026");
});
