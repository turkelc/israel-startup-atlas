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
    strip("https://boards.greenhouse.io/acme/jobs/1?utm_source=li&gh_jid=123&UTM_Medium=x&ref=careers"),
    "https://boards.greenhouse.io/acme/jobs/1?gh_jid=123&ref=careers"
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
