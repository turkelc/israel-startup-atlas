/**
 * GET /api/health: the state of the Atlas update, for the operations sheet's morning check.
 * Read-only and public data only: step names, times and counts, plus the hidden new companies (their names, the
 * public article that named them and, for a foreign one, the public page that shows it). No error texts, keys,
 * settings or emails. scripts/nightly.ts writes one "nightly_quick" or "nightly_full" row in sync_logs per run
 * (nightlyRecord); a run that never finished writes none, and the check sees a stale last run.
 */
import { desc, eq, like } from "drizzle-orm";
import { db } from "@/db";
import { companies, syncLogs } from "@/db/schema";
import { hiddenNewCompanies } from "./origin-verify";
import { geminiHealth } from "./gemini-budget";
import { eventStatusCounts } from "./company-events";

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
  foreign_hidden: number | null;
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
    foreign_hidden: num(r("origin").foreign),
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

type Run = { createdAt: string; record: NightlyRecord };

/** One mode's runs, newest first: the last run, the last fully successful one, its failed steps and counts. */
export function runSummary(runs: Run[], now: Date) {
  const last = runs[0] ?? null;
  const lastSuccess = runs.find((r) => r.record.failed.length === 0) ?? null;
  const hours = (iso: string | null) => (iso ? Math.round(((now.getTime() - new Date(iso).getTime()) / 3600000) * 10) / 10 : null);
  const r = last?.record;
  return {
    last_run_at: last?.createdAt ?? null,
    hours_since_last_run: hours(last?.createdAt ?? null),
    last_success_at: lastSuccess?.createdAt ?? null,
    hours_since_last_success: hours(lastSuccess?.createdAt ?? null),
    failed_steps: r?.failed ?? [],
    headlines: r?.headlines ?? null,
    candidates: r?.candidates ?? null,
    events: r?.events ?? null,
    new_companies: r?.new_companies ?? null,
    origin_confirmed: r?.origin_confirmed ?? null,
    foreign_hidden: r?.foreign_hidden ?? null,
  };
}

async function runsOf(mode: "quick" | "full"): Promise<Run[]> {
  const rows = await db.select().from(syncLogs).where(eq(syncLogs.syncType, `nightly_${mode}`)).orderBy(desc(syncLogs.id)).limit(30);
  return rows.map((r) => ({ createdAt: r.createdAt, record: parseRecord(r.message) })).filter((r): r is Run => r.record !== null);
}

export async function buildHealth(now = new Date()) {
  const quick = await runsOf("quick");
  const full = await runsOf("full");
  const pending = await db.select({ id: companies.id }).from(companies).where(like(companies.hiddenReason, "pending review:%"));
  return {
    schema_version: HEALTH_SCHEMA_VERSION,
    generated_at: now.toISOString(),
    runs: { quick: runSummary(quick, now), full: runSummary(full, now) },
    steps: [...stepHistory(quick), ...stepHistory(full)],
    hidden_review: { pending_count: pending.length, ...(await hiddenNewCompanies(25)) },
    // Spend, limits and errors (status and a short summary only; never a key, a URL or a request).
    gemini: await geminiHealth(now),
    // Counts only (null before the company-events migration). The Review Queue is optional: the weekly report shows
    // how many wait; unreviewed ones expire after 14 days.
    company_events: await eventStatusCounts(),
  };
}
