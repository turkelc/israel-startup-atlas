/**
 * Exit dedupe (exit-dedupe.ts, ingest.ingestExit) and the Israeli check of an acquired company (news-extract).
 * Fixtures: Swarmly (four reports of one deal on 16 Dec 2026, a Cypriot company) and Vetric (Cellebrite, reported in
 * English and in Globes' Hebrew feed), headlines and sources as the live site showed them on 17 Dec 2026.
 * A temporary SQLite file (never data/il-finder.db, never Turso), no Gemini call.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.GEMINI_API_KEY;
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "exit-dedupe-test-")), "test.db");

const GN = (id: string) => `https://news.google.com/rss/articles/${id}?oc=5`;
const SWARMLY = [
  { acquirer: "Israeli defence company", evidence: "Israeli defence company", source: "Philenews", url: GN("swarmly-philenews"),
    title: "Israeli defence company buys 51% of Cypriot drone maker Swarmly - Philenews" },
  { acquirer: "Israeli defense group", evidence: "Israeli defense group", source: "Knews, Kathimerini", url: GN("swarmly-knews"),
    title: "Israeli defense group buys majority stake in Limassol drone maker - Knews, Kathimerini" },
  { acquirer: "SK Group", evidence: "Israel Defense", source: "Israel Defense", url: GN("swarmly-israeldefense"),
    title: "SK Group Acquires Controlling Stake in Cypriot Drone Maker Swarmly - Israel Defense" },
  { acquirer: "Israeli Group", evidence: "Israeli Group", source: "POLITIS - To the point", url: GN("swarmly-politis"),
    title: "Israeli Group Acquires 51% Stake in Cyprus Drone Manufacturer Swarmly - POLITIS - To the point" },
];
const VETRIC_EN = GN("vetric-globes-en");
const VETRIC_HE = "https://www.globes.co.il/news/article.aspx?did=1001567749#utm_source=RSS";

test("buyer names: a description, Hebrew, a name", async () => {
  const { isVagueAcquirer, isHebrewName, acquirerSpecificity, moreSpecificAcquirer, sameAcquirer } = await import("./exit-dedupe");
  for (const n of ["Israeli defence company", "Israeli defense group", "Israeli Group", "an Israeli company", "US private equity firm", "undisclosed buyer", "Tel Aviv-based company"]) {
    assert.equal(isVagueAcquirer(n), true, n);
  }
  for (const n of ["SK Group", "Cellebrite", "Elbit Systems", "Israel Aerospace Industries", "Check Point", "סלברייט"]) assert.equal(isVagueAcquirer(n), false, n);
  assert.equal(isHebrewName("סלברייט"), true);
  assert.equal(isHebrewName("Cellebrite"), false);
  assert.deepEqual(["SK Group", "סלברייט", "Israeli Group"].map(acquirerSpecificity), [2, 1, 0]);
  assert.equal(moreSpecificAcquirer("Israeli defence company", "SK Group"), "SK Group");
  assert.equal(moreSpecificAcquirer("SK Group", "Israeli Group"), "SK Group");
  assert.equal(moreSpecificAcquirer("סלברייט", "Cellebrite"), "Cellebrite");
  assert.equal(moreSpecificAcquirer("Cellebrite", "סלברייט"), "Cellebrite");
  assert.equal(sameAcquirer("Cellebrite Ltd.", "Cellebrite"), true);
  assert.equal(sameAcquirer("Wix", "Monday.com"), false, "two concrete buyer names are not the same name");
});

test("Terra Security: \"Palo Alto\" and \"Palo Alto Networks\" are one buyer; the exit keeps the full name", async () => {
  const { sameBuyerName, extendsName, findSameExit, moreSpecificAcquirer } = await import("./exit-dedupe");
  assert.equal(sameBuyerName("Palo Alto", "Palo Alto Networks"), true);
  assert.equal(sameBuyerName("Palo Alto Networks, Inc.", "Palo Alto"), true);
  assert.equal(extendsName("Palo Alto Networks", "Palo Alto"), true);
  assert.equal(sameBuyerName("Wix", "Wixel Group"), false, "a word, not a letter prefix");
  assert.equal(sameBuyerName("SK", "SK Group"), false, "too short to extend");
  assert.equal(moreSpecificAcquirer("Palo Alto", "Palo Alto Networks"), "Palo Alto Networks");
  assert.equal(moreSpecificAcquirer("Palo Alto Networks", "Palo Alto"), "Palo Alto Networks");
  const stored = [{ id: 206, acquirerName: "Palo Alto Networks", announcedDate: "2026-12-23", exitType: "Acquisition" }];
  assert.equal(findSameExit(stored, { acquirerName: "Palo Alto", announcedDate: "2026-12-23" })?.id, 206);
  assert.equal(findSameExit(stored, { acquirerName: "Palo Alto", announcedDate: "2027-03-01" })?.id, 206, "same buyer: any date");
});

test("same exit: same target within 30 days, whatever the buyer is called", async () => {
  const { findSameExit } = await import("./exit-dedupe");
  const stored = [{ id: 1, acquirerName: "Wix", announcedDate: "2026-12-01", exitType: "Acquisition" }];
  assert.equal(findSameExit(stored, { acquirerName: "Israeli company", announcedDate: "2026-12-20" })?.id, 1);
  assert.equal(findSameExit(stored, { acquirerName: "Israeli company", announcedDate: "2027-01-15" }), undefined, "45 days later");
  assert.equal(findSameExit(stored, { acquirerName: "Monday.com", announcedDate: "2026-12-02" })?.id, 1, "one company is not sold twice in a month");
  assert.equal(findSameExit(stored, { acquirerName: "Monday.com", announcedDate: "2027-02-01" }), undefined, "another buyer, two months later");
  assert.equal(findSameExit(stored, { acquirerName: "Wix", announcedDate: "2027-06-01" })?.id, 1, "same buyer: same exit at any date, as before");
  const ipo = [{ id: 2, acquirerName: "NASDAQ: ABC", announcedDate: "2026-12-01", exitType: "IPO" }];
  assert.equal(findSameExit(ipo, { acquirerName: "Israeli company", announcedDate: "2026-12-02" }), undefined, "an IPO is never merged with an acquisition");
});

test("an acquired company: evidence about the buyer or the outlet is not evidence about the target", async () => {
  const { newCompanyVisibility, evidenceIsNotTheTarget } = await import("./news-extract");
  const { NOT_ISRAELI_IN_SOURCE } = await import("./company-guards");
  for (const s of SWARMLY) {
    const v = newCompanyVisibility(s.evidence, { title: s.title, summary: null, url: s.url, source: s.source }, "acquisition", s.acquirer);
    assert.equal(v.newCompanyHiddenReason, NOT_ISRAELI_IN_SOURCE, s.title);
  }
  // The target's own evidence still counts.
  const vetric = { title: "Cellebrite buys Israeli bootstrapped startup Vetric for $60m - Globes", summary: null, url: VETRIC_EN, source: "Globes" };
  assert.equal(newCompanyVisibility("Israeli bootstrapped startup", vetric, "acquisition", "Cellebrite").newCompanyHiddenReason, null);
  assert.equal(evidenceIsNotTheTarget("Israeli startup", "Israeli startup Acme raises $10m", null, "funding", null), false);
});

test("Swarmly and Vetric: one exit each, the most specific buyer, every source kept; Swarmly hidden for review", async () => {
  const { db } = await import("@/db");
  const { acquisitions, companies } = await import("@/db/schema");
  const { ingestEvent } = await import("./ingest");
  const { newCompanyVisibility } = await import("./news-extract");
  const { hiddenNewCompanies } = await import("./origin-verify");
  const { eq } = await import("drizzle-orm");

  for (const s of SWARMLY) {
    const r = await ingestEvent({
      kind: "acquisition", companyName: "Swarmly", acquirerName: s.acquirer, announcedDate: "2026-12-16", sourceUrl: s.url,
      summary: s.title, tagline: "Cypriot drone maker", sector: "Defense & Autonomy",
      ...newCompanyVisibility(s.evidence, { title: s.title, summary: null, url: s.url, source: s.source }, "acquisition", s.acquirer),
    });
    assert.notEqual(r.status, "skipped");
  }
  const [swarmly] = await db.select().from(companies).where(eq(companies.slug, "swarmly"));
  assert.match(swarmly.hiddenReason ?? "", /^pending review: Israeli origin not stated/);
  const sx = await db.select().from(acquisitions).where(eq(acquisitions.targetCompanyId, swarmly.id));
  assert.equal(sx.length, 1);
  assert.equal(sx[0].acquirerName, "SK Group");
  assert.equal(sx[0].sourceUrl, SWARMLY[0].url);
  assert.deepEqual(JSON.parse(sx[0].otherSources ?? "[]"), SWARMLY.slice(1).map((s) => s.url));
  const review = await hiddenNewCompanies(25);
  assert.deepEqual(review.origin_not_confirmed.items.map((i) => i.name), ["Swarmly"], "listed in the morning health mail");

  await ingestEvent({ kind: "acquisition", companyName: "Vetric", acquirerName: "Cellebrite", announcedDate: "2026-12-16", amountUsd: 60_000_000,
    sourceUrl: VETRIC_EN, summary: "Cellebrite buys Israeli bootstrapped startup Vetric for $60m - Globes - Israel Business News" });
  await ingestEvent({ kind: "acquisition", companyName: "Vetric", acquirerName: "סלברייט", announcedDate: "2026-12-16", amountUsd: 60_000_000,
    sourceUrl: VETRIC_HE, summary: "שלושה יזמים בני 26 מוכרים את הסטארט־אפ שלהם ב־60 מיליון דולר" });
  const [vetric] = await db.select().from(companies).where(eq(companies.slug, "vetric"));
  const vx = await db.select().from(acquisitions).where(eq(acquisitions.targetCompanyId, vetric.id));
  assert.equal(vx.length, 1);
  assert.equal(vx[0].acquirerName, "Cellebrite");
  assert.equal(vx[0].sourceUrl, VETRIC_HE, "the publisher's page is the main source, as for rounds");
  assert.deepEqual(JSON.parse(vx[0].otherSources ?? "[]"), [VETRIC_EN]);
  assert.equal(vx[0].priceUsd, 60_000_000);
  assert.equal(vetric.valuationSource, "Acquisition by Cellebrite");

  // Another buyer name two days later is the same exit (one company is not sold twice in a month): one more source.
  await ingestEvent({ kind: "acquisition", companyName: "Vetric", acquirerName: "Palantir", announcedDate: "2026-12-18", sourceUrl: "https://example.com/other" });
  const after = await db.select().from(acquisitions).where(eq(acquisitions.targetCompanyId, vetric.id));
  assert.equal(after.length, 1);
  assert.equal(after[0].acquirerName, "Cellebrite", "the stored buyer name stays");
  assert.ok(after[0].otherSources?.includes("https://example.com/other"));
  // Months later, another buyer is a second exit.
  await ingestEvent({ kind: "acquisition", companyName: "Vetric", acquirerName: "Palantir", announcedDate: "2027-04-01", sourceUrl: "https://example.com/later" });
  assert.equal((await db.select().from(acquisitions).where(eq(acquisitions.targetCompanyId, vetric.id))).length, 2);
});

test("jobs order: newest posting first across companies, jobs without a date last", async () => {
  const { byPostedDate } = await import("./format");
  const jobs = [
    { title: "A", companyName: "Alpha", postedAt: "2026-12-01T10:00:00Z", firstSeenAt: "2026-12-01T00:00:00Z" },
    { title: "B", companyName: "Beta", postedAt: null, firstSeenAt: "2026-12-16T00:00:00Z" },
    { title: "C", companyName: "Alpha", postedAt: "2026-12-10T08:44:42-05:00", firstSeenAt: null },
    { title: "D", companyName: "Gamma", postedAt: "1765843200", firstSeenAt: null }, // 2025-12-16, epoch seconds
    { title: "E", companyName: "Beta", postedAt: "not a date", firstSeenAt: "2026-12-10T00:00:00Z" },
    { title: "F", companyName: "Delta", postedAt: "2026-12-12", firstSeenAt: null },
  ];
  assert.deepEqual([...jobs].sort(byPostedDate).map((j) => j.title), ["F", "C", "A", "D", "B", "E"]);
});
