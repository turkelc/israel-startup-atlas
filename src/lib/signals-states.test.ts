import { test } from "node:test";
import assert from "node:assert/strict";
import { coverageText, coverageWeighted, meetsCoverage, missingInputs, scoreState } from "./signals-states";

const v = (extra: Partial<{ score: number | null; tier: number | null; tierReason: string | null; coverage: number; coverageLabel: string }>) =>
  ({ score: 60, tier: null, tierReason: null, coverage: 1, coverageLabel: "Full data", ...extra });

test("distinct states instead of '–'", () => {
  assert.deepEqual(scoreState(v({ tier: 2 }), 0.75).kind, "tier");
  const below = scoreState(v({ score: 22.4, tierReason: "below tier 3" }), 0.75);
  assert.equal(below.kind, "no_tier");
  assert.equal(below.score, 22);
  assert.equal(below.text, "no tier");
  const cov = scoreState(v({ score: 72, coverage: 0.6, tierReason: "coverage below 0.75", coverageLabel: "Partial data (missing: International hiring)" }), 0.75);
  assert.equal(cov.kind, "no_tier_coverage");
  assert.equal(cov.text, "no tier – needs 75% data");
  assert.match(cov.title, /has 60%/);
  const na = scoreState(v({ score: null, coverage: 0.35, tierReason: "insufficient data", coverageLabel: "Partial data (missing: Hiring activity, Open executive roles)" }), 0.75);
  assert.equal(na.text, "n/a");
  assert.match(na.title, /Missing: Hiring activity, Open executive roles/);
  assert.match(scoreState(v({ score: null, coverage: 0, coverageLabel: "No data" }), 0.75).title, /no input has data/);
  assert.match(scoreState(v({ score: null, coverage: 0.4, coverageLabel: "Funding data only" }), 0.75).title, /only funding data/);
  for (const r of ["public", "acquired"]) {
    const s = scoreState(v({ score: 81, tierReason: r }), 0.75);
    assert.equal(s.kind, "not_eligible");
    assert.equal(s.text, "not eligible");
    assert.match(s.title, /score 81/);
  }
  assert.equal(scoreState(undefined, 0.75).text, "n/a");
});

test("growth has no tier: a score or n/a", () => {
  assert.equal(scoreState(v({ score: 94, coverage: 0.4, coverageLabel: "Funding data only" }), 0.75, false).kind, "score");
  assert.equal(scoreState(v({ score: null }), 0.75, false).kind, "na");
});

test("custom weights: a HiBob-like case (72, coverage too low) shows its reason", () => {
  const s = scoreState({ score: 72.3, tier: null, tierReason: "coverage below 0.75", coverage: 0.7, coverageLabel: "Partial data (missing: Ad-heavy business model)" }, 0.75);
  assert.equal(`${s.score} · ${s.text}`, "72 · no tier – needs 75% data");
});

test("coverage text, coverage-weighted sort and minimum filter", () => {
  assert.equal(coverageText(0.4), "40% data");
  assert.equal(coverageText(1), "100% data");
  assert.equal(coverageWeighted({ score: 94, coverage: 0.4 }), 94 * 0.4);
  assert.ok(coverageWeighted({ score: 60, coverage: 1 }) > coverageWeighted({ score: 94, coverage: 0.4 }));
  assert.equal(coverageWeighted({ score: null, coverage: 1 }), -1);
  assert.equal(meetsCoverage(0.75, 0.75), true);
  assert.equal(meetsCoverage(0.4, 0.6), false);
  assert.deepEqual(missingInputs("Partial data (missing: A, B)"), ["A", "B"]);
  assert.deepEqual(missingInputs("Full data"), []);
});
