/**
 * Data for the /signals page: the live Growth Signals batch only (meta 'signals_live_batch').
 * Observed facts come from signal_events (each with its source); inferred relevance comes from the GTM scores
 * and from reviewed AI briefs, and is always labeled as inferred. No tables or no batch → { batch: null }.
 */
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { accountBriefs, companies, companyScores, meta, signalBatches, signalEvents, signalInputs } from "@/db/schema";
import { fundingStage } from "./format";

export type Evidence = { text: string; url: string | null };
export type Contribution = { label: string; weight: number; value: number | null; points: number | null; inferred: boolean; evidence: Evidence[] };
export type ScoreView = {
  score: number | null; tier: number | null; tierReason: string | null; coverage: number; coverageLabel: string; confidence: string;
  percentile: number | null; contributions: Contribution[];
};
export type ObservedFact = { kind: "funding" | "hiring" | "exec_role" | "company_event"; date: string | null; text: string; detail: string | null; urls: string[]; partial?: boolean };
export type BriefView = {
  whatItDoes: string; observed: string[]; inferred: { category: string; text: string }[]; limitations: string[]; model: string; generatedAt: string;
};
export type SignalCompany = {
  id: number; slug: string; name: string; domain: string; sector: string; tagline: string; status: string; stage: string;
  growth: ScoreView; gtm: Record<string, ScoreView>; observed: ObservedFact[]; brief: BriefView | null;
};
export type SignalsBatch = { id: string; rulesVersion: string; batchDate: string; jobsAsOf: string | null; populationSize: number; importedAt: string };
export type RecentFunding = { slug: string; name: string; domain: string; date: string; text: string; url: string | null };
/** What the browser needs to rescore (no classification rules: scoring uses the stored, classified inputs). */
export type ScoringRules = { version: string; params: Record<string, unknown>; functions: string[]; labels: Record<string, string>; groups: Record<string, { id: string; label: string; signal: string; weight: number }[]> };
export type SignalsPage = {
  batch: SignalsBatch | null;
  rules: ScoringRules | null;
  /** True when the live batch has stored inputs (signal_inputs), so custom weights can be applied. */
  customAvailable: boolean;
  labels: Record<string, string>;
  companies: SignalCompany[];
  hiddenCount: number;
  recentlyFunded: RecentFunding[];
};

export const GTM_KEYS = ["gtm_digital_advertising", "gtm_cloud_infrastructure", "gtm_recruitment"] as const;
const EMPTY: SignalsPage = { batch: null, rules: null, customAvailable: false, labels: {}, companies: [], hiddenCount: 0, recentlyFunded: [] };

/* eslint-disable @typescript-eslint/no-explicit-any */
const parse = <T,>(s: string | null, fallback: T): T => {
  try { return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; }
};

function money(n: number | null | undefined) {
  if (n === null || n === undefined) return "amount undisclosed";
  return n >= 1e9 ? `$${Math.round(n / 1e8) / 10}B` : `$${Math.round(n / 1e6)}M`;
}

/** withDetail: the growth score shows its parts (first piece of evidence each); GTM scores show score and tier only. */
function scoreView(row: typeof companyScores.$inferSelect, withDetail: boolean): ScoreView {
  const contributions = !withDetail ? [] : parse<any[]>(row.contributions, []).map((c) => ({
    label: String(c.label ?? c.group), weight: Number(c.weight), value: c.value ?? null, points: c.points ?? null, inferred: Boolean(c.inferred),
    evidence: (Array.isArray(c.evidence) ? c.evidence : []).slice(0, 1).map((e: any) => ({ text: String(e.text ?? ""), url: e.url ?? null })),
  }));
  return { score: row.score, tier: row.tier, tierReason: row.tierReason, coverage: row.coverage, coverageLabel: row.coverageLabel, confidence: row.confidence, percentile: row.displayPercentile, contributions };
}

function observedFact(e: typeof signalEvents.$inferSelect): ObservedFact | null {
  const f = parse<any>(e.facts, {});
  const urls = parse<string[]>(e.sourceUrls, []);
  if (e.eventType === "funding") {
    const investors = Array.isArray(f.investors) && f.investors.length
      ? f.investors.map((i: any) => i.name + (i.is_lead ? " (lead)" : "")).join(", ") : null;
    return { kind: "funding", date: e.eventDate, text: `${f.round_type ?? "Round"}, ${money(f.amount_usd)}`, detail: investors ? `Investors: ${investors}` : null, urls };
  }
  if (e.eventType === "hiring_snapshot") {
    const fns = Object.entries((f.by_function ?? {}) as Record<string, number>).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`);
    const countries = Array.isArray(f.countries) ? f.countries.map((c: any) => `${c.country} ${c.jobs}`) : [];
    const detail = [fns.length ? `By function: ${fns.join(", ")}` : null, countries.length ? `Countries: ${countries.join(", ")}` : null].filter(Boolean).join(" · ");
    return {
      kind: "hiring", date: e.eventDate, text: `${f.jobs ?? 0} open jobs`, detail: detail || null, urls,
      partial: f.coverage_state === "covered_partial",
    };
  }
  if (e.eventType === "executive_role_open") {
    return { kind: "exec_role", date: e.eventDate, text: `Hiring for: ${f.title}`, detail: null, urls };
  }
  // A company event from the news (Part C): verified word for word in a source, or approved in review.
  if (f.atlas_event_id && typeof f.text === "string") {
    return { kind: "company_event", date: e.eventDate, text: f.text, detail: f.verified_by === "review" ? "Approved in review" : "Verified in source", urls };
  }
  return null;
}

export async function getSignalsPage(): Promise<SignalsPage> {
  try {
    const [live] = await db.select().from(meta).where(eq(meta.key, "signals_live_batch"));
    const liveId = live?.value ?? null;
    if (!liveId) return EMPTY;
    const [b] = await db.select().from(signalBatches).where(eq(signalBatches.batchId, liveId));
    if (!b) return EMPTY;

    const rules = parse<any>(b.rulesJson, {});
    const scoreRows = await db
      .select({ s: companyScores, c: companies })
      .from(companyScores)
      .innerJoin(companies, eq(companies.id, companyScores.companyId))
      .where(and(eq(companyScores.batchId, liveId), isNull(companies.hiddenReason)));
    const eventRows = await db.select().from(signalEvents).where(eq(signalEvents.batchId, liveId));
    const briefRows = await db.select().from(accountBriefs).where(eq(accountBriefs.batchId, liveId));

    const byCompany = new Map<number, { c: typeof companies.$inferSelect; scores: Record<string, ScoreView> }>();
    for (const r of scoreRows) {
      const entry = byCompany.get(r.c.id) ?? { c: r.c, scores: {} };
      entry.scores[r.s.scoreType] = scoreView(r.s, r.s.scoreType === "growth");
      byCompany.set(r.c.id, entry);
    }
    const events = new Map<number, ObservedFact[]>();
    for (const e of eventRows) {
      const f = observedFact(e);
      if (f) events.set(e.companyId, [...(events.get(e.companyId) ?? []), f]);
    }
    const briefs = new Map<number, BriefView>();
    for (const r of briefRows) {
      const br = parse<any>(r.brief, null);
      if (!br) continue;
      briefs.set(r.companyId, {
        whatItDoes: String(br.what_it_does ?? ""),
        observed: (br.observed_facts ?? []).map((x: any) => String(x.text)),
        inferred: (br.inferred_relevance ?? []).map((x: any) => ({ category: String(x.category), text: String(x.text) })),
        limitations: (br.limitations ?? []).map(String),
        model: r.model, generatedAt: r.generatedAt,
      });
    }

    const kindOrder = { funding: 0, company_event: 1, hiring: 2, exec_role: 3 };
    const shown: SignalCompany[] = [];
    let hiddenCount = 0;
    for (const { c, scores } of byCompany.values()) {
      const growth = scores.growth;
      if (!growth || growth.score === null) { hiddenCount++; continue; }
      const gtm: Record<string, ScoreView> = {};
      for (const k of GTM_KEYS) if (scores[k]) gtm[k] = scores[k];
      shown.push({
        id: c.id, slug: c.slug, name: c.name, domain: c.domain, sector: c.sector, tagline: c.tagline, status: c.status,
        stage: fundingStage(c.lastRoundType), growth, gtm,
        observed: (events.get(c.id) ?? []).sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind] || (b.date ?? "").localeCompare(a.date ?? "")),
        brief: briefs.get(c.id) ?? null,
      });
    }
    shown.sort((a, b) => (b.growth.score ?? 0) - (a.growth.score ?? 0) || a.name.localeCompare(b.name));

    // Recently funded: funding events of visible companies in the 90 days before the batch.
    const cutoff = new Date(Date.parse(b.batchDate) - 90 * 86400000).toISOString().slice(0, 7);
    const recentlyFunded: RecentFunding[] = [];
    for (const e of eventRows) {
      if (e.eventType !== "funding" || !e.eventDate || e.eventDate.slice(0, 7) < cutoff) continue;
      const entry = byCompany.get(e.companyId);
      if (!entry) continue;
      const f = observedFact(e)!;
      recentlyFunded.push({ slug: entry.c.slug, name: entry.c.name, domain: entry.c.domain, date: e.eventDate, text: f.text, url: f.urls[0] ?? null });
    }
    recentlyFunded.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));

    return {
      rules: { version: rules.version, params: rules.params ?? {}, functions: rules.functions ?? [], labels: rules.labels ?? {}, groups: rules.groups ?? {} },
      customAvailable: await hasInputs(liveId),
      batch: { id: b.batchId, rulesVersion: b.rulesVersion, batchDate: b.batchDate, jobsAsOf: b.jobsAsOf, populationSize: b.populationSize, importedAt: b.importedAt },
      labels: rules.labels ?? {},
      companies: shown,
      hiddenCount,
      recentlyFunded: recentlyFunded.slice(0, 6),
    };
  } catch (err) {
    // Tables not created yet (schema not applied): show the empty state rather than an error page.
    if (err instanceof Error && /no such table/i.test(err.message + String((err as any).cause ?? ""))) return EMPTY;
    throw err;
  }
}

/** Batches imported before signal_inputs existed have no rows (and before the migration, no table): no custom weights. */
async function hasInputs(batchId: string): Promise<boolean> {
  try {
    const [row] = await db.select({ id: signalInputs.companyId }).from(signalInputs).where(eq(signalInputs.batchId, batchId)).limit(1);
    return Boolean(row);
  } catch {
    return false;
  }
}

export type SignalsInputs = { batchId: string; inputs: Record<string, unknown> };

/**
 * The live batch's scoring inputs for visible companies, for /api/signals/inputs. null: no live batch, a different
 * live batch than asked for, or no stored inputs.
 */
export async function getSignalsInputs(batchId: string): Promise<SignalsInputs | null> {
  const [live] = await db.select().from(meta).where(eq(meta.key, "signals_live_batch"));
  if (!live?.value || live.value !== batchId) return null;
  let rows: { id: number; inputs: string }[];
  try {
    rows = await db
      .select({ id: signalInputs.companyId, inputs: signalInputs.inputs })
      .from(signalInputs)
      .innerJoin(companies, eq(companies.id, signalInputs.companyId))
      .where(and(eq(signalInputs.batchId, batchId), isNull(companies.hiddenReason)));
  } catch {
    return null;
  }
  if (!rows.length) return null;
  const inputs: Record<string, unknown> = {};
  for (const r of rows) {
    const v = parse<unknown>(r.inputs, null);
    if (v) inputs[String(r.id)] = v;
  }
  return { batchId, inputs };
}
