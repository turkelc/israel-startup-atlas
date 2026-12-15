/**
 * Is an incoming funding round the same round as one already stored? Pure functions, no database access.
 * Used by ingest (merge instead of a new row) and mirrored in sheets/src/core/dedupe.js for the release QA.
 *
 * Same round, for the same company, when the dates are at most 14 days apart (a month-only date covers its month)
 * and one of these holds:
 *   - both amounts known, within 10%, and the round types are compatible (sameRoundKind)
 *   - an amount is missing and the round types are compatible
 *   - one is a combined round ("Pre-Seed + Seed") that includes the other's stage, and the other's amount is not
 *     larger (a $5.5M Seed reported separately from the $7M Pre-Seed + Seed it belongs to)
 * Kept from the earlier rule: dates at most a month apart with the same amount (±5%), when the types are compatible.
 * Different stages stay separate rounds (a $12M Seed and a $15M Series A announced together).
 */
import { normRoundType, sameRoundKind } from "./round-type";

export const ROUND_MATCH = { days: 14, amountTolerance: 0.1 };
const DAY = 86_400_000;

export interface RoundLike { roundType: string | null; announcedDate: string; amountUsd: number | null }

/** [start, end] of a date in ms; a month-only date ("2026-12") covers the whole month. */
export function dateSpan(d: string): [number, number] | null {
  const m = (d ?? "").match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]) - 1;
  if (m[3]) {
    const t = Date.UTC(y, mo, Number(m[3]));
    return [t, t];
  }
  return [Date.UTC(y, mo, 1), Date.UTC(y, mo + 1, 0)];
}

/** Days between two dates (0 when a month-only date covers the other). */
export function daysApart(a: string, b: string): number | null {
  const x = dateSpan(a), y = dateSpan(b);
  if (!x || !y) return null;
  if (x[1] < y[0]) return (y[0] - x[1]) / DAY;
  if (y[1] < x[0]) return (x[0] - y[1]) / DAY;
  return 0;
}

function monthsApart(a: string, b: string): number {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return Math.abs(ya * 12 + ma - (yb * 12 + mb));
}

function close(a: number, b: number, tol: number): boolean {
  return Math.abs(a - b) / Math.max(a, b) <= tol;
}

/** The stages of a combined round ("Pre-Seed + Seed" -> ["pre-seed", "seed"]); null for a single round. */
export function combinedStages(t: string | null | undefined): string[] | null {
  const n = normRoundType(t);
  if (!n.includes(" + ")) return null;
  return n.split(" + ").map((s) => s.trim().toLowerCase());
}

function stageOf(t: string | null | undefined): string {
  return normRoundType(t).toLowerCase().replace(/\s+extension$/, "").trim();
}

function partOfCombined(whole: RoundLike, part: RoundLike): boolean {
  const stages = combinedStages(whole.roundType);
  if (!stages || combinedStages(part.roundType)) return false;
  if (!stages.includes(stageOf(part.roundType))) return false;
  return !whole.amountUsd || !part.amountUsd || part.amountUsd <= whole.amountUsd * (1 + ROUND_MATCH.amountTolerance);
}

export function sameRound(a: RoundLike, b: RoundLike): boolean {
  const days = daysApart(a.announcedDate, b.announcedDate);
  if (days === null) return false;
  const kind = sameRoundKind(normRoundType(a.roundType), normRoundType(b.roundType));
  if (days <= ROUND_MATCH.days) {
    if (a.amountUsd && b.amountUsd && kind && close(a.amountUsd, b.amountUsd, ROUND_MATCH.amountTolerance)) return true;
    if ((!a.amountUsd || !b.amountUsd) && kind) return true;
    if (partOfCombined(a, b) || partOfCombined(b, a)) return true;
  }
  // The earlier rule, now only for compatible types: the same amount reported up to a month apart.
  return kind && monthsApart(a.announcedDate, b.announcedDate) <= 1 && !!a.amountUsd && !!b.amountUsd && close(a.amountUsd, b.amountUsd, 0.05);
}

/** "Seed $5.5M" for the merge note. */
export function roundLabel(r: RoundLike): string {
  const t = normRoundType(r.roundType);
  if (!r.amountUsd) return t;
  const m = r.amountUsd / 1e6;
  return `${t} $${m >= 1000 ? `${Math.round(m / 100) / 10}B` : `${Math.round(m * 10) / 10}M`}`;
}
