import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { syncLogs } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { syncAllCompanyJobs, syncCompanyJobs } from "./ats-sync";
import { syncNewsFeeds } from "./news-sync";
import { extractPendingSignals } from "./news-extract";
import { enrichPending, applyWebsiteOverrides, retryWebsites } from "./enrich";
import { backfillLogos } from "./logo";
import { discoverIsraeliBoards } from "./discovery";
import { crawlAllPortfolios } from "./portfolio";
import { verifyPendingRounds } from "./round-verify";
import { historyPending } from "./funding-history";

const DISCOVERY_TTL_MS = 24 * 60 * 60 * 1000; // board discovery once a day

const STALE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const RETRY_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes between auto-attempts

const globalSync = globalThis as unknown as {
  __jobsSyncInFlight?: Promise<unknown>;
  __newsSyncInFlight?: Promise<unknown>;
  __lastJobsAttemptMs?: number;
  __lastNewsAttemptMs?: number;
  __discoveryInFlight?: Promise<unknown>;
  __enrichInFlight?: Promise<unknown>;
  __portfolioInFlight?: Promise<unknown>;
  __companyScansInFlight?: Set<string>;
};

export async function getAutoSyncState() {
  await ensureSeeded();
  const [latestJobsLog] = await db
    .select()
    .from(syncLogs)
    .where(eq(syncLogs.syncType, "ats_jobs"))
    .orderBy(desc(syncLogs.createdAt))
    .limit(1);

  const [latestNewsLog] = await db
    .select()
    .from(syncLogs)
    .where(eq(syncLogs.syncType, "news_rss"))
    .orderBy(desc(syncLogs.createdAt))
    .limit(1);

  return {
    jobsSyncing: Boolean(globalSync.__jobsSyncInFlight),
    newsSyncing: Boolean(globalSync.__newsSyncInFlight),
    lastJobsSyncAt: latestJobsLog?.createdAt ?? null,
    lastJobsMessage: latestJobsLog?.message ?? null,
    lastNewsSyncAt: latestNewsLog?.createdAt ?? null,
    lastNewsMessage: latestNewsLog?.message ?? null,
  };
}

export async function triggerAutoSyncIfStale(): Promise<{
  jobsTriggered: boolean;
  newsTriggered: boolean;
}> {
  if (process.env.DISABLE_AUTO_SYNC === "1") {
    return { jobsTriggered: false, newsTriggered: false };
  }

  const now = Date.now();
  const state = await getAutoSyncState();

  let jobsTriggered = false;
  let newsTriggered = false;

  const jobsAge = state.lastJobsSyncAt
    ? now - new Date(state.lastJobsSyncAt).getTime()
    : Infinity;
  const sinceLastJobsAttempt = now - (globalSync.__lastJobsAttemptMs ?? 0);

  if (
    !globalSync.__jobsSyncInFlight &&
    jobsAge > STALE_TTL_MS &&
    sinceLastJobsAttempt > RETRY_COOLDOWN_MS
  ) {
    globalSync.__lastJobsAttemptMs = now;
    jobsTriggered = true;
    globalSync.__jobsSyncInFlight = syncAllCompanyJobs()
      .catch(() => null)
      .finally(() => {
        globalSync.__jobsSyncInFlight = undefined;
      });
  }

  const newsAge = state.lastNewsSyncAt
    ? now - new Date(state.lastNewsSyncAt).getTime()
    : Infinity;
  const sinceLastNewsAttempt = now - (globalSync.__lastNewsAttemptMs ?? 0);

  if (
    !globalSync.__newsSyncInFlight &&
    newsAge > STALE_TTL_MS &&
    sinceLastNewsAttempt > RETRY_COOLDOWN_MS
  ) {
    globalSync.__lastNewsAttemptMs = now;
    newsTriggered = true;
    // News -> Gemini deal extraction -> new companies -> website + career board enrichment
    globalSync.__newsSyncInFlight = syncNewsFeeds()
      .then(() => extractPendingSignals())
      .then(() => enrichPending(15))
      .then(() => verifyPendingRounds(10)) // second source for new rounds
      .catch(() => null)
      .finally(() => {
        globalSync.__newsSyncInFlight = undefined;
      });
  }

  // New companies (from events or discovery) get a website, logo and career board, a batch at a time.
  if (!globalSync.__enrichInFlight) {
    globalSync.__enrichInFlight = applyWebsiteOverrides()
      .then(() => backfillLogos())
      .then(() => enrichPending(40))
      .then(() => retryWebsites(10)) // unverified or missing websites, weekly per company
      .then(() => historyPending(5)) // earlier rounds of new companies
      .catch(() => null)
      .finally(() => {
        globalSync.__enrichInFlight = undefined;
      });
  }

  const [latestDiscovery] = await db
    .select()
    .from(syncLogs)
    .where(eq(syncLogs.syncType, "ats_discovery"))
    .orderBy(desc(syncLogs.createdAt))
    .limit(1);
  const discoveryAge = latestDiscovery ? now - new Date(latestDiscovery.createdAt).getTime() : Infinity;
  if (!globalSync.__discoveryInFlight && discoveryAge > DISCOVERY_TTL_MS && process.env.GEMINI_API_KEY) {
    globalSync.__discoveryInFlight = discoverIsraeliBoards()
      .catch(() => null)
      .finally(() => {
        globalSync.__discoveryInFlight = undefined;
      });
  }

  // Portfolio pages change slowly: crawl them weekly.
  const [latestPortfolio] = await db
    .select()
    .from(syncLogs)
    .where(eq(syncLogs.syncType, "portfolio_crawl"))
    .orderBy(desc(syncLogs.createdAt))
    .limit(1);
  const portfolioAge = latestPortfolio ? now - new Date(latestPortfolio.createdAt).getTime() : Infinity;
  if (!globalSync.__portfolioInFlight && portfolioAge > 7 * 24 * 60 * 60 * 1000) {
    globalSync.__portfolioInFlight = crawlAllPortfolios()
      .catch(() => null)
      .finally(() => {
        globalSync.__portfolioInFlight = undefined;
      });
  }

  return { jobsTriggered, newsTriggered };
}

export function triggerCompanyScanInBackground(companySlug: string) {
  if (process.env.DISABLE_AUTO_SYNC === "1") return;
  if (!globalSync.__companyScansInFlight) {
    globalSync.__companyScansInFlight = new Set();
  }
  if (globalSync.__companyScansInFlight.has(companySlug)) return;

  globalSync.__companyScansInFlight.add(companySlug);
  void syncCompanyJobs(companySlug)
    .catch(() => null)
    .finally(() => {
      globalSync.__companyScansInFlight?.delete(companySlug);
    });
}
