/**
 * A round's own publisher article, read for its investors (source-resolve.ts). Fixture: Cyera's round of 16 Dec 2026,
 * whose CTech article carries its text only in the page's JSON-LD articleBody (an excerpt, recorded 2026-12-17).
 * A temporary SQLite file (never data/il-finder.db, never Turso), a mocked fetch, no Gemini call.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.GEMINI_API_KEY; // the heuristic extraction instead of the model
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "primary-test-")), "test.db");

const CYERA_URL = "https://www.calcalistech.com/ctechnews/article/r1uhtklzme";
const ROUNDUP = "https://www.calcalistech.com/ctechnews/article/rq8lzbs4c"; // CTech 2026 funding list
const CYERA_BODY =
  "Israeli cybersecurity company Cyera is raising $1 billion at a valuation of $20 billion in a round led by Israeli venture capital firm Cyberstarts. " +
  "The latest financing, which brings the startup's 2026 funding to $2.4 billion, marks another major leap for the company. " +
  "Cyberstarts is investing $365 million in the round. Other investors include Morgan Stanley, Sequoia, Goldman Sachs, Evolution Equity, Coatue, " +
  "Blackstone, Accel and Temasek, alongside all of the company's existing investors.    The proposed investment follows a remarkable fundraising run for Cyera. " +
  "In June of this year, the company raised $600 million at a $12 billion valuation in a round led by Evolution Equity Partners, with Cyberstarts " +
  "among the participating investors. Three months later, Goldman Sachs Alternatives invested a further $400 million in an extension of the same round.";
// As CTech serves it: no <p> with the story; the text is only in the JSON-LD.
const CYERA_PAGE = `<html><head><title>Cyera raises $1 billion at $20 billion valuation, bringing 2026 funding to $2.4 billi | Ctech</title>
<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "NewsArticle", headline: "Cyera raises $1 billion", articleBody: CYERA_BODY })}</script>
</head><body><div id="root"></div></body></html>`;

const calls: string[] = [];
function mockFetch(pages: Record<string, string>) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    return url in pages ? new Response(pages[url], { status: 200, headers: { "Content-Type": "text/html" } }) : new Response("", { status: 404 });
  }) as typeof fetch;
}

test("article text: a page without paragraphs gives its JSON-LD articleBody", async () => {
  const { articleBodyFromJsonLd, fetchArticleText } = await import("./deal-extractor");
  assert.equal(articleBodyFromJsonLd(['{"@graph":[{"@type":"WebPage"},{"articleBody":"Body  text"}]}', "not json"]), "Body text");
  assert.equal(articleBodyFromJsonLd([]), "");
  mockFetch({ [CYERA_URL]: CYERA_PAGE });
  const a = await fetchArticleText(CYERA_URL);
  assert.match(a.text, /Other investors include Morgan Stanley, Sequoia, Goldman Sachs/);
  mockFetch({ "https://x.example/a": `<html><body><p>${"Paragraph text that is long enough to count. ".repeat(10)}</p><script type="application/ld+json">{"articleBody":"short"}</script></body></html>` });
  assert.doesNotMatch((await fetchArticleText("https://x.example/a")).text, /short/, "readable paragraphs win");
});

test("extraction without a model: the lead without its description, and 'other investors include'", async () => {
  const { heuristicExtract, leadWrittenIn } = await import("./round-verify");
  const x = heuristicExtract(CYERA_BODY);
  assert.deepEqual(x.lead_investors, ["Cyberstarts"]);
  assert.deepEqual(x.investors, ["Morgan Stanley", "Sequoia", "Goldman Sachs", "Evolution Equity", "Coatue", "Blackstone", "Accel", "Temasek"]);
  assert.equal(leadWrittenIn(CYERA_BODY, "Cyberstarts"), true, "led by Israeli venture capital firm Cyberstarts");
  assert.equal(leadWrittenIn(CYERA_BODY, "Morgan Stanley"), false);
  assert.equal(leadWrittenIn(CYERA_BODY, "Temasek"), false);
  assert.equal(leadWrittenIn("The round was co-led by Index Ventures and J.P. Morgan.", "J.P. Morgan"), true);
  assert.equal(leadWrittenIn("Acme Capital led the round, with Beta Partners joining.", "Acme Capital"), true);
  assert.equal(leadWrittenIn("Acme Capital led the round, with Beta Partners joining.", "Beta Partners"), false);
  assert.equal(leadWrittenIn("It was led by Acme. Beta also invested.", "Beta"), false, "not across sentences");
  assert.equal(leadWrittenIn("Beta Partners was the lead investor.", "Beta Partners"), true);
});

test("investor key: 'Goldman' is Goldman Sachs; Goldman Sachs Growth stays apart", async () => {
  const { investorKey, aliasKey } = await import("./investor-key");
  assert.equal(investorKey("Goldman"), investorKey("Goldman Sachs"));
  assert.equal(investorKey("Goldman."), investorKey("Goldman Sachs"));
  assert.notEqual(investorKey("Goldman Sachs Growth"), investorKey("Goldman Sachs"));
  assert.equal(aliasKey("Goldman"), aliasKey("Goldman Sachs"));
});

test("Cyera: the round's CTech article gives its investors, Cyberstarts as lead; existing investors are reused", async () => {
  const { sqlite } = await import("@/db");
  const { resolveRoundSources, readNewRoundSources, sourceQueue } = await import("./source-resolve");
  sqlite.exec(`
    INSERT INTO companies (id, slug, name, tagline, description, website, domain, sector, hq_city, updated_at, hidden_reason) VALUES
      (1, 'cyera', 'Cyera', 'Data security', 'd', 'https://cyera.com', 'cyera.com', 'Cybersecurity', 'Tel Aviv', '2026-12-16', NULL),
      (2, 'listco', 'Listco', 't', 'd', '', '', 'Other', 'Israel', '2026-12-16', NULL),
      (3, 'doneco', 'Doneco', 't', 'd', '', '', 'Other', 'Israel', '2026-12-16', NULL);
    INSERT INTO investors (id, slug, name, type, hq_country, focus_sectors) VALUES
      (147, 'goldman-sachs', 'Goldman Sachs', 'Corporate VC', '—', '[]'),
      (297, 'sequoia-capital', 'Sequoia Capital', 'VC', '—', '[]'),
      (360, 'evolution-equity-partners', 'Evolution Equity Partners', 'VC', '—', '[]');
    INSERT INTO funding_rounds (id, company_id, round_type, amount_usd, post_money_valuation_usd, announced_date, source_url, verify_status, created_at) VALUES
      (500, 1, 'Undisclosed', 1000000000, 20000000000, '2026-12-16', '${CYERA_URL}', 'no matching article', '2026-12-16T05:10:00.000Z'),
      (501, 2, 'Seed', 3000000000, NULL, '2026-12-01', '${ROUNDUP}', NULL, '2026-12-01T00:00:00.000Z'),
      (502, 3, 'Seed', 2000000, NULL, '2026-12-01', 'https://www.globes.co.il/news/article.aspx?did=1', NULL, '2026-12-01T00:00:00.000Z');
    INSERT INTO round_investors (round_id, investor_id, is_lead) VALUES (502, 297, 1);
  `);
  const rounds = sqlite.prepare("SELECT id, company_id companyId, source_url sourceUrl, amount_usd amountUsd, announced_date announcedDate, round_type roundType FROM funding_rounds").all() as { id: number; companyId: number; sourceUrl: string | null; amountUsd: number | null; announcedDate: string; roundType: string }[];
  assert.deepEqual(sourceQueue(rounds, new Set([1, 2, 3]), new Set([502]), new Map()).map((q) => `${q.kind}:${q.round.id}`), ["article:500"],
    "the roundup list and a round that has investors are left out");

  mockFetch({ [CYERA_URL]: CYERA_PAGE });
  calls.length = 0;
  // The quick run: only rounds it added itself.
  const before = await readNewRoundSources("2026-12-16T06:00:00.000Z");
  assert.equal(before.processed, 0, "added before this run: left for the full run");
  const quick = await readNewRoundSources("2026-12-16T05:00:00.000Z");
  assert.deepEqual({ read: quick.read, investors: quick.investors }, { read: 1, investors: 9 });
  assert.deepEqual(calls, [CYERA_URL], "one page; no Google request");

  const inv = sqlite.prepare("SELECT i.id, i.name, ri.is_lead lead, ri.source_urls urls FROM round_investors ri JOIN investors i ON i.id = ri.investor_id WHERE ri.round_id = 500 ORDER BY ri.is_lead DESC, i.name").all() as { id: number; name: string; lead: number; urls: string }[];
  assert.deepEqual(inv.map((i) => [i.name, i.lead]), [
    ["Cyberstarts", 1], ["Accel", 0], ["Blackstone", 0], ["Coatue", 0], ["Evolution Equity Partners", 0], ["Goldman Sachs", 0],
    ["Morgan Stanley", 0], ["Sequoia Capital", 0], ["Temasek", 0],
  ]);
  assert.deepEqual(inv.filter((i) => [147, 297, 360].includes(i.id)).map((i) => i.id).sort(), [147, 297, 360], "Goldman Sachs, Sequoia, Evolution Equity: the existing records");
  assert.ok(inv.every((i) => JSON.parse(i.urls)[0] === CYERA_URL), "each investor cites the article");
  assert.equal((sqlite.prepare("SELECT COUNT(*) n FROM investors WHERE name LIKE 'Goldman%'").get() as { n: number }).n, 1);
  const state = JSON.parse((sqlite.prepare("SELECT value FROM meta WHERE key = 'primary:500'").get() as { value: string }).value);
  assert.deepEqual([state.status, state.url, state.investors], ["read", CYERA_URL, 9]);

  calls.length = 0;
  const full = await resolveRoundSources(40);
  // The article is read once. The round is still "Undisclosed" (this article names no stage), so the full run looks
  // its stage up in the other reports (round-type-text.test.ts), without fetching the CTech page again.
  assert.deepEqual([full.processed, full.read], [1, 0]);
  assert.ok(!calls.includes(CYERA_URL), "the full run does not read the article again");
});

test("a 'Goldman' named by a later article joins Goldman Sachs, not a new investor", async () => {
  const { sqlite } = await import("@/db");
  const { investorsFromArticle } = await import("./round-verify");
  sqlite.exec(`
    INSERT INTO funding_rounds (id, company_id, round_type, amount_usd, announced_date, source_url, created_at) VALUES
      (510, 1, 'Series G extension', 400000000, '2026-09-22', 'https://example.com/cyera-sept', '2026-09-22');
  `);
  const n = await investorsFromArticle(510, { url: "https://example.com/cyera-sept", source: "example.com", text: "Cyera raised $400 million in a round led by Goldman. The extension follows the June round." });
  assert.equal(n, 1);
  const rows = sqlite.prepare("SELECT i.name, ri.is_lead lead FROM round_investors ri JOIN investors i ON i.id = ri.investor_id WHERE ri.round_id = 510").all();
  assert.deepEqual(rows, [{ name: "Goldman Sachs", lead: 1 }]);
});
