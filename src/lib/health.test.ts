/** GET /api/health data, on a temporary SQLite file (never data/il-finder.db, never Turso). */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "health-test-")), "test.db");

const steps = (failed: string[] = []) =>
  ["news", "extraction", "origin", "jobs"].map((id) => ({ id, name: id + " step", ok: !failed.includes(id), seconds: 3 }));

test("nightlyRecord: outcomes and counts, never an error text", async () => {
  const { nightlyRecord } = await import("./health");
  const r = nightlyRecord(steps(["jobs"]), {
    news: { status: "success", totalInserted: 45, reports: [{ error: "secret-ish detail" }] },
    extraction: { status: "success", events: 1, created: 1, candidates: 21 },
    origin: { confirmed: 2 },
  });
  assert.deepEqual(r.failed, ["jobs step"]);
  assert.equal(r.headlines, 45);
  assert.equal(r.candidates, 21);
  assert.equal(r.events, 1);
  assert.equal(r.origin_confirmed, 2);
  assert.ok(!JSON.stringify(r).includes("secret-ish"), "only counts are kept");
});

test("buildHealth: last run, last success per step, hidden companies with their public source", async () => {
  const { sqlite } = await import("@/db");
  const { buildHealth, nightlyRecord } = await import("./health");
  const { NOT_ISRAELI_IN_SOURCE } = await import("./company-guards");
  assert.equal(sqlite.name, process.env.DATABASE_PATH);
  const rec = (failed: string[], headlines: number) => JSON.stringify(nightlyRecord(steps(failed), { news: { totalInserted: headlines } }));
  sqlite.prepare("INSERT INTO sync_logs (sync_type, status, items_processed, message, created_at) VALUES (?, ?, 0, ?, ?)")
    .run("nightly", "success", rec([], 30), "2026-12-13T14:00:00.000Z");
  sqlite.prepare("INSERT INTO sync_logs (sync_type, status, items_processed, message, created_at) VALUES (?, ?, 0, ?, ?)")
    .run("nightly", "partial", rec(["jobs"], 45), "2026-12-15T03:40:00.000Z");
  sqlite.exec(`
    INSERT INTO companies (id, slug, name, tagline, description, website, domain, sector, hq_city, updated_at, hidden_reason, created_at)
    VALUES (1, 'shopperai', 'ShopperAI', 'AI for supermarkets', 'd', 'https://shopper.example', 'shopper.example', 'Other', 'Israel', '2026-12-15', '${NOT_ISRAELI_IN_SOURCE}', '2026-12-15T03:10:00Z'),
           (2, 'board-co', 'Board Co', 't', 'd', 'https://board.example', 'board.example', 'Other', 'Israel', '2026-12-15', 'pending review: discovered from a job board (1 of 9 jobs in Israel)', NULL),
           (3, 'visible', 'Visible', 't', 'd', 'https://visible.example', 'visible.example', 'Other', 'Israel', '2026-12-15', NULL, NULL);
    INSERT INTO funding_rounds (id, company_id, round_type, announced_date, amount_usd, source_url, created_at)
    VALUES (1, 1, 'Seed', '2026-12-14', 9000000, 'https://www.calcalistech.com/ctechnews/article/abc', '2026-12-15T03:10:00Z');
    INSERT INTO meta (key, value) VALUES ('origin_check:1', '{"checks":1,"last":"2026-12-15T03:12:00.000Z","result":"no page states it"}');
  `);
  const h = await buildHealth(new Date("2026-12-15T06:00:00Z"));
  assert.equal(h.schema_version, 1);
  assert.equal(h.nightly.last_run_at, "2026-12-15T03:40:00.000Z");
  assert.equal(h.nightly.hours_since_last_run, 2.3);
  assert.equal(h.nightly.last_success_at, "2026-12-13T14:00:00.000Z", "the last run had a failed step");
  assert.deepEqual(h.nightly.failed_steps, ["jobs step"]);
  assert.equal(h.nightly.headlines, 45);
  const jobs = h.steps.find((s) => s.id === "jobs")!;
  assert.equal(jobs.ok_in_last_run, false);
  assert.equal(jobs.last_ok_at, "2026-12-13T14:00:00.000Z");
  assert.equal(h.steps.find((s) => s.id === "news")!.last_ok_at, "2026-12-15T03:40:00.000Z");
  assert.equal(h.hidden_review.pending_count, 2, "every pending-review reason is counted");
  assert.equal(h.hidden_review.origin_not_confirmed.count, 1);
  assert.deepEqual(h.hidden_review.origin_not_confirmed.items, [{
    name: "ShopperAI", slug: "shopperai", added_at: "2026-12-15T03:10:00Z",
    source_url: "https://www.calcalistech.com/ctechnews/article/abc", searched_at: "2026-12-15T03:12:00.000Z",
  }]);
  const text = JSON.stringify(h);
  assert.ok(!/@|token|secret|turso|gemini|key=/i.test(text), "no addresses, keys or settings");
});
