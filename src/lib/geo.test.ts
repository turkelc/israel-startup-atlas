import { test } from "node:test";
import assert from "node:assert/strict";
import { jobCountry } from "./geo";

test("jobCountry: one named country gives its ISO code", () => {
  const cases: [string, string][] = [
    ["Tel Aviv, Israel", "IL"],
    ["Tel Aviv-Yafo, il", "IL"],
    ["Petah Tikva, IL", "IL"],
    ["Herzliya", "IL"],
    ["New York, NY", "US"],
    ["Chicago, IL", "US"],
    ["Springfield, IL, United States", "US"],
    ["1616 Camden Rd Charlotte, NC 28203", "US"],
    ["New York, NY or Los Angeles, CA", "US"],
    ["Dallas, us", "US"],
    ["United States - Remote", "US"],
    ["East Coast, United States", "US"],
    ["California", "US"],
    ["London, UK", "GB"],
    ["Belfast, Northern Ireland", "GB"],
    ["Dublin, Ireland", "IE"],
    ["Berlin, Berlin, Germany", "DE"],
    ["Zürich, ch", "CH"],
    ["Singapore, sg", "SG"],
    ["Gurugram, India", "IN"],
    ["Pune, Maharashtra", "IN"],
    ["Remote - Brazil", "BR"],
    ["Toronto", "CA"],
    ["Bangkok, Thailand", "TH"],
    ["Las Vegas", "US"],
  ];
  for (const [loc, code] of cases) assert.equal(jobCountry(loc), code, loc);
});

test("jobCountry: no country, regions, several countries and Unspecified give null", () => {
  for (const loc of ["Remote", "Unspecified", "", "EMEA", "West Coast", "Frankfurt or London", "Remote (United States | Canada)", "Europe"]) {
    assert.equal(jobCountry(loc), null, loc);
  }
  assert.equal(jobCountry(null), null);
});

test("jobCountry: New Mexico is a US state, not Mexico", () => {
  assert.equal(jobCountry("Albuquerque, New Mexico"), "US");
  assert.equal(jobCountry("Mexico City"), "MX");
});
