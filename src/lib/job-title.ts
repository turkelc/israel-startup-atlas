import type * as cheerio from "cheerio";

/**
 * Job titles from career pages: one clean title and, when the card names it, a location. Pure functions.
 *
 * A career-page link often holds the title, the team and the place in separate elements; reading the link's text
 * in one piece glued them together ("VP Business ApplicationsBoston, MA"). The scraper now reads the pieces
 * separately (segments); unglueLocation is the fallback for one glued string.
 */
export function cleanJobTitle(s: string | null | undefined): string {
  return String(s ?? "").replace(/\s+/g, " ").trim();
}

/** A career-page link compared without case, fragment or trailing slash ("…/engineer" = "…/Engineer/"). */
export function samePostingLink(url: string): string {
  return "link:" + String(url).trim().toLowerCase().replace(/#.*$/, "").replace(/\/+(\?|$)/, "$1");
}

/** "Boston, MA", "Tel-Aviv, IL", "New York, US", "Munich, Germany", "Remote". */
const PLACE = /^(?:remote|hybrid|[A-Z][\p{L}.' -]{1,40}, ?(?:[A-Z]{2,3}|[A-Z][\p{L}]+(?: [A-Z][\p{L}]+)?))$/u;

export function isPlaceText(s: string): boolean {
  return PLACE.test(cleanJobTitle(s));
}

/** A location glued to the end of a title: "VP Business ApplicationsBoston, MA" -> title + "Boston, MA". */
export function unglueLocation(text: string): { title: string; location: string | null } {
  const t = cleanJobTitle(text);
  const m = t.match(/^(.*?[\p{Ll}\d)])([A-Z][\p{L}.' -]{1,40}, ?[A-Z]{2,3})$/u);
  if (m && cleanJobTitle(m[1]).length >= 3) return { title: cleanJobTitle(m[1]), location: m[2] };
  return { title: t, location: null };
}

/**
 * A job card's text pieces, in order -> title and location. The first piece is the title; the last piece that
 * reads like a place is the location. Pieces in between (team, department) are dropped.
 */
export function parseJobCard(segments: string[]): { title: string; location: string | null } {
  const parts = segments.map(cleanJobTitle).filter(Boolean);
  if (!parts.length) return { title: "", location: null };
  if (parts.length === 1) return unglueLocation(parts[0]);
  const placeAt = [...parts.keys()].slice(1).reverse().find((i) => isPlaceText(parts[i]));
  const first = unglueLocation(parts[0]);
  return { title: first.title, location: placeAt !== undefined ? parts[placeAt] : first.location };
}

/**
 * The text of a link in pieces: a new piece starts at a block element or where two text nodes of different elements
 * meet without a space ("Title</div><div>Boston, MA" -> "Title" | "Boston, MA"; "<b>Senior</b> Engineer" stays one).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function textPieces($: cheerio.CheerioAPI, el: any): string[] {
  const BLOCK = /^(div|p|li|ul|h[1-6]|br|section|article|header|footer|tr|td|dd|dt)$/i;
  const pieces: string[] = [];
  let cur = "";
  let curParent: unknown = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const walk = (node: any) => {
    for (const child of node.children ?? []) {
      if (child.type === "text") {
        const t = String(child.data ?? "");
        if (cur && curParent !== child.parent && !/\s$/.test(cur) && !/^\s/.test(t)) {
          pieces.push(cur);
          cur = "";
        }
        cur += t;
        curParent = child.parent;
      } else if (child.type === "tag") {
        const block = BLOCK.test(child.name);
        if (block && cur.trim()) { pieces.push(cur); cur = ""; }
        walk(child);
        if (block && cur.trim()) { pieces.push(cur); cur = ""; }
      }
    }
  };
  walk($(el).get(0));
  if (cur.trim()) pieces.push(cur);
  return pieces.map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
}
