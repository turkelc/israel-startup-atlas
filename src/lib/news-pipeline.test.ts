/** News coverage and the hidden-company origin check: pure rules, no network, no database writes. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;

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

test("the model sees the outlet; Israeli outlets' deals come back even when the headline does not say Israeli", async () => {
  const { headlineLine, PROMPT } = await import("./news-extract");
  const line = headlineLine({ title: "ShopperAI raises $9 million to bring AI into physical supermarkets", summary: null, publishedAt: "2026-12-14T15:54:00.000Z", source: "CTech" }, 0);
  assert.equal(line, "0. [2026-12-14] [CTech] ShopperAI raises $9 million to bring AI into physical supermarkets");
  const p = PROMPT(line);
  assert.match(p, /Israeli outlets \(CTech, Calcalist, Globes, Times of Israel/);
  assert.match(p, /set israeli_evidence to null when the text does not state it/, "the company is then created hidden, never shown on a guess");
  assert.match(p, /do not infer it from the outlet/, "the outlet is never evidence of origin");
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

test("origin search: at most twice per company, a week apart, within 45 days; at most 8 a night", async () => {
  const O = await import("./origin-verify");
  assert.equal(O.MAX_SEARCHES_PER_RUN, 8);
  const now = Date.parse("2026-12-15T03:00:00Z");
  assert.ok(O.dueForCheck("2026-12-14T03:00:00Z", null, now));
  assert.ok(!O.dueForCheck(null, null, now), "no creation date: older than this feature, not searched");
  assert.ok(!O.dueForCheck("2026-10-01T00:00:00Z", null, now), "older than 45 days");
  assert.ok(!O.dueForCheck("2026-12-01T00:00:00Z", { checks: 1, last: "2026-12-10T00:00:00Z" }, now), "searched 5 days ago");
  assert.ok(O.dueForCheck("2026-12-01T00:00:00Z", { checks: 1, last: "2026-12-07T00:00:00Z" }, now), "a week later, once more");
  assert.ok(!O.dueForCheck("2026-12-01T00:00:00Z", { checks: 2, last: "2026-12-01T00:00:00Z" }, now), "two searches are enough");
});

test("nightly workflow: one run at a time, skipped when today's run already succeeded, forceable", () => {
  const y = fs.readFileSync(".github/workflows/nightly.yml", "utf8");
  assert.match(y, /concurrency:\s*\n\s*group: nightly-update\s*\n\s*cancel-in-progress: false/);
  assert.match(y, /workflow_dispatch:\s*\n\s*inputs:\s*\n\s*force:/);
  assert.match(y, /cron: "17 1 \* \* \*"/, "GitHub's schedule stays as the fallback");
  assert.match(y, /TZ=Asia\/Jerusalem date \+%F/, "today is the Israeli day");
  assert.match(y, /-f status=success -f created=">=\$since"/);
  assert.match(y, /permissions:\s*\n\s*actions: read\s*\n\s*contents: read/, "the workflow token can only read");
  assert.ok(y.match(/if: steps\.gate\.outputs\.skip != 'true'/g)!.length >= 4, "checkout, node, install and the pipeline are all gated");
});
