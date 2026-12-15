/**
 * GET /api/health: the state of the nightly pipeline, for the operations sheet's morning check.
 * Read-only and public data only: step names, times and counts, plus the new companies hidden until their Israeli
 * origin is confirmed (their names and the public article that named them). No error texts, keys, settings or emails.
 * scripts/nightly.ts writes one "nightly" row in sync_logs per run (nightlyRecord); a run that never finished
 * writes none, and the check sees a stale last run.
 */
import { desc, eq, like } from "drizzle-orm";
import { db } from "@/db";
import { companies, syncLogs } from "@/db/schema";
import { hiddenOriginList } from "./origin-verify";

export const HEALTH_SCHEMA_VERSION = 1;

export type StepOutcome = { id: string; name: string; ok: boolean; seconds: number };

export interface NightlyRecord {
  steps: StepOutcome[];
  failed: string[];
  headlines: number | null;
  candidates: number | null;
  events: number | null;
  new_companies: number | null;
  origin_confirmed: number | null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** What a run stores: each step's outcome (no error text) and the counts from the news steps. */
export function nightlyRecord(steps: StepOutcome[], results: Record<string, unknown>): NightlyRecord {
  const r = (id: string) => (results[id] && typeof results[id] === "object" ? (results[id] as Record<string, unknown>) : {});
  return {
    steps: steps.map((s) => ({ id: s.id, name: s.name, ok: s.ok, seconds: s.seconds })),
    failed: steps.filter((s) => !s.ok).map((s) => s.name),
    headlines: num(r("news").totalInserted),
    candidates: num(r("extraction").candidates),
    events: num(r("extraction").events),
    new_companies: num(r("extraction").created),
    origin_confirmed: num(r("origin").confirmed),
  };
}

export function parseRecord(message: string | null): NightlyRecord | null {
  try {
    const m = JSON.parse(message ?? "");
    return m && Array.isArray(m.steps) ? (m as NightlyRecord) : null;
  } catch {
    return null;
  }
}

/** Per step, from the runs newest first: when it last succeeded, and whether it succeeded in the last run. */
export function stepHistory(runs: { createdAt: string; record: NightlyRecord }[]) {
  const latest = runs[0]?.record.steps ?? [];
  return latest.map((s) => ({
    id: s.id,
    name: s.name,
    ok_in_last_run: s.ok,
    last_ok_at: runs.find((r) => r.record.steps.some((x) => x.id === s.id && x.ok))?.createdAt ?? null,
  }));
}

export async function buildHealth(now = new Date()) {
  const rows = await db.select().from(syncLogs).where(eq(syncLogs.syncType, "nightly")).orderBy(desc(syncLogs.id)).limit(30);
  const runs = rows.map((r) => ({ createdAt: r.createdAt, status: r.status, record: parseRecord(r.message) }))
    .filter((r): r is { createdAt: string; status: string; record: NightlyRecord } => r.record !== null);
  const last = runs[0] ?? null;
  const lastSuccess = runs.find((r) => r.record.failed.length === 0) ?? null;
  const pending = await db.select({ id: companies.id }).from(companies).where(like(companies.hiddenReason, "pending review:%"));
  const origin = await hiddenOriginList(25);
  const hours = (iso: string | null) => (iso ? Math.round(((now.getTime() - new Date(iso).getTime()) / 3600000) * 10) / 10 : null);
  return {
    schema_version: HEALTH_SCHEMA_VERSION,
    generated_at: now.toISOString(),
    nightly: {
      last_run_at: last?.createdAt ?? null,
      hours_since_last_run: hours(last?.createdAt ?? null),
      last_success_at: lastSuccess?.createdAt ?? null,
      hours_since_last_success: hours(lastSuccess?.createdAt ?? null),
      failed_steps: last?.record.failed ?? [],
      headlines: last?.record.headlines ?? null,
      candidates: last?.record.candidates ?? null,
      events: last?.record.events ?? null,
      new_companies: last?.record.new_companies ?? null,
      origin_confirmed: last?.record.origin_confirmed ?? null,
    },
    steps: stepHistory(runs),
    hidden_review: {
      pending_count: pending.length,
      origin_not_confirmed: origin,
    },
  };
}
