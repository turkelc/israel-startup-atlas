/** Roundup sources. Ingest part on a temporary SQLite file (never data/il-finder.db, never Turso). */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isRoundupSource, promoteAnnouncement, roundupLabel } from "./roundup";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "roundup-test-")), "test.db");

const LIST = "https://www.calcalistech.com/ctechnews/article/rq8lzbs4c";
const EXITS = "https://www.calcalistech.com/ctechnews/article/rkzb4e24bl";

test("Known CTech lists are roundups, with honest labels", () => {
  assert.ok(isRoundupSource(LIST) && isRoundupSource(LIST + "/") && isRoundupSource(LIST + "?utm=x"));
  assert.equal(roundupLabel(LIST), "CTech 2026 funding list");
  assert.equal(roundupLabel(EXITS), "CTech 2026 exits list");
  assert.equal(roundupLabel("https://techcrunch.com/2025/10/27/x/"), null);
  assert.ok(!isRoundupSource("https://news.example/one", 2));
  assert.ok(isRoundupSource("https://news.example/list", 3), "any article citing 3+ companies");
});

test("The announcement becomes the main source; the roundup stays a source; nothing is lost", () => {
  const p = promoteAnnouncement(LIST, ["https://news.example/a", "https://news.example/b"]);
  assert.deepEqual(p, { sourceUrl: "https://news.example/a", others: ["https://news.example/b", LIST], changed: true });
  assert.equal(promoteAnnouncement(LIST, []).changed, false, "roundup only: kept as it is");
  assert.equal(promoteAnnouncement("https://news.example/a", [LIST]).changed, false, "a roundup never replaces an announcement");
  // Idempotent: a second pass changes nothing
  assert.equal(promoteAnnouncement(p.sourceUrl, p.others).changed, false);
});

test("Ingest: a news article merging into a roundup-sourced round becomes its main source", async () => {
  const { sqlite } = await import("@/db");
  assert.equal(sqlite.name, process.env.DATABASE_PATH);
  const { ingestEvent } = await import("./ingest");
  const ev = (over: Record<string, unknown>) => ({
    kind: "funding" as const, companyName: "Apptor", companyWebsite: "https://apptor.example", announcedDate: "2026-12-08",
    roundType: "Pre-Seed + Seed", amountUsd: 7e6, leadInvestors: [], otherInvestors: [], sourceUrl: LIST, ...over,
  });
  const row = (slug: string) =>
    sqlite.prepare("SELECT r.source_url, r.verify_sources, r.notes FROM funding_rounds r JOIN companies c ON c.id = r.company_id WHERE c.slug = ?").all(slug) as {
      source_url: string; verify_sources: string; notes: string;
    }[];

  await ingestEvent(ev({}));
  await ingestEvent(ev({ roundType: "Seed", amountUsd: 5.5e6, sourceUrl: "https://news.example/apptor" }));
  const a = row("apptor");
  assert.equal(a.length, 1);
  assert.equal(a[0].source_url, "https://news.example/apptor");
  assert.deepEqual(JSON.parse(a[0].verify_sources), [LIST]);
  assert.match(a[0].notes, /Also reported as Seed \$5\.5M/);

  // The other order: an announcement first, then the list. The announcement stays the main source.
  await ingestEvent(ev({ companyName: "Bettor", companyWebsite: "https://bettor.example", sourceUrl: "https://news.example/bettor" }));
  await ingestEvent(ev({ companyName: "Bettor", companyWebsite: "https://bettor.example" }));
  const b = row("bettor");
  assert.equal(b[0].source_url, "https://news.example/bettor");
  assert.deepEqual(JSON.parse(b[0].verify_sources), [LIST]);
});
