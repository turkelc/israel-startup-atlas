/**
 * Data-quality fix for investors (Phase 2 of docs/data-quality-audit.md).
 *  1. Records the approved company + venture-arm merges of 13 Dec 2026 in investor_aliases, so those names keep
 *     resolving to the venture arm (a company and its arm are never joined automatically).
 *  2. Re-types investors with classifyInvestor(). Only types set by the old capitalization guess
 *     ("Angel / Syndicate") are re-derived; "VC" records only move to "Corporate VC". Anything the rules can't
 *     settle becomes "Unclassified" and is listed for manual review.
 *
 *   npx tsx scripts/dq-investors.ts            preview (local database)
 *   npx tsx scripts/dq-investors.ts --apply    write to the local database
 * Duplicates are merged separately with scripts/merge-investors.ts.
 */
import { eq } from "drizzle-orm";
import { db, isRemote } from "@/db";
import { investors, investorPortfolio, investorAliases } from "@/db/schema";
import { aliasKey, classifyInvestor } from "@/lib/ingest";
import { writeFileSync, mkdirSync } from "fs";

// Approved by Cem on 13 Dec 2026 (merged that morning): company name -> venture arm.
export const APPROVED_ARM_ALIASES: [alias: string, arm: string][] = [
  ["Salesforce", "Salesforce Ventures"],
  ["PayPal", "PayPal Ventures"],
  ["AT&T", "AT&T Ventures"],
  ["Qualcomm", "Qualcomm Ventures"],
  ["Samsung", "Samsung Ventures"],
  ["Samsung Venture Investments", "Samsung Ventures"],
  ["Citi", "Citi Ventures"],
  ["Citi Ventures Inc.", "Citi Ventures"],
  ["Carrier", "Carrier Ventures"],
  ["Micron", "Micron Ventures"],
  ["Okta", "Okta Ventures"],
  ["AMD", "AMD Ventures"],
  ["Hitachi", "Hitachi Ventures"],
  ["Coinbase", "Coinbase Ventures"],
  ["Snowflake", "Snowflake Ventures"],
];
const ALIAS_REASON = "approved company + venture arm, merge 2026-12-13";

(async () => {
  if (isRemote) throw new Error("Local database only. Production changes go through SQL files in data/.");
  const apply = process.argv.includes("--apply");
  const all = await db.select().from(investors);
  const listed = new Set((await db.select().from(investorPortfolio)).map((l) => l.investorId));
  const byName = new Map(all.map((i) => [i.name, i]));

  // 1. aliases
  console.log("== Aliases for approved company + venture-arm merges ==");
  const now = new Date().toISOString();
  for (const [alias, arm] of APPROVED_ARM_ALIASES) {
    const target = byName.get(arm);
    if (!target) {
      console.log(`  MISSING target "${arm}" for alias "${alias}" (skipped)`);
      continue;
    }
    if (byName.has(alias)) {
      console.log(`  "${alias}" still exists as its own record (id ${byName.get(alias)!.id}); alias not added`);
      continue;
    }
    console.log(`  ${alias}  ->  ${arm} (id ${target.id})`);
    if (apply) {
      await db
        .insert(investorAliases)
        .values({ aliasKey: aliasKey(alias), aliasName: alias, investorId: target.id, reason: ALIAS_REASON, createdAt: now })
        .onConflictDoUpdate({ target: investorAliases.aliasKey, set: { investorId: target.id, reason: ALIAS_REASON } });
    }
  }

  // 2. types
  const matrix = new Map<string, number>();
  const changes: { id: number; name: string; from: string; to: string }[] = [];
  for (const i of all) {
    const tracked = Boolean(i.portfolioUrl) || listed.has(i.id) || i.isIsraeliFund === 1;
    const rule = classifyInvestor(i.name, { trackedFund: tracked });
    let to = i.type;
    if (i.type === "Angel / Syndicate") to = rule;
    else if (i.type === "VC" && rule === "Corporate VC") to = rule;
    matrix.set(`${i.type} -> ${to}`, (matrix.get(`${i.type} -> ${to}`) ?? 0) + 1);
    if (to !== i.type) changes.push({ id: i.id, name: i.name, from: i.type, to });
  }
  console.log("\n== Investor types (old -> new) ==");
  for (const [k, v] of [...matrix].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(42)} ${v}`);

  mkdirSync("data/cache", { recursive: true });
  const csv = ["id,name,from,to", ...changes.map((c) => `${c.id},"${c.name.replace(/"/g, '""')}",${c.from},${c.to}`)].join("\n");
  writeFileSync("data/cache/investor-type-changes.csv", csv + "\n");
  console.log(`\n${changes.length} type changes -> data/cache/investor-type-changes.csv`);

  if (apply) for (const c of changes) await db.update(investors).set({ type: c.to }).where(eq(investors.id, c.id));
  console.log(apply ? "Applied (local database)." : "Preview only. Run with --apply to write.");
  process.exit(0);
})();
