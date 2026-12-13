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
import { investors, roundInvestors, investorPortfolio, portfolioSkips, investorAliases } from "@/db/schema";
import { investorKey, INVESTOR_DISPLAY_NAMES, aliasKey } from "@/lib/ingest";
import { slugify } from "@/lib/format";
import { INVESTOR_SAME_FIRM } from "@/db/overrides";

(async () => {
  const apply = process.argv.includes("--apply");
  const all = await db.select().from(investors);
  const links = await db.select().from(roundInvestors);
  const listed = await db.select().from(investorPortfolio);
  const rounds = (id: number) => links.filter((l) => l.investorId === id).length;
  const hasPortfolio = (id: number) => listed.some((l) => l.investorId === id) || Boolean(all.find((i) => i.id === id)?.portfolioUrl);

  const groups = new Map<string, typeof all>();
  for (const i of all) groups.set(investorKey(i.name), [...(groups.get(investorKey(i.name)) ?? []), i]);
  // Approved same-firm names (src/db/overrides.ts): join their key groups; the first name is the display name.
  const preferredName = new Map<string, string>();
  for (const names of INVESTOR_SAME_FIRM) {
    const keys = [...new Set(names.map((n) => all.find((i) => i.name === n)).filter((i) => i).map((i) => investorKey(i!.name)))];
    if (keys.length < 2) continue;
    const joined = keys.flatMap((k) => groups.get(k) ?? []);
    keys.forEach((k) => groups.delete(k));
    groups.set(keys[0], joined);
    preferredName.set(keys[0], names[0]);
  }

  let merged = 0;
  for (const [groupKey, list] of groups) {
    if (list.length < 2) continue;
    list.sort((a, b) => Number(hasPortfolio(b.id)) - Number(hasPortfolio(a.id)) || rounds(b.id) - rounds(a.id) || a.name.length - b.name.length);
    const [keep, ...rest] = list;
    const displayName = preferredName.get(groupKey) ?? INVESTOR_DISPLAY_NAMES[investorKey(keep.name)] ?? keep.name;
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
    // Every merged-away name (and the old name of a renamed record) keeps resolving to the kept investor.
    const now = new Date().toISOString();
    const aliasNames = [...rest.map((r) => r.name), ...(renamed ? [keep.name] : [])];
    for (const n of aliasNames) {
      await db
        .insert(investorAliases)
        .values({ aliasKey: aliasKey(n), aliasName: n, investorId: keep.id, reason: `merge ${now.slice(0, 10)}`, createdAt: now })
        .onConflictDoUpdate({ target: investorAliases.aliasKey, set: { investorId: keep.id } });
    }
    // A name-only type ("Unclassified", or the old capitalization guess) gives way to a known one from the group.
    const known = rest.find((r) => r.type === "VC" || r.type === "Corporate VC");
    if ((keep.type === "Unclassified" || keep.type === "Angel / Syndicate") && known) {
      await db.update(investors).set({ type: known.type }).where(eq(investors.id, keep.id));
    }
    const ids = rest.map((r) => r.id);
    await db.update(investorAliases).set({ investorId: keep.id }).where(inArray(investorAliases.investorId, ids));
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
