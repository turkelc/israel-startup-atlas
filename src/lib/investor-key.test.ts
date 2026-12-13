import { test } from "node:test";
import assert from "node:assert/strict";
import { investorKey, investorDisplayName, INVESTOR_DISPLAY_NAMES } from "./investor-key";

const same = (a: string, b: string) => assert.equal(investorKey(a), investorKey(b), `${a} = ${b}`);
const apart = (a: string, b: string) => assert.notEqual(investorKey(a), investorKey(b), `${a} != ${b}`);

test("merges name variants of one firm", () => {
  same("Bessemer", "Bessemer Venture Partners LP");
  same("Glilot Capital Partners", "Glilot Capital Partners Ltd.");
  same("Entrée Capital", "Entree Capital");
  same("NfX", "NFX Ventures");
  same("Citi", "Citi Ventures Inc.");
  same("Salesforce", "Salesforce Ventures");
});

test("keeps different firms that share a key apart", () => {
  apart("ION", "ION Group");
  apart("Bain Capital", "Bain Capital Ventures");
  apart("Sorenson Capital", "Sorenson Ventures");
  apart("Maverick Capital", "Maverick Ventures");
  apart("Valor", "Valor Equity Partners");
  apart("Garage", "The Garage");
  apart("Union", "Union Group");
  apart("Valley Capital Partners", "Valley Ventures");
  apart("Kingfisher Investment", "Kingfisher Equity Partners");
  apart("More VC", "More Capital");
  apart("Fusion", "Fusion Fund");
});

test("kept-apart firms still merge their legal-suffix variants", () => {
  same("Bain Capital Ventures", "Bain Capital Ventures LLC");
  same("Valor Equity Partners", "Valor Equity Partners, L.P.");
});

test("each display name has the key it is listed under", () => {
  for (const [key, name] of Object.entries(INVESTOR_DISPLAY_NAMES)) assert.equal(investorKey(name), key, name);
});

test("display name: proper spelling and venture arm", () => {
  assert.equal(investorDisplayName("NfX"), "NFX");
  assert.equal(investorDisplayName("Citi"), "Citi Ventures");
  assert.equal(investorDisplayName("Salesforce"), "Salesforce Ventures");
  assert.equal(investorDisplayName("Aleph VC"), "Aleph VC");
});
