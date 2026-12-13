/**
 * Merges investors that are the same firm under different names ("Bessemer", "Bessemer Venture Partners LP",
 * "Bessemer Ventures" ...). The kept record is the fund with a tracked portfolio page, else the one in most rounds.
 *
 *   npx tsx scripts/merge-investors.ts            preview only (local database)
 *   npx tsx scripts/merge-investors.ts --apply    merge in the local database
 * For the live database prefix the command with TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=...
 */
import { and, eq, inArray } from "drizzle-orm";
import { db, isRemote } from "@/db";
import { investors, roundInvestors, investorPortfolio, portfolioSkips } from "@/db/schema";
import { investorKey, INVESTOR_DISPLAY_NAMES } from "@/lib/ingest";
import { slugify } from "@/lib/format";

(async () => {
  const apply = process.argv.includes("--apply");
  const all = await db.select().from(investors);
  const links = await db.select().from(roundInvestors);
  const listed = await db.select().from(investorPortfolio);
  const rounds = (id: number) => links.filter((l) => l.investorId === id).length;
  const hasPortfolio = (id: number) => listed.some((l) => l.investorId === id) || Boolean(all.find((i) => i.id === id)?.portfolioUrl);

  const groups = new Map<string, typeof all>();
  for (const i of all) groups.set(investorKey(i.name), [...(groups.get(investorKey(i.name)) ?? []), i]);

  let merged = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => Number(hasPortfolio(b.id)) - Number(hasPortfolio(a.id)) || rounds(b.id) - rounds(a.id) || a.name.length - b.name.length);
    const [keep, ...rest] = list;
    const displayName = INVESTOR_DISPLAY_NAMES[investorKey(keep.name)] ?? keep.name;
    const renamed = displayName !== keep.name ? `   (renamed from "${keep.name}")` : "";
    console.log(`${displayName}  <=  ${rest.map((r) => r.name).join(" | ")}${renamed}`);
    merged += rest.length;
    if (!apply) continue;

    const keepRounds = new Set(links.filter((l) => l.investorId === keep.id).map((l) => l.roundId));
    const keepListed = new Set(listed.filter((l) => l.investorId === keep.id).map((l) => l.companyId));
    for (const r of rest) {
      for (const l of links.filter((x) => x.investorId === r.id)) {
        if (keepRounds.has(l.roundId)) {
          if (l.isLead) await db.update(roundInvestors).set({ isLead: 1 }).where(and(eq(roundInvestors.investorId, keep.id), eq(roundInvestors.roundId, l.roundId)));
          await db.delete(roundInvestors).where(eq(roundInvestors.id, l.id));
        } else {
          await db.update(roundInvestors).set({ investorId: keep.id }).where(eq(roundInvestors.id, l.id));
          keepRounds.add(l.roundId);
        }
      }
      for (const l of listed.filter((x) => x.investorId === r.id)) {
        if (keepListed.has(l.companyId)) await db.delete(investorPortfolio).where(eq(investorPortfolio.id, l.id));
        else {
          await db.update(investorPortfolio).set({ investorId: keep.id }).where(eq(investorPortfolio.id, l.id));
          keepListed.add(l.companyId);
        }
      }
    }
    const ids = rest.map((r) => r.id);
    await db.delete(portfolioSkips).where(inArray(portfolioSkips.investorId, ids));
    await db.delete(investors).where(inArray(investors.id, ids));
    if (renamed) {
      // The merged-away records are gone, so their slugs are free; keep the old slug if another firm holds it.
      const slug = slugify(displayName);
      const taken = all.some((i) => i.slug === slug && i.id !== keep.id && !ids.includes(i.id));
      await db.update(investors).set({ name: displayName, ...(taken ? {} : { slug }) }).where(eq(investors.id, keep.id));
    }
  }
  console.log(`\n${merged} investor records ${apply ? "merged" : "would be merged"} (${isRemote ? "Turso" : "local database"})${apply ? "" : ". Run with --apply to merge."}`);
  process.exit(0);
})();
