/** News coverage and the hidden-company origin check: pure rules, no network, no database writes. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
// The modules import @/db, which opens the database and adds missing columns: a temporary file, never data/il-finder.db.
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "news-pipeline-test-")), "test.db");

test("feeds: newest first, 100 items each; a CTech query without deal words", async () => {
  const { newestFirst, ITEMS_PER_FEED } = await import("./news-sync");
  assert.equal(ITEMS_PER_FEED, 100);
  const items = [
    { title: "old", pubDate: "Mon, 07 Dec 2026 10:00:00 GMT" },
    { title: "no date" },
    { title: "ShopperAI", pubDate: "Mon, 14 Dec 2026 15:54:00 GMT" },
    { title: "atom", updated: "2026-12-15T08:00:00Z" },
  ];
  assert.deepEqual(newestFirst(items).map((i) => i.title), ["atom", "ShopperAI", "old", "no date"]);
  const src = fs.readFileSync("src/lib/news-sync.ts", "utf8");
  assert.match(src, /site:calcalistech\.com\+when:3d/, "every CTech article of the last 3 days");
});

test("extraction queue: newest first, no-deal headlines closed for free, at most 90 for the model", async () => {
  const { extractionQueue, MAX_CANDIDATES } = await import("./news-extract");
  assert.equal(MAX_CANDIDATES, 90, "at most 6 model calls of 15 a night");
  const s = (id: number, day: string, title: string) => ({ id, title, summary: null, publishedAt: `2026-12-${day}T10:00:00.000Z` });
  const pending = [
    s(1, "01", "Old startup raises $5 million"),
    s(2, "14", "ShopperAI raises $9 million to bring AI into physical supermarkets"),
    s(3, "13", "Opinion: the state of tech"),
    s(4, "10", "Acme acquired by BigCo"),
  ];
  const q = extractionQueue(pending, 2);
  assert.deepEqual(q.candidates.map((x) => x.id), [2, 4], "the newest deals first");
  assert.deepEqual(q.closed.map((x) => x.id), [3]);
  assert.equal(q.waiting, 1, "the oldest waits for the next night");
});

test("extraction queue: event headlines go to the model only when they name an Atlas company, after the deals, at most 45", async () => {
  const { extractionQueue, MAX_EVENT_CANDIDATES, PROMPT } = await import("./news-extract");
  assert.equal(MAX_EVENT_CANDIDATES, 45, "at most 3 extra model calls a run");
  const s = (id: number, title: string, matchedCompanyId: number | null) => ({ id, title, summary: null, publishedAt: `2026-12-${10 + id}T10:00:00.000Z`, matchedCompanyId });
  const q = extractionQueue([
    s(1, "Wiz appoints Dana Levi as CMO", 7),
    s(2, "Someone appoints a new CMO", null),
    s(3, "Acme raises $10 million", null),
    s(4, "Wiz: the state of cloud security", 7),
  ], 90, 1);
  assert.deepEqual(q.candidates.map((x) => x.id), [3, 1], "deals first, then events of Atlas companies");
  assert.deepEqual(q.closed.map((x) => x.id).sort(), [2, 4], "no Atlas company or no event words: closed without a call");
  const p = PROMPT("0. [2026-12-14] [CTech] Wiz appoints Dana Levi as CMO");
  assert.match(p, /Company events: also return an object/);
  assert.match(p, /Copy every value word for word/);
});

test("the model sees the outlet; Israeli outlets' deals come back even when the headline does not say Israeli", async () => {
  const { headlineLine, PROMPT } = await import("./news-extract");
  const line = headlineLine({ title: "ShopperAI raises $9 million to bring AI into physical supermarkets", summary: null, publishedAt: "2026-12-14T15:54:00.000Z", source: "CTech" }, 0);
  assert.equal(line, "0. [2026-12-14] [CTech] ShopperAI raises $9 million to bring AI into physical supermarkets");
  const p = PROMPT(line);
  assert.match(p, /Israeli outlets \(CTech, Calcalist, Globes, Geektime, Times of Israel, Haaretz, Ynet\)/);
  assert.match(p, /set israeli_evidence to null when the text does not state it/);
});

test("trusted Israeli outlets: by the article's host, or by Google's publisher name only on a Google News link", async () => {
  const { trustedIsraeliOutlet, isAggregatorLink } = await import("./outlets");
  const gn = "https://news.google.com/rss/articles/CBMiZ0FV?oc=5";
  assert.equal(trustedIsraeliOutlet("https://www.calcalistech.com/ctechnews/article/abc"), "CTech");
  assert.equal(trustedIsraeliOutlet("https://en.globes.co.il/en/article-x"), "Globes");
  assert.equal(trustedIsraeliOutlet("https://www.timesofisrael.com/x/"), "The Times of Israel");
  assert.equal(trustedIsraeliOutlet("https://www.ynetnews.com/business/article/x"), "Ynet");
  assert.equal(trustedIsraeliOutlet(gn, "CTech"), "CTech");
  assert.equal(trustedIsraeliOutlet(gn, "The Times of Israel"), "The Times of Israel");
  assert.equal(trustedIsraeliOutlet(gn, "Geektime"), "Geektime");
  assert.equal(trustedIsraeliOutlet(gn, "Haaretz"), "Haaretz");
  assert.equal(trustedIsraeliOutlet(gn, "TechCrunch"), null);
  assert.equal(trustedIsraeliOutlet(gn, "The Jerusalem Post"), null, "not on the trusted list");
  assert.equal(trustedIsraeliOutlet("https://techcrunch.com/x", "CTech"), null, "a foreign site is never trusted by a name");
  assert.equal(trustedIsraeliOutlet("https://notcalcalistech.com/x"), null);
  assert.ok(isAggregatorLink(gn) && !isAggregatorLink("https://www.calcalistech.com/x"));
});

test("new company visibility: stated Israeli link or trusted outlet → visible with evidence; otherwise hidden", async () => {
  const { newCompanyVisibility } = await import("./news-extract");
  const { NOT_ISRAELI_IN_SOURCE } = await import("./company-guards");
  const gn = "https://news.google.com/rss/articles/CBMi?oc=5";
  const shopper = { title: "ShopperAI raises $9 million to bring AI into physical supermarkets", summary: null, url: gn, source: "CTech" };
  assert.deepEqual(newCompanyVisibility(null, shopper), { newCompanyHiddenReason: null, newCompanyIsraelEvidence: `Reported by CTech: ${gn}` });
  assert.deepEqual(newCompanyVisibility(null, { ...shopper, source: "TechCrunch" }), { newCompanyHiddenReason: NOT_ISRAELI_IN_SOURCE, newCompanyIsraelEvidence: null });
  const stated = { title: "Tel Aviv-based Acme raises $5M", summary: null, url: "https://techcrunch.com/acme", source: "TechCrunch" };
  assert.deepEqual(newCompanyVisibility("Tel Aviv-based", stated),
    { newCompanyHiddenReason: null, newCompanyIsraelEvidence: 'Source says "Tel Aviv-based": https://techcrunch.com/acme' });
  assert.equal(newCompanyVisibility("Israeli startup", stated).newCompanyHiddenReason, NOT_ISRAELI_IN_SOURCE, "evidence not in the text: not trusted");
  const tat = { title: "TAT Technologies to acquire U.S. aircraft maintenance business for $264 million - CTech", summary: null, url: gn, source: "CTech" };
  assert.equal(newCompanyVisibility(null, tat, "acquisition").newCompanyHiddenReason, NOT_ISRAELI_IN_SOURCE, "an acquired company needs its own evidence");
  assert.equal(newCompanyVisibility(null, shopper, "ipo").newCompanyHiddenReason, null, "an IPO reported by CTech is vouched for");
});

test("origin evidence: an Israeli origin stated next to the name, on the page itself", async () => {
  const O = await import("./origin-verify");
  for (const q of ["Tel Aviv-based ShopperAI", "Israeli startup ShopperAI", "founded in Israel in 2023", "ShopperAI, an Israeli company with a team in New York"]) {
    assert.ok(O.statesIsraeliOrigin(q), q);
  }
  for (const q of ["its Israeli R&D center", "opened an office in Tel Aviv", "Israel", "a development center in Haifa", "US-based ShopperAI"]) {
    assert.ok(!O.statesIsraeliOrigin(q), q);
  }
  const text = O.pageText(`<html><script>var x="Tel Aviv-based ShopperAI"</script><p>Tel Aviv&#39;s retail scene: <b>Tel Aviv-based</b> ShopperAI raised $9 million.</p></html>`);
  assert.ok(!text.includes("var x"), "scripts are not page text");
  const url = "https://www.calcalistech.com/ctechnews/article/abc";
  assert.equal(O.originEvidenceProblem("ShopperAI", "Tel Aviv-based ShopperAI", url, text), null);
  assert.equal(O.originEvidenceProblem("ShopperAI", "Haifa-based ShopperAI", url, text), "the quote is not on the page", "a made-up quote fails");
  assert.equal(O.originEvidenceProblem("Other Co", "Tel Aviv-based ShopperAI", url, O.pageText("<p>Tel Aviv-based ShopperAI</p>")), "the company's name is not next to the quote");
  assert.equal(O.originEvidenceProblem("ShopperAI", "Tel Aviv-based ShopperAI", "https://vertexaisearch.cloud.google.com/grounding-api-redirect/x", text), "no direct source URL");
  assert.equal(O.originEvidenceProblem("ShopperAI", "opened an office in Tel Aviv", url, text), "the quote does not state an Israeli origin");
});

test("foreign evidence: a base outside Israel next to the name, with no Israeli link around it", async () => {
  const O = await import("./origin-verify");
  const url = "https://uk.example/shopco";
  const page = (html: string) => O.pageText(`<p>${html}</p>`);
  assert.equal(O.foreignEvidenceProblem("ShopCo", "London-based ShopCo", url, page("London-based ShopCo raised $9 million from UK funds.")), null);
  assert.equal(O.foreignEvidenceProblem("ShopCo", "London-based ShopCo", url, page("London-based ShopCo, founded by Israeli entrepreneurs, raised $9 million.")),
    "the page links the company to Israel", "Israeli founders: not foreign");
  assert.equal(O.foreignEvidenceProblem("ShopCo", "London-based ShopCo", url, page("London-based ShopCo runs its R&D in Tel Aviv.")), "the page links the company to Israel");
  assert.equal(O.foreignEvidenceProblem("ShopCo", "Tel Aviv-based ShopCo", url, page("Tel Aviv-based ShopCo")), "the quote does not state a base outside Israel");
  assert.equal(O.foreignEvidenceProblem("ShopCo", "Paris-based ShopCo", url, page("London-based ShopCo")), "the quote is not on the page");
  assert.equal(O.foreignEvidenceProblem("ShopCo", "London-based ShopCo", "https://news.google.com/rss/articles/x", page("London-based ShopCo")), "no direct source URL");
  assert.equal(O.MAX_SEARCHES_PER_RUN, 10, "origin and foreign checks share 10 searches per full run");
});

test("origin search: at most twice per company, a week apart, within 45 days; at most 8 a night", async () => {
  const O = await import("./origin-verify");
  const now = Date.parse("2026-12-15T03:00:00Z");
  assert.ok(O.dueForCheck("2026-12-14T03:00:00Z", null, now));
  assert.ok(!O.dueForCheck(null, null, now), "no creation date: older than this feature, not searched");
  assert.ok(!O.dueForCheck("2026-10-01T00:00:00Z", null, now), "older than 45 days");
  assert.ok(!O.dueForCheck("2026-12-01T00:00:00Z", { checks: 1, last: "2026-12-10T00:00:00Z" }, now), "searched 5 days ago");
  assert.ok(O.dueForCheck("2026-12-01T00:00:00Z", { checks: 1, last: "2026-12-07T00:00:00Z" }, now), "a week later, once more");
  assert.ok(!O.dueForCheck("2026-12-01T00:00:00Z", { checks: 2, last: "2026-12-01T00:00:00Z" }, now), "two searches are enough");
});

test("workflow: quick and full modes, one at a time, full skipped when today's succeeded, minutes capped", () => {
  const y = fs.readFileSync(".github/workflows/nightly.yml", "utf8");
  assert.match(y, /concurrency:\s*\n\s*group: nightly-update\s*\n\s*cancel-in-progress: false/, "one group for both modes");
  assert.match(y, /mode:[\s\S]*type: choice\s*\n\s*options: \[full, quick\]/);
  assert.match(y, /run-name: \$\{\{ github\.event_name == 'schedule' && 'Nightly full \(schedule\)' \|\| format\('Nightly \{0\}', inputs\.mode\) \}\}/);
  assert.match(y, /MODE: \$\{\{ inputs\.mode \|\| 'full' \}\}/, "the schedule runs full");
  assert.match(y, /cron: "17 1 \* \* \*"/, "GitHub's schedule stays as the fallback");
  assert.match(y, /if \[ "\$MODE" != "full" \] \|\| \[ "\$FORCE" = "true" \]; then echo "skip=false"/, "only a full run can be skipped");
  assert.match(y, /select\(\.display_title \| startswith\(\\"Nightly full\\"\)\)/);
  assert.match(y, /TZ=Asia\/Jerusalem date \+%F/, "today is the Israeli day");
  assert.match(y, /permissions:\s*\n\s*actions: read\s*\n\s*contents: read/, "the workflow token can only read");
  assert.match(y, /timeout-minutes: \$\{\{ inputs\.mode == 'quick' && 11 \|\| 32 \}\}/);
  assert.match(y, /NIGHTLY_DEADLINE_MIN: \$\{\{ inputs\.mode == 'quick' && '9\.5' \|\| '30\.5' \}\}/, "the script stops 1.5 minutes before the timeout");
  assert.match(y, /npm run nightly -- "\$MODE"/);
  assert.ok(y.match(/if: steps\.gate\.outputs\.skip != 'true'/g)!.length >= 4, "checkout, node, install and the pipeline are all gated");
  // Billed minutes are at most the timeouts: 3 quick + 1 full + 1 skipped fallback a day.
  assert.ok(30 * (3 * 11 + 32 + 1) <= 1980);
  const n = fs.readFileSync("scripts/nightly.ts", "utf8");
  const quick = n.slice(n.indexOf('if (MODE === "quick")'), n.indexOf("} else {"));
  assert.deepEqual([...quick.matchAll(/step\("(\w+)"/g)].map((m) => m[1]), ["news", "extraction", "primary", "enrich", "verify"]);
  const full = n.slice(n.indexOf("} else {"), n.indexOf('recordStep("record"'));
  assert.deepEqual([...full.matchAll(/step\("(\w+)"/g)].map((m) => m[1]), ["origin", "events", "sources", "overrides", "logos", "websites", "history", "boards", "jobs", "quality"]);
});

test("a website check keeps the news evidence and replaces only an earlier site's", async () => {
  const { evidenceAfterSiteCheck } = await import("./enrich");
  assert.equal(evidenceAfterSiteCheck("Reported by CTech: https://news.google.com/x", null), "Reported by CTech: https://news.google.com/x",
    "found on a quick run: ShopperAI's evidence was wiped by the website step");
  assert.equal(evidenceAfterSiteCheck('Source says "Tel Aviv-based": https://a.example', "Israel on homepage"), 'Source says "Tel Aviv-based": https://a.example');
  assert.equal(evidenceAfterSiteCheck('Israeli origin: "x" (https://a.example)', null), 'Israeli origin: "x" (https://a.example)');
  assert.equal(evidenceAfterSiteCheck("Tel Aviv on /contact", "Israel on homepage"), "Israel on homepage");
  assert.equal(evidenceAfterSiteCheck(null, null), null);
});
