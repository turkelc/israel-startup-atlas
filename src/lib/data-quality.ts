/**
 * Data quality checks (read-only). Used by scripts/dq-report.ts now, and by the nightly job in Phase 4.
 * "hard" checks must be 0; "trend" checks are tracked over time.
 */
import { isRoundupSource } from "./roundup";
import { db } from "@/db";
import { acquisitions, companies, fundingRounds, investors, jobPostings, roundInvestors } from "@/db/schema";
import { isPlaceholderCompanyName } from "./company-guards";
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

  // Not Israeli startups: unnamed placeholders and unreviewed board-discovery companies must not be visible.
  const placeholders = visible.filter((c) => isPlaceholderCompanyName(c.name));
  const withRounds = new Set(rounds.map((r) => r.companyId));
  const discoveryNoRounds = visible.filter((c) => c.origin === "ats_discovery" && !withRounds.has(c.id));
  // Israel evidence that only says "in an Israel-only fund's portfolio", from a fund no longer marked Israel-only.
  const israelOnlyFunds = new Set(allInvestors.filter((i) => i.israelOnly).map((i) => i.name));
  const staleFundEvidence = visible.filter((c) => {
    const m = /^Israel-focused fund: (.+) portfolio$/.exec(c.israelEvidence ?? "");
    return m && !israelOnlyFunds.has(m[1]);
  });

  // Exit status: status is derived from the exits table (recomputeCompany), and the Growth Signals scoring
  // gives tiers only to Active companies. A company with an exit row must not be Active, and the reverse.
  const exits = await db.select().from(acquisitions);
  const exitByCompany = new Map<number, string>();
  for (const a of [...exits].sort((x, y) => (x.announcedDate ?? "").localeCompare(y.announcedDate ?? ""))) {
    if (a.targetCompanyId) exitByCompany.set(a.targetCompanyId, a.exitType === "IPO" ? "Public" : "Acquired");
  }
  const exitButActive = visible.filter((c) => exitByCompany.has(c.id) && c.status === "Active");
  const exitedNoSource = visible.filter((c) => (c.status === "Public" || c.status === "Acquired") && !exitByCompany.has(c.id));
  const exitNoSource = exits.filter((a) => a.targetCompanyId && visibleIds.has(a.targetCompanyId) && !a.sourceUrl);

  // Roundup sources (list articles): a round whose main source is a roundup, and one with no other source at all.
  const citing = new Map<string, Set<number>>();
  for (const r of rounds) if (r.sourceUrl) (citing.get(r.sourceUrl) ?? citing.set(r.sourceUrl, new Set()).get(r.sourceUrl)!).add(r.companyId);
  const roundupMain = rounds.filter((r) => isRoundupSource(r.sourceUrl, citing.get(r.sourceUrl ?? "")?.size ?? 0));
  const otherSources = (v: string | null) => {
    try {
      return (JSON.parse(v || "[]") as unknown[]).length;
    } catch {
      return 0;
    }
  };
  const roundupOnly = roundupMain.filter((r) => otherSources(r.verifySources) === 0);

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
    { id: "visible_placeholder_names", label: "Visible companies with a placeholder name", kind: "hard", value: placeholders.length, examples: ex(placeholders.map((c) => `${c.id} ${c.name}`)) },
    { id: "visible_discovery_no_rounds", label: "Visible board-discovery companies without rounds", kind: "trend", value: discoveryNoRounds.length, examples: ex(discoveryNoRounds.map((c) => `${c.id} ${c.name}`)) },
    { id: "fund_only_israel_evidence", label: "Visible companies whose only Israel evidence is a non-Israel-only fund", kind: "trend", value: staleFundEvidence.length, examples: ex(staleFundEvidence.map((c) => `${c.id} ${c.name}`)) },
    { id: "exit_but_active", label: "Companies with an IPO or acquisition but status Active", kind: "hard", value: exitButActive.length, examples: ex(exitButActive.map((c) => `${c.id} ${c.name}`)) },
    { id: "exited_without_exit_row", label: "Public/Acquired companies without a sourced exit row", kind: "hard", value: exitedNoSource.length, examples: ex(exitedNoSource.map((c) => `${c.id} ${c.name}: ${c.status}`)) },
    { id: "exits_no_source", label: "Exits (IPO/acquisition) without a source", kind: "hard", value: exitNoSource.length, examples: ex(exitNoSource.map((a) => `${a.id} ${a.targetName}`)) },
    { id: "rounds_roundup_main_source", label: "Rounds whose main source is a roundup list", kind: "trend", value: roundupMain.length, examples: [] },
    { id: "rounds_roundup_only", label: "Rounds sourced only by a roundup list", kind: "trend", value: roundupOnly.length, examples: ex(roundupOnly.map((r) => String(r.id))) },
    { id: "stage_categories", label: `Stage categories in use (of ${ROUND_CATEGORIES.length})`, kind: "trend", value: new Set(rounds.map((r) => roundCategory(r.roundType))).size, examples: [] },
  ];
}
