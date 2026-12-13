/**
 * Data quality checks (read-only). Used by scripts/dq-report.ts now, and by the nightly job in Phase 4.
 * "hard" checks must be 0; "trend" checks are tracked over time.
 */
import { db } from "@/db";
import { companies, fundingRounds, investors, jobPostings, roundInvestors } from "@/db/schema";
import { investorKey } from "./investor-key";
import { isIsraelLocation } from "./format";
import { normalizeName } from "./ingest";
import { DISTINCT_COMPANIES } from "@/db/overrides";
import { normalizeRoundType } from "./round-type";
import { israeliJobCount, visibleJobs } from "./job-count";
import { ROUND_CATEGORIES, roundCategory } from "./format";

export interface Check {
  id: string;
  label: string;
  kind: "hard" | "trend";
  value: number;
  examples: string[];
}

const ex = (xs: string[]) => xs.slice(0, 5);

export async function runDataQualityChecks(): Promise<Check[]> {
  const allCompanies = await db.select().from(companies);
  const visible = allCompanies.filter((c) => !c.hiddenReason);
  const rounds = await db.select().from(fundingRounds);
  const allInvestors = await db.select().from(investors);
  const links = await db.select().from(roundInvestors);
  const jobs = await db.select().from(jobPostings);
  const companyIds = new Set(allCompanies.map((c) => c.id));
  const visibleIds = new Set(visible.map((c) => c.id));

  // Duplicate companies: same domain or same normalized name among visible companies.
  const byKey = new Map<string, typeof visible>();
  for (const c of visible) {
    // Same 3-character floor as resolveCompany: "Q.ai" and "Q.security" both normalize to "q" but are different.
    const norm = normalizeName(c.name);
    for (const k of [c.domain ? `d:${c.domain.toLowerCase()}` : null, norm.length >= 3 ? `n:${norm}` : null]) {
      if (!k) continue;
      byKey.set(k, [...(byKey.get(k) ?? []), c]);
    }
  }
  const distinct = (members: typeof visible) =>
    DISTINCT_COMPANIES.some((set) => members.every((c) => set.includes(c.domain)));
  const dupCompanies = [...byKey.values()]
    .filter((v) => v.length > 1 && !distinct(v))
    .map((v) => v.map((c) => c.name).join(" | "));

  // Confirmed duplicate investors: same investorKey (the merge rule) but still separate records.
  const invByKey = new Map<string, string[]>();
  for (const i of allInvestors) invByKey.set(investorKey(i.name), [...(invByKey.get(investorKey(i.name)) ?? []), i.name]);
  const dupInvestors = [...invByKey.values()].filter((v) => v.length > 1).map((v) => v.join(" | "));

  const orphanRounds = rounds.filter((r) => !companyIds.has(r.companyId));
  const noSource = rounds.filter((r) => !r.sourceUrl);
  const orphanLinks = links.filter((l) => !allInvestors.some((i) => i.id === l.investorId) || !rounds.some((r) => r.id === l.roundId));

  // KPI: the shared definition vs a raw count of the same rule (catches a page counting differently).
  const shared = israeliJobCount(visibleJobs(jobs, visibleIds));
  const raw = jobs.filter((j) => visibleIds.has(j.companyId) && j.isIsrael === 1).length;
  // Stored is_israel that disagrees with the location rule (stale or invented locations).
  const locationMismatch = jobs.filter((j) => (j.isIsrael === 1) !== isIsraelLocation(j.location) && j.location !== "Unspecified");
  const placeholder = jobs.filter((j) => j.location === "Israel / Remote" || (j.atsProvider === "web" && j.location === "Tel Aviv, Israel"));

  // Round types the stage filter can't place exactly.
  const odd = rounds.filter((r) => normalizeRoundType(r.roundType).type !== r.roundType);
  const staleLastRound = visible.filter((c) => c.lastRoundType && normalizeRoundType(c.lastRoundType).type !== c.lastRoundType);

  return [
    { id: "dup_companies", label: "Duplicate companies (same domain or name)", kind: "hard", value: dupCompanies.length, examples: ex(dupCompanies) },
    { id: "dup_investors", label: "Confirmed duplicate investors (same merge key)", kind: "hard", value: dupInvestors.length, examples: ex(dupInvestors) },
    { id: "orphan_rounds", label: "Funding rounds without a company", kind: "hard", value: orphanRounds.length, examples: ex(orphanRounds.map((r) => String(r.id))) },
    { id: "rounds_no_source", label: "Funding rounds without a source", kind: "hard", value: noSource.length, examples: ex(noSource.map((r) => String(r.id))) },
    { id: "orphan_round_links", label: "Round-investor links to a missing round or investor", kind: "hard", value: orphanLinks.length, examples: ex(orphanLinks.map((l) => String(l.id))) },
    { id: "kpi_israeli_jobs", label: "Israeli-jobs KPI mismatch between pages", kind: "hard", value: Math.abs(shared - raw), examples: [`shared ${shared}`, `raw ${raw}`] },
    { id: "job_location_mismatch", label: "Jobs whose is_israel disagrees with their location", kind: "hard", value: locationMismatch.length, examples: ex([...new Set(locationMismatch.map((j) => j.location))]) },
    { id: "job_placeholder_location", label: "Jobs with an invented location", kind: "hard", value: placeholder.length, examples: ex([...new Set(placeholder.map((j) => j.location))]) },
    { id: "israeli_jobs", label: "Israeli job openings (shared definition)", kind: "trend", value: shared, examples: [] },
    { id: "companies_other", label: 'Visible companies in "Other"', kind: "trend", value: visible.filter((c) => c.sector === "Other").length, examples: [] },
    { id: "companies_no_sector", label: "Visible companies without a sector", kind: "trend", value: visible.filter((c) => !c.sector).length, examples: [] },
    { id: "companies_no_description", label: "Visible companies without a description", kind: "trend", value: visible.filter((c) => !c.tagline).length, examples: [] },
    { id: "investors_unclassified", label: "Investors with type Unclassified", kind: "trend", value: allInvestors.filter((i) => i.type === "Unclassified").length, examples: [] },
    { id: "investors_angel_with_firm_word", label: "Investors typed Angel whose name is a firm", kind: "hard", value: allInvestors.filter((i) => i.type === "Angel / Syndicate" && /\b(partners|capital|ventures?|fund|funds|vc|investments?|equity|management|holdings)\b/i.test(i.name)).length, examples: [] },
    { id: "rounds_odd_type", label: "Rounds whose stage label is not normalized", kind: "hard", value: odd.length, examples: ex([...new Set(odd.map((r) => r.roundType ?? ""))]) },
    { id: "stale_last_round", label: "Companies whose last round type is not normalized", kind: "hard", value: staleLastRound.length, examples: ex(staleLastRound.map((c) => `${c.name}: ${c.lastRoundType}`)) },
    { id: "stage_categories", label: `Stage categories in use (of ${ROUND_CATEGORIES.length})`, kind: "trend", value: new Set(rounds.map((r) => roundCategory(r.roundType))).size, examples: [] },
  ];
}
