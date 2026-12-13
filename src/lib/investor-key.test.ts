import { test } from "node:test";
import assert from "node:assert/strict";
import { investorKey, investorDisplayName, INVESTOR_DISPLAY_NAMES, classifyInvestor, aliasKey } from "./investor-key";

const same = (a: string, b: string) => assert.equal(investorKey(a), investorKey(b), `${a} = ${b}`);
const apart = (a: string, b: string) => assert.notEqual(investorKey(a), investorKey(b), `${a} != ${b}`);

test("merges name variants of one firm", () => {
  same("Bessemer", "Bessemer Venture Partners LP");
  same("Glilot Capital Partners", "Glilot Capital Partners Ltd.");
  same("Entrée Capital", "Entree Capital");
  same("NfX", "NFX Ventures");
});

test("merges legal-form, spacing and abbreviation variants", () => {
  same("Intel Capital", "Intel Capital Corp.");
  same("Nvidia", "Nvidia Corp.");
  same("83North", "83 North");
  same("40 North", "40North");
  same("Next47", "Next 47");
  same("Olive Tree Ventures", "OliveTree");
  same("Planven", "Planven Investments SA");
  same("GreatPoint Ventures", "GreatPoint Ventures (GPV)");
  same("Fidelity Management & Research Co.", "Fidelity Management & Research LLC");
});

test("never merges a company with its venture arm automatically", () => {
  apart("Salesforce", "Salesforce Ventures");
  apart("Citi", "Citi Ventures");
  apart("Dell", "Dell Technologies Capital");
  apart("Samsung Ventures", "Samsung Next");
  apart("Samsung", "Samsung Ventures");
  apart("Intel", "Intel Capital");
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
  apart("E-merge", "Emerge");
  apart("Vertex Ventures", "Vertex Ventures Holdings Pte. Ltd.");
});

test("kept-apart firms still merge their legal-suffix variants", () => {
  same("Bain Capital Ventures", "Bain Capital Ventures LLC");
  same("Valor Equity Partners", "Valor Equity Partners, L.P.");
});

test("each display name has the key it is listed under", () => {
  for (const [key, name] of Object.entries(INVESTOR_DISPLAY_NAMES)) assert.equal(investorKey(name), key, name);
});

test("display name: proper spelling only, never a venture arm", () => {
  assert.equal(investorDisplayName("NfX"), "NFX");
  assert.equal(investorDisplayName("Citi"), "Citi");
  assert.equal(investorDisplayName("Salesforce"), "Salesforce");
  assert.equal(investorDisplayName("Aleph VC"), "Aleph VC");
});

test("alias key is the plain name, without suffix stripping", () => {
  assert.equal(aliasKey("Samsung Venture Investments"), "samsung venture investments");
  assert.equal(aliasKey("AT&T"), "at and t");
  assert.notEqual(aliasKey("Salesforce"), aliasKey("Salesforce Ventures"));
});

test("classifyInvestor: firm words and known funds are VC", () => {
  assert.equal(classifyInvestor("Insight Partners"), "VC");
  assert.equal(classifyInvestor("Sequoia Capital"), "VC");
  assert.equal(classifyInvestor("Index Ventures"), "VC");
  assert.equal(classifyInvestor("Tiger Global"), "VC");
  assert.equal(classifyInvestor("Andreessen Horowitz"), "VC");
  assert.equal(classifyInvestor("Some Name", { trackedFund: true }), "VC");
});

test("classifyInvestor: corporates and their arms are Corporate VC", () => {
  assert.equal(classifyInvestor("Nvidia"), "Corporate VC");
  assert.equal(classifyInvestor("Intel Capital"), "Corporate VC");
  assert.equal(classifyInvestor("Salesforce Ventures"), "Corporate VC");
  assert.equal(classifyInvestor("Dell Technologies Capital"), "Corporate VC");
});

test("classifyInvestor: angel only when the name says so, otherwise Unclassified", () => {
  assert.equal(classifyInvestor("Gaingels"), "Unclassified");
  assert.equal(classifyInvestor("Jerusalem Angels"), "Angel / Syndicate");
  assert.equal(classifyInvestor("Cyber Club Syndicate"), "Angel / Syndicate");
  assert.equal(classifyInvestor("Assaf Rappaport"), "Unclassified");
  assert.equal(classifyInvestor("Yotam Segev"), "Unclassified");
});
