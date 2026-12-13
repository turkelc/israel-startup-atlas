/**
 * Data-quality fix for company websites (Phase 2 of docs/data-quality-audit.md).
 *  1. Websites that belong to another company: the cached homepage (data/cache/homepage-descriptions.json, from
 *     scripts/dq-sectors.ts) doesn't name the company or redirects to another site. Mostly portfolio companies
 *     whose link now lands on the acquirer. The website is kept but marked "unverified", the logo taken from it is
 *     dropped, and the tagline and Israel evidence read from that site are cleared (fund evidence stays).
 *     Also the sites listed by hand in WRONG_WEBSITES (src/db/overrides.ts), which still name the company.
 *     Jobs and job-board settings found on that site belong to the other company and are removed (the job sync
 *     no longer scans unverified sites). No new website is set: only a certain one may replace it, by hand in
 *     src/db/overrides.ts.
 *  2. Elio / Elio Labs: the same company (eliolabs.com lists the founders named in the funding article).
 *     Fund listings move to Elio, Elio Labs is hidden as a duplicate, and Elio's website override is applied.
 *
 *   npx tsx scripts/dq-websites.ts            preview (local database)
 *   npx tsx scripts/dq-websites.ts --apply    write to the local database
 */
import { existsSync, readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, isRemote } from "@/db";
import { companies, fundingRounds, investorPortfolio, jobPostings, acquisitions, newsSignals } from "@/db/schema";
import { describesCompany, type HomepageDescription } from "@/lib/describe";
import { applyWebsiteOverrides } from "@/lib/enrich";
import { WRONG_WEBSITES } from "@/db/overrides";

const CACHE = "data/cache/homepage-descriptions.json";
const DUPLICATES: [keep: string, dup: string][] = [["Elio", "Elio Labs"]];

(async () => {
  if (isRemote) throw new Error("Local database only. Production changes go through SQL files in data/.");
  const apply = process.argv.includes("--apply");
  const cache: Record<string, HomepageDescription> = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
  const all = await db.select().from(companies);
  const visible = all.filter((c) => !c.hiddenReason);

  console.log("== Websites that belong to another company ==");
  const wrong = visible.filter((c) => {
    const d = c.website ? cache[c.website] : undefined;
    if (c.websiteStatus === "manual") return false;
    if (WRONG_WEBSITES[c.name]) return true; // checked by hand (src/db/overrides.ts)
    if (!d) return false;
    return d.status === "other_domain" || Boolean(d.text && !describesCompany(c.name, c.website, d.text));
  });
  for (const c of wrong) {
    const siteEvidence = c.israelEvidence && !c.israelEvidence.startsWith("Israel-focused fund");
    const jobs = await db.select().from(jobPostings).where(eq(jobPostings.companyId, c.id));
    const taglineNote = c.taglineSource ? `, tagline cleared ("${c.tagline.slice(0, 40)}…")` : "";
    const jobNote = jobs.length ? `, ${jobs.length} jobs removed (${jobs.filter((j) => j.isIsrael === 1).length} Israeli)` : "";
    console.log(`  ${c.name.padEnd(18)} ${c.website.padEnd(38)} logo ${c.logoUrl ? "dropped" : "-"}${jobNote}${taglineNote}${siteEvidence ? `, evidence cleared ("${c.israelEvidence}")` : ""}`);
    if (apply) {
      await db.delete(jobPostings).where(eq(jobPostings.companyId, c.id));
      await db
        .update(companies)
        .set({
          websiteStatus: "unverified",
          logoUrl: null,
          atsProvider: null,
          atsBoardToken: null,
          atsComeetUid: null,
          atsComeetToken: null,
          careersUrl: null,
          ...(siteEvidence ? { israelEvidence: null } : {}),
          ...(c.taglineSource ? { tagline: "", taglineSource: null } : {}), // read from that site
          websiteCheckedAt: new Date().toISOString(),
        })
        .where(eq(companies.id, c.id));
    }
  }
  console.log(`  ${wrong.length} companies`);

  console.log("\n== Duplicate companies ==");
  for (const [keepName, dupName] of DUPLICATES) {
    const keep = visible.find((c) => c.name === keepName);
    const dup = visible.find((c) => c.name === dupName);
    if (!keep || !dup) {
      console.log(`  ${keepName} / ${dupName}: not both visible (already done?)`);
      continue;
    }
    console.log(`  ${dupName} (id ${dup.id}) -> ${keepName} (id ${keep.id})`);
    if (!apply) continue;
    const keepListed = new Set((await db.select().from(investorPortfolio).where(eq(investorPortfolio.companyId, keep.id))).map((l) => l.investorId));
    for (const l of await db.select().from(investorPortfolio).where(eq(investorPortfolio.companyId, dup.id))) {
      if (keepListed.has(l.investorId)) await db.delete(investorPortfolio).where(eq(investorPortfolio.id, l.id));
      else await db.update(investorPortfolio).set({ companyId: keep.id }).where(eq(investorPortfolio.id, l.id));
    }
    await db.update(fundingRounds).set({ companyId: keep.id }).where(eq(fundingRounds.companyId, dup.id));
    await db.update(jobPostings).set({ companyId: keep.id }).where(eq(jobPostings.companyId, dup.id));
    await db.update(acquisitions).set({ targetCompanyId: keep.id }).where(eq(acquisitions.targetCompanyId, dup.id));
    await db.update(newsSignals).set({ matchedCompanyId: keep.id }).where(eq(newsSignals.matchedCompanyId, dup.id));
    await db.update(companies).set({ hiddenReason: `duplicate of ${keep.name}`, updatedAt: new Date().toISOString() }).where(eq(companies.id, dup.id));
  }

  if (apply) {
    const n = await applyWebsiteOverrides();
    console.log(`\nWebsite overrides applied: ${n}`);
  }
  console.log(apply ? "Applied (local database)." : "\nPreview only. Run with --apply to write.");
  process.exit(0);
})();
