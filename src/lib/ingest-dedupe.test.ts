/** ingestEvent merges duplicate rounds, on a temporary SQLite file (never data/il-finder.db, never Turso). */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ingest-dedupe-test-")), "test.db");

const ev = (over: Record<string, unknown>) => ({
  kind: "funding" as const, companyName: "Apptor", companyWebsite: "https://apptor.example", announcedDate: "2026-12-08",
  roundType: "Seed", amountUsd: 5_500_000, leadInvestors: [], otherInvestors: [], sourceUrl: "https://news.example/seed", ...over,
});

test("Apptor: the Seed part merges into the Pre-Seed + Seed round; Sett keeps two rounds", async () => {
  const { sqlite } = await import("@/db");
  assert.equal(sqlite.name, process.env.DATABASE_PATH);
  const { ingestEvent } = await import("./ingest");
  const rows = (slug: string) => sqlite.prepare("SELECT r.* FROM funding_rounds r JOIN companies c ON c.id = r.company_id WHERE c.slug = ? ORDER BY r.id").all(slug) as Record<string, unknown>[];

  await ingestEvent(ev({ roundType: "Pre-Seed + Seed", amountUsd: 7_000_000, sourceUrl: "https://news.example/combined", leadInvestors: ["Lead VC"] }));
  const r = await ingestEvent(ev({ leadInvestors: ["Other VC"] }));
  assert.equal(r.status, "merged");
  const a = rows("apptor");
  assert.equal(a.length, 1, "no second row");
  assert.equal(a[0].round_type, "Pre-Seed + Seed");
  assert.equal(a[0].amount_usd, 7_000_000);
  assert.deepEqual(JSON.parse(String(a[0].verify_sources)), ["https://news.example/seed"], "the second article is kept as a source");
  assert.match(String(a[0].notes), /Also reported as Seed \$5\.5M \(https:\/\/news\.example\/seed\)/);
  const inv = sqlite.prepare("SELECT count(*) n FROM round_investors WHERE round_id = ?").get(a[0].id as number) as { n: number };
  assert.equal(inv.n, 2, "investors from both reports");

  // The other order: the part first, then the combined round takes over the type and total.
  await ingestEvent(ev({ companyName: "Bettor", companyWebsite: "https://bettor.example" }));
  await ingestEvent(ev({ companyName: "Bettor", companyWebsite: "https://bettor.example", roundType: "Pre-Seed + Seed", amountUsd: 7_000_000, sourceUrl: "https://news.example/combined2" }));
  const b = rows("bettor");
  assert.equal(b.length, 1);
  assert.equal(b[0].round_type, "Pre-Seed + Seed");
  assert.equal(b[0].amount_usd, 7_000_000);
  assert.match(String(b[0].notes), /Also reported as Seed \$5\.5M/);

  await ingestEvent(ev({ companyName: "Sett", companyWebsite: "https://sett.example", roundType: "Seed", amountUsd: 12e6, announcedDate: "2025-05" }));
  await ingestEvent(ev({ companyName: "Sett", companyWebsite: "https://sett.example", roundType: "Series A", amountUsd: 15e6, announcedDate: "2025-05", sourceUrl: "https://news.example/a" }));
  assert.equal(rows("sett").length, 2);
});

test("the same round from a Google News link and the publisher's link: one round, two sources, the publisher's first", async () => {
  const { sqlite } = await import("@/db");
  const { ingestEvent, preferPublisher } = await import("./ingest");
  const rows = (slug: string) => sqlite.prepare("SELECT r.* FROM funding_rounds r JOIN companies c ON c.id = r.company_id WHERE c.slug = ? ORDER BY r.id").all(slug) as Record<string, unknown>[];
  const gn = "https://news.google.com/rss/articles/CBMiZ0FVX3lxTE5r?oc=5";
  const pub = "https://www.calcalistech.com/ctechnews/article/shopperai";
  const shopper = { companyName: "ShopperAI", companyWebsite: null, roundType: "Seed", amountUsd: 9_000_000, announcedDate: "2026-12-14" };

  // Google News first (published date), then the publisher's feed a day later.
  assert.equal((await ingestEvent(ev({ ...shopper, sourceUrl: gn }))).status, "inserted");
  assert.equal((await ingestEvent(ev({ ...shopper, sourceUrl: pub, announcedDate: "2026-12-15" }))).status, "merged");
  assert.equal((await ingestEvent(ev({ ...shopper, sourceUrl: gn }))).status, "merged", "the same link again changes nothing");
  const a = rows("shopperai");
  assert.equal(a.length, 1, "one round");
  assert.equal(a[0].source_url, pub, "the publisher's page is the main source");
  assert.deepEqual(JSON.parse(String(a[0].verify_sources)), [gn], "the Google News link is kept, once");
  assert.equal((sqlite.prepare("SELECT count(*) n FROM companies WHERE slug LIKE 'shopperai%'").get() as { n: number }).n, 1, "one company");

  // The other order: the publisher first stays first.
  await ingestEvent(ev({ ...shopper, companyName: "CartCo", sourceUrl: pub + "-cart" }));
  await ingestEvent(ev({ ...shopper, companyName: "CartCo", sourceUrl: gn + "&cart" }));
  const b = rows("cartco");
  assert.equal(b.length, 1);
  assert.equal(b[0].source_url, pub + "-cart");
  assert.deepEqual(JSON.parse(String(b[0].verify_sources)), [gn + "&cart"]);

  assert.deepEqual(preferPublisher({ sourceUrl: gn, others: ["https://a.example/x"] }), { sourceUrl: "https://a.example/x", others: [gn] });
  assert.deepEqual(preferPublisher({ sourceUrl: gn, others: [] }), { sourceUrl: gn, others: [] }, "no publisher link: unchanged");
});

test("a new company from a trusted outlet is created visible with the outlet and link as evidence", async () => {
  const { sqlite } = await import("@/db");
  const { ingestEvent } = await import("./ingest");
  await ingestEvent(ev({ companyName: "Visibleco", companyWebsite: null, sourceUrl: "https://www.calcalistech.com/v", newCompanyHiddenReason: null,
    newCompanyIsraelEvidence: "Reported by CTech: https://www.calcalistech.com/v" }));
  const c = sqlite.prepare("SELECT hidden_reason, israel_evidence FROM companies WHERE slug = 'visibleco'").get() as Record<string, unknown>;
  assert.deepEqual(c, { hidden_reason: null, israel_evidence: "Reported by CTech: https://www.calcalistech.com/v" });
  await ingestEvent(ev({ companyName: "Visibleco", companyWebsite: null, sourceUrl: "https://x.example/v", newCompanyIsraelEvidence: "other" }));
  assert.equal((sqlite.prepare("SELECT israel_evidence e FROM companies WHERE slug = 'visibleco'").get() as { e: string }).e,
    "Reported by CTech: https://www.calcalistech.com/v", "an existing company's evidence is not overwritten");
});

test("a description, a known foreign company or an investor's name: created hidden even from a trusted outlet", async () => {
  const { sqlite } = await import("@/db");
  const { ingestEvent } = await import("./ingest");
  const { hiddenNewCompanies } = await import("./origin-verify");
  sqlite.prepare("INSERT INTO investors (slug, name, type, hq_country) VALUES ('r-squared-ventures', 'R-Squared Ventures', 'VC', 'Israel')").run();
  const trusted = { newCompanyHiddenReason: null, companyWebsite: null };
  await ingestEvent(ev({ ...trusted, companyName: "Former IDF cyber officers", amountUsd: 10_000_000, sourceUrl: "https://www.calcalistech.com/idf",
    newCompanyIsraelEvidence: "Reported by CTech: https://www.calcalistech.com/idf" }));
  await ingestEvent(ev({ ...trusted, companyName: "Anthropic", kind: "ipo", sourceUrl: "https://www.calcalistech.com/ipo", acquirer: "NASDAQ" }));
  await ingestEvent(ev({ ...trusted, companyName: "R-Squared", amountUsd: 50_000_000, sourceUrl: "https://www.calcalistech.com/rsq" }));
  await ingestEvent(ev({ ...trusted, companyName: "ShopperAI", amountUsd: 9_000_000, sourceUrl: "https://www.calcalistech.com/shop" }));
  const reason = (slug: string) => (sqlite.prepare("SELECT hidden_reason r FROM companies WHERE slug = ?").get(slug) as { r: string | null } | undefined)?.r;
  assert.equal(reason("former-idf-cyber-officers"), 'pending review: name looks like a description (starts with "former")');
  assert.equal(reason("anthropic"), "pending review: name of a known foreign company");
  assert.equal(reason("r-squared"), "pending review: name matches an investor");
  assert.equal(reason("shopperai"), null, "a real name from a trusted outlet stays visible");
  assert.equal((sqlite.prepare("SELECT COUNT(*) n FROM funding_rounds r JOIN companies c ON c.id = r.company_id WHERE c.slug = 'former-idf-cyber-officers'").get() as { n: number }).n, 1,
    "the round is kept with its source (hidden with the company), never dropped");
  const h = await hiddenNewCompanies();
  assert.deepEqual(h.suspect_name.items.map((i) => i.slug).sort(), ["anthropic", "former-idf-cyber-officers", "r-squared"]);
  const idf = h.suspect_name.items.find((i) => i.slug === "former-idf-cyber-officers")!;
  assert.equal(idf.source_url, "https://www.calcalistech.com/idf");
  assert.equal(idf.reason, 'name looks like a description (starts with "former")');
});
