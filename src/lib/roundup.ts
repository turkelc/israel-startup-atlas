/**
 * Roundup sources: list articles that cover many companies (CTech's running 2026 lists). A roundup is an honest
 * source, but not the announcement: when a round also has its own announcement article, that article is the
 * round's main source and the roundup is kept as one more source. Nothing is deleted.
 *
 * Pure functions, no database access.
 */

/** The lists the seed events come from (src/db/seed-events.ts), with the label shown on the site. */
export const KNOWN_ROUNDUPS: Record<string, string> = {
  "https://www.calcalistech.com/ctechnews/article/rq8lzbs4c": "CTech 2026 funding list",
  "https://www.calcalistech.com/ctechnews/article/rkzb4e24bl": "CTech 2026 exits list",
};

/** Any other article that is the source of this many different companies is treated as a roundup too. */
export const ROUNDUP_MIN_COMPANIES = 3;

const key = (url: string) => url.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
const KNOWN = new Map(Object.entries(KNOWN_ROUNDUPS).map(([u, label]) => [key(u), label]));

export function isRoundupSource(url: string | null | undefined, companiesSharingIt = 0): boolean {
  if (!url) return false;
  return KNOWN.has(key(url)) || companiesSharingIt >= ROUNDUP_MIN_COMPANIES;
}

/** Link text for a known roundup ("CTech 2026 funding list"); null for any other source. */
export function roundupLabel(url: string | null | undefined): string | null {
  return url ? KNOWN.get(key(url)) ?? null : null;
}

/**
 * The round's main source and its other sources. When the main source is a roundup and another source is an
 * article of its own, that article becomes the main source and the roundup moves to the other sources.
 */
export function promoteAnnouncement(
  sourceUrl: string | null,
  others: string[],
  isRoundup: (url: string) => boolean = (u) => isRoundupSource(u)
): { sourceUrl: string | null; others: string[]; changed: boolean } {
  if (!sourceUrl || !isRoundup(sourceUrl)) return { sourceUrl, others, changed: false };
  const announcement = others.find((u) => /^https?:\/\//.test(u) && !isRoundup(u));
  if (!announcement) return { sourceUrl, others, changed: false };
  const rest = others.filter((u) => u !== announcement);
  return { sourceUrl: announcement, others: rest.includes(sourceUrl) ? rest : [...rest, sourceUrl], changed: true };
}
