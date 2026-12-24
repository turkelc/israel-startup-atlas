/** Origin from stored text, buyer headlines, non-startup financing and Hebrew names. Pure rules, no network. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { companyIsBuyer, hebrewSkeleton, latinSkeleton, nonStartupFinancing, originSentence, plainText, sameNameAcrossScripts } from "./origin-text";

test("origin stated next to the name, before it or as an apposition", () => {
  // CTech headline already in news_signals (Terra Security, short name "terra")
  const terra = "Palo Alto to acquire two-year-old Israeli AI cyber startup Terra for $550 million - CTech";
  assert.equal(originSentence("Terra Security", terra, "terra"), "Palo Alto to acquire two-year-old Israeli AI cyber startup Terra for $550 million");
  // Globes article body (Enlight)
  const enlight = "The deal marks a significant expansion. Israeli company Enlight Renewable Energy (Nasdaq: ENLT; TASE: ENLT) announced this morning that it is buying 90% of German renewables developer EEF.";
  assert.match(originSentence("Enlight", enlight) ?? "", /^Israeli company Enlight Renewable Energy/);
  // Headline possessive (Sela)
  assert.ok(originSentence("Sela", "Israel's Sela buys Google Cloud partner Revolgy in first European deal"));
  // Apposition after the name
  assert.ok(originSentence("Wiz", "Wiz, the Tel Aviv-based cloud security company, raised $1 billion."));
  assert.ok(originSentence("Acme", "Acme is an Israeli startup building robots."));
});

test("no origin when the Israeli word is about someone else or not next to the name", () => {
  // The buyer is Israeli, the target is not.
  assert.equal(originSentence("Revolgy", "Israel's Sela buys Google Cloud partner Revolgy in first European deal"), null);
  // nGrid: "Israeli startup" is in the sub-headline, which does not name it; Israel's market is not its origin.
  const ngrid = "nGrid Raises $14 Million to Build Virtual Power Plant. The Israeli startup developing an AI-driven virtual power plant has completed its second funding round. nGrid, a technology-driven electricity supplier for businesses and a pioneer in Israel's electricity market flexibility sector, has announced the completion of its second funding round.";
  assert.equal(originSentence("nGrid", ngrid), null);
  // TAT: "the Israeli company" without the name; a dateline is not an origin either.
  assert.equal(originSentence("TAT Technologies", "The deal will turn the Israeli company into one of the world's leading independent APU maintenance providers."), null);
  assert.equal(originSentence("Cellebrite", "TYSONS CORNER, Va. and PETAH TIKVA, Israel, Dec. 16, 2026 /PRNewswire/ -- Cellebrite (NASDAQ: CLBT), a global leader"), null);
  // An office is not an origin; a different company is not this one.
  assert.equal(originSentence("Acme", "Acme opened an Israeli office."), null);
  assert.equal(originSentence("CMG", "American startup Critical Materials Group (CMG) secured the funds in a seed round."), null);
});

test("short name only when it has 4+ letters", () => {
  assert.equal(originSentence("TAT Technologies", "Israeli firm TAT wins a deal", "tat"), null);
  assert.ok(originSentence("TAT Technologies", "Israeli firm TAT Technologies wins a deal", "tat"));
});

test("plain text keeps letter case and sentence breaks from the page", () => {
  const t = plainText("<html><title>Enlight acquires EEF - Globes</title><script>x()</script><p>Israeli company Enlight Renewable Energy announced.</p><p>More &amp; more.</p></html>");
  assert.match(t, /Israeli company Enlight Renewable Energy announced\./);
  assert.doesNotMatch(t, /x\(\)/);
});

test("buyer headlines: the company buys, it is not bought", () => {
  assert.equal(companyIsBuyer("Cellebrite", "Cellebrite Acquires Leading Web Intelligence Firm Vetric"), true);
  assert.equal(companyIsBuyer("Cellebrite", "Cellebrite (NASDAQ: CLBT) acquires Vetric"), true);
  assert.equal(companyIsBuyer("TAT Technologies", "TAT Technologies to acquire U.S. aircraft maintenance business for $264 million"), true);
  assert.equal(companyIsBuyer("Enlight", "Enlight acquires German renewables developer for €370m"), true);
  assert.equal(companyIsBuyer("Sela", "Israel's Sela buys Google Cloud partner Revolgy in first European deal"), true);
  assert.equal(companyIsBuyer("Terra Security", "Palo Alto to acquire two-year-old Israeli AI cyber startup Terra for $550 million", "terra"), false);
  assert.equal(companyIsBuyer("Terra Security", "Palo Alto Networks to Buy Cybersecurity Startup Terra Security"), false);
  assert.equal(companyIsBuyer("Vetric", "Vetric acquired by Cellebrite"), false);
  assert.equal(companyIsBuyer("Wiz", "Wiz raises $1B at $32B valuation"), false);
});

test("bonds, debt and public or secondary offerings are not startup rounds", () => {
  assert.equal(nonStartupFinancing("Enlight raises $500 million in bond offering"), "bond");
  assert.equal(nonStartupFinancing("Cellebrite announces $150 million secondary offering"), "secondary offering");
  assert.equal(nonStartupFinancing("TAT Technologies prices $80 million public offering"), "public offering");
  assert.equal(nonStartupFinancing("Company secures $100M credit facility from bank"), "credit facility");
  assert.equal(nonStartupFinancing("Acme closes $50M debt financing"), "debt financing");
  // A startup round stays a round, even when debt comes with it; an IPO is not this rule's business.
  assert.equal(nonStartupFinancing("Capitolis raises $220M, including a $120M Series E and debt financing"), null);
  assert.equal(nonStartupFinancing("Acme raises $30M seed round"), null);
  assert.equal(nonStartupFinancing("Acme files for initial public offering"), null);
});

test("Hebrew names match a Latin name by consonant skeleton", () => {
  assert.equal(hebrewSkeleton("אירגיולר"), "rglr");
  assert.equal(latinSkeleton("Irregular"), "rglr");
  assert.equal(sameNameAcrossScripts("אירגיולר", "Irregular"), true);
  assert.equal(sameNameAcrossScripts("סייברארק", "CyberArk"), true);
  assert.equal(sameNameAcrossScripts("אירגיולר", "Regular Labs"), false);
  assert.equal(sameNameAcrossScripts("וויז", "Wix"), false);
  assert.equal(sameNameAcrossScripts("אב", "Ab"), false); // too short to tell
});

test("wired in: extraction skips buyer and non-startup deals and maps Hebrew names; the stored-text check runs before any search", async () => {
  const fs = await import("node:fs");
  const src = (f: string) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
  const extract = src("./news-extract.ts");
  assert.match(extract, /d\.kind !== "ipo" && companyIsBuyer\(d\.company, s\.title\)/);
  assert.match(extract, /d\.kind === "funding" && nonStartupFinancing\(/);
  assert.match(extract, /d\.is_deal && d\.company && !notItsDeal\(d\)/);
  assert.match(extract, /hasHebrew\(d\.company!\) && \(await latinNameFor\(/);
  const verify = src("./origin-verify.ts");
  assert.ok(verify.indexOf("await confirmOriginsFromStoredText()") < verify.indexOf('if (!hasGemini()) return { status: "skipped"'));
});
