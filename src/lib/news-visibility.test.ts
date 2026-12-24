/** The news list: tech verdict, hidden headlines, whole-word company links, spare model slots. Pure rules. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { bestNewsMatch, fillSpareSlots, mentionsCompanyName, NOT_TECH, showInNewsList, techVerdict, type NewsRow } from "./news-visibility";

const row = (o: Partial<NewsRow>): NewsRow => ({ signalType: "Ecosystem", matchedCompanyId: null, extractedAt: "2026-12-19T03:00:00Z", isTech: null, hiddenReason: null, ...o });

test("news list: no company or deal link needs is_tech = true", () => {
  assert.equal(showInNewsList(row({})), false, "Eisenkot on Gaza: Ecosystem, no link, never judged");
  assert.equal(showInNewsList(row({ isTech: 0 })), false);
  assert.equal(showInNewsList(row({ isTech: 1 })), true, "a CTech opinion piece the model called tech");
  assert.equal(showInNewsList(row({ signalType: "Funding" })), true, "a deal the extraction found");
  assert.equal(showInNewsList(row({ signalType: "Company event" })), true);
  assert.equal(showInNewsList(row({ matchedCompanyId: 7 })), true, "a company link");
  assert.equal(showInNewsList(row({ signalType: "Funding", extractedAt: null })), false, "a keyword label before extraction is no deal link");
});

test("news list: a hidden headline never shows, whatever its links", () => {
  assert.equal(showInNewsList(row({ hiddenReason: "Not tech news: politics", matchedCompanyId: 7, isTech: 1 })), false);
  assert.equal(showInNewsList(row({ hiddenReason: "x", signalType: "Funding" })), false);
});

test("tech verdict: non-tech hidden unless it is a deal or a company event; no answer stores nothing", () => {
  assert.deepEqual(techVerdict({ is_tech: false, tech_reason: " Israeli coalition politics " }, { deal: false, event: false }), {
    isTech: 0, techReason: "Israeli coalition politics", hiddenReason: `${NOT_TECH}: Israeli coalition politics`,
  });
  assert.deepEqual(techVerdict({ is_tech: true, tech_reason: "Israeli software market" }, { deal: false, event: false }), {
    isTech: 1, techReason: "Israeli software market", hiddenReason: null,
  });
  assert.equal(techVerdict({ is_tech: false, tech_reason: "irrigation" }, { deal: true, event: false }).hiddenReason, null, "a deal is never hidden");
  assert.equal(techVerdict({ is_tech: false, tech_reason: "x" }, { deal: false, event: true }).hiddenReason, null);
  assert.equal(techVerdict({ is_tech: false, tech_reason: "" }, { deal: false, event: false }).hiddenReason, NOT_TECH);
  assert.deepEqual(techVerdict(undefined, { deal: false, event: false }), { isTech: null, techReason: null, hiddenReason: null });
  assert.deepEqual(techVerdict({ tech_reason: "no verdict" }, { deal: false, event: false }), { isTech: null, techReason: null, hiddenReason: null });
});

test("company link: the name as a whole word only", () => {
  const monitor = "Israel's Netanyahu eyes comeback by splitting coalition over Arab support - Al-Monitor";
  assert.equal(mentionsCompanyName(monitor, "Onit"), false, "Al-Monitor is not Onit");
  assert.equal(mentionsCompanyName(monitor, "Port"), false, "support is not Port");
  assert.equal(mentionsCompanyName("US weighing sanctions on UNRWA, in nod to new Israeli gov't", "Port"), false);
  assert.equal(mentionsCompanyName("Onit raises $11 million", "Onit"), true);
  assert.equal(mentionsCompanyName("Why monday.com's stock fell", "monday.com"), true);
  assert.equal(mentionsCompanyName("Why mondayXcom fell", "monday.com"), false, "the dot is literal");
  assert.equal(mentionsCompanyName("Check  Point reports results", "Check Point"), true);
  assert.equal(mentionsCompanyName("(Wiz) buys a startup", "Wiz"), true);
  assert.equal(mentionsCompanyName("Wizard of finance", "Wiz"), false);
  assert.equal(mentionsCompanyName("anything", " "), false);
});

test("spare model slots: closed headlines fill the last call, never a new one", () => {
  const r = fillSpareSlots([1, 2, 3], ["a", "b", "c"] as unknown as number[], 2);
  assert.deepEqual(r.candidates, [1, 2, 3, "a"], "3 candidates = 2 calls of 2: one spare place");
  assert.deepEqual(r.closed, ["b", "c"]);
  assert.deepEqual(fillSpareSlots([], [9, 8], 15), { candidates: [], closed: [9, 8] }, "no call, no filling");
  assert.deepEqual(fillSpareSlots([1, 2], [9], 2).candidates, [1, 2], "a full call: nothing added");
  assert.equal(fillSpareSlots(Array.from({ length: 16 }, (_, i) => i), Array.from({ length: 40 }, (_, i) => 100 + i), 15).candidates.length, 30, "16 → 2 calls of 15");
});

test("extraction: one object per headline with is_tech and a reason, in the same call", async () => {
  const src = fs.readFileSync("src/lib/news-extract.ts", "utf8");
  assert.match(src, /required: \["i", "is_deal", "is_tech", "tech_reason", "kind", "company"\]/);
  assert.match(src, /Return exactly one object for EVERY headline/);
  assert.match(src, /"is_tech" \(every headline\): true when the headline is about technology, tech companies, startups, venture capital/);
  assert.match(src, /fillSpareSlots\(queue\.candidates, queue\.closed, BATCH\)/, "no extra model call");
  assert.equal((src.match(/geminiJson</g) ?? []).length, 1, "still one model call site");
  const queries = fs.readFileSync("src/lib/queries.ts", "utf8");
  assert.match(queries, /\.filter\(showInNewsList\)/, "the overview's news list");
  assert.match(queries, /isNull\(newsSignals\.hiddenReason\)/, "the company page's news list");
  assert.match(fs.readFileSync("src/lib/news-sync.ts", "utf8"), /bestNewsMatch\(`\$\{title\} \$\{summary\}`, allCompanies, title\)/);
});

test("launch: news headlines hidden everywhere behind one flag; the pipeline keeps running", async () => {
  const { SHOW_NEWS } = await import("./news-visibility");
  assert.equal(SHOW_NEWS, false, "off for the public launch");
  const queries = fs.readFileSync("src/lib/queries.ts", "utf8");
  assert.match(queries, /const allSignals = SHOW_NEWS\s*\?/, "the overview reads no headline");
  assert.match(queries, /const signals = !SHOW_NEWS \? \[\] :/, "nor the company page (and its JSON API)");
  const page = fs.readFileSync("src/app/page.tsx", "utf8");
  assert.match(page, /\{SHOW_NEWS \? \(/, "the news box only with the flag on");
  assert.match(page, /Recent M&amp;A Exits/, "its place holds the recent exits");
  const nightly = fs.readFileSync("scripts/nightly.ts", "utf8");
  assert.match(nightly, /syncNewsFeeds\(\)/);
  assert.match(nightly, /extractPendingSignals\(\)/);
});

test("several companies in one headline: visible first, then not the buyer, then the longest name", () => {
  const all = [
    { id: 562, name: "Palo Alto Networks", hiddenReason: "not an Israeli company" },
    { id: 1014, name: "Terra Security", hiddenReason: "pending review: Israeli origin not stated in the source" },
  ];
  assert.equal(bestNewsMatch("Palo Alto Networks acquires Terra Security", all)?.id, 1014, "Terra's news, not the buyer's");
  const vis = [
    { id: 1, name: "Cellebrite", hiddenReason: null },
    { id: 2, name: "Vetric", hiddenReason: null },
  ];
  assert.equal(bestNewsMatch("Cellebrite Acquires Leading Web Intelligence Firm Vetric", vis)?.id, 2, "the bought company");
  assert.equal(bestNewsMatch("Wiz raises $1B", [{ id: 3, name: "Wiz", hiddenReason: "duplicate of X" }, { id: 4, name: "Wiz", hiddenReason: null }])?.id, 4);
  assert.equal(bestNewsMatch("Nothing here", vis), undefined);
});
