import { test } from "node:test";
import assert from "node:assert/strict";
import { isIsraelLocation, israelPlaceIn, fundingStage, FUNDING_STAGE_OPTIONS, ROUND_CATEGORIES, NO_FUNDING_DATA } from "./format";

test("Israeli places are recognized", () => {
  for (const l of ["Tel Aviv-Yafo, Israel", "Herzliya", "Kfar Yona", "Rosh HaAyin", "Petah Tikva, IL", "Israel / Remote", "Remote - Israel", "Be'er Sheva", "Jerusalem"]) {
    assert.equal(isIsraelLocation(l), true, l);
  }
});

test("US state IL and similar names are not Israel", () => {
  for (const l of ["Chicago, IL", "Springfield, IL, United States", "Milwaukee, WI / Chicago, IL", "Lodz, Poland", "London, UK", "Remote", "New York, NY"]) {
    assert.equal(isIsraelLocation(l), false, l);
  }
});

test("israelPlaceIn returns the place, Israel, or null", () => {
  assert.equal(israelPlaceIn("Office in Herzliya Pituach"), "Herzliya");
  assert.equal(israelPlaceIn("We are an Israeli company"), null);
  assert.equal(israelPlaceIn("Location: Israel"), "Israel");
  assert.equal(israelPlaceIn("Chicago, IL"), null);
});

test("funding stage: the latest round's category, or No funding data", () => {
  const cases: [string | null, string][] = [
    [null, NO_FUNDING_DATA],
    ["", NO_FUNDING_DATA],
    ["Pre-Seed", "Pre-Seed"],
    ["Seed", "Seed"],
    ["Seed extension", "Seed"],
    ["Pre-Seed + Seed", "Seed"],
    ["Seed + Series A", "Series A"],
    ["Series A extension", "Series A"],
    ["Series B", "Series B"],
    ["Series C extension", "Series C"],
    ["Series D", "Series D+"],
    ["Series I", "Series D+"],
    ["Growth", "Growth & Other"],
    ["Strategic", "Growth & Other"],
    ["Undisclosed", "Undisclosed"],
  ];
  for (const [type, stage] of cases) assert.equal(fundingStage(type), stage, String(type));
});

test("funding stage options: every category once, No funding data last", () => {
  assert.deepEqual(FUNDING_STAGE_OPTIONS, [...ROUND_CATEGORIES, NO_FUNDING_DATA]);
  assert.equal(new Set(FUNDING_STAGE_OPTIONS).size, FUNDING_STAGE_OPTIONS.length);
});
