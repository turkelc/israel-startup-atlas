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

/** Last week's snapshot: the same release with a few differences, as stored in the Report Baseline tab. */
function lastWeek(cur, edit) {
  const snap = JSON.parse(JSON.stringify(P.snapshot(cur, "2026-12-14")));
  snap.batch_id = "B-1";
  edit(snap);
  return P.parseSnapshot(P.snapshotCells(snap, 50)); // through the cells, as the app stores it
}

const G = require("../src/core/digest.js");

/** The Atlas week (GET /api/digest/weekly) as the app reads it, through AtlasDigest.parseWeekly. */
function atlasWeek(over = {}) {
  const co = (n, extra = {}) => ({ name: "Company " + n, slug: "c" + n, path: "/companies/c" + n, tagline: "", logo_url: null, ...extra });
  return G.parseWeekly({
    schema_version: 1, window: { from: "2026-12-14T07:00:00.000Z", to: "2026-12-21T07:00:00.000Z" },
    rounds: [
      { company: co(5, { tagline: "Cloud security for banks.", logo_url: "https://c5.example/logo.png" }), round_type: "Series C", amount_usd: 6e7,
        announced_date: "2026-12-17", investors: [{ name: "Fund Z", is_lead: true }, { name: "Fund Y", is_lead: false }], source_url: "https://news.example/99" },
      { company: co(2), round_type: "Seed", amount_usd: null, announced_date: "2026-12-16", investors: [], source_url: "https://news.example/98" },
    ],
    new_companies: [], exits: [], hiring: [],
    new_jobs: [
      { company: co(5), title: "VP Marketing", department: "Marketing", location: "Tel Aviv, Israel", url: "https://jobs.example/vp-1" },
      { company: co(5), title: "VP  Marketing ", department: "Marketing", location: "New York, US", url: "https://jobs.example/vp-2" },
      { company: co(5), title: "Senior Backend Engineer", department: "R&D", location: "Tel Aviv, Israel", url: "https://jobs.example/eng" },
      { company: co(7), title: "Chief of Staff", department: "", location: "Tel Aviv, Israel", url: "https://jobs.example/cos" },
      { company: co(7), title: "CFO", department: "Finance", location: "Tel Aviv, Israel", url: "https://jobs.example/cfo" },
    ],
    new_jobs_available: true,
    ...over,
  });
}

test("first report: the Atlas week's rounds and new executive roles; no comparison", () => {
  const cur = release("B-2");
  const d = P.weeklyReportData(cur, null, { reportDate: "2026-12-21", atlasBase: BASE, weekly: atlasWeek() });
  assert.equal(d.meta.first_report, true);
  assert.equal(d.meta.week_of, "2026-12-21");
  assert.deepEqual(d.observed.new_rounds.map((r) => r.company.name), ["Company 5", "Company 2"], "largest first");
  const r = d.observed.new_rounds[0];
  assert.equal(r.amount_text, "$60M");
  assert.deepEqual(r.sources, ["https://news.example/99"]);
  assert.equal(r.company.url, BASE + "/companies/c5");
  assert.equal(r.company.tagline, "Cloud security for banks.");
  assert.equal(r.company.logo_url, "https://c5.example/logo.png");
  assert.deepEqual(r.investors, ["Fund Z (lead)", "Fund Y"]);
  assert.equal(d.observed.new_rounds[1].company.tagline, "", "no Atlas summary: left empty, never written");
  assert.deepEqual(d.observed.exec_roles.map((x) => [x.company.name, x.title, x.locations.join(" / ")]),
    [["Company 5", "VP Marketing", "Tel Aviv, Israel / New York, US"], ["Company 7", "CFO", "Tel Aviv, Israel"]],
    "classified with the release's rules (Chief of Staff and engineers are not executive roles); one role per title with its places");
  assert.deepEqual(d.observed.tier_changes, []);
  d.inferred.forEach((g) => assert.deepEqual(g.items, []));
  assert.match(P.comparisonLine(d.meta), /^First report: no comparison/);
});

test("new executive roles are left out when the job archive is younger than 8 days", () => {
  const d = P.weeklyReportData(release("B-2"), null, { reportDate: "2026-12-21", atlasBase: BASE, weekly: atlasWeek({ new_jobs_available: false }) });
  assert.equal(d.observed.exec_roles, null);
  assert.equal(d.meta.roles_available, false);
  const slides = P.slidePlan(d);
  assert.ok(!slides.some((s) => /executive roles/i.test(s.tokens.title || "")), "no roles slide");
  assert.deepEqual(slides.find((s) => s.layout === "kpi").kpis.map((k) => k.label), ["Funding rounds", "Disclosed funding"]);
});

test("weekly comparison: tier changes, movers, inferred entries with their facts", () => {
  const cur = release("B-2", [dayRound]);
  const base = lastWeek(cur, (s) => {
    s.companies[7][3].gtm_cloud_infrastructure[1] = 3; // Company 7 was Tier 3 for Cloud last week, Tier 2 now
    s.companies[1][3].gtm_recruitment[1] = null; // Company 1 had no Recruitment tier, Tier 3 now
    Object.values(s.companies).forEach((c, i) => { if (c[3].growth && c[3].growth[0] !== null) c[3].growth[0] -= i; });
    delete s.companies[3]; // Company 3 was not in last week's population
  });
  const d = P.weeklyReportData(cur, base, { reportDate: "2026-12-21", atlasBase: BASE, weekly: atlasWeek() });
  assert.equal(d.meta.first_report, false);
  assert.equal(d.meta.same_batch, false);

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
});

test("no new release since the last report: nothing new, and the comparison line says so", () => {
  const cur = release("B-2");
  const base = P.parseSnapshot(P.snapshotCells(P.snapshot(cur, "2026-12-14")));
  const d = P.weeklyReportData(cur, base, { reportDate: "2026-12-21", atlasBase: BASE, weekly: atlasWeek() });
  assert.equal(d.meta.same_batch, true);
  assert.deepEqual(d.observed.tier_changes, []);
  const slides = P.slidePlan(d);
  assert.ok(!slides.some((s) => /Tier changes|Top movers|Possible fit/.test(s.tokens.title || "")), "nothing changed: those slides are left out");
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

test("slides: outward-facing cover, round cards, no internal notes, empty sections left out", () => {
  const cur = release("B-2");
  const many = atlasWeek({
    rounds: Array.from({ length: 13 }, (_, i) => ({
      company: { name: "Startup " + i, slug: "s" + i, path: "/companies/s" + i, tagline: i % 2 ? "Builds things." : "", logo_url: i % 3 ? null : "https://s.example/" + i + ".png" },
      round_type: "Seed", amount_usd: (i + 1) * 1e6, announced_date: "2026-12-15", investors: [], source_url: "https://news.example/" + (200 + i),
    })),
  });
  const d = P.weeklyReportData(cur, null, { reportDate: "2026-12-23", atlasBase: BASE, weekly: many });
  const slides = P.slidePlan(d);
  assert.deepEqual(slides.map((s) => s.layout), ["title", "kpi", "cards", "cards", "cards", "cards", "table", "chart", "end"],
    "first report: no comparison slides; 13 rounds on 4 card slides; no coverage or method slide");
  assert.deepEqual(slides[0].tokens, { title: "Israel Startup Weekly", subtitle: "Week of 21/12/2026" }, "the Monday of the report's week");
  assert.equal(slides[0].logo, true);
  assert.deepEqual(slides.filter((s) => s.layout === "cards").map((s) => s.cards.length), [4, 4, 4, 1]);
  assert.equal(slides[2].tokens.title, "Funding rounds (1/4)");
  const card = slides[2].cards[0];
  assert.equal(card.name, "Startup 12");
  assert.equal(card.line, "Seed · $13M");
  assert.equal(card.url, BASE + "/companies/s12");
  assert.equal(card.source, "https://news.example/212");
  assert.equal(card.logo_url, "https://s.example/12.png");
  assert.equal(card.initials, "S1");
  slides.filter((s) => s.layout === "cards").forEach((s) => s.cards.forEach((c) => assert.ok(c.source.startsWith("https://news.example/"), "every round has its source")));
  assert.equal(slides.at(-1).tokens.line, "Data and methodology: " + BASE + "/about");
  assert.equal(slides.at(-1).link, BASE + "/about");

  const deck = JSON.stringify(slides);
  assert.ok(!/B-2|Release|release|scoring rules|Companies scored|Observed|coverage|First report|job data as of/i.test(deck), "no internal notes in the deck");

  const later = P.slidePlan(P.weeklyReportData(cur, lastWeek(cur, (s) => { s.companies[7][3].gtm_cloud_infrastructure[1] = 3; }), { reportDate: "2026-12-21", atlasBase: BASE, weekly: atlasWeek() }));
  assert.deepEqual(later.map((s) => s.layout), ["title", "kpi", "cards", "table", "table", "chart", "inferred", "end"],
    "only the possible-fit group with an entry; movers left out (no score moved)");
  later.filter((s) => s.layout === "inferred").forEach((s) => {
    assert.equal(s.tokens.banner, "Inferred, not purchase intent");
    assert.match(s.tokens.note, /not a sign of purchase intent/);
  });
  later.filter((s) => s.layout !== "inferred").forEach((s) => {
    assert.ok(!/inferred/i.test(JSON.stringify(s.tokens)), "other slides carry no inferred content: " + s.tokens.title);
  });

  const none = P.slidePlan(P.weeklyReportData(cur, null, { reportDate: "2026-12-21", atlasBase: BASE, weekly: atlasWeek({ rounds: [] }) }));
  const empty = none.find((s) => s.layout === "cards");
  assert.deepEqual(empty.cards, []);
  assert.equal(empty.empty, "No new funding rounds this week.");

  assert.deepEqual(P.chartData(d, "sectors")[0], ["Sector", "Companies", "Tier 1–2"]);
  assert.throws(() => P.chartData(d, "coverage"));
});

test("email and formatting: deck link, inferred labeled, nothing estimated", () => {
  const d = P.weeklyReportData(release("B-2"), null, { reportDate: "2026-12-21", weekly: atlasWeek() });
  assert.equal(d.observed.new_rounds[1].amount_text, "undisclosed");
  assert.equal(d.kpis.undisclosed_rounds, 1);
  const text = P.emailText(d, "https://docs.google.com/presentation/d/abc/edit");
  assert.match(text, /https:\/\/docs\.google\.com\/presentation\/d\/abc\/edit/);
  assert.match(text, /Inferred \(not purchase intent\)/);
  assert.equal(P.usd(1.25e9), "$1.3B");
  assert.equal(P.usd(4e6), "$4M");
  assert.equal(P.usd(0), "undisclosed");
  assert.equal(P.dateLabel("2026-12-21"), "Dec 21, 2026");
  assert.equal(P.mondayOf("2026-12-27"), "2026-12-21", "a Sunday belongs to the week that started on Monday");
  assert.equal(P.dmy("2026-12-14"), "14/12/2026");
  assert.equal(P.initials("Acme Robotics"), "AR");
  assert.equal(P.initials("Wiz"), "WI");
});

test("company events: one slide grouped by type, sourced; left out when there are none", () => {
  const co = (n) => ({ name: "Company " + n, slug: "c" + n, path: "/companies/c" + n, tagline: "", logo_url: null });
  const weekly = atlasWeek({
    company_events: [
      { company: co(7), event_type: "layoff", event_date: "2026-12-18", text: "Layoffs reported", verified_by: "source", source_url: "https://news.example/l" },
      { company: co(5), event_type: "executive_appointment", event_date: "2026-12-17", text: "Appointed Dana Levi as CMO", verified_by: "review", source_url: "https://news.example/a" },
      { company: co(2), event_type: "partnership", event_date: "2026-12-16", text: "Partnership with AWS", verified_by: "search", source_url: "https://news.example/p" },
      { company: co(3), event_type: "office_opening", event_date: "2026-12-16", text: "Opening an office", verified_by: "source", source_url: "javascript:alert(1)" },
      { company: co(4), event_type: "rumour", event_date: "2026-12-16", text: "x", verified_by: "source", source_url: "https://news.example/r" },
    ],
  });
  assert.equal(weekly.company_events.length, 3, "no source or an unknown type: dropped");
  const d = P.weeklyReportData(release("B-2"), null, { reportDate: "2026-12-21", atlasBase: BASE, weekly });
  assert.deepEqual(d.observed.company_events.map((e) => e.type), ["executive_appointment", "partnership", "layoff"], "grouped in type order");
  const slide = P.slidePlan(d).find((s) => s.tokens && s.tokens.title === "This week's company events");
  assert.ok(slide, "the events slide");
  assert.deepEqual(slide.table.header, ["Type", "Company", "Event", "Link"]);
  assert.match(JSON.stringify(slide.table.rows[0]), /Executive appointments.*Appointed Dana Levi as CMO \(approved in review\).*news\.example\/a/);
  const none = P.slidePlan(P.weeklyReportData(release("B-2"), null, { reportDate: "2026-12-21", atlasBase: BASE, weekly: atlasWeek() }));
  assert.ok(!none.some((s) => s.tokens && s.tokens.title === "This week's company events"), "no events: no slide");
});
