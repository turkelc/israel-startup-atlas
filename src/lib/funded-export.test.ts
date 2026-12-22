/** GET /api/export/funded-companies: filter, sort and job_source format. Pure rules, no database. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fundedCompanies, hasJobSource, isSeedStage, jobSource, parseDays, type FundedCompanyRow } from "./funded-export";

const NOW = new Date("2026-12-22T12:00:00Z");
const row = (o: Partial<FundedCompanyRow>): FundedCompanyRow => ({
  name: "Acme",
  domain: "acme.io",
  website: "https://acme.io",
  status: "Active",
  hiddenReason: null,
  lastRoundType: "Series A",
  lastRoundDate: "2026-12-01",
  careersUrl: "https://acme.io/careers",
  atsProvider: "greenhouse",
  atsBoardToken: "acme",
  atsComeetUid: null,
  atsComeetToken: null,
  ...o,
});

test("days parameter: default 90, whole numbers 1 to 3650, anything else rejected", () => {
  assert.equal(parseDays(null), 90);
  assert.equal(parseDays(""), 90);
  assert.equal(parseDays("30"), 30);
  for (const bad of ["0", "-5", "1.5", "abc", "99999"]) assert.equal(parseDays(bad), null, bad);
});

test("seed stage: Seed and Pre-Seed (and their extensions) are left out; a round that reaches Series A is not", () => {
  for (const t of ["Seed", "Pre-Seed", "pre-seed", "Seed extension", "Pre-Seed + Seed"]) assert.equal(isSeedStage(t), true, t);
  for (const t of ["Series A", "Seed + Series A", "Growth", "Undisclosed"]) assert.equal(isSeedStage(t), false, t);
});

test("job_source in the daily-job-scan sheet's type: url format", () => {
  const ats = (atsProvider: string | null, atsBoardToken: string | null = "acme", atsComeetUid: string | null = null, atsComeetToken: string | null = null) =>
    jobSource({ atsProvider, atsBoardToken, atsComeetUid, atsComeetToken });
  assert.equal(ats("greenhouse"), "greenhouse: https://boards-api.greenhouse.io/v1/boards/acme/jobs");
  assert.equal(ats("lever"), "lever: https://api.lever.co/v0/postings/acme");
  assert.equal(ats("ashby"), "ashby: https://api.ashbyhq.com/posting-api/job-board/acme");
  assert.equal(ats("workable"), "workable: https://apply.workable.com/acme/");
  assert.equal(ats("smartrecruiters"), "smartrecruiters: https://careers.smartrecruiters.com/acme");
  assert.equal(ats("comeet", "49.004", "49.004", "TOKEN1"), "comeet-api: https://www.comeet.co/careers-api/2.0/company/49.004/positions?token=TOKEN1");
  assert.equal(ats("comeet", "49.004", "49.004", null), "");
  assert.equal(ats("web", "https://acme.io/careers"), "");
  assert.equal(ats(null, null), "");
  assert.equal(ats("greenhouse", null), "");
});

test("careers URL not empty, or a known ATS (anything except empty or web)", () => {
  assert.equal(hasJobSource({ careersUrl: "https://acme.io/careers", atsProvider: null }), true);
  assert.equal(hasJobSource({ careersUrl: "https://acme.io/careers", atsProvider: "web" }), true);
  assert.equal(hasJobSource({ careersUrl: null, atsProvider: "ashby" }), true);
  assert.equal(hasJobSource({ careersUrl: "", atsProvider: "comeet" }), true);
  assert.equal(hasJobSource({ careersUrl: null, atsProvider: "web" }), false);
  assert.equal(hasJobSource({ careersUrl: "  ", atsProvider: "" }), false);
  assert.equal(hasJobSource({ careersUrl: null, atsProvider: null }), false);
});

test("only active, visible companies with a careers page or known ATS and a post-seed round in the window, newest first", () => {
  const rows = [
    row({ name: "Old", lastRoundDate: "2026-09-01" }), // 112 days ago
    row({ name: "Edge", lastRoundDate: "2026-09-23" }), // exactly 90 days ago: kept
    row({ name: "Newest", lastRoundDate: "2026-12-20", atsProvider: "web", atsBoardToken: "https://x/careers" }),
    row({ name: "Seed", lastRoundType: "Seed" }),
    row({ name: "PreSeed", lastRoundType: "Pre-Seed" }),
    row({ name: "Acquired", status: "Acquired" }),
    row({ name: "Hidden", hiddenReason: "duplicate of Acme" }),
    row({ name: "AtsOnly", careersUrl: null, lastRoundDate: "2026-11-15" }), // greenhouse, no careers URL: kept
    row({ name: "WebNoCareers", careersUrl: null, atsProvider: "web", atsBoardToken: "https://x/careers" }),
    row({ name: "NoSource", careersUrl: "", atsProvider: null, atsBoardToken: null }),
    row({ name: "NoRound", lastRoundType: null, lastRoundDate: null }),
    row({ name: "Future", lastRoundDate: "2027-01-05" }),
    row({ name: "MonthOnly", lastRoundDate: "2026-11" }),
    row({ name: "Mid", lastRoundDate: "2026-12-01" }),
  ];
  const out = fundedCompanies(rows, 90, NOW);
  assert.deepEqual(out.map((c) => c.name), ["Newest", "Mid", "AtsOnly", "MonthOnly", "Edge"]);
  const atsOnly = out.find((c) => c.name === "AtsOnly")!;
  assert.equal(atsOnly.careers_url, "");
  assert.equal(atsOnly.job_source, "greenhouse: https://boards-api.greenhouse.io/v1/boards/acme/jobs");
  assert.deepEqual(out[1], {
    name: "Mid",
    domain: "acme.io",
    website: "https://acme.io",
    last_round_type: "Series A",
    last_round_date: "2026-12-01",
    careers_url: "https://acme.io/careers",
    job_source: "greenhouse: https://boards-api.greenhouse.io/v1/boards/acme/jobs",
  });
  assert.equal(out[0].job_source, "");
  assert.deepEqual(fundedCompanies(rows, 30, NOW).map((c) => c.name), ["Newest", "Mid"]);
});

test("the route is read-only: GET only, no writes, only the listed fields", () => {
  const src = fs.readFileSync(new URL("../app/api/export/funded-companies/route.ts", import.meta.url), "utf8");
  assert.match(src, /export async function GET/);
  assert.doesNotMatch(src, /export async function (POST|PUT|PATCH|DELETE)/);
  assert.doesNotMatch(src, /\.(insert|update|delete)\(/);
  assert.doesNotMatch(src, /process\.env/);
});
