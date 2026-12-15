/** Total funding is not a round. Ingest part on a temporary SQLite file (never data/il-finder.db, never Turso). */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isTotalAmount, namedRounds, separateTotal } from "./total-funding";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "total-funding-test-")), "test.db");

// Fixture: TechCrunch, 27 Oct 2025, https://techcrunch.com/2025/10/27/israeli-intelligence-vets-raise-20m-to-track-developer-buying-signals/
// (sentences quoted verbatim). The $20M is OnFire's total; the only round named is the $14M Series A.
const ONFIRE =
  "Onfire is now coming out of stealth with $20 million in funding, TechCrunch has learned exclusively. " +
  "This includes a fresh $14 million Series A co-led by Israeli VC firms Grove Ventures and TLV Partners. " +
  "IN Venture, the venture arm of Japan's Sumitomo Corporation, also participated, as did LeumiTech 77, a special fund marking Israel's 77th anniversary.";

const fig = (roundType: string | null, amountUsd: number | null) => ({ roundType, amountUsd, reportedTotalUsd: null, notes: null });

test("OnFire: a $20M 'Seed' that is the total becomes the $14M Series A named inside it", () => {
  assert.ok(isTotalAmount(ONFIRE, 20e6));
  assert.ok(!isTotalAmount(ONFIRE, 14e6), "the Series A amount is a round, not a total");
  assert.deepEqual(namedRounds(ONFIRE), [{ round: "Series A", amountUsd: 14e6 }]);
  const out = separateTotal(fig("Seed", 20e6), ONFIRE);
  assert.equal(out.changed, true);
  assert.equal(out.roundType, "Series A");
  assert.equal(out.amountUsd, 14e6);
  assert.equal(out.reportedTotalUsd, 20e6);
  assert.match(String(out.notes), /Source total: \$20M in funding, including this \$14M Series A/);
  // The correct extraction is left alone
  assert.equal(separateTotal(fig("Series A", 14e6), ONFIRE).changed, false);
});

test("Totals and rounds that must stay as they are", () => {
  const t = (s: string, round: string | null, amount: number) => separateTotal(fig(round, amount), s).changed;
  assert.ok(!t("Acme raises $30M Series B led by Big VC", "Series B", 30e6), "a plain round");
  assert.ok(!t("Acme raises $30M Series B, bringing its total funding to $50M", "Series B", 30e6), "the round, with a total beside it");
  assert.ok(!t("Acme emerges from stealth with $20M", "Seed", 20e6), "a total, but no round named: nothing to decide by rule");
  assert.ok(!t("Acme has raised $50M to date, including a $20M Series A and a $25M Series B", "Seed", 50e6), "several rounds named: not by rule");
  assert.ok(t("Acme has raised $25 million to date, including a Series A round of $18 million", "Series A", 25e6));
  assert.equal(separateTotal(fig(null, null), ONFIRE).changed, false);
});

test("OnFire through ingest: the total listed as a Seed merges into the stored Series A, no second round", async () => {
  const { sqlite } = await import("@/db");
  assert.equal(sqlite.name, process.env.DATABASE_PATH);
  const { ingestEvent } = await import("./ingest");
  const base = { kind: "funding" as const, companyName: "OnFire", companyWebsite: "https://onfire.example", announcedDate: "2025-10", leadInvestors: [], otherInvestors: [] };

  await ingestEvent({ ...base, roundType: "Series A", amountUsd: 14e6, sourceUrl: "https://news.example/a" });
  const f = separateTotal(fig("Seed", 20e6), ONFIRE);
  await ingestEvent({ ...base, roundType: f.roundType, amountUsd: f.amountUsd, reportedTotalUsd: f.reportedTotalUsd, notes: f.notes, sourceUrl: "https://news.example/total" });

  const rows = sqlite.prepare("SELECT r.* FROM funding_rounds r JOIN companies c ON c.id = r.company_id WHERE c.slug = 'onfire'").all() as Record<string, unknown>[];
  assert.equal(rows.length, 1, "one round");
  assert.equal(rows[0].round_type, "Series A");
  assert.equal(rows[0].amount_usd, 14e6);
  assert.equal(rows[0].reported_total_usd, 20e6);
  const c = sqlite.prepare("SELECT total_funding_usd, last_round_type FROM companies WHERE slug = 'onfire'").get() as Record<string, unknown>;
  assert.equal(c.total_funding_usd, 20e6, "the total still counts");
  assert.equal(c.last_round_type, "Series A");
});
