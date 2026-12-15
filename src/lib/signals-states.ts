// How a score is shown on /signals: the score with its data coverage, and a distinct state instead of "–" when a
// product score has no tier. Display only: the scores and tiers themselves come from the shared scoring core.

export type ScoreLike = { score: number | null; tier: number | null; tierReason: string | null; coverage: number; coverageLabel: string };
export type StateKind = "tier" | "score" | "no_tier" | "no_tier_coverage" | "na" | "not_eligible";
export type ScoreState = { kind: StateKind; score: number | null; tier: number | null; text: string; title: string };

export const pct = (x: number) => `${Math.round(Math.max(0, Math.min(1, x)) * 100)}%`;
export const coverageText = (coverage: number) => `${pct(coverage)} data`;

/** The missing inputs named by the core's coverage label ("Partial data (missing: A, B)"). */
export function missingInputs(label: string): string[] {
  const m = /\(missing: (.*)\)$/.exec(label ?? "");
  return m ? m[1].split(", ").filter(Boolean) : [];
}

function naTitle(v: ScoreLike): string {
  if (v.coverageLabel === "No data") return "Not enough data: no input has data for this company.";
  if (v.coverageLabel === "Funding data only") return `Not enough data: only funding data (${pct(v.coverage)} of the weight).`;
  const missing = missingInputs(v.coverageLabel);
  return `Not enough data (${pct(v.coverage)} of the weight has data).` + (missing.length ? ` Missing: ${missing.join(", ")}.` : "");
}

/**
 * tiered: product (GTM) scores have tiers; the Growth score does not. minTierCoverage: rules param
 * min_coverage_tier (e.g. 0.75).
 */
export function scoreState(v: ScoreLike | null | undefined, minTierCoverage: number, tiered = true): ScoreState {
  if (!v) return { kind: "na", score: null, tier: null, text: "n/a", title: "No score in this batch." };
  const score = v.score === null ? null : Math.round(v.score);
  const reason = v.tierReason ?? "";
  if (tiered && (reason === "public" || reason === "acquired")) {
    return { kind: "not_eligible", score, tier: null, text: "not eligible",
      title: `${reason === "public" ? "Public" : "Acquired"} companies get no tier${score === null ? "" : ` (score ${score})`}.` };
  }
  if (score === null) return { kind: "na", score: null, tier: null, text: "n/a", title: naTitle(v) };
  if (!tiered) return { kind: "score", score, tier: null, text: String(score), title: v.coverageLabel };
  if (v.tier) return { kind: "tier", score, tier: v.tier, text: `Tier ${v.tier}`, title: reason ? `Tier ${v.tier}: ${reason}.` : `Tier ${v.tier}.` };
  if (reason.startsWith("coverage below")) {
    return { kind: "no_tier_coverage", score, tier: null, text: `no tier – needs ${pct(minTierCoverage)} data`,
      title: `A tier needs at least ${pct(minTierCoverage)} of the weight with data; this score has ${pct(v.coverage)}.` };
  }
  return { kind: "no_tier", score, tier: null, text: "no tier", title: "Below the Tier 3 threshold." };
}

/** Sort key for "Coverage-weighted": score × coverage; unscored last. */
export function coverageWeighted(v: { score: number | null; coverage: number } | null | undefined): number {
  return v && v.score !== null ? v.score * v.coverage : -1;
}

export const MIN_COVERAGE_OPTIONS = [
  { value: 0, label: "Any data coverage" },
  { value: 0.4, label: "40%+ data" },
  { value: 0.6, label: "60%+ data" },
  { value: 0.75, label: "75%+ data" },
  { value: 1, label: "Full data only" },
] as const;

/** Coverage is stored rounded to 3 decimals; compare with a small tolerance. */
export const meetsCoverage = (coverage: number, min: number) => coverage + 1e-9 >= min;
