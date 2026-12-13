/**
 * Job archive: writes one company's sync result to job_history, job_events, job_sync_runs and job_sync_status.
 * Called by syncCompanyJobs after the existing job_postings write, which it never changes. Rules: job-history.ts.
 *
 * Not one transaction (the local better-sqlite3 driver only runs synchronous transactions): the run and status
 * rows are written last, so a failure part-way is visible as a run without its row, and the next successful
 * refresh brings the history back in line.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { jobEvents, jobHistory, jobSyncRuns, jobSyncStatus } from "@/db/schema";
import { jobCountry } from "./geo";
import { stripTrackingParams } from "./url-clean";
import {
  DEFAULT_DROP_CONFIRMATIONS, NO_HOLD, jobKey, planHistoryUpdate,
  type HistoryRow, type HoldState, type SeenJob, type SyncOutcome,
} from "./job-history";

export interface RecordJobSyncInput {
  companyId: number;
  runId: string;
  outcome: SyncOutcome;
  source: string | null;
  jobs: { externalId: string; title: string; department: string | null; location: string; isIsrael: boolean; atsProvider: string; applyUrl: string; postedAt: string | null }[];
  carriedFirstSeen?: Map<string, string>; // job_postings.first_seen_at by external id, from before the sync
  note?: string | null;
  now?: string;
}

export function dropConfirmationsNeeded(): number {
  const n = Number(process.env.JOB_DROP_CONFIRMATIONS);
  return Number.isInteger(n) && n >= 1 ? n : DEFAULT_DROP_CONFIRMATIONS;
}

const CHUNK = 400; // stay well under SQLite's bound-parameter limit

async function forChunks(ids: number[], fn: (part: number[]) => Promise<unknown>) {
  for (let i = 0; i < ids.length; i += CHUNK) await fn(ids.slice(i, i + CHUNK));
}

export async function recordJobSync(input: RecordJobSyncInput): Promise<{ inserted: number; closed: number; reopened: number; note: string | null }> {
  const now = input.now ?? new Date().toISOString();
  const { companyId, runId } = input;

  const historyRows: HistoryRow[] = await db
    .select({
      id: jobHistory.id, source: jobHistory.source, jobKey: jobHistory.jobKey, externalId: jobHistory.externalId,
      title: jobHistory.title, department: jobHistory.department, location: jobHistory.location,
      country: jobHistory.country, isIsrael: jobHistory.isIsrael, applyUrl: jobHistory.applyUrl,
      postedAt: jobHistory.postedAt, missedSyncs: jobHistory.missedSyncs, closedAt: jobHistory.closedAt,
    })
    .from(jobHistory)
    .where(eq(jobHistory.companyId, companyId));
  const [status] = await db.select().from(jobSyncStatus).where(eq(jobSyncStatus.companyId, companyId));
  const hold: HoldState = status?.holdSource
    ? { source: status.holdSource, keysHash: status.holdKeysHash, confirmations: status.holdConfirmations }
    : NO_HOLD;

  const seen: SeenJob[] = input.jobs.map((j) => ({
    source: j.atsProvider,
    jobKey: jobKey(j),
    externalId: j.externalId,
    title: j.title,
    department: j.department,
    location: j.location,
    country: jobCountry(j.location),
    isIsrael: j.isIsrael ? 1 : 0,
    applyUrl: stripTrackingParams(j.applyUrl), // same as job_postings: no tracking or email parameters
    postedAt: j.postedAt,
    firstSeenAt: input.carriedFirstSeen?.get(j.externalId) ?? now,
  }));

  const plan = planHistoryUpdate({
    outcome: input.outcome, source: input.source, seen, history: historyRows, hold,
    confirmationsNeeded: dropConfirmationsNeeded(),
  });

  if (plan.touchesHistory) {
    const initial = historyRows.length === 0;
    for (const job of plan.inserts) {
      const [row] = await db
        .insert(jobHistory)
        .values({
          companyId, source: job.source, jobKey: job.jobKey, externalId: job.externalId, title: job.title,
          department: job.department, location: job.location, country: job.country, isIsrael: job.isIsrael,
          applyUrl: job.applyUrl, postedAt: job.postedAt, firstSeenAt: job.firstSeenAt, lastSeenAt: now,
        })
        .returning({ id: jobHistory.id });
      await db.insert(jobEvents).values({
        jobHistoryId: row.id, companyId, eventType: "opened", occurredAt: job.firstSeenAt, runId,
        detail: initial ? "initial import" : null,
      });
    }
    await forChunks(plan.seenIds, (ids) =>
      db.update(jobHistory).set({ lastSeenAt: now, missedSyncs: 0 }).where(inArray(jobHistory.id, ids))
    );
    for (const id of plan.reopenIds) {
      await db
        .update(jobHistory)
        .set({ lastSeenAt: now, missedSyncs: 0, closedAt: null, reopenedCount: sql`${jobHistory.reopenedCount} + 1` })
        .where(eq(jobHistory.id, id));
      await db.insert(jobEvents).values({ jobHistoryId: id, companyId, eventType: "reopened", occurredAt: now, runId });
    }
    for (const { id, fields } of plan.changed) {
      await db.update(jobHistory).set(fields).where(eq(jobHistory.id, id));
    }
    await forChunks(plan.missedIds, (ids) =>
      db.update(jobHistory).set({ missedSyncs: sql`${jobHistory.missedSyncs} + 1` }).where(inArray(jobHistory.id, ids))
    );
    await forChunks(plan.closeIds, (ids) =>
      db
        .update(jobHistory)
        .set({ missedSyncs: sql`${jobHistory.missedSyncs} + 1`, closedAt: now })
        .where(and(inArray(jobHistory.id, ids), sql`${jobHistory.closedAt} IS NULL`))
    );
    for (const id of plan.closeIds) {
      await db.insert(jobEvents).values({ jobHistoryId: id, companyId, eventType: "closed", occurredAt: now, runId, detail: plan.closeDetail });
    }
  }

  const note = [input.note, plan.note].filter(Boolean).join("; ") || null;
  const success = input.outcome === "ok" || input.outcome === "empty";
  await db
    .insert(jobSyncRuns)
    .values({ runId, companyId, source: input.source, outcome: input.outcome, jobsFound: input.jobs.length, startedAt: now, note })
    .onConflictDoNothing();
  const statusValues = {
    lastRunId: runId,
    source: input.source,
    outcome: input.outcome,
    jobsFound: input.jobs.length,
    lastAttemptAt: now,
    lastSuccessAt: success ? now : status?.lastSuccessAt ?? null,
    holdSource: plan.hold.source,
    holdKeysHash: plan.hold.keysHash,
    holdConfirmations: plan.hold.confirmations,
    note,
  };
  await db
    .insert(jobSyncStatus)
    .values({ companyId, ...statusValues })
    .onConflictDoUpdate({ target: jobSyncStatus.companyId, set: statusValues });

  return { inserted: plan.inserts.length, closed: plan.closeIds.length, reopened: plan.reopenIds.length, note };
}
