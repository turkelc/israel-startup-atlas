// Growth Signals core: the morning health check (health.js).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const A = require("../src/core/health.js");

const NOW = Date.parse("2026-12-16T07:00:00Z"); // 09:00 in Israel
const ALL = ["dispatchFull", "dispatchQuick", "dispatchQuick", "dispatchQuick", "morningHealthCheck", "dailyRefresh", "weeklyReportTrigger", "onDigestSubscribe"];
const OK_CTX = { handlers: ALL, tokenSet: true, dispatches: { full: { at: "2026-12-16T01:00:00Z", ok: true, code: 204 }, quick: { at: "2026-12-16T05:00:00Z", ok: true, code: 204 } } };

const run = (at, over) => Object.assign({ last_run_at: at, last_success_at: at, failed_steps: [], headlines: 12, candidates: 5, events: 2, new_companies: 1 }, over);
function health(over) {
  return Object.assign({
    schema_version: 1,
    runs: { quick: run("2026-12-16T05:20:00Z"), full: run("2026-12-16T01:30:00Z") },
    hidden_review: { pending_count: 4, origin_not_confirmed: { count: 0, items: [] }, foreign_per_source: { count: 0, items: [] } },
  }, over);
}
const withRuns = (quick, full) => health({ runs: { quick: Object.assign(run("2026-12-16T05:20:00Z"), quick), full: Object.assign(run("2026-12-16T01:30:00Z"), full) } });

test("a good morning: no problem, no mail", () => {
  const p = A.problems(health(), NOW, OK_CTX);
  assert.deepEqual(p, []);
  assert.equal(A.shouldMail(p, []), false);
});

test("quick must have succeeded in the last 8 hours, full in the last 26", () => {
  assert.deepEqual(A.MAX_AGE_HOURS, { quick: 8, full: 26 });
  assert.deepEqual(A.problems(withRuns({ last_run_at: "2026-12-15T17:30:00Z", last_success_at: "2026-12-15T17:30:00Z" }, {}), NOW, OK_CTX),
    ["No quick run finished in the last 8 hours (last: 2026-12-15T17:30:00Z)."], "the 07:00 run did not happen");
  assert.deepEqual(A.problems(withRuns({ last_run_at: "2026-12-15T23:30:00Z", last_success_at: "2026-12-15T23:30:00Z" }, {}), NOW, OK_CTX), [], "7.5 hours is fine");
  assert.deepEqual(A.problems(withRuns({}, { last_run_at: "2026-12-15T04:00:00Z", last_success_at: "2026-12-15T04:00:00Z" }), NOW, OK_CTX),
    ["No full run finished in the last 26 hours (last: 2026-12-15T04:00:00Z)."]);
  assert.deepEqual(A.problems(withRuns({ failed_steps: ["deals from news"], last_success_at: "2026-12-15T11:00:00Z" }, {}), NOW, OK_CTX),
    ["Steps failed in the last quick run: deals from news."]);
  assert.deepEqual(A.problems(withRuns({}, { last_success_at: "2026-12-14T01:00:00Z" }), NOW, OK_CTX), ["No fully successful full run in the last 26 hours."]);
  assert.deepEqual(A.problems(health({ runs: { quick: run(null), full: run("2026-12-16T01:30:00Z") } }), NOW, OK_CTX), ["No quick run is recorded."]);
  assert.match(A.problems(null, NOW, OK_CTX)[0], /could not be read/);
  assert.match(A.problems(health({ schema_version: 2 }), NOW, OK_CTX)[0], /could not be read/, "an unknown answer is not trusted");
});

test("triggers (three quick starts), token and failed starts", () => {
  const two = ALL.filter((h, i) => i !== 3);
  assert.deepEqual(A.problems(health(), NOW, Object.assign({}, OK_CTX, { handlers: two })),
    ["Trigger not installed: Quick Atlas update starts (07:00, 13:00, 19:00). Run Growth Signals → Admin → Install all triggers."]);
  const none = A.problems(health(), NOW, Object.assign({}, OK_CTX, { handlers: ["dispatchFull"] }));
  assert.equal(none.length, 4, "quick, health check, daily refresh, weekly report");
  assert.match(A.problems(health(), NOW, Object.assign({}, OK_CTX, { tokenSet: false }))[0], /GITHUB_DISPATCH_TOKEN is not set/);
  const bad = A.problems(health(), NOW, Object.assign({}, OK_CTX, { dispatches: { full: { at: "2026-12-16T01:00:00Z", ok: false, code: 401 } } }));
  assert.deepEqual(bad, ["Starting the full update failed at 2026-12-16T01:00:00Z (GitHub answered HTTP 401). The token may have expired: make a new one."]);
  assert.deepEqual(A.problems(health(), NOW, Object.assign({}, OK_CTX, { dispatches: { quick: { at: "2026-12-15T11:00:00Z", ok: false, code: 500 } } })), [],
    "a quick start that failed 20 hours ago was followed by others");
});

test("hidden companies: both lists, mailed once when new; a quiet morning stays quiet", () => {
  const origin = [{ name: "Newco", slug: "newco", added_at: "2026-12-16T03:10:00Z", source_url: "https://techcrunch.example/a", searched_at: null }];
  const foreign = [{ name: "ShopCo", slug: "shopco", added_at: "2026-12-15T05:10:00Z", source_url: "https://www.calcalistech.com/b", searched_at: "2026-12-16T01:05:00Z",
    foreign_quote: "London-based ShopCo", foreign_url: "https://uk.example/shopco" }];
  const h = health({ hidden_review: { pending_count: 6, origin_not_confirmed: { count: 1, items: origin }, foreign_per_source: { count: 1, items: foreign } } });
  assert.deepEqual(A.hiddenItems(h).map((i) => i.slug), ["newco", "shopco"]);
  const fresh = A.newHidden(A.hiddenItems(h), ["newco"]);
  assert.deepEqual(fresh.map((i) => i.slug), ["shopco"]);
  assert.equal(A.shouldMail([], fresh), true);
  assert.equal(A.shouldMail([], A.newHidden(A.hiddenItems(h), ["newco", "shopco"])), false, "already reported: no mail");
  const m = A.mailText([], h, fresh);
  assert.equal(m.subject, "Atlas health: 1 new hidden company to review");
  assert.match(m.body, /Hidden: reported by an Israeli outlet, but a source shows a foreign company \(1\), 1 new:\n- ShopCo \(added 2026-12-15\): "London-based ShopCo"\n {2}https:\/\/uk\.example\/shopco\n {2}reported in: https:\/\/www\.calcalistech\.com\/b/);
  assert.match(m.body, /Hidden until their Israeli origin is confirmed \(1\):\n- Newco \(added 2026-12-16\), not searched yet\n {2}https:\/\/techcrunch\.example\/a/);
  assert.match(m.body, /Last quick run: 2026-12-16T05:20:00Z\. New headlines: 12, candidates: 5, deal events: 2, new companies: 1\./);
  assert.equal(A.mailText(["x."], h, []).subject, "Atlas health: 1 problem");
  assert.match(A.weeklyHiddenText(h), /^\n\nHidden: reported by an Israeli outlet/);
  assert.equal(A.weeklyHiddenText(health()), "");
  const ev = { ...health(), company_events: { verified: 12, needs_review: 3, expired: 1 } };
  assert.equal(A.weeklyHiddenText(ev), "\n\nCompany events waiting in the Review Queue (optional): 3. Unreviewed ones expire after 14 days.");
  assert.equal(A.weeklyHiddenText({ ...health(), company_events: { verified: 1, needs_review: 0, expired: 0 } }), "", "nothing to review: no line");
  assert.equal(A.weeklyHiddenText({ ...health(), company_events: null }), "", "before the migration: no line");
});

test("hidden companies with a suspect name: their own section in the morning mail, with the reason and the article", () => {
  const suspect = [{ name: "Former IDF cyber officers", slug: "former-idf-cyber-officers", added_at: "2026-12-16T05:55:58Z",
    source_url: "https://news.google.com/rss/articles/x", reason: 'name looks like a description (starts with "former")' }];
  const h = health({ hidden_review: { pending_count: 1, origin_not_confirmed: { count: 0, items: [] }, foreign_per_source: { count: 0, items: [] },
    suspect_name: { count: 1, items: suspect } } });
  const fresh = A.newHidden(A.hiddenItems(h), []);
  assert.deepEqual(fresh.map((i) => i.slug), ["former-idf-cyber-officers"]);
  assert.equal(A.shouldMail([], fresh), true);
  const m = A.mailText([], h, fresh);
  assert.equal(m.subject, "Atlas health: 1 new hidden company to review");
  assert.match(m.body, /Hidden: the name looks like a description, a known foreign company or an investor \(1\), 1 new:\n- Former IDF cyber officers \(added 2026-12-16\): name looks like a description \(starts with "former"\)\n {2}https:\/\/news\.google\.com\/rss\/articles\/x/);
  assert.equal(A.hiddenItems(health()).length, 0, "an older health answer without the list still works");
});

test("dispatch: the workflow on main in one mode, the token only in the Authorization header", () => {
  const q = A.dispatchRequest("github_pat_TEST", undefined, "quick");
  assert.equal(q.url, "https://api.github.com/repos/turkelc/israel-startup-atlas/actions/workflows/nightly.yml/dispatches");
  assert.equal(q.options.method, "post");
  assert.deepEqual(JSON.parse(q.options.payload), { ref: "main", inputs: { mode: "quick" } });
  assert.deepEqual(JSON.parse(A.dispatchRequest("t", undefined, "anything").options.payload).inputs, { mode: "full" });
  assert.equal(q.options.headers.Authorization, "Bearer github_pat_TEST");
  assert.ok(!q.url.includes("github_pat") && !q.options.payload.includes("github_pat"));
});
