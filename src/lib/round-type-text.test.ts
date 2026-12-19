/**
 * A round's type from the articles that report it (round-type-text.ts) and the nightly backfill of "Undisclosed"
 * rounds (source-resolve.ts). Fixture: Cyera's round of 16 Dec 2026 ($1B at $20B), recorded as "Undisclosed": CTech's
 * article names no stage; other outlets' headlines say "Series H" (pulse2.com, techfundingnews.com, 17 Dec 2026).
 * A temporary SQLite file (never data/il-finder.db, never Turso), a mocked fetch, no Gemini call.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.GEMINI_API_KEY;
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "round-type-text-test-")), "test.db");

const CTECH = "https://www.calcalistech.com/ctechnews/article/r1uhtklzme";
const CTECH_BODY =
  "Israeli cybersecurity company Cyera is raising $1 billion at a valuation of $20 billion in a round led by Israeli venture capital firm Cyberstarts. " +
  "In June of this year, the company raised $600 million at a $12 billion valuation in a round led by Evolution Equity Partners.";
const PULSE2 = "https://pulse2.com/cyera-raises-1-billion-series-h-at-20-billion-valuation-to-secure-the-agentic-enterprise-with-ai-data-security/";
const PULSE2_TITLE = "Cyera Raises $1 Billion Series H At $20 Billion Valuation To Secure The Agentic Enterprise With AI Data Security";
const TFN_TEXT =
  "Cyera has raised a $1 billion Series H round at a $20 billion valuation, led by Cyberstarts. " +
  "The round follows a $600 million Series G in June at a $12 billion valuation, and a $400 million extension in September.";

test("the stage written in the sentence with this round's amount", async () => {
  const { roundTypeWrittenIn, roundTypeFromArticles } = await import("./round-type-text");
  assert.deepEqual(roundTypeWrittenIn(TFN_TEXT, 1e9), { type: "Series H", quote: "Series H round" });
  assert.equal(roundTypeWrittenIn(TFN_TEXT, 600e6)?.type, "Series G", "the June round's own sentence");
  assert.equal(roundTypeWrittenIn(CTECH_BODY, 1e9), null, "CTech names no stage: nothing is guessed from earlier rounds");
  assert.equal(roundTypeWrittenIn(`${PULSE2_TITLE}. `, 1e9)?.type, "Series H", "a headline");
  assert.equal(roundTypeWrittenIn("Acme raised $1.2 billion in its latest round. A Series D came in 2025.", 1.2e9), null, "the stage is in another sentence");
  assert.equal(roundTypeWrittenIn("Acme raises $5 million seed round\nAcme, founded in 2024, plans a Series A next year.", null)?.type, "Seed", "without an amount: the headline");
  assert.equal(roundTypeWrittenIn("Ora Raises $75M Across Seed and Series A to Build an Agent-Ready Web", 75e6)?.type, "Seed + Series A", "a combined round, as written");
  assert.equal(roundTypeWrittenIn("Acme raised $20 million, a Series A. Its seed came in 2024 with $20 million too, before a Series B talk.", 20e6), null, "two stages in sentences with the amount: nothing settled");
  assert.equal(roundTypeWrittenIn("Acme raised $8 million from seed-stage investor Foo Ventures.", 8e6), null, "seed-stage is not a seed round");
  assert.equal(roundTypeWrittenIn("Acme closes a $30 million Series B extension.", 30e6)?.type, "Series B extension");
  assert.equal(roundTypeWrittenIn("Acme closes a $30 million Series A-1 round.", 30e6)?.type, "Series A");
  assert.equal(roundTypeWrittenIn("Acme lands $50M Series C", 50e6)?.type, "Series C");
  assert.equal(roundTypeFromArticles([{ url: "a", text: "Acme raises $10M Series A." }, { url: "b", text: "Acme raises $10M Series B." }], 10e6), null, "articles disagree");
  assert.deepEqual(roundTypeFromArticles([{ url: "a", text: CTECH_BODY }, { url: "b", text: TFN_TEXT }], 1e9), { type: "Series H", quote: "Series H round", url: "b" });
});

test("another round's valuation, or another story after ' | ', does not name this round's stage (19 Dec backfill)", async () => {
  const { roundTypeWrittenIn, roundTypeFromArticles } = await import("./round-type-text");
  // Google News headlines for Cyera's $1B round at $20B: one is the earlier $1B Series G at $12B.
  const H = { url: "securities.io", text: "Cyera Secures $1 Billion Series H at $20 Billion Valuation" };
  const G = { url: "older", text: "Cyera lands $1B Series G at $12B valuation as cyber funding surges" };
  assert.equal(roundTypeFromArticles([H, G], 1e9), null, "without the valuation the two stages conflict");
  assert.deepEqual(roundTypeFromArticles([H, G], 1e9, 20e9), { type: "Series H", quote: "Series H", url: "securities.io" });
  assert.equal(roundTypeWrittenIn(G.text, 1e9, 20e9), null, "$12B is not this round's $20B");
  assert.equal(roundTypeWrittenIn("Acme raises $10M Series A at a valuation of $95 million", 10e6, 100e6)?.type, "Series A", "within 10%");
  assert.equal(roundTypeWrittenIn("Acme raises $10M Series A, valued at $300 million", 10e6, 100e6), null, "valued at");
  assert.equal(roundTypeWrittenIn("Acme raises $10M Series A", 10e6, 100e6)?.type, "Series A", "no valuation stated: the amount decides");
  // A newsletter headline that joins two stories (Antidote Health, 3 Dec 2026).
  const both = "Antidote Health Secures $200M at $1.2B Valuation | Fault Line Announces £2.3M Pre-Seed Round";
  assert.equal(roundTypeWrittenIn(both, 200e6), null, "the Pre-Seed is Fault Line's");
  assert.equal(roundTypeWrittenIn("Antidote Health Raises $200M Series B | Other Co raises $5M", 200e6)?.type, "Series B");
  // A stage written right after a smaller amount is that part's (Capitolis, Novella).
  assert.equal(roundTypeWrittenIn("Capitolis has raised $220 million in new financing, including a $120 million Series E equity round that values the company at $1.9 billion.", 220e6), null);
  assert.equal(roundTypeWrittenIn("Novella has raised $21 million to date, including a recently closed $16 million Series A round.", 21e6), null);
  assert.equal(roundTypeWrittenIn("Novella has raised $21 million to date, including a recently closed $16 million Series A round.", 16e6)?.type, "Series A", "the $16 million round itself");
  assert.equal(roundTypeWrittenIn("Upwind Security closes $400M Series C at $3.8B valuation", 400e6, 3.8e9)?.type, "Series C");
  assert.equal(roundTypeWrittenIn("Act Security emerged from stealth with $60M across a $20M seed and $40M Series A. ChipAgents raised $60 million in Series A2 funding.", 60e6), null, "a sum of two rounds settles nothing, whatever else the page says");
  assert.equal(roundTypeWrittenIn("The capital raised consists of a $16 million pre-Seed round led by Index Ventures, and an expanded Seed round that brought total funding to $66 million.", 66e6), null, "NewCore");
  assert.equal(roundTypeWrittenIn("Acme raised $40 million in a Series B", 40e6)?.type, "Series B", "\"in a\" after this round's amount");
});

test("Cyera backfill: the full run finds 'Series H' in another report's headline, notes the source, no model call", async () => {
  const { sqlite } = await import("@/db");
  const { resolveRoundSources } = await import("./source-resolve");
  sqlite.exec(`
    INSERT INTO companies (id, slug, name, tagline, description, website, domain, sector, hq_city, updated_at, hidden_reason) VALUES
      (1, 'cyera', 'Cyera', 'Data security', 'd', 'https://cyera.com', 'cyera.com', 'Cybersecurity', 'Tel Aviv', '2026-12-16', NULL);
    INSERT INTO investors (id, slug, name, type, hq_country, focus_sectors) VALUES (1, 'cyberstarts', 'Cyberstarts', 'VC', '—', '[]');
    INSERT INTO funding_rounds (id, company_id, round_type, amount_usd, post_money_valuation_usd, announced_date, source_url, verify_status, notes, created_at) VALUES
      (600, 1, 'Undisclosed', 1000000000, 20000000000, '2026-12-16', '${CTECH}', 'no matching article', 'Also reported as Undisclosed', '2026-12-16T05:10:00.000Z'),
      (601, 1, 'Series G', 600000000, 12000000000, '2026-06-10', 'https://www.crn.com/x', '5 sources', NULL, '2026-06-10T00:00:00.000Z');
    INSERT INTO round_investors (round_id, investor_id, is_lead) VALUES (600, 1, 1), (601, 1, 0);
    INSERT INTO meta (key, value) VALUES ('primary:600', '{"status":"read","url":"${CTECH}","at":"2026-12-17T00:00:00.000Z","investors":9}');
  `);
  const calls: string[] = [];
  const rss = `<rss><channel><item><title>${PULSE2_TITLE} - Pulse 2.0</title><link>https://news.google.com/rss/articles/CBMipulse2?oc=5</link>` +
    `<source url="https://pulse2.com">Pulse 2.0</source><description>Cyera raised $1 billion</description></item></channel></rss>`;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    if (url.startsWith("https://news.google.com/rss/search")) return new Response(rss, { status: 200, headers: { "Content-Type": "application/rss+xml" } });
    if (url.startsWith("https://news.google.com/rss/articles/")) return new Response("", { status: 302, headers: { Location: PULSE2 } });
    return new Response("", { status: 404 });
  }) as typeof fetch;

  const r = await resolveRoundSources(40);
  assert.deepEqual([r.processed, r.typed], [1, 1], "only the Undisclosed round; the Series G round is left alone");
  assert.ok(!calls.includes(CTECH), "the CTech page, already read for the investors, is not fetched again");
  const row = sqlite.prepare("SELECT round_type t, notes FROM funding_rounds WHERE id = 600").get() as { t: string; notes: string };
  assert.equal(row.t, "Series H");
  assert.match(row.notes, /^Also reported as Undisclosed · Round type "Series H" as written in https:\/\/(news\.google\.com|pulse2\.com)\//);
  const company = sqlite.prepare("SELECT last_round_type t FROM companies WHERE id = 1").get() as { t: string };
  assert.equal(company.t, "Series H", "the company's last round type is recomputed");
  const state = JSON.parse((sqlite.prepare("SELECT value FROM meta WHERE key = 'rtype:600'").get() as { value: string }).value);
  assert.deepEqual([state.status, state.type], ["read", "Series H"]);
  const log = sqlite.prepare("SELECT message FROM sync_logs WHERE sync_type = 'source_resolve' ORDER BY id DESC").get() as { message: string };
  assert.match(log.message, /Undisclosed round types: 1 of 1 found in their reports/);

  calls.length = 0;
  assert.equal((await resolveRoundSources(40)).processed, 0, "looked up once");
  assert.equal(calls.length, 0);
});

test("the round's own article sets the stage when it is read for investors", async () => {
  const { sqlite } = await import("@/db");
  const { investorsFromArticle } = await import("./round-verify");
  sqlite.exec(`INSERT INTO funding_rounds (id, company_id, round_type, amount_usd, announced_date, source_url, created_at) VALUES
    (610, 1, 'Undisclosed', 1000000000, '2026-12-16', 'https://techfundingnews.com/x', '2026-12-16')`);
  await investorsFromArticle(610, { url: "https://techfundingnews.com/x", source: "techfundingnews.com", text: TFN_TEXT });
  assert.equal((sqlite.prepare("SELECT round_type t FROM funding_rounds WHERE id = 610").get() as { t: string }).t, "Series H");
});
