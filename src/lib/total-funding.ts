/**
 * Total funding is not a round. Articles often lead with the company's total ("emerged from stealth with $20M",
 * "has raised $X to date") and name the round inside it ("includes a fresh $14M Series A"). The model sometimes
 * stores the total as a round (OnFire, Oct 2025: a "$20M Seed" next to the real $14M Series A).
 *
 * Pure functions, no database access: used by news extraction and funding history before ingest.
 */

const MONEY = String.raw`\$\s?(\d+(?:\.\d+)?)\s*(million|billion|m\b|bn\b|b\b)`;
const STAGE = String.raw`(pre-?seed|seed|series [a-h]|growth)`;

// Words that make an amount a running total rather than one round.
const TOTAL_CUE = /\b(to date|in total|so far|total(?:ling| of| funding| raised)?|cumulative|altogether|stealth|bringing (?:its|the) (?:total|funding)|includ(?:es|ing))\b/i;

const usd = (n: string, unit: string) => Math.round(parseFloat(n) * (/^b/i.test(unit) ? 1e9 : 1e6));
const close = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b) <= 0.02;
const stageLabel = (s: string) =>
  s.toLowerCase().replace(/\s+/g, " ").replace(/^pre-?seed$/, "Pre-Seed").replace(/^seed$/, "Seed").replace(/^growth$/, "Growth")
    .replace(/^series ([a-h])$/, (_, x: string) => `Series ${x.toUpperCase()}`);

/** Rounds the text names with their own amount: "$14 million Series A", "a Series A round of $14M". */
export function namedRounds(text: string): { round: string; amountUsd: number }[] {
  const out: { round: string; amountUsd: number }[] = [];
  const add = (round: string, amountUsd: number) => {
    if (!out.some((r) => r.round === round && close(r.amountUsd, amountUsd))) out.push({ round, amountUsd });
  };
  // "$14 million Series A", "$14M in a fresh Series A", "$5M seed round"
  for (const m of text.matchAll(new RegExp(`${MONEY}\\s+(?:in\\s+)?(?:an?\\s+)?(?:fresh\\s+|new\\s+)?${STAGE}\\b`, "gi"))) add(stageLabel(m[3]), usd(m[1], m[2]));
  // "Series A round of $14 million", "Series A funding of $14M"
  for (const m of text.matchAll(new RegExp(`\\b${STAGE}\\s+(?:round|funding|financing)?\\s*(?:of|worth|totaling|totalling)\\s+${MONEY}`, "gi"))) add(stageLabel(m[1]), usd(m[2], m[3]));
  return out;
}

/** Does the text describe this amount as a total ("with $20M in funding … to date", "out of stealth with $20M")? */
export function isTotalAmount(text: string, amountUsd: number): boolean {
  for (const m of text.matchAll(new RegExp(MONEY, "gi"))) {
    if (!close(usd(m[1], m[2]), amountUsd)) continue;
    const at = m.index ?? 0;
    const after = text.slice(at + m[0].length, at + m[0].length + 80);
    // "$20M Series A" names a round, whatever the sentence says around it
    if (new RegExp(`^\\s+(?:in\\s+)?(?:an?\\s+)?(?:fresh\\s+|new\\s+)?${STAGE}\\b`, "i").test(after)) continue;
    const before = text.slice(Math.max(0, at - 80), at);
    if (TOTAL_CUE.test(before) || TOTAL_CUE.test(after)) return true;
  }
  return false;
}

export interface RoundFigures {
  roundType: string | null;
  amountUsd: number | null;
  reportedTotalUsd: number | null;
  notes: string | null;
}

/**
 * When the stored amount is the company's total and the same text names a smaller round, keep only that round:
 * its own stage and amount. The total goes to reportedTotalUsd and the notes. Otherwise the figures are unchanged.
 */
export function separateTotal(f: RoundFigures, text: string): RoundFigures & { changed: boolean } {
  const amount = f.amountUsd;
  if (!amount || !text || !isTotalAmount(text, amount)) return { ...f, changed: false };
  const inside = namedRounds(text).filter((r) => r.amountUsd < amount && !close(r.amountUsd, amount));
  if (inside.length !== 1) return { ...f, changed: false }; // none, or several: nothing to decide by rule
  const r = inside[0];
  const m = (x: number) => `$${+(x / 1e6).toFixed(1)}M`;
  const note = `Source total: ${m(amount)} in funding, including this ${m(r.amountUsd)} ${r.round}`;
  return {
    roundType: r.round,
    amountUsd: r.amountUsd,
    reportedTotalUsd: Math.max(f.reportedTotalUsd ?? 0, amount),
    notes: f.notes ? (f.notes.includes(note) ? f.notes : `${f.notes} · ${note}`) : note,
    changed: true,
  };
}

/** Prompt text shared by news extraction and funding history. */
export const TOTAL_IS_NOT_A_ROUND =
  `A company's total funding is not a round. "Emerged from stealth with $X", "has raised $X to date", "bringing total funding to $X" ` +
  `and "$X in funding, including a $Y Series A" state a total. When the text names a round inside the total, report only that round ` +
  `with its own stage and amount ($Y Series A), never the total as a separate round.`;
