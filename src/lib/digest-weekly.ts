/**
 * The weekly Israel Startup Digest data (GET /api/digest/weekly), read by the operations sheet's Apps Script.
 *
 * Read-only, and only data the site already shows publicly: visible companies, their sourced funding rounds and
 * exits, and open-job counts from the job archive. It never holds email or subscriber data: the subscriber list
 * lives only in the operations sheet.
 *
 * The week is the 7 days before the request (rounded down to the hour, so a cached answer stays consistent):
 *   rounds         added to the Atlas in the week AND announced in the last 30 days
 *   exits          the same rule (acquisitions.created_at; exits added before it existed are never listed)
 *   new_companies  companies added in the week (companies.created_at), each with the source that brought it
 *   hiring         largest growth in open jobs over the week, only where job data is reliable
 *   send           true when the week has at least one round or exit; otherwise no digest goes out
 * A record without an http(s) source link is left out.
 */
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { acquisitions, companies, fundingRounds, investorPortfolio, investors, jobHistory, jobSyncRuns, jobSyncStatus, roundInvestors } from "@/db/schema";
import { isPlaceholderCompanyName } from "./company-guards";

export const DIGEST_SCHEMA_VERSION = 1;
export const DIGEST_RULES = {
  windowDays: 7,
  announcedWithinDays: 30,
  hiring: { minGrowth: 3, maxItems: 8, freshDays: 3, archiveDays: 8 },
};
const DAY = 86_400_000;

type Company = typeof companies.$inferSelect;

export interface DigestCompanyRef { name: string; slug: string; path: string }
export interface WeeklyDigest {
  schema_version: number;
  generated_at: string;
  window: { from: string; to: string };
  rules: typeof DIGEST_RULES;
  rounds: {
    company: DigestCompanyRef; round_type: string; amount_usd: number | null; announced_date: string; added_at: string;
    investors: { name: string; is_lead: boolean }[]; source_url: string;
  }[];
  new_companies: { company: DigestCompanyRef; sector: string; tagline: string; added_at: string; source_url: string }[];
  exits: {
    company: DigestCompanyRef; exit_type: "Acquisition" | "IPO"; acquirer: string; price_usd: number | null;
    announced_date: string; added_at: string; source_url: string;
  }[];
  hiring: { company: DigestCompanyRef; open_before: number; open_now: number; growth: number; job_source: string }[];
  hiring_available: boolean;
  send: boolean;
}

export function isHttpUrl(u: string | null | undefined): u is string {
  return typeof u === "string" && /^https?:\/\/[^\s"'<>]+$/.test(u.trim());
}

export function isVisible(c: Pick<Company, "hiddenReason" | "name">): boolean {
  return !c.hiddenReason && !isPlaceholderCompanyName(c.name);
}

/** The window: the 7 days before now, rounded down to the hour. */
export function digestWindow(now: Date): { from: string; to: string } {
  const to = Math.floor(now.getTime() / 3_600_000) * 3_600_000;
  return { from: new Date(to - DIGEST_RULES.windowDays * DAY).toISOString(), to: new Date(to).toISOString() };
}

export function inWindow(iso: string | null | undefined, w: { from: string; to: string }): boolean {
  if (!iso) return false;
  const t = Date.parse(iso);
  return !isNaN(t) && t >= Date.parse(w.from) && t < Date.parse(w.to);
}

/**
 * Announced within the last N days of the window's end. A month-only date ("2026-12") counts from its last day,
 * so a round reported with only a month is not dropped by mistake.
 */
export function announcedRecently(date: string, w: { to: string }, days = DIGEST_RULES.announcedWithinDays): boolean {
  let end: number;
  if (/^\d{4}-\d{2}$/.test(date)) {
    const [y, m] = date.split("-").map(Number);
    end = Date.UTC(y, m, 0, 23, 59, 59);
  } else if (/^\d{4}-\d{2}-\d{2}/.test(date)) {
    end = Date.parse(date.slice(0, 10) + "T23:59:59Z");
  } else return false;
  return end >= Date.parse(w.to) - days * DAY;
}

/** Open jobs at a moment, from job_history rows (seen by then and not closed by then). */
export function openAt(rows: { firstSeenAt: string; closedAt: string | null }[], iso: string): number {
  const t = Date.parse(iso);
  return rows.filter((r) => Date.parse(r.firstSeenAt) <= t && (!r.closedAt || Date.parse(r.closedAt) > t)).length;
}

/**
 * Job data is reliable for the week when the jobs come from an ATS (not a career page), the last sync succeeded
 * within 3 days, and the archive has known the company for at least 8 days (otherwise every job would look new).
 */
export function hiringEligible(
  status: { source: string | null; outcome: string; lastSuccessAt: string | null } | undefined,
  firstRunAt: string | undefined,
  w: { from: string; to: string }
): boolean {
  if (!status || !status.source || status.source === "web") return false;
  if (status.outcome !== "ok" && status.outcome !== "empty") return false;
  if (!status.lastSuccessAt || Date.parse(w.to) - Date.parse(status.lastSuccessAt) > DIGEST_RULES.hiring.freshDays * DAY) return false;
  return !!firstRunAt && Date.parse(firstRunAt) <= Date.parse(w.to) - DIGEST_RULES.hiring.archiveDays * DAY;
}

const ref = (c: Company): DigestCompanyRef => ({ name: c.name, slug: c.slug, path: `/companies/${c.slug}` });

export async function buildWeeklyDigest(now = new Date()): Promise<WeeklyDigest> {
  const w = digestWindow(now);
  const all = await db.select().from(companies);
  const byId = new Map(all.filter(isVisible).map((c) => [c.id, c]));

  // Funding rounds
  const allRounds = (await db.select().from(fundingRounds)).filter((r) => byId.has(r.companyId));
  const weekRounds = allRounds
    .filter((r) => inWindow(r.createdAt, w) && announcedRecently(r.announcedDate, w) && isHttpUrl(r.sourceUrl))
    .sort((a, b) => (b.amountUsd ?? -1) - (a.amountUsd ?? -1) || b.announcedDate.localeCompare(a.announcedDate) || a.id - b.id);
  const ids = weekRounds.map((r) => r.id);
  const links = ids.length
    ? await db
        .select({ roundId: roundInvestors.roundId, isLead: roundInvestors.isLead, name: investors.name })
        .from(roundInvestors)
        .innerJoin(investors, eq(investors.id, roundInvestors.investorId))
        .where(inArray(roundInvestors.roundId, ids))
    : [];
  const investorsBy = new Map<number, { name: string; is_lead: boolean }[]>();
  for (const l of links) investorsBy.set(l.roundId, [...(investorsBy.get(l.roundId) ?? []), { name: l.name, is_lead: l.isLead === 1 }]);
  for (const list of investorsBy.values()) list.sort((a, b) => Number(b.is_lead) - Number(a.is_lead) || a.name.localeCompare(b.name));

  const rounds = weekRounds.map((r) => ({
    company: ref(byId.get(r.companyId)!), round_type: r.roundType, amount_usd: r.amountUsd ?? null, announced_date: r.announcedDate,
    added_at: r.createdAt, investors: investorsBy.get(r.id) ?? [], source_url: r.sourceUrl!.trim(),
  }));

  // Exits
  const allExits = await db.select().from(acquisitions);
  const exits = allExits
    .filter((a) => a.targetCompanyId !== null && byId.has(a.targetCompanyId) && inWindow(a.createdAt, w) && announcedRecently(a.announcedDate, w) && isHttpUrl(a.sourceUrl))
    .sort((a, b) => b.announcedDate.localeCompare(a.announcedDate) || a.id - b.id)
    .map((a) => ({
      company: ref(byId.get(a.targetCompanyId!)!), exit_type: (a.exitType === "IPO" ? "IPO" : "Acquisition") as "IPO" | "Acquisition",
      acquirer: a.acquirerName, price_usd: a.priceUsd ?? null, announced_date: a.announcedDate, added_at: a.createdAt!, source_url: a.sourceUrl!.trim(),
    }));

  // New companies: each with the source that brought it (a round, an exit or a VC portfolio page); none, not listed
  const fresh = [...byId.values()].filter((c) => inWindow(c.createdAt, w)).sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id - b.id);
  const freshIds = new Set(fresh.map((c) => c.id));
  const portfolio = freshIds.size ? (await db.select().from(investorPortfolio)).filter((p) => freshIds.has(p.companyId)) : [];
  const firstSource = (id: number): string | null => {
    const r = allRounds.filter((x) => x.companyId === id && isHttpUrl(x.sourceUrl)).sort((a, b) => a.id - b.id)[0];
    if (r) return r.sourceUrl!.trim();
    const a = allExits.filter((x) => x.targetCompanyId === id && isHttpUrl(x.sourceUrl)).sort((p, q) => p.id - q.id)[0];
    if (a) return a.sourceUrl!.trim();
    const p = portfolio.filter((x) => x.companyId === id && isHttpUrl(x.sourceUrl)).sort((p1, p2) => p1.id - p2.id)[0];
    return p ? p.sourceUrl.trim() : null;
  };
  const new_companies = fresh.flatMap((c) => {
    const source = firstSource(c.id);
    return source ? [{ company: ref(c), sector: c.sector, tagline: c.tagline, added_at: c.createdAt!, source_url: source }] : [];
  });

  // Hiring growth (the job archive tables exist only after the job-archive migration)
  let hiring: WeeklyDigest["hiring"] = [];
  let hiringAvailable = true;
  try {
    const status = new Map((await db.select().from(jobSyncStatus)).map((s) => [s.companyId, s]));
    const firstRun = new Map<number, string>();
    for (const r of await db.select({ companyId: jobSyncRuns.companyId, startedAt: jobSyncRuns.startedAt }).from(jobSyncRuns)) {
      const cur = firstRun.get(r.companyId);
      if (!cur || r.startedAt < cur) firstRun.set(r.companyId, r.startedAt);
    }
    const eligible = [...byId.keys()].filter((id) => hiringEligible(status.get(id), firstRun.get(id), w));
    const rows = eligible.length ? await db.select().from(jobHistory).where(inArray(jobHistory.companyId, eligible)) : [];
    hiring = eligible
      .map((id) => {
        const src = status.get(id)!.source!;
        const mine = rows.filter((r) => r.companyId === id && r.source === src);
        const before = openAt(mine, w.from), now_ = openAt(mine, w.to);
        return { company: ref(byId.get(id)!), open_before: before, open_now: now_, growth: now_ - before, job_source: src };
      })
      .filter((h) => h.growth >= DIGEST_RULES.hiring.minGrowth)
      .sort((a, b) => b.growth - a.growth || b.open_now - a.open_now || a.company.name.localeCompare(b.company.name))
      .slice(0, DIGEST_RULES.hiring.maxItems);
  } catch {
    hiringAvailable = false;
  }

  return {
    schema_version: DIGEST_SCHEMA_VERSION,
    generated_at: now.toISOString(),
    window: w,
    rules: DIGEST_RULES,
    rounds,
    new_companies,
    exits,
    hiring,
    hiring_available: hiringAvailable,
    send: rounds.length > 0 || exits.length > 0,
  };
}
