/**
 * A round's type, read from the text of an article that reports it. Rule-based (no model call): only a stage that is
 * written in the article ("Series H", "Seed", "Series B extension") and that belongs to this round:
 *   - with a known amount: the stage is in the same sentence as that amount (±10%), so "In June it raised a $600
 *     million Series G" does not name the $1 billion round's stage;
 *   - without an amount: the stage is in the headline or the first sentence.
 * Two stages written as one ("Across Seed and Series A") give the combined label ("Seed + Series A"), as ingest
 * stores it. Two different stages for the same round (in one article or across articles) settle nothing. Earlier rounds are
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

/** Sentences; a decimal point ("$1.2 billion", "J.P. Morgan") does not end one. */
function sentences(text: string): string[] {
  return text.replace(/\s+/g, " ").split(/(?<=[.!?])\s+(?=["“A-Z])|\n+/).map((s) => s.trim()).filter(Boolean);
}

/**
 * The stage this text gives the round, with the words as written, or null when it states none or more than one.
 * `text` may start with the headline (a line of its own or the first sentence).
 */
export function roundTypeWrittenIn(text: string, amountUsd: number | null): { type: string; quote: string } | null {
  const parts = text.split(/\n+/).filter((p) => p.trim());
  const list = parts.length > 1 ? [parts[0].trim(), ...sentences(parts.slice(1).join("\n"))] : sentences(text);
  const sameAmount = (s: string) => amountUsd !== null && amountUsd > 0 && amounts(s).some((a) => Math.abs(a - amountUsd) / amountUsd <= 0.1);
  const found = new Map<string, string>();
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
      const t = normalizeRoundType(label(m)).type;
      if (!found.has(t)) found.set(t, m[0]);
    }
  });
  if (found.size !== 1) return null;
  const [[type, quote]] = [...found];
  return { type, quote };
}

const UNKNOWN = (t: string | null | undefined) => !t || !t.trim() || /^undisclosed$/i.test(t.trim());

/** The one stage the articles agree on, with the first article that states it; null when none or they differ. */
export function roundTypeFromArticles(articles: { url: string; text: string }[], amountUsd: number | null): { type: string; quote: string; url: string } | null {
  const hits = articles.map((a) => ({ url: a.url, hit: roundTypeWrittenIn(a.text, amountUsd) })).filter((x) => x.hit);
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
  const found = roundTypeFromArticles(articles, round.amountUsd);
  if (!found) return null;
  await db.update(fundingRounds).set({ roundType: found.type, notes: withTypeNote(round.notes, found) }).where(eq(fundingRounds.id, round.id));
  await recomputeCompany(round.companyId); // the company's last round type
  return found.type;
}

export const roundTypeUnknown = UNKNOWN;
