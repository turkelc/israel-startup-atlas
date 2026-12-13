/**
 * The archive's database step on a temporary SQLite file (never data/il-finder.db, never Turso).
 * node --test runs each test file in its own process, so DATABASE_PATH is set before "@/db" loads.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "job-archive-test-"));
process.env.DATABASE_PATH = path.join(tmp, "test.db");

const job = (id: string, extra: Record<string, unknown> = {}) => ({
  externalId: id, title: `Engineer ${id}`, department: null, location: "Tel Aviv, Israel", isIsrael: true,
  atsProvider: "greenhouse", applyUrl: `https://boards.greenhouse.io/acme/jobs/${id}?utm_source=x`, postedAt: null, ...extra,
});

test("recordJobSync: runs, status, history and events across refreshes", async () => {
  const { db, isRemote, sqlite } = await import("@/db");
  const { recordJobSync } = await import("./job-history-db");
  assert.equal(isRemote, false);
  assert.equal(sqlite.name, process.env.DATABASE_PATH);

  sqlite.exec(`INSERT INTO companies (id, slug, name, tagline, description, website, domain, sector, hq_city, updated_at)
               VALUES (1, 'acme', 'Acme', 't', 'd', 'https://acme.com', 'acme.com', 'Other', 'Tel Aviv', '2026-12-13')`);
  sqlite.exec(`INSERT INTO job_postings (company_id, external_id, title, location, is_israel, ats_provider, apply_url, synced_at, first_seen_at)
               VALUES (1, '1', 'Engineer 1', 'Tel Aviv', 1, 'greenhouse', 'https://x', '2026-12-12', '2026-12-01T00:00:00.000Z')`);
  const postingsBefore = sqlite.prepare("SELECT * FROM job_postings ORDER BY id").all();
  const q = (s: string) => sqlite.prepare(s).all() as Record<string, unknown>[];

  // Night 1: two jobs; job 1 was already listed, so its first_seen_at is carried over.
  await recordJobSync({ companyId: 1, runId: "run-1", outcome: "ok", source: "greenhouse", jobs: [job("1"), job("2")],
    carriedFirstSeen: new Map([["1", "2026-12-01T00:00:00.000Z"]]), now: "2026-12-14T01:00:00.000Z" });
  let h = q("SELECT job_key, first_seen_at, apply_url, country, closed_at FROM job_history ORDER BY id");
  assert.equal(h.length, 2);
  assert.equal(h[0].first_seen_at, "2026-12-01T00:00:00.000Z");
  assert.equal(h[1].first_seen_at, "2026-12-14T01:00:00.000Z");
  assert.equal(h[0].apply_url, "https://boards.greenhouse.io/acme/jobs/1", "tracking params stripped");
  assert.equal(h[0].country, "IL");
  let ev = q("SELECT event_type, run_id, detail FROM job_events ORDER BY id");
  assert.deepEqual(ev.map((e) => [e.event_type, e.run_id, e.detail]), [["opened", "run-1", "initial import"], ["opened", "run-1", "initial import"]]);

  // Night 2: identical list → no new events.
  await recordJobSync({ companyId: 1, runId: "run-2", outcome: "ok", source: "greenhouse", jobs: [job("1"), job("2")], now: "2026-12-15T01:00:00.000Z" });
  assert.equal(q("SELECT * FROM job_events").length, 2, "a repeat refresh writes no spurious events");

  // Night 3: the source fails → nothing changes in history.
  await recordJobSync({ companyId: 1, runId: "run-3", outcome: "failed", source: "greenhouse", jobs: [], note: "ATS API error: HTTP 500", now: "2026-12-16T01:00:00.000Z" });
  h = q("SELECT closed_at, last_seen_at FROM job_history ORDER BY id");
  assert.deepEqual(h.map((r) => r.closed_at), [null, null]);
  assert.equal(h[0].last_seen_at, "2026-12-15T01:00:00.000Z");

  // Night 4: job 2 is gone → closed; Night 5: job 2 is back → reopened.
  await recordJobSync({ companyId: 1, runId: "run-4", outcome: "ok", source: "greenhouse", jobs: [job("1")], now: "2026-12-17T01:00:00.000Z" });
  await recordJobSync({ companyId: 1, runId: "run-5", outcome: "ok", source: "greenhouse", jobs: [job("1"), job("2")], now: "2026-12-18T01:00:00.000Z" });
  h = q("SELECT closed_at, reopened_count, first_seen_at FROM job_history WHERE job_key = 'id:2'");
  assert.deepEqual(h[0], { closed_at: null, reopened_count: 1, first_seen_at: "2026-12-14T01:00:00.000Z" });
  ev = q("SELECT event_type, run_id FROM job_events WHERE event_type != 'opened' ORDER BY id");
  assert.deepEqual(ev.map((e) => [e.event_type, e.run_id]), [["closed", "run-4"], ["reopened", "run-5"]]);

  // Every run left one job_sync_runs row; the status row holds the last one.
  const runs = q("SELECT run_id, outcome, jobs_found FROM job_sync_runs ORDER BY id");
  assert.deepEqual(runs.map((r) => [r.run_id, r.outcome]), [["run-1", "ok"], ["run-2", "ok"], ["run-3", "failed"], ["run-4", "ok"], ["run-5", "ok"]]);
  const status = q("SELECT last_run_id, outcome, last_success_at FROM job_sync_status")[0];
  assert.deepEqual(status, { last_run_id: "run-5", outcome: "ok", last_success_at: "2026-12-18T01:00:00.000Z" });

  // job_postings is never touched by the archive.
  assert.deepEqual(sqlite.prepare("SELECT * FROM job_postings ORDER BY id").all(), postingsBefore);
  void db;
});

test("recordJobSync: the closure guard holds a drop in the database until confirmed", async () => {
  const { sqlite } = await import("@/db");
  const { recordJobSync } = await import("./job-history-db");
  sqlite.exec(`INSERT INTO companies (id, slug, name, tagline, description, website, domain, sector, hq_city, updated_at)
               VALUES (2, 'big', 'Big', 't', 'd', 'https://big.com', 'big.com', 'Other', 'Tel Aviv', '2026-12-13')`);
  const all = Array.from({ length: 20 }, (_, i) => job(`b${i}`));
  await recordJobSync({ companyId: 2, runId: "r1", outcome: "ok", source: "greenhouse", jobs: all, now: "2026-12-14T01:00:00.000Z" });
  await recordJobSync({ companyId: 2, runId: "r2", outcome: "ok", source: "greenhouse", jobs: all.slice(0, 3), now: "2026-12-15T01:00:00.000Z" });
  const open = () => (sqlite.prepare("SELECT COUNT(*) n FROM job_history WHERE company_id = 2 AND closed_at IS NULL").get() as { n: number }).n;
  assert.equal(open(), 20, "first drop: nothing closed");
  const st = sqlite.prepare("SELECT hold_confirmations, note FROM job_sync_status WHERE company_id = 2").get() as { hold_confirmations: number; note: string };
  assert.equal(st.hold_confirmations, 1);
  assert.match(st.note, /held/);
  await recordJobSync({ companyId: 2, runId: "r3", outcome: "ok", source: "greenhouse", jobs: all.slice(0, 3), now: "2026-12-16T01:00:00.000Z" });
  assert.equal(open(), 3, "same smaller set twice: the 17 missing jobs are closed");
  const detail = sqlite.prepare("SELECT DISTINCT detail FROM job_events WHERE company_id = 2 AND event_type = 'closed'").all() as { detail: string }[];
  assert.deepEqual(detail.map((d) => d.detail), ["drop confirmed after 2 refreshes"]);
});
