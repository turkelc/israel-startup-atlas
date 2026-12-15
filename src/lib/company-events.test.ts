/**
 * Company events (Part C) on a temporary SQLite file (never data/il-finder.db, never Turso): word-for-word checks,
 * one event with several sources, idempotent re-runs, Atlas-only matching, 14-day expiry, reads for the site.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.GEMINI_API_KEY;
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "company-events-test-")), "test.db");

test("the Turso migration file matches the local DDL", async () => {
  const { COMPANY_EVENTS_DDL } = await import("@/db/events-ddl");
  const file = fs.readFileSync("data/migrations/2026-12-16-company-events/migrate.sql", "utf8");
  const strip = (s: string) => s.split("\n").filter((l) => !l.startsWith("--")).join("\n").replace(/\s+/g, " ").trim();
  assert.equal(strip(file), strip(COMPANY_EVENTS_DDL));
  assert.ok(fs.existsSync("data/migrations/2026-12-16-company-events/rollback.sql"));
  assert.ok(fs.existsSync("data/migrations/2026-12-16-company-events/README.md"));
});

test("key facts must be in the text word for word, per type", async () => {
  const { missingKeyFacts, cleanDetails } = await import("./company-events");
  const h = "Wiz appoints Dana Levi as Chief Marketing Officer";
  assert.deepEqual(missingKeyFacts("executive_appointment", { person: "Dana Levi", title: "Chief Marketing Officer" }, "Wiz", h), []);
  assert.deepEqual(missingKeyFacts("executive_appointment", { person: "Dana Levi", title: "CMO" }, "Wiz", h), ["title"], "a paraphrased title is not verified");
  assert.deepEqual(missingKeyFacts("executive_appointment", { person: "Dana Levy", title: "Chief Marketing Officer" }, "Wiz", h), ["person"]);
  assert.deepEqual(missingKeyFacts("office_opening", { country: "Japan" }, "Wiz", "Wiz opens Tokyo office, expanding into Japan"), []);
  assert.deepEqual(missingKeyFacts("office_opening", { city: "Tokyo" }, "Wiz", "Wiz expands to Asia"), ["country or city"]);
  assert.deepEqual(missingKeyFacts("hiring_plan", { headcount: "200 employees" }, "Wiz", "Wiz plans to hire 200 employees in Israel"), []);
  assert.deepEqual(missingKeyFacts("hiring_plan", {}, "Wiz", "Wiz plans to hire"), ["headcount (not given)"]);
  assert.deepEqual(missingKeyFacts("partnership", { partner: "Google Cloud" }, "Wiz", "Wiz and Google Cloud team up"), []);
  assert.deepEqual(missingKeyFacts("company_acquisition", { acquired: "Gem Security" }, "Wiz", "Wiz buys Gem Security for $350M"), []);
  assert.deepEqual(missingKeyFacts("layoff", {}, "Wiz", "Wiz lays off 50 employees"), []);
  assert.deepEqual(missingKeyFacts("layoff", {}, "Wiz", "Wiz reorganizes its sales team"), ["a layoff phrase"]);
  assert.deepEqual(missingKeyFacts("product_launch", { product: "Wiz Code" }, "Acme", "Wiz launches Wiz Code"), ["company name"]);
  assert.deepEqual(missingKeyFacts("executive_appointment", { person: "Dana Levi", title: "VP R&D" }, "Wiz", "Wiz names Dana Levi VP R&D"), []);
  assert.equal(cleanDetails({ function: "Astronauts", person: "  Dana   Levi " }).function, null, "functions only from the known list");
  assert.equal(cleanDetails({ person: "  Dana   Levi " }).person, "Dana Levi");
});

test("an event is recorded only for a visible Atlas company named in the headline", async () => {
  const { matchCompany } = await import("./company-events");
  const all = [
    { id: 1, slug: "wiz", name: "Wiz", hiddenReason: null },
    { id: 2, slug: "hidden-co", name: "Hidden Co", hiddenReason: "not an Israeli company" },
    { id: 3, slug: "monday-com", name: "monday.com", hiddenReason: null },
  ];
  assert.equal(matchCompany("Wiz", "Wiz appoints Dana Levi as CMO", all)?.id, 1);
  assert.equal(matchCompany("Hidden Co", "Hidden Co opens office", all), null, "hidden companies get no events");
  assert.equal(matchCompany("Unknown Startup", "Unknown Startup opens office", all), null, "no new company from an event");
  assert.equal(matchCompany("Wiz", "Another company appoints a CMO", all), null, "the name must be in the headline");
  assert.equal(matchCompany("Monday.com", "monday.com launches monday AI", all)?.id, 3);
  // Found in the idempotency run: an eVTOL maker called AIR was matched to AIR Security (name-matching drops "Security").
  const more = [...all, { id: 4, slug: "air-security", name: "AIR Security", hiddenReason: null }, { id: 5, slug: "gong-io", name: "Gong Inc", hiddenReason: null }];
  assert.equal(matchCompany("AIR", "Israeli eVTOL Developer AIR Officially Opens Its US Headquarters in Florida", more), null);
  assert.equal(matchCompany("AIR Security", "AIR Security opens a London office", more)?.id, 4);
  assert.equal(matchCompany("Gong", "Gong names a new CFO", more)?.id, 5, "a legal form may be missing from the headline");
  assert.equal(matchCompany("Wiz", "Wizard Labs appoints a CMO", more), null, "whole words only");
});

test("one event with several sources; idempotent; a new event after 30 days; verification upgrades", async () => {
  const { sqlite } = await import("@/db");
  const E = await import("./company-events");
  sqlite.exec(`
    INSERT INTO companies (id, slug, name, tagline, description, website, domain, sector, hq_city, updated_at, hidden_reason)
    VALUES (1, 'wiz', 'Wiz', 'Cloud security', 'd', 'https://wiz.io', 'wiz.io', 'Cybersecurity', 'Tel Aviv', '2026-12-13', NULL);
  `);
  const src = (url: string, title: string, publishedAt = "2026-12-10T08:00:00Z") => ({ url, title, outlet: "CTech", publishedAt, text: title });
  const base = { companyId: 1, companyName: "Wiz", type: "executive_appointment" as const, details: { person: "Dana Levi", title: "Chief Marketing Officer", function: "Marketing & Growth" } };

  const a = await E.recordNewsEvent({ ...base, eventDate: "2026-12-10", source: src("https://news.google.com/rss/articles/x", "Wiz names Dana Levi CMO") });
  assert.equal(a.status, "inserted");
  assert.equal(a.verified, false, "title not word for word: needs review");
  const again = await E.recordNewsEvent({ ...base, eventDate: "2026-12-10", source: src("https://news.google.com/rss/articles/x", "Wiz names Dana Levi CMO") });
  assert.equal(again.status, "merged");
  const one = (q: string) => sqlite.prepare(q).get() as any;
  assert.equal(one("SELECT COUNT(*) n FROM company_event_sources").n, 1, "the same URL is never added twice");
  // Found in the idempotency run: the second extraction of the same headline worded a detail differently.
  const reworded = await E.recordNewsEvent({ ...base, details: { person: "D. Levi", title: "CMO" }, eventDate: "2026-12-10", source: src("https://news.google.com/rss/articles/x", "Wiz names Dana Levi CMO") });
  assert.deepEqual([reworded.status, reworded.eventId], ["merged", a.eventId]);
  assert.equal(one("SELECT COUNT(*) n FROM company_events").n, 1, "the same article never makes a second event");

  const b = await E.recordNewsEvent({ ...base, eventDate: "2026-12-12", source: src("https://www.calcalistech.com/ctechnews/article/abc", "Wiz appoints Dana Levi as Chief Marketing Officer") });
  assert.equal(b.status, "merged");
  assert.equal(b.eventId, a.eventId);
  assert.deepEqual({ ...one("SELECT status, verified_by FROM company_events WHERE id = " + a.eventId) }, { status: "verified", verified_by: "source" });
  assert.equal(one("SELECT COUNT(*) n FROM company_event_sources WHERE event_id = " + a.eventId).n, 2);

  const later = await E.recordNewsEvent({ ...base, eventDate: "2027-01-20", source: src("https://www.calcalistech.com/ctechnews/article/def", "Wiz appoints Dana Levi as Chief Marketing Officer", "2027-01-20T08:00:00Z") });
  assert.equal(later.status, "inserted", "same person 41 days later: a separate event");
  assert.equal(one("SELECT COUNT(*) n FROM company_events").n, 2);

  // Reads: the company page and the signals export show the sources, the verifying page first.
  const page = await E.recentCompanyEvents(1, new Date("2026-12-20T00:00:00Z"));
  assert.equal(page.length, 1);
  assert.equal(page[0].text, "Appointed Dana Levi as Chief Marketing Officer");
  assert.match(page[0].sources[0].url, /calcalistech/);
  const counts = await E.eventStatusCounts();
  assert.deepEqual(counts, { verified: 2, needs_review: 0, expired: 0 });
});

test("needs_review expires after 14 days; the full run reads publishers' pages only (no model, no grounding)", async () => {
  const { sqlite } = await import("@/db");
  const E = await import("./company-events");
  const r = await E.recordNewsEvent({
    companyId: 1, companyName: "Wiz", type: "office_opening", details: { country: "Japan", city: "Tokyo" }, eventDate: "2026-11-20",
    source: { url: "https://news.google.com/rss/articles/tokyo", title: "Wiz expands to Asia", outlet: "Globes", publishedAt: "2026-11-20T08:00:00Z", text: "Wiz expands to Asia" },
  });
  assert.equal(r.verified, false);
  sqlite.prepare("UPDATE company_events SET created_at = '2026-11-20T08:00:00Z' WHERE id = ?").run(r.eventId);
  assert.equal(await E.expireStaleEvents(new Date("2026-12-03T00:00:00Z")), 0, "13 days: still waiting");
  assert.equal(await E.expireStaleEvents(new Date("2026-12-05T00:00:00Z")), 1, "15 days: expired");
  assert.equal((sqlite.prepare("SELECT status FROM company_events WHERE id = ?").get(r.eventId) as any).status, "expired");
  // No grounded search, ever: a Google-News-only event is not fetched and waits for another source or expiry.
  const v = await E.verifyPendingEvents();
  assert.equal(v.fetched, 0);
  assert.ok(!fs.readFileSync("src/lib/company-events.ts", "utf8").includes("geminiSearch"), "no grounding in events");
});

test("weekly digest events: verified in the window, dated within 30 days", async () => {
  const E = await import("./company-events");
  const { sqlite } = await import("@/db");
  sqlite.exec("UPDATE company_events SET verified_at = '2026-12-15T10:00:00Z' WHERE status = 'verified'");
  const w = await E.weeklyCompanyEvents({ from: "2026-12-14T00:00:00Z", to: "2026-12-21T00:00:00Z" });
  assert.deepEqual(w.map((e) => e.event_date), ["2026-12-10"], "the January event is outside the 30 days");
});
