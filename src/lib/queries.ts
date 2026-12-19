import { ofVisibleCompanies, visibleCompanyIds } from "./visibility";
import { recentCompanyEvents, type EventView } from "./company-events";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { SHOW_NEWS, showInNewsList } from "./news-visibility";
import { db } from "@/db";
import {
  companies,
  investors,
  fundingRounds,
  roundInvestors,
  acquisitions,
  jobPostings,
  newsSignals,
  syncLogs,
  investorPortfolio,
} from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import {
  getAutoSyncState,
  triggerAutoSyncIfStale,
  triggerCompanyScanInBackground,
} from "./auto-sync";
import { byPostedDate, safeJsonParseArray } from "./format";

/** An investor's main industries: the most common sectors among the companies it backed (top 3). */
function mainSectors(sectors: (string | null | undefined)[], fallback: string[]): string[] {
  const n = new Map<string, number>();
  for (const s of sectors) if (s && s !== "Other") n.set(s, (n.get(s) ?? 0) + 1);
  const top = [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s]) => s);
  return top.length ? top : fallback;
}

export const OVERVIEW_YEAR = "2026";

/**
 * The one definition of a job opening used by every page: a job of a visible (not hidden) company.
 * An Israeli job opening is such a job whose stored location identifies Israel (is_israel = 1).
 */
import { visibleJobs, israeliJobCount } from "./job-count";
export { visibleJobs, israeliJobCount };

export async function getEcosystemOverview() {
  await ensureSeeded();
  void triggerAutoSyncIfStale();
  const syncState = await getAutoSyncState();

  const allCompanies = (await db.select().from(companies)).filter((c) => !c.hiddenReason);
  const shownIds = visibleCompanyIds(allCompanies);
  // Hidden companies are hidden everywhere: their rounds and exits are not listed or counted either.
  const allRounds = ofVisibleCompanies(
    await db.select().from(fundingRounds).orderBy(desc(fundingRounds.announcedDate)),
    (r) => r.companyId,
    shownIds
  );
  const allAcquisitions = ofVisibleCompanies(
    await db.select().from(acquisitions).orderBy(desc(acquisitions.announcedDate)),
    (a) => a.targetCompanyId,
    shownIds
  );
  const allJobs = visibleJobs(await db.select().from(jobPostings), new Set(allCompanies.map((c) => c.id)));
  // The news list: hidden headlines left out; one with no company or deal link needs the model's tech verdict.
  // SHOW_NEWS off: no headline is read or returned (the box is hidden; the pipeline still runs).
  const allSignals = SHOW_NEWS
    ? (await db.select().from(newsSignals).orderBy(desc(newsSignals.publishedAt)).limit(400)).filter(showInNewsList).slice(0, 12)
    : [];
  const recentLogs = await db
    .select()
    .from(syncLogs)
    .orderBy(desc(syncLogs.createdAt))
    .limit(8);

  const companyMap = new Map(allCompanies.map((c) => [c.id, c]));

  // The overview covers one year: the period with complete, sourced coverage.
  const yearRounds_src = allRounds.filter((r) => r.announcedDate.startsWith(OVERVIEW_YEAR));
  const yearAcquisitions = allAcquisitions.filter((a) => a.announcedDate.startsWith(OVERVIEW_YEAR));

  const totalFundingTrackedUsd = yearRounds_src.reduce((sum, r) => sum + (r.amountUsd ?? 0), 0);
  const unicornCount = allCompanies.filter((c) => c.isUnicorn === 1).length;
  const activeCount = allCompanies.filter((c) => c.status === "Active").length;
  const acquiredCount = allCompanies.filter((c) => c.status === "Acquired").length;
  const publicCount = allCompanies.filter((c) => c.status === "Public").length;

  const totalExitValueUsd = yearAcquisitions.reduce(
    (sum, a) => sum + (a.priceUsd ?? 0),
    0
  );

  // Capital raised in the overview year, by sector (company count = companies that raised)
  const sectorStatsMap = new Map<
    string,
    { sector: string; companyCount: number; totalFundingUsd: number; ids: Set<number> }
  >();
  for (const r of yearRounds_src) {
    const sector = companyMap.get(r.companyId)?.sector ?? "Other";
    const entry = sectorStatsMap.get(sector) ?? { sector, companyCount: 0, totalFundingUsd: 0, ids: new Set<number>() };
    entry.totalFundingUsd += r.amountUsd ?? 0;
    entry.ids.add(r.companyId);
    entry.companyCount = entry.ids.size;
    sectorStatsMap.set(sector, entry);
  }
  const sectorBreakdown = Array.from(sectorStatsMap.values())
    .map(({ ids: _ids, ...rest }) => rest)
    .sort((a, b) => b.totalFundingUsd - a.totalFundingUsd);

  // Funding by month of the overview year
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const lastMonth = Math.max(0, ...yearRounds_src.map((r) => Number(r.announcedDate.slice(5, 7)) || 0));
  const fundingByMonth = MONTHS.slice(0, lastMonth).map((label, idx) => {
    const key = `${OVERVIEW_YEAR}-${String(idx + 1).padStart(2, "0")}`;
    const rs = yearRounds_src.filter((r) => r.announcedDate.startsWith(key));
    return { month: key, label, amountUsd: rs.reduce((s, r) => s + (r.amountUsd ?? 0), 0), roundCount: rs.length };
  });

  // Top investors
  const allInvestors = await db.select().from(investors);
  const roundMap = new Map(allRounds.map((r) => [r.id, r]));
  const allRoundInvestors = (await db.select().from(roundInvestors)).filter((ri) => roundMap.has(ri.roundId));

  const investorStats = allInvestors.map((inv) => {
    const links = allRoundInvestors.filter((ri) => ri.investorId === inv.id);
    const companyIds = new Set<number>();
    let leadCount = 0;
    for (const link of links) {
      if (link.isLead === 1) leadCount += 1;
      const r = roundMap.get(link.roundId);
      if (r) companyIds.add(r.companyId);
    }
    return {
      id: inv.id,
      slug: inv.slug,
      name: inv.name,
      type: inv.type,
      hqCountry: inv.hqCountry,
      dealsCount: links.length,
      leadCount,
      portfolioCount: companyIds.size,
    };
  });
  const topInvestors = investorStats
    .filter((i) => i.dealsCount > 0)
    .sort((a, b) => b.portfolioCount - a.portfolioCount || b.dealsCount - a.dealsCount)
    .slice(0, 8);

  // Recent rounds enriched
  const recentRounds = allRounds.slice(0, 8).map((r) => {
    const comp = companyMap.get(r.companyId);
    const links = allRoundInvestors.filter((ri) => ri.roundId === r.id);
    const invNames = links
      .map((l) => {
        const inv = allInvestors.find((i) => i.id === l.investorId);
        return inv ? { name: inv.name, slug: inv.slug, isLead: l.isLead === 1 } : null;
      })
      .filter(Boolean);
    return {
      ...r,
      companyName: comp?.name ?? "Unknown",
      companySlug: comp?.slug ?? "",
      companySector: comp?.sector ?? "",
      companyDomain: comp?.domain ?? "",
      investors: invNames,
    };
  });

  // Every round of the overview year, for the interactive chart and list
  const yearRounds = yearRounds_src.map((r) => {
    const comp = companyMap.get(r.companyId);
    const names = allRoundInvestors
      .filter((ri) => ri.roundId === r.id)
      .sort((x, y) => y.isLead - x.isLead)
      .map((l) => allInvestors.find((i) => i.id === l.investorId)?.name)
      .filter((n): n is string => Boolean(n));
    return {
      id: r.id,
      announcedDate: r.announcedDate,
      amountUsd: r.amountUsd,
      postMoneyValuationUsd: r.postMoneyValuationUsd,
      roundType: r.roundType,
      companyName: comp?.name ?? "Unknown",
      companySlug: comp?.slug ?? "",
      companyDomain: comp?.domain ?? "",
      sector: comp?.sector ?? "Other",
      investors: names,
    };
  });

  // Top valuations
  const topValuations = [...allCompanies]
    .filter((c) => (c.latestValuationUsd ?? 0) > 0)
    .sort((a, b) => (b.latestValuationUsd ?? 0) - (a.latestValuationUsd ?? 0))
    .slice(0, 8);

  const israelJobsCount = israeliJobCount(allJobs);

  return {
    metrics: {
      totalCompanies: allCompanies.length,
      activeCount,
      acquiredCount,
      publicCount,
      unicornCount,
      totalFundingTrackedUsd,
      totalRounds: yearRounds_src.length,
      totalAcquisitions: yearAcquisitions.length,
      overviewYear: OVERVIEW_YEAR,
      totalExitValueUsd,
      totalJobs: allJobs.length,
      israelJobsCount,
      newsSignalsCount: allSignals.length,
    },
    sectorBreakdown,
    fundingByMonth,
    yearRounds,
    topInvestors,
    recentRounds,
    recentAcquisitions: allAcquisitions.slice(0, 8).map((a) => ({
      ...a,
      targetSlug: a.targetCompanyId ? companyMap.get(a.targetCompanyId)?.slug ?? null : null,
    })),
    topValuations,
    recentSignals: allSignals.map((s) => ({
      ...s,
      companyName: s.matchedCompanyId ? companyMap.get(s.matchedCompanyId)?.name ?? null : null,
      companySlug: s.matchedCompanyId ? companyMap.get(s.matchedCompanyId)?.slug ?? null : null,
    })),
    recentLogs,
    syncState,
  };
}

export interface CompanyFilters {
  q?: string;
  sector?: string;
  status?: string;
  hqCity?: string;
  unicornOnly?: boolean;
  hasJobsOnly?: boolean;
  minFundingM?: number;
  sort?: string;
}

export async function queryCompanies(filters: CompanyFilters = {}) {
  await ensureSeeded();

  const allCompanies = (await db.select().from(companies)).filter((c) => !c.hiddenReason);
  const jobCountsRows = await db
    .select({
      companyId: jobPostings.companyId,
      total: sql<number>`count(*)`,
      israelTotal: sql<number>`sum(case when ${jobPostings.isIsrael} = 1 then 1 else 0 end)`,
    })
    .from(jobPostings)
    .groupBy(jobPostings.companyId);

  const roundCountsRows = await db
    .select({
      companyId: fundingRounds.companyId,
      total: sql<number>`count(*)`,
    })
    .from(fundingRounds)
    .groupBy(fundingRounds.companyId);

  const jobMap = new Map(
    jobCountsRows.map((r) => [
      r.companyId,
      { total: Number(r.total), israel: Number(r.israelTotal ?? 0) },
    ])
  );
  const roundCountMap = new Map(
    roundCountsRows.map((r) => [r.companyId, Number(r.total)])
  );

  let results = allCompanies.map((c) => ({
    ...c,
    foundersList: safeJsonParseArray(c.founders),
    openJobsCount: jobMap.get(c.id)?.total ?? 0,
    israelJobsCount: jobMap.get(c.id)?.israel ?? 0,
    roundsCount: roundCountMap.get(c.id) ?? 0,
  }));

  if (filters.q) {
    const q = filters.q.toLowerCase().trim();
    results = results.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.tagline.toLowerCase().includes(q) ||
        c.sector.toLowerCase().includes(q) ||
        (c.subSector ?? "").toLowerCase().includes(q) ||
        c.hqCity.toLowerCase().includes(q) ||
        c.foundersList.some((f) => f.toLowerCase().includes(q))
    );
  }
  if (filters.sector && filters.sector !== "all") {
    results = results.filter((c) => c.sector === filters.sector);
  }
  if (filters.status && filters.status !== "all") {
    results = results.filter((c) => c.status === filters.status);
  }
  if (filters.hqCity && filters.hqCity !== "all") {
    results = results.filter((c) => c.hqCity === filters.hqCity);
  }
  if (filters.unicornOnly) {
    results = results.filter((c) => c.isUnicorn === 1);
  }
  if (filters.hasJobsOnly) {
    results = results.filter((c) => c.openJobsCount > 0);
  }
  if (filters.minFundingM && filters.minFundingM > 0) {
    const minUsd = filters.minFundingM * 1_000_000;
    results = results.filter((c) => c.totalFundingUsd >= minUsd);
  }

  switch (filters.sort) {
    case "valuation_desc":
      results.sort(
        (a, b) => (b.latestValuationUsd ?? 0) - (a.latestValuationUsd ?? 0)
      );
      break;
    case "recent_round":
      results.sort((a, b) =>
        (b.lastRoundDate ?? "").localeCompare(a.lastRoundDate ?? "")
      );
      break;
    case "jobs_desc":
      results.sort((a, b) => b.openJobsCount - a.openJobsCount);
      break;
    case "name_asc":
      results.sort((a, b) => a.name.localeCompare(b.name));
      break;
    case "funding_desc":
    default:
      results.sort((a, b) => b.totalFundingUsd - a.totalFundingUsd);
      break;
  }

  const sectors = Array.from(new Set(allCompanies.map((c) => c.sector))).sort();
  const cities = Array.from(new Set(allCompanies.map((c) => c.hqCity))).sort();

  return { companies: results, sectors, cities };
}

export async function getCompanyProfile(slug: string) {
  await ensureSeeded();

  const [company] = await db
    .select()
    .from(companies)
    .where(eq(companies.slug, slug));
  if (!company || company.hiddenReason) return null;

  const rounds = await db
    .select()
    .from(fundingRounds)
    .where(eq(fundingRounds.companyId, company.id))
    .orderBy(desc(fundingRounds.announcedDate));

  const allInvestors = await db.select().from(investors);
  const invMap = new Map(allInvestors.map((i) => [i.id, i]));
  const allRoundInvestors = await db.select().from(roundInvestors);

  const enrichedRounds = rounds.map((r) => {
    const links = allRoundInvestors.filter((ri) => ri.roundId === r.id);
    const roundInvs = links
      .map((l) => {
        const inv = invMap.get(l.investorId);
        return inv
          ? {
              id: inv.id,
              slug: inv.slug,
              name: inv.name,
              type: inv.type,
              isLead: l.isLead === 1,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => Number(b.isLead) - Number(a.isLead));
    return {
      ...r,
      investors: roundInvs,
    };
  });

  // Unique investors across all rounds
  const uniqueInvestorsMap = new Map<
    number,
    { id: number; slug: string; name: string; type: string; leadRounds: number; totalRounds: number }
  >();
  for (const r of enrichedRounds) {
    for (const inv of r.investors) {
      const curr = uniqueInvestorsMap.get(inv.id) ?? {
        id: inv.id,
        slug: inv.slug,
        name: inv.name,
        type: inv.type,
        leadRounds: 0,
        totalRounds: 0,
      };
      curr.totalRounds += 1;
      if (inv.isLead) curr.leadRounds += 1;
      uniqueInvestorsMap.set(inv.id, curr);
    }
  }

  const companyAcquisitions = await db
    .select()
    .from(acquisitions)
    .where(eq(acquisitions.targetCompanyId, company.id));

  const jobs = await db
    .select()
    .from(jobPostings)
    .where(eq(jobPostings.companyId, company.id))
    .orderBy(desc(jobPostings.isIsrael), jobPostings.title);

  if (jobs.length === 0 && (company.careersUrl || company.website)) {
    triggerCompanyScanInBackground(company.slug);
  }

  const signals = !SHOW_NEWS ? [] : await db
    .select()
    .from(newsSignals)
    .where(and(eq(newsSignals.matchedCompanyId, company.id), isNull(newsSignals.hiddenReason)))
    .orderBy(desc(newsSignals.publishedAt))
    .limit(15);

  // Verified company events of the last 12 months (none before the company-events migration).
  let events: EventView[] = [];
  try {
    events = await recentCompanyEvents(company.id);
  } catch {
    events = [];
  }

  return {
    company: {
      ...company,
      foundersList: safeJsonParseArray(company.founders),
    },
    events,
    rounds: enrichedRounds,
    investors: Array.from(uniqueInvestorsMap.values()).sort(
      (a, b) => b.leadRounds - a.leadRounds || b.totalRounds - a.totalRounds
    ),
    acquisitions: companyAcquisitions,
    jobs,
    signals,
  };
}

export async function queryRounds(filters: {
  q?: string;
  roundType?: string;
  sector?: string;
}) {
  await ensureSeeded();

  const allCompanies = (await db.select().from(companies)).filter((c) => !c.hiddenReason);
  const compMap = new Map(allCompanies.map((c) => [c.id, c]));
  const allRounds = await db
    .select()
    .from(fundingRounds)
    .orderBy(desc(fundingRounds.announcedDate));
  const allInvestors = await db.select().from(investors);
  const invMap = new Map(allInvestors.map((i) => [i.id, i]));
  const allLinks = await db.select().from(roundInvestors);

  let rounds = allRounds.filter((r) => compMap.has(r.companyId)).map((r) => {
    const comp = compMap.get(r.companyId);
    const links = allLinks.filter((l) => l.roundId === r.id);
    const roundInvs = links
      .map((l) => {
        const inv = invMap.get(l.investorId);
        return inv
          ? { id: inv.id, slug: inv.slug, name: inv.name, isLead: l.isLead === 1 }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => Number(b.isLead) - Number(a.isLead));

    return {
      ...r,
      companyName: comp?.name ?? "Unknown",
      companySlug: comp?.slug ?? "",
      companySector: comp?.sector ?? "",
      companyDomain: comp?.domain ?? "",
      companyHqCity: comp?.hqCity ?? "",
      investors: roundInvs,
    };
  });

  if (filters.q) {
    const q = filters.q.toLowerCase().trim();
    rounds = rounds.filter(
      (r) =>
        r.companyName.toLowerCase().includes(q) ||
        r.roundType.toLowerCase().includes(q) ||
        r.investors.some((i) => i.name.toLowerCase().includes(q))
    );
  }
  if (filters.roundType && filters.roundType !== "all") {
    rounds = rounds.filter((r) => r.roundType === filters.roundType);
  }
  if (filters.sector && filters.sector !== "all") {
    rounds = rounds.filter((r) => r.companySector === filters.sector);
  }

  const allAcqs = ofVisibleCompanies(
    await db.select().from(acquisitions).orderBy(desc(acquisitions.announcedDate)),
    (a) => a.targetCompanyId,
    new Set(compMap.keys())
  );

  const roundTypes = Array.from(new Set(allRounds.filter((r) => compMap.has(r.companyId)).map((r) => r.roundType)));
  const sectors = Array.from(new Set(allCompanies.map((c) => c.sector))).sort();

  return {
    rounds,
    acquisitions: allAcqs.map((a) => ({
      ...a,
      targetSlug: a.targetCompanyId
        ? compMap.get(a.targetCompanyId)?.slug ?? null
        : null,
    })),
    roundTypes,
    sectors,
  };
}

export async function queryInvestors(q?: string, type?: string) {
  await ensureSeeded();

  const allInvestors = await db.select().from(investors);
  const allCompanies = (await db.select().from(companies)).filter((c) => !c.hiddenReason);
  const allRounds = ofVisibleCompanies(await db.select().from(fundingRounds), (r) => r.companyId, visibleCompanyIds(allCompanies));
  const roundMap = new Map(allRounds.map((r) => [r.id, r]));
  const allLinks = (await db.select().from(roundInvestors)).filter((l) => roundMap.has(l.roundId));
  const allListed = await db.select().from(investorPortfolio);

  const compMap = new Map(allCompanies.map((c) => [c.id, c]));

  let list = allInvestors.map((inv) => {
    const links = allLinks.filter((l) => l.investorId === inv.id);
    const portfolioIds = new Set<number>();
    let leadRounds = 0;
    let totalParticipatedUsd = 0;

    for (const l of links) {
      if (l.isLead === 1) leadRounds += 1;
      const r = roundMap.get(l.roundId);
      if (r) {
        portfolioIds.add(r.companyId);
        totalParticipatedUsd += r.amountUsd ?? 0;
      }
    }

    const portfolioPreview = Array.from(portfolioIds)
      .slice(0, 5)
      .map((cid) => compMap.get(cid))
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .map((c) => ({ name: c.name, slug: c.slug }));

    const backed = new Set([...portfolioIds, ...allListed.filter((l) => l.investorId === inv.id).map((l) => l.companyId)]);
    return {
      ...inv,
      focusSectorsList: mainSectors([...backed].map((cid) => compMap.get(cid)?.sector), safeJsonParseArray(inv.focusSectors)),
      roundsCount: links.length,
      leadRounds,
      portfolioCount: portfolioIds.size,
      totalParticipatedUsd,
      portfolioPreview,
    };
  });

  if (q) {
    const lower = q.toLowerCase().trim();
    list = list.filter(
      (i) =>
        i.name.toLowerCase().includes(lower) ||
        i.hqCountry.toLowerCase().includes(lower) ||
        i.focusSectorsList.some((s) => s.toLowerCase().includes(lower))
    );
  }
  if (type && type !== "all") {
    list = list.filter((i) => i.type === type);
  }

  list.sort(
    (a, b) =>
      b.portfolioCount - a.portfolioCount ||
      b.leadRounds - a.leadRounds ||
      b.roundsCount - a.roundsCount
  );

  return {
    investors: list,
    types: Array.from(new Set(allInvestors.map((i) => i.type))).sort(),
  };
}

export async function getInvestorProfile(slug: string) {
  await ensureSeeded();

  const [investor] = await db
    .select()
    .from(investors)
    .where(eq(investors.slug, slug));
  if (!investor) return null;

  const links = await db
    .select()
    .from(roundInvestors)
    .where(eq(roundInvestors.investorId, investor.id));
  const allRounds = await db
    .select()
    .from(fundingRounds)
    .orderBy(desc(fundingRounds.announcedDate));
  const allCompanies = (await db.select().from(companies)).filter((c) => !c.hiddenReason);

  const compMap = new Map(allCompanies.map((c) => [c.id, c]));
  const linkByRound = new Map(links.map((l) => [l.roundId, l]));

  const participatedRounds = allRounds
    .filter((r) => linkByRound.has(r.id) && compMap.has(r.companyId))
    .map((r) => {
      const comp = compMap.get(r.companyId);
      const link = linkByRound.get(r.id)!;
      return {
        ...r,
        isLead: link.isLead === 1,
        companyName: comp?.name ?? "Unknown",
        companySlug: comp?.slug ?? "",
        companySector: comp?.sector ?? "",
        companyDomain: comp?.domain ?? "",
        companyStatus: comp?.status ?? "Active",
      };
    });

  const portfolioCompaniesMap = new Map<
    number,
    typeof allCompanies[number] & { roundsWithInvestor: number; ledRound: boolean }
  >();
  for (const r of participatedRounds) {
    const comp = compMap.get(r.companyId);
    if (!comp) continue;
    const curr = portfolioCompaniesMap.get(comp.id) ?? {
      ...comp,
      roundsWithInvestor: 0,
      ledRound: false,
    };
    curr.roundsWithInvestor += 1;
    if (r.isLead) curr.ledRound = true;
    portfolioCompaniesMap.set(comp.id, curr);
  }

  // Companies listed on the fund's own portfolio page, even without a tracked round.
  const listed = await db.select().from(investorPortfolio).where(eq(investorPortfolio.investorId, investor.id));
  for (const l of listed) {
    const comp = compMap.get(l.companyId);
    if (!comp || portfolioCompaniesMap.has(comp.id)) continue;
    portfolioCompaniesMap.set(comp.id, { ...comp, roundsWithInvestor: 0, ledRound: false });
  }

  return {
    investor: {
      ...investor,
      focusSectorsList: mainSectors([...portfolioCompaniesMap.values()].map((c) => c.sector), safeJsonParseArray(investor.focusSectors)),
    },
    rounds: participatedRounds,
    portfolio: Array.from(portfolioCompaniesMap.values()).sort(
      (a, b) => b.totalFundingUsd - a.totalFundingUsd
    ),
  };
}

export async function queryJobs(filters: {
  q?: string;
  sector?: string;
  companySlug?: string;
  israelOnly?: boolean;
}) {
  await ensureSeeded();
  void triggerAutoSyncIfStale();
  const syncState = await getAutoSyncState();

  const allJobs = await db
    .select()
    .from(jobPostings)
    .orderBy(desc(jobPostings.isIsrael), desc(jobPostings.syncedAt));
  const allCompanies = (await db.select().from(companies)).filter((c) => !c.hiddenReason);
  const compMap = new Map(allCompanies.map((c) => [c.id, c]));

  const countable = visibleJobs(allJobs, new Set(compMap.keys()));
  let jobs = countable.map((j) => {
    const comp = compMap.get(j.companyId);
    return {
      ...j,
      companyName: comp?.name ?? "Unknown",
      companySlug: comp?.slug ?? "",
      companySector: comp?.sector ?? "",
      companyDomain: comp?.domain ?? "",
    };
  });

  if (filters.q) {
    const q = filters.q.toLowerCase().trim();
    jobs = jobs.filter(
      (j) =>
        j.title.toLowerCase().includes(q) ||
        (j.department ?? "").toLowerCase().includes(q) ||
        j.location.toLowerCase().includes(q) ||
        j.companyName.toLowerCase().includes(q)
    );
  }
  if (filters.sector && filters.sector !== "all") {
    jobs = jobs.filter((j) => j.companySector === filters.sector);
  }
  if (filters.companySlug && filters.companySlug !== "all") {
    jobs = jobs.filter((j) => j.companySlug === filters.companySlug);
  }
  if (filters.israelOnly) {
    jobs = jobs.filter((j) => j.isIsrael === 1);
  }
  // Newest posting first, one list across companies; jobs without a posting date last (format.byPostedDate).
  jobs.sort(byPostedDate);

  const atsEnabledCompanies = allCompanies
    .filter((c) => Boolean(c.atsProvider || c.atsBoardToken || c.careersUrl || c.website))
    .map((c) => ({
      slug: c.slug,
      name: c.name,
      atsProvider: c.atsProvider,
      atsBoardToken: c.atsBoardToken,
      careersUrl: c.careersUrl,
    }));

  return {
    jobs,
    totalCount: countable.length,
    israelCount: israeliJobCount(countable),
    atsEnabledCompanies,
    sectors: Array.from(new Set(allCompanies.map((c) => c.sector))).sort(),
    syncState,
  };
}
