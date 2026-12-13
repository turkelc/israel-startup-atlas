import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeRoundType, sameRoundKind } from "./round-type";

const n = (t: string) => normalizeRoundType(t);

test("plain stages keep their label", () => {
  assert.deepEqual(n("series a"), { type: "Series A", original: null });
  assert.deepEqual(n("seed"), { type: "Seed", original: null });
  assert.deepEqual(n("Pre-seed"), { type: "Pre-Seed", original: null });
  assert.deepEqual(n("Series C extension"), { type: "Series C extension", original: null });
});

test("combined rounds have one spelling", () => {
  for (const t of ["Seed and Series A", "Seed + Series A", "Seed / Series A", "Seed & Series A", "seed and series a"]) {
    assert.equal(n(t).type, "Seed + Series A", t);
  }
  assert.equal(n("Pre-Seed and Seed").type, "Pre-Seed + Seed");
});

test("tranches map to their stage and keep the original", () => {
  assert.deepEqual(n("Series B2"), { type: "Series B", original: "Series B2" });
  assert.deepEqual(n("Series A-1"), { type: "Series A", original: "Series A-1" });
  assert.deepEqual(n("Series C (Expanded)"), { type: "Series C extension", original: "Series C (Expanded)" });
});

test("labels without a stage become Undisclosed, never a guessed stage", () => {
  for (const t of ["Venture", "Early stage vc", "Two rounds", "Equity + credit", "Extension", "Expanded round"]) {
    assert.deepEqual(n(t), { type: "Undisclosed", original: t }, t);
  }
  assert.deepEqual(n(""), { type: "Undisclosed", original: null });
});

test("normalizing is idempotent", () => {
  for (const t of ["Series B2", "Seed & Series A", "Venture", "series a", "Growth"]) {
    const once = n(t).type;
    assert.equal(n(once).type, once, t);
  }
});

test("sameRoundKind", () => {
  assert.equal(sameRoundKind("Seed", "Series A"), false);
  assert.equal(sameRoundKind("Series B", "Series B2"), true);
  assert.equal(sameRoundKind("Undisclosed", "Series A"), true);
});
