import { test } from "node:test";
import assert from "node:assert/strict";
import { discoveryReviewReason, isPendingReview, isPlaceholderCompanyName, israeliEvidenceFound, PORTFOLIO_NO_EVIDENCE, portfolioIsraelEvidence } from "./company-guards";

test("placeholder names from news are caught", () => {
  for (const n of [
    "Israeli startup",
    "Stealth Startup",
    "Ofer Ben-Noon startup",
    "3 Israeli startups",
    "Unnamed Israeli blockchain startup",
    "Unnamed drone-detection startup",
    "Unnamed Startup",
    "an Israeli company",
    "Two Israeli startups",
    "U.S. aircraft maintenance business",
    "a German payments firm",
    "אירגיולר",
    "",
  ]) {
    assert.equal(isPlaceholderCompanyName(n), true, n);
  }
});

test("real company names are not placeholders", () => {
  for (const n of [
    "Wiz", "Cato Networks", "Next Insurance", "Stealthmole", "Unit 8200 Ventures", "Startup Nation Central",
    "Red Dot Company", "Next Venture", "VYBS", "Smart Shooter", "Israel Aerospace Industries", "Plnty",
    "monday.com", "eToro", "TAT Technologies", "ShopperAI", "Irregular", "Check Point Software", "Wix.com",
  ]) {
    assert.equal(isPlaceholderCompanyName(n), false, n);
  }
});

test("Israeli evidence must appear in the text and name Israel", () => {
  const t = "Tel Aviv-based Plnty raises pre-seed from Fiverr and Base44 founders";
  assert.equal(israeliEvidenceFound("Tel Aviv-based", t), true);
  assert.equal(israeliEvidenceFound("Israeli startup", t), false); // not in the text
  assert.equal(israeliEvidenceFound(null, t), false);
  // Oolka: the model's "evidence" does not state an Israeli link
  assert.equal(israeliEvidenceFound("Bengaluru-based", "Bengaluru-based Oolka raises $45M Series B"), false);
  assert.equal(israeliEvidenceFound("israeli cyber startup", "Israeli cyber startup Zafran raises $60M"), true);
});

test("discovery review reason", () => {
  const r = discoveryReviewReason(1, 240);
  assert.equal(r, "pending review: discovered from a job board (1 of 240 jobs in Israel)");
  assert.equal(isPendingReview(r), true);
  assert.equal(isPendingReview("not an Israeli company"), false);
  assert.equal(isPendingReview(null), false);
});

test("portfolio companies: visible only with site evidence or an Israel-only fund", () => {
  const israeliFund = { name: "Team8", israelOnly: 1 };
  const globalFund = { name: "Collider Ventures", israelOnly: 0 };
  assert.equal(portfolioIsraelEvidence("Tel Aviv on homepage", globalFund), "Tel Aviv on homepage");
  assert.equal(portfolioIsraelEvidence(null, israeliFund), "Israel-focused fund: Team8 portfolio");
  // RedStone in Collider's portfolio: no Israel on its site, fund not Israel-only -> hidden for review
  assert.equal(portfolioIsraelEvidence(null, globalFund), null);
  assert.equal(PORTFOLIO_NO_EVIDENCE, "pending review: portfolio company without Israel evidence");
  assert.equal(isPendingReview(PORTFOLIO_NO_EVIDENCE), true);
});
