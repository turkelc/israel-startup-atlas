/** ingestEvent merges duplicate rounds, on a temporary SQLite file (never data/il-finder.db, never Turso). */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ingest-dedupe-test-")), "test.db");

const ev = (over: Record<string, unknown>) => ({
  kind: "funding" as const, companyName: "Apptor", companyWebsite: "https://apptor.example", announcedDate: "2026-12-08",
  roundType: "Seed", amountUsd: 5_500_000, leadInvestors: [], otherInvestors: [], sourceUrl: "https://news.example/seed", ...over,
});

test("Apptor: the Seed part merges into the Pre-Seed + Seed round; Sett keeps two rounds", async () => {
  const { sqlite } = await import("@/db");
  assert.equal(sqlite.name, process.env.DATABASE_PATH);
  const { ingestEvent } = await import("./ingest");
  const rows = (slug: string) => sqlite.prepare("SELECT r.* FROM funding_rounds r JOIN companies c ON c.id = r.company_id WHERE c.slug = ? ORDER BY r.id").all(slug) as Record<string, unknown>[];

  await ingestEvent(ev({ roundType: "Pre-Seed + Seed", amountUsd: 7_000_000, sourceUrl: "https://news.example/combined", leadInvestors: ["Lead VC"] }));
  const r = await ingestEvent(ev({ leadInvestors: ["Other VC"] }));
  assert.equal(r.status, "merged");
  const a = rows("apptor");
  assert.equal(a.length, 1, "no second row");
  assert.equal(a[0].round_type, "Pre-Seed + Seed");
  assert.equal(a[0].amount_usd, 7_000_000);
  assert.deepEqual(JSON.parse(String(a[0].verify_sources)), ["https://news.example/seed"], "the second article is kept as a source");
  assert.match(String(a[0].notes), /Also reported as Seed \$5\.5M \(https:\/\/news\.example\/seed\)/);
  const inv = sqlite.prepare("SELECT count(*) n FROM round_investors WHERE round_id = ?").get(a[0].id as number) as { n: number };
  assert.equal(inv.n, 2, "investors from both reports");

  // The other order: the part first, then the combined round takes over the type and total.
  await ingestEvent(ev({ companyName: "Bettor", companyWebsite: "https://bettor.example" }));
  await ingestEvent(ev({ companyName: "Bettor", companyWebsite: "https://bettor.example", roundType: "Pre-Seed + Seed", amountUsd: 7_000_000, sourceUrl: "https://news.example/combined2" }));
  const b = rows("bettor");
  assert.equal(b.length, 1);
  assert.equal(b[0].round_type, "Pre-Seed + Seed");
  assert.equal(b[0].amount_usd, 7_000_000);
  assert.match(String(b[0].notes), /Also reported as Seed \$5\.5M/);

  await ingestEvent(ev({ companyName: "Sett", companyWebsite: "https://sett.example", roundType: "Seed", amountUsd: 12e6, announcedDate: "2025-05" }));
  await ingestEvent(ev({ companyName: "Sett", companyWebsite: "https://sett.example", roundType: "Series A", amountUsd: 15e6, announcedDate: "2025-05", sourceUrl: "https://news.example/a" }));
  assert.equal(rows("sett").length, 2);
});
