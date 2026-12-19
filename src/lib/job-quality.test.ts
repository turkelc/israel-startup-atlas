/**
 * Fixtures from the review queue's duplicate_job records (Dec 2026): scraped career-page links that are not
 * postings are rejected, real postings pass, and ATS feeds are never screened.
 * ats-sync loads "@/db", so DATABASE_PATH points at a temporary file (never data/il-finder.db, never Turso).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { boardOwner, boardSlugOf, checkScrapedJob, isCategoryTitle, titleFromPostingUrl } from "./job-quality";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "job-quality-test-")), "test.db");

const co = (id: number, name: string, slug: string, domain: string | null) => ({ id, name, slug, domain });
const SETT = co(1, "Sett", "sett", "sett.ai");
const CYERA = co(2, "Cyera", "cyera", "cyera.io");
const OASIS = co(263, "Oasis Security", "oasis-security", "oasis.security");
const ZENGO = co(4, "Zengo", "zengo", "zengo.co.il");
const ALTAIR = co(5, "Altair Semiconductor", "altair-semiconductor", "altairsemi.com");
const RYLO = co(6, "Rylo", "rylo", "rylo.com");
const ALL = [SETT, CYERA, OASIS, ZENGO, ALTAIR, RYLO];

const check = (title: string, applyUrl: string, company = SETT, boardUrl: string | null = "https://www.sett.ai/careers") =>
  checkScrapedJob({ title, applyUrl, boardUrl }, company, ALL);
const rejected = (r: ReturnType<typeof check>) => ("problem" in r ? r.problem : null);

test("team, category and place names are rejected unless the link names the role", () => {
  for (const t of ["Sales", "Product", "Engineering", "Marketing", "Research", "Growth", "India", "Tel Aviv office", "Hermes"]) {
    assert.match(rejected(check(t, "https://www.sett.ai/careers/position-123")) ?? "", /team or place/, t);
  }
  // The title of the posting comes from its URL when that names a role.
  assert.deepEqual(check("Engineering", "https://www.sett.ai/careers/ai-software-engineer/94.D58/"), { title: "AI Software Engineer" });
  assert.equal(titleFromPostingUrl("https://www.sett.ai/careers/engineering/"), null);
  assert.equal(isCategoryTitle("Growth Engineer CTO Office"), false);
  assert.equal(isCategoryTitle("London Office"), true);
});

test("page text and codes are rejected", () => {
  for (const t of [
    "Clear filters",
    "Browse open roles",
    "Tel AvivView open roles",
    "Candidate Privacy Notice",
    "What you'll do",
    "50 open positions ✦",
    "Life At Akamai",
  ]) {
    assert.match(rejected(check(t, "https://www.sett.ai/careers/x-1")) ?? "", /page text/, t);
  }
  for (const t of ["FF. 6F.", ". CD.", ".85F 6F."]) {
    assert.match(rejected(check(t, "https://www.sett.ai/careers/x-1")) ?? "", /code/, t);
  }
});

test("links that are not postings are rejected", () => {
  assert.match(rejected(check("Backend Engineer", "https://www.sett.ai/careers#open-roles")) ?? "", /section/);
  assert.match(rejected(check("Backend Engineer", "https://www.sett.ai/careers/")) ?? "", /board page|list page/);
  assert.match(rejected(check("Backend Engineer", "https://www.sett.ai/jobs", SETT, null)) ?? "", /list page/);
  assert.match(rejected(check("Backend Engineer", "https://www.sett.ai/careers?pos_title=backend-engineer")) ?? "", /board page|list page/, "a title without an id is not a posting id");
  assert.match(rejected(check("Backend Engineer", "https://www.linkedin.com/jobs/search?keywords=sett")) ?? "", /another site/);
});

test("a posting on another company's board and a wrong site are rejected", () => {
  // Oasis Security's careers page shows Cyera's Comeet board.
  const oasis = checkScrapedJob(
    { title: "Senior Software Engineer", applyUrl: "https://www.comeet.com/jobs/cyera/17.008/senior-software-engineer/A1.B23", boardUrl: "https://www.oasis.security/careers" },
    OASIS,
    ALL
  );
  assert.match(rejected(oasis) ?? "", /posting of Cyera/);
  assert.equal(boardOwner(boardSlugOf("https://www.comeet.com/jobs/cyera/17.008"), OASIS, ALL)?.name, "Cyera");
  assert.equal(boardOwner("cyera", CYERA, ALL), null); // its own board
  assert.equal(boardOwner("unknown-co", OASIS, ALL), null); // no Atlas company
  // Zengo's website in the database is another business; its Hebrew ads are not Zengo's postings.
  const zengo = checkScrapedJob({ title: "מחפש מטפל לילד", applyUrl: "https://www.zengo.co.il/jobs/77", boardUrl: "https://www.zengo.co.il/jobs" }, ZENGO, ALL);
  assert.match(rejected(zengo) ?? "", /Hebrew-only/);
});

test("real postings pass unchanged", () => {
  const ok = (r: ReturnType<typeof check>, title: string) => assert.deepEqual(r, { title });
  ok(check("Senior Backend Engineer", "https://www.sett.ai/careers/?id=4F.A12"), "Senior Backend Engineer");
  ok(check("Data Analyst", "https://www.sett.ai/careers?uid=12345"), "Data Analyst");
  // Cycode keeps the posting id in ?pos_id=: on a list path or the board's own path it is still one posting.
  ok(check("Backend Engineer", "https://www.sett.ai/careers/?pos_title=backend-engineer&pos_id=FF.049"), "Backend Engineer");
  ok(check("DevOps Team Lead", "https://www.sett.ai/careers?pos_id=10.96B", SETT, "https://www.sett.ai/careers"), "DevOps Team Lead");
  ok(check("Channel Account Manager", "https://www.sett.ai/careers/position/?pos_title=channel-account-manager&pos_id=4C.37D"), "Channel Account Manager");
  ok(check("Product Manager", "https://www.sett.ai/careers/product-manager/"), "Product Manager");
  ok(check("Growth Engineer CTO Office", "https://rylo.com/jobs/growth-engineer", RYLO, "https://rylo.com/careers"), "Growth Engineer CTO Office");
  // The same company spelled with a hyphen in its careers domain.
  ok(check("RF Design Engineer", "https://www.altair-semi.com/careers/rf-design-engineer", ALTAIR, "https://www.altairsemi.com/careers"), "RF Design Engineer");
  // A job board and a LinkedIn posting.
  ok(check("QA Engineer", "https://jobs.lever.co/sett/1a2b3c"), "QA Engineer");
  ok(check("Sales Engineer", "https://www.linkedin.com/jobs/view/4012345678"), "Sales Engineer");
});

test("screenScrapedJobs: only scraped jobs are screened; ATS feeds pass untouched", async () => {
  const { screenScrapedJobs, boardKeyFor, isScrapedJob } = await import("./ats-sync");
  const job = (externalId: string, title: string, atsProvider: string, applyUrl: string) => ({
    externalId, title, department: null, location: "Tel Aviv, Israel", isIsrael: true, atsProvider, applyUrl, postedAt: null,
  });
  const jobs = [
    job("gh-1", "Engineering", "greenhouse", "https://boards.greenhouse.io/sett/jobs/1"), // ATS: kept as is
    job("cm-1", "FF. 6F.", "comeet", "https://www.comeet.com/jobs/sett/1A.2B3/x/AB.CDE"), // Comeet API: kept
    job("comeet-link-1", "FF. 6F.", "comeet", "https://www.comeet.com/jobs/sett/1A.2B3/ff/AB.CDE"), // link fallback: dropped
    job("web-1", "Clear filters", "web", "https://www.sett.ai/careers/x-1"), // dropped
    job("web-2", "Engineering", "web", "https://www.sett.ai/careers/ai-software-engineer/94.D58/"), // renamed
    job("web-3", "Backend Engineer", "web", "https://www.sett.ai/careers/backend-engineer"), // kept
  ];
  assert.equal(isScrapedJob(jobs[0]), false);
  assert.equal(isScrapedJob(jobs[2]), true);
  const out = screenScrapedJobs(jobs, SETT, ALL, "https://www.sett.ai/careers");
  assert.deepEqual(
    out.map((j) => [j.externalId, j.title]),
    [["gh-1", "Engineering"], ["cm-1", "FF. 6F."], ["web-2", "AI Software Engineer"], ["web-3", "Backend Engineer"]]
  );
  // Board keys for the ownership check; Comeet company uids have dots.
  assert.equal(boardKeyFor("greenhouse", "cyera"), "cyera");
  assert.equal(boardKeyFor("comeet", "https://www.comeet.com/jobs/cyera/17.008"), "cyera");
  assert.equal(boardKeyFor("comeet", "17.008"), null);
  assert.equal(boardKeyFor("web", "https://www.oasis.security/careers"), null);
});
