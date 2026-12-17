/**
 * Google News links → publisher articles, and the nightly step that uses them. A temporary SQLite file (never
 * data/il-finder.db, never Turso) and a mocked fetch: no request leaves the machine, no Gemini call.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.GEMINI_API_KEY; // the heuristic extraction ("led by", "participation from") instead of the model
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gnews-test-")), "test.db");

// The Irregular round of 15 Dec 2026: its source was this Google News link, with no investors.
const IRREGULAR_GN = "https://news.google.com/rss/articles/CBMiYkFVX3lxTE95Z2Y0dFhUZXRvY0phNmJldTZ6Uk5LV2lqeWtBUnk3aXFzaXAyc0R0V004RVFJYVZuOWI5T05MVjdYcWNlbUtaN3VydVlkQi1ZNWNzVFJmZzZiSGo3YXpjT21n?oc=5";
const IRREGULAR_ID = "CBMiYkFVX3lxTE95Z2Y0dFhUZXRvY0phNmJldTZ6Uk5LV2lqeWtBUnk3aXFzaXAyc0R0V004RVFJYVZuOWI5T05MVjdYcWNlbUtaN3VydVlkQi1ZNWNzVFJmZzZiSGo3YXpjT21n";
const YNET = "https://www.ynetnews.com/business/article/bjbqvpcx7e";
// The answer Google gave on 2026-12-16 (recorded), and the article page's attributes.
const BATCH_ANSWER = `)]}'\n\n[["wrb.fr","Fbv4je","[\\"garturlres\\",\\"${YNET}\\",1]",null,null,null,"generic"],["di",10],["af.httprm",10,"-7216933178216142394",15]]`;
const ARTICLE_PAGE = `<c-wiz jsrenderer="lW1Lhc"><div jscontroller="aLI87" data-n-a-sg="AcrgZTCCshEjTEST" data-n-a-ts="1797410575" data-n-a-id="${IRREGULAR_ID}"></div></c-wiz>`;
const YNET_TEXT = `<html><body><article><p>Israeli startup Irregular raises $200 million at a valuation of $1.5 billion.</p>
<p>Irregular announced today that it has closed a $200 million Series B funding round. The funding round was led by Greenoaks, a San Francisco-based growth investment firm.</p>
<p>The round included participation from Thrive Capital, Sequoia Capital, Redpoint Ventures and Swish Ventures.</p></article></body></html>`;

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;
const calls: string[] = [];
function mockFetch(handler: Handler) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(`${init?.method ?? "GET"} ${url}`);
    return handler(url, init);
  }) as typeof fetch;
}
const html = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/html" } });

test("parsing: signature, request body and the answer (recorded from Google, 2026-12-16)", async () => {
  const G = await import("./google-news-url");
  assert.equal(G.isGoogleNewsLink(IRREGULAR_GN), true);
  assert.equal(G.isGoogleNewsLink(YNET), false);
  assert.equal(G.articleId(IRREGULAR_GN), IRREGULAR_ID);
  assert.equal(G.urlFromOldId(IRREGULAR_ID), null, "the new format has no URL inside");
  const oldId = Buffer.from("\x08\x13\"\x2ahttps://www.calcalistech.com/ctechnews/article/abc\xd2\x01\x00").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  assert.equal(G.urlFromOldId(oldId), "https://www.calcalistech.com/ctechnews/article/abc");
  assert.deepEqual(G.signatureFrom(ARTICLE_PAGE), { sg: "AcrgZTCCshEjTEST", ts: 1797410575 });
  assert.equal(G.signatureFrom("<html>sorry</html>"), null);
  const body = decodeURIComponent(G.batchBody(IRREGULAR_ID, 1797410575, "SIG").slice("f.req=".length));
  const inner = JSON.parse(JSON.parse(body)[0][0][1]);
  assert.deepEqual([JSON.parse(body)[0][0][0], inner[0], inner[2], inner[3], inner[4]], ["Fbv4je", "garturlreq", IRREGULAR_ID, 1797410575, "SIG"]);
  assert.equal(G.urlFromBatchResponse(BATCH_ANSWER), YNET);
  assert.equal(G.urlFromBatchResponse(")]}'\n\n[[\"wrb.fr\",\"Fbv4je\",null,null,null,[3],\"generic\"]]"), null, "an error answer");
  assert.equal(G.urlFromBatchResponse("<html>"), null);
});

test("decode: two requests to Google; a changed page or a 429 gives a reason, never an exception", async () => {
  const G = await import("./google-news-url");
  mockFetch((url) => (url.includes("/rss/articles/") ? html(ARTICLE_PAGE) : url.includes("batchexecute") ? html(BATCH_ANSWER) : html("", 404)));
  calls.length = 0;
  assert.deepEqual(await G.decodeGoogleNewsUrl(IRREGULAR_GN), { url: YNET, via: "batchexecute" });
  assert.deepEqual(calls.map((c) => c.replace(/\?.*$/, "").replace(IRREGULAR_ID, "<id>")),
    ["GET https://news.google.com/rss/articles/<id>", "POST https://news.google.com/_/DotsSplashUi/data/batchexecute"]);

  mockFetch(() => html("<html>no attributes any more</html>"));
  assert.deepEqual(await G.decodeGoogleNewsUrl(IRREGULAR_GN), { url: null, reason: "no signature on the article page (HTTP 200)" });
  mockFetch(() => html("", 429));
  assert.deepEqual(await G.decodeGoogleNewsUrl(IRREGULAR_GN), { url: null, reason: "Google News HTTP 429" });
  mockFetch(() => { throw new TypeError("fetch failed"); });
  assert.match((await G.decodeGoogleNewsUrl(IRREGULAR_GN) as { reason: string }).reason, /^network error/);
});

test("fallback: the publisher's RSS feed, same headline within 3 days", async () => {
  const G = await import("./google-news-url");
  const feed = `<rss><channel>
    <item><title><![CDATA[Israeli startup Irregular raises $200 million at a valuation of $1.5 billion]]></title><link>${YNET}</link><pubDate>Mon, 15 Dec 2026 14:01:57 GMT</pubDate></item>
    <item><title>Another story</title><link>https://www.ynetnews.com/x</link><pubDate>Mon, 15 Dec 2026 10:00:00 GMT</pubDate></item>
  </channel></rss>`;
  mockFetch((url) => (url.includes("ynetnews.com/Integration") ? html(feed) : html("", 404)));
  const title = "Israeli startup Irregular raises $200 million at a valuation of $1.5 billion - Ynetnews";
  assert.equal(await G.findInPublisherFeed(title, "Ynetnews", "2026-12-15"), YNET);
  assert.equal(await G.findInPublisherFeed(title, "Ynetnews", "2026-12-25"), null, "a headline 10 days away is another article");
  assert.equal(await G.findInPublisherFeed(title, "CTech", "2026-12-15"), null, "no feed for the outlet");
  assert.equal(G.headlineKey("Wiz raises $1B - CTech"), "wiz raises $1b");
});

test("nightly step: Irregular's source becomes the Ynet article, with the investors named in it", async () => {
  const { sqlite } = await import("@/db");
  const { resolveGoogleNewsSources, sourceQueue } = await import("./source-resolve");
  sqlite.exec(`
    INSERT INTO companies (id, slug, name, tagline, description, website, domain, sector, hq_city, updated_at, hidden_reason) VALUES
      (1, 'irregular', 'Irregular', 'AI security', 'd', 'https://irregular.com', 'irregular.com', 'Cybersecurity', 'Tel Aviv', '2026-12-15', NULL),
      (2, 'smallco', 'Smallco', 't', 'd', '', '', 'Other', 'Israel', '2026-12-15', NULL),
      (3, 'hiddenco', 'Hiddenco', 't', 'd', '', '', 'Other', 'Israel', '2026-12-15', 'not an Israeli company');
    INSERT INTO funding_rounds (id, company_id, round_type, amount_usd, announced_date, source_url, verify_status, created_at) VALUES
      (10, 1, 'Undisclosed', 200000000, '2026-12-15', '${IRREGULAR_GN}', 'no matching article', '2026-12-15'),
      (11, 2, 'Seed', 5000000, '2026-12-10', 'https://news.google.com/rss/articles/CBMiSMALLCOAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA?oc=5', NULL, '2026-12-10'),
      (12, 3, 'Seed', 900000000, '2026-12-10', 'https://news.google.com/rss/articles/CBMiHIDDENAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', NULL, '2026-12-10'),
      (13, 2, 'Pre-Seed', 1000000, '2025-01-10', 'https://www.calcalistech.com/ctechnews/article/a', NULL, '2025-01-10');
  `);
  const rounds = sqlite.prepare("SELECT id, company_id companyId, source_url sourceUrl, amount_usd amountUsd, announced_date announcedDate FROM funding_rounds").all() as never[];
  const ids = (q: { kind: string; round: { id: number } }[]) => q.map((x) => `${x.kind}:${x.round.id}`);
  assert.deepEqual(ids(sourceQueue(rounds, new Set([1, 2]), new Set(), new Map())), ["google:10", "google:11", "article:13"],
    "Google links and publisher articles of visible companies only, the largest first");
  assert.deepEqual(ids(sourceQueue(rounds, new Set([1, 2]), new Set([10]), new Map())), ["google:11", "article:13", "google:10"], "rounds without investors first");

  mockFetch((url) => {
    if (url.includes("CBMiSMALLCO")) return html("<html>sorry</html>"); // this link does not resolve
    if (url.includes("/rss/articles/")) return html(ARTICLE_PAGE);
    if (url.includes("batchexecute")) return html(BATCH_ANSWER);
    if (url === YNET) return html(YNET_TEXT);
    return html("", 404);
  });
  const r = await resolveGoogleNewsSources(10);
  assert.deepEqual({ resolved: r.resolved, failed: r.failed, investors: r.investors, readFailed: r.readFailed }, { resolved: 1, failed: 1, investors: 5, readFailed: 1 },
    "round 13's CTech page answers 404: tried again in 7 days");

  const round = sqlite.prepare("SELECT source_url FROM funding_rounds WHERE id = 10").get() as { source_url: string };
  assert.equal(round.source_url, YNET, "the publisher's article is the source");
  const inv = sqlite.prepare("SELECT i.name, ri.is_lead lead, ri.source_urls urls FROM round_investors ri JOIN investors i ON i.id = ri.investor_id WHERE ri.round_id = 10 ORDER BY i.name").all() as { name: string; lead: number; urls: string }[];
  assert.deepEqual(inv.map((i) => [i.name, i.lead]), [["Greenoaks", 1], ["Redpoint Ventures", 0], ["Sequoia Capital", 0], ["Swish Ventures", 0], ["Thrive Capital", 0]]);
  assert.ok(inv.every((i) => JSON.parse(i.urls)[0] === YNET), "each investor cites the article");
  const state = JSON.parse((sqlite.prepare("SELECT value FROM meta WHERE key = 'gnews:10'").get() as { value: string }).value);
  assert.deepEqual({ status: state.status, from: state.from, to: state.to, via: state.via, investors: state.investors },
    { status: "resolved", from: IRREGULAR_GN, to: YNET, via: "batchexecute", investors: 5 }, "the Google link is kept in meta");
  const failed = JSON.parse((sqlite.prepare("SELECT value FROM meta WHERE key = 'gnews:11'").get() as { value: string }).value);
  assert.deepEqual([failed.status, failed.attempts], ["failed", 1]);
  assert.equal((sqlite.prepare("SELECT source_url s FROM funding_rounds WHERE id = 11").get() as { s: string }).s.startsWith("https://news.google.com/"), true,
    "an unresolved round keeps its Google link");

  calls.length = 0;
  const again = await resolveGoogleNewsSources(10);
  assert.equal(again.processed, 0, "resolved rounds are done; failed ones wait 7 days");
  assert.equal(calls.length, 0);
  const log = sqlite.prepare("SELECT message FROM sync_logs WHERE sync_type = 'source_resolve' ORDER BY id DESC LIMIT 1").get() as { message: string };
  assert.match(log.message, /^Google News sources: 0 of 0 resolved/);
});

test("nightly step: a 429 stops the batch, the rest waits; a deadline stops before the next round", async () => {
  const { sqlite } = await import("@/db");
  const { resolveGoogleNewsSources } = await import("./source-resolve");
  sqlite.exec(`
    INSERT INTO companies (id, slug, name, tagline, description, website, domain, sector, hq_city, updated_at, hidden_reason) VALUES
      (20, 'aco', 'Aco', 't', 'd', '', '', 'Other', 'Israel', '2026-12-15', NULL);
    INSERT INTO funding_rounds (id, company_id, round_type, amount_usd, announced_date, source_url, created_at) VALUES
      (20, 20, 'Seed', 3000000, '2026-12-01', 'https://news.google.com/rss/articles/CBMiACOAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '2026-12-01'),
      (21, 20, 'Seed', 2000000, '2026-12-02', 'https://news.google.com/rss/articles/CBMiACOBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', '2026-12-02');
  `);
  mockFetch(() => html("", 429));
  const r = await resolveGoogleNewsSources(10);
  assert.equal(r.stopped, "Google News HTTP 429");
  assert.equal(r.failed, 1, "stopped after the first 429");
  assert.equal(sqlite.prepare("SELECT value FROM meta WHERE key = 'gnews:21'").get(), undefined, "the next round was not tried");
  const late = await resolveGoogleNewsSources(10, { deadline: Date.now() - 1 });
  assert.deepEqual([late.stopped, late.resolved, late.failed], ["time limit", 0, 0]);
});
