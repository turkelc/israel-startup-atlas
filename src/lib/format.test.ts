import { test } from "node:test";
import assert from "node:assert/strict";
import { isIsraelLocation, israelPlaceIn } from "./format";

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
