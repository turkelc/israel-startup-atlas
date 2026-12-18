/** Custom weights on /signals: browser rescoring matches the official scores, and every outside value is validated. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  MAX_EVENT_POINTS, MESSAGE_TYPE, SCORE_KEYS, cleanWeights, isPanelOrigin, parsePanelMessage, publishedWeights, queryParams, ranks, rescore, sameWeights,
  weightsFromQuery, weightsToQuery,
} from "./signals-custom";

/* eslint-disable @typescript-eslint/no-explicit-any */
const req = createRequire(import.meta.url);
const { fixture } = req("../../sheets/test/fixture.cjs");

function setup() {
  const { rules, batch } = fixture();
  const inputs: Record<string, any> = {};
  for (const c of batch.companies) inputs[String(c.company_id)] = JSON.parse(JSON.stringify(c.inputs)); // as stored: JSON round trip
  const b = { batchDate: batch.batch_date, jobsAsOf: batch.jobs_as_of };
  return { rules: JSON.parse(JSON.stringify(rules)), batch, inputs, b };
}

test("with the published weights, the browser rescoring equals the official scores for every company and score type", () => {
  const { rules, batch, inputs, b } = setup();
  assert.ok(batch.companies.length >= 7);
  for (const key of SCORE_KEYS) {
    const custom = rescore(inputs, rules, b, key, publishedWeights(rules, key));
    for (const c of batch.companies) {
      const off = c.scores[key];
      const got = custom.get(c.company_id)!;
      assert.deepEqual(
        got,
        { score: off.score, tier: off.tier ?? null, tierReason: off.tier_reason ?? null, coverage: off.coverage, coverageLabel: off.coverage_label, confidence: off.confidence },
        `${key} company ${c.company_id}`,
      );
    }
    // Same ranks as the official order.
    const name = (id: number) => batch.companies.find((c: any) => c.company_id === id).name;
    const official = ranks(batch.companies.map((c: any) => ({ id: c.company_id, name: c.name, score: c.scores[key].score })));
    const mine = ranks([...custom].map(([id, r]) => ({ id, name: name(id), score: r.score })));
    assert.deepEqual([...mine], [...official], key);
  }
});

test("custom weights change scores, tiers and order; weights are relative", () => {
  const { rules, inputs, b } = setup();
  const key = "gtm_cloud_infrastructure";
  const pub = publishedWeights(rules, key);
  const doubled = Object.fromEntries(Object.entries(pub).map(([k, v]) => [k, v * 2]));
  const a = rescore(inputs, rules, b, key, pub);
  const d = rescore(inputs, rules, b, key, doubled);
  for (const [id, r] of a) assert.equal(d.get(id)!.score, r.score, "scale invariant");
  const first = Object.keys(pub)[0];
  const only = Object.fromEntries(Object.keys(pub).map((k) => [k, k === first ? 100 : 0]));
  const o = rescore(inputs, rules, b, key, only);
  assert.ok([...o].some(([id, r]) => r.score !== a.get(id)!.score), "a different weighting changes some score");
});

test("panel messages: only a well-formed message for the live rules version is accepted", () => {
  const { rules } = setup();
  const v = rules.version;
  const w = publishedWeights(rules, "growth");
  const ok = { type: MESSAGE_TYPE, v: 1, action: "apply", score: "growth", rules_version: v, weights: w };
  assert.deepEqual(parsePanelMessage(ok, rules, v), { action: "apply", key: "growth", weights: w });
  assert.deepEqual(parsePanelMessage({ type: MESSAGE_TYPE, v: 1, action: "reset" }, rules, v), { action: "reset" });
  const bad: unknown[] = [
    null, "x", 1, [], {}, { ...ok, type: "other" }, { ...ok, v: 2 }, { ...ok, action: "delete" }, { ...ok, rules_version: "v0" },
    { ...ok, score: "nope" }, { ...ok, score: "__proto__" }, { ...ok, weights: null }, { ...ok, weights: [1, 2] },
    { ...ok, weights: { ...w, extra: 5 } }, { ...ok, weights: { ...w, funding: 101 } }, { ...ok, weights: { ...w, funding: -1 } },
    { ...ok, weights: { ...w, funding: 1.5 } }, { ...ok, weights: { ...w, funding: "40" } }, { ...ok, weights: { ...w, funding: NaN } },
    { ...ok, weights: Object.fromEntries(Object.keys(w).map((k) => [k, 0])) },
    { ...ok, weights: Object.fromEntries(Object.entries(w).slice(1)) }, // a group missing
  ];
  for (const m of bad) assert.equal(parsePanelMessage(m, rules, v), null, JSON.stringify(m));
});

test("only Apps Script sandbox origins are accepted", () => {
  assert.ok(isPanelOrigin("https://n-sawdou2ddb3zzdrufmzuuxg4jgi2qrz35mulwvq-0lu-script.googleusercontent.com"));
  for (const o of [
    "https://script.google.com", "http://n-abc-0lu-script.googleusercontent.com", "https://n-abc-0lu-script.googleusercontent.com.evil.com",
    "https://evil.com/n-abc-0lu-script.googleusercontent.com", "https://x.n-abc-0lu-script.googleusercontent.com", "null", "",
    "https://israel-startup-atlas.vercel.app", "https://www.israelstartupatlas.com",
  ]) assert.equal(isPanelOrigin(o), false, o);
});

test("URL weights: round trip, partial, and anything malformed ignored", () => {
  const { rules } = setup();
  const key = "gtm_recruitment";
  const w = publishedWeights(rules, key);
  const changed = { ...w, [Object.keys(w)[0]]: 77 };
  const q = new URLSearchParams(weightsToQuery(key, changed));
  assert.deepEqual(weightsFromQuery(q.get("score"), q.get("w"), rules), { key, weights: changed });
  const [first] = Object.keys(w);
  assert.deepEqual(weightsFromQuery(key, `${first}:5`, rules), { key, weights: { ...w, [first]: 5 } }, "missing groups keep the published weight");
  const invalid: [unknown, unknown][] = [
    [key, ""], [key, `${first}:5,${first}:6`], [key, `${first}:1000`], [key, `${first}:-1`], [key, "nope:5"], [key, `${first}:5;x`],
    ["growth", `${first}:5`], ["bad", `${first}:5`], [key, Array(30).fill(`${first}:5`).join(",")], [null, null], [key, 5],
    [key, Object.keys(w).map((k) => `${k}:0`).join(",")], // every weight zero
  ];
  for (const [sc, ww] of invalid) assert.equal(weightsFromQuery(sc, ww, rules), null, `${sc} ${ww}`);
  assert.deepEqual(queryParams("growth", "funding:40"), { score: "growth", w: "funding:40" });
  assert.equal(queryParams("growth", "<script>"), null);
  assert.equal(queryParams("x", "funding:40"), null);
});

test("cleanWeights and sameWeights", () => {
  const { rules } = setup();
  const w = publishedWeights(rules, "growth");
  assert.deepEqual(cleanWeights(rules, "growth", w), w);
  assert.equal(cleanWeights(rules, "growth", { ...w, ["constructor"]: 1 }), null);
  assert.ok(sameWeights(w, { ...w }));
  assert.equal(sameWeights(w, { ...w, funding: (w.funding ?? 0) + 1 }), false);
});

test("panel resize messages: whole pixel heights in range only", () => {
  const { rules } = setup();
  const v = rules.version;
  const m = (x: object) => parsePanelMessage({ type: MESSAGE_TYPE, v: 1, action: "resize", ...x }, rules, v);
  assert.deepEqual(m({ height: 210, viewport: 600 }), { action: "resize", height: 210, viewport: 600 });
  for (const bad of [{}, { height: 210 }, { height: 10, viewport: 600 }, { height: 99999, viewport: 600 }, { height: 210.5, viewport: 600 }, { height: "210", viewport: 600 }, { height: 210, viewport: -1 }]) {
    assert.equal(m(bad), null, JSON.stringify(bad));
  }
});

test("event weights are capped at 30 points: a shared link or a panel message above 30 is clamped, not rejected", () => {
  const { rules, inputs, b } = setup();
  assert.equal(MAX_EVENT_POINTS, 30);
  const pub = publishedWeights(rules, "growth");
  // A shared link.
  assert.deepEqual(weightsFromQuery("growth", "ev_layoff:45", rules), { key: "growth", weights: { ...pub, ev_layoff: 30 } });
  assert.deepEqual(weightsFromQuery("growth", "ev_layoff:999,funding:50", rules), { key: "growth", weights: { ...pub, ev_layoff: 30, funding: 50 } });
  assert.deepEqual(weightsFromQuery("growth", "ev_layoff:30", rules)?.weights.ev_layoff, 30, "30 itself is allowed");
  assert.deepEqual(weightsFromQuery("growth", "ev_layoff:12", rules)?.weights.ev_layoff, 12);
  assert.equal(weightsFromQuery("growth", "funding:101", rules), null, "a weighted signal above 100 is still rejected");
  assert.equal(weightsFromQuery("growth", "ev_layoff:-1", rules), null);
  // A panel message.
  const msg = (weights: object) => parsePanelMessage({ type: MESSAGE_TYPE, v: 1, action: "apply", score: "gtm_recruitment", rules_version: rules.version, weights }, rules, rules.version);
  const rec = publishedWeights(rules, "gtm_recruitment");
  assert.deepEqual(msg({ ...rec, ev_hiring_plan: 80 }), { action: "apply", key: "gtm_recruitment", weights: { ...rec, ev_hiring_plan: 30 } });
  assert.equal(msg({ ...rec, ev_hiring_plan: 30.5 }), null, "whole numbers only");
  // Rescoring never uses more than 30 points, even if a weight above 30 reaches it directly.
  const at30 = rescore(inputs, rules, b, "growth", { ...pub, ev_layoff: 30 });
  const at90 = rescore(inputs, rules, b, "growth", { ...pub, ev_layoff: 90 });
  for (const [id, r] of at30) assert.equal(at90.get(id)!.score, r.score);
});
