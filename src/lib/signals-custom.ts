/**
 * Custom weights on /signals: the score type and weights come from the Apps Script control panel (postMessage)
 * or from the URL, and every company is rescored in the browser with the shared core (sheets/src/core/scoring.js,
 * the code that produced the official scores) from the inputs stored with the live batch (signal_inputs).
 * With the published weights this reproduces the official scores exactly (src/lib/signals-custom.test.ts).
 *
 * Nothing here writes anything or trusts the sender: messages and URL values are validated against the live
 * batch's own rules, and anything unexpected is ignored.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import ScoringModule from "../../sheets/src/core/scoring.js";
import ExplorerModule from "../../sheets/webapp/lib/explorer.js";

// Plain JavaScript shared with Apps Script; its inferred types are too narrow to be useful here.
const Scoring: any = ScoringModule;
const Explorer: any = ExplorerModule;

export const SCORE_KEYS = ["growth", "gtm_digital_advertising", "gtm_cloud_infrastructure", "gtm_recruitment"] as const;
export type ScoreKey = (typeof SCORE_KEYS)[number];
export type Weights = Record<string, number>;
export type CustomResult = { score: number | null; tier: number | null; tierReason: string | null; coverage: number; coverageLabel: string; confidence: string };

/** The message the panel sends. Must match sheets/webapp/src/Panel.html. */
export const MESSAGE_TYPE = "atlas-signals-weights";
const MAX_WEIGHT = 100;
/** The most points one event signal may move a score, as in the published rules (scoring.js MAX_EVENT_POINTS). */
export const MAX_EVENT_POINTS: number = Scoring.MAX_EVENT_POINTS;
const GROUP_ID = /^[A-Za-z0-9_]{1,40}$/;

/**
 * Apps Script serves web app pages from a sandbox origin like https://n-<hash>-0lu-script.googleusercontent.com.
 * Every Apps Script app shares that pattern, so the page also checks that the message comes from its own iframe.
 */
const PANEL_ORIGIN = /^https:\/\/n-[a-z0-9]+-[a-z0-9]+-script\.googleusercontent\.com$/;
export function isPanelOrigin(origin: string): boolean {
  return PANEL_ORIGIN.test(origin);
}

export function isScoreKey(rules: any, key: unknown): key is ScoreKey {
  return typeof key === "string" && (SCORE_KEYS as readonly string[]).includes(key) && Array.isArray(rules?.groups?.[key]);
}

export function publishedWeights(rules: any, key: ScoreKey): Weights {
  return Explorer.publishedWeights(rules, key);
}

/**
 * Weights for one score type: whole numbers for the type's own groups only, total above 0. A weighted group takes
 * 0–100; an event bonus or penalty takes 0–30 points (the published rules' cap): a higher event value, from a shared
 * link or the panel, is clamped to 30, not rejected.
 * partial = true (URL): missing groups keep their published weight. partial = false (panel): all groups required.
 */
export function cleanWeights(rules: any, key: ScoreKey, raw: unknown, partial = false): Weights | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const groups: any[] = rules.groups[key];
  const ids = new Set(groups.map((g) => String(g.id)));
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > groups.length || entries.some(([id]) => !ids.has(id))) return null;
  const out = publishedWeights(rules, key);
  const events: Record<string, string> = Explorer.adjustmentsOf(rules, key);
  for (const id of ids) {
    const v = (raw as Record<string, unknown>)[id];
    if (v === undefined) {
      if (!partial) return null;
      continue;
    }
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) return null;
    if (events[id]) out[id] = Math.min(v, MAX_EVENT_POINTS);
    else if (v > MAX_WEIGHT) return null;
    else out[id] = v;
  }
  return Object.values(out).some((v) => v > 0) ? out : null;
}

export type PanelMessage = { action: "reset" } | { action: "apply"; key: ScoreKey; weights: Weights } | { action: "resize"; height: number; viewport: number };

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** A validated panel message, or null for anything else (other apps, other versions, bad values). */
export function parsePanelMessage(data: unknown, rules: any, rulesVersion: string): PanelMessage | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.type !== MESSAGE_TYPE || d.v !== 1) return null;
  if (d.action === "reset") return { action: "reset" };
  // The panel's content height and its own frame height, so the iframe can fit it without a scrollbar.
  if (d.action === "resize") return isInt(d.height, 60, 2000) && isInt(d.viewport, 0, 5000) ? { action: "resize", height: d.height, viewport: d.viewport } : null;
  if (d.action !== "apply" || d.rules_version !== rulesVersion || !isScoreKey(rules, d.score)) return null;
  const weights = cleanWeights(rules, d.score, d.weights, false);
  return weights ? { action: "apply", key: d.score, weights } : null;
}

/** ?score=gtm_recruitment&w=open_jobs:30,breadth:20 (ids and digits only, so nothing needs encoding). */
export function weightsToQuery(key: ScoreKey, weights: Weights): string {
  const w = Object.entries(weights).filter(([id]) => GROUP_ID.test(id)).map(([id, v]) => `${id}:${v}`).join(",");
  return `score=${key}&w=${w}`;
}

/** Format check only (no rules needed): safe to pass on to the panel's iframe URL. */
export function queryParams(score: unknown, w: unknown): { score: string; w: string } | null {
  if (typeof score !== "string" || typeof w !== "string") return null;
  if (!(SCORE_KEYS as readonly string[]).includes(score)) return null;
  if (w.length > 400 || !/^[A-Za-z0-9_]{1,40}:\d{1,3}(,[A-Za-z0-9_]{1,40}:\d{1,3}){0,19}$/.test(w)) return null;
  return { score, w };
}

export function weightsFromQuery(score: unknown, w: unknown, rules: any): { key: ScoreKey; weights: Weights } | null {
  const q = queryParams(score, w);
  if (!q || !isScoreKey(rules, q.score)) return null;
  const raw: Record<string, number> = {};
  for (const part of q.w.split(",")) {
    const [id, v] = part.split(":");
    if (id in raw) return null;
    raw[id] = Number(v);
  }
  const weights = cleanWeights(rules, q.score, raw, true);
  return weights ? { key: q.score, weights } : null;
}

export function sameWeights(a: Weights, b: Weights): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => a[k] === b[k]);
}

/**
 * Rescore every company for one score type with these weights: AtlasScoring.scoreCompany with the batch's own
 * rules and context, exactly as the importer re-checks the official scores.
 */
export function rescore(
  inputs: Record<string, any>, rules: any, batch: { batchDate: string; jobsAsOf: string | null }, key: ScoreKey, weights: Weights,
): Map<number, CustomResult> {
  const ctx = Scoring.batchContext(batch.batchDate, batch.jobsAsOf || batch.batchDate);
  const r = Explorer.rulesWithWeights(rules, key, weights);
  const out = new Map<number, CustomResult>();
  for (const [id, inp] of Object.entries(inputs)) {
    const s = Scoring.scoreCompany(inp, r, ctx)[key];
    out.set(Number(id), {
      score: s.score, tier: s.tier ?? null, tierReason: s.tier_reason ?? null, coverage: s.coverage, coverageLabel: s.coverage_label, confidence: s.confidence,
    });
  }
  return out;
}

/** Rank 1..n by score (highest first), ties by name, as the /signals table sorts. Unscored companies get no rank. */
export function ranks(items: { id: number; name: string; score: number | null }[]): Map<number, number> {
  const scored = items.filter((i) => i.score !== null).sort((a, b) => b.score! - a.score! || a.name.localeCompare(b.name));
  return new Map(scored.map((i, n) => [i.id, n + 1]));
}
