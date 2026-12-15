/**
 * Gemini spending guard: hard daily and monthly counters in the `meta` table (no schema change), shared by every run
 * that uses the same database (GitHub Actions on Turso, or a local script on data/il-finder.db).
 *
 * Prices from the official page (https://aistudio.google.com/docs/pricing, read 16 Dec 2026), Gemini 3.5 Flash-Lite,
 * paid tier: input $0.30 and output $2.50 per 1M tokens (output includes thinking); Grounding with Google Search
 * $14 per 1,000 search queries after 5,000 free a month, and "a customer-submitted request … may result in one or
 * more queries to Google Search. You will be charged for each individual search query performed."
 * The guard counts the queries each grounded answer reports (groundingMetadata.webSearchQueries) and, to be safe,
 * prices every one of them as billed (it ignores the free 5,000).
 *
 * When a limit is reached the call is not made: callers get GeminiBudgetSkip, skip the step quietly, and
 * GET /api/health reports it. Nothing here ever stores the API key or a request URL.
 */
import { and, eq, like, sql } from "drizzle-orm";
import { db } from "@/db";
import { meta, syncLogs } from "@/db/schema";

export const PRICES = {
  source: "https://aistudio.google.com/docs/pricing",
  checked: "2026-12-16",
  inputUsdPerM: 0.3,
  outputUsdPerM: 2.5,
  groundingUsdPerQuery: 14 / 1000,
};
/** Approximate rate for the NIS figures in reports only (the budget itself is in USD). */
export const USD_TO_NIS = 3.6;

const num = (v: string | undefined, d: number) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : d);

/**
 * The limits. Cem's target: at most 15 NIS a month for Gemini in total. Defaults keep the worst case (every search
 * query billed) under that: 150 queries ($2.10) + tokens up to the rest of the $4.00.
 * Overridable with environment variables (GitHub repository variables) without a code change.
 */
export function limits() {
  const e = process.env;
  return {
    monthlyUsd: num(e.GEMINI_MONTHLY_USD, 4.0),
    /** Non-essential model calls stop at this share of the monthly budget; news extraction can use the rest. */
    essentialShare: 0.25,
    groundedPerDay: num(e.GEMINI_GROUNDED_PER_DAY, 10),
    groundedQueriesPerMonth: num(e.GEMINI_GROUNDED_QUERIES_PER_MONTH, 150),
    perStepPerDay: {
      round_verify: num(e.GEMINI_GROUNDED_ROUND_VERIFY, 5),
      funding_history: num(e.GEMINI_GROUNDED_FUNDING_HISTORY, 3),
      origin: num(e.GEMINI_GROUNDED_ORIGIN, 3),
      website: num(e.GEMINI_GROUNDED_WEBSITE, 3),
      discovery: num(e.GEMINI_GROUNDED_DISCOVERY, 0),
    } as Record<GroundedStep, number>,
  };
}

export type GroundedStep = "round_verify" | "funding_history" | "origin" | "website" | "discovery";

/** A call that was not made because a limit is reached (or the credits ran out earlier in this run). */
export class GeminiBudgetSkip extends Error {
  constructor(public reason: string) {
    super(`Gemini skipped: ${reason}`);
  }
}

export const dayKey = (now = new Date()) => now.toISOString().slice(0, 10);
export const monthKey = (now = new Date()) => now.toISOString().slice(0, 7);
const K = {
  dayGrounded: (d: string) => `gemini:${d}:grounded`,
  dayStep: (d: string, s: string) => `gemini:${d}:grounded:${s}`,
  monthGrounded: (m: string) => `gemini:${m}:grounded`,
  monthQueries: (m: string) => `gemini:${m}:queries`,
  monthCalls: (m: string) => `gemini:${m}:calls`,
  monthIn: (m: string) => `gemini:${m}:in_tokens`,
  monthOut: (m: string) => `gemini:${m}:out_tokens`,
  monthSkipped: (m: string) => `gemini:${m}:skipped`,
  dayError: (d: string, status: string) => `gemini:${d}:error:${status}`,
  lastError: "gemini:last_error",
};

/** Atomic increment of a numeric meta value (two runs never lose each other's counts). */
async function add(key: string, by: number) {
  if (!by) return;
  await db
    .insert(meta)
    .values({ key, value: String(by) })
    .onConflictDoUpdate({ target: meta.key, set: { value: sql`CAST(CAST(${meta.value} AS REAL) + ${by} AS TEXT)` } });
}

async function read(keys: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const k of keys) out[k] = 0;
  const rows = await db.select().from(meta).where(sql`${meta.key} IN (${sql.join(keys.map((k) => sql`${k}`), sql`, `)})`);
  for (const r of rows) out[r.key] = Number(r.value) || 0;
  return out;
}

export function costUsd(u: { in_tokens: number; out_tokens: number; queries: number }) {
  return (u.in_tokens * PRICES.inputUsdPerM + u.out_tokens * PRICES.outputUsdPerM) / 1e6 + u.queries * PRICES.groundingUsdPerQuery;
}

export async function monthUsage(now = new Date()) {
  const m = monthKey(now);
  const v = await read([K.monthCalls(m), K.monthIn(m), K.monthOut(m), K.monthGrounded(m), K.monthQueries(m), K.monthSkipped(m)]);
  const u = {
    month: m,
    calls: v[K.monthCalls(m)], in_tokens: v[K.monthIn(m)], out_tokens: v[K.monthOut(m)],
    grounded: v[K.monthGrounded(m)], queries: v[K.monthQueries(m)], skipped: v[K.monthSkipped(m)],
  };
  return { ...u, cost_usd: Math.round(costUsd(u) * 1000) / 1000 };
}

// Credits used up (HTTP 402) earlier in this process: no further call is attempted in this run.
let creditsOut = false;
export const creditsExhausted = () => creditsOut;
export function resetForTests() {
  creditsOut = false;
  reported.clear();
}

/**
 * Before a call: throws GeminiBudgetSkip when a limit is reached.
 * grounded: the step's and the day's prompt caps, the month's query cap, and the monthly budget.
 * Model only: the monthly budget (non-essential calls stop at 75% of it, news extraction may use the rest).
 */
export async function reserve(opts: { grounded?: GroundedStep; essential?: boolean }, now = new Date()) {
  if (creditsOut) throw new GeminiBudgetSkip("Gemini credits are used up (HTTP 402 earlier in this run)");
  const L = limits();
  const usage = await monthUsage(now);
  const share = opts.essential ? 1 : 1 - L.essentialShare;
  if (usage.cost_usd >= L.monthlyUsd * share) {
    await add(K.monthSkipped(monthKey(now)), 1);
    throw new GeminiBudgetSkip(`monthly Gemini budget reached ($${usage.cost_usd.toFixed(2)} of $${L.monthlyUsd}${opts.essential ? "" : `, ${Math.round(share * 100)}% for this step`})`);
  }
  if (!opts.grounded) return;
  const d = dayKey(now);
  const step = opts.grounded;
  const v = await read([K.dayGrounded(d), K.dayStep(d, step)]);
  const stepCap = L.perStepPerDay[step] ?? 0;
  let reason: string | null = null;
  if (stepCap <= 0) reason = `grounding is off for ${step}`;
  else if (v[K.dayStep(d, step)] >= stepCap) reason = `${step}: ${stepCap} grounded searches a day reached`;
  else if (v[K.dayGrounded(d)] >= L.groundedPerDay) reason = `${L.groundedPerDay} grounded searches a day reached`;
  else if (usage.queries >= L.groundedQueriesPerMonth) reason = `${L.groundedQueriesPerMonth} grounded search queries this month reached`;
  if (reason) {
    await add(K.monthSkipped(monthKey(now)), 1);
    throw new GeminiBudgetSkip(reason);
  }
  // Counted before the call: a call that fails or times out still counts (it may have been billed).
  await add(K.dayGrounded(d), 1);
  await add(K.dayStep(d, step), 1);
  await add(K.monthGrounded(monthKey(now)), 1);
}

/** After a call: tokens (thinking included in output) and the search queries the answer reports. */
export async function recordUsage(u: { in_tokens: number; out_tokens: number; queries: number }, now = new Date()) {
  const m = monthKey(now);
  await add(K.monthCalls(m), 1);
  await add(K.monthIn(m), u.in_tokens);
  await add(K.monthOut(m), u.out_tokens);
  await add(K.monthQueries(m), u.queries);
}

/** The API key never appears in a summary (the key goes in a header, but an error text could echo it). */
export function safeSummary(text: string): string {
  let s = String(text ?? "");
  try {
    const j = JSON.parse(s);
    s = j?.error?.message ? `${j.error.status ?? ""} ${j.error.message}`.trim() : s;
  } catch {
    // not JSON
  }
  return s
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[key]")
    .replace(/([?&]key=)[^&\s"]+/gi, "$1[key]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

const reported = new Set<string>();

/**
 * Every failed call: a per-day count by status, the last error (status, step, short summary) for /api/health, and
 * one sync_logs row per status and run. status: an HTTP status, "timeout" or "network".
 */
export async function recordError(status: string, summary: string, step: string, now = new Date()) {
  if (status === "402") creditsOut = true;
  const clean = safeSummary(summary);
  try {
    await add(K.dayError(dayKey(now), status), 1);
    const value = JSON.stringify({ at: now.toISOString(), status, step, summary: clean });
    await db.insert(meta).values({ key: K.lastError, value }).onConflictDoUpdate({ target: meta.key, set: { value } });
    if (!reported.has(status)) {
      reported.add(status);
      await db.insert(syncLogs).values({
        syncType: "gemini_error",
        status: "error",
        itemsProcessed: 0,
        message: `Gemini ${/^\d+$/.test(status) ? `HTTP ${status}` : status} (${step}): ${clean}`,
        createdAt: now.toISOString(),
      });
    }
  } catch {
    // the error log must never break a run
  }
}

/** For GET /api/health: today's and this month's usage, the limits, errors by status today, the last error. */
export async function geminiHealth(now = new Date()) {
  try {
    const L = limits();
    const d = dayKey(now);
    const steps = Object.keys(L.perStepPerDay);
    const v = await read([K.dayGrounded(d), ...steps.map((s) => K.dayStep(d, s))]);
    const errRows = await db.select().from(meta).where(like(meta.key, `gemini:${d}:error:%`));
    const [last] = await db.select().from(meta).where(and(eq(meta.key, K.lastError)));
    let lastError: { at: string; status: string; step: string; summary: string } | null = null;
    try {
      lastError = last ? JSON.parse(last.value) : null;
    } catch {
      lastError = null;
    }
    const month = await monthUsage(now);
    return {
      today: {
        date: d,
        grounded: v[K.dayGrounded(d)],
        by_step: Object.fromEntries(steps.map((s) => [s, v[K.dayStep(d, s)]])),
        errors: Object.fromEntries(errRows.map((r) => [r.key.split(":").pop(), Number(r.value) || 0])),
      },
      month: { ...month, cost_nis: Math.round(month.cost_usd * USD_TO_NIS * 10) / 10 },
      limits: { monthly_usd: L.monthlyUsd, grounded_per_day: L.groundedPerDay, grounded_queries_per_month: L.groundedQueriesPerMonth, per_step_per_day: L.perStepPerDay },
      budget_reached: month.cost_usd >= L.monthlyUsd,
      last_error: lastError,
    };
  } catch {
    return null;
  }
}
