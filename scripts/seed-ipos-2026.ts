/**
 * Adds the completed 2026 IPOs of Israeli tech companies as "ipo" events (exits with exit_type IPO).
 * Researched 13 Dec 2026; filings, plans and uplistings of already-public companies are left out.
 *
 *   npx tsx scripts/seed-ipos-2026.ts            preview only (local database)
 *   npx tsx scripts/seed-ipos-2026.ts --apply    add them to the local database
 * For the live database prefix the command with TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=...
 *
 * Safe to re-run: ingestExit keeps one IPO per company.
 * postMoneyValuationUsd = market value at the IPO price (stored as the exit's price);
 * amountUsd = money raised in the offering (kept in the summary).
 * NIS figures are converted at the Bank of Israel representative rate of the IPO date.
 */
import { eq } from "drizzle-orm";
import { db, isRemote } from "@/db";
import { acquisitions, companies } from "@/db/schema";
import { ingestEvent, normalizeName, type DealEvent } from "@/lib/ingest";

const BOI_USD_ILS_2026_07_08 = 3.044; // Bank of Israel representative rate, 8 Jul 2026
const nis = (amount: number, rate: number) => Math.round(amount / rate / 1000) * 1000;

const IPOS: DealEvent[] = [
  {
    kind: "ipo",
    companyName: "XTEND",
    sector: "Defense & Autonomy",
    tagline: "AI-driven drone and robotics operating systems",
    announcedDate: "2026-02-17",
    acquirerName: "NASDAQ: XTND",
    amountUsd: 152_000_000,
    postMoneyValuationUsd: 1_500_000_000,
    summary:
      "Listed on Nasdaq (XTND) at a $1.5B valuation through a reverse merger with JFB Construction Holdings rather than a traditional IPO; raised $152M from investors.",
    sourceUrl: "https://en.globes.co.il/en/article-israeli-drone-co-xtend-to-trade-on-nasdaq-at-15b-valuation-1001535304",
  },
  {
    kind: "ipo",
    companyName: "Smart Shooter",
    sector: "Defense & Autonomy",
    tagline: "Fire-control systems for small arms and counter-drone",
    announcedDate: "2026-03-02",
    acquirerName: "TASE: SMSH",
    amountUsd: 65_000_000,
    postMoneyValuationUsd: 293_000_000,
    summary: "IPO on the Tel Aviv Stock Exchange (SMSH): raised NIS 200M (~$65M) at a valuation of ~$293M.",
    sourceUrl: "https://www.calcalistech.com/ctechnews/article/rjjmugqkzg",
  },
  {
    kind: "ipo",
    companyName: "Cando Drones",
    sector: "Defense & Autonomy",
    tagline: "Autonomous drone fleets for military and civilian markets",
    announcedDate: "2026-07-08",
    acquirerName: "TASE: CNDO",
    amountUsd: nis(19_000_000, BOI_USD_ILS_2026_07_08),
    postMoneyValuationUsd: nis(102_000_000, BOI_USD_ILS_2026_07_08),
    summary:
      "IPO on the Tel Aviv Stock Exchange (CNDO): raised NIS 19M (~$6.2M) at a NIS 102M (~$33.5M) post-money valuation; USD at the Bank of Israel rate of 8 Jul 2026 (3.044).",
    sourceUrl: "https://en.globes.co.il/en/article-rami-levys-cando-drones-completes-tase-ipo-1001548716",
  },
];

(async () => {
  const apply = process.argv.includes("--apply");
  const all = await db.select().from(companies);
  for (const e of IPOS) {
    const existing = all.find((c) => normalizeName(c.name) === normalizeName(e.companyName));
    const ipo = existing
      ? (await db.select().from(acquisitions).where(eq(acquisitions.targetCompanyId, existing.id))).find((a) => a.exitType === "IPO")
      : undefined;
    const state = !existing ? "new company" : ipo ? "IPO already recorded" : `existing company (${existing.status})`;
    const usd = (n?: number | null) => (n ? `$${(n / 1e6).toFixed(1)}M` : "—");
    console.log(
      `${e.companyName.padEnd(14)} ${e.announcedDate}  ${String(e.acquirerName).padEnd(13)} raised ${usd(e.amountUsd).padEnd(8)} valuation ${usd(e.postMoneyValuationUsd).padEnd(9)} ${state}`
    );
    if (!apply) continue;
    const r = await ingestEvent(e);
    console.log(`  -> ${r.status}${r.status === "skipped" ? `: ${r.reason}` : `${r.companyCreated ? " (company created)" : ""}`}`);
  }
  console.log(`\n${IPOS.length} IPOs ${apply ? "processed" : "would be added"} (${isRemote ? "Turso" : "local database"})${apply ? "" : ". Run with --apply to add them."}`);
  process.exit(0);
})();
