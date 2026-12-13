/**
 * Company descriptions and sectors from the company's own homepage (rule-based, no model calls).
 *
 * The portfolio crawler creates companies with sector "Other" and no tagline. This step reads the homepage's
 * meta / og description, stores it as the tagline (with tagline_source = the page URL) and classifies the sector
 * with classifySector(). Only "high" matches are written; everything else stays "Other" for Gemini or review.
 * A site that redirects to another domain (e.g. an acquired company to its buyer) describes a different company
 * and is not used.
 */
import { classifySector, type SectorMatch } from "./sectors";

export interface HomepageDescription {
  url: string;
  status: "ok" | "title_only" | "empty" | "unreachable" | "other_domain";
  text: string | null;
  finalUrl?: string;
}

const host = (u: string) => {
  try {
    return new URL(u.startsWith("http") ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};
// "foo.com" vs "app.foo.com" is the same site; "avalor.io" vs "zscaler.com" is not.
const sameSite = (a: string, b: string) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);

function decode(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

export function metaDescription(html: string): { text: string; titleOnly: boolean } | null {
  const patterns = [
    /<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]*content=["']([^"']{20,})["']/i,
    /<meta[^>]+content=["']([^"']{20,})["'][^>]*(?:name|property)=["'](?:og:)?description["']/i,
  ];
  for (const p of patterns) {
    const m = html.match(p);
    if (m) return { text: decode(m[1]).slice(0, 300), titleOnly: false };
  }
  const t = html.match(/<title[^>]*>([^<]{5,})<\/title>/i);
  return t ? { text: decode(t[1]).slice(0, 200), titleOnly: true } : null;
}

export async function homepageDescription(website: string): Promise<HomepageDescription> {
  const url = website.startsWith("http") ? website : `https://${website}`;
  const { fetchHtml } = await import("./logo"); // lazy: keeps this module free of database imports (tests)
  const page = await fetchHtml(url, 8000);
  if (!page) return { url, status: "unreachable", text: null };
  if (!sameSite(host(url), host(page.finalUrl))) return { url, status: "other_domain", text: null, finalUrl: page.finalUrl };
  const d = metaDescription(page.html);
  if (!d) return { url, status: "empty", text: null, finalUrl: page.finalUrl };
  return { url, status: d.titleOnly ? "title_only" : "ok", text: d.text, finalUrl: page.finalUrl };
}

export function sectorFromDescription(d: HomepageDescription): SectorMatch | null {
  if (!d.text || (d.status !== "ok" && d.status !== "title_only")) return null;
  return classifySector(d.text, { titleOnly: d.status === "title_only" });
}

/**
 * Does the homepage belong to this company? Its name (first word of 3+ letters, or the name without spaces)
 * must appear in the domain or in the description. Catches a website that points to an acquirer
 * ("Avalor" -> zscaler.com) or to an unrelated site.
 */
export function describesCompany(name: string, website: string, text: string, opts: { requireText?: boolean } = {}): boolean {
  const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !["the", "labs", "health", "security", "technologies"].includes(w));
  const tokens = [norm(name), ...words.map(norm)].filter((t) => t.length >= 3);
  // requireText: the name must be in the page itself; a domain can be taken over and still carry the name.
  const hay = opts.requireText ? [norm(text)] : [norm(host(website)), norm(text)];
  return tokens.some((t) => hay.some((h) => h.includes(t)));
}

/** Title + meta description of a page: the text describesCompany() is checked against. */
export function pageIdentityText(html: string): string {
  const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? "";
  const site = html.match(/og:site_name["']\s+content=["']([^"']+)["']/i)?.[1] ?? "";
  return decode(`${site} ${title} ${metaDescription(html)?.text ?? ""}`);
}
