/**
 * When two reports of an acquisition are the same exit. Pure functions (no database), used by ingest.ingestExit.
 *
 * Several outlets report one acquisition and name the buyer differently: "SK Group", "Israeli defence company",
 * "Israeli defense group" (Swarmly, 2026-12-16); "Cellebrite" and "סלברייט" (Vetric, Globes' Hebrew feed). Matching
 * on the buyer's name alone opened one exit per report. The rule:
 * - same target company and announced within EXIT_WINDOW_DAYS of each other = a candidate for the same exit;
 * - a candidate with the same buyer name (normalized) is the same exit;
 * - when one of the two buyer names is a description ("an Israeli company") or Hebrew, it is the same exit: the
 *   report becomes one more source and the exit keeps the most specific buyer name (Latin name > Hebrew > description);
 * - a buyer name that only adds words to the other ("Palo Alto" / "Palo Alto Networks", Terra Security 2026-12-23) is the
 *   same buyer at any date; the exit keeps the longer name;
 * - since 24 Dec 2026 two different concrete buyer names within the window are the same exit too: one company is not
 *   sold twice in a month. The exit keeps the stored buyer name, and the report becomes one more source.
 */

export const EXIT_WINDOW_DAYS = 30;

const HEBREW = /[֐-׿]/;
const LATIN = /[A-Za-z]/;

/** Words a description of a buyer is made of: nationality, kind of business, articles. */
const NATIONALITY =
  "israeli|israel|american|us|u\\.s\\.|british|uk|german|french|japanese|chinese|korean|south korean|indian|european|swiss|dutch|swedish|canadian|italian|spanish|cypriot|greek|emirati|saudi|singaporean|australian|foreign|global|international|multinational|local";
const KIND =
  "company|companies|group|firm|corporation|corp|conglomerate|giant|maker|manufacturer|producer|developer|provider|vendor|player|business|holding|holdings|buyer|acquirer|investor|investors|consortium|fund|startup|unicorn|operator|contractor|supplier|platform|leader|subsidiary|unit|arm";
const SECTOR_WORD =
  "defence|defense|security|cyber|cybersecurity|tech|technology|technologies|software|saas|ai|chip|chips|semiconductor|telecom|telecommunications|fintech|payments|insurance|banking|bank|financial|health|healthcare|medical|pharma|biotech|energy|automotive|car|drone|aerospace|industrial|media|gaming|retail|e-commerce|ecommerce|data|cloud|private|equity|private-equity|venture|capital|publicly|traded|publicly-traded|listed|public|state-owned|state|owned|large|leading|major|big|unnamed|undisclosed|unidentified|anonymous|strategic";
const VAGUE_WORDS = new Set(
  [NATIONALITY, KIND, SECTOR_WORD, "a|an|the|of|and|&|-|based"].join("|").split("|").map((w) => w.replace(/\\/g, ""))
);

/**
 * True when the buyer "name" is only a description: every word is a nationality, a kind of business or a sector word
 * ("Israeli defence company", "an Israeli Group", "US private equity firm", "undisclosed buyer").
 */
export function isVagueAcquirer(name: string | null | undefined): boolean {
  const n = (name ?? "").trim().toLowerCase();
  if (!n || !LATIN.test(n)) return false;
  // "Tel Aviv-based", "London-based": a place, then "-based", is a description too.
  const words = n.replace(/[,()]/g, " ").replace(/(?:\b(?:tel|new|san|los|hong|ramat|petah|kfar|hod|rosh)\s+)?[a-z.]+-based\b/g, "based").split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => VAGUE_WORDS.has(w));
}

/** A name written in Hebrew letters only (Globes' Hebrew feed): the Latin name is not in that source. */
export function isHebrewName(name: string | null | undefined): boolean {
  const n = (name ?? "").trim();
  return HEBREW.test(n) && !LATIN.test(n);
}

/** How specific a buyer name is: 2 = a Latin-letter name, 1 = Hebrew only, 0 = a description (or empty). */
export function acquirerSpecificity(name: string | null | undefined): number {
  const n = (name ?? "").trim();
  if (!n || isVagueAcquirer(n)) return 0;
  return isHebrewName(n) ? 1 : 2;
}

/** The buyer name an exit keeps when two reports are merged: the more specific one; the longer one when it only adds
 * words ("Palo Alto" -> "Palo Alto Networks"); otherwise the stored one. */
export function moreSpecificAcquirer(stored: string, incoming: string): string {
  const a = acquirerSpecificity(incoming), b = acquirerSpecificity(stored);
  if (a !== b) return a > b ? incoming : stored;
  return extendsName(incoming, stored) ? incoming : stored;
}

/** The words of a buyer name, without a legal suffix: "Palo Alto Networks, Inc." -> ["palo", "alto", "networks"]. */
function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[,.]?\s+(inc|ltd|llc|corp|corporation|plc|co|limited|gmbh|ag|sa|nv)\.?$/i, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** True when `longer` is `shorter` with words added after it ("Palo Alto Networks" extends "Palo Alto"). */
export function extendsName(longer: string, shorter: string): boolean {
  const l = nameWords(longer), s = nameWords(shorter);
  return s.length > 0 && l.length > s.length && s.join("").length >= 4 && s.every((w, i) => l[i] === w);
}

/** The same buyer: the same normalized name, or one that only adds words to the other. */
export function sameBuyerName(a: string, b: string): boolean {
  return (acquirerKey(a) !== "" && acquirerKey(a) === acquirerKey(b)) || extendsName(a, b) || extendsName(b, a);
}

/** A buyer name for comparison: lower case, letters and digits only (Hebrew kept), legal suffixes dropped. */
export function acquirerKey(name: string | null | undefined): string {
  return (name ?? "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[,.]?\s+(inc|ltd|llc|corp|corporation|plc|co|limited|gmbh|ag|sa|nv)\.?$/i, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

const dayDiff = (a: string, b: string) => Math.abs(Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 86_400_000;

type ExitLike = { id: number; acquirerName: string; announcedDate: string; exitType?: string | null };

/** True when two buyer names of the same target, close in time, are the same deal (see the module comment). */
export function sameAcquirer(a: string, b: string): boolean {
  if (sameBuyerName(a, b)) return true;
  return acquirerSpecificity(a) < 2 || acquirerSpecificity(b) < 2;
}

/**
 * The stored acquisition an incoming report of the same target belongs to, or undefined for a new exit.
 * Same buyer (same name, or one that only adds words: "Palo Alto" / "Palo Alto Networks"): the same exit at any date.
 * Otherwise any acquisition of the same target within EXIT_WINDOW_DAYS, whatever the buyer is called.
 * Several candidates: the same buyer first, then the closest date, then the most specific buyer name.
 */
export function findSameExit<T extends ExitLike>(existing: T[], incoming: { acquirerName: string; announcedDate: string }): T | undefined {
  const acquisitionsOnly = existing.filter((a) => (a.exitType ?? "Acquisition") !== "IPO");
  const byName = acquisitionsOnly.find((a) => sameBuyerName(a.acquirerName, incoming.acquirerName));
  if (byName) return byName;
  const near = acquisitionsOnly
    .filter((a) => /^\d{4}-\d{2}-\d{2}/.test(a.announcedDate) && dayDiff(a.announcedDate, incoming.announcedDate) <= EXIT_WINDOW_DAYS)
    .sort((x, y) => dayDiff(x.announcedDate, incoming.announcedDate) - dayDiff(y.announcedDate, incoming.announcedDate) || acquirerSpecificity(y.acquirerName) - acquirerSpecificity(x.acquirerName));
  return near[0];
}

/** Other sources of an exit, stored as a JSON array in acquisitions.other_sources. */
export function parseSources(json: string | null | undefined): string[] {
  try {
    const v = JSON.parse(json ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
