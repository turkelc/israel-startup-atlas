// Growth Signals core: the morning health check (health.js).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const A = require("../src/core/health.js");

const NOW = Date.parse("2026-12-16T06:00:00Z"); // 08:00 in Israel
const ALL = ["nightlyDispatch", "morningHealthCheck", "dailyRefresh", "weeklyReportTrigger", "onDigestSubscribe"];
const OK_CTX = { handlers: ALL, tokenSet: true, lastDispatch: { at: "2026-12-16T01:00:00Z", ok: true, code: 204 } };

function health(over) {
  return Object.assign({
    schema_version: 1,
    nightly: { last_run_at: "2026-12-16T03:30:00Z", last_success_at: "2026-12-16T03:30:00Z", failed_steps: [], headlines: 45, candidates: 21, events: 3, new_companies: 1 },
    hidden_review: { pending_count: 4, origin_not_confirmed: { count: 0, items: [] } },
  }, over);
}
const nightly = (over) => health({ nightly: Object.assign({}, health().nightly, over) });

test("a good night: no problem, no mail", () => {
  const p = A.problems(health(), NOW, OK_CTX);
  assert.deepEqual(p, []);
  assert.equal(A.shouldMail(p, []), false);
});

test("problems: stale or failed nightly, unreadable health, missing triggers, token and dispatch", () => {
  assert.match(A.problems(null, NOW, OK_CTX)[0], /could not be read/);
  assert.match(A.problems(health({ schema_version: 2 }), NOW, OK_CTX)[0], /could not be read/, "an unknown answer is not trusted");
  assert.match(A.problems(nightly({ last_run_at: "2026-12-15T03:00:00Z", last_success_at: "2026-12-15T03:00:00Z" }), NOW, OK_CTX)[0], /No nightly run finished in the last 26 hours/);
  assert.deepEqual(A.problems(nightly({ last_run_at: "2026-12-15T05:00:00Z", last_success_at: "2026-12-15T05:00:00Z" }), NOW, OK_CTX), [], "25 hours is fine");
  assert.match(A.problems(nightly({ last_run_at: null, last_success_at: null }), NOW, OK_CTX)[0], /No nightly run is recorded/);
  assert.deepEqual(A.problems(nightly({ failed_steps: ["jobs", "deals from news"], last_success_at: "2026-12-14T03:00:00Z" }), NOW, OK_CTX),
    ["Steps failed in the last nightly run: jobs, deals from news."]);
  assert.deepEqual(A.problems(nightly({ last_success_at: "2026-12-14T03:00:00Z" }), NOW, OK_CTX),
    ["No fully successful nightly run in the last 26 hours."]);
  const noTriggers = A.problems(health(), NOW, Object.assign({}, OK_CTX, { handlers: ["nightlyDispatch", "morningHealthCheck"] }));
  assert.deepEqual(noTriggers, [
    "Trigger not installed: Daily refresh (07:00). Run Growth Signals → Admin → Install all triggers.",
    "Trigger not installed: Weekly report (Mondays 09:00). Run Growth Signals → Admin → Install all triggers.",
  ]);
  assert.match(A.problems(health(), NOW, Object.assign({}, OK_CTX, { tokenSet: false }))[0], /GITHUB_DISPATCH_TOKEN is not set/);
  const bad = A.problems(health(), NOW, Object.assign({}, OK_CTX, { lastDispatch: { at: "2026-12-16T01:00:00Z", ok: false, code: 401 } }));
  assert.match(bad[0], /HTTP 401\)\. The token may have expired/);
  assert.deepEqual(A.problems(health(), NOW, Object.assign({}, OK_CTX, { lastDispatch: { at: "2026-12-10T01:00:00Z", ok: false, code: 401 } })), [], "an old failure is history");
});

test("hidden companies: mailed once when new, listed with their source; a quiet morning stays quiet", () => {
  const items = [
    { name: "ShopperAI", slug: "shopperai", added_at: "2026-12-15T03:10:00Z", source_url: "https://www.calcalistech.com/a", searched_at: "2026-12-15T03:12:00Z" },
    { name: "Newco", slug: "newco", added_at: "2026-12-16T03:10:00Z", source_url: null, searched_at: null },
  ];
  const h = health({ hidden_review: { pending_count: 6, origin_not_confirmed: { count: 2, items: items } } });
  const fresh = A.newHidden(A.hiddenItems(h), ["shopperai"]);
  assert.deepEqual(fresh.map((i) => i.slug), ["newco"]);
  assert.equal(A.shouldMail([], fresh), true);
  assert.equal(A.shouldMail([], A.newHidden(items, ["shopperai", "newco"])), false, "already reported: no mail");
  const m = A.mailText([], h, fresh);
  assert.equal(m.subject, "Atlas health: 1 new hidden company to review");
  assert.match(m.body, /Hidden until their Israeli origin is confirmed \(2\), 1 new since the last mail:/);
  assert.match(m.body, /- ShopperAI \(added 2026-12-15\), searched 2026-12-15: no source found\n {2}https:\/\/www\.calcalistech\.com\/a/);
  assert.match(m.body, /- Newco \(added 2026-12-16\), not searched yet/);
  assert.match(m.body, /New headlines: 45, candidates: 21, deal events: 3, new companies: 1\./);
  const withProblem = A.mailText(["Steps failed in the last nightly run: jobs."], h, []);
  assert.equal(withProblem.subject, "Atlas health: 1 problem");
  assert.match(withProblem.body, /^Something needs a look:\n- Steps failed/);
  assert.match(A.weeklyHiddenText(h), /Hidden new companies, Israeli origin not confirmed \(2\):\n- ShopperAI/);
  assert.equal(A.weeklyHiddenText(health()), "");
});

test("dispatch: the nightly workflow on main, the token only in the Authorization header", () => {
  const r = A.dispatchRequest("github_pat_TEST", undefined);
  assert.equal(r.url, "https://api.github.com/repos/turkelc/israel-startup-atlas/actions/workflows/nightly.yml/dispatches");
  assert.equal(r.options.method, "post");
  assert.deepEqual(JSON.parse(r.options.payload), { ref: "main" });
  assert.equal(r.options.headers.Authorization, "Bearer github_pat_TEST");
  assert.ok(!r.url.includes("github_pat") && !r.options.payload.includes("github_pat"));
  assert.deepEqual(A.REQUIRED_TRIGGERS.map((t) => t.handler), ["nightlyDispatch", "morningHealthCheck", "dailyRefresh", "weeklyReportTrigger"]);
});
