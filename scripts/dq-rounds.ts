/**
 * Data-quality fix for round stages (Phase 2 of docs/data-quality-audit.md).
 *  1. Re-normalizes funding_rounds.round_type with normalizeRoundType(). When the label changes meaning
 *     ("Series B2" -> "Series B", "Venture" -> "Undisclosed") the source's wording is kept in notes
 *     as "Reported as: ...". A stage is never guessed.
 *  2. Recomputes every company, so companies.last_round_type matches its latest round.
 *
 *   npx tsx scripts/dq-rounds.ts            preview (local database)
 *   npx tsx scripts/dq-rounds.ts --apply    write to the local database
 */
import { eq } from "drizzle-orm";
import { db, isRemote } from "@/db";
import { companies, fundingRounds } from "@/db/schema";
import { recomputeCompany } from "@/lib/ingest";
import { normalizeRoundType, withReportedAs } from "@/lib/round-type";

(async () => {
  if (isRemote) throw new Error("Local database only. Production changes go through SQL files in data/.");
  const apply = process.argv.includes("--apply");
  const rounds = await db.select().from(fundingRounds);
  const all = await db.select().from(companies);
  const name = new Map(all.map((c) => [c.id, c.name]));

  const changes = rounds
    .map((r) => {
      const n = normalizeRoundType(r.roundType);
      return { r, type: n.type, notes: withReportedAs(r.notes, n.original) };
    })
    .filter((x) => x.type !== x.r.roundType || x.notes !== x.r.notes);
  console.log("== Round labels ==");
  for (const x of changes) {
    const kept = x.notes !== x.r.notes ? `   [notes: Reported as: ${x.r.roundType}]` : "";
    console.log(`  #${x.r.id} ${name.get(x.r.companyId)}: "${x.r.roundType}" -> "${x.type}"${kept}`);
  }

  const staleBefore = all.filter((c) => c.lastRoundType && normalizeRoundType(c.lastRoundType).type !== c.lastRoundType).length;
  console.log(`\n${changes.length} rounds change. Companies with a non-normalized last round type: ${staleBefore}`);

  if (apply) {
    for (const x of changes) await db.update(fundingRounds).set({ roundType: x.type, notes: x.notes }).where(eq(fundingRounds.id, x.r.id));
    for (const c of all) await recomputeCompany(c.id);
    const after = (await db.select().from(companies)).filter((c) => c.lastRoundType && normalizeRoundType(c.lastRoundType).type !== c.lastRoundType).length;
    console.log(`Applied (local database). Recomputed ${all.length} companies. Non-normalized last round type: ${staleBefore} -> ${after}`);
  } else console.log("Preview only. Run with --apply to write.");
  process.exit(0);
})();
