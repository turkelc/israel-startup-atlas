// Duplicates: release QA suspects (dedupe.js) and executive roles grouped by title (scoring.js, events.js, report.js).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const D = require("../src/core/dedupe.js");
const S = require("../src/core/scoring.js");
const E = require("../src/core/events.js");
const R = require("../src/core/release.js");
const P = require("../src/core/report.js");
const { AS_OF, fixture } = require("./fixture.cjs");

const round = (id, company_id, round_type, announced_date, amount_usd) => ({ id, company_id, round_type, announced_date, amount_usd, source_url: "https://news.example/" + id });

test("rounds: Apptor's Seed beside its Pre-Seed + Seed is a suspect; Sett's Seed and Series A are not", () => {
  const s = D.roundSuspects([
    round(453, 1, "Pre-Seed + Seed", "2026-12-08", 7e6), round(470, 1, "Seed", "2026-12-08", 5.5e6),
    round(567, 2, "Seed", "2025-05", 12e6), round(568, 2, "Series A", "2025-05", 15e6),
    round(600, 3, "Seed", "2026-12-01", 5e6), round(601, 3, "Seed", "2026-12-10", 7e6),
    round(700, 4, "Series B", "2026-10-01", 40e6), round(701, 4, "Series B", "2026-12-01", 40e6),
  ]);
  assert.deepEqual(s.map((x) => x.item_id), ["duplicate_round:453-470", "duplicate_round:600-601"]);
  assert.match(s[0].reason, /part of the other's combined round, 0 day/);
  assert.equal(D.daysApart("2026-12", "2026-12-31"), 0);
});

test("jobs: only a career-page posting listed twice with one apply link is a suspect; ATS openings with one title and place are separate", () => {
  const job = (id, company_id, title, location, source, apply_url) => ({ id, company_id, title, location, source, apply_url });
  const s = D.jobSuspects([
    // Two web postings with one title and place but their own links: two openings, not flagged
    job(1, 10, "Optical Engineer", "Unspecified", "web", "https://co.example/jobs/1"),
    job(2, 10, "OPTICAL ENGINEER ", "Unspecified", "web", "https://co.example/jobs/2"),
    // ATS: the same title and place twice (two openings), even with one link: not flagged
    job(3, 11, "Business Analyst", "Tel Aviv-Yafo, il", "smartrecruiters", "https://jobs.example/3"),
    job(4, 11, "Business Analyst", "Tel Aviv-Yafo, il", "smartrecruiters", "https://jobs.example/4"),
    job(5, 12, "VP Marketing", "Tel Aviv, Israel", "comeet", "https://ex.example/03.472"),
    job(6, 12, "VP Marketing", "New York, US", "comeet", "https://ex.example/24.473"),
    job(7, 13, "Engineer", "Haifa", "greenhouse", "https://b.example/7?utm=x"),
    job(8, 13, "engineer", "Haifa", "greenhouse", "https://b.example/7/"),
    job(9, 14, "Senior Backend Engineer", "Israel: Jerusalem", "comeet", "https://fullpath.example/97.069/senior-backend-engineer/all/"),
    job(10, 14, "Senior Backend Engineer", "Israel: Tel Aviv", "comeet", "https://fullpath.example/97.069/senior-backend-engineer/all/"),
    job(11, 15, "Aerodynamics Engineer", "Ramat Gan", "comeet", "https://skapion.example/careers"),
    job(12, 15, "Office Manager", "Ramat Gan", "comeet", "https://skapion.example/careers"),
    // Corephotonics: the same page listed twice (case and a trailing slash differ): flagged
    job(13, 16, "Senior Algorithms Engineer", "Unspecified", "web", "https://corephotonics.example/careers/senior-algorithms-engineer"),
    job(14, 16, "SENIOR ALGORITHMS ENGINEER", "Unspecified", "web", "https://corephotonics.example/careers/senior-algorithms-engineer/"),
    // Brandlight: one title four times, each its own link: four openings
    job(15, 17, "Senior Enterprise Customer Success & Account Manager", "Unspecified", "web", "https://brandlight.example/careers/f014"),
    job(16, 17, "Senior Enterprise Customer Success & Account Manager", "Unspecified", "web", "https://brandlight.example/careers/ac6b"),
  ]);
  assert.deepEqual(s.map((x) => x.item_id), ["duplicate_job:16:senior-algorithms-engineer:unspecified"]);
});

test("jobs: the posting id in the query is kept (Tenna, Cast AI, Cycode); tracking parameters are ignored", () => {
  const job = (id, company_id, title, location, apply_url) => ({ id, company_id, title, location, source: "web", apply_url });
  const s = D.jobSuspects([
    // Tenna ?id=: one careers page, the posting id in the query, different places: two postings, not flagged
    job(1, 231, "Senior Backend Engineer", "Tel Aviv, Israel", "https://tenna.com/careers/?id=4F.A12"),
    job(2, 231, "Senior Backend Engineer", "New York, US", "https://tenna.com/careers/?id=7B.C34"),
    // ...and the same title and place with their own ids: two openings, not flagged
    job(3, 231, "Sales Engineer", "Tel Aviv, Israel", "https://tenna.com/careers/?id=11.AAA"),
    job(4, 231, "Sales Engineer", "Tel Aviv, Israel", "https://tenna.com/careers/?id=22.BBB"),
    // Cast AI ?gh_jid=: different titles: not flagged
    job(5, 300, "Platform Engineer", "Remote", "https://cast.ai/careers/?gh_jid=4012345"),
    job(6, 300, "Product Manager", "Remote", "https://cast.ai/careers/?gh_jid=4012346"),
    // Cycode ?pos_id=: same title and place, different postings: not flagged
    job(7, 301, "Security Researcher", "Tel Aviv", "https://cycode.com/careers/position/?pos_id=91"),
    job(8, 301, "Security Researcher", "Tel Aviv", "https://cycode.com/careers/position/?pos_id=92"),
    // Same link but for utm_source (and the parameter order, host case, fragment, trailing slash): flagged
    job(9, 302, "Data Analyst", "Haifa", "https://acme.example/jobs/view?id=5&lang=en&utm_source=linkedin"),
    job(10, 302, "data analyst ", "Haifa", "https://ACME.example/jobs/view/?lang=en&id=5&utm_source=x&gclid=1#apply"),
    // A true duplicate: same link, title and place: flagged
    job(11, 303, "QA Engineer", "Jerusalem", "https://co.example/careers/?gh_jid=77"),
    job(12, 303, "QA Engineer", "Jerusalem", "https://co.example/careers/?gh_jid=77"),
    // Same link and title, other place (one posting listed per place): not flagged
    job(13, 304, "Account Executive", "London", "https://co4.example/careers/?id=9"),
    job(14, 304, "Account Executive", "Paris", "https://co4.example/careers/?id=9"),
  ]);
  assert.deepEqual(s.map((x) => x.item_id), ["duplicate_job:302:data-analyst:haifa", "duplicate_job:303:qa-engineer:jerusalem"]);
  assert.deepEqual([s[1].a.id, s[1].b.id], [11, 12]);
  // The link as compared.
  assert.equal(D.normLink("https://ACME.example/Jobs/View/?utm_medium=a&b=2&a=1&fbclid=z#x"), "https://acme.example/Jobs/View?a=1&b=2", "host lower case, path kept");
  assert.equal(D.normLink("https://tenna.com/careers/?id=4F.A12"), "https://tenna.com/careers?id=4F.A12");
  assert.equal(D.normLink("https://x.example/p?ref=a&source=b&src=c&gh_src=d&lever-source=e&UTM_Campaign=f"), "https://x.example/p");
  assert.equal(D.normLink("https://x.example/p?referral=1&sourceid=2"), "https://x.example/p?referral=1&sourceid=2", "only the exact tracking names");
  assert.equal(D.normLink(""), "");
});

test("roles: EX.CO and Fireblocks postings with one title are one role with their places", () => {
  const roles = S.groupRoles([
    { title: "VP Marketing", level: "VP", area: "Marketing", url: "https://ex.example/03.472", job_id: 6366, location: "Tel Aviv, Israel" },
    { title: "VP Marketing", level: "VP", area: "Marketing", url: "https://ex.example/24.473", job_id: 6367, location: "New York, US" },
    { title: " VP Product Marketing", level: "VP", area: "Marketing", url: "https://fb.example/1", job_id: 4476, location: "San Francisco, California, United States" },
    { title: "VP Product Marketing", level: "VP", area: "Marketing", url: "https://fb.example/2", job_id: 4477, location: "Tel Aviv-Yafo, Tel Aviv District, Israel" },
    { title: "vp product  marketing", level: "VP", area: "Marketing", url: "https://fb.example/3", job_id: 4478, location: "Unspecified" },
  ]);
  assert.equal(roles.length, 2);
  assert.deepEqual(roles[0].locations, ["Tel Aviv, Israel", "New York, US"]);
  assert.deepEqual(roles[0].job_ids, [6366, 6367]);
  assert.equal(roles[1].title, "VP Product Marketing", "trimmed");
  assert.equal(roles[1].role_key, "vp-product-marketing");
  assert.deepEqual(roles[1].locations, ["San Francisco, California, United States", "Tel Aviv-Yafo, Tel Aviv District, Israel"], "no placeholder place");
});

test("events and report: one executive role event per title, places listed; Other last in sectors", () => {
  const { source, rules } = fixture();
  source.companies.filter((c) => c.id === 3 || c.id === 7).forEach((c) => { c.sector = "Other"; }); // Other is now a large sector
  const execJob = source.jobs.find((j) => /^(VP|Chief)/.test(j.title));
  assert.ok(execJob, "the fixture has an executive posting");
  source.jobs.push({ ...execJob, id: 9001, job_key: "id:9001", external_id: "9001", title: " " + execJob.title, location: "New York, US", country: "US", is_israel: false,
    apply_url: execJob.apply_url + "-ny" });
  const batch = S.scoreBatch(source, rules, { asOf: AS_OF });
  const events = E.buildEvents(source, batch).filter((e) => e.event_type === "executive_role_open" && e.company_id === execJob.company_id);
  const mine = events.filter((e) => e.facts.title === execJob.title.trim());
  assert.equal(mine.length, 1, "one event for both postings");
  assert.equal(mine[0].event_id, "exec_role:" + execJob.company_id + ":" + S.roleKey(execJob.title));
  assert.equal(mine[0].facts.postings, 2);
  assert.ok(mine[0].facts.locations.includes("New York, US"));

  const rows = R.buildRows(batch, E.buildEvents(source, batch), []);
  const manifest = { batch_id: "B-2", rules_version: rules.version, batch_date: batch.batch_date, jobs_as_of: batch.jobs_as_of, rules_json: JSON.stringify(rules) };
  const cur = P.fromRelease(manifest, rows.map((r) => [r[0], r[1], String(r[2]), r[3]]));
  // The report's new roles come from the Atlas week: the same two postings are one role there too.
  const co = { name: "Company " + execJob.company_id, slug: "c" + execJob.company_id, path: "/companies/c" + execJob.company_id };
  const weekly = require("../src/core/digest.js").parseWeekly({
    schema_version: 1, window: { from: "2026-12-14T07:00:00Z", to: "2026-12-21T07:00:00Z" }, rounds: [], new_companies: [], exits: [], hiring: [],
    new_jobs: [{ company: co, title: execJob.title, location: execJob.location, url: execJob.apply_url }, { company: co, title: " " + execJob.title, location: "New York, US", url: execJob.apply_url + "-ny" }],
    new_jobs_available: true,
  });
  const d = P.weeklyReportData(cur, null, { reportDate: "2026-12-21", atlasBase: "https://atlas.example", weekly });
  assert.equal(d.observed.exec_roles.length, 1, "one role for both postings");
  assert.ok(d.observed.exec_roles[0].locations.includes("New York, US"));
  const table = P.slidePlan(d).find((s) => /executive roles/i.test(s.tokens.title || "")).table.rows;
  assert.ok(table.some((r) => r[2].includes("New York, US")), "the report lists the role once with its places");
  const sectors = d.observed.sectors.map((s) => s.sector);
  assert.equal(sectors.at(-1), "Other", "Other last, even when it is large");
});
