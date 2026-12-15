/** The weekly digest data, on a temporary SQLite file (never data/il-finder.db, never Turso). */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "digest-weekly-test-")), "test.db");

const NOW = new Date("2026-12-21T07:30:00Z"); // Monday 09:30 in Israel
const W = { from: "2026-12-14T07:00:00.000Z", to: "2026-12-21T07:00:00.000Z" };

test("window, announced dates, open jobs and hiring eligibility", async () => {
  const D = await import("./digest-weekly");
  assert.deepEqual(D.digestWindow(NOW), W, "7 days, rounded down to the hour");
  assert.ok(D.inWindow("2026-12-14T07:00:00Z", W) && !D.inWindow("2026-12-21T07:00:00Z", W) && !D.inWindow(null, W));
  assert.ok(D.announcedRecently("2026-11-21", W) && !D.announcedRecently("2026-11-20", W), "30 days back from the window end");
  assert.ok(D.announcedRecently("2026-11", W), "a month-only date counts from its last day");
  assert.ok(!D.announcedRecently("2026-10", W) && !D.announcedRecently("soon", W));
  const rows = [
    { firstSeenAt: "2026-12-01T00:00:00Z", closedAt: null },
    { firstSeenAt: "2026-12-01T00:00:00Z", closedAt: "2026-12-16T00:00:00Z" },
    { firstSeenAt: "2026-12-18T00:00:00Z", closedAt: null },
  ];
  assert.equal(D.openAt(rows, W.from), 2);
  assert.equal(D.openAt(rows, W.to), 2);
  const ok = { source: "greenhouse", outcome: "ok", lastSuccessAt: "2026-12-21T01:00:00Z" };
  assert.ok(D.hiringEligible(ok, "2026-12-01T00:00:00Z", W));
  assert.ok(!D.hiringEligible({ ...ok, source: "web" }, "2026-12-01T00:00:00Z", W), "career pages are less complete");
  assert.ok(!D.hiringEligible({ ...ok, outcome: "failed" }, "2026-12-01T00:00:00Z", W));
  assert.ok(!D.hiringEligible({ ...ok, lastSuccessAt: "2026-12-17T00:00:00Z" }, "2026-12-01T00:00:00Z", W), "stale");
  assert.ok(!D.hiringEligible(ok, "2026-12-15T00:00:00Z", W), "archive too young: every job would look new");
  assert.ok(D.isHttpUrl("https://a.example/x") && !D.isHttpUrl("javascript:alert(1)") && !D.isHttpUrl(null));
  assert.equal(D.oneSentence("Cybersecurity", "Acme protects cloud workloads. Founded in 2020.", "Cybersecurity"), "Acme protects cloud workloads.",
    "a tagline that only repeats the sector gives way to the description's first sentence");
  assert.equal(D.oneSentence("", "", "Other"), "", "no text: nothing is written");
  assert.equal(D.oneSentence("AI agents for Inc. 5000 finance teams", null), "AI agents for Inc. 5000 finance teams");
  assert.ok(D.oneSentence("x ".repeat(200), null).length <= 160);
  assert.equal(D.digestLogo("https://a.example/logo.JPG"), "https://a.example/logo.JPG");
  assert.equal(D.digestLogo("https://a.example/favicon.ico"), null);
  assert.equal(D.digestLogo("https://www.google.com/s2/favicons?domain=a.example&sz=128"), null, "the favicon fallback");
});

test("buildWeeklyDigest: sourced records of the week only, hidden companies left out, no personal data", async () => {
  const { sqlite } = await import("@/db");
  const { buildWeeklyDigest, DIGEST_SCHEMA_VERSION } = await import("./digest-weekly");
  assert.equal(sqlite.name, process.env.DATABASE_PATH);

  sqlite.exec(`
    INSERT INTO companies (id, slug, name, tagline, description, website, domain, sector, hq_city, updated_at, hidden_reason, created_at)
    VALUES (1, 'acme', 'Acme', 'Cloud security', 'd', 'https://acme.com', 'acme.com', 'Cybersecurity', 'Tel Aviv', '2026-12-20', NULL, NULL),
           (2, 'ghost', 'Ghost', 't', 'd', 'https://ghost.com', 'ghost.com', 'Other', 'Tel Aviv', '2026-12-20', 'pending review: Israeli origin not stated in the source', '2026-12-16T01:00:00Z'),
           (3, 'newco', 'NewCo', 'Retail AI', 'd', 'https://newco.ai', 'newco.ai', 'AI & ML', 'Tel Aviv', '2026-12-20', NULL, '2026-12-16T01:00:00Z'),
           (4, 'nosource', 'NoSource', 't', 'd', 'https://nos.com', 'nos.com', 'Other', 'Haifa', '2026-12-20', NULL, '2026-12-17T01:00:00Z'),
           (5, 'buyme', 'BuyMe', 't', 'd', 'https://buyme.io', 'buyme.io', 'FinTech', 'Haifa', '2026-12-20', NULL, NULL),
           (6, 'hirer', 'Hirer', 't', 'd', 'https://hirer.io', 'hirer.io', 'SaaS & Productivity', 'Tel Aviv', '2026-12-20', NULL, NULL);
    INSERT INTO investors (id, slug, name, type, hq_country) VALUES (1, 'vc-a', 'VC A', 'VC', 'Israel'), (2, 'vc-b', 'VC B', 'VC', 'US');
    INSERT INTO funding_rounds (id, company_id, round_type, announced_date, amount_usd, source_url, created_at)
    VALUES (10, 1, 'Series B', '2026-12-15', 40000000, 'https://news.example/a', '2026-12-16T01:00:00Z'),
           (11, 3, 'Seed', '2026-12-14', NULL, 'https://news.example/n', '2026-12-16T01:00:00Z'),
           (12, 2, 'Seed', '2026-12-15', 5000000, 'https://news.example/g', '2026-12-16T01:00:00Z'),
           (13, 1, 'Series A', '2025-03-01', 9000000, 'https://news.example/old', '2026-12-17T01:00:00Z'),
           (14, 1, 'Series B', '2026-12-01', 1000000, NULL, '2026-12-17T01:00:00Z'),
           (15, 1, 'Seed', '2026-12-01', 2000000, 'https://news.example/last-week', '2026-12-10T01:00:00Z');
    INSERT INTO round_investors (round_id, investor_id, is_lead) VALUES (10, 2, 0), (10, 1, 1);
    INSERT INTO acquisitions (id, target_company_id, target_name, acquirer_name, announced_date, price_usd, exit_type, source_url, created_at)
    VALUES (20, 5, 'BuyMe', 'BigCo', '2026-12-18', 300000000, 'Acquisition', 'https://news.example/x', '2026-12-19T01:00:00Z'),
           (21, 5, 'BuyMe', 'Old', '2026-06-01', NULL, 'Acquisition', 'https://news.example/y', NULL);
    INSERT INTO job_sync_status (company_id, last_run_id, source, outcome, jobs_found, last_attempt_at, last_success_at)
    VALUES (6, 'r', 'greenhouse', 'ok', 5, '2026-12-21T01:00:00Z', '2026-12-21T01:00:00Z'),
           (1, 'r', 'web', 'ok', 9, '2026-12-21T01:00:00Z', '2026-12-21T01:00:00Z');
    INSERT INTO job_sync_runs (run_id, company_id, source, outcome, jobs_found, started_at)
    VALUES ('r0', 6, 'greenhouse', 'ok', 1, '2026-12-01T01:00:00Z'), ('r0', 1, 'web', 'ok', 0, '2026-12-01T01:00:00Z');
  `);
  const job = (id: number, company: number, source: string, first: string, closed: string | null) =>
    `(${company}, '${source}', 'k${id}', 'e${id}', 'Job ${id}', 'Tel Aviv', 1, 'https://jobs.example/${id}', '${first}', '2026-12-21T01:00:00Z', ${closed ? `'${closed}'` : "NULL"})`;
  sqlite.exec(`INSERT INTO job_history (company_id, source, job_key, external_id, title, location, is_israel, apply_url, first_seen_at, last_seen_at, closed_at) VALUES
    ${[
      job(1, 6, "greenhouse", "2026-12-01T00:00:00Z", null),
      job(2, 6, "greenhouse", "2026-12-15T00:00:00Z", null),
      job(3, 6, "greenhouse", "2026-12-16T00:00:00Z", null),
      job(4, 6, "greenhouse", "2026-12-17T00:00:00Z", null),
      job(5, 6, "greenhouse", "2026-12-18T00:00:00Z", null),
      job(6, 1, "web", "2026-12-15T00:00:00Z", null),
      job(7, 1, "web", "2026-12-15T00:00:00Z", null),
      job(8, 1, "web", "2026-12-15T00:00:00Z", null),
    ].join(",\n")};`);

  sqlite.exec("UPDATE companies SET logo_url = 'https://acme.com/img/logo.png?v=2' WHERE id = 1; UPDATE companies SET logo_url = 'https://newco.ai/logo.svg' WHERE id = 3;");
  sqlite.exec("UPDATE job_history SET title = 'VP  Marketing ', department = 'Marketing' WHERE job_key = 'k3'");
  const d = await buildWeeklyDigest(NOW);
  assert.equal(d.schema_version, DIGEST_SCHEMA_VERSION);
  assert.deepEqual(d.window, W);
  assert.deepEqual(d.rounds.map((r) => r.company.slug + ":" + r.round_type), ["acme:Series B", "newco:Seed"],
    "added this week and announced in 30 days, with a source; hidden companies and old or unsourced rounds left out");
  assert.deepEqual(d.rounds[0].investors, [{ name: "VC A", is_lead: true }, { name: "VC B", is_lead: false }]);
  assert.equal(d.rounds[0].announced_date, "2026-12-15");
  assert.equal(d.rounds[0].company.path, "/companies/acme");
  assert.equal(d.rounds[1].amount_usd, null, "an undisclosed amount stays null");
  assert.deepEqual(d.new_companies.map((c) => [c.company.slug, c.source_url]), [["newco", "https://news.example/n"]],
    "a new company needs a source; hidden and unsourced ones are left out");
  assert.deepEqual(d.exits.map((e) => [e.company.slug, e.acquirer, e.price_usd]), [["buyme", "BigCo", 300000000]]);
  assert.deepEqual(d.hiring.map((h) => [h.company.slug, h.open_before, h.open_now, h.growth]), [["hirer", 1, 5, 4]],
    "ATS data only; career-page jobs are left out");
  assert.equal(d.hiring_available, true);
  assert.equal(d.rounds[0].company.tagline, "Cloud security", "the company's own tagline");
  assert.equal(d.rounds[0].company.logo_url, "https://acme.com/img/logo.png?v=2");
  assert.equal(d.rounds[1].company.logo_url, null, "an SVG logo is not shown (email clients and Slides can't)");
  assert.deepEqual(d.new_jobs.map((j) => [j.company.slug, j.title]), [["hirer", "Job 2"], ["hirer", "VP Marketing"], ["hirer", "Job 4"], ["hirer", "Job 5"]],
    "first seen this week and still open, ATS companies with an archive of 8+ days only; titles trimmed");
  assert.equal(d.new_jobs[1].department, "Marketing");
  assert.equal(d.new_jobs_available, true);
  assert.equal(d.send, true);

  const text = JSON.stringify(d);
  assert.ok(!/email|subscriber|@[a-z0-9-]+\.[a-z]/i.test(text), "no email or subscriber data");

  sqlite.exec("UPDATE funding_rounds SET created_at = '2026-12-01T00:00:00Z' WHERE id IN (10, 11)");
  const exitOnly = await buildWeeklyDigest(NOW);
  assert.equal(exitOnly.rounds.length, 0);
  assert.equal(exitOnly.send, true, "an exit alone is enough for a digest");

  const quiet = await buildWeeklyDigest(new Date("2027-02-01T07:30:00Z"));
  assert.equal(quiet.rounds.length + quiet.exits.length, 0);
  assert.equal(quiet.send, false, "no round and no exit: no digest");
  assert.equal(quiet.new_jobs_available, false, "no company with fresh, reliable job data: no new-roles section");
  assert.deepEqual(quiet.new_jobs, []);
});
