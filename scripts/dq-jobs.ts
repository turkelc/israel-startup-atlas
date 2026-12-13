/**
 * Data-quality fix for job locations (Phase 2 of docs/data-quality-audit.md).
 *  1. The generic web scraper stored a location it never read: "Tel Aviv, Israel" whenever the page mentioned
 *     Israel, and the placeholder "Israel / Remote" otherwise. Those rows become "Unspecified" (not counted as
 *     Israel); the next sync re-reads the card and stores a place only when the card names one.
 *  2. is_israel is recomputed for every job with the fixed isIsraelLocation() (US state "IL" is no longer Israel).
 *
 *   npx tsx scripts/dq-jobs.ts            preview (local database)
 *   npx tsx scripts/dq-jobs.ts --apply    write to the local database
 */
import { eq } from "drizzle-orm";
import { db, isRemote } from "@/db";
import { companies, jobPostings } from "@/db/schema";
import { isIsraelLocation } from "@/lib/format";
import { visibleJobs, israeliJobCount } from "@/lib/job-count";

const INVENTED = new Set(["Tel Aviv, Israel", "Israel / Remote", "Israel / Global"]);

(async () => {
  if (isRemote) throw new Error("Local database only. Production changes go through SQL files in data/.");
  const apply = process.argv.includes("--apply");
  const jobs = await db.select().from(jobPostings);
  const visibleIds = new Set((await db.select().from(companies)).filter((c) => !c.hiddenReason).map((c) => c.id));

  const next = jobs.map((j) => {
    const location = j.atsProvider === "web" && INVENTED.has(j.location) ? "Unspecified" : j.location;
    const isIsrael = location === "Unspecified" ? 0 : isIsraelLocation(location) ? 1 : 0;
    return { ...j, location, isIsrael };
  });
  const changed = next.filter((n, i) => n.location !== jobs[i].location || n.isIsrael !== jobs[i].isIsrael);
  const tally = new Map<string, number>();
  for (const n of changed) {
    const o = jobs.find((j) => j.id === n.id)!;
    const k = `${o.atsProvider}: "${o.location}" (${o.isIsrael}) -> "${n.location}" (${n.isIsrael})`;
    tally.set(k, (tally.get(k) ?? 0) + 1);
  }
  const grouped = [...tally].sort((a, b) => b[1] - a[1]);
  for (const [k, v] of grouped.slice(0, 40)) console.log(`  ${String(v).padStart(4)}  ${k}`);
  if (grouped.length > 40) console.log(`  ... ${grouped.length - 40} more kinds`);

  const before = israeliJobCount(visibleJobs(jobs, visibleIds));
  const after = israeliJobCount(visibleJobs(next, visibleIds));
  console.log(`\n${changed.length} jobs change. Israeli job openings (visible companies): ${before} -> ${after}`);

  if (apply) {
    for (const n of changed) await db.update(jobPostings).set({ location: n.location, isIsrael: n.isIsrael }).where(eq(jobPostings.id, n.id));
  }
  console.log(apply ? "Applied (local database)." : "Preview only. Run with --apply to write.");
  process.exit(0);
})();
