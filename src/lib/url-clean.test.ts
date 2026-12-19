import { test } from "node:test";
import assert from "node:assert/strict";
import { stripTrackingParams as strip } from "./url-clean";

test("removes pms_ params and the email from the Upwind link", () => {
  assert.equal(
    strip(
      "https://www.upwind.io/careers/co/central-remote/75.272/commercial-account-executive-central/all?pms_record_id=recAuKcR9J6aIgbsK&pms_email=someone%40example.com&pms_log_id=bb5500b4-082b"
    ),
    "https://www.upwind.io/careers/co/central-remote/75.272/commercial-account-executive-central/all"
  );
});

test("removes utm_ params in any case, keeps functional ones in order", () => {
  assert.equal(
    strip("https://boards.greenhouse.io/acme/jobs/1?utm_source=li&gh_jid=123&UTM_Medium=x&team=careers"),
    "https://boards.greenhouse.io/acme/jobs/1?gh_jid=123&team=careers"
  );
});

test("removes any param whose value is an email, plain or encoded", () => {
  assert.equal(strip("https://x.com/job?id=7&r=jane.doe@mail.co.il"), "https://x.com/job?id=7");
  assert.equal(strip("https://x.com/job?id=7&r=jane.doe%40mail.co.il"), "https://x.com/job?id=7");
  assert.equal(strip("https://x.com/job?id=7&r=mailto%3Ajane%40mail.com"), "https://x.com/job?id=7");
});

test("keeps values with @ that are not emails", () => {
  assert.equal(strip("https://x.com/a?handle=@acme"), "https://x.com/a?handle=@acme");
  assert.equal(strip("https://x.com/a?team=r%26d@hq"), "https://x.com/a?team=r%26d@hq");
});

test("keeps bare keys and original encoding untouched", () => {
  const url = "https://www.nimbleway.com/open-position?ai-ecosystem-engineer&uid=D9.E66";
  assert.equal(strip(url), url);
  assert.equal(strip("https://x.com/j?q=a%20b&utm_id=1"), "https://x.com/j?q=a%20b");
});

test("leaves URLs without a query alone, keeps the fragment", () => {
  assert.equal(strip("https://jobs.lever.co/acme/abc"), "https://jobs.lever.co/acme/abc");
  assert.equal(strip("https://x.com/j?utm_source=a#apply"), "https://x.com/j#apply");
  assert.equal(strip("https://x.com/#/job?utm_source=a"), "https://x.com/#/job?utm_source=a");
});

test("drops empty segments and a dangling ?", () => {
  assert.equal(strip("https://x.com/j?&&gh_jid=5&"), "https://x.com/j?gh_jid=5");
  assert.equal(strip("https://x.com/j?"), "https://x.com/j");
});

test("does not throw on malformed encoding", () => {
  assert.equal(strip("https://x.com/j?a=%E0%A4%A&utm_x=1"), "https://x.com/j?a=%E0%A4%A");
});

test("removes the named tracking params (the operations sheet's list), keeps ids and look-alike names, keeps the order", () => {
  assert.equal(
    strip("https://www.upwind.io/careers/customer-success-manager-ca-266?ref=technadu.com"),
    "https://www.upwind.io/careers/customer-success-manager-ca-266"
  );
  assert.equal(
    strip("https://x.com/job?gclid=a&pos_title=be&FBCLID=b&pos_id=FF.049&Source=li&src=x&gh_src=y&lever-source=z&REF=q"),
    "https://x.com/job?pos_title=be&pos_id=FF.049",
    "any case; the other params stay in their order (no sorting)"
  );
  assert.equal(strip("https://x.com/job?gh_jid=7&referral=1&sourceid=2&srcset=3"), "https://x.com/job?gh_jid=7&referral=1&sourceid=2&srcset=3", "exact names only");
  assert.equal(strip("https://x.com/job?ref"), "https://x.com/job", "a bare key too");
});

test("job keys: the named params never change a key on their own; other params keep their order", async () => {
  const { jobKey } = await import("./job-history");
  const k = (applyUrl: string) => jobKey({ externalId: "web-1-abc", applyUrl, title: "Backend Engineer" });
  assert.equal(k("https://cycode.com/careers/position/?pos_title=backend-engineer&pos_id=FF.049&gh_src=li&ref=x"), k("https://cycode.com/careers/position/?pos_title=backend-engineer&pos_id=FF.049"));
  assert.notEqual(k("https://cycode.com/careers/position/?pos_id=FF.049&pos_title=backend-engineer"), k("https://cycode.com/careers/position/?pos_title=backend-engineer&pos_id=FF.049"), "not sorted: the stored order is the key's order, as before");
});
