/**
 * Growth Signals: the read-only source export for Apps Script (GET /api/signals/source).
 *
 * One response with everything the scoring needs, all of it data the site already shows publicly:
 * visible companies (with their job coverage state), their funding rounds (sources, verification, investors) and
 * their open jobs (stable key, country). Hidden companies are left out everywhere.
 * The scoring itself lives in sheets/src/core (Apps Script); nothing here judges or scores.
 */
import { createHash } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { companies, fundingRounds, investors, jobPostings, jobSyncStatus, meta, roundInvestors, syncLogs } from "@/db/schema";
import { fundingStage, roundCategory, safeJsonParseArray } from "./format";
import { jobCountry } from "./geo";
import { jobKey } from "./job-history";
import { visibleJobs } from "./job-count";
import { isPlaceholderCompanyName } from "./company-guards";
import { eventsForSignals, type EventView } from "./company-events";

export const SIGNALS_SCHEMA_VERSION = 1;
export const STALE_AFTER_DAYS = 3;

/**
 * How far a company's job data can be trusted, from the job archive's last sync outcome.
 *   confirmed_zero  the ATS answered with no open jobs (a real 0)
 *   covered         jobs listed by an ATS API
 *   covered_partial jobs read from a career page (scraper)
 *   stale           last successful sync is older than STALE_AFTER_DAYS
 *   failed          the last sync failed
 *   no_source       no job board known
 *   unknown         no archive record yet (before the first nightly run after the archive went live)
 * Only confirmed_zero, covered and covered_partial carry hiring data; the rest is missing, never zero.
 */
export type CoverageState = "confirmed_zero" | "covered" | "covered_partial" | "stale" | "failed" | "no_source" | "unknown";

export function coverageState(
  status: { outcome: string; source: string | null; lastSuccessAt: string | null } | undefined,
  now: Date,
  staleDays = STALE_AFTER_DAYS
): CoverageState {
  if (!status) return "unknown";
  if (status.outcome === "failed") return "failed";
  if (status.outcome === "no_source") return "no_source";
  if (!status.lastSuccessAt || now.getTime() - new Date(status.lastSuccessAt).getTime() > staleDays * 86_400_000) return "stale";
  if (status.outcome === "empty") return "confirmed_zero";
  return status.source === "web" ? "covered_partial" : "covered";
}

export interface SignalsSource {
  schema_version: number;
  generated_at: string;
  data_as_of: { jobs_synced_at: string | null; funding_updated_at: string | null };
  archive_available: boolean;
  counts: { companies: number; rounds: number; jobs: number; company_events: number };
  companies: {
    id: number; slug: string; name: string; sector: string; tagline: string; status: string; hq_city: string;
    total_funding_usd: number; last_round_type: string | null; last_round_date: string | null; stage: string;
    coverage: { state: CoverageState; source: string | null; last_success_at: string | null; last_attempt_at: string | null };
  }[];
  rounds: {
    id: number; company_id: number; round_type: string; category: string; announced_date: string; amount_usd: number | null;
    source_url: string | null; verify_status: string | null; verify_sources: string[]; investors: { name: string; is_lead: boolean }[];
  }[];
  jobs: {
    id: number; company_id: number; job_key: string; external_id: string; title: string; department: string | null;
    location: string; country: string | null; is_israel: boolean; source: string; apply_url: string;
    posted_at: string | null; first_seen_at: string | null;
  }[];
  /** Company events of the last 120 days: verified, and needs_review (approved in the sheet's Review Queue or not used). */
  company_events: {
    id: number; company_id: number; event_type: string; event_date: string; text: string; details: Record<string, unknown>;
    status: string; verified_by: string | null; sources: { url: string; outlet: string | null }[];
  }[];
  hash: string;
}

const maxOf = (xs: (string | null | undefined)[]) => xs.reduce<string | null>((m, x) => (x && (!m || x > m) ? x : m), null);

export async function buildSignalsSource(now = new Date()): Promise<SignalsSource> {
  // Placeholder names ("Stealth Startup") are left out even if a record slipped through unhidden.
  const visible = (await db.select().from(companies))
    .filter((c) => !c.hiddenReason && !isPlaceholderCompanyName(c.name))
    .sort((a, b) => a.id - b.id);
  const ids = new Set(visible.map((c) => c.id));

  // The archive tables exist only after the job-archive migration; without them every company is "unknown".
  let statusRows: (typeof jobSyncStatus.$inferSelect)[] = [];
  let archiveAvailable = true;
  try {
    statusRows = await db.select().from(jobSyncStatus);
  } catch {
    archiveAvailable = false;
  }
  const statusBy = new Map(statusRows.map((s) => [s.companyId, s]));

  const rounds = (await db.select().from(fundingRounds)).filter((r) => ids.has(r.companyId)).sort((a, b) => a.id - b.id);
  const roundIds = rounds.map((r) => r.id);
  const links = roundIds.length
    ? await db
        .select({ roundId: roundInvestors.roundId, isLead: roundInvestors.isLead, name: investors.name })
        .from(roundInvestors)
        .innerJoin(investors, eq(investors.id, roundInvestors.investorId))
        .where(inArray(roundInvestors.roundId, roundIds))
    : [];
  const investorsBy = new Map<number, { name: string; is_lead: boolean }[]>();
  for (const l of links) {
    const list = investorsBy.get(l.roundId) ?? [];
    list.push({ name: l.name, is_lead: l.isLead === 1 });
    investorsBy.set(l.roundId, list);
  }
  for (const list of investorsBy.values()) list.sort((a, b) => Number(b.is_lead) - Number(a.is_lead) || a.name.localeCompare(b.name));

  const jobs = visibleJobs(await db.select().from(jobPostings), ids).sort((a, b) => a.id - b.id);

  // The events table exists only after the company-events migration; without it there are no events.
  let events: EventView[] = [];
  try {
    events = (await eventsForSignals(now)).filter((e) => ids.has(e.company_id));
  } catch {
    events = [];
  }

  const body = {
    companies: visible.map((c) => {
      const s = statusBy.get(c.id);
      return {
        id: c.id, slug: c.slug, name: c.name, sector: c.sector, tagline: c.tagline, status: c.status, hq_city: c.hqCity,
        total_funding_usd: c.totalFundingUsd, last_round_type: c.lastRoundType, last_round_date: c.lastRoundDate,
        stage: fundingStage(c.lastRoundType),
        coverage: {
          state: archiveAvailable ? coverageState(s, now) : ("unknown" as CoverageState),
          source: s?.source ?? null, last_success_at: s?.lastSuccessAt ?? null, last_attempt_at: s?.lastAttemptAt ?? null,
        },
      };
    }),
    rounds: rounds.map((r) => ({
      id: r.id, company_id: r.companyId, round_type: r.roundType, category: roundCategory(r.roundType),
      announced_date: r.announcedDate, amount_usd: r.amountUsd, source_url: r.sourceUrl, verify_status: r.verifyStatus,
      verify_sources: safeJsonParseArray(r.verifySources), investors: investorsBy.get(r.id) ?? [],
    })),
    jobs: jobs.map((j) => ({
      id: j.id, company_id: j.companyId, job_key: jobKey(j), external_id: j.externalId, title: j.title,
      department: j.department, location: j.location, country: jobCountry(j.location), is_israel: j.isIsrael === 1,
      source: j.atsProvider, apply_url: j.applyUrl, posted_at: j.postedAt, first_seen_at: j.firstSeenAt,
    })),
    company_events: events.map((e) => ({
      id: e.id, company_id: e.company_id, event_type: e.event_type, event_date: e.event_date, text: e.text,
      details: e.details as Record<string, unknown>, status: e.status, verified_by: e.verified_by,
      sources: e.sources.map((x) => ({ url: x.url, outlet: x.outlet })),
    })),
  };

  const lastJobsLog = (await db.select().from(syncLogs).where(eq(syncLogs.syncType, "ats_jobs"))).map((l) => l.createdAt);
  return {
    schema_version: SIGNALS_SCHEMA_VERSION,
    generated_at: now.toISOString(),
    data_as_of: {
      jobs_synced_at: maxOf([...jobs.map((j) => j.syncedAt), ...lastJobsLog]),
      funding_updated_at: maxOf(rounds.map((r) => r.verifiedAt ?? r.createdAt)),
    },
    archive_available: archiveAvailable,
    counts: { companies: body.companies.length, rounds: body.rounds.length, jobs: body.jobs.length, company_events: body.company_events.length },
    ...body,
    hash: createHash("sha256").update(JSON.stringify(body)).digest("hex"),
  };
}

/** The batch the site shows (set by the importer), for Apps Script to mark a release as imported. */
/** For the navbar: true once a batch has been imported. False on any error (for example a missing table). */
export async function hasLiveSignalsBatch(): Promise<boolean> {
  try {
    return Boolean((await signalsStatus()).live_batch_id);
  } catch {
    return false;
  }
}

export async function signalsStatus(): Promise<{ live_batch_id: string | null }> {
  const [row] = await db.select().from(meta).where(eq(meta.key, "signals_live_batch"));
  return { live_batch_id: row?.value ?? null };
}
