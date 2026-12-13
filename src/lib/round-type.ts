/** Round-type labels: pure functions, no database access (used by ingest, cleanup and data-quality checks). */

/** Adds "Reported as: <original>" to a round's notes once. */
export function withReportedAs(notes: string | null | undefined, original: string | null): string | null {
  if (!original) return notes ?? null;
  const tag = `Reported as: ${original}`;
  return notes ? (notes.includes(tag) ? notes : `${notes} · ${tag}`) : tag;
}

const STAGE = String.raw`(pre-?seed|seed|series [a-z])`;

/**
 * The stage label stored for a round, and the source's own wording when it differs in meaning.
 * A stage is never guessed: labels that don't state one ("Venture", "Two rounds", "Equity + credit", a bare
 * "Extension") become "Undisclosed" and keep the original wording.
 */
export function normalizeRoundType(t?: string | null): { type: string; original: string | null } {
  const raw = (t ?? "").trim();
  if (!raw) return { type: "Undisclosed", original: null };
  const lower = raw.toLowerCase().replace(/\s+/g, " ");
  const cap = (x: string) => normRoundTypeBasic(x);
  // Combined rounds announced together: "Seed and Series A", "Seed + Series A", "Seed / Series A", "Seed & Series A"
  const combined = lower.match(new RegExp(`^${STAGE} ?(?:and|\\+|/|&) ?${STAGE}$`));
  if (combined) return { type: `${cap(combined[1])} + ${cap(combined[2])}`, original: null };
  // A stage with a sub-tranche: "Series B2", "Series A-1" -> the stage; wording kept
  const tranche = lower.match(/^(series [a-z])[- ]?\d+$/);
  if (tranche) return { type: cap(tranche[1]), original: raw };
  // "Series C (Expanded)" -> "Series C extension"
  const expanded = lower.match(new RegExp(`^${STAGE} \\(?(?:expanded|expansion)\\)?$`));
  if (expanded) return { type: `${cap(expanded[1])} extension`, original: raw };
  // No stage stated
  if (/^(venture|early stage vc|two rounds|equity \+ credit|extension|expanded round|funding round|round)$/.test(lower)) {
    return { type: "Undisclosed", original: raw };
  }
  return { type: cap(raw), original: null };
}

export function normRoundType(t?: string | null): string {
  return normalizeRoundType(t).type;
}

/** "series a" -> "Series A", "seed" -> "Seed", "Series C Extension" -> "Series C extension" */
function normRoundTypeBasic(t: string): string {
  return t
    .toLowerCase()
    .replace(/\b(series|seed|pre-seed|growth|venture|strategic|undisclosed|two|expanded)\b/g, (w) => (w === "pre-seed" ? "Pre-Seed" : w[0].toUpperCase() + w.slice(1)))
    .replace(/\bpreseed\b/g, "Pre-Seed")
    .replace(/\b(series|Series) ([a-z])(\d?)\b/g, (_, a, l, d) => `Series ${l.toUpperCase()}${d}`)
    .replace(/^./, (c) => c.toUpperCase());
}

/**
 * Could two rounds stored close together be the same round? Not when both name a different stage
 * (a $12M Seed and a $15M Series A announced together are two rounds). Same stage, an undisclosed
 * type or a combined label ("Seed and Series A") count as the same round.
 */
export function sameRoundKind(a?: string | null, b?: string | null): boolean {
  const n = (t?: string | null) => (t ?? "").toLowerCase().trim();
  const x = n(a), y = n(b);
  const loose = (t: string) => !t || t === "undisclosed" || /\band\b|\+|two rounds|expanded|venture|growth|strategic/.test(t);
  if (loose(x) || loose(y)) return true;
  const base = (t: string) =>
    t.replace(/pre-seed/, "seed").replace(/\b(extension|ext\.?|expanded|round|funding)\b/g, "").replace(/(series [a-z])[-\s]?\d+$/, "$1").replace(/(series [a-z])\d$/, "$1").trim();
  return base(x) === base(y);
}
