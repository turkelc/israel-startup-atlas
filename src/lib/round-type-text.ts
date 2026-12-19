/**
 * A round's type, read from the text of an article that reports it. Rule-based (no model call): only a stage that is
 * written in the article ("Series H", "Seed", "Series B extension") and that belongs to this round:
 *   - with a known amount: the stage is in the same sentence as that amount (±10%), so "In June it raised a $600
 *     million Series G" does not name the $1 billion round's stage;
 *   - without an amount: the stage is in the headline or the first sentence.
 * A sentence that states a valuation more than 10% away from the round's known valuation is about another round ("Cyera
 * lands $1B Series G at $12B valuation" is not the $1B round at $20B). " | " ends a sentence (newsletters join stories
 * with it). A stage written right after another amount belongs to that amount, and then this round's amount is a sum
 * of parts ("$220 million in new financing, including a $120 million Series E"; "$60M across a $20M seed and $40M
 * Series A"): the article settles nothing for it. Two stages written as one ("Across Seed and Series A") give the
 * combined label ("Seed + Series A"), as ingest stores it. Two different stages for the same round (in one article or across articles) settle nothing. Earlier rounds are
 * never used to guess the next stage. Used for a round whose type is "Undisclosed" or empty, by the second-source
 * check (round-verify.ts), the round's own article (source-resolve.ts) and the nightly backfill.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { fundingRounds } from "@/db/schema";
import { normalizeRoundType } from "./round-type";
import { recomputeCompany } from "./ingest";

/** "Series H", "Series B-2 extension", "Seed round", "pre-seed", "growth round". */
const STAGE = /\b(pre-?seed|seed|series\s+[a-k](?:-?\d)?)(?![\w-])(?:\s+(extension|round|funding|financing))?|\b(growth)\s+(?:equity\s+)?(?:round|financing)\b/gi;

/** The canonical label: "Series H", "Series B extension", "Seed", "Pre-Seed", "Growth". */
function label(m: RegExpMatchArray): string {
  if (m[3]) return "Growth";
  const s = m[1].toLowerCase().replace(/\s+/g, " ");
  const base = /^pre-?seed$/.test(s) ? "Pre-Seed" : s === "seed" ? "Seed" : `Series ${s.slice(7).toUpperCase()}`;
  return m[2]?.toLowerCase() === "extension" ? `${base} extension` : base;
}

/** Amounts written in a sentence, in USD: "$1 billion", "$1B", "$365 million", "$60m". */
function amounts(s: string): number[] {
  const out: number[] = [];
  for (const m of s.matchAll(/\$\s?(\d+(?:[.,]\d+)?)\s*(billion|million|bn\b|b\b|m\b|mn\b)/gi)) {
    out.push(parseFloat(m[1].replace(",", ".")) * (/^b/i.test(m[2]) ? 1e9 : 1e6));
  }
  return out;
}

/** Sentences; a decimal point ("$1.2 billion", "J.P. Morgan") does not end one; " | " does. */
function sentences(text: string): string[] {
  return text.replace(/\s+/g, " ").split(/(?<=[.!?])\s+(?=["“A-Z])|\n+|\s+\|\s+/).map((s) => s.trim()).filter(Boolean);
}

/** Valuations a sentence states: "at a $20 billion valuation", "$12B valuation", "valued at $3.8B", "valuation of $1.2B". */
function valuations(s: string): number[] {
  const out: number[] = [];
  const money = String.raw`\$\s?(\d+(?:[.,]\d+)?)\s*(billion|million|bn\b|b\b|m\b|mn\b)`;
  const re = new RegExp(String.raw`${money}\s*(?:post-money\s+|pre-money\s+)?valuation|(?:valued at|valuation of|valuing it at|valuing the company at)\s+(?:about\s+|around\s+|nearly\s+)?${money}`, "gi");
  for (const m of s.matchAll(re)) {
    const [n, u] = m[1] ? [m[1], m[2]] : [m[3], m[4]];
    out.push(parseFloat(n.replace(",", ".")) * (/^b/i.test(u) ? 1e9 : 1e6));
  }
  return out;
}

/**
 * The stage this text gives the round, with the words as written, or null when it states none or more than one.
 * `text` may start with the headline (a line of its own or the first sentence).
 */
export function roundTypeWrittenIn(text: string, amountUsd: number | null, valuationUsd: number | null = null): { type: string; quote: string } | null {
  const parts = text.split(/\n+/).filter((p) => p.trim());
  const list = parts.length > 1 ? [...sentences(parts[0]), ...sentences(parts.slice(1).join("\n"))] : sentences(text);
  const near = (a: number, b: number) => Math.abs(a - b) / b <= 0.1;
  const otherRound = (s: string) => valuationUsd !== null && valuationUsd > 0 && valuations(s).length > 0 && !valuations(s).some((v) => near(v, valuationUsd));
  const sameAmount = (s: string) => amountUsd !== null && amountUsd > 0 && amounts(s).some((a) => near(a, amountUsd)) && !otherRound(s);
  const found = new Map<string, string>();
  let split = false; // this round's amount split into smaller amounts with their own stages
  list.forEach((s, i) => {
    if (amountUsd ? !sameAmount(s) : i > 0) return; // without an amount: the headline (or the first sentence) only
    // Two stages announced together, written as one ("Seed and Series A", "Seed + Series A"): one combined round.
    const both = s.match(/\b((?:pre-?seed|seed|series\s+[a-k])\s*(?:and|\+|&|\/)\s*(?:pre-?seed|seed|series\s+[a-k]))(?![\w-])/i);
    if (both) {
      const t = normalizeRoundType(both[1].replace(/\s+/g, " ")).type;
      if (!found.has(t)) found.set(t, both[1]);
      return;
    }
    for (const m of s.matchAll(STAGE)) {
      if (attachedToOtherAmount(s.slice(0, m.index), amountUsd)) {
        split = true;
        continue;
      }
      const t = normalizeRoundType(label(m)).type;
      if (!found.has(t)) found.set(t, m[0]);
    }
  });
  if (found.size !== 1 || split) return null;
  const [[type, quote]] = [...found];
  return { type, quote };
}

/** The words before a stage end with an amount ("a $120 million Series E") that is not this round's (±10%). */
function attachedToOtherAmount(before: string, amountUsd: number | null): boolean {
  if (!amountUsd || amountUsd <= 0) return false;
  const m = before.match(/\$\s?\d+(?:[.,]\d+)?\s*(?:billion|million|bn|b|m|mn)\s*(?:in\s+|of\s+)?(?:an?\s+|its\s+)?$/i);
  if (!m) return false;
  const a = amounts(m[0])[0];
  return a !== undefined && Math.abs(a - amountUsd) / amountUsd > 0.1;
}

const UNKNOWN = (t: string | null | undefined) => !t || !t.trim() || /^undisclosed$/i.test(t.trim());

/** The one stage the articles agree on, with the first article that states it; null when none or they differ. */
export function roundTypeFromArticles(articles: { url: string; text: string }[], amountUsd: number | null, valuationUsd: number | null = null): { type: string; quote: string; url: string } | null {
  const hits = articles.map((a) => ({ url: a.url, hit: roundTypeWrittenIn(a.text, amountUsd, valuationUsd) })).filter((x) => x.hit);
  if (new Set(hits.map((x) => x.hit!.type)).size !== 1) return null;
  return { ...hits[0].hit!, url: hits[0].url };
}

/** The round's notes with the source of its type added once. */
export function withTypeNote(notes: string | null, found: { quote: string; url: string }): string {
  const note = `Round type "${found.quote}" as written in ${found.url}`;
  return notes ? (notes.includes(note) ? notes : `${notes} · ${note}`) : note;
}

/**
 * Sets the type of a round whose type is unknown from the articles that report it, when they agree on one stage
 * written in the text; the article and the words go in the round's notes. Returns the new type, or null.
 */
export async function applyRoundTypeFromArticles(roundId: number, articles: { url: string; text: string }[]): Promise<string | null> {
  const [round] = await db.select().from(fundingRounds).where(eq(fundingRounds.id, roundId));
  if (!round || !UNKNOWN(round.roundType)) return null;
  const found = roundTypeFromArticles(articles, round.amountUsd, round.postMoneyValuationUsd);
  if (!found) return null;
  await db.update(fundingRounds).set({ roundType: found.type, notes: withTypeNote(round.notes, found) }).where(eq(fundingRounds.id, round.id));
  await recomputeCompany(round.companyId); // the company's last round type
  return found.type;
}

export const roundTypeUnknown = UNKNOWN;
