/** The Growth Signals source export, on a temporary SQLite file (never data/il-finder.db, never Turso). */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "signals-source-test-")), "test.db");

test("coverageState: outcome and freshness decide the state", async () => {
  const { coverageState } = await import("./signals-source");
  const now = new Date("2026-12-20T00:00:00Z");
  const fresh = "2026-12-19T01:00:00Z";
  assert.equal(coverageState(undefined, now), "unknown");
  assert.equal(coverageState({ outcome: "failed", source: "greenhouse", lastSuccessAt: fresh }, now), "failed");
  assert.equal(coverageState({ outcome: "no_source", source: null, lastSuccessAt: null }, now), "no_source");
  assert.equal(coverageState({ outcome: "empty", source: "greenhouse", lastSuccessAt: fresh }, now), "confirmed_zero");
  assert.equal(coverageState({ outcome: "ok", source: "greenhouse", lastSuccessAt: fresh }, now), "covered");
  assert.equal(coverageState({ outcome: "ok", source: "web", lastSuccessAt: fresh }, now), "covered_partial");
  assert.equal(coverageState({ outcome: "ok", source: "greenhouse", lastSuccessAt: "2026-12-10T00:00:00Z" }, now), "stale");
});

test("buildSignalsSource: visible companies only, consistent counts, stable keys and hash", async () => {
  const { sqlite } = await import("@/db");
  const { buildSignalsSource, signalsStatus, SIGNALS_SCHEMA_VERSION } = await import("./signals-source");
  const { jobKey } = await import("./job-history");
  assert.equal(sqlite.name, process.env.DATABASE_PATH);

  sqlite.exec(`
    INSERT INTO companies (id, slug, name, tagline, description, website, domain, sector, hq_city, last_round_type, last_round_date, updated_at, hidden_reason)
    VALUES (1, 'acme', 'Acme', 'Cloud security', 'd', 'https://acme.com', 'acme.com', 'Cybersecurity', 'Tel Aviv', 'Series B', '2026-10', '2026-12-13', NULL),
           (2, 'ghost', 'Ghost', 't', 'd', 'https://ghost.com', 'ghost.com', 'Other', 'Tel Aviv', NULL, NULL, '2026-12-13', 'not an Israeli company'),
           (3, 'quiet', 'Quiet', 't', 'd', 'https://quiet.com', 'quiet.com', 'FinTech', 'Haifa', NULL, NULL, '2026-12-13', NULL);
    INSERT INTO investors (id, slug, name, type, hq_country) VALUES (1, 'vc-a', 'VC A', 'VC', 'Israel'), (2, 'vc-b', 'VC B', 'VC', 'US');
    INSERT INTO funding_rounds (id, company_id, round_type, announced_date, amount_usd, source_url, verify_status, verify_sources, created_at)
    VALUES (10, 1, 'Series B', '2026-10', 40000000, 'https://news/a', '2 sources', '["https://news/b"]', '2026-11-01T00:00:00Z'),
           (11, 2, 'Seed', '2026-09', 5000000, 'https://news/c', NULL, NULL, '2026-11-01T00:00:00Z');
    INSERT INTO round_investors (round_id, investor_id, is_lead) VALUES (10, 2, 0), (10, 1, 1), (11, 1, 1);
    INSERT INTO job_postings (company_id, external_id, title, location, is_israel, ats_provider, apply_url, synced_at, first_seen_at)
    VALUES (1, '101', 'Senior Backend Engineer', 'Tel Aviv, Israel', 1, 'greenhouse', 'https://boards/acme/101', '2026-12-19T01:00:00Z', '2026-12-14T01:00:00Z'),
           (1, 'web-0-abc', 'VP Marketing', 'New York, NY', 0, 'web', 'https://acme.com/careers/vp', '2026-12-19T01:00:00Z', '2026-12-14T01:00:00Z'),
           (2, '201', 'Engineer', 'Tel Aviv', 1, 'greenhouse', 'https://boards/ghost/201', '2026-12-19T01:00:00Z', NULL);
    INSERT INTO job_sync_status (company_id, last_run_id, source, outcome, jobs_found, last_attempt_at, last_success_at)
    VALUES (1, 'r', 'greenhouse', 'ok', 2, '2026-12-19T01:00:00Z', '2026-12-19T01:00:00Z'),
           (3, 'r', 'lever', 'empty', 0, '2026-12-19T01:00:00Z', '2026-12-19T01:00:00Z');
  `);

  const now = new Date("2026-12-20T00:00:00Z");
  const src = await buildSignalsSource(now);
  assert.equal(src.schema_version, SIGNALS_SCHEMA_VERSION);
  assert.equal(src.archive_available, true);
  assert.deepEqual(src.companies.map((c) => c.slug), ["acme", "quiet"], "hidden companies are left out");
  assert.deepEqual(src.counts, { companies: 2, rounds: 1, jobs: 2, company_events: 0 });
  assert.equal(src.rounds.length, src.counts.rounds);
  assert.ok(src.rounds.every((r) => r.company_id !== 2) && src.jobs.every((j) => j.company_id !== 2));

  const acme = src.companies[0];
  assert.equal(acme.stage, "Series B");
  assert.equal(acme.coverage.state, "covered");
  assert.equal(src.companies[1].coverage.state, "confirmed_zero");

  assert.deepEqual(src.rounds[0].investors, [{ name: "VC A", is_lead: true }, { name: "VC B", is_lead: false }]);
  assert.deepEqual(src.rounds[0].verify_sources, ["https://news/b"]);
  assert.equal(src.rounds[0].category, "Series B");

  const web = src.jobs.find((j) => j.source === "web")!;
  assert.equal(web.job_key, jobKey({ externalId: "web-0-abc", applyUrl: "https://acme.com/careers/vp", title: "VP Marketing" }));
  assert.equal(web.country, "US");
  assert.equal(src.jobs[0].country, "IL");
  assert.equal(src.data_as_of.jobs_synced_at, "2026-12-19T01:00:00Z");

  const again = await buildSignalsSource(now);
  assert.equal(again.hash, src.hash, "same data, same hash");
  assert.match(src.hash, /^[0-9a-f]{64}$/);

  assert.deepEqual(await signalsStatus(), { live_batch_id: null });
  sqlite.exec(`INSERT INTO meta (key, value) VALUES ('signals_live_batch', 'B-1')`);
  assert.deepEqual(await signalsStatus(), { live_batch_id: "B-1" });
});
