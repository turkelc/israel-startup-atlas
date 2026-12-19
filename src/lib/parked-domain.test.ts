/** Parked and for-sale domains are never stored as a company's website or logo. Pure rules, no network. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { isParkingHost, parkedReason } from "./parked-domain";

test("parking and marketplace hosts, including their subdomains", () => {
  assert.equal(isParkingHost("https://www.aftermarket.com/oversee.com"), true);
  assert.equal(isParkingHost("https://static.aftermarket.com/favicon.svg?v=2"), true);
  assert.equal(isParkingHost("https://nameagents.com/favicon.svg"), true);
  assert.equal(isParkingHost("https://sedo.com/search/details/?domain=x.com"), true);
  assert.equal(isParkingHost("https://act.security/"), false);
  assert.equal(isParkingHost("https://notsedo.com/"), false);
  assert.equal(isParkingHost("not a url"), false);
});

test("a site that redirects to a parking host, offers the domain for sale, or is served from one is parked", () => {
  // Redirect: the final URL after redirects is the marketplace.
  assert.match(parkedReason("https://www.afternic.com/forsale/oversee.com", "<title>Oversee</title>") ?? "", /redirects to afternic\.com/);
  // Same URL, for-sale page (oversee.com, December 2026).
  const oversee = `<html><head><title inertia>Oversee.com is for sale. Buy it today!</title>
    <link rel="icon" href="https://static.aftermarket.com/favicon.svg?v=2"></head><body>Aftermarket</body></html>`;
  assert.ok(parkedReason("https://oversee.com/", oversee));
  // Same URL, neutral title, but the page and its icon come from the marketplace (Act Security in December 2026).
  const lander = `<html><head><title>act.security</title><link rel="icon" href="https://nameagents.com/favicon.svg">
    <script src="https://nameagents.com/lander.js"></script></head><body></body></html>`;
  assert.match(parkedReason("https://act.security/", lander) ?? "", /nameagents\.com/);
});

test("a real company site is not parked", () => {
  const act = `<html><head><title>Act Security: Remove Excess Access Across Your Cloud</title>
    <link href="https://cdn.prod.website-files.com/6a5c/card.png" rel="icon"></head>
    <body>We are hiring. <a href="https://sedo.com/about">a page that links to a marketplace is fine</a></body></html>`;
  assert.equal(parkedReason("https://act.security/", act), null);
  assert.equal(parkedReason("https://example.com/", "<title>Domains for sale: how we buy them | Blog</title>"), null);
});

test("enrichment, logo lookup and the portfolio crawler all apply the guard", () => {
  const src = (f: string) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
  assert.match(src("./enrich.ts"), /if \(parkedReason\(page\.finalUrl, page\.html\)\) return null;/);
  assert.match(src("./logo.ts"), /parkedReason\(page\.finalUrl, page\.html\)\) return "";/);
  assert.match(src("./logo.ts"), /!isParkingHost\(declared\)/);
  assert.match(src("./portfolio.ts"), /const parked = parkedReason\(site\.finalUrl, site\.html\);/);
});
