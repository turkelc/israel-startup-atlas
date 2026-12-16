/** The site address (NEXT_PUBLIC_SITE_URL), canonical metadata and the vercel.app → custom domain redirect. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { DEFAULT_SITE_URL, LEGACY_HOST, legacyRedirects, pageMeta, siteUrl } from "./site";

test("one site address, from NEXT_PUBLIC_SITE_URL, https only", () => {
  assert.equal(DEFAULT_SITE_URL, "https://www.israelstartupatlas.com");
  assert.equal(siteUrl("https://www.israelstartupatlas.com/"), "https://www.israelstartupatlas.com");
  assert.equal(siteUrl(undefined), DEFAULT_SITE_URL);
  for (const bad of ["", "  ", "http://www.israelstartupatlas.com", "www.israelstartupatlas.com", "https://x.com/path", "javascript:alert(1)"]) {
    assert.equal(siteUrl(bad), DEFAULT_SITE_URL, bad);
  }
});

test("each page has its own canonical link and Open Graph URL", () => {
  assert.deepEqual(pageMeta("/companies/wiz").alternates, { canonical: "/companies/wiz" });
  assert.equal(pageMeta("/companies/wiz").openGraph.url, "/companies/wiz");
  assert.equal(pageMeta("/").openGraph.title, "Israel Startup Atlas", "the layout's Open Graph fields are kept");
});

test("vercel.app pages move to the site address; API routes, assets and other hosts stay", () => {
  assert.deepEqual(legacyRedirects(undefined), [], "off until NEXT_PUBLIC_SITE_URL is set");
  assert.deepEqual(legacyRedirects(""), []);
  assert.deepEqual(legacyRedirects(`https://${LEGACY_HOST}`), [], "never a redirect to itself");

  const [r] = legacyRedirects("https://www.israelstartupatlas.com");
  assert.equal(r.permanent, true, "308");
  assert.deepEqual(r.has, [{ type: "host", value: "israel-startup-atlas.vercel.app" }], "exactly the production vercel.app host, not previews");
  assert.equal(r.destination, "https://www.israelstartupatlas.com/:path");

  // The matcher Next.js uses for redirects.
  const match = getPathMatch(r.source, { removeUnnamedParams: true, strict: true });
  assert.deepEqual(match("/companies/wiz"), { path: "companies/wiz" });
  assert.deepEqual(match("/signals"), { path: "signals" });
  for (const p of ["/api/health", "/api/digest/weekly", "/api/logo", "/_next/static/chunks/a.js"]) assert.equal(match(p), false, p);
  const home = match("/");
  assert.ok(home && !home.path, "the home page matches too (empty path)");
});
