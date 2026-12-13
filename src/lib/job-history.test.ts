import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  jobKey, normalizeJobUrl, planHistoryUpdate, syncOutcome, NO_HOLD,
  type HistoryRow, type HoldState, type PlanInput, type SeenJob,
} from "./job-history";
import { JOB_ARCHIVE_DDL } from "../db/job-archive-ddl";

const seenJob = (key: string, source = "greenhouse", extra: Partial<SeenJob> = {}): SeenJob => ({
  source, jobKey: key, externalId: key.replace(/^id:/, ""), title: `Job ${key}`, department: null, location: "Tel Aviv",
  country: "IL", isIsrael: 1, applyUrl: `https://x.com/${key}`, postedAt: null, firstSeenAt: "2026-12-01T00:00:00Z", ...extra,
});
const row = (id: number, key: string, source = "greenhouse", extra: Partial<HistoryRow> = {}): HistoryRow => {
  const j = seenJob(key, source);
  return { id, source, jobKey: key, externalId: j.externalId, title: j.title, department: null, location: j.location,
    country: j.country, isIsrael: 1, applyUrl: j.applyUrl, postedAt: null, missedSyncs: 0, closedAt: null, ...extra };
};
const plan = (p: Partial<PlanInput>) =>
  planHistoryUpdate({ outcome: "ok", source: "greenhouse", seen: [], history: [], hold: NO_HOLD, confirmationsNeeded: 2, ...p });
const keys = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `id:${from + i}`);

// ---- keys --------------------------------------------------------------------------------------------------

test("normalizeJobUrl: tracking params stripped, scheme and host lowercased, path and query case kept", () => {
  assert.equal(
    normalizeJobUrl("HTTPS://Careers.Example.COM/Jobs/Senior-Engineer/?gh_jid=AbC&utm_source=x#apply"),
    "https://careers.example.com/Jobs/Senior-Engineer?gh_jid=AbC"
  );
  assert.equal(normalizeJobUrl("https://x.com/a/b/"), "https://x.com/a/b");
  assert.notEqual(normalizeJobUrl("https://x.com/Job?id=A"), normalizeJobUrl("https://x.com/job?id=a"));
});

test("jobKey: ATS ids as they are; scraped jobs keyed by URL + title, not by list position", () => {
  assert.equal(jobKey({ externalId: "4057", applyUrl: "https://a", title: "X" }), "id:4057");
  const a = jobKey({ externalId: "web-3-aHR0cHM6Ly93d3cu", applyUrl: "https://Acme.com/careers/dev?utm_medium=y", title: "Senior  Dev" });
  const b = jobKey({ externalId: "web-7-aHR0cHM6Ly93d3cu", applyUrl: "https://acme.com/careers/dev/", title: "senior dev" });
  assert.equal(a, b, "a reordered page and tracking params give the same key");
  assert.match(a, /^u:[0-9a-f]{40}$/);
  const c = jobKey({ externalId: "web-7-aHR0cHM6Ly93d3cu", applyUrl: "https://acme.com/careers/Dev", title: "senior dev" });
  assert.notEqual(a, c, "the path is case-sensitive");
  assert.match(jobKey({ externalId: "comeet-link-0-abc", applyUrl: "https://c.com/j/1", title: "QA" }), /^u:/);
  assert.match(jobKey({ externalId: "jsonld-aHR0cHM6Ly9", applyUrl: "https://c.com/j/2", title: "QA" }), /^u:/);
});

// ---- outcomes ----------------------------------------------------------------------------------------------

test("syncOutcome: ok, confirmed zero, failed, no source", () => {
  assert.equal(syncOutcome({ jobsFound: 3, apiCalled: true, apiFailed: false }), "ok");
  assert.equal(syncOutcome({ jobsFound: 2, apiCalled: true, apiFailed: true }), "ok"); // fallback found jobs
  assert.equal(syncOutcome({ jobsFound: 0, apiCalled: true, apiFailed: false }), "empty");
  assert.equal(syncOutcome({ jobsFound: 0, apiCalled: true, apiFailed: true }), "failed");
  assert.equal(syncOutcome({ jobsFound: 0, apiCalled: false, apiFailed: false }), "no_source");
});

test("failed and no_source refreshes change no history", () => {
  for (const outcome of ["failed", "no_source"] as const) {
    const p = plan({ outcome, history: [row(1, "id:1")] });
    assert.equal(p.touchesHistory, false);
    assert.deepEqual([p.inserts, p.seenIds, p.missedIds, p.closeIds, p.reopenIds], [[], [], [], [], []]);
  }
});

// ---- opening, closing, reopening ---------------------------------------------------------------------------

test("new jobs are inserted, seen jobs touched, a missing ATS job closes after 1 miss", () => {
  const p = plan({ seen: [seenJob("id:1"), seenJob("id:3")], history: [row(1, "id:1"), row(2, "id:2")] });
  assert.deepEqual(p.inserts.map((j) => j.jobKey), ["id:3"]);
  assert.deepEqual(p.seenIds, [1]);
  assert.deepEqual(p.closeIds, [2]);
  assert.deepEqual(p.missedIds, []);
});

test("a scraped job needs 2 misses before it closes", () => {
  const h = [row(1, "u:aaa", "web"), row(2, "u:bbb", "web")];
  const first = plan({ source: "web", seen: [seenJob("u:aaa", "web")], history: h });
  assert.deepEqual(first.missedIds, [2]);
  assert.deepEqual(first.closeIds, []);
  const second = plan({ source: "web", seen: [seenJob("u:aaa", "web")], history: [h[0], { ...h[1], missedSyncs: 1 }] });
  assert.deepEqual(second.closeIds, [2]);
});

test("empty from the ATS (confirmed zero) closes its open jobs when below the guard size", () => {
  const p = plan({ outcome: "empty", seen: [], history: [row(1, "id:1"), row(2, "id:2")] });
  assert.equal(p.touchesHistory, true);
  assert.deepEqual(p.closeIds.sort(), [1, 2]);
});

test("a web fallback never closes jobs that came from the ATS", () => {
  const history = keys(3).map((k, i) => row(i + 1, k, "greenhouse"));
  const p = plan({ source: "web", seen: [seenJob("u:zzz", "web")], history });
  assert.deepEqual(p.closeIds, []);
  assert.deepEqual(p.missedIds, []);
  assert.deepEqual(p.inserts.map((j) => j.source), ["web"]);
});

test("a closed job seen again is reopened and keeps its row", () => {
  const p = plan({ seen: [seenJob("id:1", "greenhouse", { title: "Renamed" })], history: [row(1, "id:1", "greenhouse", { closedAt: "2026-12-05T00:00:00Z", missedSyncs: 1 })] });
  assert.deepEqual(p.reopenIds, [1]);
  assert.deepEqual(p.inserts, []);
  assert.deepEqual(p.changed, [{ id: 1, fields: { title: "Renamed" } }]);
});

// ---- closure guard -----------------------------------------------------------------------------------------

test("closure guard: a drop below half holds, the same set N times closes, a different set restarts", () => {
  const history = keys(20).map((k, i) => row(i + 1, k));
  const small = keys(4).map((k) => seenJob(k));

  const first = plan({ seen: small, history });
  assert.deepEqual(first.closeIds, []);
  assert.equal(first.missedIds.length, 16);
  assert.equal(first.hold.confirmations, 1);
  assert.match(first.note ?? "", /held \(1\/2\)/);

  const missedOnce = history.map((r, i) => (i >= 4 ? { ...r, missedSyncs: 1 } : r));
  const second = plan({ seen: small, history: missedOnce, hold: first.hold });
  assert.equal(second.closeIds.length, 16, "confirmed by the 2nd identical refresh");
  assert.deepEqual(second.hold, NO_HOLD);
  assert.equal(second.closeDetail, "drop confirmed after 2 refreshes");

  const other = keys(4, 5).map((k) => seenJob(k)); // a different smaller set
  const restarted = plan({ seen: other, history: missedOnce, hold: first.hold });
  assert.deepEqual(restarted.closeIds, []);
  assert.equal(restarted.hold.confirmations, 1);
});

test("closure guard: N is configurable, and a normal refresh clears the hold", () => {
  const history = keys(20).map((k, i) => row(i + 1, k));
  const small = keys(4).map((k) => seenJob(k));
  const hold: HoldState = plan({ seen: small, history, confirmationsNeeded: 3 }).hold;
  const missedOnce = history.map((r, i) => (i >= 4 ? { ...r, missedSyncs: 1 } : r));
  const second = plan({ seen: small, history: missedOnce, hold, confirmationsNeeded: 3 });
  assert.deepEqual(second.closeIds, [], "N = 3: two refreshes are not enough");
  assert.equal(second.hold.confirmations, 2);

  const normal = plan({ seen: keys(19).map((k) => seenJob(k)), history, hold });
  assert.deepEqual(normal.hold, NO_HOLD);
  assert.deepEqual(normal.closeIds, [20]);
});

test("closure guard does not apply below 10 open jobs", () => {
  const history = keys(9).map((k, i) => row(i + 1, k));
  const p = plan({ seen: [seenJob("id:1")], history });
  assert.equal(p.closeIds.length, 8);
});

test("confirmed zero on a large board is held like any other drop", () => {
  const history = keys(12).map((k, i) => row(i + 1, k));
  const p = plan({ outcome: "empty", seen: [], history });
  assert.deepEqual(p.closeIds, []);
  assert.equal(p.hold.confirmations, 1);
});

// ---- migration file ----------------------------------------------------------------------------------------

test("the Turso migration file matches the local DDL", () => {
  const file = fs.readFileSync("data/migrations/2026-12-13-job-archive/migrate.sql", "utf8");
  const strip = (s: string) => s.split("\n").filter((l) => !l.startsWith("--")).join("\n").replace(/\s+/g, " ").trim();
  assert.equal(strip(file), strip(JOB_ARCHIVE_DDL));
});
