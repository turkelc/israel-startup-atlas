import { test } from "node:test";
import assert from "node:assert/strict";
import { combinedStages, daysApart, roundLabel, sameRound } from "./round-dedupe";

const r = (roundType: string | null, announcedDate: string, amountUsd: number | null) => ({ roundType, announcedDate, amountUsd });

test("Apptor: a Seed reported separately from the Pre-Seed + Seed it belongs to is the same round", () => {
  const whole = r("Pre-Seed + Seed", "2026-12-08", 7_000_000);
  const part = r("Seed", "2026-12-08", 5_500_000);
  assert.ok(sameRound(whole, part) && sameRound(part, whole));
  assert.deepEqual(combinedStages("Pre-Seed and Seed"), ["pre-seed", "seed"]);
  assert.ok(!sameRound(whole, r("Seed", "2026-12-08", 9_000_000)), "a part cannot be larger than the whole");
  assert.ok(!sameRound(whole, r("Series A", "2026-12-08", 5_500_000)), "a stage that is not in the combined round");
  assert.equal(roundLabel(part), "Seed $5.5M");
});

test("Sett: different stages announced together stay two rounds", () => {
  assert.ok(!sameRound(r("Seed", "2025-05", 12_000_000), r("Series A", "2025-05", 15_000_000)));
  assert.ok(!sameRound(r("Seed", "2025-05", null), r("Series A", "2025-05", 15_000_000)));
});

test("window and amounts: 14 days, 10%, a missing amount, the earlier same-amount rule", () => {
  assert.equal(daysApart("2026-12-01", "2026-12-15"), 14);
  assert.equal(daysApart("2026-12", "2026-12-20"), 0, "a month-only date covers its month");
  assert.ok(sameRound(r("Series B", "2026-12-01", 40e6), r("Series B", "2026-12-15", 43e6)));
  assert.ok(!sameRound(r("Series B", "2026-12-01", 40e6), r("Series B", "2026-12-16", 43e6)), "15 days and 7% apart");
  assert.ok(!sameRound(r("Seed", "2026-12-01", 5e6), r("Seed", "2026-12-10", 7e6)), "same stage, 29% apart: not merged (the release QA flags it)");
  assert.ok(sameRound(r("Seed", "2026-12-01", null), r("Seed", "2026-12-10", 7e6)));
  assert.ok(sameRound(r("Undisclosed", "2026-12-01", 34e6), r("Series A", "2026-12-03", 34e6)));
  assert.ok(sameRound(r("Series B", "2026-11-05", 40e6), r("Series B", "2026-12-20", 41e6)), "same amount a month apart (earlier rule)");
  assert.ok(!sameRound(r("Seed", "2026-11-05", 40e6), r("Series B", "2026-12-20", 40e6)), "but not across stages");
});
