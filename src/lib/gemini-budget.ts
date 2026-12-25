/**
 * Gemini spending guard: hard daily and monthly counters in the `meta` table (no schema change), shared by every run
 * that uses the same database (GitHub Actions on Turso, or a local script on data/il-finder.db).
 *
 * Prices from the official page (https://aistudio.google.com/docs/pricing, read again 25 Dec 2026), section
 * "Gemini 3.5 Flash-Lite", paid tier, Standard:
 *   - "Input price": "$0.30 (text / image / video / audio)" per 1M tokens;
 *   - "Output price (including thinking tokens)": "$2.50" per 1M tokens;
 *   - "Grounding with Google Search*": "5,000 free search requests per month (shared across all Gemini 3 and newer
 *     models), then $14 per 1,000 requests", with the footnote "A customer-submitted request to Gemini may result in
 *     one or more queries to Google Search. You will be charged for each individual search query performed."
 * The guard prices every request that carries the google_search tool as grounded: max(1, the queries it reports)
 * x $0.014, ignoring the free 5,000 (worst case). Tokens come from usageMetadata.totalTokenCount, so thinking tokens
 * and search-result tokens (toolUsePromptTokenCount) are counted whatever field the API reports them in. A call that
 * fails after it was sent (timeout, network, unreadable answer) may still be billed: it is counted with an estimate
 * (its prompt length and ESTIMATED_OUT_TOKENS_ON_FAILURE).
 *
 * When a limit is reached the call is not made: callers get GeminiBudgetSkip, skip the step quietly, and
 * GET /api/health reports it. Nothing here ever stores the API key or a request URL.
 */
import { and, eq, like, sql } from "drizzle-orm";
import { db } from "@/db";
import { meta, syncLogs } from "@/db/schema";

export const PRICES = {
  source: "https://aistudio.google.com/docs/pricing",
  checked: "2026-12-25",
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

/** Output tokens counted for a call that was sent but gave no usage (timeout, network error): a pessimistic guess. */
export const ESTIMATED_OUT_TOKENS_ON_FAILURE = 4000;
/** Health warnings at these shares of the monthly budget (the morning mail shows them before the money runs out). */
export const WARN_AT = [0.5, 0.8];

/**
 * Billed tokens of one answer from its usageMetadata. Input: the prompt plus search results fed to the model
 * (toolUsePromptTokenCount). Output: everything else in totalTokenCount (answer and thinking), or, when the total is
 * missing, the answer plus thoughtsTokenCount.
 */
export function usageFromMetadata(u: Record<string, unknown> | null | undefined): { in_tokens: number; out_tokens: number } {
  const n = (k: string) => Number(u?.[k]) || 0;
  const input = n("promptTokenCount") + n("toolUsePromptTokenCount");
  const parts = n("candidatesTokenCount") + n("thoughtsTokenCount");
  const total = n("totalTokenCount");
  return { in_tokens: input, out_tokens: Math.max(parts, total - input, 0) };
}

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
  monthEstimated: (m: string) => `gemini:${m}:estimated`,
  monthStep: (m: string, step: string, f: string) => `gemini:${m}:step:${step}:${f}`,
  dayStepCalls: (d: string, step: string) => `gemini:${d}:calls:${step}`,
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
  const v = await read([K.monthCalls(m), K.monthIn(m), K.monthOut(m), K.monthGrounded(m), K.monthQueries(m), K.monthSkipped(m), K.monthEstimated(m)]);
  const u = {
    month: m,
    calls: v[K.monthCalls(m)], in_tokens: v[K.monthIn(m)], out_tokens: v[K.monthOut(m)],
    grounded: v[K.monthGrounded(m)], queries: v[K.monthQueries(m)], skipped: v[K.monthSkipped(m)],
    estimated_calls: v[K.monthEstimated(m)],
  };
  return { ...u, cost_usd: Math.round(costUsd(u) * 1000) / 1000 };
}

/** This month by step: calls, tokens, grounded requests and cost, most expensive first (for /api/health). */
export async function monthByStep(now = new Date()) {
  const m = monthKey(now);
  const rows = await db.select().from(meta).where(like(meta.key, `gemini:${m}:step:%`));
  const steps = new Map<string, { step: string; calls: number; in_tokens: number; out_tokens: number; queries: number }>();
  for (const r of rows) {
    const [, , , step, f] = r.key.split(":");
    const s = steps.get(step) ?? { step, calls: 0, in_tokens: 0, out_tokens: 0, queries: 0 };
    if (f === "calls" || f === "in_tokens" || f === "out_tokens" || f === "queries") s[f] = Number(r.value) || 0;
    steps.set(step, s);
  }
  return [...steps.values()]
    .map((s) => ({ ...s, cost_usd: Math.round(costUsd(s) * 1000) / 1000 }))
    .sort((a, b) => b.cost_usd - a.cost_usd);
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

/**
 * After a call: tokens (thinking included in output), grounded requests priced as queries (at least 1 each), per
 * step as well. estimated: the call gave no usage (timeout, network error) and these are guesses. Every counter is
 * one atomic UPDATE ... SET value = value + ? (add), so runs never lose each other's counts.
 */
export async function recordUsage(u: { in_tokens: number; out_tokens: number; queries: number }, step = "model", now = new Date(), estimated = false) {
  const m = monthKey(now);
  await add(K.monthCalls(m), 1);
  await add(K.monthIn(m), u.in_tokens);
  await add(K.monthOut(m), u.out_tokens);
  await add(K.monthQueries(m), u.queries);
  if (estimated) await add(K.monthEstimated(m), 1);
  await add(K.monthStep(m, step, "calls"), 1);
  await add(K.monthStep(m, step, "in_tokens"), u.in_tokens);
  await add(K.monthStep(m, step, "out_tokens"), u.out_tokens);
  await add(K.monthStep(m, step, "queries"), u.queries);
  await add(K.dayStepCalls(dayKey(now), step), 1);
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
    const share = L.monthlyUsd > 0 ? month.cost_usd / L.monthlyUsd : 0;
    const warnAt = [...WARN_AT].reverse().find((w) => share >= w) ?? null;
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
      budget_pct: Math.round(share * 1000) / 10,
      budget_warning_pct: warnAt === null ? null : Math.round(warnAt * 100),
      by_step: await monthByStep(now),
      last_error: lastError,
    };
  } catch {
    return null;
  }
}
